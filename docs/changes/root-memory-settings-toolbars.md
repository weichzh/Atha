# 记忆与设置根页去掉重复标题

## Status

accepted

## Problem

底部或侧边导航已经命名「记忆」「设置」，根页再显示同名标题会占用一行。记忆搜索独占一行，与书架的两行工具布局不一致。

## Scope

保留辅助技术可读的根页标题；记忆首行放搜索、视图和选择，第二行放类别、挑书和当前结果排序。沿用书架的低对比度色面、图标和行高，不用横线或状态描边。设置只移除根页可见标题，保留搜索和内页。书架已经移除根标题（#39），本次不改书架、阅读页或后端。

## Architecture Impact

none

## Acceptance Criteria

- 320、360 CSS px 和桌面上，常态记忆工具区只有两行；四项类别、挑书和排序不横滚、不被裁掉，触控区至少 44 CSS px。
- 保留选择、清空、键盘、Back、输入法、安全区、挑书范围及历史快照；短查询原有排序限制不变。合成 #44 和 #46 后，条目详简仍按原设计呈现，原文与 Edition 限定均在 200 条上限前。
- 设置根不重复导航名；设置搜索、表单、返回及内页具体标题仍可用。合成 #37 验证「全书默认排版」和旧亮度合法值。

## Files And Steps

以 #47 `d2b93181` 为依赖基底，修改 MemoryView 和 AppSettingsView，补定向浏览器回归。另用本地合成检查 #39、#44、#46、#37；不移动这些分支的 head。关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)。

## Checks

实际 Vite 产物的 Chromium 窄屏与桌面对照、Svelte 类型检查、实际基底的工作流门。独立分支与本地组合结果分开记录。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 必须修改已批准范围、共享桌面或真实设备时停止。

## Approval

用户：「根本不需要书架和记忆还有设置的标题，重复了。既然底下导航栏有，就不需要」「记忆布局跟书架一致，搜索右侧视图/选择，下面筛选和排序」。

## Rollback

回退工具栏提交即可恢复旧布局，无数据迁移。

## Result

记忆常态为两行 `44 + 6 + 44` CSS px。320 CSS px 的排序使用 56 px 原生下拉，只显示当前「最近／相关」与可用时的箭头；没有 FTS 排名的查询仍显示不可操作的「最近」。进入选择后上下两行不移动，批量操作另占临时一行。设置把搜索入口放到首组标题右侧；展开搜索时二者共用该行，不占用内页标题。

Chromium 用生产 Vite 产物对比合成前后：320／360／1440 CSS px 的记忆结果标题均上移 70 px；设置首组卡片在窄屏上移约 48 px、桌面约 52 px。通过搜索与排序、键盘、空结果、选择与清空、抽屉回焦、Android 输入法桥模拟、详情及历史快照、带 Edition 范围跳转与返回。合成 #37 的排版专项用 93% 旧值启动，验证编辑其他设置时保留 93%、独立调整亮度及重载保持。

## Review

交父任务安排独立审查。

## Evidence And Residual Risks

独立候选通过 Svelte 检查、生产构建、`node reader/app/tests/reader-app.browser.mjs --root-toolbars` 与实际基底的工作流门。只读合成把 #39 `3a0f46a1`、#44 `44e22152`、#46 `108a2379`、#37 `43c0ae82` 的相关源码与测试导出到隔离目录，再叠加独立差异；生产构建、同一浏览器专项、#37 设置专项、书架排序及 Rust 记忆定向用例通过。

合成时保留 #44 的详情和快照层、#47 的挑书及返回范围；#46 的原文投影和 #47 的 Edition 条件同在 SQL `LIMIT 200` 前执行，用空查询、LIKE 及 FTS 验证 200 条更新的他版原文不会截掉所选版本。合并器与 Linux 专项需按实际合成树更新选择器及断言，不能任选一个冲突侧。实图与本机日志在 `artifacts/local/root-memory-settings-toolbars/`。Linux WebKitGTK 由父任务复用同一候选执行 `memory` 和 `settings`；Chromium 的输入法桥检查不代替 Android 系统输入法验收。
