---
description: 补齐 Android 应用壳的鼠标和键盘网页菜单拦截，保留触屏选区与原生编辑。
---

# 阻止应用内的 WebView 网页菜单

## Status

implemented

## Problem

桌面壳已经阻止浏览器默认菜单，但 Android 不挂桌面监听，阅读器的局部右键处理也不在 Android 挂载。触屏长按编辑和外接鼠标右键不能当成同一种输入处理。

## Scope

沿用桌面和业务组件已经处理的动作，只补 WebView 默认网页菜单的漏口。保留 Android 触屏长按、系统选区手柄、输入框原生编辑和输入法；不扩大剪贴板权限，不改变宿主、数据或桌面菜单。

## Architecture Impact

none

## Acceptance Criteria

- 书架、记忆、设置、正文和弹窗的网页默认菜单不透出；书卡、编辑和正文真实选区仍走现有动作。
- 空白和未选正文不弹旧选区，也不因右键新造选区。桌面菜单键和 Shift+F10 保持原有行为。
- Android 区分鼠标二级键、物理键盘上下文键和触屏长按；保留触屏选择手柄、输入框原生编辑和输入法。

## Files And Steps

1. 用真实浏览器输入检查 App 路由、原有业务处理和 Android 未处理事件；先复现，再定拦截条件。
2. 在应用层补齐已证实的事件漏口，保持局部处理和系统触屏选区原状。
3. 增加可独立运行的定向回归，单列真实目标验证。

依赖父任务的本地合成候选 `a7b63939`（已验收的选区复制和标注；准备隔离工作树时 `origin/main` 为 `6c67a760`）。交付只含本切片 delta；等依赖合入后，按真正 PR 基底转接并检查差异，不推父任务的本地验收分支。

## Checks

本地专项从同一 Vite 产物运行，无需重编原生目标：

```bash
pnpm --dir reader/app run check
pnpm --dir reader/app run build
node reader/app/tests/android-context-menu.browser.mjs
node reader/app/tests/page-turn.browser.mjs --selection-only
node reader/app/tests/android-reader-insets.browser.mjs --selection-copy
bash scripts/check-workflow.sh --base a7b63939
```

### 真实目标专项

复用[选区复制专项](reader-selection-copy.md#linux-与-android-专项验收)的公开样本；已在 PCT-AL10 留有仅含合成文本的 `AthaClipboard` 样本时可直接打开。独立审查关闭代码阻塞后，按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)选用已批准的候选，记录候选、设备和 WebView 版本。

- **PCT-AL10 触屏、原生编辑**：在书架长按公开样本，确认进入原来的选择模式；退出后打开样本。正文长按并拖动两端手柄，确认选区工具条跟随真实范围；点击空白，再点普通正文，不应冒出旧选区。到书架搜索框和阅读器「搜索本书正文」弹窗，输入合成文字，长按选词，用原生编辑菜单复制、粘贴，再用系统输入法组合并提交一次。
- **PCT-AL10 鼠标、键盘**：只有实际外接输入可用时，分别在书架空白、记忆、设置、弹窗输入框、阅读空白和未选正文按真实鼠标二级键；在输入框验证上下文键／Shift+F10。不得出现网页动作或旧选区。触摸长按只能验上一项；缺少鼠标或键盘时分别标为未覆盖。
- **Linux 桌面**：已有 Linux WebKitGTK／X11 真壳收据覆盖书架、记忆、设置、阅读空白、书卡键盘菜单、系统剪贴板和弹窗。桌面处理未改；若需要在合成候选上做定向复验，使用选区复制专项的隔离启动入口，执行空白右键、书卡菜单键、编辑框粘贴和选区右键即可。

## Iteration Control

- Mode: `single-pass`
- Maximum repair iterations: `1`
- Unchanged-delta limit: `1`
- Human stop: 需要设备、共享 GUI、宿主修改或提审时停在交接。
- Per-iteration receipt: 记入 Result 与 Evidence And Residual Risks。

## Approval

父任务转交用户已批准的全应用网页菜单切片；本轮只做本地实现和定向验证，不安装、不发布。

## Rollback

回退本切片，不需要迁移。

## Result

- 基线 `a7b63939` 的实际 App 路由（Chromium，模拟 Android UA 和 Tauri IPC）：可信鼠标事件在书架非书卡区、记忆输入框、设置、正文、阅读空白与搜索弹窗均未取消；上下文键与 Shift+F10 也触发未取消的 `contextmenu`。书卡右键已由书架接管，触屏长按选书也有效。
- 候选只在 Android Tauri 应用壳补上冒泡期拦截；已有处理照旧。鼠标只取消 `button=2` 的已知鼠标或缺少指针类型的兼容事件，触屏来源优先保留；键盘只处理未被业务接管的上下文键和 Shift+F10，避开输入法合成。未改桌面、ReaderView、原生宿主或剪贴板授权。
- 候选 Chromium 专项通过上述路由，并验证已选正文右键保留选区、清除后不重开旧选区、旧 MouseEvent 分流、书卡触屏长按和输入合成。桌面选区、Android 选区复制、Svelte 检查与前端构建通过。

## Review

独立审查 `d7a45e3` 后准入原生验收。合成候选 `289a5512` 的可信 Chromium 输入专项再次通过；键盘和鼠标事件与触屏长按分开验证。

## Evidence And Residual Risks

- 原始回执在 `artifacts/local/disable-webview-context-menu/`，既有桌面真壳证据在 `artifacts/local/desktop-context-menu/linux-{shell,reader}.log`。
- 桌面 Chromium 的触控输入能验证 Atha 的书卡长按，但没有生成 Android WebView 的编辑／手柄菜单；这些兼容 DOM 形状单独用构造事件测试。上游 [Chromium 114 手势路径](https://github.com/chromium/chromium/blob/114.0.5735.196/third_party/blink/renderer/core/input/gesture_manager.cc#L454-L497)为触屏附带兼容标记，[键盘／无坐标菜单路径](https://github.com/chromium/chromium/blob/114.0.5735.196/third_party/blink/renderer/core/input/event_handler.cc#L1996-L2013)不依赖二级按钮，因此不按空 `pointerType` 或 `button=0` 猜触发源。
- PCT-AL10 上的 `289a5512` 保留书卡长按选中、Android 原生正文两端手柄和 Atha 选区工具条；同页点空白后再点原文，未重开旧选区。书架搜索框通过原生菜单复制、粘贴和系统输入法候选提交。Linux WebKitGTK 合成候选书架往返通过，桌面菜单行为沿用已验收的桌面实现。
- PCT-AL10 的外接鼠标二级键和物理键盘菜单键未实测，Windows WebView2 未实测。合成候选原生回执在 `artifacts/local/reader-first-open/`。
