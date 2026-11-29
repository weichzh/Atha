# 应用交互反馈不画框

## Status

implemented

## Problem

选择书、点按控件或切换焦点时出现围住元素的边线，既干扰封面，也让阅读器像网页表单。

## Scope

生产应用的书架、记忆、设置、阅读控件、笔记编辑与应用菜单、弹层统一使用无框的交互反馈。不改变书籍源样式、正文选区、高亮、静态信息分隔、系统键盘或原生系统控件。

## Architecture Impact

none

## Acceptance Criteria

- [x] 鼠标点按、触摸、选择及键盘聚焦不新增外框、变色边框、描边或伪装成线的阴影。
- [x] 选中用已有对勾、图标与色块区分；按下用实色变化；键盘焦点用与选中不同的可见填色或图标。明暗主题下仍可读，键盘导航、触摸命中区、布局尺寸和可访问状态不变。
- [x] 书架组卡、书卡、记忆、设置、阅读器和对话至少各取一个典型交互做专项。识别并替换组件自己画的焦点或选中框线，不靠全局隐藏所有焦点。

## Files And Steps

复用应用样式和已有主题 token。先修共享反馈，再替换在控件中独立实现的框线；书架与[文件夹修订](manual-book-groups.md)在同一候选验收。

## Checks

构建生产前端后，在仓库根运行 `node reader/app/tests/interaction-feedback.browser.mjs`。独立审查后与手工分组一起跑 Linux / PCT：桌面用 Tab 对照普通、已选和聚焦书位，窄屏长按选书并点「分组到」，各检查一次阅读控件与笔记。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 存在键盘焦点不可辨或触屏误操作时先修，再扩大验收。

## Rollback

恢复此前的应用反馈样式；无数据迁移。

## Approval

用户要求去掉所有由选择和点按产生的框线，与当前书架调整一并实施。

## Result

- Review findings: 基底选中的封面存在 2 px inset 描边，键盘切换到相邻书卡显示 2 px outline。
- Repair: 共用按下色和独立的键盘聚焦色；封面以实色箭头提示键盘焦点、以实色对勾提示选择。替换输入、编辑器、工具、选择和弹层各自绘制的状态框线，保留选中语义与内容分隔。
- Validation cases: Chromium 通过主题实图和计算样式验证书架、设置、记忆、阅读控件、对话编辑与桌面菜单；强制色仍区分书籍选择和焦点。Astra 发现强制色下「经典／极简」选中颜色被系统合并；两项改用等宽占位的对勾标示所选，独立于焦点填色。新版专项同时看到经典选中、极简聚焦，并验证键盘切换后标记对调。
- Validation cases: 隔离 WebKitGTK 复核选中书卡不画框、键盘进组及往返回焦；PCT-AL10 以两册公开样书长按进入选择，实图确认只叠实色对勾，没有选中边框。
- Remaining delta: 原生只按代表状态签收；强制色采用 Chromium 定向核对。
- Evidence level: Chromium、本机 WebKitGTK、PCT-AL10 实机；桌面菜单使用 Tauri IPC 夹具。
- Stop reason: 只取代表状态，不重跑设备矩阵或重做阅读布局。

## Review

Astra 对 `f9db08bc` 提出的强制色选中回归已关闭；取色和标记实图见 `artifacts/local/manual-book-groups/folders/feedback-reader-choice-forced.png`。

## Evidence And Residual Risks

保留正文及系统原生选择反馈；截图、基底反例和专项日志位于 `artifacts/local/manual-book-groups/folders/`。
