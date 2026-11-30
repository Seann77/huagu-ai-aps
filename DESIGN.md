---
version: "1.1"
name: huagu-aps-workbench-design
description: "华固 AI 智能排产工作台（V1 Demo）的桌面端浅色模块化设计规范。以 Billow 浅色模块化视觉与克制深蓝配色为基底，结合蓝沃 AI 清爽舒展的三区工作台布局与留白节奏，做到信息清晰、层级克制、去繁就简。"
platform: desktop-web
designMode: desktop-light-modular
defaultViewport: "1440x900"

colors:
  primary: "#35457F"
  primary-dark: "#2D3B70"
  primary-soft: "#EEF1FA"
  on-primary: "#FFFFFF"
  brand-navy: "#2B559A"
  ink: "#202124"
  body: "#4D5158"
  body-mid: "#7B8088"
  mute: "#A3A7AE"
  canvas: "#F4F5F7"
  canvas-soft: "#F8F9FA"
  canvas-card: "#FFFFFF"
  canvas-mid: "#EEF0F3"
  hairline: "#E5E7EB"
  accent-sunset: "#FF7A17"
  accent-sunset-soft: "#FFF1E7"
  accent-breeze: "#A0C3EC"
  success: "#2E9B67"
  success-soft: "#EAF7F0"
  warning: "#B47B36"
  warning-soft: "#FDF4E7"
  danger: "#D14D4D"
  danger-soft: "#FDECEC"

typography:
  fontFamilyZh: '"PingFang SC", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif'
  fontFamilyEn: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Arial, sans-serif'
  page-title:
    fontFamily: fontFamilyZh
    fontSize: 20px
    fontWeight: 500
    lineHeight: 28px
    letterSpacing: 0
  section-title:
    fontFamily: fontFamilyZh
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0
  card-title:
    fontFamily: fontFamilyZh
    fontSize: 15px
    fontWeight: 500
    lineHeight: 22px
    letterSpacing: 0
  body-md:
    fontFamily: fontFamilyZh
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0
  body-sm:
    fontFamily: fontFamilyZh
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0
  caption:
    fontFamily: fontFamilyZh
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0
  metric-lg:
    fontFamily: fontFamilyEn
    fontSize: 30px
    fontWeight: 500
    lineHeight: 38px
    letterSpacing: -0.3px
  metric-md:
    fontFamily: fontFamilyEn
    fontSize: 22px
    fontWeight: 500
    lineHeight: 28px
    letterSpacing: -0.2px
  button-md:
    fontFamily: fontFamilyZh
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0
  tab-label:
    fontFamily: fontFamilyZh
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0
  technical-label:
    fontFamily: fontFamilyEn
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.2px

rounded:
  none: 0px
  xs: 6px
  sm: 8px
  md: 12px
  pill: 9999px
  full: 9999px

spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  3xl: 32px

layout:
  viewport:
    width: 1440px
    height: 900px
  min-desktop-width: 1280px
  topbar-height: 56px
  ai-sidebar-width: 300px
  ai-sidebar-collapsed-width: 48px
  detail-drawer-width: 400px
  page-padding: 24px
  module-gutter: 16px
  module-padding: 20px
  section-spacing: 24px
  control-height-md: 38px
  control-height-sm: 32px
  table-row-height: 48px
  gantt-row-height: 52px

surfaces:
  page-shell:
    backgroundColor: "{colors.canvas}"
  top-header:
    backgroundColor: "{colors.canvas-card}"
    borderColor: "{colors.hairline}"
    borderBottomWidth: 1px
    shadow: none
  ai-sidebar:
    backgroundColor: "{colors.canvas-card}"
    borderColor: "{colors.hairline}"
    borderRightWidth: 1px
    shadow: none
  content-module:
    backgroundColor: "{colors.canvas-card}"
    borderColor: "{colors.hairline}"
    borderWidth: 1px
    rounded: "{rounded.md}"
    shadow: none
    padding: "{spacing.xl}"
  sub-surface:
    backgroundColor: "{colors.canvas-soft}"
    borderColor: "{colors.hairline}"
    borderWidth: 1px
    rounded: "{rounded.sm}"
    shadow: none
    padding: "{spacing.lg}"
  detail-drawer:
    backgroundColor: "{colors.canvas-card}"
    borderColor: "{colors.hairline}"
    borderLeftWidth: 1px
    shadow: "0 8px 24px rgba(32, 33, 36, 0.08)"
  floating-popover:
    backgroundColor: "{colors.canvas-card}"
    borderColor: "{colors.hairline}"
    borderWidth: 1px
    rounded: "{rounded.md}"
    shadow: "0 8px 24px rgba(32, 33, 36, 0.10)"

components:
  top-header:
    backgroundColor: "{colors.canvas-card}"
    textColor: "{colors.ink}"
    height: 56px
    padding: "0 {spacing.xl}"
    borderBottomColor: "{colors.hairline}"
  nav-tab:
    backgroundColor: transparent
    textColor: "{colors.body}"
    typography: "{typography.tab-label}"
    rounded: "{rounded.pill}"
    height: 34px
    padding: "0 {spacing.lg}"
  nav-tab-active:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary}"
    typography: "{typography.tab-label}"
    rounded: "{rounded.pill}"
    height: 34px
    padding: "0 {spacing.lg}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    borderColor: "{colors.primary}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    minHeight: 38px
    padding: "0 {spacing.xl}"
  button-primary-brand:
    backgroundColor: "{colors.brand-navy}"
    textColor: "{colors.on-primary}"
    borderColor: "{colors.brand-navy}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    minHeight: 38px
    padding: "0 {spacing.xl}"
  button-outline:
    backgroundColor: "{colors.canvas-card}"
    textColor: "{colors.primary}"
    borderColor: "{colors.primary}"
    borderWidth: 1px
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    minHeight: 38px
    padding: "0 {spacing.lg}"
  button-secondary:
    backgroundColor: "{colors.canvas-card}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    borderWidth: 1px
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    minHeight: 38px
    padding: "0 {spacing.lg}"
  button-ghost:
    backgroundColor: transparent
    textColor: "{colors.primary}"
    borderColor: transparent
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    minHeight: 32px
    padding: "0 {spacing.md}"
  button-disabled:
    backgroundColor: "{colors.canvas-mid}"
    textColor: "{colors.mute}"
    borderColor: "{colors.canvas-mid}"
    typography: "{typography.button-md}"
    rounded: "{rounded.pill}"
    minHeight: 38px
    padding: "0 {spacing.lg}"
  text-input:
    backgroundColor: "{colors.canvas-soft}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline}"
    borderWidth: 1px
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    minHeight: 38px
    padding: "{spacing.sm} {spacing.md}"
  filter-pill:
    backgroundColor: "{colors.canvas-card}"
    textColor: "{colors.body}"
    borderColor: "{colors.hairline}"
    borderWidth: 1px
    typography: "{typography.body-sm}"
    rounded: "{rounded.pill}"
    minHeight: 32px
    padding: "0 {spacing.md}"
  filter-pill-selected:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary}"
    borderColor: "{colors.primary}"
    borderWidth: 1px
    typography: "{typography.body-sm}"
    rounded: "{rounded.pill}"
    minHeight: 32px
    padding: "0 {spacing.md}"
  banner-draft-plan:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning}"
    borderColor: "{colors.warning}"
    borderWidth: 1px
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md} {spacing.lg}"
  gantt-bar-normal:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.xs}"
    height: 30px
  gantt-bar-locked:
    backgroundColor: "{colors.primary-dark}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.xs}"
    height: 30px
  gantt-bar-changeover:
    backgroundColor: "{colors.accent-sunset-soft}"
    textColor: "{colors.accent-sunset}"
    borderColor: "{colors.accent-sunset}"
    borderWidth: 1px
    rounded: "{rounded.xs}"
    height: 30px
  gantt-bar-alert:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    borderColor: "{colors.danger}"
    borderWidth: 1px
    rounded: "{rounded.xs}"
    height: 30px
  gantt-non-working:
    backgroundColor: "{colors.canvas-mid}"
    textColor: "{colors.body-mid}"
  badge-navy:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
  badge-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
  badge-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
  badge-sunset:
    backgroundColor: "{colors.accent-sunset-soft}"
    textColor: "{colors.accent-sunset}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
  badge-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
  badge-neutral:
    backgroundColor: "{colors.canvas-mid}"
    textColor: "{colors.body-mid}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
  divider-hairline:
    borderColor: "{colors.hairline}"
    borderWidth: 1px

---

## Overview

这是「华固 AI 智能排产工作台（V1 Demo）」的桌面端设计规范。产品参考「蓝沃 AI」清爽、去繁就简的现代 AI 工作台布局与留白节奏，采用「顶部导航多页签 + 左侧常驻 AI 助手 + 右侧主画布」三区结构，承载 6 个核心页面：智能驾驶舱、生产工单、排产计划、模拟与插单、生产执行、规则与配置。

设计核心是**简洁、舒展、可扫读**，刻意打破传统排产软件“表格挤成一团、参数密密麻麻、满屏高饱和色块”的压迫感。页面最外层使用自然浅灰 `{colors.canvas}` `#F4F5F7`，内容模块使用纯白 `{colors.canvas-card}` `#FFFFFF` 与 1px `{colors.hairline}` `#E5E7EB` 细边框，模块之间留出 `16px–20px` 灰色呼吸空间，卡片内部保留 `20px` 舒展内边距。

每个视口聚焦少量关键决策信息与一个核心主操作；完整工序链、规则命中详情、操作留痕等次级信息收进右侧滑出抽屉按需展开，不把所有数据摊平塞进主界面。

## Brand Direction

配色与质感延续 Billow 浅色模块化视觉体系，保持理性、克制、轻盈的现代软件气质：

- **品牌蓝** `{colors.brand-navy}` `#2B559A`：用于左上角品牌标识与少量品牌级元素，不作整页背景。
- **主交互深蓝** `{colors.primary}` `#35457F`：用于核心主操作按钮、当前激活状态和甘特图正常加工任务条，传达稳定与确定感。
- **留白优先的灰白基底**：用浅灰画布、纯白模块、清晰行距和克制的文字灰度区分主次，不靠阴影、渐变、纹理斜纹或花哨装饰制造层次。

所有图标使用统一线宽（1.5px）的单色线性 SVG 并本地打包；不引入重型装饰插画或外网资源。

## Colors

### Core palette

- **Primary Navy** `{colors.primary}` `#35457F`：主操作按钮、选中页签与筛选文字、甘特正常加工条、聚焦边框。
- **Primary Dark** `{colors.primary-dark}` `#2D3B70`：主按钮按下态、已开工锁定任务条。
- **Primary Soft** `{colors.primary-soft}` `#EEF1FA`：选中页签胶囊、选中筛选、选中行高亮与轻提示背景。
- **Brand Navy** `{colors.brand-navy}` `#2B559A`：品牌标识与少量品牌入口，克制使用。
- **White Module** `{colors.canvas-card}` `#FFFFFF`：顶部栏、左侧 AI 助手、业务卡片、表格容器、右侧详情抽屉与轻浮层。
- **Page Gray** `{colors.canvas}` `#F4F5F7`：右侧主画布外层底色，承担模块之间的呼吸留白。
- **Soft Gray** `{colors.canvas-soft}` `#F8F9FA`：输入框、表头、AI 气泡与次级容器底色。
- **Module Gray** `{colors.canvas-mid}` `#EEF0F3`：禁用状态、甘特非班次/保养灰带、中性徽标底色。
- **Ink** `{colors.ink}` `#202124`：主标题、关键指标数字、主字段文字。
- **Body** `{colors.body}` `#4D5158`：正文与常规表格文字。
- **Body Mid** `{colors.body-mid}` `#7B8088`：辅助说明、表头、次级标签与时间。
- **Mute** `{colors.mute}` `#A3A7AE`：占位文字、禁用态与弱化分割信息。
- **Hairline** `{colors.hairline}` `#E5E7EB`：1px 模块边框、表格分割线与网格细线。

### Semantic colors

- **Success** `{colors.success}` `#2E9B67` / `{colors.success-soft}` `#EAF7F0`：准交达成、已确认、已发布、正向状态。
- **Warning** `{colors.warning}` `#B47B36` / `{colors.warning-soft}` `#FDF4E7`：待确认门禁、人工核查项、未发布试算方案提示条。
- **Sunset Orange** `{colors.accent-sunset}` `#FF7A17` / `{colors.accent-sunset-soft}` `#FFF1E7`：换模准备段、紧急插单标识与高负荷提示，仅在必要业务节点小面积出现。
- **Danger** `{colors.danger}` `#D14D4D` / `{colors.danger-soft}` `#FDECEC`：逾期交期、门禁阻断、过载瓶颈（≥90%）与机台故障中断。
- **Breeze Blue** `{colors.accent-breeze}` `#A0C3EC`：次级数据序列、常规负荷热力底色。

### Color usage rules

1. 画面 80% 以上保持白与浅灰，深蓝只聚焦在主操作、当前选中态和正常加工甘特条上。
2. 语义色保持克制：只有真正发生换模、急单、拦截、超期或满载时才出现橙/红色，普通列表行和普通机台保持干净灰白。
3. 颜色不单独表达状态，必须搭配简短文字或图标（如 `待确认`、`已锁定`、`延期 60m`）。
4. 优先用留白、白卡和 1px hairline 建立模块边界，普通卡片不使用阴影。

## Typography

### Font family

- 中文：`PingFang SC`（苹方），回退系统无衬线字体栈：`"PingFang SC", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif`。
- 英文、数字与时间：`SF Pro` / `Helvetica Neue`：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", Arial, sans-serif`。
- 关键数字、时间刻度、负荷率与对比差值启用 `font-variant-numeric: tabular-nums` 保持对齐。
- 默认只使用 `400` 和 `500` 字重：标题、主指标、按钮和当前页签用 `500`，正文与表格用 `400`，避免整页粗体压迫感。
- 纯离线运行，严禁外链任何网络字体。

### Desktop hierarchy

| Token | Size | Weight | Line Height | Use |
|---|---:|---:|---:|---|
| `page-title` | 20px | 500 | 28px | 页面标题、抽屉标题 |
| `section-title` | 16px | 500 | 24px | 模块标题 |
| `card-title` | 15px | 500 | 22px | 卡片与子块标题 |
| `body-md` | 14px | 400 | 22px | 正文、表格主列、AI 对话 |
| `body-sm` | 13px | 400 | 20px | 筛选标签、次级说明、甘特标签 |
| `caption` | 12px | 400 | 18px | 表头、时间刻度、徽标与注释 |
| `metric-lg` | 30px | 500 | 38px | 驾驶舱 KPI 主数值 |
| `metric-md` | 22px | 500 | 28px | 对比卡核心数字 |
| `button-md` | 14px | 500 | 20px | 按钮文案 |
| `tab-label` | 14px | 500 | 20px | 顶部多页签与页内子 Tab |

## Layout

### Breathable 3-zone workbench（参考蓝沃 AI 布局与间距节奏）

- 默认视口：`1440×900`（兼容 `1280px–1920px`）。
- 顶部栏高度 `56px`；左侧 AI 助手宽度 `300px`（支持一键收起为 `48px` 窄条，浏览甘特图和热力表时可随时释放宽屏空间）。
- 右侧主画布采用舒展留白节奏：外边距 `24px`，模块之间间距 `16px`（大分区之间 `24px`），模块内部统一 `20px` 内边距。
- 列表表格行高 `48px`，甘特图行高 `52px`（任务条 `30px`，上下保留充分呼吸空间），避免文字贴边或拥挤。
- 右侧详情/溯源抽屉宽度 `400px`，按需滑出承接细节，让主画布保持干净简洁。

```text
app-shell (100vh, overflow: hidden)
├── top-header (56px, #FFFFFF, bottom hairline)
│   ├── brand + floating-menu-trigger (collapsed by default)
│   ├── multi-tab-bar (clean pill tabs)
│   └── version-badge + reset-demo
└── workspace-body (flex row, calc(100vh - 56px))
    ├── ai-sidebar (300px / 48px collapsible, #FFFFFF, right hairline)
    │   ├── pinned-status-card (only when action needed)
    │   ├── chat-stream (4-step progress / draft card / Q&A)
    │   └── quick-prompts + clean composer
    └── main-canvas (flex: 1, #F4F5F7, overflow-y: auto, padding: 24px)
        ├── [optional] draft-plan-banner
        ├── content-module (#FFFFFF + 1px #E5E7EB + 12px radius, padding: 20px)
        ├── module-gutter (16px gray)
        └── content-module (#FFFFFF + 1px #E5E7EB + 12px radius, padding: 20px)
```

### Responsive strategy

| Name | Width | Key changes |
|---|---:|---|
| Compact desktop | 1280px – 1365px | 主画布内边距收至 `20px`，左侧 AI 助手默认可收起；甘特图在容器内横向滚动 |
| Standard desktop | 1366px – 1600px | 默认 300px 左侧 AI 助手 + 24px 画布边距，双方案对比卡左右 1:1 舒展并排 |
| Wide desktop | ≥ 1601px | 甘特图与宽表按需展开更长时间窗，正文与表单区控制合理阅读宽度，不无限制拉扁 |

## Elevation & Depth

层级主要依靠浅灰画布、白色模块、留白距离与 1px 细边框形成，不使用厚重阴影。

| Level | Treatment | Use |
|---|---|---|
| Level 0 — Flat | 无阴影、无边框 | `#F4F5F7` 画布底色、非工作班次灰带 |
| Level 1 — Hairline | `1px solid #E5E7EB`，无阴影 | 顶部栏、左侧 AI 助手、白色内容模块、输入框、筛选胶囊 |
| Level 2 — Overlay | `1px solid #E5E7EB` + 轻阴影 `0 8px 24px rgba(32,33,36,0.08)` | 悬浮树形主菜单、右侧滑出抽屉、弹窗、浅色详情浮层 |

## Shapes

| Token | Value | Use |
|---|---:|---|
| `rounded.none` | 0px | 全宽顶栏、侧栏外框 |
| `rounded.xs` | 6px | 甘特任务条、热力单元格 |
| `rounded.sm` | 8px | 输入框、下拉框、提示横幅、AI 对话气泡 |
| `rounded.md` | 12px | 白色内容模块、KPI 卡片、对比方案卡、规则草稿卡 |
| `rounded.pill` | 9999px | 按钮、页签、筛选胶囊、状态徽标 |
| `rounded.full` | 9999px | 状态圆点、发送圆形按钮 |

## Components

### Buttons

- `button-primary`：`primary` `#35457F` 深蓝填充 + 白色文字 + 胶囊圆角 + `38px` 高度，用于页面唯一核心动作（「立即排产」「采纳并发布」「确认入库」）。
- `button-outline`：白底 + 1px `#35457F` 描边 + 深蓝文字，用于重要次级操作（「紧急插单」「模拟 MES 回传」）。
- `button-secondary`：白底 + 1px `#E5E7EB` 细边 + `#202124` 文字，用于辅助动作（「Excel 导出」「重置演示数据」）。
- `button-ghost`：透明底 + `#35457F` 文字，用于表格行内轻操作（「查看」「去处理」）。
- `button-disabled`：`canvas-mid` 背景 + `mute` 文字。

同一工具栏或同一卡片内**只放 1 个深蓝主按钮**，其余操作使用次级按钮或收进菜单，避免一排按钮争抢焦点。

### Cards, tables & information restraint

- `content-module`：白底、`1px #E5E7EB`、`12px` 圆角、无阴影、`20px` 内边距。
- **KPI 卡片极简结构**：仅保留「指标名 + `30px` 核心数值 + 一行简短说明」，不塞入多余装饰图表或多色图例。
- **简洁表格原则**：主表格默认只展示 **5–7 个核心列**，行高 `48px`，表头用 `canvas-soft` 浅灰底与 `12px body-mid` 文字，视觉安静清爽；完整工序链、规则命中详情与日志统一收进右侧抽屉。
- **结构化草稿卡（AI 助手内）**：白底配细边，简明列出清洗后的工单字段或规则条件/动作，底部给「确认入库」与「取消」两个清晰动作；未经确认不写库。

### Inputs & filters

- `text-input`：`canvas-soft` 背景、`1px #E5E7EB` 边框、`8px` 圆角、`38px` 高度。
- `filter-pill`：白底细边、`32px` 高度；选中态使用 `primary-soft` 浅蓝底 + `#35457F` 文字与细边。

### Gantt & heatmaps（素净扁平，去视觉噪音）

- **正常加工条**：纯色 `#35457F` + 白色单行文字，`30px` 高、`6px` 圆角（不使用杂乱斜纹纹理）。
- **已开工 / 已锁定条**：纯色 `#2D3B70` + `🔒` 图标，直观表明重排受保护。
- **换模准备段**：柔和浅橙 `#FFF1E7` + `1px #FF7A17` 边框 + 简洁时长文字（如 `换模 25m`）。
- **逾期 / 异常条**：柔和浅红 `#FDECEC` + `1px #D14D4D` 边框 + 红色文字与 `!` 标示；点击在右侧滑出浅色溯源抽屉（或轻白浮层）查看原因与处理入口，不弹沉重黑框。
- **非工作班次 / 保养带**：纯平 `#EEF0F3` 浅灰竖带。
- **设备负荷热力矩阵**：使用柔和 4 档浅底色区分负载区间（`<60%` 极浅蓝 `#EEF1FA`、`60%–80%` 浅蓝 `#A0C3EC` 柔和透明、`80%–90%` 浅橙 `#FFF1E7`、`≥90%` 浅红 `#FDECEC`），数字清晰可读，不刺眼。

### Draft plan banner

查看任意试算方案、紧急插单对比或 CTP 预估时，在主画布顶部显示一条简洁的 `banner-draft-plan` 浅琥珀横幅，清楚标示「当前为未发布试算方案」，右侧提供「采纳并发布」与「返回生效版本」。

## Signature page patterns

### 0. 全局壳层与左侧 AI 排产助手

- 顶部 `56px` 白底单行导航：左置品牌标识与默认收起的悬浮树形菜单；中部为简洁胶囊多页签；右侧仅保留「当前生效版本」轻徽标与「重置演示数据」。
- 左侧 `300px` 白色 AI 助手留足内边距（`16px–20px`）：顶部仅在存在待处理事项时展示 1–2 张简洁状态卡（如待确认工单、MES 异常）；排产执行时以轻盈的 4 步进度条呈现过程；底部为简洁快捷问法与对话框。

### 1. 智能驾驶舱

- 采用舒展的 3 层结构，模块间留足 `16px–20px` 灰距：
  1. 顶部 4 张简洁 KPI 白卡（准交率、平均产能利用率、换型占比、待确认/异常数）；
  2. 中部双栏：左栏「机台负荷概览」简洁进度条列表，右栏「风险与逾期工单」精简表（带简洁工序节点进度条）；
  3. 底部「甘特图预览」轻白卡，右上提供「进入排产计划 ↗」入口。

### 2. 生产工单

- 顶部左侧为 `全部工单 / 待确认 / 已排产` 3 个状态 Tab，右侧保持克制的动作区（`立即排产` 主按钮 + `紧急插单`、`AI 文本建单`、其余收拢或并列次级按钮）。
- 表格只展示核心字段（工单号、产品与标签、数量、约定交期、状态、操作），`待确认` 行高亮拦截原因并提供「确认放行」；点击任意行右侧滑出 `400px` 抽屉查看 7–8 道工序链与确认日志。

### 3. 排产计划

- 顶部单行工具栏整合版本下拉、子 Tab 切换（`甘特图` / `设备使用率` / `工序明细`）与「导出 Excel」；下方用整块宽敞白色模块承载主视图。
- `甘特图` 支持 `机台设备 / 工单编码` 切换，行高舒展（`52px`）；点击任意任务条右侧滑出「计划与规则溯源抽屉」，干净展示时间、换模来源与命中规则清单。

### 4. 模拟与插单

- 页内 2 个子 Tab：`紧急插单` 与 `交期预估（CTP）`。
- 顶部轻量参数栏，下方左右 1:1 舒展并排两张白色方案对比卡（`常规模式` vs `救火模式`，或 `保守预估` vs `激进预估`），每张卡仅呈现 3–4 个核心对比数字 + 受影响工单精简 Diff 表 + 底部「采纳并发布」按钮。

### 5. 生产执行

- 顶部一行简洁机台状态条 + 右侧「模拟 MES 回传」按钮；主体为宽敞的已下发任务表，清晰并列「原计划完工」与「最新预计完工」，行内提供轻量「报工 / 异常」操作；触发偏差后出现顶部提示条与「一键动态重排」。

### 6. 规则与配置

- 页内 3 个子 Tab：`专属规则库`、`排产策略`、`工厂基础数据`。
- `专属规则库` 顶部放置简洁清晰的「全局启用开关」条，下方以舒展列表展示规则名称、类别徽标、条件与动作摘要、命中次数与单条开关。
- `排产策略` 为 3 张单选策略白卡 + 6 项简洁开关列表。
- `工厂基础数据` 用二级标签切换 4 张简洁维护表，右上提供「模板下载 / Excel 导入」。

## Offline & Data Clarity Rules

- **纯离线运行**：禁止引用任何外网 CDN 字体、脚本、样式或图标库。
- **状态与时间口径清晰**：明确区分 `约定交期`、`基线计划`、`已发布计划`、`试算方案` 与 `报工后最新预测`，不混写。
- **白盒证据按需可查**：每条拦截或机台限定都能在右侧抽屉看到具体规则编号与条件，但不在主表里平铺冗长说明。
- **品牌纯净性**：统一使用「华固 AI 智能排产工作台」与「华固 AI 排产助手」，不出现任何外部竞品名称。

## Examples

### 驾驶舱 KPI 与模块留白

`#F4F5F7` 浅灰画布四周留出 `24px` 边距，4 张纯白 KPI 卡片间距 `16px`、内边距 `20px`，仅呈现指标标题、`30px` 数字与一行副说明，画面通透不拥挤。

### 舒展甘特图与右侧溯源抽屉

白色模块内每台机台占 `52px` 舒展行高，纯色深蓝 `#35457F` 任务条与浅橙换模段平铺对齐；点击任务条后右侧滑出 `400px` 白色抽屉展示工时与命中规则，主视图始终保持干净。

### 双模式对比与规则草稿卡

「模拟与插单」左右两张纯白对比卡留白充足，只突出交付日、受影响单数、换模增量与受影响工单 Diff；左侧 AI 助手内的口述规则草稿卡以干净白卡呈现条件、动作与「确认入库」按钮。

## Do's and Don'ts

### Do

- 保持充分的模块间距（`16px–20px`）、画布边距（`24px`）与卡片内边距（`20px`），让界面像现代 AI 工作台一样舒展易读。
- 以白卡 + 1px `#E5E7EB` 细线 + `#F4F5F7` 浅灰底色构建清晰层级，克制使用 `#35457F` 深蓝。
- 主列表与主画布只放关键决策字段，把完整工序链、规则详情和日志收进右侧抽屉。
- 使用 `PingFang SC` + `SF Pro / Helvetica Neue` 与 `400 / 500` 字重，数字对齐使用 `tabular-nums`。
- 试算方案与正式计划之间始终用顶部提示横幅清晰隔离。

### Don't

- 不要做成传统 ERP/APS 式的高密度拥挤界面，不要把十几列字段、一堆小徽标和多套迷你图表硬塞在一屏里。
- 不要在甘特条上叠杂乱斜纹纹理，不要弹出沉重黑色悬浮大框破坏浅色统一感。
- 不要使用厚重投影、大面积渐变或五颜六色的工段标签制造视觉噪音。
- 不要在同一工具栏里并排放置多个同等权重的深蓝实心主按钮。
- 不要引入外网 CDN 资源，也不要绕过人工确认由 AI 直接改写正式规则或排程。
