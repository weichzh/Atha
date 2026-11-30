# 在应用设置调整全书默认排版

## Status

implemented

## Problem

书架里的「设置 → 全书默认排版」只能恢复默认。想改字号、字体、行距或亮度，读者得先打开一本书。

## Scope

在此设置页接入现有的全书字号、字体、行距和亮度。应用设置和书内「全书阅读默认」读写同一记录，保持原值域、默认值、恢复确认与数据格式。沿用应用已有的无框状态反馈。独立日夜主题、书内面板与极简菜单的改版，以及其他页面的控件重做，留给各自批次。

## Architecture Impact

none

## Acceptance Criteria

- [x] 不开书即可看到当前四项默认值并调整。键盘和手机都能操作；当前值、选中状态与「恢复默认」容易辨认。
- [x] 保存后，重开设置和打开书籍读取同一组默认值；在书内修改全书值后，返回应用设置可见新值。只改四项中的某一项时保留其他字段，特别是既有阅读主题。
- [x] 保存失败不显示成功、不把未落盘值当作已生效值；取消恢复不改数据，确认恢复沿用原本行为。既有单书覆盖、定位与应用外观不受影响。
- [x] 代表交互通过 Linux WebKitGTK 和实机 PCT-AL10；复用现有候选与公开样书，不跑全量或模拟器。

## Files And Steps

修改应用设置的默认排版区与必要的已有偏好读写入口，复用现有控件和偏好定义；同步代码地图的已实现事实。只用 `feat/reader-default-typography` 一条交付分支，共享干净的项目工作目录，关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)。实现、测试和修订都在该分支完成。

## Checks

先让公开夹具抓到「只能重置」的原问题。验证两入口同步、重开、取消和确认恢复、保存失败及单书字段保留；看窄屏和桌面实图。原生复用 Linux `settings` 专项或更小的同候选复验；PCT-AL10 仅用签名匹配的候选和公开书，不触碰其他内容。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要扩大字段、改变持久化契约或缺少可用真实目标时，停在当前可验证边界。

## Rollback

回退此批提交；仍沿用既有应用排版记录和本书偏好，不需要数据迁移。

## Approval

已批准界面优化计划中的应用默认排版增项；完成前批合入后，用户要求继续推进项目。此次先交付四项已经存在的排版偏好。

## Result

- `iteration: 1`
- `review findings`：基线的公开夹具找不到「页面字号」；第一版窄屏实图中字体换行，触摸选择出现系统方形高亮。
- `repair`：接入原生滑杆和单选组；写入成功才更新显示，失败将控件恢复到已保存值。收紧字体选项间距、复用无框触摸反馈；桌面控制组与恢复区对齐。
- `validation cases`：公开书架夹具通过字号键盘调整、字体单选方向键、行距点按和亮度触摸／键盘调整；重载读回，正文实际应用四值，书内改行距后设置读到新值。取消、确认、读写失败与重试按目标专项核对；应用外观、书内主题（逐项改动时）、单书偏好和位置记录保持不变。
- `remaining_delta`：独立审查、Linux WebKitGTK 和 PCT-AL10 交互。
- `evidence level`：本地 Linux Chromium、360 × 800 / 1280 × 900 实图、相关 Node 单测、前端类型检查与 Vite 构建。
- `stop reason`：本地候选就绪，原生验收移交父任务。

- `iteration: 2`
- `review findings`：只存纸色主题的旧记录在书内可读，但应用设置不显示四项；合法的 93% 亮度被滑杆吸附到 95%。旧记录也使存储统计在设置挂载时失败，专项跑到备份页时没有刷新统计。
- `repair`：设置与书内用同一偏好默认值；读取不改盘，明确编辑时才补齐可备份字段。备份导入校验与恢复确认不变。亮度以 1% 递增；设置可读性不依赖存储统计，打开存储页时重试尚未加载的统计。
- `validation cases`：单测与 Chromium 专项在修前分别复现空读数与 95% 吸附；修后覆盖旧记录只读、单项补齐、备份校验、精确亮度与保存失败回退。设置专项也重新通过独立外观、词典、存储与备份页的原有断言。
- `remaining_delta`：GitHub PR 的 Codex 审查与合并。
- `evidence level`：目标 Node 单测、Chromium 专项与实图、前端类型检查、生产构建；Linux Tauri／WebKitGTK 360 / 1000 px 设置专项；PCT-AL10 Android 10 同签名覆盖、真机自动化触控。
- `stop reason`：Linux 用公开 FB2 证明亮度实际作用于正文，且书内改行距后应用设置读得回。PCT 调整四项、重启并打开公开样书，返回设置读到已保存值；取消恢复不变，之后还原原偏好。未在真实书库执行确认恢复；该操作由隔离 Linux 候选验证。Linux 复验使用同一个二进制，Android 独立构建一次，未跑全量。

## Review

初轮独立审查的两处阻塞已按第二轮处理；后续由 GitHub PR 的 Codex 审查复核。

## Evidence And Residual Risks

- 本机证据：`artifacts/local/reader-default-typography/`。用 `pnpm --dir reader/app build` 构建，再运行 `node reader/app/tests/windows-library-shelf.browser.mjs settings artifacts/local/reader-default-typography`，复用公开夹具、应用设置断言与独立 Chromium，不运行书架矩阵。
- Linux 用保留候选运行 `mise run reader:verify -- settings --application "$app"`；同一专项覆盖四项写入、主题保留、确认恢复及公开书跨文档排版往返。PCT-AL10 用签名匹配的候选和公开书确认四项触摸、重开、生效及恢复取消。Windows 不纳入本轮目标。
