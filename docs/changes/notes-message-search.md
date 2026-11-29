# 从书内搜索直接找到笔记和回复

## Status

accepted

## Problem

笔记列表只过滤原文、根笔记和最新回应。较早的回复不可搜索；即使搜索结果来自正文，也只能进入对话开头。

## Scope

只改书内笔记搜索、命中后的对话定位与所需的只读查询。空查询保留根笔记列表和章节范围。保持原文回看、历史快照和未发草稿行为；不改消息气泡、编辑器或资料库记忆。

关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)，该 Issue 继续跟踪多端验收。

## Approval

用户批准：“笔记界面优化。搜索笔记就跟搜聊天记录一样设计。”

## Architecture Impact

present

笔记工作区在同一 Edition 和所选章节内检索实际命中的当前消息正文和根引文。复用 MessageClient、现有阅读路由权限、SQLite FTS5 和短词 LIKE，不修改 schema、索引写入或旧调用。对旧结果在前端去重会先耗尽 200 条上限，既漏掉正文也无从保证来源；因此仅为新调用增加可选匹配目标，并在截取前排除无效上下文。结果带当前修订或原文身份，打开时用同一只读边界核对。通过 SQLite 回归和公开夹具的窄／宽浏览器回归验证；只有需要改变索引写入或跨书语义时再复查设计。

## Acceptance Criteria

- 非空时逐条显示匹配片段、章名、类型和时间；根引文只命中一次，旧回复与当前正文均可找到。
- 打开结果时只进入实际对话并将焦点落到命中的消息或根引文。改变搜索条件不切换当前对话；返回保留查询、章节和结果滚动位置。
- 迟到响应不可覆盖新查询，已删或已修订的命中不会打开别的消息；输入法确认和键盘操作不发送消息。
- 同一公开夹具在基底找不到较早回复，候选能定位且其气泡在可视范围内；确认 #43、#46、#47 的交叉。

## Files And Steps

先用独立测试复现，再接通 SQLite、阅读路由、两种客户端 Adapter 与笔记工作区；最后更新领域与查询文档。回退整个变更即可，不需要数据库回滚。

## Checks

```bash
cargo test --locked -p atha-backend --test message_reading book_note_search_returns_exact_current_targets_before_the_limit -- --exact
mise exec -- bash -c 'cd reader/app && pnpm check && pnpm build && node tests/notes-message-search.browser.mjs'
cargo check --locked -p atha-reader-app --lib
bash scripts/check-workflow.sh --base origin/main
```

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要 Linux 真壳或独立审查时交父任务，不触碰共享桌面或设备。

## Result

基底 `beb85cc3` 的生产构建使用仓库自带 demo 书及消息夹具。输入「朱砂边注」时，旧 UI 显示「还没有笔记或标注」；独立搜索专项以未找到结果失败。候选用同一书和消息查得那条较早的回复：宽屏键盘打开，窄屏加长时间线后触摸打开，两边都断言实际气泡得到焦点且完全可见，窄屏同时断言线程实际滚动。

| iteration | review findings                            | repair                                         | validation cases                                                               | remaining_delta          | evidence level                    | stop reason    |
| --------- | ------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------ | --------------------------------- | -------------- |
| 1         | 基底遗漏早期回复，只按根列表筛选           | 使用 SQLite 的按列命中目标和按身份导航         | 公开夹具红测；SQLite 验两种匹配、墓碑、修订、Edition／章节及限额前去除重复引文 | 章节菜单可点、窄宽画面   | 生产资源的 Chromium、SQLite       | 修复后验证界面 |
| 2         | 章节菜单被工作区遮挡；窄栏结果的元信息被裁 | 让原章节菜单浮到工作区上层，限制结果行内部列宽 | 窄宽实际画面；章节筛选、真实焦点和滚动、查询乱序、输入法、Back、过期修订和删除 | 原生、独立审查、合入 #43 | Chromium、Svelte、Tauri 编译      | 交父任务       |
| 3         | 根列表截断后仍拒绝有效命中；回焦票据未消费 | 从当前对话验证和打开命中；返回只归还一次焦点   | 列表外命中在旧版被拒、修后精确定位；返回列表后手动滚动和 Shift+Tab 不夺焦      | PCT-AL10、合入 #43       | Chromium、Svelte、Linux WebKitGTK | 交 Codex 复审  |

## Review

[PR #48](https://github.com/weichzh/Atha/pull/48) 的 Codex 审查发现两项问题，已在第 3 轮修复。根列表的 1,000 条上限不变；打开命中仍核对 Edition、对话、章节、根记录和当前修订。回到相同查询时消费回焦记录，不干预用户接下来的滚动和按键。保留 `accepted` 直到后续验收。

## Evidence And Residual Risks

本机证据见 `artifacts/local/notes-message-search/`，包括基底红测、窄宽截图、搜索专项和 SQLite 日志。浏览器覆盖演示 Adapter，并用只读 IPC 夹具控制迟到响应。

Linux WebKitGTK 用产品代码 `9979584b` 在公开 EPUB 的 `source-return` 场景通过原有回跳，并在 1000 CSS px 复验笔记搜索：用实际消息 IPC 保存早先的「朱砂边注」和后续回复，搜索只返回该消息，打开后焦点与可视区域都落在对应气泡；Escape 返回保留查询和结果焦点。收据见 `artifacts/local/notes-message-search/native/source-return.json`；PCT-AL10 留到统一试装。

第 3 轮沿用同一 Linux 专项，WebKitGTK 真壳中的回复定位、返回焦点及 AppLog 隐私通过；收据见 `artifacts/local/notes-message-search/review-repair/source-return.json`。首次强制 X11 时，窗口缩放使 360 CSS px 的预检只得到 288 px；保留候选改用项目原有的 Wayland 路径通过，无需重编。根列表外命中由 Chromium 的分离索引夹具覆盖。

对当前分支逐项试合：#46 `108a2379` 与 #47 `d2b93181` 各自无冲突；#43 `9f7af4a1` 有两处实际交叉。保留 #43 的 `saved-quote`、引文点击、快照菜单与 `reading-source`，在已保存引文外层加本次 source 命中的属性和 `tabindex="-1"`；返回分支保留 #43 的 `notesVisible`，线程关闭条件用 `isCompact || notesSearchThread` 回列表。组合后复跑按关键词命中的根引文、回原文、重新打开笔记及草稿恢复。
