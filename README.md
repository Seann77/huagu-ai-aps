# 华固 AI 智能排产工作台（V1 Demo）

> 面向温州中小非标离散制造（以华固紧固件 7–8 道工序为原型）的轻量化 AI 智能排产工作台。当前主线收拢为 **3 大核心模块 + 左侧常驻 AI 排产助手**（完整 6 页版已打标留档为 Git Tag `v1.0`），底层 9 张 SQLite 核心表、确定性求解引擎、内置 Mock 演示数据与 MES 事件接口完整保留。

## 一键部署与启动（自带完整 Mock 演示数据）

本项目已在 `backend/seed.py` 内置完整华固紧固件 Mock 案例数据（11 台机台、6 类产品工序路线、换型矩阵、原料库存与 8 张典型工单），首次启动会自动初始化本地 SQLite 并生成 `V1.0` 初始基线计划，右上角随时可一键「重置演示数据」。

```bash
# 1. 创建 Python 虚拟环境并安装后端依赖
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt

# 2. 构建前端静态产物（由 FastAPI 同端口托管）
cd frontend && npm install && npm run build && cd ..

# 3. 启动单进程服务（默认 http://127.0.0.1:8765）
.venv/bin/python backend/server.py
```

## 接入大模型 API（当前仓库未内置 Key）

未配置模型 API 时，左侧 AI 助手默认运行在 **离线确定性语义模板模式**；配置任意 OpenAI 兼容接口（DeepSeek / 通义千问 / 智谱 / 本地 Ollama 等）即可切至 **大模型在线模式**（详见 `.env.example` 与 `backend/config.py`）：

```bash
export LLM_API_BASE="https://api.deepseek.com/v1"
export LLM_API_KEY="your-api-key"
export LLM_MODEL="deepseek-chat"
.venv/bin/python backend/server.py
```

> **AI 职责红线**：大模型绝不直接计算排产时间，仅负责自然语言意图识别、杂乱微信急单清洗打标、口述规则转草稿卡（含冲突预检）及基于权威快照的白盒解释；所有排产、交期预估与紧急插单均由 `backend/solver/engine.py` 确定性计算。

## 核心功能模块

1. **`规则与配置`**（默认首页）：
   - `工厂基础数据`（Layer 1）：机台班次/保养窗、产品与工序路线、换型矩阵、原料库存，全量支持增删改与 Excel 校验导入；
   - `排产策略`（Layer 1）：交期优先 / 效率优先 / 均衡优先 + 通用物理约束开关；
   - `非标规则库`（Layer 2）：初始为空便于演示从 0 沉淀，支持全局一键开关、手动增删改、AI 口述草稿入库与特征标签词典。
2. **`工单与排产`**：
   - `生产工单`：全部 / 待确认 / 已排产筛选，支持 Excel 导入、手工建单、AI 微信急单清洗、未签图号人工确认拦截与留痕放行；
   - `甘特图` / `设备使用率` / `工序明细`：内置 **「规则 100% 校验回执条」**（遗漏 0 条）、机台/工单双视角甘特图、点击任务条滑出「规则溯源抽屉」、设备负荷热力矩阵与 Excel 导出。
3. **`插单与模拟`**：
   - `紧急插单`：保护已开工锁定任务，量化展示受影响老单、推迟时长与换模变化，支持一键采纳发布；
   - `交期预估`：保守预估（不打乱老单）vs 激进预估（优先插排）并排对比，支持一键采纳转正。
4. **左侧常驻「华固 AI 排产助手」**：
   - 统一自然语言入口，自动分流 5 大协同场景：微信急单清洗建单（含人工修正记忆沉淀回流）、口述规则入库（含全厂规则冲突预检）、对话直调求解器秒出交期预估对比卡、急单插单影响试算卡、一句话全厂风险体检。

## 验证与测试

```bash
.venv/bin/pytest -v backend/tests/test_api_e2e.py
cd frontend && npx tsc --noEmit && npm run build
```
