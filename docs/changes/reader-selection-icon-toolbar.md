# 正文选区使用等权图标

## Status

accepted

## Problem

正文选区菜单的按钮同时显示图标和文字，窄屏占位偏大；「对话」的默认强调色还会把等价动作显示成主次两级。

## Scope

只调整 Svelte 正文选区工具条及相关回归。保留新选区的标注、对话、查词、复制，以及已有标注的对话、查词、删除，顺序和动作不变。翻译另行确定通路；本切片不新增按钮、网络、依赖或权限。

## Architecture Impact

none

## Acceptance Criteria

- 按钮只展示图标；新选区四项等宽等色，无默认高亮。已有标注保留删除入口。
- 按钮保留原可访问名称和桌面悬停说明。键盘焦点、悬停和按下用不同底色反馈，不描框。
- 粗指针命中区至少 44 × 44 CSS px；在 320 CSS px 视口内，工具条沿用选区和安全区定位，所有按钮可直接命中。
- 真实复制、写入失败与重试、旧写入不清除新选区、标注点击及宿主返回保持原行为。

## Files And Steps

沿用 [Issue #1](https://github.com/weichzh/Atha/issues/1)。调整 `SelectionPill.svelte`；现有 Chromium 夹具验证两种工具条和鼠标、触控、键盘交互；Linux 驱动改用原动作的 `aria-label`。更新阅读界面代码地图。

## Checks

- 定向运行正文标注、`android-reader-insets.browser.mjs --selection-copy` 和 Android 菜单路由夹具；检查互动单测、Svelte 类型、Vite 生产构建、Linux 词典驱动预检和仓库工作流门。
- 原生 Linux 复用保留候选的 `reader:verify -- clipboard` 和 `reader:verify -- source-return`；不另建运行器。PCT-AL10 留到统一候选试装。

### Linux 最短验收

同一次构建的候选供两个场景使用。先跑 `clipboard`：它在隔离 Xvfb 以真实鼠标选区、右键和复制，再由另一进程比对系统剪贴板。再跑 `source-return`：复用同一原创 EPUB 以真实选区点查词和对话，保存消息并返回可见原文。

```bash
app=$(mise run linux:run -- --build-only)
mise run reader:verify -- clipboard --application "$app"
mise run reader:verify -- source-return --application "$app"
```

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需 Linux 真壳、真实设备操作或提审时交父任务。

## Approval

用户指定「标注，对话，查询，翻译，复制，五个按钮，用图标不用文字。当前给对话高亮没必要。」本次只实施已有动作的图标化；保留现有「查词」名称和已有标注的删除入口。翻译单独立项。

## Rollback

回退本切片即可恢复工具条的图标加文字与原验收定位；无数据迁移。

## Result

- Iteration: 1
- Review findings: 基线 `beb85cc3` 的普通工具条仍显示动作文字和「对话」强调色；Chromium 149 在 320 CSS px、左右安全区分别为 52 / 40 CSS px 时，第四项复制被遮掉一部分。Android 菜单夹具在基线切入记忆时也因未 mock `list_library_books` 而报错。
- Repair: 复用 Lucide、原浮层定位与全局焦点／按下状态；图标 18 CSS px、按钮桌面 36 / 粗指针 44 CSS px。按钮用原名称作为 `aria-label` 和桌面提示；保留复制的主指针防塌缩。Linux 驱动改用准确的可访问名称；Android 菜单夹具的两个书架 API 共享同一测试书列表。
- Validation cases: 基线两项回归分别在图标名称／显示文字、320 宽第四个命中目标处失败；候选均转绿。实际渲染的新选区无默认高亮，已标注保留删除。鼠标查词、对话草稿放弃、标注保存、已有标注回跳／删除、宿主返回、Tab 顺序及 Enter 写入 Chromium 剪贴板通过；粗指针四项可达，触控复制的拒绝／重试、重选竞态与显式换行通过。Android 菜单路由、Linux 词典驱动预检、互动单测与 Svelte 类型、Vite 生产构建、Shell 语法和工作流门通过。
- Remaining delta: GitHub Codex 审查；Android 原生手柄、返回与外部粘贴留到统一候选。
- Evidence level: 本地 Chromium（浏览器真实剪贴板；Android IPC 为 mock）、源码、静态与定向单测。
- Stop reason: 把本地候选交父任务安排原生验收和提审。

## Review

- 与 #41 `aa0901bb`、#45 `0cc3d2fb`、#48 `0d67be7a` 分别试合，无文本冲突。累计试合时只有 #41 与 #45 本身在 `docs/ACTIVE.md` 的插入冲突；保留两个指针后 #48 可自动合并。#41 同触阅读 UI 文档与标注夹具，集成时复验菜单和设置后的返回；#45 影响原文定位，#48 扩展同一 `source-return` 驱动，合成候选复用该场景同时覆盖新按钮选择器和回跳。
- 按 GitHub Flow 交 GitHub Codex 审查；Android 真机随整批合成候选验收。

## Evidence And Residual Risks

- 红绿日志及 320 截图在 `artifacts/local/reader-selection-icon-toolbar/`；两种工具条及键盘焦点截图在 `artifacts/local/reader-annotation/`。
- 同一份 Linux WebKitGTK 候选（代码 `a1af2531`）通过 `clipboard` 与 `source-return`。从隔离 X11 剪贴板读回的文本与实际选区一致；在 Wayland 用原创 EPUB 保存消息、回复并回到实际可见原文，360、1000、1600 CSS px 均通过。两个场景的 AppLog 隐私检查通过。收据见 `artifacts/local/reader-selection-icon-toolbar/native/`。
- 直接扩展已有标注夹具测真实鼠标和键盘，复用 Android 复制夹具同时测窄屏命中、写入失败／重试及异步选区竞态；Linux 继续共用原 EPUB、鼠标驱动与候选产物，不重复建设单独的工具条 runner。
