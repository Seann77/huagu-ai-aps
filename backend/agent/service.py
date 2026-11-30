"""华固 AI 排产助手适配层。

职责红线：大模型绝不直接计算排产时间，仅负责：
1. 非标订单文本清洗打标（输出结构化草稿卡，人工确认后建单）；
2. 口述规则转结构化草稿卡（人工确认后入库 SQLite）；
3. 基于当前排产快照与规则日志做白盒可追溯问答。

支持通过环境变量 LLM_API_BASE / LLM_API_KEY / LLM_MODEL 接入 OpenAI 兼容 API；
未配置或断网/异常时无缝自动降级至本地确定性规则模板，保障 100% 离线可用。
"""
from __future__ import annotations

import json
import re
import sqlite3
from datetime import datetime, timedelta
from typing import Any

import httpx

from backend.config import HORIZON_START_ISO, get_llm_config
from backend.db import get_setting, row_to_dict


def _try_llm_json(system_prompt: str, user_prompt: str) -> dict[str, Any] | None:
    cfg = get_llm_config()
    if not (cfg["api_base"] and cfg["api_key"] and cfg["model"]):
        return None
    url = cfg["api_base"].rstrip("/") + "/chat/completions"
    try:
        resp = httpx.post(
            url,
            headers={
                "Authorization": f"Bearer {cfg['api_key']}",
                "Content-Type": "application/json",
            },
            json={
                "model": cfg["model"],
                "temperature": 0.1,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            },
            timeout=8.0,
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        return json.loads(content)
    except Exception:
        return None


def _try_llm_text(system_prompt: str, user_prompt: str) -> str | None:
    cfg = get_llm_config()
    if not (cfg["api_base"] and cfg["api_key"] and cfg["model"]):
        return None
    url = cfg["api_base"].rstrip("/") + "/chat/completions"
    try:
        resp = httpx.post(
            url,
            headers={
                "Authorization": f"Bearer {cfg['api_key']}",
                "Content-Type": "application/json",
            },
            json={
                "model": cfg["model"],
                "temperature": 0.2,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            },
            timeout=8.0,
        )
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()
    except Exception:
        return None


# ==================== 1. 非标订单文本清洗打标 ====================


def parse_order_text(conn: sqlite3.Connection, raw_text: str) -> dict[str, Any]:
    text = (raw_text or "").strip()
    products = [
        {
            **row_to_dict(r),
            "default_tags": json.loads(r["default_tags_json"]),
        }
        for r in conn.execute("SELECT * FROM products_routings ORDER BY product_code")
    ]
    tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []

    # 优先尝试外部 OpenAI 兼容模型（若已配置且在线）
    llm_res = _try_llm_json(
        system_prompt=(
            "你是华固紧固件工厂的订单清洗助手。根据用户输入提取结构化 JSON，不要编造不存在的产品编码。"
            f"可选产品: {[(p['product_code'], p['name'], p['product_family']) for p in products]}。"
            f"已有特征标签词典: {tag_dict}。"
            "返回字段: customer_name, customer_level(VIP/A/B), product_code, quantity(int), "
            "due_date(YYYY-MM-DD HH:MM, 以 2026-11-30 为基准日), is_non_standard(bool), "
            "is_urgent(bool), drawing_confirmed(bool), drawing_no(str), tags(list[str]), parse_notes(list[str])."
        ),
        user_prompt=text,
    )
    if llm_res and llm_res.get("product_code") in {p["product_code"] for p in products}:
        prod = next(p for p in products if p["product_code"] == llm_res["product_code"])
        llm_res["product_name"] = prod["name"]
        llm_res["product_family"] = prod["product_family"]
        llm_res["material"] = prod["material"]
        llm_res["mold_family"] = prod["mold_family"]
        llm_res["raw_text"] = text
        llm_res["engine_mode"] = "llm"
        return llm_res

    # 本地确定性规则清洗模板（100% 离线稳定）
    # 1) 提取数量（优先匹配带数量单位的数字，避免把 M12 / 12月 误判为数量）
    qty = 2000
    m_qty = re.search(r"(\d+(?:\.\d+)?)\s*(?:万|w|W)", text)
    if m_qty:
        qty = int(float(m_qty.group(1)) * 10000)
    else:
        m_qty2 = re.search(r"(\d+(?:\.\d+)?)\s*(?:千|k|K)", text)
        if m_qty2:
            qty = int(float(m_qty2.group(1)) * 1000)
        else:
            m_qty3 = re.search(r"(?<![A-Za-zMΦ×\-])(\d{2,6})\s*(?:件|支|个|颗|套|只|pcs|PCS)", text)
            if m_qty3:
                qty = int(m_qty3.group(1))
            else:
                m_qty4 = re.search(r"(?<![A-Za-zMΦ×\-\d])(\d{3,6})(?!\d)", text)
                if m_qty4:
                    qty = int(m_qty4.group(1))

    # 2) 匹配产品
    chosen = products[0]
    if any(k in text for k in ["台阶", "汽配", "非标", "M12", "吉利", "比亚迪", "博世"]):
        chosen = next((p for p in products if p["product_code"] == "FG-AUTO-M12S"), chosen)
    elif any(k in text for k in ["课桌", "家具", "校具", "M6", "免热处理"]):
        chosen = next((p for p in products if p["product_code"] == "FG-DESK-M6"), chosen)
    elif any(k in text for k in ["不锈钢", "304", "螺柱", "M14", "正泰"]):
        chosen = next((p for p in products if p["product_code"] == "FG-STUD-M14"), chosen)
    elif any(k in text for k in ["外六角", "M8"]):
        chosen = next((p for p in products if p["product_code"] == "FG-HEX-M8"), chosen)
    elif any(k in text for k in ["锚栓", "膨胀"]):
        chosen = next((p for p in products if p["product_code"] == "FG-ANCHOR-M10"), chosen)
    elif any(k in text for k in ["法兰", "M10"]):
        chosen = next((p for p in products if p["product_code"] == "FG-FL-M10"), chosen)

    # 3) 提取客户名与客户等级
    customer_name = "温州非标急单客户"
    for kw in [
        "台州吉利", "吉利汽配", "宁波华翔", "瑞安博泰", "乐清正泰",
        "温州恒通", "永嘉育才", "杭州宏远", "温州瑞立", "奇瑞配套", "比亚迪配套",
    ]:
        if kw in text:
            customer_name = kw
            break
    else:
        m_cust = re.search(r"^([\u4e00-\u9fa5A-Za-z0-9]{2,10})(?:急单|订单|客户|发来|要|：|:)", text)
        if m_cust:
            customer_name = m_cust.group(1)

    is_vip = any(k in text.upper() for k in ["VIP", "吉利", "华翔", "正泰", "大客户", "重点", "比亚迪"])
    customer_level = "VIP" if is_vip else ("A" if any(k in text for k in ["汽配", "恒通", "博泰"]) else "B")

    # 4) 特征标签自动识别（含词典匹配 + 常见工艺词）
    tags = list(chosen.get("default_tags") or [])
    keyword_tags = {
        "非标": "非标",
        "台阶": "带台阶",
        "达克罗": "达克罗",
        "课桌": "课桌椅类",
        "家具": "课桌椅类",
        "免热处理": "免热处理",
        "不锈钢": "不锈钢",
        "304": "不锈钢",
        "高强": "高强",
        "法兰": "法兰面",
        "老模具": "高风险模具",
        "高风险模具": "高风险模具",
        "出口": "出口欧盟",
        "欧盟": "出口欧盟",
        "防松": "防松涂层",
    }
    for kw, tag in keyword_tags.items():
        if kw in text and tag not in tags:
            tags.append(tag)
    for t in tag_dict:
        if t in text and t not in tags:
            tags.append(t)

    # 5) 判定非标 / 紧急 / 图号确认状态
    is_non_standard = ("非标" in tags) or ("带台阶" in tags) or ("非标" in text) or ("定做" in text)
    is_urgent = any(k in text for k in ["急", "加急", "插单", "明天", "立刻", "抓紧", "赶"])
    unconfirmed_hints = ["未确认", "没确认", "还没签", "未签", "待确认", "没发图", "口头", "修订版", "图号待"]
    drawing_confirmed = not any(k in text for k in unconfirmed_hints)
    if is_non_standard and "已确认" not in text and "图号已" not in text:
        # 若提及新版图号但未明确说已确认，保守标为待确认
        if any(k in text for k in ["图号", "图纸", "工艺卡", "修订"]):
            drawing_confirmed = False

    drawing_no = "DWG-AUTO-B（待确认）" if not drawing_confirmed else f"DWG-{chosen['mold_family']}-A1"
    m_dwg = re.search(r"(?:图号|图纸|工艺卡)[：:\s]*([A-Za-z0-9\-_]{3,20})", text)
    if m_dwg:
        drawing_no = m_dwg.group(1)

    # 6) 解析交期（以 HORIZON_START 2026-11-30 为基准）
    base = datetime.strptime(HORIZON_START_ISO, "%Y-%m-%d %H:%M")
    due_dt = base + timedelta(days=2, hours=9)  # 默认 12-02 17:00
    m_date = re.search(r"(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})", text)
    m_md = re.search(r"(\d{1,2})[-/月](\d{1,2})[日号]?", text)
    if m_date:
        due_dt = datetime(int(m_date.group(1)), int(m_date.group(2)), int(m_date.group(3)), 17, 0)
    elif m_md:
        due_dt = datetime(2026, int(m_md.group(1)), int(m_md.group(2)), 17, 0)
    elif "今天" in text or "今晚" in text or "当天" in text:
        due_dt = base.replace(hour=17, minute=30)
    elif "明天" in text or "次日" in text:
        due_dt = (base + timedelta(days=1)).replace(hour=17, minute=0)
    elif "后天" in text:
        due_dt = (base + timedelta(days=2)).replace(hour=17, minute=0)
    elif "周三" in text:
        due_dt = (base + timedelta(days=2)).replace(hour=17, minute=0)
    elif "周四" in text:
        due_dt = (base + timedelta(days=3)).replace(hour=17, minute=0)
    elif "周五" in text:
        due_dt = (base + timedelta(days=4)).replace(hour=17, minute=0)

    if "上午" in text or "中午前" in text or "12点" in text:
        due_dt = due_dt.replace(hour=12, minute=0)
    elif "下午3点" in text or "15点" in text:
        due_dt = due_dt.replace(hour=15, minute=0)

    notes = [
        f"自动匹配产品：{chosen['product_code']} {chosen['name']}（{chosen['product_family']}）",
        f"自动打标特征：{', '.join(tags)}",
    ]
    if is_non_standard and not drawing_confirmed:
        notes.append("检测到非标件图号尚未签认，入库后若开启非标规则库且存在门禁规则将被拦截进入「待确认」")
    if "带台阶" in tags:
        notes.append("命中特征「带台阶」，若在非标规则库配置了机台限定规则，冷镦工序将按规则自动限定机台")

    return {
        "customer_name": customer_name,
        "customer_level": customer_level,
        "product_code": chosen["product_code"],
        "product_name": chosen["name"],
        "product_family": chosen["product_family"],
        "material": chosen["material"],
        "mold_family": chosen["mold_family"],
        "quantity": qty,
        "due_date": due_dt.strftime("%Y-%m-%d %H:%M"),
        "is_non_standard": is_non_standard,
        "is_urgent": is_urgent,
        "drawing_confirmed": drawing_confirmed,
        "drawing_no": drawing_no,
        "tags": tags,
        "raw_text": text,
        "parse_notes": notes,
        "engine_mode": "local_template",
    }


# ==================== 2. 口述规则转结构化草稿卡 ====================


def draft_rule_from_speech(conn: sqlite3.Connection, speech_text: str) -> dict[str, Any]:
    text = (speech_text or "").strip()
    machines = [row_to_dict(r) for r in conn.execute("SELECT code, name, machine_group FROM machines ORDER BY code")]
    machine_codes = [m["code"] for m in machines]
    tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []

    # 生成下一个规则编号
    existing_codes = [r["rule_code"] for r in conn.execute("SELECT rule_code FROM rules")]
    max_idx = 0
    for c in existing_codes:
        m = re.search(r"(\d+)$", c)
        if m:
            max_idx = max(max_idx, int(m.group(1)))
    next_code = f"R-{max_idx + 1:03d}"

    llm_res = _try_llm_json(
        system_prompt=(
            "你是华固 APS 非标规则配置助手。将用户口述工艺/排产经验转为结构化规则草稿 JSON（绝不编造机台编码）。"
            f"有效机台编码: {machine_codes}。已有标签词典: {tag_dict}。"
            "template_type 必须是以下 6 类之一: manual_confirm_block, manual_checklist, "
            "machine_restrict, no_cross_shift, conditional_skip_or_setup, objective_weight。"
            "category 必须是 pre_check / hard_constraint / soft_preference。"
            "返回字段: rule_code, name, category, template_type, condition(dict), action(dict), "
            "description, new_tags(list[str]), human_summary(str)."
        ),
        user_prompt=text,
    )
    if llm_res and llm_res.get("template_type") in {
        "manual_confirm_block",
        "manual_checklist",
        "machine_restrict",
        "no_cross_shift",
        "conditional_skip_or_setup",
        "objective_weight",
    }:
        llm_res["rule_code"] = next_code
        llm_res["engine_mode"] = "llm"
        return llm_res

    # 本地确定性规则草稿提取模板（使用 ASCII 字母数字负向边界，兼容中文紧贴如「使用H2机台」）
    upper_text = text.upper()
    mentioned_machines = [
        mc for mc in machine_codes if re.search(rf"(?<![A-Z0-9]){re.escape(mc)}(?![A-Z0-9])", upper_text)
    ]
    op_map = {
        "冷镦": "冷镦成型",
        "切边": "切边倒角",
        "倒角": "切边倒角",
        "搓丝": "搓丝成型",
        "清洗": "清洗脱脂",
        "热处理": "热处理调质",
        "表面": "表面处理",
        "达克罗": "表面处理",
        "镀锌": "表面处理",
        "检验": "光学检验",
        "全检": "光学检验",
        "包装": "计数包装",
    }
    matched_op = None
    for k, v in op_map.items():
        if k in text:
            matched_op = v
            break

    # 识别已有标签 + 新特征词
    matched_tags: list[str] = [t for t in tag_dict if t in text]
    new_tags: list[str] = []
    candidate_new = ["防松涂层", "加长杆", "出口北美", "出口欧盟", "汽车底盘", "盐雾测试", "电镀黑锌", "细牙"]
    for cand in candidate_new:
        if cand in text and cand not in matched_tags:
            matched_tags.append(cand)
            if cand not in tag_dict:
                new_tags.append(cand)

    # 若提到「带XX」或「含XX」新特征，自动注册特征标签（去重避免重复注册）
    m_new_tag = re.search(r"(?:带|含)([\u4e00-\u9fa5A-Za-z0-9]{2,6})(?:的|件|螺栓|螺钉)", text)
    if m_new_tag:
        core_val = m_new_tag.group(1).rstrip("的件螺栓螺钉")
        t_val = m_new_tag.group(0).rstrip("的件螺栓螺钉")
        already_covered = any(
            existing == core_val or existing == t_val or existing in t_val
            for existing in matched_tags
        )
        if not already_covered and t_val:
            matched_tags.append(t_val)
            if t_val not in tag_dict:
                new_tags.append(t_val)

    condition: dict[str, Any] = {}
    if matched_tags:
        condition["tags_any"] = matched_tags
    if "非标" in text:
        condition["is_non_standard"] = True
    if "VIP" in text.upper() or "大客户" in text or "重点客户" in text:
        condition["customer_level"] = "VIP"
    if "汽配" in text:
        condition["product_family"] = "汽配紧固件"
    elif "课桌" in text or "家具" in text:
        condition["product_family"] = "课桌椅家具件"

    # 判定 6 大模板类型
    if any(k in text for k in ["不可跨班", "不能跨班", "禁止跨班", "不跨班", "连续班次"]):
        category = "hard_constraint"
        template_type = "no_cross_shift"
        condition["op_name"] = matched_op or "热处理调质"
        action = {"no_cross_shift": True, "reason": f"{condition['op_name']}必须完整落入单班次，禁止跨班中断"}
        name = f"{condition['op_name']}不可跨班中断"
    elif any(k in text for k in ["跳过", "免做", "不需要", "免热处理"]):
        category = "hard_constraint"
        template_type = "conditional_skip_or_setup"
        skip_op = matched_op or "热处理调质"
        if not condition:
            condition["tags_any"] = ["课桌椅类"]
        action = {"skip_op_name": skip_op, "reason": f"满足条件时自动跳过「{skip_op}」工序"}
        name = f"{'/'.join(condition.get('tags_any', ['指定类别']))}自动跳过{skip_op}"
    elif any(k in text for k in ["清机", "换模加", "换型加", "额外加", "清洗时间"]):
        category = "hard_constraint"
        template_type = "conditional_skip_or_setup"
        m_min = re.search(r"(\d+)\s*(?:分钟|min|m)", text)
        extra_m = int(m_min.group(1)) if m_min else 25
        condition["op_name"] = matched_op or "冷镦成型"
        if "不锈钢" in text:
            condition["material_cross_stainless"] = True
        action = {"extra_changeover_min": extra_m, "reason": f"材质/模具特殊切换额外加清机换型 {extra_m} 分钟"}
        name = f"{condition['op_name']}特殊切换加清机 {extra_m} 分钟"
    elif any(k in text for k in ["只能", "仅允许", "限定", "必须走", "禁止用", "不能用", "禁用"]) and mentioned_machines:
        category = "hard_constraint"
        template_type = "machine_restrict"
        condition["op_name"] = matched_op or "冷镦成型"
        is_forbid = any(k in text for k in ["禁止", "不能用", "禁用", "不要用"])
        if is_forbid:
            action = {
                "forbidden_machines": mentioned_machines,
                "reason": f"{condition['op_name']}禁用机台 {', '.join(mentioned_machines)}",
            }
            name = f"{'/'.join(matched_tags or ['指定订单'])}{condition['op_name']}禁用{'/'.join(mentioned_machines)}"
        else:
            action = {
                "allowed_machines": mentioned_machines,
                "reason": f"{condition['op_name']}仅允许分配至 {', '.join(mentioned_machines)}",
            }
            name = f"{'/'.join(matched_tags or ['指定订单'])}{condition['op_name']}限定{'/'.join(mentioned_machines)}"
    elif any(k in text for k in ["核查", "检查", "提醒", "老模具", "磨损"]):
        category = "pre_check"
        template_type = "manual_checklist"
        condition["checklist_confirmed"] = False
        if not matched_tags:
            condition["tags_any"] = ["高风险模具"]
        action = {"block_reason": f"排产前需人工核查确认：{text[:40]}"}
        name = f"{'/'.join(condition.get('tags_any', ['指定工艺']))}排产前人工核查"
    elif any(k in text for k in ["拦截", "阻断", "待确认", "未确认", "签字"]):
        category = "pre_check"
        template_type = "manual_confirm_block"
        condition["drawing_confirmed"] = False
        action = {"block_reason": f"满足门禁阻断条件，需人工确认后放行：{text[:40]}"}
        name = f"{'/'.join(matched_tags or ['非标订单'])}确认门禁阻断"
    else:
        category = "soft_preference"
        template_type = "objective_weight"
        m_mult = re.search(r"(\d+(?:\.\d+)?)\s*倍", text)
        mult = float(m_mult.group(1)) if m_mult else 2.5
        if not condition:
            condition["customer_level"] = "VIP"
        action = {
            "tardiness_multiplier": mult,
            "same_mold_bonus": 15.0,
            "reason": f"优先级加权：延期惩罚 ×{mult}，同模具族优先连排",
        }
        name = f"{'/'.join(matched_tags or [condition.get('customer_level', '重点')])}优先排产权重 ×{mult}"

    return {
        "rule_code": next_code,
        "name": name,
        "category": category,
        "template_type": template_type,
        "condition": condition,
        "action": action,
        "description": text,
        "new_tags": new_tags,
        "human_summary": f"已转换为【{name}】（{next_code}），确认入库后立即持久化至 SQLite 并在下次排产 100% 确定性生效。",
        "engine_mode": "local_template",
    }


# ==================== 3. 基于快照与日志的可追溯问答 ====================


def answer_traceable_chat(conn: sqlite3.Connection, question: str) -> dict[str, Any]:
    q = (question or "").strip()

    # 提取当前权威快照事实
    pub = conn.execute(
        "SELECT * FROM plan_versions WHERE is_published = 1 ORDER BY published_at DESC, created_at DESC LIMIT 1"
    ).fetchone()
    pub_d = row_to_dict(pub) if pub else None
    kpi = json.loads(pub_d["summary_kpi_json"]) if pub_d else {}
    blocked = json.loads(pub_d["blocked_orders_json"]) if pub_d else []
    rule_hits = json.loads(pub_d["rule_hits_summary_json"]) if pub_d else []
    tasks = (
        [
            {**row_to_dict(r), "hit_rules": json.loads(r["hit_rules_json"])}
            for r in conn.execute(
                "SELECT * FROM plan_tasks WHERE version_id = ? ORDER BY process_start",
                (pub_d["version_id"],),
            )
        ]
        if pub_d
        else []
    )
    machines = [row_to_dict(r) for r in conn.execute("SELECT * FROM machines ORDER BY code")]
    orders = [row_to_dict(r) for r in conn.execute("SELECT * FROM orders ORDER BY id")]
    logs = [
        row_to_dict(r)
        for r in conn.execute("SELECT * FROM execution_logs ORDER BY id DESC LIMIT 8")
    ]
    strat = get_setting(conn, "strategy") or {}

    evidence: list[dict[str, str]] = []
    if pub_d:
        evidence.append(
            {
                "type": "plan_version",
                "ref": pub_d["version_id"],
                "text": f"当前生效版本 {pub_d['label']}（规则库{'开启' if pub_d['rules_enabled'] else '关闭'}）",
            }
        )

    # 若配置了在线 LLM，将结构化事实作为严格上下文（禁止编造）
    compact_context = {
        "active_version": pub_d["version_id"] if pub_d else None,
        "rules_enabled": bool(strat.get("rules_global_enabled", True)),
        "kpi": kpi,
        "blocked_orders": blocked,
        "rule_hits": rule_hits,
        "down_machines": [m["code"] for m in machines if m["status"] == "down"],
        "late_tasks": [
            {"order_id": t["order_id"], "op": t["op_name"], "machine": t["machine_code"], "tardiness_min": t["tardiness_minutes"]}
            for t in tasks
            if t["is_late"]
        ][:6],
        "locked_tasks": [
            {"order_id": t["order_id"], "op": t["op_name"], "machine": t["machine_code"], "start": t["process_start"], "end": t["predicted_finish"]}
            for t in tasks
            if t["is_locked"]
        ],
        "recent_logs": [{"time": l["created_at"], "summary": l["summary"]} for l in logs[:5]],
    }
    llm_ans = _try_llm_text(
        system_prompt=(
            "你是「华固 AI 排产助手」。严格依据下面提供的 JSON 排产快照与日志回答问题，"
            "必须引用真实的版本号、工单号、规则编号或机台编号，严禁编造任何未出现的数据或自行算排程。"
            "回答简明专业，控制在 180 字以内。"
        ),
        user_prompt=f"当前系统快照：\n{json.dumps(compact_context, ensure_ascii=False)}\n\n用户问题：{q}",
    )
    if llm_ans:
        return {
            "answer": llm_ans,
            "evidence": evidence,
            "suggested_action": _infer_suggested_action(q, blocked, machines),
            "engine_mode": "llm",
        }

    # 本地确定性白盒可追溯问答引擎
    lines: list[str] = []

    # 1. 问到具体工单号
    m_wo = re.search(r"WO-\d{4}-\d{3}", q.upper())
    if m_wo:
        oid = m_wo.group(0)
        o = next((x for x in orders if x["id"] == oid), None)
        if not o:
            lines.append(f"未在当前数据库中查到工单 {oid}。")
        else:
            b = next((x for x in blocked if x["order_id"] == oid), None)
            o_tasks = [t for t in tasks if t["order_id"] == oid]
            if b:
                r_txt = "；".join(f"[{r['rule_code']}] {r['reason']}" for r in b["reasons"])
                lines.append(f"工单 {oid}（{o['customer_name']} · {o['product_name']}）当前处于「待确认」拦截状态。")
                lines.append(f"拦截依据：{r_txt}。")
                lines.append("请前往「生产工单 → 待确认」人工确认放行后重新排产。")
                for r in b["reasons"]:
                    evidence.append({"type": "rule", "ref": r["rule_code"], "text": r["reason"]})
            elif o_tasks:
                first_t, last_t = o_tasks[0], o_tasks[-1]
                lines.append(
                    f"工单 {oid}（{o['customer_name']} · {o['quantity']}件，约定交期 {o['due_date']}）"
                    f"在 {pub_d['version_id']} 中共排入 {len(o_tasks)} 道工序，预计完工 {last_t['predicted_finish']}。"
                )
                lines.append(
                    f"首道「{first_t['op_name']}」分配在 {first_t['machine_code']}（{first_t['process_start']}–{first_t['process_end']}）。"
                )
                all_hits = [h for t in o_tasks for h in t["hit_rules"]]
                if all_hits:
                    uniq = {h["rule_code"]: h for h in all_hits}.values()
                    lines.append("命中规则证据：" + "；".join(f"{h['rule_code']}({h['effect']})" for h in uniq))
                    for h in uniq:
                        evidence.append({"type": "rule", "ref": h["rule_code"], "text": h["effect"]})
            else:
                lines.append(f"工单 {oid} 当前状态为 {o['status']}，尚未进入当前生效排产计划，请点击「立即排产」。")

    # 2. 问拦截 / 待确认 / 为什么没排
    elif any(k in q for k in ["拦截", "待确认", "为什么没排", "阻断", "图号"]):
        if blocked:
            lines.append(f"当前版本 {pub_d['version_id'] if pub_d else '-'} 共拦截 {len(blocked)} 张工单进入「待确认」：")
            for b in blocked:
                r_txt = "；".join(f"{r['rule_code']}：{r['reason']}" for r in b["reasons"])
                lines.append(f"• {b['order_id']}（{b['customer_name']}）：{r_txt}")
                for r in b["reasons"]:
                    evidence.append({"type": "rule", "ref": r["rule_code"], "text": f"{b['order_id']} {r['reason']}"})
        else:
            lines.append(
                f"当前版本 {pub_d['version_id'] if pub_d else '-'} 无门禁拦截工单"
                + ("（非标规则库当前为关闭状态）。" if not strat.get("rules_global_enabled", True) else "，全部工单均已通过前置检查。")
            )

    # 3. 问 H2 / 机台 / 瓶颈 / 故障
    elif any(k in q for k in ["H2", "H1", "机台", "瓶颈", "负荷", "故障", "中断"]):
        down_ms = [m for m in machines if m["status"] == "down"]
        if down_ms:
            lines.append("当前异常中断机台：" + "、".join(f"{m['code']}({m['status_note'] or '故障中断'})" for m in down_ms) + "。")
        # 统计最忙机台
        load_by_m: dict[str, int] = {}
        for t in tasks:
            load_by_m[t["machine_code"]] = load_by_m.get(t["machine_code"], 0) + int(t["process_minutes"]) + int(t["setup_minutes"])
        top_m = sorted(load_by_m.items(), key=lambda x: -x[1])[:3]
        if top_m:
            lines.append(
                "当前排程高负荷机台 Top 3："
                + "、".join(f"{mc}（排产 {round(mins/60,1)}h）" for mc, mins in top_m)
                + "。"
            )
        h2_rules = [t for t in tasks if t["machine_code"] == "H2" and any(h["rule_code"] in ("R-002", "L1-LOCK") for h in t["hit_rules"])]
        if h2_rules:
            lines.append(
                "H2 重点约束记录："
                + "；".join(f"{t['order_id']}({t['hit_rules'][0]['rule_code']})" for t in h2_rules[:3])
            )
            evidence.append({"type": "machine", "ref": "H2", "text": f"H2 承接 {len([t for t in tasks if t['machine_code']=='H2'])} 道任务"})

    # 4. 问规则 / 命中 / 换模 / 延期 / 概览
    elif any(k in q for k in ["规则", "命中", "换模", "换型", "逾期", "延期", "准交"]):
        if pub_d:
            lines.append(
                f"当前生效版本 {pub_d['version_id']}（规则库{'开启' if pub_d['rules_enabled'] else '关闭'}）："
                f"准交率 {kpi.get('on_time_rate', 0)}%，平均利用率 {kpi.get('avg_utilization', 0)}%，"
                f"换型耗时 {kpi.get('total_changeover_min', 0)} 分钟（占比 {kpi.get('changeover_ratio', 0)}%）。"
            )
            if rule_hits:
                lines.append(
                    "本次排产命中非标规则："
                    + "；".join(f"{h['rule_code']} {h['rule_name']}（{h['count']}次）" for h in rule_hits)
                    + "。"
                )
                for h in rule_hits[:4]:
                    evidence.append({"type": "rule", "ref": h["rule_code"], "text": f"{h['rule_name']} 命中 {h['count']} 次"})
            late_orders = sorted({t["order_id"] for t in tasks if t["is_late"]})
            if late_orders:
                lines.append(f"存在交期风险的工单：{', '.join(late_orders)}，可在「模拟与插单」或「排产计划」中排查。")
            else:
                lines.append("当前已入排工单全部满足约定交期，无逾期风险。")
    else:
        # 通用快照概览回答
        lines.append(
            f"当前生效排产版本为 {pub_d['version_id'] if pub_d else '暂无'}："
            f"已排 {kpi.get('scheduled_order_count', 0)} 单，待确认拦截 {len(blocked)} 单，"
            f"准交率 {kpi.get('on_time_rate', 0)}%，平均产能利用率 {kpi.get('avg_utilization', 0)}%。"
        )
        locked = [t for t in tasks if t["is_locked"]]
        if locked:
            lines.append(f"车间已开工锁定保护任务 {len(locked)} 道（如 {locked[0]['order_id']} {locked[0]['op_name']} @ {locked[0]['machine_code']}）。")
        lines.append("您可以直接粘贴非标急单文本建单、口述一条新规则沉淀入库，或询问具体工单号/机台约束依据。")

    return {
        "answer": "\n".join(lines),
        "evidence": evidence,
        "suggested_action": _infer_suggested_action(q, blocked, machines),
        "engine_mode": "local_template",
    }


def _infer_suggested_action(
    question: str,
    blocked: list[dict[str, Any]],
    machines: list[dict[str, Any]],
) -> dict[str, str] | None:
    if any(m["status"] == "down" for m in machines):
        return {"label": "去生产执行处理异常", "tab": "execution"}
    if blocked and any(k in question for k in ["拦截", "待确认", "图号", "WO-2611-006"]):
        return {"label": "查看待确认工单", "tab": "orders"}
    if any(k in question for k in ["插单", "急单", "交期预估", "CTP"]):
        return {"label": "打开模拟与插单", "tab": "simulation"}
    if any(k in question for k in ["规则", "约束"]):
        return {"label": "查看非标规则库", "tab": "rules"}
    return None
