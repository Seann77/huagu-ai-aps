"""应用配置与环境变量管理。"""
from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[1]
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"
DEFAULT_DB_PATH = ROOT_DIR / "huagu_aps.sqlite3"

# 演示基准排产时间窗起点（周一早班 08:00，连续 7 个工作日覆盖全部排程与 CTP）
HORIZON_START_ISO = "2026-11-30 08:00"
HORIZON_DAYS = 7
DAILY_SHIFTS = [
    ("08:00", "12:00"),
    ("13:00", "17:30"),
]


def get_db_path() -> str:
    return os.getenv("APS_DB", str(DEFAULT_DB_PATH))


def get_port() -> int:
    return int(os.getenv("APS_PORT", "8765"))


def get_llm_config() -> dict[str, str]:
    return {
        "api_base": os.getenv("LLM_API_BASE", "").strip(),
        "api_key": os.getenv("LLM_API_KEY", "").strip(),
        "model": os.getenv("LLM_MODEL", "").strip(),
    }
