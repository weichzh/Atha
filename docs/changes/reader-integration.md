# 整合阅读界面与本地可靠性修复

## Status

implemented

## Problem

两套界面候选共改 15 个文件，覆盖备份、导航与笔记等相同交互。需要一套可继续开发的界面，并保留已验收的阅读可靠性修复。

## Scope

在本地整合分支上保留第一批 eb5d7ccd，采用 01c6aeb3 的 Material 默认组件、经典导航和外观偏好，从 9c1a0c3c 选取未覆盖的自适应与开发环境修复。两个原工作树独立保留。

## Architecture Impact

present

- Design purpose: 同一应用与数据路径支持宽窄窗口。
- Drivers / quality scenarios: 原文选区、设置、书架、记忆导航、返回和焦点在 Linux 上可操作。
- Modules / Interfaces / Seams / Adapters: 应用壳与 Material 组件，沿用原候选的固定依赖和许可证；阅读内核接口不变。
- Candidate and tradeoffs: 复用既有导航偏好，避免组合两套覆盖同一操作的控件。
- Evidence / ADR / review trigger: 对照原生专项与既有候选，变更渲染路径或数据契约前复查。

## Acceptance Criteria

- [x] 原文回跳、位置排序、高亮、重叠选择及备份反馈保持可用。
- [x] 实际操作主导航切换及重启、目录、设置和书架；宽窄屏无操作遮挡。

## Files And Steps

1. 先整合 Material 与可靠性修复，选择性复用自适应布局与开发模式样式加载。
2. 同步专项脚本和事实文档，按场景复核原生交互。

## Checks

Svelte、生产前端构建、Linux Tauri 定向场景、工作流门。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `6`
- Unchanged-delta limit: `2`
- Human stop: 需要外发、设备或私人书库时单独确认。

## Rollback

回退整合分支上对应阶段的提交，原候选仍保留。

## Approval

用户同意暂缓外发，保留原分支，以第一批和 Material 形成本地整合分支，按原评估的前四阶段串行实施并做只读独立审查。后续各阶段按变更协议分别记录。

## Result

- iteration 1；review findings：记忆弹窗和设置专项沿用旧控件选择器。repair：按真实对话框、Material 分组及菜单定位；validation cases：Linux 原生 memory-scale、source-return；remaining_delta：窄屏多选校验；evidence level：WebKitGTK；stop reason：继续修复。
- iteration 2；review findings：书架操作栏可换行，库按钮触摸区超出可视边框。repair：检查每项文字和图标、点击中心、两两不重叠及视口边界；validation cases：settings、workspace，360、600、1000、1280、1600 CSS px；remaining_delta：无；evidence level：Linux Tauri；stop reason：通过。
- iteration 3；review findings：关闭后的弹窗、选区安全区、挑书列表收缩；repair：只拦截可见弹层，选区换行、挑书允许滚动，补齐上下文菜单归属及侧栏安全区；validation cases：translation 和 memory 使用实际控件、排序与焦点，校正 PageDown 键值；remaining_delta：无；evidence level：Linux Tauri，212 px 可用宽度、844 × 300 矮窗口；stop reason：通过。
- iteration 4；review findings：PCT-AL10 展开豆包键盘时，笔记标题和操作栏与状态栏重叠；repair：两种窄屏面板共用阅读器安全区，限制可用高度；validation cases：WebKitGTK 360 × 507 和 360 × 770、PCT-AL10 公开样书输入与检索、返回与关闭；remaining_delta：遮挡已消除；evidence level：Android 10 真机、Linux WebKitGTK；stop reason：通过。

## Review

独立只读审查的三项 blocking 及两项 non-blocking 均已处理。翻译弹窗关闭后实际翻页、五个选区操作可点击、矮窗口选择书籍均通过。安全区修复经独立只读审查，无阻塞项。

## Evidence And Residual Risks

Svelte 检查、生产前端和 Linux 调试包构建通过。隔离 Xvfb 关闭后重新启动应用，经典导航恢复；原生文件选择框验证缺源提示、取消、重新导入与 ZIP 可读性。记录见 `artifacts/local/reader-integration/`。Windows 未实测。

PCT-AL10（华为 WebView 114、豆包输入法）在用户授权下同签名覆盖安装 f025a92f，沿用公开样书复测。键盘展开时，笔记列表和对话的操作栏均位于状态栏下方，输入框和发送按钮位于键盘上方。实际点击返回和关闭后恢复原页。记录见 `artifacts/local/audits/pct-6e640e98-76ungGaP/验收记录.md`。
