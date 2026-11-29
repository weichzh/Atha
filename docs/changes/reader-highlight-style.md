---
description: 在书内样式设置即时预览并保存纯标注的颜色与清晰程度。
---

# 阅读正文标注高亮样式

## Status

accepted

## Problem

用户报告标注没有显示，并要求在书内样式设置自定义高亮。已有[标注绘制修复](reader-annotation-rendering.md)验证了旧 WebView 的字面色路径，主线还没有样式入口。

## Scope

- 在书内「样式设置 → 默认」增加标注高亮：暖黄、青绿、蓝色，柔和或清晰，即时预览，保存后跨书和重开生效。
- 仅重画纯高亮的底色；暖黄柔和保留主线的明暗颜色，带笔记来源、活跃回跳、查找和原生选区仍能区分。
- 复用全局 UI 偏好和原生高亮，不改 Message、Annotation、Locator、Snapshot、分页、命中、依赖或权限，不执行自定义 CSS。

## Architecture Impact

none

## Acceptance Criteria

- [ ] 在现有默认页用键盘或触控选择，选项有文字名称、状态和样例；保存失败保留原样并点明失败。
- [ ] 检查同一原文 Range 的实际像素：默认、换色、增强、切浅暗（含 #50 合成下的暖暗）和重开。旧或未知值使用原默认。
- [ ] 旧标注和当前新建标注均使用新底色；对话、查找、原生选区和点击命中保留原角色，不重排、不改阅读位置。

## Files And Steps

1. 复用 UI 偏好持久化，为设置面板和正文接入受限样式。
2. 复用标注浏览器夹具，用生产资源对照同一正文范围的像素和行为。
3. [Issue #1](https://github.com/weichzh/Atha/issues/1) 保留真实目标端的后续覆盖。独立基于主线；不修改 #41、#49、#50、#51。

## Checks

前端类型、构建、定向单测、现有 Chromium 标注浏览器入口和候选基底工作流门。Linux 用 `mise run reader:verify -- highlights --application "$app"` 消费 `linux:run -- --build-only` 保留的候选。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要扩大产品范围或操作真实设备时交回父任务。
- Per-iteration receipt: 记录于 Result；截图保留本机忽略目录。

## Rollback

回退本变更恢复固定高亮底色；原版本忽略新增 UI 偏好，不迁移阅读数据。

## Approval

用户已批准在样式设置中实现正文高亮自定义；本片由父任务授权在共享工作根实现和独立提交。

## Result

### 第 1 轮：选项与正文共用色板

- 发现：基线浏览器回归能保存并正常绘制暖黄标注，但在排版面板找不到「暖黄」选项；新用例在该处超时。
- 实现：原生单选支持 Tab、方向键和触控，选择以选项文字和勾标识。编译期定义的明暗色板同时用于样例与正文；正文仅改变既有 `atha-highlights` 的 `background-color`，暗色沿用正文的语义主题。UI 偏好写入成功才切换，失败保留已选样式并提示重试。
- 本地验证：Chrome for Testing 149 使用 Vite 生产产物比较同一 Range 像素，验证旧默认、换色、增强、切夜间、另一本书、完整页面重载、新建跨段标注、未知值与写入失败。其他高亮角色的像素、原生选区、点击／回跳、同一 DOM Range、页数、保存的进度 Locator 与原消息数据也通过。已查看 390 px 浅色和 1320 px 暗色样式面板截图。
- 合成验证：与 #50 的实际合成树归档到隔离目录，复用依赖构建；`ATHA_HIGHLIGHT_WARM_DARK=1` 用同一浏览器回归验证暖暗的正文暗色色板、已有回跳和历史快照。#49、#50、#51 分别试合无冲突；#41 只重叠于 `ReaderSettingsDialog.svelte`，合成时把高亮组件放在其默认页，不还原面板结构。
- 定向命令：`mise exec -- pnpm --dir reader/app check`、`mise exec -- pnpm --dir reader/app build`、`mise exec -- node --test reader/web/{annotations,interaction,selection,message-store}.test.mjs`（72 通过）、`mise exec -- node reader/app/tests/reader-annotation.browser.mjs`。
- 停止点：本地专项通过。剩余为独立审查和原生候选复验。

## Review

交 GitHub Codex 独立审查。

## Evidence And Residual Risks

- 本机可用的 Chromium 为 149、153 和 158，未找到 Chrome 114 可执行文件。旧 WebView 的故障与默认字面色证据见[标注绘制记录](reader-annotation-rendering.md)；本轮新增样式仍应在实际目标上对照像素。
- Linux WebKitGTK / Wayland 在原创 EPUB 的同一可见原文框比较截图：默认暖黄主色 RGB 为 (70, 57, 34)，切到青绿／清晰后为 (43, 85, 70)，刷新后仍为后者；页码、Locator 和原文框坐标不变，AppLog 隐私通过。先刷新清掉用于定位的临时搜索高亮，再对比存储的标注；两个场景探针调整后都复用同一构建。命中与像素收据见 `artifacts/local/audits/reader-highlight-style/native/`。PCT-AL10 和 Windows WebView2 未检。
