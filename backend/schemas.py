"""FastAPI 请求与响应 Pydantic 模型定义。"""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class OrderCreateRequest(BaseModel):
    id: str | None = None
    source: str = "manual"
    customer_name: str
    customer_level: str = "B"
    product_code: str
    quantity: int = Field(gt=0)
    due_date: str
    is_non_standard: bool = False
    is_urgent: bool = False
    tags: list[str] = Field(default_factory=list)
    drawing_confirmed: bool = True
    drawing_no: str = ""
    material_ready: bool = True
    material_ready_time: str = "2026-11-30 08:00"
    checklist_confirmed: bool = True
    raw_text: str = ""


class OrderUpdateRequest(BaseModel):
    customer_name: str | None = None
    customer_level: str | None = None
    product_code: str | None = None
    quantity: int | None = Field(default=None, gt=0)
    due_date: str | None = None
    is_non_standard: bool | None = None
    is_urgent: bool | None = None
    tags: list[str] | None = None
    drawing_confirmed: bool | None = None
    drawing_no: str | None = None
    material_ready: bool | None = None
    material_ready_time: str | None = None
    checklist_confirmed: bool | None = None


class OrderConfirmRequest(BaseModel):
    operator: str = "工艺主管·陈工"
    note: str = "图号与工艺卡已核对确认，放行排产"
    drawing_no: str | None = None
    confirm_drawing: bool = True
    confirm_checklist: bool = True
    confirm_material: bool = True


class RuleCreateRequest(BaseModel):
    rule_code: str | None = None
    name: str
    category: str  # pre_check | hard_constraint | soft_preference
    template_type: str
    condition: dict[str, Any]
    action: dict[str, Any]
    description: str
    enabled: bool = True
    source: str = "manual"
    new_tags: list[str] = Field(default_factory=list)


class RulePatchRequest(BaseModel):
    global_enabled: bool | None = None
    rule_code: str | None = None
    enabled: bool | None = None
    name: str | None = None
    category: str | None = None
    template_type: str | None = None
    description: str | None = None
    condition: dict[str, Any] | None = None
    action: dict[str, Any] | None = None


class StrategyUpdateRequest(BaseModel):
    mode: str | None = None  # delivery | efficiency | balanced
    constraints: dict[str, bool] | None = None
    rules_global_enabled: bool | None = None


class ScheduleRequest(BaseModel):
    strategy_mode: str | None = None
    rules_enabled: bool | None = None
    scene_type: str = "SCHEDULE"
    publish: bool = True


class RushInsertRequest(BaseModel):
    order_id: str
    target_due_date: str
    force_confirm_drawing: bool = True


class CtpRequest(BaseModel):
    customer_name: str
    customer_level: str = "A"
    product_code: str
    quantity: int = Field(gt=0)
    desired_due_date: str
    is_non_standard: bool = False
    tags: list[str] = Field(default_factory=list)


class MesEventRequest(BaseModel):
    event_key: str | None = None
    event_type: str  # start | report | complete | delay | machine_down | machine_recover
    task_id: int | None = None
    order_id: str | None = None
    seq: int | None = None
    machine_code: str | None = None
    completed_qty: int | None = None
    actual_minutes: int | None = None
    delay_minutes: int | None = None
    note: str = ""
    operator: str = "车间班长·李师傅"


class AgentTextRequest(BaseModel):
    text: str


class AgentFeedbackRequest(BaseModel):
    raw_text: str = ""
    ai_draft: dict[str, Any]
    final_order: dict[str, Any]
    order_id: str = ""


class MasterUpdateRequest(BaseModel):
    items: list[dict[str, Any]]


class MasterItemRequest(BaseModel):
    item: dict[str, Any]
