"""openpyxl Excel 模板导出、上传校验、数据导入与排产计划导出模块。"""
from __future__ import annotations

import io
import json
import sqlite3
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill

from backend.config import DAILY_SHIFTS
from backend.db import add_log, get_setting, now_str, row_to_dict, set_setting
from backend.seed import _make_routing

HEADER_FILL = PatternFill(start_color="35457F", end_color="35457F", fill_type="solid")
SAMPLE_FILL = PatternFill(start_color="FEF9E7", end_color="FEF9E7", fill_type="solid")
HEADER_FONT = Font(name="PingFang SC", size=11, bold=True, color="FFFFFF")
BODY_FONT = Font(name="PingFang SC", size=10, color="202124")

MAX_IMPORT_ROWS = 5000

KIND_TO_ENTITIES: dict[str, list[str]] = {
    "all": ["orders", "machines", "products", "changeover", "materials"],
    "master": ["machines", "products", "changeover", "materials"],
    "orders": ["orders"],
    "machines": ["machines"],
    "products": ["products"],
    "changeover": ["changeover"],
    "materials": ["materials"],
}

ENTITY_TO_SHEET: dict[str, str] = {
    "orders": "生产工单",
    "machines": "机台与班次",
    "products": "产品与工序路线",
    "changeover": "换型时间矩阵",
    "materials": "原料库存",
}


def _style_sheet(
    ws,
    headers: list[str],
    rows: list[list[Any]],
    highlight_sample_rows: bool = False,
) -> None:
    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center")
    for idx, row in enumerate(rows):
        ws.append(row)
        for col_idx in range(1, len(headers) + 1):
            c = ws.cell(row=ws.max_row, column=col_idx)
            c.font = BODY_FONT
            if highlight_sample_rows and idx < 3:
                c.fill = SAMPLE_FILL
    for col in ws.columns:
        max_len = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max(max_len * 1.4 + 4, 12), 42)
    ws.row_dimensions[1].height = 24


def build_excel_template(conn: sqlite3.Connection, kind: str = "all") -> bytes:
    wb = Workbook()
    first = True
    entities = KIND_TO_ENTITIES.get(kind, KIND_TO_ENTITIES["all"])

    def add_sheet(title: str, headers: list[str], rows: list[list[Any]]) -> None:
        nonlocal first
        ws = wb.active if first else wb.create_sheet(title=title)
        ws.title = title
        first = False
        _style_sheet(ws, headers, rows, highlight_sample_rows=True)

    if "orders" in entities:
        orders = [row_to_dict(r) for r in conn.execute("SELECT * FROM orders ORDER BY id")]
        rows = [
            [
                o["id"],
                o["customer_name"],
                o["customer_level"],
                o["product_code"],
                o["quantity"],
                o["due_date"],
                "是" if o["is_non_standard"] else "否",
                "是" if o["is_urgent"] else "否",
                ",".join(json.loads(o["tags_json"])),
                "已确认" if o["drawing_confirmed"] else "未确认",
                o["drawing_no"],
            ]
            for o in orders[:3]
        ]
        add_sheet(
            "生产工单",
            [
                "工单号",
                "客户名称",
                "客户等级(VIP/A/B)",
                "产品编码",
                "数量",
                "约定交期(YYYY-MM-DD HH:MM)",
                "是否非标(是/否)",
                "是否紧急(是/否)",
                "特征标签(逗号分隔)",
                "图号确认(已确认/未确认)",
                "图号/工艺卡号",
            ],
            rows,
        )

    if "machines" in entities:
        machines = [row_to_dict(r) for r in conn.execute("SELECT * FROM machines ORDER BY code")]
        m_rows = []
        for m in machines[:3]:
            shifts = json.loads(m["shift_calendar_json"]) or DAILY_SHIFTS
            shift_str = ", ".join(f"{s[0]}-{s[1]}" for s in shifts if len(s) >= 2)
            windows = json.loads(m["unavailable_windows_json"]) or []
            win_str = "; ".join(
                f"{w.get('start', '')}~{w.get('end', '')}|{w.get('reason', '计划保养')}"
                for w in windows
                if w.get("start") and w.get("end")
            )
            m_rows.append(
                [
                    m["code"],
                    m["name"],
                    m["machine_group"],
                    m["workshop"],
                    shift_str,
                    win_str,
                    m["efficiency"],
                    m["status"],
                    m["status_note"],
                ]
            )
        add_sheet(
            "机台与班次",
            [
                "机台编码",
                "机台名称",
                "机台组",
                "工段",
                "每日班次(如 08:00-12:00, 13:00-17:30)",
                "计划保养窗(可选, 开始~结束|原因)",
                "效率系数",
                "状态(normal/down)",
                "备注",
            ],
            m_rows,
        )

    if "products" in entities:
        products = [row_to_dict(r) for r in conn.execute("SELECT * FROM products_routings ORDER BY product_code")]
        add_sheet(
            "产品与工序路线",
            ["产品编码", "产品名称", "产品族", "原料材质", "模具族", "默认特征标签(逗号分隔)", "冷镦节拍(分/千件)"],
            [
                [
                    p["product_code"],
                    p["name"],
                    p["product_family"],
                    p["material"],
                    p["mold_family"],
                    ",".join(json.loads(p["default_tags_json"])),
                    (json.loads(p["routing_json"]) or [{}])[0].get("std_min_per_k", 35),
                ]
                for p in products[:3]
            ],
        )

    if "changeover" in entities:
        changeovers = [row_to_dict(r) for r in conn.execute("SELECT * FROM changeover_matrix ORDER BY id")]
        add_sheet(
            "换型时间矩阵",
            ["机台组", "原模具族", "目标模具族", "换型分钟数", "说明"],
            [
                [c["machine_group"], c["from_family"], c["to_family"], c["changeover_minutes"], c["note"]]
                for c in changeovers[:3]
            ],
        )

    if "materials" in entities:
        mats = [row_to_dict(r) for r in conn.execute("SELECT * FROM materials_inventory ORDER BY material_code")]
        add_sheet(
            "原料库存",
            ["物料编码", "原料材质", "规格", "单位", "现货库存", "在途量", "预计到货日", "采购提前期(天)"],
            [
                [
                    m["material_code"],
                    m["name"],
                    m["spec"],
                    m["unit"],
                    m["on_hand"],
                    m["in_transit"],
                    m["eta_date"],
                    m["lead_time_days"],
                ]
                for m in mats[:3]
            ],
        )

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_orders_excel(conn: sqlite3.Connection) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "生产工单清单"
    orders = [row_to_dict(r) for r in conn.execute("SELECT * FROM orders ORDER BY id")]
    status_map = {
        "pending_confirm": "待确认",
        "pending_schedule": "待排产",
        "scheduled": "已排产",
        "in_progress": "执行中",
        "completed": "已完工",
    }
    rows = [
        [
            o["id"],
            o["customer_name"],
            o["customer_level"],
            o["product_code"],
            o["product_name"],
            o["quantity"],
            o["due_date"],
            "非标" if o["is_non_standard"] else "标准",
            "紧急" if o["is_urgent"] else "常规",
            ",".join(json.loads(o["tags_json"])),
            "已确认" if o["drawing_confirmed"] else "未确认",
            status_map.get(o["status"], o["status"]),
        ]
        for o in orders
    ]
    _style_sheet(
        ws,
        ["工单号", "客户名称", "客户等级", "产品编码", "产品名称", "数量", "约定交期", "类型", "紧急度", "特征标签", "图号确认", "当前状态"],
        rows,
    )
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def export_plan_excel(conn: sqlite3.Connection, version_id: str) -> bytes:
    ver = conn.execute("SELECT * FROM plan_versions WHERE version_id = ?", (version_id,)).fetchone()
    if not ver:
        raise ValueError(f"计划版本 {version_id} 不存在")
    ver_d = row_to_dict(ver)
    kpi = json.loads(ver_d["summary_kpi_json"])

    orders_map = {
        r["id"]: row_to_dict(r) for r in conn.execute("SELECT * FROM orders")
    }
    tasks = [
        row_to_dict(r)
        for r in conn.execute(
            "SELECT * FROM plan_tasks WHERE version_id = ? ORDER BY process_start, order_id, seq",
            (version_id,),
        )
    ]

    wb = Workbook()
    ws1 = wb.active
    ws1.title = "排产工序明细"
    task_rows = []
    for t in tasks:
        o = orders_map.get(t["order_id"], {})
        hits = json.loads(t["hit_rules_json"])
        hit_str = "；".join(f"[{h['rule_code']}] {h['effect']}" for h in hits)
        task_rows.append(
            [
                t["order_id"],
                o.get("customer_name", ""),
                o.get("product_name", ""),
                t["seq"],
                t["op_name"],
                t["machine_code"],
                t["machine_name"],
                t["setup_minutes"],
                t["process_start"],
                t["process_end"],
                t["planned_finish"],
                t["predicted_finish"],
                o.get("due_date", ""),
                "已锁定" if t["is_locked"] else ("逾期" if t["is_late"] else "正常"),
                hit_str,
            ]
        )
    _style_sheet(
        ws1,
        [
            "工单号",
            "客户名称",
            "产品名称",
            "工序号",
            "工序名称",
            "机台编码",
            "机台名称",
            "换模(分钟)",
            "加工开始",
            "加工结束",
            "原计划完工",
            "最新预计完工",
            "约定交期",
            "状态",
            "命中规则证据",
        ],
        task_rows,
    )

    ws2 = wb.create_sheet(title="版本指标汇总")
    _style_sheet(
        ws2,
        ["指标项", "数值"],
        [
            ["版本号", ver_d["version_id"]],
            ["版本说明", ver_d["label"]],
            ["场景类型", ver_d["scene_type"]],
            ["排产策略", ver_d["strategy_mode"]],
            ["是否启用非标规则库", "开启" if ver_d["rules_enabled"] else "关闭"],
            ["发布状态", "已发布" if ver_d["is_published"] else "未发布试算方案"],
            ["订单准交率 (%)", kpi.get("on_time_rate", 0)],
            ["机台平均产能利用率 (%)", kpi.get("avg_utilization", 0)],
            ["换型耗时占比 (%)", kpi.get("changeover_ratio", 0)],
            ["总换型耗时 (分钟)", kpi.get("total_changeover_min", 0)],
            ["已排工单数", kpi.get("scheduled_order_count", 0)],
            ["门禁拦截待确认单数", kpi.get("blocked_order_count", 0)],
        ],
    )

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _cell_str(row: tuple[Any, ...], idx: int, default: str = "") -> str:
    if idx >= len(row) or row[idx] is None:
        return default
    return str(row[idx]).strip()


def _is_empty_row(row: tuple[Any, ...] | None) -> bool:
    if not row:
        return True
    return all(v is None or str(v).strip() == "" for v in row)


def _parse_shift_calendar_str(raw: str) -> list[list[str]]:
    text = (raw or "").replace("，", ",").replace("；", ",").replace(";", ",").replace("～", "-").replace("~", "-").strip()
    if not text:
        return [list(s) for s in DAILY_SHIFTS]
    out: list[list[str]] = []
    for seg in text.split(","):
        seg = seg.strip()
        if not seg:
            continue
        parts = [p.strip() for p in seg.split("-")]
        if len(parts) != 2 or ":" not in parts[0] or ":" not in parts[1]:
            raise ValueError(f"班次时段「{seg}」格式无效，应为 HH:MM-HH:MM")
        sh, sm = map(int, parts[0].split(":"))
        eh, em = map(int, parts[1].split(":"))
        if not (0 <= sh <= 23 and 0 <= sm <= 59 and 0 <= eh <= 23 and 0 <= em <= 59):
            raise ValueError(f"班次时段「{seg}」时间超出范围")
        if (eh, em) <= (sh, sm):
            raise ValueError(f"班次时段「{seg}」结束时间必须晚于开始时间")
        out.append([f"{sh:02d}:{sm:02d}", f"{eh:02d}:{em:02d}"])
    if not out:
        return [list(s) for s in DAILY_SHIFTS]
    return out


def _parse_unavail_windows_str(raw: str) -> list[dict[str, str]]:
    text = (raw or "").replace("；", ";").strip()
    if not text:
        return []
    out: list[dict[str, str]] = []
    for seg in text.split(";"):
        seg = seg.strip()
        if not seg:
            continue
        reason = "计划保养"
        if "|" in seg:
            time_part, reason_part = seg.split("|", 1)
            reason = reason_part.strip() or "计划保养"
        else:
            time_part = seg
        sep = "~" if "~" in time_part else ("～" if "～" in time_part else "")
        if not sep:
            raise ValueError(f"保养窗「{seg}」格式无效，应为 YYYY-MM-DD HH:MM~YYYY-MM-DD HH:MM|原因")
        s_str, e_str = [p.strip() for p in time_part.split(sep, 1)]
        if len(s_str) < 10 or len(e_str) < 10:
            raise ValueError(f"保养窗「{seg}」起止时间不完整")
        out.append({"start": s_str, "end": e_str, "reason": reason})
    return out


def _parse_and_validate(
    conn: sqlite3.Connection,
    content: bytes,
    kind: str = "all",
) -> dict[str, Any]:
    wb = load_workbook(io.BytesIO(content), data_only=True)
    target_entities = KIND_TO_ENTITIES.get(kind, KIND_TO_ENTITIES["all"])

    products_map = {
        r["product_code"]: row_to_dict(r)
        for r in conn.execute("SELECT * FROM products_routings")
    }

    parsed_records: dict[str, list[dict[str, Any]]] = {
        "orders": [],
        "machines": [],
        "products": [],
        "changeover": [],
        "materials": [],
    }
    sheets_report: list[dict[str, Any]] = []
    missing_sheets: list[str] = []
    total_rows = 0
    valid_rows = 0
    error_rows = 0

    for entity in target_entities:
        sheet_name = ENTITY_TO_SHEET[entity]
        if sheet_name not in wb.sheetnames:
            missing_sheets.append(sheet_name)
            continue

        ws = wb[sheet_name]
        s_total = 0
        s_valid = 0
        s_errors = 0
        preview: list[dict[str, Any]] = []
        error_details: list[dict[str, Any]] = []

        for row_idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
            if _is_empty_row(row):
                continue
            s_total += 1
            total_rows += 1
            if total_rows > MAX_IMPORT_ROWS:
                s_errors += 1
                error_rows += 1
                error_details.append(
                    {"row_no": row_idx, "field": "行数限制", "message": f"超过单次最大导入上限 {MAX_IMPORT_ROWS} 条"}
                )
                break

            row_err: tuple[str, str] | None = None
            record: dict[str, Any] = {}
            summary = ""
            key_label = ""

            if entity == "orders":
                oid = _cell_str(row, 0)
                cust = _cell_str(row, 1)
                lvl = _cell_str(row, 2, "B").upper()
                pcode = _cell_str(row, 3)
                qty_raw = _cell_str(row, 4)
                due = _cell_str(row, 5)
                key_label = oid or f"第{row_idx}行"
                if not oid:
                    row_err = ("工单号", "工单号不能为空")
                elif not cust:
                    row_err = ("客户名称", "客户名称不能为空")
                elif lvl not in ("VIP", "A", "B"):
                    row_err = ("客户等级", f"客户等级「{lvl}」无效，仅支持 VIP / A / B")
                elif not pcode or pcode not in products_map:
                    row_err = ("产品编码", f"产品编码「{pcode or '空'}」在产品主数据中不存在")
                else:
                    try:
                        qty = int(float(qty_raw))
                        if qty <= 0:
                            row_err = ("数量", "工单数量必须大于 0")
                    except ValueError:
                        row_err = ("数量", f"数量「{qty_raw}」不是合法数字")
                    if not row_err and not due:
                        row_err = ("约定交期", "约定交期不能为空（格式如 2026-12-03 17:00）")
                if not row_err:
                    prod = products_map[pcode]
                    is_ns = 1 if _cell_str(row, 6) in ("是", "1", "true", "True", "非标") else 0
                    is_urg = 1 if _cell_str(row, 7) in ("是", "1", "true", "True", "紧急") else 0
                    raw_tags = _cell_str(row, 8).replace("，", ",")
                    tags = [t.strip() for t in raw_tags.split(",") if t.strip()]
                    if not tags:
                        tags = json.loads(prod["default_tags_json"])
                    dwg_ok = 0 if _cell_str(row, 9) in ("未确认", "否", "0", "false") else 1
                    dwg_no = _cell_str(row, 10)
                    record = {
                        "id": oid,
                        "customer_name": cust,
                        "customer_level": lvl,
                        "product_code": prod["product_code"],
                        "product_name": prod["name"],
                        "product_family": prod["product_family"],
                        "material": prod["material"],
                        "mold_family": prod["mold_family"],
                        "quantity": qty,
                        "due_date": due,
                        "is_non_standard": is_ns,
                        "is_urgent": is_urg,
                        "tags": tags,
                        "drawing_confirmed": dwg_ok,
                        "drawing_no": dwg_no,
                    }
                    summary = f"{cust} · {prod['name']} × {qty} 件（交期 {due}）"

            elif entity == "machines":
                code = _cell_str(row, 0)
                name = _cell_str(row, 1)
                mgroup = _cell_str(row, 2)
                workshop = _cell_str(row, 3)
                # 兼容新 9 列模板（含每日班次、计划保养窗）与旧 7 列模板
                has_calendar_cols = len(row) >= 9 or (":" in _cell_str(row, 4))
                if has_calendar_cols:
                    shift_raw = _cell_str(row, 4)
                    win_raw = _cell_str(row, 5)
                    eff_raw = _cell_str(row, 6, "1.0")
                    status = _cell_str(row, 7, "normal").lower()
                    note = _cell_str(row, 8)
                else:
                    shift_raw = ""
                    win_raw = ""
                    eff_raw = _cell_str(row, 4, "1.0")
                    status = _cell_str(row, 5, "normal").lower()
                    note = _cell_str(row, 6)
                key_label = code or f"第{row_idx}行"
                shifts: list[list[str]] = [list(s) for s in DAILY_SHIFTS]
                unavail: list[dict[str, str]] = []
                if not code:
                    row_err = ("机台编码", "机台编码不能为空")
                elif not name:
                    row_err = ("机台名称", "机台名称不能为空")
                elif not mgroup:
                    row_err = ("机台组", "机台组不能为空")
                elif not workshop:
                    row_err = ("工段", "所属工段不能为空")
                elif status not in ("normal", "down"):
                    row_err = ("状态", f"状态「{status}」无效，仅支持 normal 或 down")
                else:
                    try:
                        eff = float(eff_raw)
                        if eff <= 0 or eff > 3.0:
                            row_err = ("效率系数", "效率系数需在 0.1 ~ 3.0 之间")
                    except ValueError:
                        row_err = ("效率系数", f"效率系数「{eff_raw}」不是合法数字")
                    if not row_err and shift_raw:
                        try:
                            shifts = _parse_shift_calendar_str(shift_raw)
                        except ValueError as exc:
                            row_err = ("每日班次", str(exc))
                    if not row_err and win_raw:
                        try:
                            unavail = _parse_unavail_windows_str(win_raw)
                        except ValueError as exc:
                            row_err = ("计划保养窗", str(exc))
                if not row_err:
                    record = {
                        "code": code,
                        "name": name,
                        "machine_group": mgroup,
                        "workshop": workshop,
                        "shift_calendar": shifts,
                        "unavailable_windows": unavail,
                        "efficiency": eff,
                        "status": status,
                        "status_note": note,
                    }
                    summary = f"{name}（{mgroup} · {workshop}，效率 {eff}，班次 {len(shifts)} 段）"

            elif entity == "products":
                pcode = _cell_str(row, 0)
                pname = _cell_str(row, 1)
                pfamily = _cell_str(row, 2)
                material = _cell_str(row, 3)
                mold = _cell_str(row, 4)
                tags_raw = _cell_str(row, 5).replace("，", ",")
                cold_min_raw = _cell_str(row, 6, "35")
                key_label = pcode or f"第{row_idx}行"
                if not pcode:
                    row_err = ("产品编码", "产品编码不能为空")
                elif not pname:
                    row_err = ("产品名称", "产品名称不能为空")
                elif not pfamily:
                    row_err = ("产品族", "产品族不能为空")
                elif not material:
                    row_err = ("材质", "材质不能为空")
                elif not mold:
                    row_err = ("模具族", "模具族不能为空")
                else:
                    try:
                        cold_min = int(float(cold_min_raw))
                        if cold_min <= 0:
                            row_err = ("冷镦节拍", "冷镦节拍必须大于 0")
                    except ValueError:
                        row_err = ("冷镦节拍", f"冷镦节拍「{cold_min_raw}」不是合法数字")
                if not row_err:
                    tags = [t.strip() for t in tags_raw.split(",") if t.strip()]
                    existing_prod = products_map.get(pcode)
                    routing = (
                        json.loads(existing_prod["routing_json"])
                        if existing_prod
                        else _make_routing(cold_min, 14, 20, 10, 26, 16, 12, 8, "MAT-35CRMO", 24.0)
                    )
                    record = {
                        "product_code": pcode,
                        "name": pname,
                        "product_family": pfamily,
                        "material": material,
                        "mold_family": mold,
                        "default_tags": tags,
                        "routing": routing,
                    }
                    summary = f"{pname}（{pfamily} · {material} · {mold}）"

            elif entity == "changeover":
                mgroup = _cell_str(row, 0)
                from_f = _cell_str(row, 1)
                to_f = _cell_str(row, 2)
                mins_raw = _cell_str(row, 3)
                note = _cell_str(row, 4)
                key_label = f"{mgroup} {from_f}→{to_f}"
                if not mgroup:
                    row_err = ("机台组", "机台组不能为空")
                elif not from_f or not to_f:
                    row_err = ("模具族", "原模具族与目标模具族不能为空")
                else:
                    try:
                        mins = int(float(mins_raw))
                        if mins < 0:
                            row_err = ("换型分钟数", "换型分钟数不能为负数")
                    except ValueError:
                        row_err = ("换型分钟数", f"换型分钟数「{mins_raw}」不是合法数字")
                if not row_err:
                    record = {
                        "machine_group": mgroup,
                        "from_family": from_f,
                        "to_family": to_f,
                        "changeover_minutes": mins,
                        "note": note,
                    }
                    summary = f"{mgroup}：{from_f} → {to_f}（{mins} 分钟）"

            elif entity == "materials":
                mcode = _cell_str(row, 0)
                mname = _cell_str(row, 1)
                spec = _cell_str(row, 2)
                unit = _cell_str(row, 3, "kg")
                on_hand_raw = _cell_str(row, 4, "0")
                in_transit_raw = _cell_str(row, 5, "0")
                eta = _cell_str(row, 6)
                lt_raw = _cell_str(row, 7, "3")
                key_label = mcode or f"第{row_idx}行"
                if not mcode:
                    row_err = ("物料编码", "物料编码不能为空")
                elif not mname:
                    row_err = ("物料名称", "物料名称不能为空")
                else:
                    try:
                        on_hand = float(on_hand_raw)
                        in_transit = float(in_transit_raw)
                        lead_time = int(float(lt_raw))
                        if on_hand < 0 or in_transit < 0 or lead_time < 0:
                            row_err = ("库存/提前期", "库存数量与采购提前期不能为负数")
                    except ValueError:
                        row_err = ("库存/提前期", "现货库存、在途量或采购提前期格式不正确")
                if not row_err:
                    record = {
                        "material_code": mcode,
                        "name": mname,
                        "spec": spec,
                        "unit": unit or "kg",
                        "on_hand": on_hand,
                        "in_transit": in_transit,
                        "eta_date": eta,
                        "lead_time_days": lead_time,
                    }
                    summary = f"{mname}（现货 {on_hand}{unit}，在途 {in_transit}{unit}）"

            if row_err:
                s_errors += 1
                error_rows += 1
                error_details.append(
                    {"row_no": row_idx, "field": row_err[0], "message": row_err[1]}
                )
            else:
                s_valid += 1
                valid_rows += 1
                parsed_records[entity].append(record)
                if len(preview) < 8:
                    preview.append({"row_no": row_idx, "key": key_label, "summary": summary})

        sheets_report.append(
            {
                "sheet_name": sheet_name,
                "entity": entity,
                "total": s_total,
                "valid": s_valid,
                "errors": s_errors,
                "preview": preview,
                "error_details": error_details[:30],
            }
        )

    return {
        "kind": kind,
        "total_rows": total_rows,
        "valid_rows": valid_rows,
        "error_rows": error_rows,
        "sheets": sheets_report,
        "missing_sheets": missing_sheets,
        "parsed_records": parsed_records,
    }


def validate_excel_bytes(
    conn: sqlite3.Connection,
    content: bytes,
    kind: str = "all",
) -> dict[str, Any]:
    res = _parse_and_validate(conn, content, kind=kind)
    res.pop("parsed_records", None)
    return res


def import_excel_bytes(
    conn: sqlite3.Connection,
    content: bytes,
    kind: str = "all",
) -> dict[str, Any]:
    parsed = _parse_and_validate(conn, content, kind=kind)
    records = parsed["parsed_records"]
    ts = now_str()
    imported = {"orders": 0, "machines": 0, "products": 0, "changeover": 0, "materials": 0}
    tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []

    for m in records["machines"]:
        conn.execute(
            """
            INSERT INTO machines(
                code, name, machine_group, workshop,
                shift_calendar_json, unavailable_windows_json,
                status, status_note, efficiency, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(code) DO UPDATE SET
                name = excluded.name,
                machine_group = excluded.machine_group,
                workshop = excluded.workshop,
                shift_calendar_json = excluded.shift_calendar_json,
                unavailable_windows_json = excluded.unavailable_windows_json,
                status = excluded.status,
                status_note = excluded.status_note,
                efficiency = excluded.efficiency,
                updated_at = excluded.updated_at
            """,
            (
                m["code"],
                m["name"],
                m["machine_group"],
                m["workshop"],
                json.dumps(m.get("shift_calendar") or DAILY_SHIFTS, ensure_ascii=False),
                json.dumps(m.get("unavailable_windows") or [], ensure_ascii=False),
                m["status"],
                m["status_note"],
                m["efficiency"],
                ts,
            ),
        )
        imported["machines"] += 1

    for p in records["products"]:
        for t in p["default_tags"]:
            if t not in tag_dict:
                tag_dict.append(t)
        conn.execute(
            """
            INSERT INTO products_routings(
                product_code, name, product_family, material, mold_family,
                default_tags_json, routing_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(product_code) DO UPDATE SET
                name = excluded.name,
                product_family = excluded.product_family,
                material = excluded.material,
                mold_family = excluded.mold_family,
                default_tags_json = excluded.default_tags_json,
                updated_at = excluded.updated_at
            """,
            (
                p["product_code"],
                p["name"],
                p["product_family"],
                p["material"],
                p["mold_family"],
                json.dumps(p["default_tags"], ensure_ascii=False),
                json.dumps(p["routing"], ensure_ascii=False),
                ts,
            ),
        )
        imported["products"] += 1

    for c in records["changeover"]:
        conn.execute(
            """
            INSERT INTO changeover_matrix(machine_group, from_family, to_family, changeover_minutes, note)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(machine_group, from_family, to_family) DO UPDATE SET
                changeover_minutes = excluded.changeover_minutes,
                note = excluded.note
            """,
            (c["machine_group"], c["from_family"], c["to_family"], c["changeover_minutes"], c["note"]),
        )
        imported["changeover"] += 1

    for mat in records["materials"]:
        conn.execute(
            """
            INSERT INTO materials_inventory(
                material_code, name, spec, unit, on_hand, in_transit, eta_date, lead_time_days, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(material_code) DO UPDATE SET
                name = excluded.name,
                spec = excluded.spec,
                unit = excluded.unit,
                on_hand = excluded.on_hand,
                in_transit = excluded.in_transit,
                eta_date = excluded.eta_date,
                lead_time_days = excluded.lead_time_days,
                updated_at = excluded.updated_at
            """,
            (
                mat["material_code"],
                mat["name"],
                mat["spec"],
                mat["unit"],
                mat["on_hand"],
                mat["in_transit"],
                mat["eta_date"],
                mat["lead_time_days"],
                ts,
            ),
        )
        imported["materials"] += 1

    for o in records["orders"]:
        for t in o["tags"]:
            if t not in tag_dict:
                tag_dict.append(t)
        conn.execute(
            """
            INSERT INTO orders(
                id, source, customer_name, customer_level,
                product_code, product_name, product_family, material, mold_family,
                quantity, due_date, is_non_standard, is_urgent, tags_json,
                drawing_confirmed, drawing_no, material_ready, material_ready_time,
                checklist_confirmed, status, block_reasons_json,
                confirm_note, confirmed_by, confirmed_at, raw_text, created_at, updated_at
            ) VALUES (?, 'excel', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '2026-11-30 08:00', 1, 'pending_schedule', '[]', '', '', '', '', ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                customer_name = excluded.customer_name,
                customer_level = excluded.customer_level,
                product_code = excluded.product_code,
                product_name = excluded.product_name,
                product_family = excluded.product_family,
                material = excluded.material,
                mold_family = excluded.mold_family,
                quantity = excluded.quantity,
                due_date = excluded.due_date,
                is_non_standard = excluded.is_non_standard,
                is_urgent = excluded.is_urgent,
                tags_json = excluded.tags_json,
                drawing_confirmed = excluded.drawing_confirmed,
                drawing_no = excluded.drawing_no,
                updated_at = excluded.updated_at
            """,
            (
                o["id"],
                o["customer_name"],
                o["customer_level"],
                o["product_code"],
                o["product_name"],
                o["product_family"],
                o["material"],
                o["mold_family"],
                o["quantity"],
                o["due_date"],
                o["is_non_standard"],
                o["is_urgent"],
                json.dumps(o["tags"], ensure_ascii=False),
                o["drawing_confirmed"],
                o["drawing_no"],
                ts,
                ts,
            ),
        )
        imported["orders"] += 1

    set_setting(conn, "tag_dictionary", tag_dict)
    total_imported = sum(imported.values())
    if total_imported > 0:
        strat = get_setting(conn, "strategy") or {}
        if strat:
            strat["data_dirty"] = True
            strat["dirty_reason"] = f"Excel 已导入 {total_imported} 条有效记录，可前往「生产工单」执行立即排产"
            set_setting(conn, "strategy", strat)

        add_log(
            conn,
            log_type="excel_import",
            entity_type="system",
            entity_id="excel",
            summary=f"Excel 导入完成：共写入 {total_imported} 条（跳过异常 {parsed['error_rows']} 条）",
            detail={"imported": imported, "skipped_errors": parsed["error_rows"]},
        )

    return {
        "imported": imported,
        "total_imported": total_imported,
        "skipped_errors": parsed["error_rows"],
    }
