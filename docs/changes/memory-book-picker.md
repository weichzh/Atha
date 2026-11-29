# 记忆筛选：挑书

## Status

accepted

## Problem

从记忆找某一本书时，常驻「最近翻阅」只能打开几本最近的书，不能缩小记忆搜索范围，也找不到未读书。

## Scope

筛选旁新增「挑书」，用现有弹层承载书名／作者检索和书架排序，默认按最近阅读排列，未读书仍可选。移除记忆页的「最近翻阅」。按 Edition 选择一本书或全部；取消不改查询，确认只改书籍范围。此次不改记忆标题、结果排序、类别定义、条目、历史快照、原文定位或书架行为。

## Architecture Impact

present

- Design purpose: 把书籍范围作为记忆查询的可选参数，在结果截取前按 Edition 应用。
- Drivers / quality scenarios: 同名异版与缺书历史不得串版；超过 200 条的跨书结果不能截掉所选版本的命中。
- Modules / Interfaces / Seams / Adapters: MemoryView、书架排序、只读阅读记忆 command / demo adapter 和 MessageStore；不新增存储、权限或依赖。
- Candidate and tradeoffs: 用 SQLite 条件限定现有查询，保留旧 Rust 入口。前端对已截断的结果再次筛选无法保证可见结果完整。
- Evidence / ADR / review trigger: 用公开 Rust 入口与 UI 往返验收；若以后改变跨库查询或数据身份，再复查边界。

## Acceptance Criteria

- 320、390 和宽屏的入口可发现；抽屉支持点击、键盘、Back 和关闭后回焦，不用框线标状态。
- 可找未读书及最近十多本以外的书；书名、作者、进度、添加时间沿用书架排序，收藏不是挑书排序。
- 保留正文查询、类别、结果排序与回跳后的范围。全选仅作用于当前结果，迟到请求不得覆盖当前结果。
- 同名缺书历史在全部范围仍可读，失效登记不得误选其他版本。

## Files And Steps

基底 `beb85cc3`，关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)，独立于 #44、#45、#46 和 #39。实现可选查询范围、抽屉与回归；不把其他分支带入此候选。

## Checks

公开 Rust 接口测试；Svelte 与生产构建；Chromium `--memory` 的实际开合、筛选、原文返回及截图；Linux `memory` 专项脚本。原生候选由父任务运行。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要改变已批准交互、操作共享桌面或真实设备时停在现有候选。

## Approval

用户：「最近翻阅不必要，你在筛选那里放个图标，点进去开始挑书不就行了，做成下拉抽屉形式，在里面进行找书，用上书架里的排序方式再加上最近阅读。」

## Rollback

回退本切片恢复原记忆界面和查询参数；没有数据迁移。

## Result

- **第 1 轮：** Chromium 启动暴露 Bits UI 绑定引用不能用 `undefined`，已改用组件约定的 `null`；剪贴板的独立往返夹具改走真实原文入口，退出前关闭对话工作区。
- **本机结果：** 定向 Rust 查询与公开种子、书架排序 Node 测试、Svelte 检查、生产构建、Tauri 库类型检查、Chromium `--memory` 和工作流门通过。检查 320、390、1440 CSS px 的实际画面：窄屏下拉、宽屏对话框。Chromium 验证取消、Escape、Back、触屏、键盘、回焦、重登记拒绝、限额外书目、同名版本、旧请求隔离和原文返回。
- **第 2 轮：** Linux 真壳暴露专项脚本仍只等一本书，以及点确认后抢在抽屉退场前操作。脚本按两本公开夹具等待，确认关层和回焦后再进入下一步；复用 `a8fda7ba` 原生候选通过。进入提审，PCT-AL10 留到统一试装。

### 组合要保留什么

以三项 PR 的当前 head 逐对执行 Git `merge-tree`，未改分支或工作树。三对均有文本冲突；未验收组合后的运行结果。

| 候选           | 合并时保留                                                                                                                                                                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #44 `44e22152` | 保留条目详情、更多菜单、历史快照返回和焦点恢复；先处理挑书的 Back，再按 #44 处理条目层级。离开记忆时同时关挑书和详情。原生专项先在全部范围验缺书详情和历史快照，再限定 Edition、从可跳转详情回原文，返回后验证范围，切回全部验两条。Chromium 保留 #44 的详情与可见原文断言；删除它仍引用的「最近翻阅」用例。 |
| #46 `108a2379` | 将 `source_projection` 放进 `reading_memory_search_scoped`；同时保留原文的根 Anchor / 引文列 / 空正文投影与 `c.edition_id` 条件，两者都在 200 上限前。保留四类及各自断言，原生收据并列记录原文语义和挑书；在 320 CSS px 复核四类、挑书和结果排序都可操作。                                                   |
| #39 `3a0f46a1` | `shelfSorts = bookSorts`；保留 `shelfRanges` 及收藏范围，删除 `favorite` 排序分支，保留挑书的 `lastRead` 排序。在记忆浏览器夹具按 #39 的新两行书架工具栏校验，不要求书架可视标题或旧工具槽坐标。                                                                                                             |

## Review

父任务提交后用 GitHub Codex 独立审查。

## Evidence And Residual Risks

本机日志与试合输出：`artifacts/local/memory-book-picker/`；交互截图：`artifacts/local/memory-page-selection-search/{320,390,1440}-book-picker.png`。

Linux WebKitGTK 在 360／1000 CSS px 通过 `reader:verify -- memory --application "$app"`：未读书可选、书名双向排序和按作者搜索，取消与确认均回焦，按 Edition 从同名缺书记录中筛出在架版本，回跳原文后保留范围与搜索，恢复全部后再次显示历史记录。快照和 AppLog 隐私检查也通过。收据见 `artifacts/local/memory-book-picker/native/memory.json`；PCT-AL10 留待统一试装。
