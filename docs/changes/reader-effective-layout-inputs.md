# 阅读设置只在有效布局输入变化时重新分页

## Status

accepted

## Problem

同字号、等价重置、亮度与等价字号组合、关闭的 CSS 模块变更仍可请求分页。按 patch 字段判断不能反映正文实际收到的样式；同属浅色或暗色的不同 palette 也可能命中不同的书源或用户规则。

## Scope

在 Navigation 队列内比较经过验证且实际作用于正文的设置；保留布局变化的 Locator 恢复，纯亮度仅更新滤镜，等价视图只保存偏好。生产与兼容 Preferences 共用判定。新章、窗口几何、晚到资源、UI、存储格式与应用级浏览器绘制策略均不在改动范围。

## Architecture Impact

none

## Acceptance Criteria

- 等价字号、等价重置、亮度加等价字号、非生效默认配色、停用模块和同 CSS 的元数据变更不请求正文布局或重接样式。
- 真正改变字号、行距、样式、有效模块顺序和生效 palette 可重新分页；实际 CSS 选择器可在同一明暗内改变字号。
- 保留公开设置入口、队列返回、错误反馈、全 Locator、亮度调节前后的选区及失败回滚；#38 的窗口和资源变化仍各有触发入口。

## Files And Steps

关联 [Issue #1](https://github.com/weichzh/Atha/issues/1)。依赖 [#50](https://github.com/weichzh/Atha/pull/50) 的 `feat/reader-day-night-themes@7b69a40449e5ba5cbc23aea2827cc106ce372822`，短枝 `fix/reader-effective-layout-inputs`。对比 #38 / #42，仅只读组合检查，不把其提交混入短枝。

## Checks

以原有入口复现红例，定向 Node 保护队列与兼容入参；复用一次生产构建，在 Chromium 数正文实际 layout，验证 live CSS、选区、全 Locator 与失败重试。候选门以 #50 精确提交为基底；Linux 原生交父任务。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `2`
- Unchanged-delta limit: `1`
- Human stop: 需扩大范围或使用原生目标时交回父任务。

## Approval

父任务转达已批准的性能目标「只在特定情况下重绘，默认不重绘」，授权在共享检出完成设置事务、定向验证和本地提交。

## Rollback

回退本分支提交即可恢复上一版设置事务；没有数据迁移。

## Result

| Iteration | Review findings                                                            | Repair                                                                                                          | Validation cases                                                                   | Remaining delta                                     | Evidence level                          | Stop reason        |
| --------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------- | ------------------ |
| 1         | 主线多数设置都请求布局；#42 只排除独立亮度；#50 只额外排除未生效默认主题。 | 两个 Preferences 控制器报告实际布局输入；同值只保存，亮度只更改滤镜；在真正的布局变化时清掉待加载资源几何缓存。 | 等价写入为零、字体与行距、启用和排序 CSS、浅白→暖纸与深色→暖暗、旧字号滑条回退。   | 滚动保存失败会把半行可见文本对齐，页码从 1 退到 0。 | 定向 Node、真实 Chromium 排版。         | 进入滚动失败修复。 |
| 2         | CSS 回滚后原 Locator 仍正确，但滚动位置从 647 变成 633 CSS px。            | 同一设置事务恢复原滚动位置；分页恢复原页的 Locator。                                                            | 独立检查亮度失败／重试的选区、滤镜、页位、Locator，验证 CSS 失败／重试和滚动回滚。 | 父任务独立审查、原生验收。                          | 本机候选门、Node、Chromium 与生产构建。 | 共享短枝交回。     |

## Review

交 GitHub Codex 审查，PR 以 #50 的分支为基底。

## Evidence And Residual Risks

- 主线 `beb85cc3` 与 #42 `1bb35ce2` 的基线见本机 `artifacts/local/reader-layout-audit/preference-entry-counts.tsv`：仅亮度由 1 降到 0；两者的同字号、等价重置、停用样式和亮度加同字号均为 1。#50 的两个真实 Preferences 控制器以同一 Node 用例复现；Chromium 在 #50 的同字号反例收到 1 次布局而非 0。
- Linux 上 Chromium 149.0.7827.55，真实 Content／Pagination 专项约 2.0 秒。等价项 0 次 layout、0 次样式重接；实际变更各 1 次布局，CSS 保存失败 2 次（应用、恢复）。同明暗内书源字号规则确实命中；跟随系统与显式的书源颜色投影也分开验证。页位、完整 Locator、已存偏好、原生选区与 live CSS 使用独立断言。Node 导航及真实控制器 6/6（约 0.15 秒），类型检查约 3.9 秒；复用一次生产构建（约 3.5 秒）通过已有日夜主题场景（约 4.7 秒），同轮公式待加载／失败专项约 0.7 秒。输出保存在 `artifacts/local/reader-effective-layout/`。
- 合成取舍：`git merge-tree --write-tree HEAD 454a24e0` 无冲突。对合成树运行同一 Chromium 专项约 2.1 秒：单双页窗口各正常重排 1 次，调亮度后重复窗口通知仍为 0，保留 #38 的晚到资源入口。#42（`1bb35ce2`）在两个控制器、Navigation 和架构文档冲突；纯亮度不重排、不清选区、失败回滚均由同一比较覆盖。未合 #42 时无需再叠加其实现；如它先合入，保留行为，以本分支替换 patch 形状快路径和“亮度加同字号应重排”的过时断言。
- Linux WebKitGTK / Wayland 用本分支构建的候选通过 `themes`：360×760 的隔离书库保持当前用色、两套默认可保存，快捷切换和重开正确，AppLog 隐私通过。复跑：`app=$(mise run linux:run -- --build-only)`，再执行 `mise run reader:verify -- themes --application "$app"`。收据见 `artifacts/local/reader-effective-layout/native/themes.json`；合成 #38 后在同一组合包跑 `workspace`。应用 layout 计数以定向 Chromium 为证据；Windows 和 Android 不在本轮。
