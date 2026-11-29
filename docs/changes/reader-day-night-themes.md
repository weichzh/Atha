# 阅读器的日间与夜间默认主题

## Status

accepted

## Problem

阅读器只能保存一个主题，快捷日夜切换会写回固定的浅色或深色，让暖纸等偏好丢失；夜间也没有第二种色调。

## Scope

在书内「样式设置 → 默认」独立选择日间、夜间默认，并区分默认配色与当前用色。跟随系统、快捷切换和重开均读取保存的配色。加一套暖暗夜间色调；不改变应用壳主题、亮度、高亮配色设置、本书 CSS 或排版面板的布局契约。

## Architecture Impact

present

- Design purpose: 用可选字段扩展现有全书阅读偏好；旧显式主题、系统明暗、历史快照与备份保留各自原义。
- Drivers / quality scenarios: 首帧与正文一致，非当前配色修改不重排，正文主题变化保留 Locator。
- Modules / Interfaces / Seams / Adapters: 阅读 Preferences、WebView 预置与书源色彩条件、阅读壳和既有 BrowserState。
- Candidate and tradeoffs: 复用现有明暗分类和语义 token；暖暗是暗色配色，不另建主题引擎或迁移数据。
- Evidence / ADR / review trigger: 验证旧偏好与备份、颜色、系统变化、Locator；若涉及 Schema 或快照契约变更，止步复查。

## Acceptance Criteria

- 可分别保存日间和夜间；修改默认不覆盖当前显式用色，失败可重试，取消不会写入。
- 跟随系统、快捷切换、重开均正确；无新字段的旧设置有效。亮度、标注、对话、书源明暗样式、进度及应用壳保持各自行为。
- 手机操作区至少 44 CSS px，状态不用描边表示；保留 #41 定高「默认／本书／CSS」面板。

## Files And Steps

关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)。从 `beb85cc3` 独立实施；只读检查 #41、#37、#42 的交叉点，不引入这三个分支的代码。

## Checks

定向用例、类型检查、复用生产构建的 Chromium 专项和实际基底文档门。Linux 真壳验收交父任务，设备不在本轮执行。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `2`
- Unchanged-delta limit: `1`
- Human stop: 下一步须使用共享桌面、设备或扩大授权范围时交回。

## Rollback

无 schema 迁移。还未保存新字段或暖暗快照的库可直接回退代码；如果必须退到旧客户端，从变更前的备份恢复数据。旧客户端不识别新偏好字段与暖暗快照枚举。

## Approval

用户批准：「阅读样式中，主题要能设置白天和夜间的默认主题」。实现由子任务在共享检出短期分支独占提交，父任务负责真壳检查与提审。

## Result

| Iteration | Review findings                                                 | Repair                                                                                    | Validation cases                                                      | Remaining delta                   | Evidence level                         | Stop reason              |
| --------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------- | -------------------------------------- | ------------------------ |
| 1         | 主线备份校验拒绝日夜字段；书内只有一个写入项。                  | 扩展可选偏好并复用明暗分类，分开当前色调与两个默认项。                                    | 旧记录、备份恢复、明暗资源、系统切换、非生效默认零重排和 Locator。    | 交叉分支定高面板与快照实图。      | 单测、Rust 备份往返、Chromium。        | 进入候选实图与交叉检查。 |
| 2         | 与 #41 CSS 和菜单交叉；暖暗对话在 1320px 有两个工作区关闭按钮。 | 以 #41 面板为外框试合，把主题控件放进「默认」的整行；浏览器验证只操作线程自身的关闭按钮。 | 360px 真实色面、按钮 ≥44 CSS px、三态等高；暖暗标注像素、对话、快照。 | 父任务运行 Linux 真壳及独立审查。 | Chromium 149.0.7827.55、类型和文档门。 | 交回共享检出。           |

## Review

父任务负责独立提审。

## Evidence And Residual Risks

- 红例：主线 `library.test.ts` 定向测试在新字段处报 `invalid-browser-state`；本分支同案通过。四个旧主题按原文件恢复，保存失败回到原色，关闭不写入。Rust `local_data` 同一 EPUB 备份保存并复原旧与暖暗快照、资源、Anchor 和 BrowserState。
- 同一生产构建复用给 `reader-themes.browser.mjs`、`reader-chrome.browser.mjs`、`reader-annotation.browser.mjs`、`reader-svg-color-scheme.browser.mjs` 和 `reader-first-open.browser.mjs`。已查看窄屏正文、设置与桌面暖暗对话；证据位于 `artifacts/local/audits/reader-day-night-themes/` 和 `artifacts/local/reader-annotation/`。Vite 开发服务未通过书页计算样式断言，合成检查采用实际生产 CSS 资产；两个不同候选各用一次有效构建，不为每个断言重建。
- `git merge-tree` 对 #41（`aa0901bb`）、#37（`43c0ae82`）、#42（`1bb35ce2`）均有交叉，用未改分支的导出树解决 #41 面板和极简菜单交叉，`--fixed-panel` 在真实 Chromium 验证「默认／本书／CSS」等高。合入时保留 #41 的把手、滚动、两项极简菜单和测试标签；#37 的排版写入须保留两个日夜字段，`ReaderTypography` 仅包含排版项；#42 亮度快路径与本切片的非生效配色快路径并存。
- Linux WebKitGTK / Wayland 的 `themes` 专项通过：360 CSS px 保存暖纸与暖暗默认，当前浅白保持不变；快捷切换显示实际颜色，刷新后读回暖暗，再切回暖纸。首次请求 360×780 被既有候选尺寸白名单拒绝；改用已支持的 360×760，同一候选包复跑成功，无需重编或放宽白名单。收据在 `artifacts/local/audits/reader-day-night-themes/native/`；Windows 与 PCT-AL10 未检。
- Linux 候选中的独立内核夹具须一并装入共享主题模块，和 Windows 兼容宿主的入口一致。生成后的脚本通过语法检查，在旧偏好控制器之前能正确解析暖暗夜间默认。
