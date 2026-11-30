# 华固 AI 智能排产工作台（V1 Demo）

面向温州中小非标离散制造（以华固紧固件 7–8 道工序为原型）的轻量化 AI 智能排产工作台（APS），采用「单进程 FastAPI + SQLite 单文件库 + 纯 Python 四层确定性求解引擎 + 纯离线 React 工作台前端」架构，单命令即可离线启动。

## 快速启动（单命令同端口运行）

```bash
# 1. 启动统一服务（FastAPI 自动托管 frontend/dist 静态页面并初始化内置华固案例）
.venv/bin/python backend/server.py
```

启动后在浏览器访问：`http://127.0.0.1:8765`

> 如首次在新环境部署：
> ```bash
> uv venv --python 3.12 .venv
> uv pip install --python .venv/bin/python -r backend/requirements.txt
> cd frontend && npm install && npm run build && cd ..
> .venv/bin/python backend/server.py
> ```

## 环境变量说明

| 变量名 | 默认值 | 说明 |
|---|---|---|
| `APS_PORT` | `8765` | 本地监听端口 |
| `APS_DB` | `./huagu_aps.sqlite3` | SQLite 单文件数据库路径 |
| `LLM_API_BASE` | *(空，默认本地离线模板)* | 可选：OpenAI 兼容 API Base URL |
| `LLM_API_KEY` | *(空)* | 可选：大模型 API Key（请勿提交到 Git） |
| `LLM_MODEL` | *(空)* | 可选：模型名称（未配置或断网时自动降级本地确定性模板） |

## 核心架构与 6 大业务页面

- **两层解耦排产架构**：
  - **Layer 1 基础排产**（工厂基础数据 + 排产策略 + 生产工单 + 生产执行）独立 100% 跑通标准排产闭环；
  - **Layer 2 专属规则库**作为可单条 / 全局一键开关的增强叠加层，覆盖 6 类标准模板与「固定字段 + 特征标签（Tags）+ 人工核查兜底」机制。
- **6 个核心页签 + 左侧常驻华固 AI 排产助手**：
  1. `智能驾驶舱`：4 大 KPI、机台负荷与异常状态、风险工单工序进度胶囊、甘特图预览
  2. `生产工单`：全部 / 待确认 / 已排产三状态 Tab、门禁拦截确认留痕、AI 非标文本建单、Excel 导入导出
  3. `排产计划`：版本切换与试算横幅、机台/工单双视角甘特图 + 计划与规则溯源抽屉、设备使用率热力矩阵、工序明细与一键下发车间
  4. `模拟与插单`：紧急插单（常规模式 vs 救火模式）与交期预估 CTP（保守预估 vs 激进预估）并排对比与采纳发布
  5. `生产执行`：机台实时状态条、手工报工/异常、一键模拟 MES 延期与机台故障回传、保护已开工锁定任务并触发动态重排
  6. `规则与配置`：Layer 2 专属规则库（含全局开关与特征标签词典）、Layer 1 排产策略、工厂基础数据轻维护与 Excel 导入

## 验证与测试

```bash
# 运行后端 8 分钟全链路自动化测试
.venv/bin/pytest -v backend/tests/test_api_e2e.py

# 前端类型检查与离线生产构建
cd frontend && npx tsc --noEmit && npm run build
```

详细方案见 [docs/V1-Demo产品与架构方案.md](docs/V1-Demo产品与架构方案.md)，视觉规范见 [DESIGN.md](DESIGN.md)。
