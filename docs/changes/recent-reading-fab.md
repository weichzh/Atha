---
description: 从书架浮动按钮打开最近在读，点按或下滑胶囊收起抽屉。
---

# 最近在读浮动按钮与底部抽屉

## Status

implemented

## Problem

原书架用固定阅读条续读最近一本，再通过另一控件展开书单。搜索、设备偏好和抽屉内的恢复操作让这一个入口在阅读条和图标之间来回切换。

## Scope

改用固定的 56 CSS px 浮动按钮，展开底部抽屉；顶部胶囊可点按或下滑收起，背景只在模态期间静态模糊。移除旧阅读条及其折叠偏好，不改主导航、输入法、分组、阅读记忆、最近在读投影和排序数据。

## Architecture Impact

none

## Acceptance Criteria

- [x] 仅有真实阅读记录且不在多选时显示按钮。窄屏、横屏和宽屏避开安全区及底部导航，不改变书架查询、排序、视图或滚动位置。
- [x] 原生模态抽屉从按钮位置展开，常规收起回到按钮。把手可点击、键盘激活或向下拖动；短拉、反向、取消和书目横滑不误关。支持遮罩、Escape 和系统返回，关闭后焦点回按钮；减弱动效直接落位。
- [x] 保留抽屉横向位置、完整方角封面和一行可访问全名。从抽屉开书回到原 Locator；冷封面解码时模态已退出，原位保留画面、返回可达，坏图或迟到回调不遗留遮罩或干扰后续开书。

## Files And Steps

基于已验收父候选 `2724e591`。修改书架的最近在读组件及不再存在的设置，沿用既有原生 dialog 和封面交接。动效从按钮的实际矩形展开，回到同一锚点；下滑直接随指，过阈值沿原方向退出；背景模糊不参与动画。更新 Chromium 专项和受影响的脚本定位器。

## Checks

- Svelte 类型检查、生产构建、候选文档门。
- Chromium：`reader-first-open.browser.mjs recent recent-cancel recent-bad recent-reduced recent-no-cover recent-drawer`、`reader-app.browser.mjs --shelf-entry`、`android-reader-insets.browser.mjs`。
- 父任务负责独立审查及 Linux / PCT-AL10 目标验证。

### 真实目标复用步骤

Linux 用 `bash scripts/check-reader-linux.sh --shelf --application "$candidate"` 核对书架的原生往返；它不单独签收抽屉续读。用 [Atha Cover QA](shelf-cover-artwork.md#父候选原生验收) 公开 EPUB 翻到第 2 节第 2 页，记录 Locator 和正文后，从抽屉重开到同页。PCT-AL10 复用同组已导入的样书：短拉胶囊应回弹，过阈值下拉应收起；点按、横滑书带和系统返回分开验。保留搜索和清单，从抽屉重开同一册，核对原页与封面接手，无需改真实书库。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 到独立审查或真实目标时交还父任务。

## Rollback

回退本切片提交。不迁移书籍、Locator、阅读统计或书架会话。

## Approval

用户批准最近在读 FAB 与底部抽屉独立切片；只在隔离分支本地提交，供父候选拣选。

## Result

- **Iteration 1 — 基线与实现：** `2724e591` 的原阅读条方案，最近在读冷图在等待前后保持相同像素。候选改为原生模态和同一锚点的 FAB 动画；进抽屉时从 FAB 边界展开，点按收拢，过阈值下滑延续指向，减弱动效直接落位。
- **Iteration 2 — 修正和定向复验：** 旧引擎的遮罩退场等完整点击结束再关闭，以保留 FAB 焦点；Android 模拟入口改检查实际可点击区域，替换已经不成立的两处整条导航／底栏几何断言，保留 IME 和阅读链路。首开取色等待抽屉入场结束，原像素及首帧约束不变。
- **证据：** Chromium 四个视口（320 × 640、360 × 760、740 × 328、1280 × 820）均为 56 × 56 FAB；把手为 64 × 44。点按、Escape、宿主 Back、遮罩、横滑保位、短拉／反向／取消、下滑退出、焦点回 FAB 和重新打开均已通过。实际翻页后从抽屉重开回到同一页及 Locator。冷图、取消与坏图原位保留的封面像素分别为 2942→2942、9751→9751、9751→9751；选书后已退出模态，交接或取消不留遮罩。

## Review

Astra 独立审查 `243c3db3` 后准入原生验证。单页书架夹具不能排除抽屉每次落首页；父任务另用公开多页 EPUB，在非首页保存 Locator，并比对真实正文后签收。

## Evidence And Residual Risks

Chromium 收据见实现工作树的 `artifacts/local/recent-reading-fab/`，单张截图在 `artifacts/local/audits/reader-first-open/`。Svelte 类型检查约 3.8 秒、Vite 生产构建约 3.6 秒、最近在读六项约 17 秒、`--shelf-entry` 约 17 秒、Android bridge Chromium mock 约 1.8 秒。Bash 定位器通过语法检查。

原生候选 `243c3db3`。Linux WebKitGTK/X11 书架往返通过；从抽屉重开恢复 `section-2`、offset 234、第 2/12 页，截图正文墨迹掩膜一致，返回真实回焦 FAB。PCT-AL10 Android 10／Huawei WebView 114 同签名覆盖后，竖屏 FAB 168 × 168 物理像素，距导航顶部 36 px；短拉和横滑不关闭，长拉、点按、系统返回及点遮罩均关闭并回焦。清单和查询保留，从抽屉恢复第 2/19 页，实拍正文掩膜一致。横屏只验 Chromium，未在 PCT 旋转实测；Windows WebView2 未运行。

复盘：复用公开 EPUB、同一 dist、Linux 隔离壳和手机取样脚本。Linux 壳 8.5 秒、非首页验证 5.8 秒、书架门 6.4 秒，Android 构建 1 分 32 秒；每端只构建一次，不跑全量或模拟器。增加的是能区分首页与续读页的检查，不重复已有 UI 专项。原生收据位于父工作树 `artifacts/local/recent-reading-fab/`。
