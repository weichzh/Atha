# shadcn-svelte 控件试用：全书默认排版

## Status

accepted

## Problem

同一页上的系统滑杆、独立选项胶囊和操作按钮有不同的轮廓、尺寸与状态反馈，不容易读成一套控件。

## Scope

用户要求试用 shadcn/ui。先在实际「设置 → 全书默认排版」接入适用于本项目的 shadcn-svelte Button、Slider 和 Radio Group，展示窄屏和桌面效果。保留 Atha 色板和无框线状态反馈、原选项和值域、保存失败回退、恢复确认及书内双向读写。其他界面不迁移；不推送、不部署。

## Architecture Impact

none

在现有 Svelte 和 Bits UI 上采用上游可编辑组件源码；复用 Atha token 和局部 CSS，不加入 Tailwind Preflight、构建依赖或全局样式规则。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `2`
- Unchanged-delta limit: `1`
- Human stop: Linux 专项和实图完成后交用户看效果；不操作 Android 真机。

## Acceptance Criteria

- 两个滑杆共用轨道、游标和读数样式，两组单选共用等高分段结构，选中与键盘焦点有不同反馈；320px 不横溢。
- 读数精确到现有步进，拖动只在提交时保存，键盘调整可保存；写入失败立即还原。恢复默认仍须确认，书内与设置仍共用原有偏好。
- 比较原版与试用版的实际运行画面，并验证桌面暗色。

## Files And Steps

按固定上游版本引入三个组件及许可；仅替换全书默认排版的调用端，更新测试使用可访问状态断言，保留真实保存及往返验证。

## Checks

Svelte 类型、前端构建、Chromium 排版专项与工作流差异门；以公开夹具截图。

## Result

本地试用实现完成。窄屏与桌面使用同一套暖色分段、滑杆和按钮。滑杆拖动时显示草稿值，提交才写入；选择与保存失败仍可回退，也仍能打开原确认框。

- `iteration`：1
- `review findings`：原测试依赖原生输入的 `.value` 与 `.checked`；换组件后仍应检查读数与选中状态，而非旧 DOM。核对试用实图，保留整体范围提示和原有返回路径。
- `repair`：采用 aria 值、选择状态和实际保存结果验收；增加拖动尚未写入、320px 命中及桌面暗色截图。
- `validation cases`：Svelte 类型与构建通过；Chromium 专项通过触摸、键盘、拖动、失败重试、恢复取消和确认、书内往返；Wayland 上的 Linux WebKitGTK `settings` 专项也通过。
- `remaining_delta`：用户查看效果；未验证 Android 真机这套新控件。
- `evidence level`：Chromium 生产构建与 Linux 原生宿主公开夹具。
- `stop reason`：完成局部试用及对照，不迁移其他界面。

## Review

本地试用先交用户看效果；推送和提审不在当前授权范围。

## Evidence And Residual Risks

本机证据保存在 `artifacts/local/shadcn-settings-pilot/`。回滚此局部提交即可还原原控件，偏好记录没有迁移。
