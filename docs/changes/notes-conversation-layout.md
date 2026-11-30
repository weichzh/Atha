# 书内笔记对话：时间线与输入区

## Status

accepted

## Problem

原文起点、个人消息与回复关系应像读一段聊天，而不是浏览一叠记录卡。长正文和长草稿应各自滚动，不挤走发送入口。

## Scope

仅调整线程内的原文、消息、时间、回复预览和既有编辑器的布局。保留 A/B/C、目录与列表状态、阅读位置，及消息删除、编辑、回复、引用、修订、快照、草稿和错误反馈。#43 的原文回跳与快照菜单、#48 的书内搜索与旧消息回焦分别由原分支交付，本片不重复实现。不改变消息数据、权限、网络、翻译或高亮。

## Architecture Impact

none

## Acceptance Criteria

- 根原文在流内起始，个人短消息宽度随内容，长笔记可读。时间和编辑标记不与操作争抢；焦点用底色或字形，不新增视觉框线或虚构身份。
- 360 CSS px 可实际输入、发送与返回；1000 CSS px 长消息不遮挡发送；1440 CSS px 正文与对话并排。输入法保护与工具展开、收起保持原行为。
- 合成候选保留 #43 点原文与快照菜单、#48 搜索结果跳转、旧回复回焦及返回结果；覆盖草稿保留和失败路径。

## Files And Steps

从 `origin/main` 独立分支调整 NotesWorkspace 的呈现槽与 MessageComposer，复用既有验证入口。[Issue #1](https://github.com/weichzh/Atha/issues/1)；只读组合 [#43](https://github.com/weichzh/Atha/pull/43)（`9f7af4a1`）和 [#48](https://github.com/weichzh/Atha/pull/48)（`ca3da920`）。

## Checks

同一生产前端产物复用 conversation/workspace 与书内搜索定向夹具；Linux 候选通过作用域单一的 `source-return` 场景验证。保留前后视图和环境信息。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `2`
- Unchanged-delta limit: `1`
- Human stop: 需要用户决定、外部批准或真实目标操作时停止。
- Per-iteration receipt: 记入 Result 与 Evidence And Residual Risks。

## Rollback

撤回本片提交，不转换数据，也不回退 #43 或 #48。

## Approval

用户批准对话按聊天界面呈现；本片只实施时间线与输入区，沿用现有应用行为与返回路径。

## Result

1. 基底在 1000 CSS px 的深色窗口发送单行回复：气泡高 69.1 CSS px，超出一行正文和静态时刻所需的 52 CSS px。把操作按钮移出气泡后，通过同一断言。长笔记仍逐行排版，长草稿独立滚动；底部随时可发送。时间线以发送日分组，气泡显示发送时刻；修订时间保留在编辑提示和修订历史。超出 Web 日期范围的旧记录仍显示正文。
2. 合成候选保留 #43 的引文按钮、快照菜单和原草稿，也保留 #48 的真实根引文／消息命中及结果回焦。两支原有交叉涉及 `NotesWorkspace`、`ReaderView` 和 Linux 场景的收据汇总；加入本片时，对话节点保留搜索标记，以色面代替命中描边。Chromium 从根引文搜索命中进入原文，重开恢复原草稿，Escape 返回原搜索结果焦点。Linux WebKitGTK 另在 360、1000、1600 CSS px 验证原文确实可见；1000 CSS px 的长单段之后仍能发送，早期回复搜中后滚到并聚焦对应气泡，返回恢复结果焦点。

## Review

实施与本机验证完成；独立审查随候选交接，状态保留 `accepted`。

## Evidence And Residual Risks

- `artifacts/local/notes-conversation-layout/`：基底反例及截图、合成 Git 提交、浏览器专项、候选路径和 `source-return.json`。Chromium 验证 360 CSS px 触屏换行、发送、Back 和列表滚动恢复；1000 CSS px 深色长笔记与 1440 CSS px 三栏实图已查看。定向夹具另覆盖 IME 组合、编辑器展开收起、提交失败保留并可重试、读回失败、回复定位、引用、修订历史与删除。
- Linux 使用独立 Xvfb/Openbox 的 Tauri WebKitGTK，未使用日常桌面。合成色面修正后，首次回到书架准备下一视口时夹具未显示书卡；复用同一候选串行复跑成功，未重建或放宽断言。
- Windows WebView2 与 Android 系统 WebView 的设备输入法分开验收。
