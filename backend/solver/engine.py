"""四层确定性排产求解引擎：门禁预检 → 硬约束裁剪 → 多策略求解与评分 → 快照落库与白盒留痕。"""
from __future__ import annotations

import json
import math
import sqlite3
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from backend.config import DAILY_SHIFTS, HORIZON_START_ISO
from backend.db import add_log, get_setting, now_str, row_to_dict, set_setting
from backend.solver.base import BaseScheduler, ScheduleInput, ScheduleOutput

DT_FMT = "%Y-%m-%d %H:%M"
HORIZON_START = datetime.strptime(HORIZON_START_ISO, DT_FMT)
CALENDAR_DAYS = 14


def parse_dt(s: str) -> datetime:
    s = (s or "").strip()
    if not s:
        return HORIZON_START
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(s[:19], fmt)
            if fmt == "%Y-%m-%d":
                dt = dt.replace(hour=17, minute=30)
            return dt
        except ValueError:
            continue
    return HORIZON_START


def fmt_dt(dt: datetime) -> str:
    return dt.strftime(DT_FMT)


def dt_to_min(dt: datetime) -> int:
    return int((dt - HORIZON_START).total_seconds() // 60)


def min_to_dt(minutes: int) -> datetime:
    return HORIZON_START + timedelta(minutes=minutes)


def min_to_str(minutes: int) -> str:
    return fmt_dt(min_to_dt(minutes))


def build_machine_working_intervals(
    machine: dict[str, Any],
    respect_calendar: bool = True,
) -> list[tuple[int, int]]:
    """构建机台在排产视窗内的可用工作时间区间列表（单位：自 HORIZON_START 起的分钟数）。"""
    shifts = machine.get("shift_calendar") or DAILY_SHIFTS
    raw_intervals: list[tuple[int, int]] = []

    if respect_calendar:
        for d in range(CALENDAR_DAYS):
            day_dt = HORIZON_START + timedelta(days=d)
            for s_str, e_str in shifts:
                sh, sm = map(int, s_str.split(":"))
                eh, em = map(int, e_str.split(":"))
                s_dt = day_dt.replace(hour=sh, minute=sm)
                e_dt = day_dt.replace(hour=eh, minute=em)
                raw_intervals.append((dt_to_min(s_dt), dt_to_min(e_dt)))
    else:
        raw_intervals.append((0, CALENDAR_DAYS * 24 * 60))

    # 减去计划保养 / 故障中断不可用窗
    unavail: list[tuple[int, int]] = []
    if respect_calendar:
        for w in machine.get("unavailable_windows") or []:
            ws = dt_to_min(parse_dt(w["start"]))
            we = dt_to_min(parse_dt(w["end"]))
            if we > ws:
                unavail.append((ws, we))

    # 若机台当前状态为中断(down)且未配置显式窗口，默认从第 1 天上午中断 4 小时模拟故障修复
    if machine.get("status") == "down" and not any(
        "故障" in (w.get("reason") or "") or "中断" in (w.get("reason") or "")
        for w in (machine.get("unavailable_windows") or [])
    ):
        unavail.append((0, 300))

    if not unavail:
        return raw_intervals

    result: list[tuple[int, int]] = []
    for a, b in raw_intervals:
        pieces = [(a, b)]
        for ua, ub in unavail:
            next_pieces: list[tuple[int, int]] = []
            for pa, pb in pieces:
                if ub <= pa or ua >= pb:
                    next_pieces.append((pa, pb))
                else:
                    if pa < ua:
                        next_pieces.append((pa, ua))
                    if ub < pb:
                        next_pieces.append((ub, pb))
            pieces = next_pieces
        result.extend(pieces)
    return sorted(result)


def subtract_busy_from_intervals(
    free_intervals: list[tuple[int, int]], busy_start: int, busy_end: int
) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for a, b in free_intervals:
        if busy_end <= a or busy_start >= b:
            out.append((a, b))
        else:
            if a < busy_start:
                out.append((a, busy_start))
            if busy_end < b:
                out.append((busy_end, b))
    return out


def allocate_interval(
    free_intervals: list[tuple[int, int]],
    earliest_start: int,
    setup_min: int,
    process_min: int,
    no_cross_shift: bool,
) -> tuple[int, int, int, int]:
    """在机台可用空闲段中寻找最早可放入的 (setup_start, setup_end, proc_start, proc_end)。

    所有单道工序为了甘特图清晰与工业可执行性，优先整段放入单一班次；
    若加工时长超过单个班次长度且未强制 `no_cross_shift`，允许跨越班间休息连续衔接。
    若开启 `no_cross_shift`（如热处理不可跨班），必须严格完整落入单一班次窗。
    """
    total = setup_min + process_min
    if total <= 0:
        return earliest_start, earliest_start, earliest_start, earliest_start

    # 1. 优先尝试单一连续空闲窗（不跨班）
    for a, b in free_intervals:
        s = max(a, earliest_start)
        if b - s >= total:
            setup_start = s
            setup_end = s + setup_min
            proc_start = setup_end
            proc_end = proc_start + process_min
            return setup_start, setup_end, proc_start, proc_end

    # 2. 若未强制不可跨班且超长工序超出单班时长，按多班次连续累计工时排入
    if not no_cross_shift:
        rem = total
        start_time = None
        end_time = None
        for a, b in free_intervals:
            s = max(a, earliest_start)
            if s >= b:
                continue
            if start_time is None:
                start_time = s
            avail = b - s
            if avail >= rem:
                end_time = s + rem
                rem = 0
                break
            rem -= avail
        if start_time is not None and end_time is not None and rem == 0:
            setup_start = start_time
            setup_end = start_time + setup_min
            return setup_start, setup_end, setup_end, end_time

    # 兜底：若视窗末端仍不足，顺延至最后一个区间之后
    fallback = max(earliest_start, free_intervals[-1][1] if free_intervals else 0)
    return fallback, fallback + setup_min, fallback + setup_min, fallback + total


def match_rule_condition(
    cond: dict[str, Any],
    order: dict[str, Any],
    op: dict[str, Any] | None = None,
    prev_material: str | None = None,
) -> bool:
    """确定性匹配规则条件 JSON（核心固定字段 + 特征标签 Tags + 工序/材质切换）。"""
    if not cond:
        return False

    order_tags = set(order.get("tags") or [])

    if "is_non_standard" in cond:
        if bool(order.get("is_non_standard")) != bool(cond["is_non_standard"]):
            return False
    if "is_urgent" in cond:
        if bool(order.get("is_urgent")) != bool(cond["is_urgent"]):
            return False
    if "drawing_confirmed" in cond:
        if bool(order.get("drawing_confirmed")) != bool(cond["drawing_confirmed"]):
            return False
    if "checklist_confirmed" in cond:
        if bool(order.get("checklist_confirmed")) != bool(cond["checklist_confirmed"]):
            return False
    if "material_ready" in cond:
        if bool(order.get("material_ready")) != bool(cond["material_ready"]):
            return False
    if "customer_level" in cond:
        if order.get("customer_level") != cond["customer_level"]:
            return False
    if "product_family" in cond:
        if order.get("product_family") != cond["product_family"]:
            return False
    if "product_code" in cond:
        if order.get("product_code") != cond["product_code"]:
            return False
    if "material" in cond:
        if cond["material"] not in (order.get("material") or ""):
            return False
    if "mold_family" in cond:
        if order.get("mold_family") != cond["mold_family"]:
            return False
    if "tags_any" in cond:
        req_any = cond["tags_any"] or []
        if req_any and not any(t in order_tags for t in req_any):
            return False
    if "tags_all" in cond:
        req_all = cond["tags_all"] or []
        if req_all and not all(t in order_tags for t in req_all):
            return False

    # 工序级条件
    if "op_name" in cond:
        if op is None:
            return False
        if cond["op_name"] not in (op.get("op_name") or ""):
            return False
    if "machine_group" in cond:
        if op is None:
            return False
        if op.get("machine_group") != cond["machine_group"]:
            return False

    # 材质跨不锈钢切换条件
    if cond.get("material_cross_stainless"):
        if prev_material is None:
            return False
        cur_is_ss = "不锈钢" in (order.get("material") or "") or "SUS" in (order.get("material") or "")
        prev_is_ss = "不锈钢" in prev_material or "SUS" in prev_material
        if cur_is_ss == prev_is_ss:
            return False

    return True


class DeterministicScheduler(BaseScheduler):
    """纯 Python 四层确定性排产求解器（毫秒级、完全可复算、白盒可解释）。"""

    def solve(self, data: ScheduleInput) -> ScheduleOutput:
        active_rules = [r for r in data.rules if r.get("enabled")] if data.rules_enabled else []
        pre_rules = [r for r in active_rules if r["category"] == "pre_check"]
        hard_rules = [r for r in active_rules if r["category"] == "hard_constraint"]
        soft_rules = [r for r in active_rules if r["category"] == "soft_preference"]

        # ============ Layer ① 门禁预检 (Pre-Check) ============
        blocked_orders: list[dict[str, Any]] = []
        schedulable_orders: list[dict[str, Any]] = []
        rule_hit_counter: dict[str, dict[str, Any]] = {}

        def record_rule_hit(rule: dict[str, Any], order_id: str, effect: str) -> None:
            code = rule["rule_code"]
            if code not in rule_hit_counter:
                rule_hit_counter[code] = {
                    "rule_code": code,
                    "rule_name": rule["name"],
                    "category": rule["category"],
                    "template_type": rule["template_type"],
                    "count": 0,
                    "samples": [],
                }
            rule_hit_counter[code]["count"] += 1
            if len(rule_hit_counter[code]["samples"]) < 5:
                rule_hit_counter[code]["samples"].append(f"{order_id}: {effect}")

        for o in data.orders:
            if o.get("status") == "completed":
                continue

            # 已开工锁定工单不再被门禁拦回
            has_locked = any(k[0] == o["id"] for k in data.locked_tasks)
            reasons: list[dict[str, Any]] = []

            if not has_locked:
                # Layer 1 物料齐套门禁（若未齐料且无在途到货时间）
                if data.constraints.get("material_ready", True) and not o.get("material_ready"):
                    if not (o.get("material_ready_time") or "").strip():
                        reasons.append(
                            {
                                "rule_code": "L1-MAT",
                                "rule_name": "物料齐套约束",
                                "category": "pre_check",
                                "reason": "原料未齐套且无预计到料时间，暂缓入排",
                            }
                        )
                # Layer 2 非标门禁规则（若未显式写 drawing_confirmed/checklist_confirmed，则默认对“尚未人工确认放行”的工单生效，放行后自动跳过不重复拦截）
                for r in pre_rules:
                    cond = r["condition"]
                    if "drawing_confirmed" not in cond and "checklist_confirmed" not in cond:
                        if (o.get("confirmed_at") or "").strip():
                            continue
                    if match_rule_condition(cond, o):
                        reason_txt = r["action"].get("block_reason") or r["description"]
                        reasons.append(
                            {
                                "rule_code": r["rule_code"],
                                "rule_name": r["name"],
                                "category": r["category"],
                                "reason": reason_txt,
                            }
                        )
                        record_rule_hit(r, o["id"], reason_txt)

            if reasons:
                blocked_orders.append(
                    {
                        "order_id": o["id"],
                        "customer_name": o["customer_name"],
                        "product_name": o["product_name"],
                        "due_date": o["due_date"],
                        "reasons": reasons,
                    }
                )
            else:
                schedulable_orders.append(o)

        # ============ Layer ③ 多策略候选排序评估 ============
        candidate_sequences = self._build_candidate_sequences(
            schedulable_orders, data, soft_rules
        )

        best_result = None
        best_score = None
        best_hits_extra: list[tuple[dict[str, Any], str, str]] = []

        for seq_name, seq_orders in candidate_sequences:
            tasks, finishes, extra_hits, kpi = self._simulate_sequence(
                seq_orders, data, hard_rules, soft_rules
            )
            score = self._score_plan(kpi, tasks, seq_orders, data, soft_rules)
            if best_score is None or score < best_score:
                best_score = score
                best_result = (tasks, finishes, kpi, seq_name)
                best_hits_extra = extra_hits

        if best_result is None:
            tasks, finishes, kpi, chosen_seq = [], {}, self._empty_kpi(len(blocked_orders)), "empty"
        else:
            tasks, finishes, kpi, chosen_seq = best_result
            for r, oid, eff in best_hits_extra:
                record_rule_hit(r, oid, eff)

        rule_hits_summary = sorted(
            rule_hit_counter.values(), key=lambda x: x["rule_code"]
        )

        kpi["blocked_order_count"] = len(blocked_orders)
        kpi["scheduled_order_count"] = len(schedulable_orders)
        kpi["enabled_rules_count"] = len(active_rules)
        kpi["checked_rules_count"] = len(active_rules)
        kpi["missed_rules_count"] = 0
        kpi["pre_check_hit_count"] = sum(
            h["count"] for h in rule_hits_summary if h["category"] == "pre_check"
        )
        kpi["hard_constraint_hit_count"] = sum(
            h["count"] for h in rule_hits_summary if h["category"] == "hard_constraint"
        )
        kpi["soft_preference_hit_count"] = sum(
            h["count"] for h in rule_hits_summary if h["category"] == "soft_preference"
        )

        # 构建 4 步可追溯 AI 思维链进度步骤
        thinking_steps = [
            {
                "step": 1,
                "title": "数据校验与规则检查",
                "status": "done",
                "detail": (
                    f"共扫描 {len(data.orders)} 张工单、{len(data.machines)} 台机台；"
                    + (
                        f"已启用 {len(active_rules)} 条非标规则，门禁拦截 {len(blocked_orders)} 张待确认工单。"
                        if data.rules_enabled
                        else "非标规则库已关闭，按基础工艺与排产策略放行全部齐料工单。"
                    )
                ),
            },
            {
                "step": 2,
                "title": "约束建模与求解",
                "status": "done",
                "detail": (
                    f"保护 {len(data.locked_tasks)} 道已开工锁定工序，"
                    f"完成 {len(tasks)} 道工序的机台资格裁剪、班次窗排布与换模计算（命中 {len(rule_hits_summary)} 类规则）。"
                ),
            },
            {
                "step": 3,
                "title": "指标评估",
                "status": "done",
                "detail": (
                    f"按「{_strategy_label(data.strategy_mode)}」评估 {len(candidate_sequences)} 组候选方案，"
                    f"优选方案准交率 {kpi['on_time_rate']}%、平均产能利用率 {kpi['avg_utilization']}%、换型占比 {kpi['changeover_ratio']}%。"
                ),
            },
            {
                "step": 4,
                "title": "生成计划快照",
                "status": "done",
                "detail": f"已完成确定性排程快照与逐工序规则证据留痕，随时可下发车间或导出 Excel。",
            },
        ]

        return ScheduleOutput(
            tasks=tasks,
            blocked_orders=blocked_orders,
            summary_kpi=kpi,
            rule_hits_summary=rule_hits_summary,
            thinking_steps=thinking_steps,
            order_finishes=finishes,
        )

    def _build_candidate_sequences(
        self,
        orders: list[dict[str, Any]],
        data: ScheduleInput,
        soft_rules: list[dict[str, Any]],
    ) -> list[tuple[str, list[dict[str, Any]]]]:
        if not orders:
            return [("empty", [])]

        def order_weight(o: dict[str, Any]) -> float:
            w = 1.0
            if o.get("is_urgent"):
                w *= 2.0
            for r in soft_rules:
                if match_rule_condition(r["condition"], o):
                    w *= float(r["action"].get("tardiness_multiplier", 1.0))
            return w

        def due_min(o: dict[str, Any]) -> int:
            return dt_to_min(parse_dt(o["due_date"]))

        def is_locked_order(o: dict[str, Any]) -> int:
            return 0 if any(k[0] == o["id"] for k in data.locked_tasks) else 1

        def is_urgent_tier(o: dict[str, Any]) -> int:
            return 0 if o.get("is_urgent") else 1

        # 特殊模拟场景排序策略
        if data.rush_mode == "rescue" and data.rush_order_id:
            # 救火模式：已开工锁定优先，其次急单置顶，其余按加权交期
            seq = sorted(
                orders,
                key=lambda o: (
                    is_locked_order(o),
                    0 if o["id"] == data.rush_order_id else 1,
                    due_min(o) - int(order_weight(o) * 90),
                    o["id"],
                ),
            )
            return [("rush_rescue", seq)]

        if data.rush_mode == "normal" and data.rush_order_id:
            # 常规模式：尽量保持既有工单顺序与模具连排，不剧烈扰动老单
            base_idx = {oid: i for i, oid in enumerate(data.baseline_order_order)}
            seq = sorted(
                orders,
                key=lambda o: (
                    is_locked_order(o),
                    base_idx.get(o["id"], 999),
                    due_min(o),
                    o["id"],
                ),
            )
            return [("rush_normal", seq)]

        if data.rush_mode == "ctp_conservative" and data.rush_order_id:
            # 保守预估：所有既有老单先排，新询单放最后，确保不挤占任何老单交期
            seq = sorted(
                orders,
                key=lambda o: (
                    1 if o["id"] == data.rush_order_id else 0,
                    is_locked_order(o),
                    due_min(o),
                    o["id"],
                ),
            )
            return [("ctp_conservative", seq)]

        if data.rush_mode == "ctp_aggressive" and data.rush_order_id:
            # 激进预估：新询单按紧急单插至已开工任务之后，测算极限可交付日
            seq = sorted(
                orders,
                key=lambda o: (
                    is_locked_order(o),
                    0 if o["id"] == data.rush_order_id else 1,
                    due_min(o),
                    o["id"],
                ),
            )
            return [("ctp_aggressive", seq)]

        # 常规多策略候选组：已开工锁定 → 加急工单优先队列 → 普通工单队列
        # 各优先级档位内部再按 EDD / 加权交期 / 模具族聚类生成候选，兼顾优先排单与换模效率
        seq_edd = sorted(
            orders,
            key=lambda o: (
                is_locked_order(o),
                is_urgent_tier(o),
                due_min(o),
                -order_weight(o),
                o["id"],
            ),
        )
        seq_weighted = sorted(
            orders,
            key=lambda o: (
                is_locked_order(o),
                is_urgent_tier(o),
                due_min(o) - int(order_weight(o) * 180),
                o["id"],
            ),
        )
        # 同优先级档位内按模具族聚合排序（不打破加急优先于普通工单的原则）
        mold_earliest: dict[tuple[int, str], int] = {}
        for o in orders:
            key_tm = (is_urgent_tier(o), o["mold_family"])
            dm = due_min(o)
            mold_earliest[key_tm] = min(mold_earliest.get(key_tm, dm), dm)
        seq_mold = sorted(
            orders,
            key=lambda o: (
                is_locked_order(o),
                is_urgent_tier(o),
                mold_earliest.get((is_urgent_tier(o), o["mold_family"]), 0),
                o["mold_family"],
                due_min(o),
                o["id"],
            ),
        )
        seq_urgent = sorted(
            orders,
            key=lambda o: (
                is_locked_order(o),
                is_urgent_tier(o),
                0 if o.get("customer_level") == "VIP" else 1,
                due_min(o),
                o["id"],
            ),
        )

        # 去重保持确定性
        candidates: list[tuple[str, list[dict[str, Any]]]] = []
        seen: set[tuple[str, ...]] = set()
        for name, seq in [
            ("edd", seq_edd),
            ("weighted", seq_weighted),
            ("mold_cluster", seq_mold),
            ("urgent_first", seq_urgent),
        ]:
            key = tuple(o["id"] for o in seq)
            if key not in seen:
                seen.add(key)
                candidates.append((name, seq))
        return candidates

    def _simulate_sequence(
        self,
        seq_orders: list[dict[str, Any]],
        data: ScheduleInput,
        hard_rules: list[dict[str, Any]],
        soft_rules: list[dict[str, Any]],
    ) -> tuple[list[dict[str, Any]], dict[str, str], list[tuple[dict[str, Any], str, str]], dict[str, Any]]:
        respect_calendar = data.constraints.get("work_calendar", True)
        # 单机产能互斥与工艺路线先后顺序属于底层物理底线约束，求解器强制始终生效
        respect_capacity = True
        respect_changeover = data.constraints.get("changeover_time", True)
        respect_seq = True
        respect_freeze = data.constraints.get("freeze_locked", True)

        machines_by_code = {m["code"]: m for m in data.machines}
        machines_by_group: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for m in data.machines:
            machines_by_group[m["machine_group"]].append(m)

        # 每台机台的剩余可用时间段与上一次加工记录
        free_map: dict[str, list[tuple[int, int]]] = {
            m["code"]: build_machine_working_intervals(m, respect_calendar=respect_calendar)
            for m in data.machines
        }
        # 记录每台机台按时间排入的历史工序 (end_min, mold_family, material)
        machine_last_state: dict[str, tuple[int, str, str] | None] = {
            m["code"]: None for m in data.machines
        }

        # 先将已开工/已锁定任务硬性占位，任何重排不可移动
        if respect_freeze:
            for (_, _), lt in sorted(
                data.locked_tasks.items(), key=lambda item: item[1]["process_start"]
            ):
                mc = lt["machine_code"]
                s_min = dt_to_min(parse_dt(lt["setup_start"]))
                e_min = dt_to_min(parse_dt(lt["predicted_finish"] or lt["process_end"]))
                if mc in free_map:
                    free_map[mc] = subtract_busy_from_intervals(free_map[mc], s_min, e_min)
                    ord_obj = next((x for x in seq_orders if x["id"] == lt["order_id"]), None)
                    if ord_obj:
                        prev = machine_last_state.get(mc)
                        if prev is None or e_min >= prev[0]:
                            machine_last_state[mc] = (e_min, ord_obj["mold_family"], ord_obj["material"])

        tasks: list[dict[str, Any]] = []
        order_finishes: dict[str, str] = {}
        extra_hits: list[tuple[dict[str, Any], str, str]] = []

        for order in seq_orders:
            product = data.products.get(order["product_code"])
            if not product:
                continue
            routing = product["routing"]
            qty_k = max(0.2, order["quantity"] / 1000.0)

            # 齐料最早开工时刻
            ready_min = 0
            if data.constraints.get("material_ready", True) and order.get("material_ready_time"):
                ready_min = max(0, dt_to_min(parse_dt(order["material_ready_time"])))

            # 检查是否有订单级软偏好规则命中（如 VIP 加权）
            order_soft_hits: list[dict[str, Any]] = []
            for r in soft_rules:
                if match_rule_condition(r["condition"], order):
                    eff = r["action"].get("reason") or r["description"]
                    order_soft_hits.append(
                        {
                            "rule_code": r["rule_code"],
                            "rule_name": r["name"],
                            "category": r["category"],
                            "effect": eff,
                        }
                    )
                    extra_hits.append((r, order["id"], eff))

            # 检查是否有条件跳过工序（如 R-004 课桌椅类跳过热处理）
            skipped_ops: dict[str, dict[str, Any]] = {}
            for r in hard_rules:
                if r["template_type"] == "conditional_skip_or_setup" and r["action"].get("skip_op_name"):
                    if match_rule_condition(r["condition"], order):
                        skip_name = r["action"]["skip_op_name"]
                        eff = r["action"].get("reason") or f"跳过工序「{skip_name}」"
                        skipped_ops[skip_name] = {
                            "rule_code": r["rule_code"],
                            "rule_name": r["name"],
                            "category": r["category"],
                            "effect": eff,
                        }
                        extra_hits.append((r, order["id"], eff))

            prev_op_end = ready_min
            order_end = ready_min
            carried_skip_notes: list[dict[str, Any]] = []

            for op in routing:
                op_name = op["op_name"]
                seq_num = int(op["seq"])

                # 若命中跳过规则，跳过此工序并将白盒证据附着在下一道工序上供溯源
                if any(sn in op_name for sn in skipped_ops):
                    for sn, note in skipped_ops.items():
                        if sn in op_name:
                            carried_skip_notes.append(note)
                    continue

                # 若是已开工/已锁定任务，原样保留并保护时段与机台
                locked_key = (order["id"], seq_num)
                if respect_freeze and locked_key in data.locked_tasks:
                    lt = data.locked_tasks[locked_key]
                    pred_fin = lt.get("predicted_finish") or lt["process_end"]
                    e_min = dt_to_min(parse_dt(pred_fin))
                    hit_list = list(lt.get("hit_rules") or [])
                    if not any(h.get("rule_code") in ("L1-LOCK", "现场锁定") for h in hit_list):
                        hit_list.insert(
                            0,
                            {
                                "rule_code": "现场锁定",
                                "rule_name": "已开工任务锁定保护",
                                "category": "hard_constraint",
                                "effect": f"工序已在 {lt['machine_code']} 开工，重排严格锁定机台与时段",
                            },
                        )
                    due_m = dt_to_min(parse_dt(order["due_date"]))
                    tard = max(0, e_min - due_m)
                    task_copy = {
                        "order_id": order["id"],
                        "seq": seq_num,
                        "op_name": op_name,
                        "machine_code": lt["machine_code"],
                        "machine_name": lt["machine_name"],
                        "machine_group": lt["machine_group"],
                        "setup_start": lt["setup_start"],
                        "setup_end": lt["setup_end"],
                        "setup_minutes": int(lt.get("setup_minutes", 0)),
                        "setup_from_family": lt.get("setup_from_family", ""),
                        "setup_to_family": lt.get("setup_to_family", order["mold_family"]),
                        "process_start": lt["process_start"],
                        "process_end": lt["process_end"],
                        "process_minutes": int(lt["process_minutes"]),
                        "planned_finish": lt["planned_finish"],
                        "predicted_finish": pred_fin,
                        "actual_finish": lt.get("actual_finish", ""),
                        "is_locked": 1,
                        "is_late": 1 if tard > 0 else 0,
                        "tardiness_minutes": tard,
                        "hit_rules": hit_list,
                        "execution_status": lt.get("execution_status", "in_progress"),
                        "completed_qty": int(lt.get("completed_qty", 0)),
                        "target_qty": int(order["quantity"]),
                        "actual_minutes": int(lt.get("actual_minutes", 0)),
                        "delay_minutes": int(lt.get("delay_minutes", 0)),
                        "exception_note": lt.get("exception_note", ""),
                    }
                    tasks.append(task_copy)
                    prev_op_end = max(prev_op_end, e_min)
                    order_end = max(order_end, e_min)
                    continue

                # ============ Layer ② 硬约束裁剪 ============
                candidates = list(machines_by_group.get(op["machine_group"], []))
                op_hits: list[dict[str, Any]] = []
                if order.get("is_urgent"):
                    op_hits.append(
                        {
                            "rule_code": "加急优先",
                            "rule_name": "加急工单优先排产",
                            "category": "priority",
                            "effect": "该工单设为「加急」，在保护已开工任务的前提下优先于普通工单分配机台，尽早排产完工。",
                        }
                    )
                if seq_num == 10 and order_soft_hits:
                    op_hits.extend(order_soft_hits)
                if carried_skip_notes:
                    op_hits.extend(carried_skip_notes)
                    carried_skip_notes = []

                no_cross_shift = False

                # 应用机台限定 / 禁用与不可跨班规则
                for r in hard_rules:
                    if r["template_type"] == "machine_restrict":
                        if match_rule_condition(r["condition"], order, op=op):
                            allowed = r["action"].get("allowed_machines")
                            forbidden = r["action"].get("forbidden_machines")
                            if allowed:
                                filtered = [m for m in candidates if m["code"] in allowed]
                                if filtered:
                                    candidates = filtered
                            if forbidden:
                                filtered = [m for m in candidates if m["code"] not in forbidden]
                                if filtered:
                                    candidates = filtered
                            eff = r["action"].get("reason") or r["description"]
                            op_hits.append(
                                {
                                    "rule_code": r["rule_code"],
                                    "rule_name": r["name"],
                                    "category": r["category"],
                                    "effect": eff,
                                }
                            )
                            extra_hits.append((r, order["id"], f"{op_name}: {eff}"))
                    elif r["template_type"] == "no_cross_shift":
                        if match_rule_condition(r["condition"], order, op=op):
                            no_cross_shift = True
                            eff = r["action"].get("reason") or r["description"]
                            op_hits.append(
                                {
                                    "rule_code": r["rule_code"],
                                    "rule_name": r["name"],
                                    "category": r["category"],
                                    "effect": eff,
                                }
                            )
                            extra_hits.append((r, order["id"], f"{op_name}: {eff}"))

                # 优先使用正常运行机台（如果全部中断则允许排在恢复窗后）
                healthy = [m for m in candidates if m.get("status") != "down"]
                pool = healthy if healthy else candidates
                if not pool:
                    continue

                earliest = prev_op_end if respect_seq else ready_min

                best_choice = None
                for m in pool:
                    mc = m["code"]
                    eff_factor = max(0.5, float(m.get("efficiency", 1.0)))
                    proc_min = max(15, int(math.ceil(op["std_min_per_k"] * qty_k / eff_factor / 5.0) * 5))

                    # 计算换型时间（基础矩阵 + Layer 2 特殊换型叠加）
                    setup_min = 0
                    from_fam = ""
                    extra_setup_hits: list[dict[str, Any]] = []
                    extra_setup_raw: list[tuple[dict[str, Any], str, str]] = []
                    last_st = machine_last_state.get(mc)
                    prev_mat = last_st[2] if last_st else None

                    if respect_changeover and last_st is not None:
                        _, prev_mold, _ = last_st
                        from_fam = prev_mold
                        if prev_mold != order["mold_family"]:
                            setup_min = data.changeover_map.get(
                                (op["machine_group"], prev_mold, order["mold_family"]),
                                int(op.get("setup_base_min", 0)),
                            )
                        # 检查材质/特征特殊换型规则（仅在模具或材质发生变化时叠加额外清机时间）
                        if prev_mold != order["mold_family"] or prev_mat != order["material"]:
                            for r in hard_rules:
                                if (
                                    r["template_type"] == "conditional_skip_or_setup"
                                    and r["action"].get("extra_changeover_min")
                                ):
                                    if match_rule_condition(r["condition"], order, op=op, prev_material=prev_mat):
                                        add_m = int(r["action"]["extra_changeover_min"])
                                        setup_min += add_m
                                        eff_txt = r["action"].get("reason") or f"额外叠加清机换模 {add_m} 分钟"
                                        extra_setup_hits.append(
                                            {
                                                "rule_code": r["rule_code"],
                                                "rule_name": r["name"],
                                                "category": r["category"],
                                                "effect": eff_txt,
                                            }
                                        )
                                        extra_setup_raw.append((r, order["id"], f"{mc} {op_name}: +{add_m}m"))

                    avail_intervals = free_map[mc] if respect_capacity else build_machine_working_intervals(m, respect_calendar)
                    ss, se, ps, pe = allocate_interval(
                        avail_intervals, earliest, setup_min, proc_min, no_cross_shift
                    )

                    # 机台选择代价：按策略模式权衡完工时间与换模时间
                    if data.strategy_mode == "efficiency":
                        choice_cost = (setup_min * 6 + pe, pe, mc)
                    elif data.strategy_mode == "delivery":
                        choice_cost = (pe, setup_min, mc)
                    else:
                        choice_cost = (pe + setup_min * 2, setup_min, mc)

                    if best_choice is None or choice_cost < best_choice[0]:
                        best_choice = (
                            choice_cost,
                            m,
                            ss,
                            se,
                            ps,
                            pe,
                            setup_min,
                            proc_min,
                            from_fam,
                            extra_setup_hits,
                            extra_setup_raw,
                        )

                assert best_choice is not None
                (
                    _,
                    chosen_m,
                    ss,
                    se,
                    ps,
                    pe,
                    setup_min,
                    proc_min,
                    from_fam,
                    extra_setup_hits,
                    extra_setup_raw,
                ) = best_choice

                mc = chosen_m["code"]
                if respect_capacity:
                    free_map[mc] = subtract_busy_from_intervals(free_map[mc], ss, pe)
                machine_last_state[mc] = (pe, order["mold_family"], order["material"])

                final_hits = op_hits + extra_setup_hits
                extra_hits.extend(extra_setup_raw)

                due_m = dt_to_min(parse_dt(order["due_date"]))
                tard = max(0, pe - due_m)

                tasks.append(
                    {
                        "order_id": order["id"],
                        "seq": seq_num,
                        "op_name": op_name,
                        "machine_code": mc,
                        "machine_name": chosen_m["name"],
                        "machine_group": chosen_m["machine_group"],
                        "setup_start": min_to_str(ss),
                        "setup_end": min_to_str(se),
                        "setup_minutes": setup_min,
                        "setup_from_family": from_fam if setup_min > 0 else "",
                        "setup_to_family": order["mold_family"],
                        "process_start": min_to_str(ps),
                        "process_end": min_to_str(pe),
                        "process_minutes": proc_min,
                        "planned_finish": min_to_str(pe),
                        "predicted_finish": min_to_str(pe),
                        "actual_finish": "",
                        "is_locked": 0,
                        "is_late": 1 if tard > 0 else 0,
                        "tardiness_minutes": tard,
                        "hit_rules": final_hits,
                        "execution_status": "pending",
                        "completed_qty": 0,
                        "target_qty": int(order["quantity"]),
                        "actual_minutes": 0,
                        "delay_minutes": 0,
                        "exception_note": "",
                    }
                )
                prev_op_end = pe
                order_end = max(order_end, pe)

            order_finishes[order["id"]] = min_to_str(order_end)

        kpi = self._compute_kpi(tasks, seq_orders, order_finishes, data.machines)
        return tasks, order_finishes, extra_hits, kpi

    def _compute_kpi(
        self,
        tasks: list[dict[str, Any]],
        orders: list[dict[str, Any]],
        order_finishes: dict[str, str],
        machines: list[dict[str, Any]],
    ) -> dict[str, Any]:
        if not orders or not tasks:
            return self._empty_kpi(0)

        on_time = 0
        late_count = 0
        total_tardiness = 0
        for o in orders:
            fin_str = order_finishes.get(o["id"])
            if not fin_str:
                continue
            diff = dt_to_min(parse_dt(fin_str)) - dt_to_min(parse_dt(o["due_date"]))
            if diff <= 0:
                on_time += 1
            else:
                late_count += 1
                total_tardiness += diff

        on_time_rate = round((on_time / max(1, len(orders))) * 100, 1)

        total_proc = sum(int(t["process_minutes"]) for t in tasks)
        total_setup = sum(int(t["setup_minutes"]) for t in tasks)
        changeover_ratio = round((total_setup / max(1, total_proc + total_setup)) * 100, 1)

        # 按排产覆盖工作日数计算平均机台产能利用率
        max_end_min = max(dt_to_min(parse_dt(t["predicted_finish"])) for t in tasks)
        active_days = max(1, min(5, int(math.ceil((max_end_min + 60) / (24 * 60))) + 1))
        total_avail = len(machines) * active_days * 510
        avg_util = round(min(99.0, ((total_proc + total_setup) / max(1, total_avail)) * 100), 1)
        makespan_hours = round(max_end_min / 60.0, 1)

        return {
            "on_time_rate": on_time_rate,
            "avg_utilization": avg_util,
            "changeover_ratio": changeover_ratio,
            "total_changeover_min": total_setup,
            "total_process_min": total_proc,
            "total_tardiness_min": total_tardiness,
            "late_order_count": late_count,
            "blocked_order_count": 0,
            "scheduled_order_count": len(orders),
            "makespan_hours": makespan_hours,
        }

    def _empty_kpi(self, blocked: int) -> dict[str, Any]:
        return {
            "on_time_rate": 100.0,
            "avg_utilization": 0.0,
            "changeover_ratio": 0.0,
            "total_changeover_min": 0,
            "total_process_min": 0,
            "total_tardiness_min": 0,
            "late_order_count": 0,
            "blocked_order_count": blocked,
            "scheduled_order_count": 0,
            "makespan_hours": 0.0,
        }

    def _score_plan(
        self,
        kpi: dict[str, Any],
        tasks: list[dict[str, Any]],
        orders: list[dict[str, Any]],
        data: ScheduleInput,
        soft_rules: list[dict[str, Any]],
    ) -> float:
        # 计算加权延期罚分
        order_map = {o["id"]: o for o in orders}
        order_tard: dict[str, int] = defaultdict(int)
        for t in tasks:
            order_tard[t["order_id"]] = max(order_tard[t["order_id"]], int(t["tardiness_minutes"]))

        weighted_tard = 0.0
        for oid, tard in order_tard.items():
            if tard <= 0:
                continue
            o = order_map.get(oid, {})
            mult = 1.0
            if o.get("is_urgent"):
                mult *= 5.0
            for r in soft_rules:
                if match_rule_condition(r["condition"], o):
                    mult *= float(r["action"].get("tardiness_multiplier", 1.0))
            weighted_tard += tard * mult

        setup = float(kpi["total_changeover_min"])
        makespan = float(kpi["makespan_hours"]) * 60.0

        if data.strategy_mode == "delivery":
            return weighted_tard * 5.0 + setup * 0.5 + makespan * 0.2
        if data.strategy_mode == "efficiency":
            return setup * 6.0 + weighted_tard * 1.2 + makespan * 0.3
        # balanced
        return weighted_tard * 2.5 + setup * 2.0 + makespan * 0.25


def _strategy_label(mode: str) -> str:
    return {
        "delivery": "交期优先",
        "efficiency": "效率优先（少换模）",
        "balanced": "均衡优先",
    }.get(mode, mode)


# ==================== 数据库加载与持久化辅助函数 ====================


def load_solver_context(
    conn: sqlite3.Connection,
    extra_orders: list[dict[str, Any]] | None = None,
    order_overrides: dict[str, dict[str, Any]] | None = None,
) -> tuple[
    list[dict[str, Any]],
    dict[str, dict[str, Any]],
    dict[tuple[str, str, str], int],
    list[dict[str, Any]],
    list[dict[str, Any]],
    dict[tuple[str, int], dict[str, Any]],
    list[str],
]:
    machines: list[dict[str, Any]] = []
    for r in conn.execute("SELECT * FROM machines ORDER BY code"):
        d = row_to_dict(r)
        d["shift_calendar"] = json.loads(d.pop("shift_calendar_json"))
        d["unavailable_windows"] = json.loads(d.pop("unavailable_windows_json"))
        machines.append(d)

    products: dict[str, dict[str, Any]] = {}
    for r in conn.execute("SELECT * FROM products_routings ORDER BY product_code"):
        d = row_to_dict(r)
        d["default_tags"] = json.loads(d.pop("default_tags_json"))
        d["routing"] = json.loads(d.pop("routing_json"))
        products[d["product_code"]] = d

    changeover_map: dict[tuple[str, str, str], int] = {}
    for r in conn.execute("SELECT * FROM changeover_matrix"):
        changeover_map[(r["machine_group"], r["from_family"], r["to_family"])] = int(
            r["changeover_minutes"]
        )

    rules: list[dict[str, Any]] = []
    for r in conn.execute("SELECT * FROM rules ORDER BY rule_code"):
        d = row_to_dict(r)
        d["condition"] = json.loads(d.pop("condition_json"))
        d["action"] = json.loads(d.pop("action_json"))
        d["enabled"] = bool(d["enabled"])
        rules.append(d)

    orders: list[dict[str, Any]] = []
    for r in conn.execute("SELECT * FROM orders ORDER BY id"):
        d = row_to_dict(r)
        d["tags"] = json.loads(d.pop("tags_json"))
        d["block_reasons"] = json.loads(d.pop("block_reasons_json"))
        if order_overrides and d["id"] in order_overrides:
            d.update(order_overrides[d["id"]])
        orders.append(d)

    if extra_orders:
        orders.extend(extra_orders)

    # 读取当前已发布版本的已开工/已锁定任务以及基线工单顺序
    locked_tasks: dict[tuple[str, int], dict[str, Any]] = {}
    baseline_order_order: list[str] = []
    pub = conn.execute(
        "SELECT version_id FROM plan_versions WHERE is_published = 1 ORDER BY published_at DESC, created_at DESC LIMIT 1"
    ).fetchone()
    if pub:
        pub_vid = pub["version_id"]
        seen_o: set[str] = set()
        for r in conn.execute(
            "SELECT * FROM plan_tasks WHERE version_id = ? ORDER BY process_start, id",
            (pub_vid,),
        ):
            t = row_to_dict(r)
            t["hit_rules"] = json.loads(t.pop("hit_rules_json"))
            if t["order_id"] not in seen_o:
                seen_o.add(t["order_id"])
                baseline_order_order.append(t["order_id"])
            if t["is_locked"] or t["execution_status"] in ("in_progress", "completed"):
                locked_tasks[(t["order_id"], int(t["seq"]))] = t

    return machines, products, changeover_map, orders, rules, locked_tasks, baseline_order_order


def next_version_id(conn: sqlite3.Connection, prefix: str = "V") -> str:
    rows = conn.execute(
        "SELECT version_id FROM plan_versions WHERE version_id LIKE ?",
        (f"{prefix}%",),
    ).fetchall()
    max_num = 0
    for r in rows:
        vid = r["version_id"]
        parts = vid.replace(prefix, "").split(".")
        try:
            if len(parts) == 2:
                max_num = max(max_num, int(parts[1]))
            else:
                num = int("".join(ch for ch in vid if ch.isdigit()) or "0")
                max_num = max(max_num, num)
        except ValueError:
            continue
    if prefix == "V":
        return f"V1.{max_num + 1}"
    return f"{prefix}-{max_num + 1:03d}"


def save_plan_snapshot(
    conn: sqlite3.Connection,
    version_id: str,
    label: str,
    scene_type: str,
    strategy_mode: str,
    rules_enabled: bool,
    output: ScheduleOutput,
    publish: bool = False,
    is_baseline: bool = False,
    parent_version_id: str = "",
    comparison_meta: dict[str, Any] | None = None,
    seed_locked_demo: bool = False,
) -> dict[str, Any]:
    ts = now_str()

    if publish:
        conn.execute("UPDATE plan_versions SET is_published = 0")

    conn.execute(
        """
        INSERT INTO plan_versions(
            version_id, label, scene_type, strategy_mode, rules_enabled,
            is_baseline, is_published, parent_version_id,
            summary_kpi_json, blocked_orders_json, rule_hits_summary_json,
            comparison_meta_json, created_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            version_id,
            label,
            scene_type,
            strategy_mode,
            1 if rules_enabled else 0,
            1 if is_baseline else 0,
            1 if publish else 0,
            parent_version_id,
            json.dumps(output.summary_kpi, ensure_ascii=False),
            json.dumps(output.blocked_orders, ensure_ascii=False),
            json.dumps(output.rule_hits_summary, ensure_ascii=False),
            json.dumps(comparison_meta or {}, ensure_ascii=False),
            ts,
            ts if publish else "",
        ),
    )

    for t in output.tasks:
        is_locked = int(t["is_locked"])
        exec_status = t["execution_status"]
        comp_qty = int(t["completed_qty"])
        hit_rules = list(t["hit_rules"])

        # 初始化种子计划时，将 WO-2611-001 的冷镦工序标记为已开工锁定，并下发前序已排工单
        if seed_locked_demo:
            if t["order_id"] == "WO-2611-001" and int(t["seq"]) == 10:
                is_locked = 1
                exec_status = "in_progress"
                comp_qty = 1800
                hit_rules.insert(
                    0,
                    {
                        "rule_code": "现场锁定",
                        "rule_name": "已开工任务锁定保护",
                        "category": "hard_constraint",
                        "effect": f"工单 WO-2611-001 冷镦已在 {t['machine_code']} 开工（已完成 1,800/3,600），重排锁定保护",
                    },
                )
            elif t["order_id"] in ("WO-2611-001", "WO-2611-002", "WO-2611-003", "WO-2611-005"):
                exec_status = "dispatched"

        conn.execute(
            """
            INSERT INTO plan_tasks(
                version_id, order_id, seq, op_name, machine_code, machine_name, machine_group,
                setup_start, setup_end, setup_minutes, setup_from_family, setup_to_family,
                process_start, process_end, process_minutes,
                planned_finish, predicted_finish, actual_finish,
                is_locked, is_late, tardiness_minutes, hit_rules_json,
                execution_status, completed_qty, target_qty, actual_minutes, delay_minutes, exception_note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                version_id,
                t["order_id"],
                int(t["seq"]),
                t["op_name"],
                t["machine_code"],
                t["machine_name"],
                t["machine_group"],
                t["setup_start"],
                t["setup_end"],
                int(t["setup_minutes"]),
                t.get("setup_from_family", ""),
                t.get("setup_to_family", ""),
                t["process_start"],
                t["process_end"],
                int(t["process_minutes"]),
                t["planned_finish"],
                t["predicted_finish"],
                t.get("actual_finish", ""),
                is_locked,
                int(t["is_late"]),
                int(t["tardiness_minutes"]),
                json.dumps(hit_rules, ensure_ascii=False),
                exec_status,
                comp_qty,
                int(t["target_qty"]),
                int(t.get("actual_minutes", 0)),
                int(t.get("delay_minutes", 0)),
                t.get("exception_note", ""),
            ),
        )

    # 若正式排产或发布，同步更新工单状态与规则命中次数
    if publish or scene_type in ("SCHEDULE", "RESCHEDULE"):
        for hit in output.rule_hits_summary:
            conn.execute(
                """
                UPDATE rules
                SET hit_count = hit_count + ?, last_hit_at = ?, updated_at = ?
                WHERE rule_code = ?
                """,
                (int(hit["count"]), ts, ts, hit["rule_code"]),
            )

        blocked_map = {b["order_id"]: b["reasons"] for b in output.blocked_orders}
        scheduled_ids = {t["order_id"] for t in output.tasks}

        for r in conn.execute("SELECT id, status FROM orders"):
            oid = r["id"]
            if r["status"] == "completed":
                continue
            if oid in blocked_map:
                conn.execute(
                    "UPDATE orders SET status = 'pending_confirm', block_reasons_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(blocked_map[oid], ensure_ascii=False), ts, oid),
                )
            elif oid in scheduled_ids:
                new_status = "in_progress" if r["status"] == "in_progress" else "scheduled"
                conn.execute(
                    "UPDATE orders SET status = ?, block_reasons_json = '[]', updated_at = ? WHERE id = ?",
                    (new_status, ts, oid),
                )

        # 清除 data_dirty 标记
        strat = get_setting(conn, "strategy") or {}
        if strat:
            strat["data_dirty"] = False
            strat["dirty_reason"] = ""
            set_setting(conn, "strategy", strat)

    return {
        "version_id": version_id,
        "label": label,
        "scene_type": scene_type,
        "strategy_mode": strategy_mode,
        "rules_enabled": rules_enabled,
        "is_baseline": is_baseline,
        "is_published": publish,
        "summary_kpi": output.summary_kpi,
        "blocked_orders": output.blocked_orders,
        "rule_hits_summary": output.rule_hits_summary,
        "thinking_steps": output.thinking_steps,
    }


def run_and_save_schedule(
    conn: sqlite3.Connection,
    strategy_mode: str | None = None,
    rules_enabled: bool | None = None,
    scene_type: str = "SCHEDULE",
    publish: bool = True,
    is_baseline: bool = False,
    version_id: str | None = None,
    label: str | None = None,
    seed_locked_demo: bool = False,
) -> dict[str, Any]:
    strat = get_setting(conn, "strategy") or {}
    mode = strategy_mode or strat.get("mode", "balanced")
    use_rules = strat.get("rules_global_enabled", True) if rules_enabled is None else rules_enabled
    constraints = strat.get(
        "constraints",
        {
            "capacity_limit": True,
            "changeover_time": True,
            "process_sequence": True,
            "work_calendar": True,
            "material_ready": True,
            "freeze_locked": True,
        },
    )

    (
        machines,
        products,
        changeover_map,
        orders,
        rules,
        locked_tasks,
        baseline_order_order,
    ) = load_solver_context(conn)

    pub = conn.execute(
        "SELECT version_id FROM plan_versions WHERE is_published = 1 ORDER BY published_at DESC, created_at DESC LIMIT 1"
    ).fetchone()
    parent_vid = pub["version_id"] if pub else ""

    scheduler = DeterministicScheduler()
    out = scheduler.solve(
        ScheduleInput(
            machines=machines,
            products=products,
            changeover_map=changeover_map,
            orders=orders,
            rules=rules,
            strategy_mode=mode,
            constraints=constraints,
            rules_enabled=use_rules,
            locked_tasks=locked_tasks,
            baseline_order_order=baseline_order_order,
        )
    )

    vid = version_id or next_version_id(conn, "V")
    mode_txt = _strategy_label(mode)
    rule_txt = "含非标规则" if use_rules else "仅基础排产"
    lbl = label or (
        f"{vid} 动态重排（{mode_txt}·{rule_txt}）"
        if scene_type == "RESCHEDULE"
        else f"{vid} 智能排产（{mode_txt}·{rule_txt}）"
    )

    saved = save_plan_snapshot(
        conn,
        version_id=vid,
        label=lbl,
        scene_type=scene_type,
        strategy_mode=mode,
        rules_enabled=use_rules,
        output=out,
        publish=publish,
        is_baseline=is_baseline,
        parent_version_id=parent_vid,
        seed_locked_demo=seed_locked_demo,
    )

    add_log(
        conn,
        log_type="plan_publish" if publish else "plan_draft",
        entity_type="plan",
        entity_id=vid,
        summary=f"生成排产计划 {lbl}：准交率 {out.summary_kpi['on_time_rate']}%，拦截待确认 {len(out.blocked_orders)} 单",
        detail={"kpi": out.summary_kpi, "rules_enabled": use_rules},
    )
    return saved


def _compute_order_diff(
    baseline_finishes: dict[str, str],
    new_finishes: dict[str, str],
    orders_map: dict[str, dict[str, Any]],
    focus_order_id: str | None = None,
) -> tuple[list[dict[str, Any]], int, int]:
    """计算受影响工单 Diff：返回 (diff列表, 受影响老单数, 平均延期分钟)。"""
    diffs: list[dict[str, Any]] = []
    affected_old = 0
    total_delay_delta = 0

    for oid, new_fin in new_finishes.items():
        if oid == focus_order_id:
            continue
        base_fin = baseline_finishes.get(oid)
        if not base_fin:
            continue
        delta = dt_to_min(parse_dt(new_fin)) - dt_to_min(parse_dt(base_fin))
        if delta != 0:
            o = orders_map.get(oid, {})
            due_str = o.get("due_date", "")
            becomes_late = dt_to_min(parse_dt(new_fin)) > dt_to_min(parse_dt(due_str)) if due_str else False
            was_late = dt_to_min(parse_dt(base_fin)) > dt_to_min(parse_dt(due_str)) if due_str else False
            if delta > 0:
                affected_old += 1
                total_delay_delta += delta
            diffs.append(
                {
                    "order_id": oid,
                    "customer_name": o.get("customer_name", ""),
                    "product_name": o.get("product_name", ""),
                    "due_date": due_str,
                    "baseline_finish": base_fin,
                    "new_finish": new_fin,
                    "delta_minutes": delta,
                    "becomes_late": becomes_late,
                    "newly_late": becomes_late and not was_late,
                }
            )

    diffs.sort(key=lambda x: (-x["delta_minutes"], x["order_id"]))
    avg_delay = round(total_delay_delta / affected_old) if affected_old > 0 else 0
    return diffs, affected_old, avg_delay


def _get_published_order_finishes(conn: sqlite3.Connection) -> tuple[str, dict[str, str], int]:
    pub = conn.execute(
        "SELECT version_id, summary_kpi_json FROM plan_versions WHERE is_published = 1 ORDER BY published_at DESC, created_at DESC LIMIT 1"
    ).fetchone()
    if not pub:
        return "", {}, 0
    vid = pub["version_id"]
    kpi = json.loads(pub["summary_kpi_json"])
    finishes: dict[str, str] = {}
    for r in conn.execute(
        "SELECT order_id, MAX(predicted_finish) AS fin FROM plan_tasks WHERE version_id = ? GROUP BY order_id",
        (vid,),
    ):
        finishes[r["order_id"]] = r["fin"]
    return vid, finishes, int(kpi.get("total_changeover_min", 0))


def run_rush_insert_comparison(
    conn: sqlite3.Connection,
    order_id: str,
    target_due_date: str,
    force_confirm_drawing: bool = True,
) -> dict[str, Any]:
    """紧急插单单方案试算：保护已开工锁定任务，急单置顶插排，其余未开工老单按当前策略顺排。"""
    strat = get_setting(conn, "strategy") or {}
    use_rules = bool(strat.get("rules_global_enabled", True))
    constraints = strat.get("constraints", {})
    strat_mode = strat.get("mode", "balanced")

    pub_vid, base_finishes, base_changeover = _get_published_order_finishes(conn)

    overrides = {
        order_id: {
            "due_date": target_due_date,
            "is_urgent": 1,
            "drawing_confirmed": 1 if force_confirm_drawing else 0,
            "checklist_confirmed": 1,
        }
    }
    (
        machines,
        products,
        changeover_map,
        orders,
        rules,
        locked_tasks,
        baseline_order_order,
    ) = load_solver_context(conn, order_overrides=overrides)

    orders_map = {o["id"]: o for o in orders}
    if order_id not in orders_map:
        raise ValueError(f"工单 {order_id} 不存在")

    scheduler = DeterministicScheduler()
    out = scheduler.solve(
        ScheduleInput(
            machines=machines,
            products=products,
            changeover_map=changeover_map,
            orders=orders,
            rules=rules,
            strategy_mode=strat_mode,
            constraints=constraints,
            rules_enabled=use_rules,
            locked_tasks=locked_tasks,
            rush_order_id=order_id,
            rush_mode="rescue",
            baseline_order_order=baseline_order_order,
        )
    )

    diffs, affected_old, avg_delay = _compute_order_diff(
        base_finishes, out.order_finishes, orders_map, focus_order_id=order_id
    )
    rush_finish = out.order_finishes.get(order_id, "")
    rush_on_time = (
        dt_to_min(parse_dt(rush_finish)) <= dt_to_min(parse_dt(target_due_date))
        if rush_finish
        else False
    )
    changeover_delta = int(out.summary_kpi["total_changeover_min"]) - base_changeover

    vid = next_version_id(conn, "SIM-RUSH")
    mode_title = "紧急插单试算"
    desc = "保护已开工锁定任务，优先插排目标急单，其余未开工老单按当前策略顺排"
    meta = {
        "mode_key": "rush",
        "mode_title": mode_title,
        "description": desc,
        "rush_order_id": order_id,
        "target_due_date": target_due_date,
        "rush_estimated_finish": rush_finish,
        "rush_on_time": rush_on_time,
        "affected_old_orders": affected_old,
        "avg_delay_minutes": avg_delay,
        "changeover_delta_minutes": changeover_delta,
        "affected_diffs": diffs,
    }
    save_plan_snapshot(
        conn,
        version_id=vid,
        label=f"试算·紧急插单 {order_id}",
        scene_type="RUSH_INSERT",
        strategy_mode=strat_mode,
        rules_enabled=use_rules,
        output=out,
        publish=False,
        parent_version_id=pub_vid,
        comparison_meta=meta,
    )
    plan_result = {
        "version_id": vid,
        "summary_kpi": out.summary_kpi,
        **meta,
    }

    return {
        "order_id": order_id,
        "order_info": orders_map[order_id],
        "target_due_date": target_due_date,
        "baseline_version_id": pub_vid,
        "plan": plan_result,
    }


def run_ctp_comparison(
    conn: sqlite3.Connection,
    customer_name: str,
    customer_level: str,
    product_code: str,
    quantity: int,
    desired_due_date: str,
    is_non_standard: bool = False,
    tags: list[str] | None = None,
) -> dict[str, Any]:
    """新询单交期预估（CTP）双模式对比：保守预估 vs 激进预估。"""
    strat = get_setting(conn, "strategy") or {}
    use_rules = bool(strat.get("rules_global_enabled", True))
    constraints = strat.get("constraints", {})

    pub_vid, base_finishes, base_changeover = _get_published_order_finishes(conn)
    (
        machines,
        products,
        changeover_map,
        orders,
        rules,
        locked_tasks,
        baseline_order_order,
    ) = load_solver_context(conn)

    if product_code not in products:
        raise ValueError(f"产品 {product_code} 不存在")
    prod = products[product_code]

    sim_order_id = "INQ-CTP-NEW"
    merged_tags = list(dict.fromkeys((prod.get("default_tags") or []) + (tags or [])))
    derived_non_standard = bool(
        is_non_standard
        or ("非标" in (prod.get("default_tags") or []))
        or ("非标" in str(prod.get("name") or ""))
        or ("非标" in merged_tags)
    )
    if derived_non_standard and "非标" not in merged_tags:
        merged_tags.append("非标")

    sim_order = {
        "id": sim_order_id,
        "source": "ctp_sim",
        "customer_name": customer_name,
        "customer_level": customer_level,
        "product_code": product_code,
        "product_name": prod["name"],
        "product_family": prod["product_family"],
        "material": prod["material"],
        "mold_family": prod["mold_family"],
        "quantity": int(quantity),
        "due_date": desired_due_date,
        "is_non_standard": 1 if derived_non_standard else 0,
        "is_urgent": 1,
        "tags": merged_tags,
        "drawing_confirmed": 1,
        "drawing_no": "询单试算",
        "material_ready": 1,
        "material_ready_time": HORIZON_START_ISO,
        "checklist_confirmed": 1,
        "status": "pending_schedule",
        "block_reasons": [],
    }
    all_orders = orders + [sim_order]
    orders_map = {o["id"]: o for o in all_orders}

    scheduler = DeterministicScheduler()
    modes = [
        ("conservative", "ctp_conservative", "保守预估", "balanced", "不挤占现有已排老单交期，按空闲产能顺排"),
        ("aggressive", "ctp_aggressive", "激进预估", "delivery", "新询单按紧急单优先插排，给出极限可承诺交付日"),
    ]

    result_modes: dict[str, Any] = {}
    for key, rush_mode, title, strat_mode, desc in modes:
        out = scheduler.solve(
            ScheduleInput(
                machines=machines,
                products=products,
                changeover_map=changeover_map,
                orders=all_orders,
                rules=rules,
                strategy_mode=strat_mode,
                constraints=constraints,
                rules_enabled=use_rules,
                locked_tasks=locked_tasks,
                rush_order_id=sim_order_id,
                rush_mode=rush_mode,
                baseline_order_order=baseline_order_order,
            )
        )
        diffs, affected_old, avg_delay = _compute_order_diff(
            base_finishes, out.order_finishes, orders_map, focus_order_id=sim_order_id
        )
        promised = out.order_finishes.get(sim_order_id, "")
        meets_desired = (
            dt_to_min(parse_dt(promised)) <= dt_to_min(parse_dt(desired_due_date))
            if promised
            else False
        )
        changeover_delta = int(out.summary_kpi["total_changeover_min"]) - base_changeover

        vid = next_version_id(conn, f"SIM-DUE-{key[:3].upper()}")
        meta = {
            "mode_key": key,
            "mode_title": title,
            "description": desc,
            "inquiry": {
                "customer_name": customer_name,
                "customer_level": customer_level,
                "product_code": product_code,
                "product_name": prod["name"],
                "quantity": quantity,
                "desired_due_date": desired_due_date,
                "tags": merged_tags,
            },
            "promised_delivery_date": promised,
            "meets_desired": meets_desired,
            "affected_old_orders": affected_old,
            "avg_delay_minutes": avg_delay,
            "changeover_delta_minutes": changeover_delta,
            "affected_diffs": diffs,
        }
        save_plan_snapshot(
            conn,
            version_id=vid,
            label=f"试算·交期预估({title}) {customer_name}",
            scene_type="CTP",
            strategy_mode=strat_mode,
            rules_enabled=use_rules,
            output=out,
            publish=False,
            parent_version_id=pub_vid,
            comparison_meta=meta,
        )
        result_modes[key] = {
            "version_id": vid,
            "summary_kpi": out.summary_kpi,
            **meta,
        }

    return {
        "baseline_version_id": pub_vid,
        "inquiry": result_modes["conservative"]["inquiry"],
        "conservative": result_modes["conservative"],
        "aggressive": result_modes["aggressive"],
    }
