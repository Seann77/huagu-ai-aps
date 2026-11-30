"""便捷启动入口：运行 `python3 backend/server.py` 启动华固 AI 智能排产工作台。"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.main import run_server

if __name__ == "__main__":
    run_server()
