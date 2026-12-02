"""华固 AI 排产助手适配层。

职责红线：大模型绝不直接计算排产时间，仅负责：
1. 非标订单文本清洗打标（输出结构化草稿卡，人工确认后建单，并沉淀人工修正习惯）；
2. 口述规则转结构化草稿卡（自动做已有规则冲突/重叠预检，人工确认后入库 SQLite）；
3. 统一自然语言意图路由 + 确定性工具调用（自动解析询单/插单参数并调用后端确定性求解器返回白盒对比卡）；
4. 基于当前排产快照与执行日志做白盒可追溯问答与风险体检。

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
from backend.db import add_log, get_setting, now_str, row_to_dict, set_setting
from backend.solver.engine import run_ctp_comparison, run_rush_insert_comparison


def _is_llm_configured() -> bool:
    cfg = get_llm_config()
    return bool(cfg["api_base"] and cfg["api_key"] and cfg["model"])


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


# ==================== 0. 沉淀经验记忆与助手状态 ====================


def _load_ai_memory(conn: sqlite3.Connection) -> dict[str, Any]:
    mem = get_setting(conn, "ai_memory")
    if isinstance(mem, dict):
        mem.setdefault("customer_prefs", {})
        mem.setdefault("recent_corrections", [])
        mem.setdefault("feedback_count", 0)
        return mem
    return {
        "customer_prefs": {},
        "recent_corrections": [],
        "feedback_count": 0,
    }


def get_agent_status(conn: sqlite3.Connection) -> dict[str, Any]:
    """返回 AI 助手运行模式与当前已沉淀的工厂经验统计。"""
    mem = _load_ai_memory(conn)
    tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
    rule_count = int(conn.execute("SELECT COUNT(*) AS c FROM rules WHERE enabled = 1").fetchone()["c"])
    return {
        "engine_mode": "llm" if _is_llm_configured() else "local_template",
        "model_name": get_llm_config().get("model") or "本地确定性语义模板",
        "memory_stats": {
            "feedback_count": int(mem.get("feedback_count", 0)),
            "customer_pref_count": len(mem.get("customer_prefs") or {}),
            "active_rule_count": rule_count,
            "tag_count": len(tag_dict),
        },
        "recent_corrections": (mem.get("recent_corrections") or [])[:5],
    }


def record_order_feedback(
    conn: sqlite3.Connection,
    raw_text: str,
    ai_draft: dict[str, Any],
    final_order: dict[str, Any],
    order_id: str = "",
) -> dict[str, Any]:
    """记录用户在订单草稿卡上的人工修正并沉淀为企业接单经验。"""
    diffs: list[str] = []
    changed_fields: list[str] = []

    def _norm_tags(val: Any) -> list[str]:
        return sorted({str(x).strip() for x in (val or []) if str(x).strip()})

    if str(ai_draft.get("customer_name") or "").strip() != str(final_order.get("customer_name") or "").strip():
        changed_fields.append("customer_name")
        diffs.append(f"客户名：{ai_draft.get('customer_name')} → {final_order.get('customer_name')}")
    if str(ai_draft.get("customer_level") or "") != str(final_order.get("customer_level") or ""):
        changed_fields.append("customer_level")
        diffs.append(f"客户等级：{ai_draft.get('customer_level')} → {final_order.get('customer_level')}")
    if str(ai_draft.get("product_code") or "") != str(final_order.get("product_code") or ""):
        changed_fields.append("product_code")
        diffs.append(f"匹配产品：{ai_draft.get('product_code')} → {final_order.get('product_code')}")
    if int(ai_draft.get("quantity") or 0) != int(final_order.get("quantity") or 0):
        changed_fields.append("quantity")
        diffs.append(f"数量：{ai_draft.get('quantity')} → {final_order.get('quantity')}")
    if str(ai_draft.get("due_date") or "") != str(final_order.get("due_date") or ""):
        changed_fields.append("due_date")
        diffs.append(f"交期：{ai_draft.get('due_date')} → {final_order.get('due_date')}")
    if bool(ai_draft.get("is_urgent")) != bool(final_order.get("is_urgent")):
        changed_fields.append("is_urgent")
        diffs.append(f"加急状态：{'加急' if final_order.get('is_urgent') else '普通'}")
    if bool(ai_draft.get("drawing_confirmed")) != bool(final_order.get("drawing_confirmed")):
        changed_fields.append("drawing_confirmed")
        diffs.append(f"图号确认：{'已签认' if final_order.get('drawing_confirmed') else '待确认'}")
    if _norm_tags(ai_draft.get("tags")) != _norm_tags(final_order.get("tags")):
        changed_fields.append("tags")
        diffs.append(f"特征标签：{', '.join(final_order.get('tags') or [])}")

    mem = _load_ai_memory(conn)
    cust_name = str(final_order.get("customer_name") or "").strip()
    learned_summary = ""

    if changed_fields and cust_name:
        prefs = mem["customer_prefs"]
        prev_pref = prefs.get(cust_name, {})
        merged_tags = list(
            dict.fromkeys((prev_pref.get("preferred_tags") or []) + list(final_order.get("tags") or []))
        )
        prefs[cust_name] = {
            "customer_level": final_order.get("customer_level") or prev_pref.get("customer_level") or "A",
            "product_code": final_order.get("product_code") or prev_pref.get("product_code") or "",
            "preferred_tags": merged_tags[:8],
            "is_urgent_default": bool(final_order.get("is_urgent")),
            "updated_at": now_str(),
        }
        mem["feedback_count"] = int(mem.get("feedback_count", 0)) + 1
        learned_summary = f"已记住「{cust_name}」的人工修正（{'；'.join(diffs[:3])}），下次同客户来单将自动优先套用"
        record = {
            "time": now_str(),
            "order_id": order_id,
            "customer_name": cust_name,
            "changed_fields": changed_fields,
            "diffs": diffs,
            "summary": learned_summary,
        }
        mem["recent_corrections"] = [record] + (mem.get("recent_corrections") or [])[:19]
        set_setting(conn, "ai_memory", mem)

        # 若新增了词典里还没有的标签，也顺带沉淀进标签词典
        tag_dict: list[str] = get_setting(conn, "tag_dictionary") or []
        new_added = False
        for t in final_order.get("tags") or []:
            if t and t not in tag_dict:
                tag_dict.append(t)
                new_added = True
        if new_added:
            set_setting(conn, "tag_dictionary", tag_dict)

        add_log(
            conn,
            log_type="ai_order_feedback",
            entity_type="order",
            entity_id=order_id or cust_name,
            operator="计划员人工修正",
            summary=learned_summary,
            detail={
                "raw_text": raw_text[:200],
                "changed_fields": changed_fields,
                "diffs": diffs,
            },
        )

    return {
        "learned": bool(changed_fields),
        "changed_fields": changed_fields,
        "diffs": diffs,
        "learned_summary": learned_summary,
        "feedback_count": int(mem.get("feedback_count", 0)),
    }


# ==================== 1. 非标订单文本清洗打标 ====================


def _extract_due_datetime(text: str, default_days: int = 2) -> datetime:
    base = datetime.strptime(HORIZON_START_ISO, "%Y-%m-%d %H:%M")
    due_dt = base + timedelta(days=default_days, hours=9)  # 默认 12-02 17:00
    # 剔除工单号 / 产品编码 / 图号，避免把 WO-2611-004 等误判为日期
    cleaned = re.sub(r"\b(?:WO|FG|DWG|SIM|R)-[A-Za-z0-9\-]+\b", " ", text, flags=re.IGNORECASE)
    m_date = re.search(r"(?<!\d)(20\d{2})[-/年](1[0-2]|0?[1-9])[-/月](3[01]|[12]\d|0?[1-9])(?!\d)", cleaned)
    m_md = re.search(r"(?<!\d)(1[0-2]|0?[1-9])[-/月](3[01]|[12]\d|0?[1-9])[日号]?(?!\d)", cleaned)
    try:
        if m_date:
            due_dt = datetime(int(m_date.group(1)), int(m_date.group(2)), int(m_date.group(3)), 17, 0)
        elif m_md:
            due_dt = datetime(2026, int(m_md.group(1)), int(m_md.group(2)), 17, 0)
        elif "今天" in cleaned or "今晚" in cleaned or "当天" in cleaned:
            due_dt = base.replace(hour=17, minute=30)
        elif "明天" in cleaned or "次日" in cleaned:
            due_dt = (base + timedelta(days=1)).replace(hour=17, minute=0)
        elif "后天" in cleaned:
            due_dt = (base + timedelta(days=2)).replace(hour=17, minute=0)
        elif "大后天" in cleaned:
            due_dt = (base + timedelta(days=3)).replace(hour=17, minute=0)
        elif "周二" in cleaned:
            due_dt = (base + timedelta(days=1)).replace(hour=17, minute=0)
        elif "周三" in cleaned:
            due_dt = (base + timedelta(days=2)).replace(hour=17, minute=0)
        elif "周四" in cleaned:
            due_dt = (base + timedelta(days=3)).replace(hour=17, minute=0)
        elif "周五" in cleaned:
            due_dt = (base + timedelta(days=4)).replace(hour=17, minute=0)
    except ValueError:
        pass

    if "上午" in cleaned or "中午前" in cleaned or "12点" in cleaned:
        due_dt = due_dt.replace(hour=12, minute=0)
    elif "下午2点" in cleaned or "14点" in cleaned:
        due_dt = due_dt.replace(hour=14, minute=0)
    elif "下午3点" in cleaned or "15点" in cleaned:
        due_dt = due_dt.replace(hour=15, minute=0)
    elif "下午4点" in cleaned or "16点" in cleaned:
        due_dt = due_dt.replace(hour=16, minute=0)
    elif "下班前" in cleaned or "17点" in cleaned or "下午5点" in cleaned:
        due_dt = due_dt.replace(hour=17, minute=0)
    return due_dt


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
    mem = _load_ai_memory(conn)
    customer_prefs: dict[str, Any] = mem.get("customer_prefs") or {}

    # 优先尝试外部 OpenAI 兼容模型（若已配置且在线）
    llm_res = _try_llm_json(
        system_prompt=(
            "你是华固紧固件工厂的订单清洗助手。根据用户输入提取结构化 JSON，不要编造不存在的产品编码。"
            f"可选产品: {[(p['product_code'], p['name'], p['product_family']) for p in products]}。"
            f"已有特征标签词典: {tag_dict}。"
            f"历史人工修正沉淀的客户偏好: {json.dumps(customer_prefs, ensure_ascii=False)}。"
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
        llm_res.setdefault("memory_hits", [])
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

    # 2) 提取客户名（先匹配已沉淀记忆的客户，再匹配常见客户词典）
    customer_name = "温州非标急单客户"
    matched_memory_cust: str | None = None
    for saved_cust in sorted(customer_prefs.keys(), key=len, reverse=True):
        if saved_cust and (saved_cust in text or saved_cust[:4] in text):
            customer_name = saved_cust
            matched_memory_cust = saved_cust
            break

    if not matched_memory_cust:
        for kw in [
            "台州吉利", "吉利汽配", "宁波华翔", "瑞安博泰", "乐清正泰",
            "温州恒通", "永嘉育才", "杭州宏远", "温州瑞立", "温州东瓯",
            "奇瑞配套", "比亚迪配套", "正泰配套", "华翔汽配",
        ]:
            if kw in text:
                customer_name = kw
                break
        else:
            m_cust = re.search(r"^([\u4e00-\u9fa5A-Za-z0-9]{2,10})(?:急单|订单|客户|发来|想加|要加|新加|询问|询单|要|：|:)", text)
            if m_cust:
                cand = m_cust.group(1)
                if not any(stop in cand for stop in ["如果", "帮我", "请问", "现在", "今天", "明天"]):
                    customer_name = cand

    # 3) 匹配产品（显式规格词优先，否则可回退沉淀的客户偏好）
    explicit_product = None
    if any(k in text for k in ["台阶", "M12", "非标汽配", "精密汽配"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-AUTO-M12S"), None)
    elif any(k in text for k in ["课桌", "家具", "校具", "M6", "免热处理"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-DESK-M6"), None)
    elif any(k in text for k in ["不锈钢", "304", "螺柱", "M14", "正泰"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-STUD-M14"), None)
    elif any(k in text for k in ["外六角", "M8"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-HEX-M8"), None)
    elif any(k in text for k in ["锚栓", "膨胀"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-ANCHOR-M10"), None)
    elif any(k in text for k in ["法兰", "M10"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-FL-M10"), None)
    elif any(k in text for k in ["汽配", "非标", "吉利", "比亚迪", "博世"]):
        explicit_product = next((p for p in products if p["product_code"] == "FG-AUTO-M12S"), None)

    chosen = explicit_product or products[0]
    memory_hits: list[str] = []

    is_vip = any(k in text.upper() for k in ["VIP", "吉利", "华翔", "正泰", "大客户", "重点", "比亚迪"])
    customer_level = "VIP" if is_vip else ("A" if any(k in text for k in ["汽配", "恒通", "博泰"]) else "B")

    # 应用历史沉淀记忆（客户偏好）
    pref = customer_prefs.get(matched_memory_cust or customer_name)
    if pref:
        if not explicit_product and pref.get("product_code"):
            pref_prod = next((p for p in products if p["product_code"] == pref["product_code"]), None)
            if pref_prod:
                chosen = pref_prod
                memory_hits.append(f"参考上次人工修正：为「{customer_name}」优先匹配 {pref_prod['product_code']}")
        if pref.get("customer_level") and pref["customer_level"] != customer_level:
            customer_level = pref["customer_level"]
            memory_hits.append(f"参考上次人工修正：将「{customer_name}」等级设为 {customer_level}")
        elif not memory_hits and pref.get("product_code"):
            memory_hits.append(f"已命中「{customer_name}」历史接单档案（常用 {pref['product_code']} / {pref.get('customer_level', 'A')}级）")

    # 4) 特征标签自动识别（含词典匹配 + 常见工艺词 + 沉淀偏好标签）
    tags = list(chosen.get("default_tags") or [])
    keyword_tags = {
        "非标": "非标",
        "台阶": "带台阶",
        "阶梯": "带台阶",
        "变径": "带台阶",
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
    if pref and pref.get("preferred_tags"):
        extra_added = []
        for pt in pref["preferred_tags"]:
            if pt not in tags and pt != "标准件":
                tags.append(pt)
                extra_added.append(pt)
        if extra_added:
            memory_hits.append(f"自动补齐历史沉淀标签：{', '.join(extra_added)}")

    # 5) 判定非标 / 紧急 / 图号确认状态
    is_non_standard = ("非标" in tags) or ("带台阶" in tags) or ("非标" in text) or ("定做" in text)
    is_urgent = any(k in text for k in ["急", "加急", "插单", "明天", "立刻", "抓紧", "赶"])
    if pref and pref.get("is_urgent_default") and not is_urgent:
        is_urgent = True
    unconfirmed_hints = ["未确认", "没确认", "还没签", "未签", "待确认", "没发图", "口头", "修订版", "图号待", "没签字"]
    drawing_confirmed = not any(k in text for k in unconfirmed_hints)
    if is_non_standard and "已确认" not in text and "图号已" not in text:
        if any(k in text for k in ["图号", "图纸", "工艺卡", "修订"]):
            drawing_confirmed = False

    drawing_no = "DWG-AUTO-B（待确认）" if not drawing_confirmed else f"DWG-{chosen['mold_family']}-A1"
    m_dwg = re.search(r"(?:图号|图纸|工艺卡)[：:\s]*([A-Za-z0-9\-_]{3,20})", text)
    if m_dwg:
        drawing_no = m_dwg.group(1)

    # 6) 解析交期
    due_dt = _extract_due_datetime(text, default_days=2)

    notes = [
        f"自动匹配产品：{chosen['product_code']} {chosen['name']}（{chosen['product_family']}）",
        f"自动打标特征：{', '.join(tags)}",
    ]
    if memory_hits:
        notes.extend(memory_hits)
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
        "memory_hits": memory_hits,
        "engine_mode": "local_template",
    }


# ==================== 2. 口述规则转结构化草稿卡（带冲突预检） ====================


def _detect_rule_conflicts(
    conn: sqlite3.Connection,
    template_type: str,
    condition: dict[str, Any],
    action: dict[str, Any],
) -> list[dict[str, str]]:
    """对比当前规则库，检测潜在重复、重叠或机台约束冲突。"""
    existing = [
        {
            **row_to_dict(r),
            "condition": json.loads(r["condition_json"]),
            "action": json.loads(r["action_json"]),
        }
        for r in conn.execute("SELECT * FROM rules WHERE enabled = 1 ORDER BY rule_code")
    ]
    conflicts: list[dict[str, str]] = []
    new_op = condition.get("op_name")
    new_tags = set(condition.get("tags_any") or [])
    new_allowed = set(action.get("allowed_machines") or [])
    new_forbidden = set(action.get("forbidden_machines") or [])

    for r in existing:
        rc = r["condition"]
        ra = r["action"]
        same_op = bool(new_op and rc.get("op_name") == new_op)
        overlap_tags = bool(new_tags and (new_tags & set(rc.get("tags_any") or [])))

        if template_type == "machine_restrict" and r["template_type"] == "machine_restrict" and same_op:
            old_allowed = set(ra.get("allowed_machines") or [])
            old_forbidden = set(ra.get("forbidden_machines") or [])
            # 机台互斥冲突
            if (new_allowed and old_forbidden and (new_allowed & old_forbidden)) or (
                new_forbidden and old_allowed and (new_forbidden & old_allowed)
            ):
                conflicts.append(
                    {
                        "rule_code": r["rule_code"],
                        "rule_name": r["name"],
                        "level": "warning",
                        "message": f"与已有规则 {r['rule_code']}（{r['name']}）在同一工序「{new_op}」存在机台限定/禁用冲突，建议确认适用标签边界。",
                    }
                )
            elif overlap_tags or (new_allowed and old_allowed == new_allowed):
                conflicts.append(
                    {
                        "rule_code": r["rule_code"],
                        "rule_name": r["name"],
                        "level": "info",
                        "message": f"与已有规则 {r['rule_code']}（{r['name']}）均作用于「{new_op}」且条件相近，入库后将叠加生效。",
                    }
                )
        elif template_type == "no_cross_shift" and r["template_type"] == "no_cross_shift" and same_op:
            conflicts.append(
                {
                    "rule_code": r["rule_code"],
                    "rule_name": r["name"],
                    "level": "warning",
                    "message": f"规则库已存在同工序不可跨班规则 {r['rule_code']}（{r['name']}），无需重复录入。",
                }
            )
        elif (
            template_type == "conditional_skip_or_setup"
            and r["template_type"] == "conditional_skip_or_setup"
            and action.get("skip_op_name")
            and ra.get("skip_op_name") == action.get("skip_op_name")
            and overlap_tags
        ):
            conflicts.append(
                {
                    "rule_code": r["rule_code"],
                    "rule_name": r["name"],
                    "level": "warning",
                    "message": f"与已有规则 {r['rule_code']}（{r['name']}）跳过同一工序且标签重叠。",
                }
            )
        elif (
            template_type == "manual_confirm_block"
            and r["template_type"] in ("manual_confirm_block", "manual_checklist")
            and condition.get("drawing_confirmed") is False
            and rc.get("drawing_confirmed") is False
        ):
            conflicts.append(
                {
                    "rule_code": r["rule_code"],
                    "rule_name": r["name"],
                    "level": "info",
                    "message": f"规则库已有图号门禁规则 {r['rule_code']}（{r['name']}），若针对特定客户/标签可保留作为补充。",
                }
            )
    return conflicts[:3]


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
            "template_type 必须是以下 4 类之一: manual_confirm_block（需人工确认）, "
            "machine_restrict（机台限定/禁用）, no_cross_shift（工序不可跨班中断）, conditional_skip_or_setup（条件跳过工序/特殊换型）。"
            "category 必须是 pre_check（需人工确认）或 hard_constraint（硬约束）。"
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
    }:
        llm_res["rule_code"] = next_code
        llm_res["engine_mode"] = "llm"
        llm_res["conflicts"] = _detect_rule_conflicts(
            conn,
            llm_res["template_type"],
            llm_res.get("condition") or {},
            llm_res.get("action") or {},
        )
        return llm_res

    # 本地确定性规则草稿提取模板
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

    matched_tags: list[str] = [t for t in tag_dict if t in text]
    new_tags: list[str] = []
    candidate_new = ["防松涂层", "加长杆", "出口北美", "出口欧盟", "汽车底盘", "盐雾测试", "电镀黑锌", "细牙"]
    for cand in candidate_new:
        if cand in text and cand not in matched_tags:
            matched_tags.append(cand)
            if cand not in tag_dict:
                new_tags.append(cand)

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
        template_type = "manual_confirm_block"
        condition["checklist_confirmed"] = False
        if not matched_tags:
            condition["tags_any"] = ["高风险模具"]
        action = {"block_reason": f"排产前需人工确认：{text[:40]}"}
        name = f"{'/'.join(condition.get('tags_any', ['指定工艺']))}排产前需人工确认"
    else:
        category = "pre_check"
        template_type = "manual_confirm_block"
        if any(k in text for k in ["图号", "图纸", "签字", "未确认"]):
            condition["drawing_confirmed"] = False
        else:
            condition["checklist_confirmed"] = False
        action = {"block_reason": f"命中人工确认规则，放行后方可入排：{text[:40]}"}
        name = f"{'/'.join(matched_tags or ['非标订单'])}需人工确认"

    conflicts = _detect_rule_conflicts(conn, template_type, condition, action)

    return {
        "rule_code": next_code,
        "name": name,
        "category": category,
        "template_type": template_type,
        "condition": condition,
        "action": action,
        "description": text,
        "new_tags": new_tags,
        "conflicts": conflicts,
        "human_summary": f"已转换为【{name}】（{next_code}），确认入库后立即持久化至 SQLite 并在下次排产 100% 确定性生效。",
        "engine_mode": "local_template",
    }


# ==================== 3. 统一自然语言意图路由 + 确定性工具调用 + 白盒问答 ====================


def _detect_intent(text: str) -> str:
    q = text.strip()
    is_question_about_rules = any(
        k in q for k in ["命中了哪些", "哪些规则", "规则汇总", "为什么拦截", "为何拦截", "被拦截", "为什么没排"]
    )
    has_wo_id = bool(re.search(r"WO-\d{4}-\d{3}", q.upper()))

    # 1) 明确口述规则沉淀（如「以后凡是…只能使用H2」「热处理不可跨班」「非标未确认图号必须拦截」）
    rule_triggers = [
        "只能走", "只能用", "只能使用", "只能排", "只能分配", "仅允许", "仅限", "限定机台", "限定用", "必须走", "必须使用",
        "禁止用", "禁止使用", "不能用", "不能使用", "禁用", "不要用",
        "不可跨班", "不能跨班", "禁止跨班", "不跨班",
        "自动跳过", "跳过热处理", "免做", "免热处理", "加清机", "额外加", "新增规则", "加一条规则", "记住一条规则", "录一条规则",
        "排产前必须", "排产前需", "必须人工确认", "拦截待确认", "凡是",
    ]
    if not is_question_about_rules and any(k in q for k in rule_triggers):
        return "draft_rule"

    # 2) 新询单交期预估（CTP）：问“新单/再加一单/能不能交/最快什么时候交”
    ctp_triggers = [
        "能不能交", "来得及吗", "来得及不", "最快什么时候", "什么时候能交", "几天能交",
        "交期预估", "报交期", "报个交期", "CTP", "ctp", "新询单", "问交期", "接不接得了", "能接吗",
    ]
    if not has_wo_id and any(k in q for k in ctp_triggers):
        return "ctp_simulate"

    # 3) 紧急插单影响试算（针对已有工单提前交货或问“影响哪些老单”）
    rush_triggers = [
        "紧急插单", "插单试算", "插单对比", "影响哪些老单", "影响哪几张", "会不会影响老单",
        "提前到", "提前交", "拉提前", "赶到明天", "救火模式",
    ]
    if any(k in q for k in rush_triggers) or (has_wo_id and any(k in q for k in ["插单", "提前", "加急", "赶货"])):
        return "rush_simulate"

    # 4) 杂乱微信/非标下单文本清洗
    has_qty = bool(re.search(r"(\d+(?:\.\d+)?\s*(?:万|千|k|K|w|W|件|支|个|颗|套|只|pcs|PCS))", q))
    has_prod_or_order = any(
        k in q for k in ["螺栓", "螺柱", "锚栓", "M12", "M10", "M8", "M6", "M14", "急单", "下单", "建单", "要货", "发微信", "图纸", "图号"]
    )
    if not has_wo_id and has_qty and has_prod_or_order and not q.endswith("？") and not q.endswith("?"):
        return "parse_order"
    if not has_wo_id and any(k in q for k in ["急单：", "微信急单", "帮我建单", "清洗这条订单", "解析订单"]):
        return "parse_order"

    # 5) 全局排产体检与风险诊断
    if any(k in q for k in ["体检", "风险诊断", "排产诊断", "有什么风险", "有哪些隐患", "今天要注意", "汇报", "老板问", "瓶颈分析"]):
        return "risk_diagnose"

    return "trace_qa"


def _handle_ctp_from_chat(conn: sqlite3.Connection, q: str) -> dict[str, Any]:
    parsed = parse_order_text(conn, q)
    # CTP 场景下若用户没写具体日期，默认期望 12-03 17:00
    if not any(k in q for k in ["今天", "明天", "后天", "周", "月", "-", "/"]):
        base = datetime.strptime(HORIZON_START_ISO, "%Y-%m-%d %H:%M")
        parsed["due_date"] = (base + timedelta(days=3)).replace(hour=17, minute=0).strftime("%Y-%m-%d %H:%M")

    res = run_ctp_comparison(
        conn,
        customer_name=parsed["customer_name"],
        customer_level=parsed["customer_level"],
        product_code=parsed["product_code"],
        quantity=int(parsed["quantity"]),
        desired_due_date=parsed["due_date"],
        is_non_standard=bool(parsed["is_non_standard"]),
        tags=parsed["tags"],
    )
    cons = res["conservative"]
    aggr = res["aggressive"]

    cons_ok = "可按期交付" if cons["meets_desired"] else "会晚于期望交期"
    aggr_ok = "可按期交付" if aggr["meets_desired"] else "仍晚于期望交期"
    answer = (
        f"已调用确定性求解器完成「{parsed['customer_name']} · {parsed['product_name']} × {parsed['quantity']}件」的双模式交期预估试算（期望交期 {parsed['due_date']}）：\n"
        f"• 保守预估（不扰老单）：预计 {cons['promised_delivery_date']} 完工（{cons_ok}，影响老单 {cons['affected_old_orders']} 张）；\n"
        f"• 激进预估（优先插排）：最快 {aggr['promised_delivery_date']} 完工（{aggr_ok}，影响老单 {aggr['affected_old_orders']} 张，换模变化 {aggr['changeover_delta_minutes']:+d} 分钟）。\n"
        f"您可以直接在下方卡片一键采纳并转正建单，或前往「插单与模拟」查看完整受影响工单明细。"
    )
    return {
        "intent": "ctp_simulate",
        "answer": answer,
        "tool_steps": [
            {"step": 1, "title": "识别对话意图", "status": "done", "detail": "判定为「新询单交期预估」决策查询"},
            {
                "step": 2,
                "title": "提取结构化询单参数",
                "status": "done",
                "detail": f"{parsed['customer_name']} · {parsed['product_code']} · {parsed['quantity']}件 · 期望 {parsed['due_date']}",
            },
            {
                "step": 3,
                "title": "调用确定性求解器双模式试算",
                "status": "done",
                "detail": f"生成未发布方案 {cons['version_id']}（保守）与 {aggr['version_id']}（激进）",
            },
        ],
        "ctp_result": res,
        "evidence": [
            {"type": "plan_version", "ref": cons["version_id"], "text": f"保守预估：{cons['promised_delivery_date']}"},
            {"type": "plan_version", "ref": aggr["version_id"], "text": f"激进预估：{aggr['promised_delivery_date']}"},
        ],
        "suggested_action": {"label": "去插单与模拟看全量明细", "tab": "simulation", "sub_tab": "ctp"},
        "engine_mode": parsed.get("engine_mode", "local_template"),
    }


def _handle_rush_from_chat(conn: sqlite3.Connection, q: str) -> dict[str, Any]:
    orders = [row_to_dict(r) for r in conn.execute("SELECT * FROM orders ORDER BY id")]
    # 1) 定位目标工单：优先显式工单号 → 客户/产品关键词 → 待确认/急单/最早未完工非锁定单
    target_order = None
    m_wo = re.search(r"WO-\d{4}-\d{3}", q.upper())
    if m_wo:
        oid = m_wo.group(0)
        target_order = next((o for o in orders if o["id"] == oid), None)

    if not target_order:
        for o in orders:
            short_cust = o["customer_name"][:4]
            if o["customer_name"] in q or (len(short_cust) >= 2 and short_cust in q):
                target_order = o
                break

    if not target_order:
        # 优先挑带台阶急单或未开工的靠后订单，避免选已开工的 WO-2611-001
        target_order = (
            next((o for o in orders if o["id"] == "WO-2611-006"), None)
            or next((o for o in orders if o["status"] != "in_progress"), None)
            or (orders[0] if orders else None)
        )

    if not target_order:
        return {
            "intent": "trace_qa",
            "answer": "当前数据库中没有可供插单试算的工单，请先新建工单。",
            "evidence": [],
            "suggested_action": {"label": "前往工单列表", "tab": "schedule"},
            "engine_mode": "local_template",
        }

    # 2) 解析目标提前交期
    if any(k in q for k in ["今天", "明天", "后天", "周", "月", "-", "/", "上午", "下午"]):
        target_due = _extract_due_datetime(q, default_days=1).strftime("%Y-%m-%d %H:%M")
    else:
        # 默认把目标交期提前 18 小时（不早于基准日 16:00）
        base = datetime.strptime(HORIZON_START_ISO, "%Y-%m-%d %H:%M")
        target_due = (base + timedelta(days=1)).replace(hour=15, minute=0).strftime("%Y-%m-%d %H:%M")

    res = run_rush_insert_comparison(
        conn,
        order_id=target_order["id"],
        target_due_date=target_due,
        force_confirm_drawing=True,
    )
    plan = res["plan"]
    status_txt = "可按新目标交期交付" if plan["rush_on_time"] else "仍略晚于目标交期"
    answer = (
        f"已调用确定性求解器，对工单 {target_order['id']}（{target_order['customer_name']} · {target_order['product_name']}）"
        f"执行紧急插单试算（目标提前至 {target_due}，严格保护车间已开工锁定任务）：\n"
        f"• 急单预计完工：{plan['rush_estimated_finish']}（{status_txt}）；\n"
        f"• 老单受影响情况：共影响 {plan['affected_old_orders']} 张老单，平均推迟 {plan['avg_delay_minutes']} 分钟，换模变化 {plan['changeover_delta_minutes']:+d} 分钟。\n"
        f"您可以在下方对比卡核对受影响老单明细，决定是否一键采纳并发布该插单方案。"
    )
    return {
        "intent": "rush_simulate",
        "answer": answer,
        "tool_steps": [
            {"step": 1, "title": "识别对话意图", "status": "done", "detail": "判定为「紧急插单影响试算」决策请求"},
            {
                "step": 2,
                "title": "锁定目标工单与提前交期",
                "status": "done",
                "detail": f"工单 {target_order['id']}（{target_order['customer_name']}）→ 目标交期 {target_due}",
            },
            {
                "step": 3,
                "title": "调用确定性引擎执行插单重排试算",
                "status": "done",
                "detail": f"生成未发布试算版本 {plan['version_id']}，对比基线 {res['baseline_version_id']}",
            },
        ],
        "rush_result": res,
        "evidence": [
            {"type": "order", "ref": target_order["id"], "text": f"目标急单：{target_order['customer_name']}"},
            {"type": "plan_version", "ref": plan["version_id"], "text": f"试算方案：影响 {plan['affected_old_orders']} 张老单"},
        ],
        "suggested_action": {"label": "去插单与模拟页深度对比", "tab": "simulation", "sub_tab": "rush"},
        "engine_mode": "local_template",
    }


def _handle_risk_diagnose(
    pub_d: dict[str, Any] | None,
    kpi: dict[str, Any],
    blocked: list[dict[str, Any]],
    tasks: list[dict[str, Any]],
    machines: list[dict[str, Any]],
    rule_hits: list[dict[str, Any]],
) -> dict[str, Any]:
    load_by_m: dict[str, int] = {}
    for t in tasks:
        load_by_m[t["machine_code"]] = load_by_m.get(t["machine_code"], 0) + int(t["process_minutes"]) + int(t["setup_minutes"])
    top_m = sorted(load_by_m.items(), key=lambda x: -x[1])[:2]
    late_orders = sorted({t["order_id"] for t in tasks if t["is_late"]})
    down_ms = [m["code"] for m in machines if m["status"] == "down"]
    locked = [t for t in tasks if t["is_locked"]]

    lines = [f"【当前排产风险体检 · 版本 {pub_d['version_id'] if pub_d else '-'}】"]
    # 1. 门禁与中断风险
    if blocked or down_ms:
        parts = []
        if blocked:
            parts.append(f"{len(blocked)} 张工单被门禁拦截待确认（{', '.join(b['order_id'] for b in blocked)}）")
        if down_ms:
            parts.append(f"机台 {', '.join(down_ms)} 处于异常中断")
        lines.append(f"1. 阻塞项：{'；'.join(parts)}，需优先人工处理。")
    else:
        lines.append("1. 阻塞项：当前无门禁阻断工单，全厂设备运行正常。")

    # 2. 交期与瓶颈机台
    top_txt = "、".join(f"{mc}({round(mins/60, 1)}h)" for mc, mins in top_m) if top_m else "暂无"
    if late_orders:
        lines.append(f"2. 交期与瓶颈：准交率 {kpi.get('on_time_rate', 0)}%，存在逾期风险工单 {', '.join(late_orders)}；负荷最高机台为 {top_txt}。")
    else:
        lines.append(f"2. 交期与瓶颈：当前已入排工单准交率 {kpi.get('on_time_rate', 0)}%（0 逾期）；高负荷机台集中在 {top_txt}。")

    # 3. 换模与锁定保护
    lines.append(
        f"3. 换模与保护：总换型 {kpi.get('total_changeover_min', 0)} 分钟（占比 {kpi.get('changeover_ratio', 0)}%），"
        f"已锁定保护车间在制任务 {len(locked)} 道，累计命中非标规则 {sum(h['count'] for h in rule_hits)} 次。"
    )

    ev = []
    if pub_d:
        ev.append({"type": "plan_version", "ref": pub_d["version_id"], "text": pub_d["label"]})
    for b in blocked[:2]:
        ev.append({"type": "order", "ref": b["order_id"], "text": "待确认拦截"})
    for mc, mins in top_m:
        ev.append({"type": "machine", "ref": mc, "text": f"排产负荷 {round(mins/60, 1)}h"})

    return {
        "intent": "risk_diagnose",
        "answer": "\n".join(lines),
        "tool_steps": [
            {"step": 1, "title": "读取权威排产快照", "status": "done", "detail": f"加载版本 {pub_d['version_id'] if pub_d else '-'} 与 {len(tasks)} 道工序任务"},
            {"step": 2, "title": "扫描门禁、交期与机台瓶颈", "status": "done", "detail": f"检查 {len(machines)} 台设备负荷、{len(blocked)} 张待确认单与规则命中日志"},
        ],
        "evidence": ev,
        "suggested_action": (
            {"label": "去处理待确认工单", "tab": "schedule", "sub_tab": "pending_confirm"}
            if blocked
            else {"label": "去查看排产甘特图", "tab": "schedule", "sub_tab": "gantt"}
        ),
        "engine_mode": "local_template",
    }


def answer_traceable_chat(conn: sqlite3.Connection, question: str) -> dict[str, Any]:
    q = (question or "").strip()

    # 统一自然语言入口：先做智能意图路由
    intent = _detect_intent(q)
    if intent == "parse_order":
        draft = parse_order_text(conn, q)
        mem_note = f"（已命中 {len(draft.get('memory_hits') or [])} 条历史人工修正经验）" if draft.get("memory_hits") else ""
        return {
            "intent": "parse_order",
            "answer": f"已识别为非标/急单微信文本，自动清洗并打标完成{mem_note}。请核对下方草稿卡，点击「确认建单」入库：",
            "tool_steps": [
                {"step": 1, "title": "识别对话意图", "status": "done", "detail": "判定为「非标订单文本清洗建单」"},
                {
                    "step": 2,
                    "title": "提取字段与标签词典匹配",
                    "status": "done",
                    "detail": f"匹配产品 {draft['product_code']} · 打标 {', '.join(draft['tags'])}",
                },
            ],
            "draft_order": draft,
            "evidence": [{"type": "product", "ref": draft["product_code"], "text": draft["product_name"]}],
            "suggested_action": None,
            "engine_mode": draft.get("engine_mode", "local_template"),
        }

    if intent == "draft_rule":
        draft = draft_rule_from_speech(conn, q)
        conflict_tip = (
            f"\n⚠️ 冲突预检：检测到 {len(draft['conflicts'])} 条相关/冲突规则，请先查看卡片提示再决定是否入库。"
            if draft.get("conflicts")
            else ""
        )
        return {
            "intent": "draft_rule",
            "answer": (draft.get("human_summary") or "已生成结构化规则草稿，请确认后写入规则库：") + conflict_tip,
            "tool_steps": [
                {"step": 1, "title": "识别对话意图", "status": "done", "detail": "判定为「老师傅口述经验转结构化规则」"},
                {
                    "step": 2,
                    "title": "规则建模与冲突预检",
                    "status": "done",
                    "detail": f"生成规则草稿 {draft['rule_code']}，扫描已有规则发现 {len(draft.get('conflicts') or [])} 条关联提示",
                },
            ],
            "draft_rule": draft,
            "evidence": [{"type": "rule", "ref": draft["rule_code"], "text": draft["name"]}],
            "suggested_action": None,
            "engine_mode": draft.get("engine_mode", "local_template"),
        }

    if intent == "ctp_simulate":
        return _handle_ctp_from_chat(conn, q)

    if intent == "rush_simulate":
        return _handle_rush_from_chat(conn, q)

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

    if intent == "risk_diagnose":
        return _handle_risk_diagnose(pub_d, kpi, blocked, tasks, machines, rule_hits)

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
            "intent": "trace_qa",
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
                lines.append("请前往「工单与排产 → 待确认」人工确认放行后重新排产。")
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
    elif any(k in q for k in ["H2", "H1", "H3", "HT1", "机台", "瓶颈", "负荷", "故障", "中断"]):
        down_ms = [m for m in machines if m["status"] == "down"]
        if down_ms:
            lines.append("当前异常中断机台：" + "、".join(f"{m['code']}({m['status_note'] or '故障中断'})" for m in down_ms) + "。")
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
        h2_rules = [t for t in tasks if t["machine_code"] == "H2" and any(h["rule_code"] in ("R-002", "L1-LOCK", "现场锁定") for h in t["hit_rules"])]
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
            else:
                lines.append("当前规则库暂无生效命中记录，您可以直接口述一条工艺规则沉淀入库。")
            late_orders = sorted({t["order_id"] for t in tasks if t["is_late"]})
            if late_orders:
                lines.append(f"存在交期风险的工单：{', '.join(late_orders)}，可在「插单与模拟」或「甘特图」中排查。")
            else:
                lines.append("当前已入排工单全部满足约定交期，无逾期风险。")
    else:
        lines.append(
            f"当前生效排产版本为 {pub_d['version_id'] if pub_d else '暂无'}："
            f"已排 {kpi.get('scheduled_order_count', 0)} 单，待确认拦截 {len(blocked)} 单，"
            f"准交率 {kpi.get('on_time_rate', 0)}%，平均产能利用率 {kpi.get('avg_utilization', 0)}%。"
        )
        locked = [t for t in tasks if t["is_locked"]]
        if locked:
            lines.append(f"车间已开工锁定保护任务 {len(locked)} 道（如 {locked[0]['order_id']} {locked[0]['op_name']} @ {locked[0]['machine_code']}）。")
        lines.append("您可以直接贴微信急单建单、口述规则沉淀入库、问新单交期、试算急单插单影响，或做排产风险体检。")

    return {
        "intent": "trace_qa",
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
    if blocked and any(k in question for k in ["拦截", "待确认", "图号", "WO-2611-006"]):
        return {"label": "查看待确认工单", "tab": "schedule", "sub_tab": "pending_confirm"}
    if any(k in question for k in ["插单", "急单", "交期预估", "CTP"]):
        return {"label": "打开插单与模拟", "tab": "simulation"}
    if any(k in question for k in ["规则", "约束"]):
        return {"label": "查看非标规则库", "tab": "rules", "sub_tab": "rules"}
    if any(k in question for k in ["甘特", "排产", "机台", "H2", "瓶颈", "负荷"]):
        return {"label": "查看排产甘特图", "tab": "schedule", "sub_tab": "gantt"}
    return None
