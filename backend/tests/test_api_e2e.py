"""华固 AI 智能排产工作台 · 后端全链路接口与闭环自动化测试。"""
from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_huagu.sqlite3"
    os.environ["APS_DB"] = str(db_file)
    # 强制不走外部 LLM，验证 100% 纯离线本地兜底
    os.environ["LLM_API_BASE"] = ""
    os.environ["LLM_API_KEY"] = ""
    os.environ["LLM_MODEL"] = ""

    from backend.main import app
    from backend.seed import ensure_seeded_and_planned

    ensure_seeded_and_planned(db_path=str(db_file), force_reset=True)
    with TestClient(app) as c:
        yield c


def test_empty_rules_init_and_full_closed_loop(client: TestClient):
    # 1. 初始状态：专属规则库为空，V1.0 按纯基础排产 100% 跑通且无拦截
    r_rules = client.get("/api/v1/rules")
    assert r_rules.status_code == 200
    assert r_rules.json()["rules"] == []

    r = client.get("/api/v1/dashboard")
    assert r.status_code == 200
    dash = r.json()
    assert dash["active_version"]["version_id"] == "V1.0"
    assert dash["kpi"]["pending_confirm_count"] == 0
    assert len(dash["machine_cards"]) == 11

    # 2. 手动新增、编辑与删除工厂基础数据（机台含班次与保养窗 / 产品 / 换型 / 原料）
    r_m_add = client.post(
        "/api/v1/master/machines",
        json={
            "item": {
                "code": "H9",
                "name": "H9 测试冷镦机",
                "machine_group": "冷镦",
                "workshop": "冷镦工段",
                "shift_calendar": [["08:00", "12:00"], ["13:00", "18:00"]],
                "unavailable_windows": [
                    {"start": "2026-12-01 08:00", "end": "2026-12-01 10:00", "reason": "计划例行保养"}
                ],
                "efficiency": 1.1,
                "status": "normal",
                "status_note": "新增测试机台",
            }
        },
    )
    assert r_m_add.status_code == 200 and r_m_add.json()["id"] == "H9"
    # 验证班次与保养窗落库
    m_list = client.get("/api/v1/master/machines").json()["items"]
    h9 = next(m for m in m_list if m["code"] == "H9")
    assert h9["shift_calendar"] == [["08:00", "12:00"], ["13:00", "18:00"]]
    assert len(h9["unavailable_windows"]) == 1 and h9["unavailable_windows"][0]["reason"] == "计划例行保养"
    # 重复编码报错
    assert (
        client.post(
            "/api/v1/master/machines",
            json={
                "item": {
                    "code": "H9",
                    "name": "H9 重复",
                    "machine_group": "冷镦",
                    "workshop": "冷镦工段",
                }
            },
        ).status_code
        == 400
    )
    # 编辑机台
    r_m_upd = client.put(
        "/api/v1/master/machines/H9",
        json={"item": {"name": "H9 精密冷镦机", "efficiency": 1.15}},
    )
    assert r_m_upd.status_code == 200
    # 删除机台
    r_m_del = client.delete("/api/v1/master/machines/H9")
    assert r_m_del.status_code == 200

    # 换型矩阵新增/编辑/删除
    r_c_add = client.post(
        "/api/v1/master/changeover",
        json={
            "item": {
                "machine_group": "搓丝",
                "from_family": "M-H08",
                "to_family": "M-X12",
                "changeover_minutes": 18,
                "note": "测试换型",
            }
        },
    )
    assert r_c_add.status_code == 200
    cid = r_c_add.json()["id"]
    assert (
        client.put(
            f"/api/v1/master/changeover/{cid}",
            json={"item": {"changeover_minutes": 22, "note": "调整换型"}},
        ).status_code
        == 200
    )
    assert client.delete(f"/api/v1/master/changeover/{cid}").status_code == 200

    # 3. 生产工单新增、编辑、删除（并验证已开工锁定工单不可删除）
    r_o_add = client.post(
        "/api/v1/orders",
        json={
            "customer_name": "测试编辑客户",
            "customer_level": "A",
            "product_code": "FG-HEX-M8",
            "quantity": 1500,
            "due_date": "2026-12-03 17:00",
            "is_non_standard": False,
            "is_urgent": False,
            "tags": ["标准件"],
            "drawing_confirmed": True,
        },
    )
    assert r_o_add.status_code == 200
    tmp_oid = r_o_add.json()["order_id"]
    assert r_o_add.json()["status"] == "pending_schedule"  # 空规则库下无误拦截

    assert (
        client.put(
            f"/api/v1/orders/{tmp_oid}",
            json={"customer_name": "测试客户改名", "quantity": 1800},
        ).status_code
        == 200
    )
    assert client.delete(f"/api/v1/orders/{tmp_oid}").status_code == 200
    # WO-2611-001 存在已开工锁定任务，禁止删除
    assert client.delete("/api/v1/orders/WO-2611-001").status_code == 400

    # 4. 手动新增 3 条核心专属规则（R-001 门禁、R-002 限定 H2、R-004 跳过热处理），并测试编辑与删除
    for rule_payload in [
        {
            "rule_code": "R-001",
            "name": "非标件图号未确认阻断",
            "category": "pre_check",
            "template_type": "manual_confirm_block",
            "condition": {"is_non_standard": True, "drawing_confirmed": False},
            "action": {"block_reason": "非标件图号/工艺卡修订号未确认，R-001 拦截进入「待确认」"},
            "description": "非标工单未确认图号时拦截待确认",
        },
        {
            "rule_code": "R-002",
            "name": "非标带台阶汽配冷镦限定 H2",
            "category": "hard_constraint",
            "template_type": "machine_restrict",
            "condition": {"product_family": "汽配紧固件", "tags_any": ["带台阶"], "op_name": "冷镦成型"},
            "action": {"allowed_machines": ["H2"], "reason": "仅允许 H2 精密冷镦机"},
            "description": "带台阶汽配冷镦仅允许 H2",
        },
        {
            "rule_code": "R-004",
            "name": "课桌椅类免热处理自动跳过",
            "category": "hard_constraint",
            "template_type": "conditional_skip_or_setup",
            "condition": {"tags_any": ["课桌椅类"]},
            "action": {"skip_op_name": "热处理调质", "reason": "自动跳过热处理"},
            "description": "课桌椅类跳过热处理",
        },
        {
            "rule_code": "R-999",
            "name": "临时测试规则",
            "category": "soft_preference",
            "template_type": "objective_weight",
            "condition": {"customer_level": "VIP"},
            "action": {"tardiness_multiplier": 2.0},
            "description": "用于验证编辑删除",
        },
    ]:
        assert client.post("/api/v1/rules", json=rule_payload).status_code == 200

    assert (
        client.patch("/api/v1/rules/R-999", json={"name": "临时测试规则(已编辑)"}).status_code
        == 200
    )
    assert client.delete("/api/v1/rules/R-999").status_code == 200

    # 5. 左侧 AI 清洗非标急单文本 → 建单 → 命中 R-001 门禁拦截 → 确认放行 → 重排命中 R-002 / R-004
    raw = "台州吉利急单：非标带台阶M12汽配螺栓2000件，12月2日下午5点前交货，做达克罗，新版图号 B 工艺科还没签字。"
    r = client.post("/api/v1/agent/parse-order", json={"text": raw})
    assert r.status_code == 200
    draft = r.json()["draft_order"]
    assert draft["quantity"] == 2000
    assert draft["is_non_standard"] is True
    assert "带台阶" in draft["tags"]
    assert draft["drawing_confirmed"] is False

    r = client.post(
        "/api/v1/orders",
        json={
            "source": "ai_parse",
            "customer_name": draft["customer_name"],
            "customer_level": draft["customer_level"],
            "product_code": draft["product_code"],
            "quantity": draft["quantity"],
            "due_date": draft["due_date"],
            "is_non_standard": draft["is_non_standard"],
            "is_urgent": draft["is_urgent"],
            "tags": draft["tags"],
            "drawing_confirmed": draft["drawing_confirmed"],
            "drawing_no": draft["drawing_no"],
            "raw_text": raw,
        },
    )
    assert r.status_code == 200
    assert r.json()["status"] == "pending_confirm"
    new_oid = r.json()["order_id"]

    sched_l2 = client.post("/api/v1/plans/schedule", json={"publish": True}).json()
    blocked_ids = {b["order_id"] for b in sched_l2["blocked_orders"]}
    assert new_oid in blocked_ids
    assert "WO-2611-006" in blocked_ids

    r = client.post(
        f"/api/v1/orders/{new_oid}/confirm",
        json={"operator": "陈工", "note": "已核对修订版 B 图号", "drawing_no": "DWG-AUTO-M12S-B"},
    )
    assert r.status_code == 200

    sched_l2_after = client.post("/api/v1/plans/schedule", json={"publish": True}).json()
    assert sched_l2_after["summary_kpi"]["enabled_rules_count"] == 3
    assert sched_l2_after["summary_kpi"]["checked_rules_count"] == 3
    assert sched_l2_after["summary_kpi"]["missed_rules_count"] == 0
    assert sched_l2_after["summary_kpi"]["hard_constraint_hit_count"] >= 2
    plan_l2 = client.get(f"/api/v1/plans/{sched_l2_after['version_id']}").json()
    new_cold = [t for t in plan_l2["tasks"] if t["order_id"] == new_oid and t["seq"] == 10]
    assert len(new_cold) == 1
    assert new_cold[0]["machine_code"] == "H2"
    assert any(h["rule_code"] == "R-002" for h in new_cold[0]["hit_rules"])
    desk_heat = [t for t in plan_l2["tasks"] if t["order_id"] == "WO-2611-004" and t["op_name"] == "热处理调质"]
    assert len(desk_heat) == 0

    # 6. 模拟插单 + CTP + MES 回传 + 动态重排
    r_rush = client.post(
        "/api/v1/plans/rush-insert",
        json={"order_id": new_oid, "target_due_date": "2026-12-01 12:00"},
    )
    assert r_rush.status_code == 200
    rush_data = r_rush.json()
    assert client.post(f"/api/v1/plans/{rush_data['plan']['version_id']}/publish").status_code == 200

    r_ctp = client.post(
        "/api/v1/plans/ctp",
        json={
            "customer_name": "温州瑞立汽配",
            "customer_level": "VIP",
            "product_code": "FG-FL-M10",
            "quantity": 3000,
            "desired_due_date": "2026-12-02 12:00",
        },
    )
    assert r_ctp.status_code == 200 and r_ctp.json()["conservative"]["promised_delivery_date"]

    r_ev = client.post(
        "/api/v1/mes/events",
        json={
            "event_key": "mes-test-delay-001",
            "event_type": "delay",
            "order_id": "WO-2611-001",
            "seq": 10,
            "delay_minutes": 60,
        },
    )
    assert r_ev.status_code == 200 and r_ev.json()["is_locked"] is True
    r_ev_dup = client.post(
        "/api/v1/mes/events",
        json={
            "event_key": "mes-test-delay-001",
            "event_type": "delay",
            "order_id": "WO-2611-001",
            "seq": 10,
            "delay_minutes": 60,
        },
    )
    assert r_ev_dup.status_code == 200 and r_ev_dup.json().get("idempotent_hit") is True

    resched = client.post("/api/v1/plans/schedule", json={"scene_type": "RESCHEDULE", "publish": True}).json()
    assert resched["scene_type"] == "RESCHEDULE"

    # 7. Excel 模板下载 + 上传校验 + 确认导入（按 entity 维度）
    for kind in ("orders", "machines", "products", "changeover", "materials"):
        r_tpl = client.get(f"/api/v1/excel/template?kind={kind}")
        assert r_tpl.status_code == 200 and len(r_tpl.content) > 1000
        r_val = client.post(
            f"/api/v1/excel/validate?kind={kind}",
            files={"file": (f"{kind}.xlsx", r_tpl.content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert r_val.status_code == 200
        vdata = r_val.json()
        assert vdata["valid_rows"] >= 1 and vdata["error_rows"] == 0
        r_imp = client.post(
            f"/api/v1/excel/import?kind={kind}",
            files={"file": (f"{kind}.xlsx", r_tpl.content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert r_imp.status_code == 200 and r_imp.json()["total_imported"] >= 1

    # 8. 验证排产策略：底层物理底线约束（单机互斥/工序先后）强制始终生效，业务开关可正常切换
    r_strat = client.put(
        "/api/v1/strategy",
        json={
            "mode": "efficiency",
            "constraints": {
                "capacity_limit": False,
                "process_sequence": False,
                "work_calendar": False,
                "changeover_time": True,
            },
        },
    )
    assert r_strat.status_code == 200
    st_data = r_strat.json()
    assert st_data["mode"] == "efficiency"
    assert st_data["constraints"]["capacity_limit"] is True
    assert st_data["constraints"]["process_sequence"] is True
    assert st_data["constraints"]["work_calendar"] is False

    # 9. 重置演示数据后再次验证专属规则库为空
    r_reset = client.post("/api/v1/demo/reset")
    assert r_reset.status_code == 200 and r_reset.json()["version_id"] == "V1.0"
    assert client.get("/api/v1/rules").json()["rules"] == []


def test_ai_copilot_routing_tools_and_memory(client: TestClient):
    # 1. 统一自然语言入口：微信急单清洗 + 人工修正沉淀 + 下次自动命中经验
    raw_order_1 = "温州瑞立急单：M10法兰螺栓1800件，12月2日下午5点前要货，加急安排"
    r1 = client.post("/api/v1/agent/chat", json={"text": raw_order_1})
    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["intent"] == "parse_order"
    assert d1["draft_order"]["customer_name"] == "温州瑞立"
    assert len(d1["tool_steps"]) >= 2

    # 模拟计划员把温州瑞立人工修正为 VIP 并补了标签「防松涂层」
    final_order = dict(d1["draft_order"])
    final_order["customer_level"] = "VIP"
    final_order["tags"] = list(final_order["tags"]) + ["防松涂层"]
    r_fb = client.post(
        "/api/v1/agent/feedback",
        json={
            "raw_text": raw_order_1,
            "ai_draft": d1["draft_order"],
            "final_order": final_order,
            "order_id": "WO-2611-009",
        },
    )
    assert r_fb.status_code == 200 and r_fb.json()["learned"] is True

    st = client.get("/api/v1/agent/status").json()
    assert st["memory_stats"]["feedback_count"] == 1
    assert st["memory_stats"]["customer_pref_count"] >= 1

    # 再次收到温州瑞立微信文本，应自动命中历史沉淀经验（VIP + 防松涂层）
    r2 = client.post("/api/v1/agent/chat", json={"text": "温州瑞立又来急单：2500件螺栓后天下班前交货"})
    assert r2.status_code == 200
    draft2 = r2.json()["draft_order"]
    assert draft2["customer_level"] == "VIP"
    assert "防松涂层" in draft2["tags"]
    assert len(draft2["memory_hits"]) >= 1

    # 2. 统一自然语言入口：口述规则入库 + 第二条同工序规则冲突预检
    r_rule1 = client.post(
        "/api/v1/agent/chat",
        json={"text": "以后带防松涂层的出口欧盟订单，冷镦成型只能使用H2机台"},
    )
    assert r_rule1.status_code == 200 and r_rule1.json()["intent"] == "draft_rule"
    dr1 = r_rule1.json()["draft_rule"]
    assert client.post(
        "/api/v1/rules",
        json={
            "rule_code": dr1["rule_code"],
            "name": dr1["name"],
            "category": dr1["category"],
            "template_type": dr1["template_type"],
            "condition": dr1["condition"],
            "action": dr1["action"],
            "description": dr1["description"],
            "new_tags": dr1["new_tags"],
        },
    ).status_code == 200

    r_rule2 = client.post(
        "/api/v1/agent/chat",
        json={"text": "以后出口欧盟订单冷镦成型禁止用H2机台"},
    )
    assert r_rule2.status_code == 200 and r_rule2.json()["intent"] == "draft_rule"
    assert len(r_rule2.json()["draft_rule"]["conflicts"]) >= 1

    # 3. 统一自然语言入口：问新单交期 → 自动调用确定性 CTP 求解器
    r_ctp = client.post(
        "/api/v1/agent/chat",
        json={"text": "乐清正泰想新加3000件M14不锈钢螺柱，12月3号下午5点前能不能交货？"},
    )
    assert r_ctp.status_code == 200
    d_ctp = r_ctp.json()
    assert d_ctp["intent"] == "ctp_simulate"
    assert d_ctp["ctp_result"]["conservative"]["promised_delivery_date"]
    assert d_ctp["ctp_result"]["aggressive"]["promised_delivery_date"]

    # 4. 统一自然语言入口：问紧急插单影响 → 自动调用确定性插单求解器
    r_rush = client.post(
        "/api/v1/agent/chat",
        json={"text": "如果把 WO-2611-004 提前到明天下午3点交货，紧急插单会影响哪些老单？"},
    )
    assert r_rush.status_code == 200
    d_rush = r_rush.json()
    assert d_rush["intent"] == "rush_simulate"
    assert d_rush["rush_result"]["order_id"] == "WO-2611-004"
    assert d_rush["rush_result"]["plan"]["version_id"]

    # 5. 统一自然语言入口：排产风险体检
    r_diag = client.post("/api/v1/agent/chat", json={"text": "帮我做一次当前排产风险体检"})
    assert r_diag.status_code == 200
    assert r_diag.json()["intent"] == "risk_diagnose"
    assert "排产风险体检" in r_diag.json()["answer"]
