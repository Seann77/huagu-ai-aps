"""统一求解器抽象接口（预留 Phase 3 切换 OR-Tools CP-SAT）。"""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class ScheduleInput:
    machines: list[dict[str, Any]]
    products: dict[str, dict[str, Any]]
    changeover_map: dict[tuple[str, str, str], int]
    orders: list[dict[str, Any]]
    rules: list[dict[str, Any]]
    strategy_mode: str  # delivery | efficiency | balanced
    constraints: dict[str, bool]
    rules_enabled: bool
    locked_tasks: dict[tuple[str, int], dict[str, Any]] = field(default_factory=dict)
    rush_order_id: str | None = None
    rush_mode: str | None = None  # normal | rescue | ctp_conservative | ctp_aggressive
    baseline_order_order: list[str] = field(default_factory=list)


@dataclass
class ScheduleOutput:
    tasks: list[dict[str, Any]]
    blocked_orders: list[dict[str, Any]]
    summary_kpi: dict[str, Any]
    rule_hits_summary: list[dict[str, Any]]
    thinking_steps: list[dict[str, Any]]
    order_finishes: dict[str, str]


class BaseScheduler(ABC):
    """排产求解器抽象基类。

    V1 采用纯 Python 确定性求解器 `DeterministicScheduler`；
    后续订单规模扩大或需复杂合炉求解时，可在此实现 `OrToolsCpSatScheduler` 无缝替换。
    """

    @abstractmethod
    def solve(self, data: ScheduleInput) -> ScheduleOutput:
        raise NotImplementedError
