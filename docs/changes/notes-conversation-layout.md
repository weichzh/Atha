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
- 360px 可实际输入、发送与返回；1000px 长消息和长稿不遮挡发送；1440px 正文与对话并排。输入法保护与工具展开、收起保持原行为。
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

待实施。

## Review

独立审查随候选交接。

## Evidence And Residual Risks

Windows WebView2 与 Android 系统 WebView 分开验收。
