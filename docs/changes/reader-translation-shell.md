# 正文选区的翻译面板

## Status

accepted

## Problem

正文选区缺少用户指定的第五个动作「翻译」。翻译能力尚未接入，入口应如实说明当前状态。

## Scope

只为新选区加「翻译」图标和阅读器内的小面板。面板除「关闭翻译」控件外只显示标题「翻译」和状态「暂未接入翻译」。翻译动作不读取选中文字或 Range，不传输、下载或存储内容，也不引入译文、语言菜单、服务、引擎、权限或依赖。已有标注的操作和原四项行为不变。

## Architecture Impact

none

## Acceptance Criteria

- 新选区依次为标注、对话、查词、翻译、复制；图标等权，保留可访问名称和桌面提示。已有标注仍为对话、查词、删除。
- 320 CSS px、左右安全区 52 / 40 CSS px 时，五个 44 × 44 CSS px 的触控按钮可在同一行直接命中，不横滚；可用宽度更小时换行，不裁切。
- 鼠标、触控或键盘可打开面板。关闭按钮、Esc 和宿主 Back 只关闭面板，回到可操作的原阅读界面，Locator 不变。

## Files And Steps

关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)。依赖 [#49](https://github.com/weichzh/Atha/pull/49) `feat/reader-selection-icon-toolbar` 的 `eac8105fe9ac3db8869e72758f152536aefc6cd2`。沿用 `SelectionPill`、阅读器的 Bits UI 对话框样式、焦点与 Back 路由，并扩展 #49 的定向浏览器夹具。

## Checks

在仓库根运行：

```bash
mise run reader:check -- interaction
mise exec -- pnpm --dir reader/app build
mise exec -- node reader/app/tests/reader-annotation.browser.mjs
mise exec -- node reader/app/tests/android-reader-insets.browser.mjs --selection-copy
mise exec -- node reader/app/tests/android-context-menu.browser.mjs
bash scripts/check-workflow.sh --base eac8105fe9ac3db8869e72758f152536aefc6cd2
app=$(mise run linux:run -- --build-only)
mise run reader:verify -- translation --application "$app"
```

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需 Linux 真壳、真实设备操作或提审时交父任务。

## Rollback

单独回退本切片，保留 #49 的四项图标工具条；无数据迁移。

## Approval

用户批准「只做壳子，不做内容」。

## Result

- Iteration: 1
- Review findings: 只添加第五个按钮、不改 #49 的样式时，在 320 CSS px 视口测得 `scrollWidth = 236`、`clientWidth = 228`，第五个目标被裁。
- Repair: 粗指针的新选区工具条去掉列间隙，保留五个 44 CSS px 目标和两侧各 4 CSS px 内边距，空间再缩小时换行。只保存面板开关，复用阅读器对话框、焦点与 Back；保留下面的原选区，不调用读取 Range 的清除选区流程。
- Validation cases: Chromium 149 渲染 Vite 生产资源，320 CSS px 的 228 CSS px 可用宽度一行五项，212 CSS px 可用宽度换两行，均可直接命中。桌面鼠标、键盘、关闭按钮、Esc、触控点击及桥接 Back 后恢复阅读焦点，Locator 不变；桌面继续复制同一选区，标注、对话、查词、删除和复制竞态回归通过。互动单测、Svelte 类型、Vite 构建与 Android 菜单路由定向夹具通过。
- Remaining delta: 独立审查与 Linux WebKitGTK 真壳专项。
- Evidence level: 本机 Chromium 149、静态检查及单测。Chromium 剪贴板真实；Android 安全区、宿主 Back 和剪贴板 IPC 是 mock，窄屏的正文选区由夹具设置。
- Stop reason: 将完成本地验证的候选交父任务安排真壳与提审。

## Review

候选交 GitHub Codex 审查，PR 以 #49 的分支为基底。

## Evidence And Residual Risks

- 红绿日志、320 CSS px 面板及换行截图在 `artifacts/local/reader-translation-shell/`；1320 CSS px 面板截图在 `artifacts/local/reader-annotation/`。
- Linux WebKitGTK / Wayland 的 `translation` 场景复用 `source-return` 与 `clipboard` 的原创 EPUB 和真实鼠标选区。在 360 CSS px 的实际阅读器打开面板，关闭按钮和真实 Escape 分别还原原有选区操作，页码与 Locator 保持不变；AppLog 隐私检查通过。收据见 `artifacts/local/reader-translation-shell/native/translation.json`。Android 宿主 Back 已经由浏览器桥接夹具验证，PCT-AL10 留到合成候选。
