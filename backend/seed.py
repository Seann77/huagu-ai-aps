"""内置华固紧固件演示案例数据与一键重置逻辑。

所有内置机台、工艺路线、节拍、换型矩阵与规则均为 V1 演示案例数据，
不冒充已签认的正式工艺卡。
"""
from __future__ import annotations

import json
import sqlite3
from typing import Any

from backend.config import DAILY_SHIFTS
from backend.db import add_log, init_db, now_str, set_setting

DEFAULT_STRATEGY: dict[str, Any] = {
    "mode": "balanced",  # delivery | efficiency | balanced
    "constraints": {
        "capacity_limit": True,      # 1. 机台产能互斥
        "changeover_time": True,     # 2. 换型/换模耗时
        "process_sequence": True,    # 3. 工序先后顺序
        "work_calendar": True,       # 4. 工作日历与保养窗
        "material_ready": True,      # 5. 物料齐套约束
        "freeze_locked": True,       # 6. 已开工任务冻结锁定
    },
    "rules_global_enabled": True,    # Layer 2 专属规则库全局开关
    "data_dirty": False,
    "dirty_reason": "",
}

DEFAULT_TAG_DICTIONARY: list[str] = [
    "非标",
    "标准件",
    "带台阶",
    "达克罗",
    "课桌椅类",
    "免热处理",
    "不锈钢",
    "高强",
    "法兰面",
    "高风险模具",
    "出口欧盟",
]

SEED_MACHINES: list[dict[str, Any]] = [
    {
        "code": "H1",
        "name": "H1 通用冷镦机",
        "machine_group": "冷镦",
        "workshop": "冷镦工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [
            {
                "start": "2026-11-30 08:00",
                "end": "2026-11-30 12:00",
                "reason": "周一早班计划保养",
            }
        ],
        "status": "normal",
        "status_note": "11-30 上午计划保养，13:00 恢复运行",
        "efficiency": 1.0,
    },
    {
        "code": "H2",
        "name": "H2 多工位精密冷镦机",
        "machine_group": "冷镦",
        "workshop": "冷镦工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "支持非标带台阶精密冷镦",
        "efficiency": 1.0,
    },
    {
        "code": "H3",
        "name": "H3 高速冷镦机",
        "machine_group": "冷镦",
        "workshop": "冷镦工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "常规标准件高速成型",
        "efficiency": 1.05,
    },
    {
        "code": "E1",
        "name": "E1 自动切边倒角机",
        "machine_group": "切边",
        "workshop": "冷镦工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "六角切边与端面倒角",
        "efficiency": 1.0,
    },
    {
        "code": "T1",
        "name": "T1 高速搓丝机",
        "machine_group": "搓丝",
        "workshop": "搓丝工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "常规牙型搓丝",
        "efficiency": 1.0,
    },
    {
        "code": "T2",
        "name": "T2 精密搓丝机",
        "machine_group": "搓丝",
        "workshop": "搓丝工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "汽配与高强螺纹搓丝",
        "efficiency": 1.0,
    },
    {
        "code": "W1",
        "name": "W1 超声波清洗线",
        "machine_group": "清洗",
        "workshop": "热处理工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "热处理前除油脱脂",
        "efficiency": 1.0,
    },
    {
        "code": "HT1",
        "name": "HT1 网带热处理炉",
        "machine_group": "热处理",
        "workshop": "热处理工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "淬火回火调质，不可跨班中断",
        "efficiency": 1.0,
    },
    {
        "code": "S1",
        "name": "S1 表面镀锌/达克罗线",
        "machine_group": "表面处理",
        "workshop": "表面与检验工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "镀锌与达克罗防腐涂覆",
        "efficiency": 1.0,
    },
    {
        "code": "Q1",
        "name": "Q1 光学筛选检验线",
        "machine_group": "检验",
        "workshop": "表面与检验工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "尺寸光学分选与扭矩抽检",
        "efficiency": 1.0,
    },
    {
        "code": "P1",
        "name": "P1 自动计数包装线",
        "machine_group": "包装",
        "workshop": "包装工段",
        "shift_calendar": DAILY_SHIFTS,
        "unavailable_windows": [],
        "status": "normal",
        "status_note": "自动称重计数装盒贴标",
        "efficiency": 1.0,
    },
]


def _make_routing(
    cold_min: int,
    trim_min: int,
    thread_min: int,
    wash_min: int,
    heat_min: int,
    surface_min: int,
    qc_min: int,
    pack_min: int,
    material_code: str,
    material_per_k: float,
) -> list[dict[str, Any]]:
    return [
        {
            "seq": 10,
            "op_name": "冷镦成型",
            "machine_group": "冷镦",
            "std_min_per_k": cold_min,
            "setup_base_min": 15,
            "material_code": material_code,
            "material_per_k": material_per_k,
        },
        {
            "seq": 20,
            "op_name": "切边倒角",
            "machine_group": "切边",
            "std_min_per_k": trim_min,
            "setup_base_min": 5,
            "material_code": "",
            "material_per_k": 0,
        },
        {
            "seq": 30,
            "op_name": "搓丝成型",
            "machine_group": "搓丝",
            "std_min_per_k": thread_min,
            "setup_base_min": 10,
            "material_code": "",
            "material_per_k": 0,
        },
        {
            "seq": 40,
            "op_name": "清洗脱脂",
            "machine_group": "清洗",
            "std_min_per_k": wash_min,
            "setup_base_min": 0,
            "material_code": "",
            "material_per_k": 0,
        },
        {
            "seq": 50,
            "op_name": "热处理调质",
            "machine_group": "热处理",
            "std_min_per_k": heat_min,
            "setup_base_min": 0,
            "material_code": "",
            "material_per_k": 0,
        },
        {
            "seq": 60,
            "op_name": "表面处理",
            "machine_group": "表面处理",
            "std_min_per_k": surface_min,
            "setup_base_min": 5,
            "material_code": "",
            "material_per_k": 0,
        },
        {
            "seq": 70,
            "op_name": "光学检验",
            "machine_group": "检验",
            "std_min_per_k": qc_min,
            "setup_base_min": 0,
            "material_code": "",
            "material_per_k": 0,
        },
        {
            "seq": 80,
            "op_name": "计数包装",
            "machine_group": "包装",
            "std_min_per_k": pack_min,
            "setup_base_min": 0,
            "material_code": "",
            "material_per_k": 0,
        },
    ]


SEED_PRODUCTS: list[dict[str, Any]] = [
    {
        "product_code": "FG-FL-M10",
        "name": "法兰面螺栓 M10×35",
        "product_family": "标准法兰件",
        "material": "35CrMo 合金盘圆",
        "mold_family": "M-F10",
        "default_tags": ["标准件", "法兰面"],
        "routing": _make_routing(35, 14, 20, 10, 26, 16, 12, 8, "MAT-35CRMO", 24.0),
    },
    {
        "product_code": "FG-AUTO-M12S",
        "name": "非标带台阶汽配螺栓 M12×45",
        "product_family": "汽配紧固件",
        "material": "35CrMo 合金盘圆",
        "mold_family": "M-X12",
        "default_tags": ["非标", "带台阶", "达克罗"],
        "routing": _make_routing(55, 22, 28, 12, 34, 24, 18, 10, "MAT-35CRMO", 36.0),
    },
    {
        "product_code": "FG-HEX-M8",
        "name": "外六角高强螺栓 M8×25",
        "product_family": "标准法兰件",
        "material": "45# 中碳钢盘圆",
        "mold_family": "M-H08",
        "default_tags": ["标准件", "高强"],
        "routing": _make_routing(28, 12, 16, 8, 22, 14, 10, 8, "MAT-45STEEL", 16.0),
    },
    {
        "product_code": "FG-DESK-M6",
        "name": "课桌椅内六角螺钉 M6×20",
        "product_family": "课桌椅家具件",
        "material": "Q235 低碳钢冷镦线材",
        "mold_family": "M-D06",
        "default_tags": ["课桌椅类", "免热处理"],
        "routing": _make_routing(20, 8, 12, 6, 16, 12, 8, 6, "MAT-Q235", 9.5),
    },
    {
        "product_code": "FG-STUD-M14",
        "name": "不锈钢双头高强螺柱 M14×60",
        "product_family": "高强结构件",
        "material": "SUS304 不锈钢冷镦线材",
        "mold_family": "M-S14",
        "default_tags": ["高强", "不锈钢"],
        "routing": _make_routing(48, 18, 26, 10, 30, 18, 15, 10, "MAT-SUS304", 42.0),
    },
    {
        "product_code": "FG-ANCHOR-M10",
        "name": "重型膨胀锚栓 M10×80",
        "product_family": "高强结构件",
        "material": "45# 中碳钢盘圆",
        "mold_family": "M-F10",
        "default_tags": ["标准件", "高强"],
        "routing": _make_routing(32, 15, 22, 10, 24, 15, 12, 8, "MAT-45STEEL", 30.0),
    },
]

SEED_CHANGEOVER: list[dict[str, Any]] = [
    {"machine_group": "冷镦", "from_family": "M-F10", "to_family": "M-X12", "changeover_minutes": 35, "note": "标准法兰模切非标带台阶模"},
    {"machine_group": "冷镦", "from_family": "M-X12", "to_family": "M-F10", "changeover_minutes": 35, "note": "非标带台阶模回切标准法兰模"},
    {"machine_group": "冷镦", "from_family": "M-F10", "to_family": "M-H08", "changeover_minutes": 25, "note": "M10 切换 M8 模具"},
    {"machine_group": "冷镦", "from_family": "M-H08", "to_family": "M-F10", "changeover_minutes": 25, "note": "M8 切换 M10 模具"},
    {"machine_group": "冷镦", "from_family": "M-H08", "to_family": "M-D06", "changeover_minutes": 20, "note": "M8 切换课桌椅 M6 模具"},
    {"machine_group": "冷镦", "from_family": "M-D06", "to_family": "M-H08", "changeover_minutes": 20, "note": "M6 切换 M8 模具"},
    {"machine_group": "冷镦", "from_family": "M-F10", "to_family": "M-S14", "changeover_minutes": 40, "note": "法兰模切 M14 螺柱模"},
    {"machine_group": "冷镦", "from_family": "M-S14", "to_family": "M-F10", "changeover_minutes": 40, "note": "M14 螺柱模切法兰模"},
    {"machine_group": "冷镦", "from_family": "M-X12", "to_family": "M-S14", "changeover_minutes": 45, "note": "非标台阶模切大规格螺柱模"},
    {"machine_group": "冷镦", "from_family": "M-S14", "to_family": "M-X12", "changeover_minutes": 45, "note": "大规格螺柱模切非标台阶模"},
    {"machine_group": "冷镦", "from_family": "M-D06", "to_family": "M-F10", "changeover_minutes": 25, "note": "M6 切换 M10 法兰模"},
    {"machine_group": "冷镦", "from_family": "M-F10", "to_family": "M-D06", "changeover_minutes": 25, "note": "M10 法兰模切换 M6 模具"},
    {"machine_group": "搓丝", "from_family": "M-F10", "to_family": "M-X12", "changeover_minutes": 20, "note": "换 M12 搓丝板与牙距校验"},
    {"machine_group": "搓丝", "from_family": "M-X12", "to_family": "M-F10", "changeover_minutes": 20, "note": "换 M10 搓丝板"},
    {"machine_group": "搓丝", "from_family": "M-H08", "to_family": "M-D06", "changeover_minutes": 15, "note": "换 M6 牙板"},
    {"machine_group": "搓丝", "from_family": "M-F10", "to_family": "M-S14", "changeover_minutes": 25, "note": "换 M14 大规格搓丝板"},
]

SEED_MATERIALS: list[dict[str, Any]] = [
    {
        "material_code": "MAT-35CRMO",
        "name": "35CrMo 合金盘圆",
        "spec": "Φ10.5–Φ12.5mm",
        "unit": "kg",
        "on_hand": 1850.0,
        "in_transit": 600.0,
        "eta_date": "2026-12-01 13:00",
        "lead_time_days": 3,
    },
    {
        "material_code": "MAT-45STEEL",
        "name": "45# 中碳钢盘圆",
        "spec": "Φ8.0–Φ10.0mm",
        "unit": "kg",
        "on_hand": 2400.0,
        "in_transit": 500.0,
        "eta_date": "2026-12-02 08:00",
        "lead_time_days": 2,
    },
    {
        "material_code": "MAT-Q235",
        "name": "Q235 低碳钢冷镦线材",
        "spec": "Φ5.5–Φ6.5mm",
        "unit": "kg",
        "on_hand": 3200.0,
        "in_transit": 0.0,
        "eta_date": "",
        "lead_time_days": 2,
    },
    {
        "material_code": "MAT-SUS304",
        "name": "SUS304 不锈钢冷镦线材",
        "spec": "Φ13.5mm",
        "unit": "kg",
        "on_hand": 620.0,
        "in_transit": 400.0,
        "eta_date": "2026-12-02 13:00",
        "lead_time_days": 5,
    },
]

# 专属规则库（Layer 2）默认初始化为空，由用户按需手动新增或通过 AI 口述生成入库
SEED_RULES: list[dict[str, Any]] = []

# 仅保留作为示例参考/测试用的规则预设，不在系统初始化时自动写入
SAMPLE_RULE_PRESETS: list[dict[str, Any]] = [
    {
        "rule_code": "R-001",
        "name": "非标件图号未确认阻断",
        "category": "pre_check",
        "template_type": "manual_confirm_block",
        "condition": {"is_non_standard": True, "drawing_confirmed": False},
        "action": {
            "block_reason": "非标件图号/工艺卡修订号未确认，R-001 拦截进入「待确认」"
        },
        "description": "所有非标工单若尚未确认客户图号或工艺卡修订号，排产前 100% 拦截至「待确认」，人工确认留痕后方可入排。",
        "enabled": 1,
        "source": "builtin",
    },
    {
        "rule_code": "R-002",
        "name": "非标带台阶汽配冷镦限定 H2",
        "category": "hard_constraint",
        "template_type": "machine_restrict",
        "condition": {
            "product_family": "汽配紧固件",
            "tags_any": ["带台阶"],
            "op_name": "冷镦成型",
        },
        "action": {
            "allowed_machines": ["H2"],
            "reason": "带台阶汽配冷镦仅允许在 H2 多工位精密冷镦机加工",
        },
        "description": "汽配紧固件且带「带台阶」特征标签的冷镦工序，仅允许分配至 H2 多工位精密冷镦机，禁止落入 H1/H3。",
        "enabled": 1,
        "source": "builtin",
    },
    {
        "rule_code": "R-003",
        "name": "热处理调质不可跨班中断",
        "category": "hard_constraint",
        "template_type": "no_cross_shift",
        "condition": {"op_name": "热处理调质"},
        "action": {
            "no_cross_shift": True,
            "reason": "网带炉热处理必须完整落入单一连续班次窗内，禁止中途停炉跨班",
        },
        "description": "所有热处理调质工序必须完整安排在单个连续工作班次内完成，如当前班次剩余时间不足则自动顺延至下一班次开炉。",
        "enabled": 1,
        "source": "builtin",
    },
    {
        "rule_code": "R-004",
        "name": "课桌椅类免热处理自动跳过",
        "category": "hard_constraint",
        "template_type": "conditional_skip_or_setup",
        "condition": {"tags_any": ["课桌椅类"]},
        "action": {
            "skip_op_name": "热处理调质",
            "reason": "课桌椅家具类低强度紧固件自动跳过热处理调质工序",
        },
        "description": "带有「课桌椅类」标签的工单展开工艺路线时，确定性跳过热处理调质工序，释放热处理炉产能。",
        "enabled": 1,
        "source": "builtin",
    },
    {
        "rule_code": "R-005",
        "name": "不锈钢与碳钢切换加清机 20 分钟",
        "category": "hard_constraint",
        "template_type": "conditional_skip_or_setup",
        "condition": {
            "material_cross_stainless": True,
            "op_name": "冷镦成型",
        },
        "action": {
            "extra_changeover_min": 20,
            "reason": "不锈钢与碳钢材质跨切换时额外叠加 20 分钟料道清机防混料时间",
        },
        "description": "冷镦机台前后工单在不锈钢与碳钢之间切换时，自动额外增加 20 分钟清机防混料换型时间。",
        "enabled": 1,
        "source": "builtin",
    },
    {
        "rule_code": "R-006",
        "name": "VIP 客户延期惩罚加权 ×3",
        "category": "soft_preference",
        "template_type": "objective_weight",
        "condition": {"customer_level": "VIP"},
        "action": {
            "tardiness_multiplier": 3.0,
            "same_mold_bonus": 15.0,
            "reason": "VIP 客户工单延期惩罚 ×3，且同模具族优先连排降换模",
        },
        "description": "排产优先级评分时对 VIP 客户工单施加 3 倍延期惩罚权重，同时鼓励同模具族工单连续排产减少换模。",
        "enabled": 1,
        "source": "builtin",
    },
    {
        "rule_code": "R-007",
        "name": "高风险老模具排产前人工核查",
        "category": "pre_check",
        "template_type": "manual_checklist",
        "condition": {"tags_any": ["高风险模具"], "checklist_confirmed": False},
        "action": {
            "block_reason": "命中高风险老模具核查清单（R-007），请核查模具磨损后确认放行"
        },
        "description": "涉及「高风险模具」标签的工单在排产前触发人工核查清单提醒，人工确认模具状态并留痕后继续排产。",
        "enabled": 1,
        "source": "builtin",
    },
]

SEED_ORDERS: list[dict[str, Any]] = [
    {
        "id": "WO-2611-001",
        "source": "manual",
        "customer_name": "宁波华翔汽配",
        "customer_level": "VIP",
        "product_code": "FG-FL-M10",
        "quantity": 3600,
        "due_date": "2026-12-01 16:00",
        "is_non_standard": 0,
        "is_urgent": 0,
        "tags": ["标准件", "法兰面"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-FL10-A2",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "in_progress",
    },
    {
        "id": "WO-2611-002",
        "source": "excel",
        "customer_name": "瑞安博泰汽配",
        "customer_level": "A",
        "product_code": "FG-FL-M10",
        "quantity": 4200,
        "due_date": "2026-12-02 12:00",
        "is_non_standard": 0,
        "is_urgent": 0,
        "tags": ["标准件", "法兰面"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-FL10-A2",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
    },
    {
        "id": "WO-2611-003",
        "source": "excel",
        "customer_name": "温州恒通机电",
        "customer_level": "A",
        "product_code": "FG-HEX-M8",
        "quantity": 5000,
        "due_date": "2026-12-01 17:00",
        "is_non_standard": 0,
        "is_urgent": 0,
        "tags": ["标准件", "高强"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-HX08-B1",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
    },
    {
        "id": "WO-2611-004",
        "source": "excel",
        "customer_name": "永嘉育才校具",
        "customer_level": "B",
        "product_code": "FG-DESK-M6",
        "quantity": 6000,
        "due_date": "2026-12-02 17:00",
        "is_non_standard": 0,
        "is_urgent": 0,
        "tags": ["课桌椅类", "免热处理"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-DK06-C1",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
    },
    {
        "id": "WO-2611-005",
        "source": "manual",
        "customer_name": "乐清正泰配套",
        "customer_level": "VIP",
        "product_code": "FG-STUD-M14",
        "quantity": 2600,
        "due_date": "2026-12-01 17:30",
        "is_non_standard": 0,
        "is_urgent": 1,
        "tags": ["高强", "不锈钢"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-ST14-A1",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
    },
    {
        "id": "WO-2611-006",
        "source": "ai_parse",
        "customer_name": "台州吉利一级件",
        "customer_level": "VIP",
        "product_code": "FG-AUTO-M12S",
        "quantity": 2200,
        "due_date": "2026-12-01 16:30",
        "is_non_standard": 1,
        "is_urgent": 1,
        "tags": ["非标", "带台阶", "达克罗"],
        "drawing_confirmed": 0,
        "drawing_no": "待确认（客户口头要求修订版 B）",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 09:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
        "raw_text": "台州吉利急单：非标带台阶汽配螺栓 M12×45，2200件，做达克罗，明天下班前要交，新版图号 B 工艺科还没签字。",
    },
    {
        "id": "WO-2611-007",
        "source": "excel",
        "customer_name": "杭州宏远机械",
        "customer_level": "B",
        "product_code": "FG-ANCHOR-M10",
        "quantity": 3800,
        "due_date": "2026-12-02 15:00",
        "is_non_standard": 0,
        "is_urgent": 0,
        "tags": ["标准件", "高强"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-AN10-A1",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
    },
    {
        "id": "WO-2611-008",
        "source": "excel",
        "customer_name": "温州东瓯家具",
        "customer_level": "B",
        "product_code": "FG-DESK-M6",
        "quantity": 5500,
        "due_date": "2026-12-03 12:00",
        "is_non_standard": 0,
        "is_urgent": 0,
        "tags": ["课桌椅类", "免热处理"],
        "drawing_confirmed": 1,
        "drawing_no": "DWG-DK06-C1",
        "material_ready": 1,
        "material_ready_time": "2026-11-30 08:00",
        "checklist_confirmed": 1,
        "status": "pending_schedule",
    },
]


def seed_database(conn: sqlite3.Connection, reset: bool = True) -> None:
    """初始化并写入华固内置演示数据，并生成 V1.0 初始基线排产计划。"""
    ts = now_str()
    if reset:
        for table in [
            "plan_tasks",
            "plan_versions",
            "execution_logs",
            "orders",
            "rules",
            "changeover_matrix",
            "materials_inventory",
            "products_routings",
            "machines",
            "system_settings",
        ]:
            conn.execute(f"DELETE FROM {table}")

    # 1. Machines
    for m in SEED_MACHINES:
        conn.execute(
            """
            INSERT INTO machines(
                code, name, machine_group, workshop,
                shift_calendar_json, unavailable_windows_json,
                status, status_note, efficiency, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                m["code"],
                m["name"],
                m["machine_group"],
                m["workshop"],
                json.dumps(m["shift_calendar"], ensure_ascii=False),
                json.dumps(m["unavailable_windows"], ensure_ascii=False),
                m["status"],
                m["status_note"],
                m["efficiency"],
                ts,
            ),
        )

    # 2. Products & routings
    prod_map: dict[str, dict[str, Any]] = {}
    for p in SEED_PRODUCTS:
        prod_map[p["product_code"]] = p
        conn.execute(
            """
            INSERT INTO products_routings(
                product_code, name, product_family, material, mold_family,
                default_tags_json, routing_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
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

    # 3. Changeover matrix
    for c in SEED_CHANGEOVER:
        conn.execute(
            """
            INSERT INTO changeover_matrix(
                machine_group, from_family, to_family, changeover_minutes, note
            ) VALUES (?, ?, ?, ?, ?)
            """,
            (
                c["machine_group"],
                c["from_family"],
                c["to_family"],
                c["changeover_minutes"],
                c["note"],
            ),
        )

    # 4. Materials inventory
    for mat in SEED_MATERIALS:
        conn.execute(
            """
            INSERT INTO materials_inventory(
                material_code, name, spec, unit, on_hand,
                in_transit, eta_date, lead_time_days, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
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

    # 5. Rules (Layer 2)
    for r in SEED_RULES:
        conn.execute(
            """
            INSERT INTO rules(
                rule_code, name, category, template_type,
                condition_json, action_json, description,
                enabled, hit_count, last_hit_at, source, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?)
            """,
            (
                r["rule_code"],
                r["name"],
                r["category"],
                r["template_type"],
                json.dumps(r["condition"], ensure_ascii=False),
                json.dumps(r["action"], ensure_ascii=False),
                r["description"],
                r["enabled"],
                r["source"],
                ts,
                ts,
            ),
        )

    # 6. Orders
    for o in SEED_ORDERS:
        prod = prod_map[o["product_code"]]
        conn.execute(
            """
            INSERT INTO orders(
                id, source, customer_name, customer_level,
                product_code, product_name, product_family, material, mold_family,
                quantity, due_date, is_non_standard, is_urgent, tags_json,
                drawing_confirmed, drawing_no, material_ready, material_ready_time,
                checklist_confirmed, status, block_reasons_json,
                confirm_note, confirmed_by, confirmed_at, raw_text, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '', '', '', ?, ?, ?)
            """,
            (
                o["id"],
                o["source"],
                o["customer_name"],
                o["customer_level"],
                o["product_code"],
                prod["name"],
                prod["product_family"],
                prod["material"],
                prod["mold_family"],
                o["quantity"],
                o["due_date"],
                o["is_non_standard"],
                o["is_urgent"],
                json.dumps(o["tags"], ensure_ascii=False),
                o["drawing_confirmed"],
                o["drawing_no"],
                o["material_ready"],
                o["material_ready_time"],
                o["checklist_confirmed"],
                o["status"],
                o.get("raw_text", ""),
                ts,
                ts,
            ),
        )

    # 7. System settings
    set_setting(conn, "strategy", DEFAULT_STRATEGY)
    set_setting(conn, "tag_dictionary", DEFAULT_TAG_DICTIONARY)

    add_log(
        conn,
        log_type="demo_reset",
        entity_type="system",
        entity_id="huagu-v1",
        operator="系统初始化",
        summary="已初始化华固紧固件演示案例数据（11台机台 / 6款产品7-8道工序 / 8张工单 / 非标规则库为空）",
    )


def ensure_seeded_and_planned(db_path: str | None = None, force_reset: bool = False) -> str:
    """确保数据库已初始化并拥有 V1.0 初始基线排产计划。返回初始版本号。"""
    from backend.db import db_session
    from backend.solver.engine import run_and_save_schedule

    init_db(db_path)
    with db_session(db_path) as conn:
        count = conn.execute("SELECT COUNT(*) FROM machines").fetchone()[0]
        if count == 0 or force_reset:
            seed_database(conn, reset=True)
            # 先生成 V1.0 基线计划并发布，将 WO-2611-001 冷镦工序设为已开工锁定（模拟车间现场进行中）
            result = run_and_save_schedule(
                conn,
                strategy_mode="balanced",
                rules_enabled=True,
                scene_type="SCHEDULE",
                publish=True,
                is_baseline=True,
                version_id="V1.0",
                label="V1.0 初始基线计划",
                seed_locked_demo=True,
            )
            return result["version_id"]
        row = conn.execute(
            "SELECT version_id FROM plan_versions WHERE is_published = 1 ORDER BY created_at DESC LIMIT 1"
        ).fetchone()
        return row["version_id"] if row else ""
