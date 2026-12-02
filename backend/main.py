"""华固 AI 智能排产工作台 · 统一 FastAPI 业务后端与静态前端托管。"""
from __future__ import annotations

import json
import sqlite3
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.agent.service import (
    answer_traceable_chat,
    draft_rule_from_speech,
    get_agent_status,
    parse_order_text,
    record_order_feedback,
)
from backend.config import DAILY_SHIFTS, FRONTEND_DIST_DIR, HORIZON_START_ISO, get_port
from backend.db import add_log, db_session, get_setting, now_str, row_to_dict, set_setting
from backend.excel_io import (
    build_excel_template,
    export_orders_excel,
    export_plan_excel,
    import_excel_bytes,
    validate_excel_bytes,
)
from backend.schemas import (
    AgentFeedbackRequest,
    AgentTextRequest,
    CtpRequest,
    MasterItemRequest,
    MasterUpdateRequest,
    MesEventRequest,
    OrderConfirmRequest,
    OrderCreateRequest,
    OrderUpdateRequest,
    RuleCreateRequest,
    RulePatchRequest,
    RushInsertRequest,
    ScheduleRequest,
    StrategyUpdateRequest,
)
from backend.seed import _make_routing, ensure_seeded_and_planned
from backend.solver.engine import (
    HORIZON_START,
    dt_to_min,
    fmt_dt,
    match_rule_condition,
    min_to_str,
    parse_dt,
    run_and_save_schedule,
    run_ctp_comparison,
    run_rush_insert_comparison,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_seeded_and_planned(force_reset=False)
    yield


app = FastAPI(
    title="华固 AI 智能排产工作台 API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _mark_dirty(conn: sqlite3.Connection, reason: str) -> None:
    strat = get_setting(conn, "strategy") or {}
    strat["data_dirty"] = True
    strat["dirty_reason"] = reason
    set_setting(conn, "strategy", strat)


def _get_published_version(conn: sqlite3.Connection) -> dict[str, Any] | None:
    row = conn.execute(
        "SELECT * FROM plan_versions WHERE is_published = 1 ORDER BY published_at DESC, created_at DESC LIMIT 1"
    ).fetchone()
    if not row:
        row = conn.execute("SELECT * FROM plan_versions ORDER BY created_at DESC LIMIT 1").fetchone()
    if not row:
        return None
    d = row_to_dict(row)
    d["summary_kpi"] = json.loads(d.pop("summary_kpi_json"))
    d["blocked_orders"] = json.loads(d.pop("blocked_orders_json"))
    d["rule_hits_summary"] = json.loads(d.pop("rule_hits_summary_json"))
    d["comparison_meta"] = json.loads(d.pop("comparison_meta_json"))
    d["rules_enabled"] = bool(d["rules_enabled"])
    d["is_baseline"] = bool(d["is_baseline"])
    d["is_published"] = bool(d["is_published"])
    return d


def _load_plan_tasks_enriched(conn: sqlite3.Connection, version_id: str) -> list[dict[str, Any]]:
    orders_map = {}
    for r in conn.execute("SELECT * FROM orders"):
        od = row_to_dict(r)
        od["tags"] = json.loads(od.pop("tags_json"))
        od["block_reasons"] = json.loads(od.pop("block_reasons_json"))
        orders_map[od["id"]] = od

    tasks: list[dict[str, Any]] = []
    for r in conn.execute(
        "SELECT * FROM plan_tasks WHERE version_id = ? ORDER BY process_start, order_id, seq",
        (version_id,),
    ):
        t = row_to_dict(r)
        t["hit_rules"] = json.loads(t.pop("hit_rules_json"))
        t["is_locked"] = bool(t["is_locked"])
        t["is_late"] = bool(t["is_late"])
        o = orders_map.get(t["order_id"], {})
        t["customer_name"] = o.get("customer_name", "新询单试算")
        t["customer_level"] = o.get("customer_level", "A")
        t["product_code"] = o.get("product_code", "")
        t["product_name"] = o.get("product_name", "试算产品")
        t["mold_family"] = o.get("mold_family", "")
        t["due_date"] = o.get("due_date", "")
        t["is_urgent"] = bool(o.get("is_urgent", 0))
        t["is_non_standard"] = bool(o.get("is_non_standard", 0))
        t["tags"] = o.get("tags", [])
        tasks.append(t)
    return tasks


def _build_utilization_matrix(
    machines: list[dict[str, Any]],
    tasks: list[dict[str, Any]],
    num_days: int = 5,
) -> dict[str, Any]:
    dates = [(HORIZON_START + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(num_days)]
    # 每日每机台已排分钟
    used: dict[tuple[str, str], int] = defaultdict(int)
    for t in tasks:
        day_str = t["process_start"][:10]
        if day_str in dates:
            used[(t["machine_code"], day_str)] += int(t["process_minutes"]) + int(t["setup_minutes"])

    rows = []
    for m in machines:
        cells = []
        total_used = 0
        total_avail = 0
        unavail_windows = m.get("unavailable_windows") or []
        for d_str in dates:
            avail_min = 510
            for w in unavail_windows:
                if w["start"][:10] == d_str:
                    w_min = max(0, dt_to_min(parse_dt(w["end"])) - dt_to_min(parse_dt(w["start"])))
                    avail_min = max(60, avail_min - min(avail_min, w_min))
            if m["status"] == "down" and d_str == dates[0]:
                avail_min = max(60, avail_min - 240)
            u_min = used.get((m["code"], d_str), 0)
            pct = round(min(100.0, (u_min / max(1, avail_min)) * 100), 1)
            total_used += u_min
            total_avail += avail_min
            cells.append(
                {
                    "date": d_str,
                    "used_minutes": u_min,
                    "available_minutes": avail_min,
                    "utilization": pct,
                }
            )
        rows.append(
            {
                "machine_code": m["code"],
                "machine_name": m["name"],
                "machine_group": m["machine_group"],
                "workshop": m["workshop"],
                "status": m["status"],
                "avg_utilization": round(min(100.0, (total_used / max(1, total_avail)) * 100), 1),
                "cells": cells,
            }
        )
    return {"dates": dates, "rows": rows}


# ==================== 1. 智能驾驶舱 ====================


@app.get("/api/v1/dashboard")
def get_dashboard() -> dict[str, Any]:
    with db_session() as conn:
        pub = _get_published_version(conn)
        strat = get_setting(conn, "strategy") or {}
        machines = []
        for r in conn.execute("SELECT * FROM machines ORDER BY code"):
            d = row_to_dict(r)
            d["shift_calendar"] = json.loads(d.pop("shift_calendar_json"))
            d["unavailable_windows"] = json.loads(d.pop("unavailable_windows_json"))
            machines.append(d)

        orders = []
        for r in conn.execute("SELECT * FROM orders ORDER BY id"):
            d = row_to_dict(r)
            d["tags"] = json.loads(d.pop("tags_json"))
            d["block_reasons"] = json.loads(d.pop("block_reasons_json"))
            orders.append(d)

        tasks = _load_plan_tasks_enriched(conn, pub["version_id"]) if pub else []
        util_matrix = _build_utilization_matrix(machines, tasks, num_days=4)

        # 机台负荷与运行状态卡
        machine_cards = []
        util_by_m = {r["machine_code"]: r for r in util_matrix["rows"]}
        for m in machines:
            u = util_by_m.get(m["code"], {})
            day1_util = u["cells"][0]["utilization"] if u.get("cells") else 0.0
            active_tasks = [t for t in tasks if t["machine_code"] == m["code"]]
            machine_cards.append(
                {
                    "code": m["code"],
                    "name": m["name"],
                    "machine_group": m["machine_group"],
                    "workshop": m["workshop"],
                    "status": m["status"],
                    "status_note": m["status_note"],
                    "utilization": day1_util,
                    "avg_utilization": u.get("avg_utilization", 0.0),
                    "task_count": len(active_tasks),
                    "is_bottleneck": day1_util >= 85.0 or m["status"] == "down",
                }
            )

        # 工单工序节点进度胶囊 & 风险/逾期工单表
        tasks_by_order: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for t in tasks:
            tasks_by_order[t["order_id"]].append(t)

        risk_orders = []
        pending_confirm_orders = []
        for o in orders:
            ot = sorted(tasks_by_order.get(o["id"], []), key=lambda x: x["seq"])
            planned_fin = ot[-1]["planned_finish"] if ot else ""
            predicted_fin = ot[-1]["predicted_finish"] if ot else ""
            is_late = any(t["is_late"] for t in ot) or (
                bool(predicted_fin) and dt_to_min(parse_dt(predicted_fin)) > dt_to_min(parse_dt(o["due_date"]))
            )
            has_delay = any(t["delay_minutes"] > 0 or t["execution_status"] in ("delayed", "interrupted") for t in ot)
            tard_min = (
                max(0, dt_to_min(parse_dt(predicted_fin)) - dt_to_min(parse_dt(o["due_date"])))
                if predicted_fin
                else 0
            )
            steps_capsule = [
                {
                    "seq": t["seq"],
                    "op_name": t["op_name"],
                    "machine_code": t["machine_code"],
                    "status": t["execution_status"],
                    "is_locked": t["is_locked"],
                    "is_late": t["is_late"],
                }
                for t in ot
            ]
            item = {
                "order_id": o["id"],
                "customer_name": o["customer_name"],
                "customer_level": o["customer_level"],
                "product_name": o["product_name"],
                "quantity": o["quantity"],
                "due_date": o["due_date"],
                "planned_finish": planned_fin,
                "predicted_finish": predicted_fin,
                "status": o["status"],
                "is_urgent": bool(o["is_urgent"]),
                "is_non_standard": bool(o["is_non_standard"]),
                "tags": o["tags"],
                "is_late": is_late,
                "has_delay": has_delay,
                "tardiness_minutes": tard_min,
                "block_reasons": o["block_reasons"],
                "steps": steps_capsule,
            }
            if o["status"] == "pending_confirm":
                pending_confirm_orders.append(item)
            risk_orders.append(item)

        # 排序：待确认/异常/逾期/紧急置顶
        risk_orders.sort(
            key=lambda x: (
                0 if x["status"] == "pending_confirm" else (1 if x["has_delay"] or x["is_late"] else (2 if x["is_urgent"] else 3)),
                -x["tardiness_minutes"],
                x["due_date"],
            )
        )

        # 统计异常项与左侧 AI 置顶预警卡
        down_machines = [m for m in machines if m["status"] == "down"]
        delayed_tasks = [t for t in tasks if t["delay_minutes"] > 0 or t["execution_status"] in ("delayed", "interrupted")]
        alert_count = len(pending_confirm_orders) + len(down_machines) + len(delayed_tasks)

        ai_alerts = []
        if down_machines or delayed_tasks:
            parts = []
            if down_machines:
                parts.append(f"机台 {', '.join(m['code'] for m in down_machines)} 异常中断")
            if delayed_tasks:
                parts.append(f"{len(delayed_tasks)} 道工序报工延期")
            ai_alerts.append(
                {
                    "id": "mes_exception",
                    "level": "danger",
                    "title": "车间执行异常预警",
                    "message": "；".join(parts) + "，已保护已开工工序，建议立即动态重排。",
                    "action_label": "去处理",
                    "action_type": "navigate",
                    "target_tab": "execution",
                }
            )
        if pending_confirm_orders:
            ai_alerts.append(
                {
                    "id": "pending_confirm",
                    "level": "warning",
                    "title": f"{len(pending_confirm_orders)} 张工单命中门禁待确认",
                    "message": f"工单 {', '.join(x['order_id'] for x in pending_confirm_orders[:2])} 因图号/核查未确认被拦截，确认后即可入排。",
                    "action_label": "去确认",
                    "action_type": "navigate",
                    "target_tab": "orders",
                }
            )
        if strat.get("data_dirty"):
            ai_alerts.append(
                {
                    "id": "data_dirty",
                    "level": "info",
                    "title": "排产输入已变更",
                    "message": strat.get("dirty_reason") or "基础数据、工单或规则配置已更新，请前往生产工单执行立即排产。",
                    "action_label": "去生产工单排产",
                    "action_type": "navigate",
                    "target_tab": "orders",
                }
            )

        kpi = pub["summary_kpi"] if pub else {}
        kpi_cards = {
            "on_time_rate": kpi.get("on_time_rate", 100.0),
            "avg_utilization": kpi.get("avg_utilization", 0.0),
            "changeover_ratio": kpi.get("changeover_ratio", 0.0),
            "total_changeover_min": kpi.get("total_changeover_min", 0),
            "pending_or_alert_count": alert_count,
            "pending_confirm_count": len(pending_confirm_orders),
            "exception_count": len(down_machines) + len(delayed_tasks),
            "scheduled_order_count": kpi.get("scheduled_order_count", 0),
            "late_order_count": sum(1 for x in risk_orders if x["is_late"]),
        }

        recent_logs = [
            {**row_to_dict(r), "detail": json.loads(r["detail_json"])}
            for r in conn.execute("SELECT * FROM execution_logs ORDER BY id DESC LIMIT 10")
        ]

        # 底部精简甘特图预览（重点机台）
        preview_machines = ["H1", "H2", "H3", "T1", "T2", "HT1"]
        gantt_preview = {
            "horizon_start": HORIZON_START_ISO,
            "machines": [m for m in machines if m["code"] in preview_machines],
            "tasks": [t for t in tasks if t["machine_code"] in preview_machines],
        }

        return {
            "active_version": pub,
            "rules_global_enabled": bool(strat.get("rules_global_enabled", True)),
            "strategy_mode": strat.get("mode", "balanced"),
            "data_dirty": bool(strat.get("data_dirty", False)),
            "dirty_reason": strat.get("dirty_reason") or "",
            "kpi": kpi_cards,
            "machine_cards": machine_cards,
            "risk_orders": risk_orders,
            "gantt_preview": gantt_preview,
            "ai_alerts": ai_alerts,
            "recent_logs": recent_logs,
        }


# ==================== 2. 基础数据与 Excel ====================


@app.get("/api/v1/master/{entity}")
def get_master(entity: str) -> dict[str, Any]:
    with db_session() as conn:
        if entity == "machines":
            rows = []
            for r in conn.execute("SELECT * FROM machines ORDER BY code"):
                d = row_to_dict(r)
                d["shift_calendar"] = json.loads(d.pop("shift_calendar_json"))
                d["unavailable_windows"] = json.loads(d.pop("unavailable_windows_json"))
                rows.append(d)
            return {"entity": entity, "items": rows}

        if entity == "products":
            rows = []
            for r in conn.execute("SELECT * FROM products_routings ORDER BY product_code"):
                d = row_to_dict(r)
                d["default_tags"] = json.loads(d.pop("default_tags_json"))
                d["routing"] = json.loads(d.pop("routing_json"))
                rows.append(d)
            return {"entity": entity, "items": rows}

        if entity == "changeover":
            rows = [
                row_to_dict(r)
                for r in conn.execute(
                    "SELECT * FROM changeover_matrix ORDER BY machine_group, from_family, to_family"
                )
            ]
            return {"entity": entity, "items": rows}

        if entity == "materials":
            rows = [
                row_to_dict(r)
                for r in conn.execute("SELECT * FROM materials_inventory ORDER BY material_code")
            ]
            return {"entity": entity, "items": rows}

        if entity == "tags":
            return {"entity": entity, "items": get_setting(conn, "tag_dictionary") or []}

        raise HTTPException(status_code=404, detail=f"未知基础数据实体: {entity}")


@app.put("/api/v1/master/{entity}")
def update_master(entity: str, req: MasterUpdateRequest) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        if entity == "machines":
            for m in req.items:
                conn.execute(
                    """
                    UPDATE machines
                    SET name = ?, machine_group = ?, workshop = ?,
                        shift_calendar_json = ?, unavailable_windows_json = ?,
                        status = ?, status_note = ?, efficiency = ?, updated_at = ?
                    WHERE code = ?
                    """,
                    (
                        m["name"],
                        m["machine_group"],
                        m["workshop"],
                        json.dumps(m.get("shift_calendar", [["08:00", "12:00"], ["13:00", "17:30"]]), ensure_ascii=False),
                        json.dumps(m.get("unavailable_windows", []), ensure_ascii=False),
                        m.get("status", "normal"),
                        m.get("status_note", ""),
                        float(m.get("efficiency", 1.0)),
                        ts,
                        m["code"],
                    ),
                )
        elif entity == "changeover":
            for c in req.items:
                conn.execute(
                    """
                    INSERT INTO changeover_matrix(machine_group, from_family, to_family, changeover_minutes, note)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(machine_group, from_family, to_family) DO UPDATE SET
                        changeover_minutes = excluded.changeover_minutes,
                        note = excluded.note
                    """,
                    (
                        c["machine_group"],
                        c["from_family"],
                        c["to_family"],
                        int(c["changeover_minutes"]),
                        c.get("note", ""),
                    ),
                )
        elif entity == "materials":
            for mat in req.items:
                conn.execute(
                    """
                    UPDATE materials_inventory
                    SET on_hand = ?, in_transit = ?, eta_date = ?, lead_time_days = ?, updated_at = ?
                    WHERE material_code = ?
                    """,
                    (
                        float(mat["on_hand"]),
                        float(mat.get("in_transit", 0)),
                        mat.get("eta_date", ""),
                        int(mat.get("lead_time_days", 3)),
                        ts,
                        mat["material_code"],
                    ),
                )
        elif entity == "products":
            for p in req.items:
                conn.execute(
                    """
                    UPDATE products_routings
                    SET name = ?, product_family = ?, material = ?, mold_family = ?,
                        default_tags_json = ?, routing_json = ?, updated_at = ?
                    WHERE product_code = ?
                    """,
                    (
                        p["name"],
                        p["product_family"],
                        p["material"],
                        p["mold_family"],
                        json.dumps(p.get("default_tags", []), ensure_ascii=False),
                        json.dumps(p.get("routing", []), ensure_ascii=False),
                        ts,
                        p["product_code"],
                    ),
                )
        else:
            raise HTTPException(status_code=404, detail=f"不支持更新的基础数据实体: {entity}")

        _mark_dirty(conn, f"工厂基础数据（{entity}）已修改，建议前往生产工单重新排产")
        add_log(
            conn,
            log_type="master_update",
            entity_type="master",
            entity_id=entity,
            summary=f"更新工厂基础数据：{entity}（共 {len(req.items)} 条）",
        )
    return {"ok": True, "entity": entity, "updated": len(req.items)}


@app.post("/api/v1/master/{entity}")
def create_master_item(entity: str, req: MasterItemRequest) -> dict[str, Any]:
    ts = now_str()
    item = req.item or {}
    with db_session() as conn:
        try:
            if entity == "machines":
                code = str(item.get("code") or "").strip()
                name = str(item.get("name") or "").strip()
                mgroup = str(item.get("machine_group") or "").strip()
                workshop = str(item.get("workshop") or "").strip()
                if not (code and name and mgroup and workshop):
                    raise HTTPException(status_code=400, detail="机台编码、名称、机台组与所属工段不能为空")
                exists = conn.execute("SELECT 1 FROM machines WHERE code = ?", (code,)).fetchone()
                if exists:
                    raise HTTPException(status_code=400, detail=f"机台编码 {code} 已存在")
                conn.execute(
                    """
                    INSERT INTO machines(
                        code, name, machine_group, workshop,
                        shift_calendar_json, unavailable_windows_json,
                        status, status_note, efficiency, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        code,
                        name,
                        mgroup,
                        workshop,
                        json.dumps(item.get("shift_calendar") or DAILY_SHIFTS, ensure_ascii=False),
                        json.dumps(item.get("unavailable_windows") or [], ensure_ascii=False),
                        item.get("status") or "normal",
                        str(item.get("status_note") or ""),
                        float(item.get("efficiency", 1.0)),
                        ts,
                    ),
                )
                created_id = code

            elif entity == "products":
                pcode = str(item.get("product_code") or "").strip()
                name = str(item.get("name") or "").strip()
                pfamily = str(item.get("product_family") or "").strip()
                material = str(item.get("material") or "").strip()
                mold = str(item.get("mold_family") or "").strip()
                if not (pcode and name and pfamily and material and mold):
                    raise HTTPException(status_code=400, detail="产品编码、名称、产品族、材质与模具族不能为空")
                exists = conn.execute("SELECT 1 FROM products_routings WHERE product_code = ?", (pcode,)).fetchone()
                if exists:
                    raise HTTPException(status_code=400, detail=f"产品编码 {pcode} 已存在")
                tags = list(dict.fromkeys([str(t).strip() for t in (item.get("default_tags") or []) if str(t).strip()]))
                routing = item.get("routing") or _make_routing(35, 14, 20, 10, 26, 16, 12, 8, "MAT-35CRMO", 24.0)
                conn.execute(
                    """
                    INSERT INTO products_routings(
                        product_code, name, product_family, material, mold_family,
                        default_tags_json, routing_json, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        pcode,
                        name,
                        pfamily,
                        material,
                        mold,
                        json.dumps(tags, ensure_ascii=False),
                        json.dumps(routing, ensure_ascii=False),
                        ts,
                    ),
                )
                tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
                for t in tags:
                    if t not in tag_dict:
                        tag_dict.append(t)
                set_setting(conn, "tag_dictionary", tag_dict)
                created_id = pcode

            elif entity == "changeover":
                mgroup = str(item.get("machine_group") or "").strip()
                from_f = str(item.get("from_family") or "").strip()
                to_f = str(item.get("to_family") or "").strip()
                if not (mgroup and from_f and to_f):
                    raise HTTPException(status_code=400, detail="机台组、原模具族与目标模具族不能为空")
                exists = conn.execute(
                    "SELECT 1 FROM changeover_matrix WHERE machine_group = ? AND from_family = ? AND to_family = ?",
                    (mgroup, from_f, to_f),
                ).fetchone()
                if exists:
                    raise HTTPException(status_code=400, detail=f"换型规则 {mgroup}: {from_f} → {to_f} 已存在")
                cur = conn.execute(
                    """
                    INSERT INTO changeover_matrix(machine_group, from_family, to_family, changeover_minutes, note)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (mgroup, from_f, to_f, int(item.get("changeover_minutes", 20)), str(item.get("note") or "")),
                )
                created_id = str(cur.lastrowid)

            elif entity == "materials":
                mcode = str(item.get("material_code") or "").strip()
                name = str(item.get("name") or "").strip()
                if not (mcode and name):
                    raise HTTPException(status_code=400, detail="物料编码与原料名称不能为空")
                exists = conn.execute(
                    "SELECT 1 FROM materials_inventory WHERE material_code = ?", (mcode,)
                ).fetchone()
                if exists:
                    raise HTTPException(status_code=400, detail=f"物料编码 {mcode} 已存在")
                conn.execute(
                    """
                    INSERT INTO materials_inventory(
                        material_code, name, spec, unit, on_hand,
                        in_transit, eta_date, lead_time_days, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        mcode,
                        name,
                        str(item.get("spec") or ""),
                        str(item.get("unit") or "kg"),
                        float(item.get("on_hand", 0)),
                        float(item.get("in_transit", 0)),
                        str(item.get("eta_date") or ""),
                        int(item.get("lead_time_days", 3)),
                        ts,
                    ),
                )
                created_id = mcode
            else:
                raise HTTPException(status_code=404, detail=f"不支持新增的基础数据实体: {entity}")
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=400, detail=f"数据重复或约束冲突：{exc}") from exc

        _mark_dirty(conn, f"工厂基础数据（{entity}）新增记录 {created_id}，建议前往生产工单重新排产")
        add_log(
            conn,
            log_type="master_create",
            entity_type="master",
            entity_id=f"{entity}:{created_id}",
            summary=f"手动新增基础数据 {entity}：{created_id}",
        )
    return {"ok": True, "entity": entity, "id": created_id}


@app.put("/api/v1/master/{entity}/{item_id}")
def update_single_master_item(entity: str, item_id: str, req: MasterItemRequest) -> dict[str, Any]:
    ts = now_str()
    item = req.item or {}
    with db_session() as conn:
        if entity == "machines":
            row = conn.execute("SELECT * FROM machines WHERE code = ?", (item_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"机台 {item_id} 不存在")
            conn.execute(
                """
                UPDATE machines
                SET name = ?, machine_group = ?, workshop = ?,
                    shift_calendar_json = ?, unavailable_windows_json = ?,
                    status = ?, status_note = ?, efficiency = ?, updated_at = ?
                WHERE code = ?
                """,
                (
                    str(item.get("name", row["name"])),
                    str(item.get("machine_group", row["machine_group"])),
                    str(item.get("workshop", row["workshop"])),
                    json.dumps(item["shift_calendar"], ensure_ascii=False)
                    if "shift_calendar" in item
                    else row["shift_calendar_json"],
                    json.dumps(item["unavailable_windows"], ensure_ascii=False)
                    if "unavailable_windows" in item
                    else row["unavailable_windows_json"],
                    str(item.get("status", row["status"])),
                    str(item.get("status_note", row["status_note"])),
                    float(item.get("efficiency", row["efficiency"])),
                    ts,
                    item_id,
                ),
            )
        elif entity == "products":
            row = conn.execute("SELECT * FROM products_routings WHERE product_code = ?", (item_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"产品 {item_id} 不存在")
            tags = (
                list(dict.fromkeys([str(t).strip() for t in item["default_tags"] if str(t).strip()]))
                if "default_tags" in item
                else json.loads(row["default_tags_json"])
            )
            conn.execute(
                """
                UPDATE products_routings
                SET name = ?, product_family = ?, material = ?, mold_family = ?,
                    default_tags_json = ?, routing_json = ?, updated_at = ?
                WHERE product_code = ?
                """,
                (
                    str(item.get("name", row["name"])),
                    str(item.get("product_family", row["product_family"])),
                    str(item.get("material", row["material"])),
                    str(item.get("mold_family", row["mold_family"])),
                    json.dumps(tags, ensure_ascii=False),
                    json.dumps(item["routing"], ensure_ascii=False)
                    if "routing" in item
                    else row["routing_json"],
                    ts,
                    item_id,
                ),
            )
            tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
            for t in tags:
                if t not in tag_dict:
                    tag_dict.append(t)
            set_setting(conn, "tag_dictionary", tag_dict)
        elif entity == "changeover":
            try:
                cid = int(item_id)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="无效的换型记录 ID") from exc
            row = conn.execute("SELECT * FROM changeover_matrix WHERE id = ?", (cid,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"换型记录 #{cid} 不存在")
            try:
                conn.execute(
                    """
                    UPDATE changeover_matrix
                    SET machine_group = ?, from_family = ?, to_family = ?,
                        changeover_minutes = ?, note = ?
                    WHERE id = ?
                    """,
                    (
                        str(item.get("machine_group", row["machine_group"])),
                        str(item.get("from_family", row["from_family"])),
                        str(item.get("to_family", row["to_family"])),
                        int(item.get("changeover_minutes", row["changeover_minutes"])),
                        str(item.get("note", row["note"])),
                        cid,
                    ),
                )
            except sqlite3.IntegrityError as exc:
                raise HTTPException(status_code=400, detail="已存在相同的机台组与模具族切换组合") from exc
        elif entity == "materials":
            row = conn.execute("SELECT * FROM materials_inventory WHERE material_code = ?", (item_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"物料 {item_id} 不存在")
            conn.execute(
                """
                UPDATE materials_inventory
                SET name = ?, spec = ?, unit = ?, on_hand = ?, in_transit = ?,
                    eta_date = ?, lead_time_days = ?, updated_at = ?
                WHERE material_code = ?
                """,
                (
                    str(item.get("name", row["name"])),
                    str(item.get("spec", row["spec"])),
                    str(item.get("unit", row["unit"])),
                    float(item.get("on_hand", row["on_hand"])),
                    float(item.get("in_transit", row["in_transit"])),
                    str(item.get("eta_date", row["eta_date"])),
                    int(item.get("lead_time_days", row["lead_time_days"])),
                    ts,
                    item_id,
                ),
            )
        else:
            raise HTTPException(status_code=404, detail=f"不支持更新的基础数据实体: {entity}")

        _mark_dirty(conn, f"工厂基础数据（{entity}）记录 {item_id} 已更新，建议前往生产工单重新排产")
        add_log(
            conn,
            log_type="master_update",
            entity_type="master",
            entity_id=f"{entity}:{item_id}",
            summary=f"编辑基础数据 {entity}：{item_id}",
        )
    return {"ok": True, "entity": entity, "id": item_id}


@app.delete("/api/v1/master/{entity}/{item_id}")
def delete_master_item(entity: str, item_id: str) -> dict[str, Any]:
    with db_session() as conn:
        if entity == "machines":
            cur = conn.execute("DELETE FROM machines WHERE code = ?", (item_id,))
        elif entity == "products":
            cur = conn.execute("DELETE FROM products_routings WHERE product_code = ?", (item_id,))
        elif entity == "changeover":
            try:
                cid = int(item_id)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="无效的换型记录 ID") from exc
            cur = conn.execute("DELETE FROM changeover_matrix WHERE id = ?", (cid,))
        elif entity == "materials":
            cur = conn.execute("DELETE FROM materials_inventory WHERE material_code = ?", (item_id,))
        else:
            raise HTTPException(status_code=404, detail=f"不支持删除的基础数据实体: {entity}")

        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail=f"记录 {item_id} 不存在")

        _mark_dirty(conn, f"工厂基础数据（{entity}）已删除记录 {item_id}，建议前往生产工单重新排产")
        add_log(
            conn,
            log_type="master_delete",
            entity_type="master",
            entity_id=f"{entity}:{item_id}",
            summary=f"删除基础数据 {entity}：{item_id}",
        )
    return {"ok": True, "entity": entity, "deleted": item_id}


@app.get("/api/v1/excel/template")
def download_excel_template(kind: str = Query("all")) -> Response:
    with db_session() as conn:
        data = build_excel_template(conn, kind=kind)
    safe_kind = kind if kind in ("all", "orders", "master", "machines", "products", "changeover", "materials") else "all"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="huagu_aps_template_{safe_kind}.xlsx"'},
    )


@app.post("/api/v1/excel/validate")
async def upload_excel_validate(
    file: UploadFile = File(...),
    kind: str = Query("all"),
) -> dict[str, Any]:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="文件大小超过 10MB 限制")
    try:
        with db_session() as conn:
            report = validate_excel_bytes(conn, content, kind=kind)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Excel 解析失败，请确认使用标准 .xlsx 模板：{exc}") from exc
    return {"ok": True, **report}


@app.post("/api/v1/excel/import")
async def upload_excel_import(
    file: UploadFile = File(...),
    kind: str = Query("all"),
) -> dict[str, Any]:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="文件大小超过 10MB 限制")
    try:
        with db_session() as conn:
            result = import_excel_bytes(conn, content, kind=kind)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Excel 解析失败：{exc}") from exc
    return {"ok": True, **result}


@app.get("/api/v1/orders/export")
def download_orders_excel() -> Response:
    with db_session() as conn:
        data = export_orders_excel(conn)
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="huagu_orders.xlsx"'},
    )


# ==================== 3. 生产工单与门禁确认 ====================


@app.get("/api/v1/orders")
def list_orders(status: str = Query("all")) -> dict[str, Any]:
    with db_session() as conn:
        pub = _get_published_version(conn)
        tasks_by_order: dict[str, list[dict[str, Any]]] = defaultdict(list)
        if pub:
            for t in _load_plan_tasks_enriched(conn, pub["version_id"]):
                tasks_by_order[t["order_id"]].append(t)

        products_map = {}
        for r in conn.execute("SELECT * FROM products_routings"):
            d = row_to_dict(r)
            d["routing"] = json.loads(d.pop("routing_json"))
            products_map[d["product_code"]] = d

        logs_by_order: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for r in conn.execute(
            "SELECT * FROM execution_logs WHERE entity_type = 'order' ORDER BY id DESC"
        ):
            logs_by_order[r["entity_id"]].append(row_to_dict(r))

        items = []
        counts = {"all": 0, "pending_confirm": 0, "scheduled": 0, "pending_schedule": 0}
        for r in conn.execute("SELECT * FROM orders ORDER BY created_at DESC, id"):
            o = row_to_dict(r)
            o["tags"] = json.loads(o.pop("tags_json"))
            o["block_reasons"] = json.loads(o.pop("block_reasons_json"))
            o["is_non_standard"] = bool(o["is_non_standard"])
            o["is_urgent"] = bool(o["is_urgent"])
            o["drawing_confirmed"] = bool(o["drawing_confirmed"])
            o["material_ready"] = bool(o["material_ready"])
            o["checklist_confirmed"] = bool(o["checklist_confirmed"])

            ot = sorted(tasks_by_order.get(o["id"], []), key=lambda x: x["seq"])
            o["tasks"] = ot
            o["routing"] = products_map.get(o["product_code"], {}).get("routing", [])
            o["planned_finish"] = ot[-1]["planned_finish"] if ot else ""
            o["predicted_finish"] = ot[-1]["predicted_finish"] if ot else ""
            o["is_late"] = any(t["is_late"] for t in ot)
            o["confirm_logs"] = logs_by_order.get(o["id"], [])

            counts["all"] += 1
            if o["status"] == "pending_confirm":
                counts["pending_confirm"] += 1
            elif o["status"] in ("scheduled", "in_progress", "completed"):
                counts["scheduled"] += 1
            else:
                counts["pending_schedule"] += 1

            if status == "pending_confirm" and o["status"] != "pending_confirm":
                continue
            if status == "scheduled" and o["status"] not in ("scheduled", "in_progress", "completed"):
                continue
            items.append(o)

        return {"counts": counts, "items": items, "active_version_id": pub["version_id"] if pub else ""}


@app.post("/api/v1/orders")
def create_order(req: OrderCreateRequest) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        prod_row = conn.execute(
            "SELECT * FROM products_routings WHERE product_code = ?", (req.product_code,)
        ).fetchone()
        if not prod_row:
            raise HTTPException(status_code=400, detail=f"产品编码 {req.product_code} 不存在")
        prod = row_to_dict(prod_row)

        oid = req.id
        if not oid:
            existing = conn.execute("SELECT id FROM orders WHERE id LIKE 'WO-2611-%'").fetchall()
            max_n = 0
            for r in existing:
                try:
                    max_n = max(max_n, int(r["id"].split("-")[-1]))
                except ValueError:
                    pass
            oid = f"WO-2611-{max_n + 1:03d}"

        merged_tags = list(dict.fromkeys(req.tags or json.loads(prod["default_tags_json"])))
        if req.is_non_standard and "非标" not in merged_tags:
            merged_tags.insert(0, "非标")

        # 同步新特征标签进入标签词典
        tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
        for t in merged_tags:
            if t not in tag_dict:
                tag_dict.append(t)
        set_setting(conn, "tag_dictionary", tag_dict)

        # 若当前启用了专属规则库且规则库中存在匹配的启用门禁规则，立即标记初始状态为 pending_confirm
        strat = get_setting(conn, "strategy") or {}
        init_status = "pending_schedule"
        init_blocks: list[dict[str, Any]] = []
        if strat.get("rules_global_enabled", True):
            candidate_order = {
                "id": oid,
                "customer_name": req.customer_name,
                "customer_level": req.customer_level,
                "product_code": prod["product_code"],
                "product_family": prod["product_family"],
                "material": prod["material"],
                "mold_family": prod["mold_family"],
                "is_non_standard": req.is_non_standard,
                "is_urgent": req.is_urgent,
                "drawing_confirmed": req.drawing_confirmed,
                "checklist_confirmed": req.checklist_confirmed,
                "tags": merged_tags,
            }
            for r_row in conn.execute(
                "SELECT * FROM rules WHERE enabled = 1 AND category = 'pre_check' ORDER BY rule_code"
            ):
                r_cond = json.loads(r_row["condition_json"])
                r_act = json.loads(r_row["action_json"])
                if match_rule_condition(r_cond, candidate_order):
                    init_status = "pending_confirm"
                    init_blocks.append(
                        {
                            "rule_code": r_row["rule_code"],
                            "rule_name": r_row["name"],
                            "category": r_row["category"],
                            "reason": r_act.get("block_reason") or r_row["description"],
                        }
                    )

        conn.execute(
            """
            INSERT INTO orders(
                id, source, customer_name, customer_level,
                product_code, product_name, product_family, material, mold_family,
                quantity, due_date, is_non_standard, is_urgent, tags_json,
                drawing_confirmed, drawing_no, material_ready, material_ready_time,
                checklist_confirmed, status, block_reasons_json,
                confirm_note, confirmed_by, confirmed_at, raw_text, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?, ?)
            """,
            (
                oid,
                req.source,
                req.customer_name,
                req.customer_level,
                prod["product_code"],
                prod["name"],
                prod["product_family"],
                prod["material"],
                prod["mold_family"],
                req.quantity,
                req.due_date,
                1 if req.is_non_standard else 0,
                1 if req.is_urgent else 0,
                json.dumps(merged_tags, ensure_ascii=False),
                1 if req.drawing_confirmed else 0,
                req.drawing_no,
                1 if req.material_ready else 0,
                req.material_ready_time,
                1 if req.checklist_confirmed else 0,
                init_status,
                json.dumps(init_blocks, ensure_ascii=False),
                req.raw_text,
                ts,
                ts,
            ),
        )

        _mark_dirty(conn, f"新增工单 {oid}（{req.customer_name} · {prod['name']}），建议立即排产")
        add_log(
            conn,
            log_type="order_create",
            entity_type="order",
            entity_id=oid,
            summary=f"新建工单 {oid}（来源：{req.source}，客户：{req.customer_name}，数量：{req.quantity}）",
            detail={"tags": merged_tags, "drawing_confirmed": req.drawing_confirmed},
        )
        return {"ok": True, "order_id": oid, "status": init_status, "block_reasons": init_blocks}


@app.put("/api/v1/orders/{order_id}")
def update_order(order_id: str, req: OrderUpdateRequest) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"工单 {order_id} 不存在")
        o = row_to_dict(row)

        pcode = req.product_code if req.product_code is not None else o["product_code"]
        prod_row = conn.execute(
            "SELECT * FROM products_routings WHERE product_code = ?", (pcode,)
        ).fetchone()
        if not prod_row:
            raise HTTPException(status_code=400, detail=f"产品编码 {pcode} 不存在")
        prod = row_to_dict(prod_row)

        prod_changed = req.product_code is not None and req.product_code != o["product_code"]
        tags = (
            list(dict.fromkeys([t.strip() for t in req.tags if t.strip()]))
            if req.tags is not None
            else (json.loads(prod["default_tags_json"]) if prod_changed else json.loads(o["tags_json"]))
        )
        is_ns = req.is_non_standard if req.is_non_standard is not None else bool(o["is_non_standard"])
        is_urg = req.is_urgent if req.is_urgent is not None else bool(o["is_urgent"])
        dwg_ok = req.drawing_confirmed if req.drawing_confirmed is not None else bool(o["drawing_confirmed"])
        dwg_no = req.drawing_no if req.drawing_no is not None else o["drawing_no"]
        mat_ok = req.material_ready if req.material_ready is not None else bool(o["material_ready"])
        mat_time = req.material_ready_time if req.material_ready_time is not None else o["material_ready_time"]
        chk_ok = req.checklist_confirmed if req.checklist_confirmed is not None else bool(o["checklist_confirmed"])

        if is_ns and "非标" not in tags:
            tags.insert(0, "非标")

        tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
        for t in tags:
            if t not in tag_dict:
                tag_dict.append(t)
        set_setting(conn, "tag_dictionary", tag_dict)

        conn.execute(
            """
            UPDATE orders
            SET customer_name = ?, customer_level = ?,
                product_code = ?, product_name = ?, product_family = ?,
                material = ?, mold_family = ?, quantity = ?, due_date = ?,
                is_non_standard = ?, is_urgent = ?, tags_json = ?,
                drawing_confirmed = ?, drawing_no = ?, material_ready = ?,
                material_ready_time = ?, checklist_confirmed = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                req.customer_name if req.customer_name is not None else o["customer_name"],
                req.customer_level if req.customer_level is not None else o["customer_level"],
                prod["product_code"],
                prod["name"],
                prod["product_family"],
                prod["material"],
                prod["mold_family"],
                req.quantity if req.quantity is not None else o["quantity"],
                req.due_date if req.due_date is not None else o["due_date"],
                1 if is_ns else 0,
                1 if is_urg else 0,
                json.dumps(tags, ensure_ascii=False),
                1 if dwg_ok else 0,
                dwg_no,
                1 if mat_ok else 0,
                mat_time,
                1 if chk_ok else 0,
                ts,
                order_id,
            ),
        )
        _mark_dirty(conn, f"工单 {order_id} 信息已更新，建议重新排产")
        add_log(
            conn,
            log_type="order_update",
            entity_type="order",
            entity_id=order_id,
            summary=f"编辑生产工单 {order_id}",
        )
        return {"ok": True, "order_id": order_id}


@app.delete("/api/v1/orders/{order_id}")
def delete_order(order_id: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"工单 {order_id} 不存在")
        locked = conn.execute(
            "SELECT 1 FROM plan_tasks WHERE order_id = ? AND is_locked = 1 LIMIT 1",
            (order_id,),
        ).fetchone()
        if locked:
            raise HTTPException(
                status_code=400,
                detail=f"工单 {order_id} 存在已开工锁定工序，禁止删除",
            )
        conn.execute("DELETE FROM plan_tasks WHERE order_id = ?", (order_id,))
        conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
        _mark_dirty(conn, f"工单 {order_id} 已删除，建议重新排产")
        add_log(
            conn,
            log_type="order_delete",
            entity_type="order",
            entity_id=order_id,
            summary=f"删除生产工单 {order_id}",
        )
        return {"ok": True, "order_id": order_id}


@app.post("/api/v1/orders/{order_id}/confirm")
def confirm_order(order_id: str, req: OrderConfirmRequest) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"工单 {order_id} 不存在")
        dwg_no = req.drawing_no if req.drawing_no is not None else (row["drawing_no"] or "DWG-CONFIRMED-B")
        conn.execute(
            """
            UPDATE orders
            SET drawing_confirmed = ?, checklist_confirmed = ?, material_ready = ?,
                drawing_no = ?, status = 'pending_schedule', block_reasons_json = '[]',
                confirm_note = ?, confirmed_by = ?, confirmed_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                1 if req.confirm_drawing else row["drawing_confirmed"],
                1 if req.confirm_checklist else row["checklist_confirmed"],
                1 if req.confirm_material else row["material_ready"],
                dwg_no,
                req.note,
                req.operator,
                ts,
                ts,
                order_id,
            ),
        )
        _mark_dirty(conn, f"工单 {order_id} 已由 {req.operator} 确认放行，建议立即排产")
        add_log(
            conn,
            log_type="order_confirm",
            entity_type="order",
            entity_id=order_id,
            operator=req.operator,
            summary=f"人工确认放行工单 {order_id}（图号：{dwg_no}，说明：{req.note}）",
            detail={"drawing_no": dwg_no, "note": req.note},
        )
        return {"ok": True, "order_id": order_id, "confirmed_at": ts, "status": "pending_schedule"}


# ==================== 4. 规则与策略配置 ====================


@app.get("/api/v1/rules")
def list_rules() -> dict[str, Any]:
    with db_session() as conn:
        strat = get_setting(conn, "strategy") or {}
        rules = []
        for r in conn.execute("SELECT * FROM rules ORDER BY rule_code"):
            d = row_to_dict(r)
            d["condition"] = json.loads(d.pop("condition_json"))
            d["action"] = json.loads(d.pop("action_json"))
            d["enabled"] = bool(d["enabled"])
            rules.append(d)
        return {
            "global_enabled": bool(strat.get("rules_global_enabled", True)),
            "rules": rules,
            "tag_dictionary": get_setting(conn, "tag_dictionary") or [],
        }


@app.post("/api/v1/rules")
def create_rule(req: RuleCreateRequest) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        code = req.rule_code
        if not code:
            existing = [r["rule_code"] for r in conn.execute("SELECT rule_code FROM rules")]
            max_i = 0
            for c in existing:
                digits = "".join(ch for ch in c if ch.isdigit())
                if digits:
                    max_i = max(max_i, int(digits))
            code = f"R-{max_i + 1:03d}"

        conn.execute(
            """
            INSERT INTO rules(
                rule_code, name, category, template_type,
                condition_json, action_json, description,
                enabled, hit_count, last_hit_at, source, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?)
            """,
            (
                code,
                req.name,
                req.category,
                req.template_type,
                json.dumps(req.condition, ensure_ascii=False),
                json.dumps(req.action, ensure_ascii=False),
                req.description,
                1 if req.enabled else 0,
                req.source,
                ts,
                ts,
            ),
        )

        # 自动将新特征标签注册进标签词典
        tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
        for t in list(req.new_tags) + list(req.condition.get("tags_any") or []) + list(req.condition.get("tags_all") or []):
            if t and t not in tag_dict:
                tag_dict.append(t)
        set_setting(conn, "tag_dictionary", tag_dict)

        # 若新增的是启用规则且当前非标规则库总开关处于关闭状态，自动开启确保立即生效
        if req.enabled:
            strat = get_setting(conn, "strategy") or {}
            if not strat.get("rules_global_enabled", True):
                strat["rules_global_enabled"] = True
                set_setting(conn, "strategy", strat)

        _mark_dirty(conn, f"新增非标规则 {code}（{req.name}），建议前往工单与排产重新排产验证生效")
        add_log(
            conn,
            log_type="rule_change",
            entity_type="rule",
            entity_id=code,
            summary=f"新增非标规则 {code}：{req.name}（来源：{req.source}）",
            detail={"condition": req.condition, "action": req.action, "new_tags": req.new_tags},
        )
        return {"ok": True, "rule_code": code, "tag_dictionary": tag_dict}


@app.patch("/api/v1/rules")
def patch_rules(req: RulePatchRequest) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        if req.global_enabled is not None:
            strat = get_setting(conn, "strategy") or {}
            strat["rules_global_enabled"] = bool(req.global_enabled)
            strat["data_dirty"] = True
            strat["dirty_reason"] = (
                "已开启「非标规则库」，前往生产工单点击立即排产查看门禁与约束效果"
                if req.global_enabled
                else "已关闭「非标规则库」，当前按基础工艺与排产策略排产，可点击立即排产对比"
            )
            set_setting(conn, "strategy", strat)
            add_log(
                conn,
                log_type="rule_change",
                entity_type="rule",
                entity_id="GLOBAL",
                summary=f"非标规则库全局开关已切换为：{'开启' if req.global_enabled else '关闭'}",
            )

        if req.rule_code:
            row = conn.execute("SELECT * FROM rules WHERE rule_code = ?", (req.rule_code,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"规则 {req.rule_code} 不存在")
            new_enabled = (1 if req.enabled else 0) if req.enabled is not None else row["enabled"]
            new_name = req.name if req.name is not None else row["name"]
            new_cat = req.category if req.category is not None else row["category"]
            new_tpl = req.template_type if req.template_type is not None else row["template_type"]
            new_desc = req.description if req.description is not None else row["description"]
            new_cond = json.dumps(req.condition, ensure_ascii=False) if req.condition is not None else row["condition_json"]
            new_act = json.dumps(req.action, ensure_ascii=False) if req.action is not None else row["action_json"]
            conn.execute(
                """
                UPDATE rules
                SET enabled = ?, name = ?, category = ?, template_type = ?,
                    description = ?, condition_json = ?, action_json = ?, updated_at = ?
                WHERE rule_code = ?
                """,
                (new_enabled, new_name, new_cat, new_tpl, new_desc, new_cond, new_act, ts, req.rule_code),
            )
            if req.condition is not None:
                tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
                for t in list(req.condition.get("tags_any") or []) + list(req.condition.get("tags_all") or []):
                    if t and t not in tag_dict:
                        tag_dict.append(t)
                set_setting(conn, "tag_dictionary", tag_dict)
            _mark_dirty(conn, f"规则 {req.rule_code}（{new_name}）已更新，建议前往生产工单重新排产")
            add_log(
                conn,
                log_type="rule_change",
                entity_type="rule",
                entity_id=req.rule_code,
                summary=f"更新规则 {req.rule_code}：{new_name}（{'启用' if new_enabled else '停用'}）",
            )
        return {"ok": True}


@app.patch("/api/v1/rules/{rule_code}")
def patch_single_rule(rule_code: str, req: RulePatchRequest) -> dict[str, Any]:
    req.rule_code = rule_code
    return patch_rules(req)


@app.delete("/api/v1/rules/{rule_code}")
def delete_single_rule(rule_code: str) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT name FROM rules WHERE rule_code = ?", (rule_code,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"规则 {rule_code} 不存在")
        conn.execute("DELETE FROM rules WHERE rule_code = ?", (rule_code,))
        _mark_dirty(conn, f"非标规则 {rule_code}（{row['name']}）已删除，建议前往生产工单重新排产")
        add_log(
            conn,
            log_type="rule_delete",
            entity_type="rule",
            entity_id=rule_code,
            summary=f"删除非标规则 {rule_code}：{row['name']}",
        )
        return {"ok": True, "rule_code": rule_code}


@app.get("/api/v1/strategy")
def get_strategy() -> dict[str, Any]:
    with db_session() as conn:
        return get_setting(conn, "strategy") or {}


@app.put("/api/v1/strategy")
def update_strategy(req: StrategyUpdateRequest) -> dict[str, Any]:
    with db_session() as conn:
        strat = get_setting(conn, "strategy") or {}
        if req.mode is not None:
            if req.mode not in ("delivery", "efficiency", "balanced"):
                raise HTTPException(status_code=400, detail="无效排产策略模式")
            strat["mode"] = req.mode
        if req.constraints is not None:
            cur = strat.get("constraints", {})
            cur.update(req.constraints)
            # 底层物理底线约束强制始终生效，禁止通过接口关闭
            cur["capacity_limit"] = True
            cur["process_sequence"] = True
            strat["constraints"] = cur
        if req.rules_global_enabled is not None:
            strat["rules_global_enabled"] = req.rules_global_enabled
        strat["data_dirty"] = True
        strat["dirty_reason"] = "排产策略或通用约束配置已更新，建议立即排产"
        set_setting(conn, "strategy", strat)
        add_log(
            conn,
            log_type="strategy_update",
            entity_type="system",
            entity_id="strategy",
            summary=f"更新排产策略：{strat.get('mode')}，规则库{'开启' if strat.get('rules_global_enabled') else '关闭'}",
            detail=strat,
        )
        return strat


# ==================== 5. 排产与模拟求解 ====================


@app.get("/api/v1/plans")
def list_plans() -> dict[str, Any]:
    with db_session() as conn:
        items = []
        for r in conn.execute("SELECT * FROM plan_versions ORDER BY is_published DESC, created_at DESC"):
            d = row_to_dict(r)
            d["summary_kpi"] = json.loads(d.pop("summary_kpi_json"))
            d["blocked_orders"] = json.loads(d.pop("blocked_orders_json"))
            d["rule_hits_summary"] = json.loads(d.pop("rule_hits_summary_json"))
            d["comparison_meta"] = json.loads(d.pop("comparison_meta_json"))
            d["rules_enabled"] = bool(d["rules_enabled"])
            d["is_baseline"] = bool(d["is_baseline"])
            d["is_published"] = bool(d["is_published"])
            items.append(d)
        return {"items": items}


@app.post("/api/v1/plans/schedule")
def create_schedule(req: ScheduleRequest) -> dict[str, Any]:
    with db_session() as conn:
        result = run_and_save_schedule(
            conn,
            strategy_mode=req.strategy_mode,
            rules_enabled=req.rules_enabled,
            scene_type=req.scene_type,
            publish=req.publish,
        )
        return result


@app.post("/api/v1/plans/rush-insert")
def simulate_rush_insert(req: RushInsertRequest) -> dict[str, Any]:
    with db_session() as conn:
        try:
            return run_rush_insert_comparison(
                conn,
                order_id=req.order_id,
                target_due_date=req.target_due_date,
                force_confirm_drawing=req.force_confirm_drawing,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/plans/ctp")
def simulate_ctp(req: CtpRequest) -> dict[str, Any]:
    with db_session() as conn:
        try:
            return run_ctp_comparison(
                conn,
                customer_name=req.customer_name,
                customer_level=req.customer_level,
                product_code=req.product_code,
                quantity=req.quantity,
                desired_due_date=req.desired_due_date,
                is_non_standard=req.is_non_standard,
                tags=req.tags,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/v1/plans/{version_id}")
def get_plan_detail(version_id: str) -> dict[str, Any]:
    with db_session() as conn:
        if version_id == "active":
            ver_d = _get_published_version(conn)
            if not ver_d:
                raise HTTPException(status_code=404, detail="当前无生效排产计划")
        else:
            row = conn.execute("SELECT * FROM plan_versions WHERE version_id = ?", (version_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=404, detail=f"计划版本 {version_id} 不存在")
            ver_d = row_to_dict(row)
            ver_d["summary_kpi"] = json.loads(ver_d.pop("summary_kpi_json"))
            ver_d["blocked_orders"] = json.loads(ver_d.pop("blocked_orders_json"))
            ver_d["rule_hits_summary"] = json.loads(ver_d.pop("rule_hits_summary_json"))
            ver_d["comparison_meta"] = json.loads(ver_d.pop("comparison_meta_json"))
            ver_d["rules_enabled"] = bool(ver_d["rules_enabled"])
            ver_d["is_baseline"] = bool(ver_d["is_baseline"])
            ver_d["is_published"] = bool(ver_d["is_published"])

        machines = []
        for r in conn.execute("SELECT * FROM machines ORDER BY code"):
            m = row_to_dict(r)
            m["shift_calendar"] = json.loads(m.pop("shift_calendar_json"))
            m["unavailable_windows"] = json.loads(m.pop("unavailable_windows_json"))
            machines.append(m)

        tasks = _load_plan_tasks_enriched(conn, ver_d["version_id"])
        utilization = _build_utilization_matrix(machines, tasks, num_days=5)

        return {
            "version": ver_d,
            "horizon_start": HORIZON_START_ISO,
            "machines": machines,
            "tasks": tasks,
            "utilization": utilization,
        }


@app.post("/api/v1/plans/{version_id}/publish")
def publish_plan(version_id: str) -> dict[str, Any]:
    ts = now_str()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM plan_versions WHERE version_id = ?", (version_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"计划版本 {version_id} 不存在")

        meta = json.loads(row["comparison_meta_json"] or "{}")
        # 若发布的是紧急插单方案，同步更新该急单的目标交期与紧急标记
        if row["scene_type"] == "RUSH_INSERT" and meta.get("rush_order_id"):
            conn.execute(
                """
                UPDATE orders
                SET due_date = ?, is_urgent = 1, drawing_confirmed = 1,
                    status = 'scheduled', block_reasons_json = '[]', updated_at = ?
                WHERE id = ?
                """,
                (meta["target_due_date"], ts, meta["rush_order_id"]),
            )

        # 若发布的是 CTP 方案，自动将询单转正为正式生产工单并更新任务归属
        if row["scene_type"] == "CTP" and meta.get("inquiry"):
            inq = meta["inquiry"]
            existing = conn.execute("SELECT id FROM orders WHERE id LIKE 'WO-2611-%'").fetchall()
            max_n = max((int(r["id"].split("-")[-1]) for r in existing if r["id"].split("-")[-1].isdigit()), default=8)
            new_oid = f"WO-2611-{max_n + 1:03d}"
            prod = row_to_dict(
                conn.execute("SELECT * FROM products_routings WHERE product_code = ?", (inq["product_code"],)).fetchone()
            )
            conn.execute(
                """
                INSERT INTO orders(
                    id, source, customer_name, customer_level,
                    product_code, product_name, product_family, material, mold_family,
                    quantity, due_date, is_non_standard, is_urgent, tags_json,
                    drawing_confirmed, drawing_no, material_ready, material_ready_time,
                    checklist_confirmed, status, block_reasons_json,
                    confirm_note, confirmed_by, confirmed_at, raw_text, created_at, updated_at
                ) VALUES (?, 'ctp_adopt', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, 1, 'CTP-CONFIRMED', 1, ?, 1, 'scheduled', '[]', '', '', '', '', ?, ?)
                """,
                (
                    new_oid,
                    inq["customer_name"],
                    inq["customer_level"],
                    prod["product_code"],
                    prod["name"],
                    prod["product_family"],
                    prod["material"],
                    prod["mold_family"],
                    int(inq["quantity"]),
                    inq["desired_due_date"],
                    json.dumps(inq.get("tags", []), ensure_ascii=False),
                    HORIZON_START_ISO,
                    ts,
                    ts,
                ),
            )
            conn.execute(
                "UPDATE plan_tasks SET order_id = ? WHERE version_id = ? AND order_id = 'INQ-CTP-NEW'",
                (new_oid, version_id),
            )

        conn.execute("UPDATE plan_versions SET is_published = 0")
        conn.execute(
            "UPDATE plan_versions SET is_published = 1, published_at = ? WHERE version_id = ?",
            (ts, version_id),
        )

        # 同步工单排产状态
        scheduled_ids = {
            r["order_id"]
            for r in conn.execute("SELECT DISTINCT order_id FROM plan_tasks WHERE version_id = ?", (version_id,))
        }
        blocked_map = {b["order_id"]: b["reasons"] for b in json.loads(row["blocked_orders_json"] or "[]")}
        for o in conn.execute("SELECT id, status FROM orders"):
            if o["status"] == "completed":
                continue
            if o["id"] in blocked_map:
                conn.execute(
                    "UPDATE orders SET status = 'pending_confirm', block_reasons_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(blocked_map[o["id"]], ensure_ascii=False), ts, o["id"]),
                )
            elif o["id"] in scheduled_ids:
                st = "in_progress" if o["status"] == "in_progress" else "scheduled"
                conn.execute(
                    "UPDATE orders SET status = ?, block_reasons_json = '[]', updated_at = ? WHERE id = ?",
                    (st, ts, o["id"]),
                )

        strat = get_setting(conn, "strategy") or {}
        if strat:
            strat["data_dirty"] = False
            strat["dirty_reason"] = ""
            set_setting(conn, "strategy", strat)

        add_log(
            conn,
            log_type="plan_publish",
            entity_type="plan",
            entity_id=version_id,
            summary=f"正式采纳并发布排产版本 {version_id}（{row['label']}）",
        )
        return {"ok": True, "version_id": version_id, "published_at": ts}


@app.post("/api/v1/plans/{version_id}/dispatch")
def dispatch_plan_to_workshop(version_id: str) -> dict[str, Any]:
    with db_session() as conn:
        cur = conn.execute(
            """
            UPDATE plan_tasks
            SET execution_status = 'dispatched'
            WHERE version_id = ? AND execution_status = 'pending'
            """,
            (version_id,),
        )
        add_log(
            conn,
            log_type="plan_dispatch",
            entity_type="plan",
            entity_id=version_id,
            summary=f"已将版本 {version_id} 的 {cur.rowcount} 道工序任务一键下发车间执行",
        )
        return {"ok": True, "version_id": version_id, "dispatched_count": cur.rowcount}


@app.get("/api/v1/plans/{version_id}/export")
def download_plan_excel(version_id: str) -> Response:
    with db_session() as conn:
        try:
            data = export_plan_excel(conn, version_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="huagu_plan_{version_id}.xlsx"'},
    )


# ==================== 6. 生产执行与 MES 回调 ====================


@app.get("/api/v1/execution/tasks")
def get_execution_tasks() -> dict[str, Any]:
    with db_session() as conn:
        pub = _get_published_version(conn)
        machines = []
        for r in conn.execute("SELECT * FROM machines ORDER BY code"):
            m = row_to_dict(r)
            m["shift_calendar"] = json.loads(m.pop("shift_calendar_json"))
            m["unavailable_windows"] = json.loads(m.pop("unavailable_windows_json"))
            machines.append(m)

        tasks = _load_plan_tasks_enriched(conn, pub["version_id"]) if pub else []
        # 展示所有已下发/执行中/已完成/异常任务；若尚未手动下发则自动包含首两批任务
        exec_tasks = [
            t
            for t in tasks
            if t["execution_status"] in ("dispatched", "in_progress", "completed", "delayed", "interrupted")
            or t["seq"] <= 30
        ]
        mes_logs = [
            {**row_to_dict(r), "detail": json.loads(r["detail_json"])}
            for r in conn.execute(
                "SELECT * FROM execution_logs WHERE log_type LIKE 'mes_%' OR log_type LIKE 'machine_%' ORDER BY id DESC LIMIT 15"
            )
        ]
        has_deviation = any(
            t["delay_minutes"] > 0 or t["execution_status"] in ("delayed", "interrupted")
            for t in tasks
        ) or any(m["status"] == "down" for m in machines)

        return {
            "active_version": pub,
            "machines": machines,
            "tasks": exec_tasks,
            "has_deviation": has_deviation,
            "mes_logs": mes_logs,
        }


@app.post("/api/v1/mes/events")
def receive_mes_event(req: MesEventRequest) -> dict[str, Any]:
    """统一承接手工报工、一键模拟 MES 回传与未来真实 MES 回调（支持 event_key 幂等保护）。"""
    ts = now_str()
    with db_session() as conn:
        # 幂等去重校验
        if req.event_key:
            dup = conn.execute(
                "SELECT id, summary FROM execution_logs WHERE event_key = ?", (req.event_key,)
            ).fetchone()
            if dup:
                return {"ok": True, "idempotent_hit": True, "message": dup["summary"]}

        pub = _get_published_version(conn)
        if not pub:
            raise HTTPException(status_code=400, detail="当前无已发布计划，无法接收报工事件")
        vid = pub["version_id"]

        # 1. 机台故障中断 / 恢复事件
        if req.event_type in ("machine_down", "machine_recover"):
            mc = req.machine_code or "H2"
            m_row = conn.execute("SELECT * FROM machines WHERE code = ?", (mc,)).fetchone()
            if not m_row:
                raise HTTPException(status_code=404, detail=f"机台 {mc} 不存在")
            windows = json.loads(m_row["unavailable_windows_json"])
            if req.event_type == "machine_down":
                note = req.note or "MES 回传：主轴异常停机检修（预计停机 4 小时）"
                # 添加一个明确的故障停机窗，便于甘特图与动态重排避让
                windows.append(
                    {
                        "start": "2026-11-30 13:00",
                        "end": "2026-11-30 17:30",
                        "reason": f"机台故障中断：{note}",
                    }
                )
                conn.execute(
                    """
                    UPDATE machines
                    SET status = 'down', status_note = ?, unavailable_windows_json = ?, updated_at = ?
                    WHERE code = ?
                    """,
                    (note, json.dumps(windows, ensure_ascii=False), ts, mc),
                )
                # 标记该机台上未完工的后续任务为 interrupted
                conn.execute(
                    """
                    UPDATE plan_tasks
                    SET execution_status = 'interrupted', exception_note = ?
                    WHERE version_id = ? AND machine_code = ? AND is_locked = 0 AND execution_status != 'completed'
                    """,
                    (note, vid, mc),
                )
                summary = f"MES 回传机台异常：{mc} 故障中断（{note}），待动态重排切机"
                _mark_dirty(conn, f"机台 {mc} 发生故障中断，建议立即动态重排")
            else:
                windows = [w for w in windows if "故障" not in (w.get("reason") or "")]
                conn.execute(
                    """
                    UPDATE machines
                    SET status = 'normal', status_note = '已修复恢复运行', unavailable_windows_json = ?, updated_at = ?
                    WHERE code = ?
                    """,
                    (json.dumps(windows, ensure_ascii=False), ts, mc),
                )
                conn.execute(
                    """
                    UPDATE plan_tasks
                    SET execution_status = 'dispatched', exception_note = ''
                    WHERE version_id = ? AND machine_code = ? AND execution_status = 'interrupted'
                    """,
                    (vid, mc),
                )
                summary = f"机台 {mc} 已恢复正常运行"
                _mark_dirty(conn, f"机台 {mc} 已恢复正常，可重新优化排产")

            add_log(
                conn,
                log_type=req.event_type,
                entity_type="machine",
                entity_id=mc,
                operator=req.operator,
                summary=summary,
                detail={"note": req.note},
                event_key=req.event_key,
            )
            return {"ok": True, "summary": summary, "machine_code": mc}

        # 2. 工序级报工事件（start / report / complete / delay）
        task_row = None
        if req.task_id is not None:
            task_row = conn.execute(
                "SELECT * FROM plan_tasks WHERE id = ? AND version_id = ?", (req.task_id, vid)
            ).fetchone()
        elif req.order_id and req.seq is not None:
            task_row = conn.execute(
                "SELECT * FROM plan_tasks WHERE version_id = ? AND order_id = ? AND seq = ?",
                (vid, req.order_id, req.seq),
            ).fetchone()
        else:
            # 演示快捷模拟：自动定位当前正在开工或首条未完工任务
            task_row = conn.execute(
                """
                SELECT * FROM plan_tasks
                WHERE version_id = ? AND execution_status IN ('in_progress', 'dispatched')
                ORDER BY CASE WHEN execution_status = 'in_progress' THEN 0 ELSE 1 END, process_start
                LIMIT 1
                """,
                (vid,),
            ).fetchone()

        if not task_row:
            raise HTTPException(status_code=404, detail="未找到匹配的排产工序任务")

        t = row_to_dict(task_row)
        order_row = conn.execute("SELECT * FROM orders WHERE id = ?", (t["order_id"],)).fetchone()
        due_min = dt_to_min(parse_dt(order_row["due_date"])) if order_row else 999999

        new_status = t["execution_status"]
        new_locked = t["is_locked"]
        new_comp_qty = req.completed_qty if req.completed_qty is not None else t["completed_qty"]
        new_actual_min = req.actual_minutes if req.actual_minutes is not None else t["actual_minutes"]
        new_delay = t["delay_minutes"]
        new_pred = t["predicted_finish"]
        new_actual_fin = t["actual_finish"]
        exc_note = req.note or t["exception_note"]

        if req.event_type == "start":
            new_status = "in_progress"
            new_locked = 1
            conn.execute("UPDATE orders SET status = 'in_progress', updated_at = ? WHERE id = ?", (ts, t["order_id"]))
            summary = f"报工开工：{t['order_id']} {t['op_name']}（{t['machine_code']}）已锁定保护"
        elif req.event_type == "complete":
            new_status = "completed"
            new_locked = 1
            new_comp_qty = t["target_qty"]
            new_actual_fin = t["predicted_finish"]
            summary = f"报工完工：{t['order_id']} {t['op_name']} 完工 {new_comp_qty} 件"
        elif req.event_type == "delay":
            add_delay = int(req.delay_minutes or 60)
            new_delay = int(t["delay_minutes"]) + add_delay
            new_status = "delayed"
            new_locked = 1  # 已在执行中产生偏差，严格锁定保护不挪机
            pred_min = dt_to_min(parse_dt(t["predicted_finish"])) + add_delay
            new_pred = min_to_str(pred_min)
            exc_note = req.note or f"MES 回传工序延期 +{add_delay} 分钟（换刀/调机耗时超预期）"
            summary = f"MES 回传延期：{t['order_id']} {t['op_name']} 延期 {add_delay} 分钟，预计完工推迟至 {new_pred}"

            # 顺延同工单后续工序的「报工后最新预测完工」
            later_rows = conn.execute(
                "SELECT id, predicted_finish FROM plan_tasks WHERE version_id = ? AND order_id = ? AND seq > ? ORDER BY seq",
                (vid, t["order_id"], t["seq"]),
            ).fetchall()
            for lr in later_rows:
                l_pred_m = dt_to_min(parse_dt(lr["predicted_finish"])) + add_delay
                l_tard = max(0, l_pred_m - due_min)
                conn.execute(
                    "UPDATE plan_tasks SET predicted_finish = ?, is_late = ?, tardiness_minutes = ? WHERE id = ?",
                    (min_to_str(l_pred_m), 1 if l_tard > 0 else 0, l_tard, lr["id"]),
                )
            _mark_dirty(conn, f"工单 {t['order_id']} {t['op_name']} 报工延期 {add_delay}m，建议一键动态重排")
        else:
            # report 常规进度报工
            new_status = "in_progress"
            new_locked = 1
            if req.delay_minutes and req.delay_minutes > 0:
                new_delay += int(req.delay_minutes)
                pred_min = dt_to_min(parse_dt(t["predicted_finish"])) + int(req.delay_minutes)
                new_pred = min_to_str(pred_min)
            summary = f"进度报工：{t['order_id']} {t['op_name']} 已报完工 {new_comp_qty}/{t['target_qty']} 件"

        tard_m = max(0, dt_to_min(parse_dt(new_pred)) - due_min)
        conn.execute(
            """
            UPDATE plan_tasks
            SET execution_status = ?, is_locked = ?, completed_qty = ?,
                actual_minutes = ?, delay_minutes = ?, predicted_finish = ?,
                actual_finish = ?, is_late = ?, tardiness_minutes = ?, exception_note = ?
            WHERE id = ?
            """,
            (
                new_status,
                new_locked,
                new_comp_qty,
                new_actual_min,
                new_delay,
                new_pred,
                new_actual_fin,
                1 if tard_m > 0 else 0,
                tard_m,
                exc_note,
                t["id"],
            ),
        )

        add_log(
            conn,
            log_type=f"mes_{req.event_type}",
            entity_type="task",
            entity_id=f"{t['order_id']}#{t['seq']}",
            operator=req.operator,
            summary=summary,
            detail={
                "task_id": t["id"],
                "order_id": t["order_id"],
                "seq": t["seq"],
                "delay_minutes": new_delay,
                "predicted_finish": new_pred,
            },
            event_key=req.event_key,
        )
        return {
            "ok": True,
            "summary": summary,
            "task_id": t["id"],
            "order_id": t["order_id"],
            "predicted_finish": new_pred,
            "is_locked": bool(new_locked),
        }


# ==================== 7. 左侧华固 AI 排产助手 & 演示重置 ====================


@app.post("/api/v1/agent/parse-order")
def api_agent_parse_order(req: AgentTextRequest) -> dict[str, Any]:
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="请输入非标订单描述文本")
    with db_session() as conn:
        draft = parse_order_text(conn, req.text)
    return {"ok": True, "draft_order": draft}


@app.post("/api/v1/agent/draft-rule")
def api_agent_draft_rule(req: AgentTextRequest) -> dict[str, Any]:
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="请口述或输入一条工艺/排产规则")
    with db_session() as conn:
        draft = draft_rule_from_speech(conn, req.text)
    return {"ok": True, "draft_rule": draft}


@app.post("/api/v1/agent/chat")
def api_agent_chat(req: AgentTextRequest) -> dict[str, Any]:
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="请输入问题")
    with db_session() as conn:
        reply = answer_traceable_chat(conn, req.text)
    return {"ok": True, **reply}


@app.get("/api/v1/agent/status")
def api_agent_status() -> dict[str, Any]:
    with db_session() as conn:
        return {"ok": True, **get_agent_status(conn)}


@app.post("/api/v1/agent/feedback")
def api_agent_feedback(req: AgentFeedbackRequest) -> dict[str, Any]:
    with db_session() as conn:
        res = record_order_feedback(
            conn,
            raw_text=req.raw_text,
            ai_draft=req.ai_draft,
            final_order=req.final_order,
            order_id=req.order_id,
        )
    return {"ok": True, **res}


@app.post("/api/v1/demo/reset")
def reset_demo_data() -> dict[str, Any]:
    vid = ensure_seeded_and_planned(force_reset=True)
    return {"ok": True, "version_id": vid, "message": "已重置为华固紧固件演示案例与 V1.0 初始基线计划"}


@app.get("/api/v1/logs")
def get_logs(limit: int = Query(30, ge=1, le=200)) -> dict[str, Any]:
    with db_session() as conn:
        rows = [
            {**row_to_dict(r), "detail": json.loads(r["detail_json"])}
            for r in conn.execute("SELECT * FROM execution_logs ORDER BY id DESC LIMIT ?", (limit,))
        ]
    return {"items": rows}


@app.get("/api/v1/health")
def health_check() -> dict[str, Any]:
    return {"ok": True, "service": "华固 AI 智能排产工作台", "version": "1.0.0"}


# ==================== 静态前端托管（离线单端口运行） ====================

if FRONTEND_DIST_DIR.exists() and (FRONTEND_DIST_DIR / "index.html").exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API 路径不存在")
        candidate = FRONTEND_DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))


def run_server() -> None:
    import uvicorn

    port = get_port()
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="info")


if __name__ == "__main__":
    run_server()
