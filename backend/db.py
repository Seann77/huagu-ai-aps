"""SQLite 单文件持久化层（严格对齐 V1 方案 9 张核心表 + 轻量系统设置表）。"""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from typing import Any, Iterator

from backend.config import get_db_path

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- 1. 机台与班次表
CREATE TABLE IF NOT EXISTS machines (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    machine_group TEXT NOT NULL,
    workshop TEXT NOT NULL,
    shift_calendar_json TEXT NOT NULL,
    unavailable_windows_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'normal',
    status_note TEXT NOT NULL DEFAULT '',
    efficiency REAL NOT NULL DEFAULT 1.0,
    updated_at TEXT NOT NULL
);

-- 2. 产品与标准工序路线表（7-8道工序 + 默认特征标签）
CREATE TABLE IF NOT EXISTS products_routings (
    product_code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    product_family TEXT NOT NULL,
    material TEXT NOT NULL,
    mold_family TEXT NOT NULL,
    default_tags_json TEXT NOT NULL DEFAULT '[]',
    routing_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 3. 换型时间矩阵表
CREATE TABLE IF NOT EXISTS changeover_matrix (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    machine_group TEXT NOT NULL,
    from_family TEXT NOT NULL,
    to_family TEXT NOT NULL,
    changeover_minutes INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    UNIQUE(machine_group, from_family, to_family)
);

-- 4. 原料库存简表
CREATE TABLE IF NOT EXISTS materials_inventory (
    material_code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    spec TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'kg',
    on_hand REAL NOT NULL DEFAULT 0,
    in_transit REAL NOT NULL DEFAULT 0,
    eta_date TEXT NOT NULL DEFAULT '',
    lead_time_days INTEGER NOT NULL DEFAULT 3,
    updated_at TEXT NOT NULL
);

-- 5. 生产工单表
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'manual',
    customer_name TEXT NOT NULL,
    customer_level TEXT NOT NULL DEFAULT 'B',
    product_code TEXT NOT NULL,
    product_name TEXT NOT NULL,
    product_family TEXT NOT NULL,
    material TEXT NOT NULL,
    mold_family TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    due_date TEXT NOT NULL,
    is_non_standard INTEGER NOT NULL DEFAULT 0,
    is_urgent INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL DEFAULT '[]',
    drawing_confirmed INTEGER NOT NULL DEFAULT 1,
    drawing_no TEXT NOT NULL DEFAULT '',
    material_ready INTEGER NOT NULL DEFAULT 1,
    material_ready_time TEXT NOT NULL DEFAULT '',
    checklist_confirmed INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending_schedule',
    block_reasons_json TEXT NOT NULL DEFAULT '[]',
    confirm_note TEXT NOT NULL DEFAULT '',
    confirmed_by TEXT NOT NULL DEFAULT '',
    confirmed_at TEXT NOT NULL DEFAULT '',
    raw_text TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 6. 华固专属规则库表（Layer 2）
CREATE TABLE IF NOT EXISTS rules (
    rule_code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    template_type TEXT NOT NULL,
    condition_json TEXT NOT NULL,
    action_json TEXT NOT NULL,
    description TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    hit_count INTEGER NOT NULL DEFAULT 0,
    last_hit_at TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'builtin',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. 排产计划版本表
CREATE TABLE IF NOT EXISTS plan_versions (
    version_id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    scene_type TEXT NOT NULL,
    strategy_mode TEXT NOT NULL,
    rules_enabled INTEGER NOT NULL DEFAULT 1,
    is_baseline INTEGER NOT NULL DEFAULT 0,
    is_published INTEGER NOT NULL DEFAULT 0,
    parent_version_id TEXT NOT NULL DEFAULT '',
    summary_kpi_json TEXT NOT NULL,
    blocked_orders_json TEXT NOT NULL DEFAULT '[]',
    rule_hits_summary_json TEXT NOT NULL DEFAULT '[]',
    comparison_meta_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    published_at TEXT NOT NULL DEFAULT ''
);

-- 8. 排产工序任务明细表（含白盒命中规则证据与执行进度）
CREATE TABLE IF NOT EXISTS plan_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    op_name TEXT NOT NULL,
    machine_code TEXT NOT NULL,
    machine_name TEXT NOT NULL,
    machine_group TEXT NOT NULL,
    setup_start TEXT NOT NULL,
    setup_end TEXT NOT NULL,
    setup_minutes INTEGER NOT NULL DEFAULT 0,
    setup_from_family TEXT NOT NULL DEFAULT '',
    setup_to_family TEXT NOT NULL DEFAULT '',
    process_start TEXT NOT NULL,
    process_end TEXT NOT NULL,
    process_minutes INTEGER NOT NULL,
    planned_finish TEXT NOT NULL,
    predicted_finish TEXT NOT NULL,
    actual_finish TEXT NOT NULL DEFAULT '',
    is_locked INTEGER NOT NULL DEFAULT 0,
    is_late INTEGER NOT NULL DEFAULT 0,
    tardiness_minutes INTEGER NOT NULL DEFAULT 0,
    hit_rules_json TEXT NOT NULL DEFAULT '[]',
    execution_status TEXT NOT NULL DEFAULT 'pending',
    completed_qty INTEGER NOT NULL DEFAULT 0,
    target_qty INTEGER NOT NULL DEFAULT 0,
    actual_minutes INTEGER NOT NULL DEFAULT 0,
    delay_minutes INTEGER NOT NULL DEFAULT 0,
    exception_note TEXT NOT NULL DEFAULT '',
    FOREIGN KEY(version_id) REFERENCES plan_versions(version_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_plan_tasks_version ON plan_tasks(version_id);
CREATE INDEX IF NOT EXISTS idx_plan_tasks_order ON plan_tasks(order_id);

-- 9. 统一留痕与执行日志表
CREATE TABLE IF NOT EXISTS execution_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_key TEXT UNIQUE,
    log_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    operator TEXT NOT NULL DEFAULT '排产员',
    summary TEXT NOT NULL,
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_execution_logs_created ON execution_logs(created_at DESC);

-- 轻量系统设置表（存储排产策略、全局规则开关、特征标签词典与数据变更标记）
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def get_connection(db_path: str | None = None) -> sqlite3.Connection:
    path = db_path or get_db_path()
    conn = sqlite3.connect(path, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session(db_path: str | None = None) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | None = None) -> None:
    with db_session(db_path) as conn:
        conn.executescript(SCHEMA_SQL)


def get_setting(conn: sqlite3.Connection, key: str, default: Any = None) -> Any:
    row = conn.execute(
        "SELECT value_json FROM system_settings WHERE key = ?", (key,)
    ).fetchone()
    if not row:
        return default
    return json.loads(row["value_json"])


def set_setting(conn: sqlite3.Connection, key: str, value: Any) -> None:
    conn.execute(
        """
        INSERT INTO system_settings(key, value_json, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            value_json = excluded.value_json,
            updated_at = excluded.updated_at
        """,
        (key, json.dumps(value, ensure_ascii=False), now_str()),
    )


def add_log(
    conn: sqlite3.Connection,
    log_type: str,
    entity_type: str,
    entity_id: str,
    summary: str,
    detail: dict[str, Any] | None = None,
    operator: str = "排产员",
    event_key: str | None = None,
) -> int:
    cur = conn.execute(
        """
        INSERT INTO execution_logs(
            event_key, log_type, entity_type, entity_id,
            operator, summary, detail_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            event_key,
            log_type,
            entity_type,
            entity_id,
            operator,
            summary,
            json.dumps(detail or {}, ensure_ascii=False),
            now_str(),
        ),
    )
    return int(cur.lastrowid)


def row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    return {k: row[k] for k in row.keys()}
