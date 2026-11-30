# 记忆条目：列表密度与详情

## Status

accepted

## Problem

两种密度的列表都带有回跳和快照操作，简约视图仍占据过多空间；纯标注在详细列表里还显示一行占位文字。打开单条条目应当与批量选择分开。

## Scope

仅改「记忆」条目、同一详情层里的快照，以及直接受影响的浏览器、原生脚本和文档。不改工具栏、挑书、查询、过滤、排序、阅读工作区、Anchor、快照安全、权限和持久化，也不新增组件依赖。

## Architecture Impact

none

## Acceptance Criteria

- 简约条目只显示书名和一段命中摘要；详细显示原文、实际笔记／回复和可用的作者、时间，不给纯标注造正文。
- 普通浏览时，点击、触摸和键盘都能打开同一个条目详情。关闭时保留列表位置、查询、筛选和条目焦点。选择时整条只改变勾选；复制与搜索输入法不变。
- 详情的原文可用时回到对应 Edition 和精确原锚；无书时仅呈现引文，不能打开其他书。原锚不可定位时明确反馈失败，不把第一页当成成功回跳。
- 历史快照通过详情的「更多操作」进入；已有书和缺书都可回看，支持返回详情再回列表，迟到响应不能替换当前快照。

## Files And Steps

复用 `MemoryView.svelte` 的点击开书与快照加载边界，以同一个 Bits UI 对话框承载详情和快照；保留实际来源可见性与原生返回断言。阅读工作区 PR #43 保持独立。

## Checks

Svelte 类型检查、一次生产前端构建、原有 `--memory` 专项和直接相关正反例，检查 320、390 和宽屏的实际渲染。父任务用同一 Linux 候选验证 memory、source-return，并将 PCT-AL10 合并到约定的一次试装。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要扩大范围、启动共享桌面、安装真机或外部写入时交回父任务。

## Rollback

回退本切片提交；无需迁移或恢复产品数据。

## Approval

本轮按已批准的「记忆」页条目切片在 `feat/memory-entry-details` 实现。本地提交；父任务负责独立审查和原生验收。

## Result

- **首轮实现：** 普通行是可用指针和键盘触发的原生按钮，选择行是整行可点的原生复选框。简约移除时间与独立操作；详细只呈现真实正文与元信息。共用一个详情层和返回层级，延续原快照隔离和请求世代。
- **定向复验：** 第一轮快照隔离断言误把 Shadow Root 的外层容器当成实际宿主；对照渲染结构修正断言后，复用同一生产构建通过 `--memory`。覆盖 320、390、1440 CSS px、查询与滚动回焦、选择复制和 Android mock IME、缺书同名异版、快照乱序和归档图片、精确可见原文与不可定位时的反馈。

## Review

父任务接续 GitHub Codex 审查。

## Evidence And Residual Risks

- 本机收据与实际截图保存在 `artifacts/local/memory-entry-details/`。Svelte 类型检查、生产前端构建、Chromium `--memory`、Linux 源文探针正反例与记忆原生脚本预检通过。
- Linux WebKitGTK 隔离窗口复用 `c035fe7d` 的同一个候选。`reader:verify -- memory --application "$app"` 验详情、缺书快照、回焦和返回结果；`source-return` 验 360／1000／1600 CSS px 的原文可见、同章错页反例及 AppLog 隐私。两项均通过。本机收据保存在 `artifacts/local/memory-entry-details/native/`。PCT-AL10 留到统一试装。
- 「有效偏移但原文已不匹配」是 Reader 既有的定位判据缺口，另立切片处理；本次原锚失败反例覆盖不存在的章节，不修改 Reader 或 Anchor。
