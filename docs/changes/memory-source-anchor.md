# 从记忆精确回到原文

## Status

accepted

## Problem

“记忆 → 跳回原书”只确认当前 Locator 的 UTF-16 坐标可导航。偏移即使落在无关正文上，也会打开原线程并保存错误进度。

## Scope

只改生产 ReaderEngine 的初始原文回跳、直接所需的导航接线与回归。保留普通导航和进度恢复的回落、原有记忆返回路径与书内笔记交互。不得跨 Edition 或跨章节搜索，也不写回 SourceAnchor、不修改 SourceSnapshot 或存储 schema。

## Architecture Impact

none

## Acceptance Criteria

- 核对当前 Edition、Conversation、根 Message 与同章原文范围；准确偏移优先，即使原文在同章重复。
- 偏移不再匹配时只采用同章唯一原文，跳转后的正文 Range 可见；同书另一章的有效锚点仍可回跳。
- 原文缺失、歧义或无可定位正文时不打开线程，不保存回落位置。显示既有提示，返回记忆后仍能查看快照。

## Files And Steps

生产 ReaderEngine 与必要的 Navigation 接线。沿用 [Issue #1](https://github.com/weichzh/Atha/issues/1) 的阅读闭环；Linux 原生正常回跳继续使用公开 EPUB 的 `source-return` 场景。

## Checks

构建生产前端后运行 `node reader/app/tests/reader-source-return.browser.mjs`；可传场景名缩小范围。测试复用原生 `source-return` 的原创 EPUB，断言指定正文 Range 可见、失败前后保存进度与返回状态。另运行 `node reader/app/tests/reader-app.browser.mjs --memory`、`mise run reader:check -- interaction` 及候选工作流门。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `2`
- Human stop: 需要改变数据或界面契约时停止；Linux 原生验收、外部提审和设备操作交父任务。

## Rollback

回退本分支修复提交即可，不迁移数据。

## Approval

按已批准的 Atha Goal 独立交付精确回跳切片。

## Result

- Iteration: 1。
- Review findings: 基底 `beb85cc3` 的 Chromium 红测中，同章唯一旧偏移打开线程但真实 Range 不在视口；错偏移下的重复、缺失以及隐藏文本也都打开了线程。带 XHTML CR 的富文本未画出原文；准确重复区间与正常跨章已通过。
- Repair: 用准确区间或同章唯一文本解析实际 DOM Range，确认有可见文字才打开线程。跨章失败不激活缺失或歧义的目标章；不提交回落进度。复用 HTML 片段解析确认 CR/LF 的捕获表示差异。
- Validation cases: 生产构建 Chromium 七场景通过；验到指定原文 Range、结束页身份、拒绝后原进度及书架阅读事实、返回原查询并查看快照。既有 `--memory`、互动 Node 单测和 Svelte 类型检查通过。
- Remaining delta: GitHub 独立审查和 Linux WebKitGTK 候选验收。
- Evidence level: 本地生产构建 + 隔离无头 Chromium；消息来自浏览器 adapter。
- Stop reason: 候选交父任务实施原生验收和提审。

## Review

待父任务提交独立审查。

## Evidence And Residual Risks

本地红绿输出在 `artifacts/local/memory-source-anchor/`。Chromium 路由供应 EPUB 内的原创 XHTML 与插图，使用生产 Loader/ReaderEngine；七个错锚、精确匹配及跨章场景均为浏览器 adapter 证据。Linux WebKitGTK 使用 `a3063ab4` 同源候选，在 360／1000／1600 CSS px 通过 `source-return`：真实导入与 SQLite、正常原文回跳、同章错页反例和 AppLog 隐私。收据在 `artifacts/local/memory-source-anchor/native/source-return.json`；PCT-AL10 统一试装。
