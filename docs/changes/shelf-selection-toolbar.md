# 书架选择工具栏保持原位

## Status

implemented

## Problem

进入选择时，书架在当前视口纵向跳动；视图按钮显示另一个视图，选择入口仍是文字。工具栏没有给批量选择留出自己的操作空间。

## Scope

统一两态的书架头部；进入选择时导入让位给全选和已选数，搜索横向缩为图标，可在选择态重新展开并使用原生输入。用当前网格或清单图标表示视图，点击提示说明将切到哪里；选择用图标，完成保留明确文字。保留现有书架、批量操作、长按和桌面菜单语义。不改全局输入、最近在读、导航、开书、封面或排序。

## Architecture Impact

none

## Acceptance Criteria

- [x] 窄屏与桌面的同一搜索条件、同一视图下，进入和退出不改变头部高度、排序行或同一册书的纵坐标；深滚动末行可就地退出，不滚回顶部。
- [x] 搜索同排收为图标，查询保留且可展开再编辑；减少动态时直接改变状态。视图图标对应当前视图，选择图标及完成按钮可用键盘操作。
- [x] 可见结果全选并更新数量；改查询后被隐藏的书不再处于选择中，退出清空选集但保留查询。短点在选择态不误开书，收藏和移出仍按所选范围执行并保留确认语义。

## Files And Steps

依赖父候选 `24d583ad`，实际远端主线为 `6c67a760`。先用现役生产浏览器夹具记录改前几何，再修改 `LibraryView.svelte`、同一浏览器入口和直接受影响的原生脚本。

## Checks

- Svelte 类型检查与生产构建；Chromium `reader-app.browser.mjs --shelf-entry`、`shelf-sort.browser.mjs` 与 `android-context-menu.browser.mjs`。
- Linux Bash、Android PowerShell 驱动语法；以 `24d583ad` 为基底的候选门。
- 父任务接手独立审查，运行 `bash scripts/check-reader-linux.sh --shelf --application "$candidate"`，并按项目流程在 PCT-AL10 同签名试装。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要独立审查或真实目标操作时交给父任务。

## Rollback

回退本切片提交即可；不变更书架数据和会话格式。

## Approval

用户批准书架选择工具栏与视图图标切片；不推送，不发版。

## Result

- **Iteration 1 — 红证据：** `24d583ad` 的生产构建中，选择态给 sticky 头部临时增加了上下各 6 px 的内边距。360 px 网格的头部高从 160 变 172 px，排序行 y 从 126 变 132 px，同一本书 y 从 192 变 204 px；1440 px 对应 160→172、148→154、224→236。窄屏和桌面截图可见同样的纵向位移。两态不同的底部留白还会改变长书架在底部的最大滚动位置。
- **Iteration 2 — 实现和复验：** 统一标题、视图／选择区、搜索／批量区和排序行；sticky 不增加流内占位，头尾留白一致。搜索只对本行可用宽度做 180 ms 过渡；收起后输入退出 Tab 顺序，展开时聚焦原生输入，使用一处清空按钮。旧排序键盘测试按实际新焦点顺序继续遍历全部排序按钮。
- **Chromium 结果：** 360 px 与 1440 px 的网格和清单三态几何一致。网格恢复基底的 160 px 头部、126／148 px 排序行与 192／224 px 同书 y；带查询清单的同书 y 分别恒为 283.5／313.5 px。在实际触点长按末行，从可见坐标点击「完成」，滚动位置、末行位置与焦点保持；查询收缩、重新展开、可见结果全选和确认范围均通过。Svelte、生产构建、排序及 Android App Chromium mock 专项通过。
- **Remaining delta / stop reason：** Linux 与 Android 脚本已对齐，子任务仅验证脚本语法；原生、真机及独立审查按分工交接。

## Review

Astra 独立审查 `538068ea` 后准入 Linux／PCT 复验。审查发现专用 AVD 的书目定位器仍指向已删除的旧区域，且仅凭书目存在不能证明排序已选中；已改用「全部藏书」中唯一夹具和选中控件断言。通过 PowerShell AST 及脱离设备的 XML 正反例；未运行 AVD。

## Evidence And Residual Risks

实测产品候选 `92f85322`；后续仅修正 Linux 检查对搜索位移结束的等待。Linux WebKitGTK/X11 的 `--shelf` 通过原生导入、清单、查询、选择进出几何、重新聚焦搜索、全选可见结果与开书返回。PCT-AL10（Android 10／Huawei WebView 114）同签名覆盖后，网格、清单三态的书架标题、排序行及同册坐标与高度相同。两册全选后把查询收窄至一册，移出确认只列该公开册，真机上实际取消。滚到末行长按，直接点「完成」，题名像素纵范围三态同为 1649–1688，随后短点同一册正常开书。深滚处设备辅助只返回 WebView，未用该次快照证明焦点；浏览器专项验证了回焦。

本地收据在 `artifacts/local/shelf-selection-toolbar/`。复盘：两端只构建一次，复用上轮公开样书。Linux 壳 5.4 秒、专项 6.3 秒，Android 构建约 1 分 30 秒、网格与清单的实测几何约 15 秒。等搜索展开结束再点击全选，避免 WebKitGTK 点击尚在移动的控件；设备输入已执行但快照解析失败时先读当前结果，不重放动作。未运行 Windows WebView2、模拟器或全量。

**PCT-AL10 最小复验：** 复用 [Atha Cover QA](shelf-cover-artwork.md#checks) 与 [Atha Shelf Sort QA](shelf-bidirectional-sort.md#checks) 的公开 EPUB。用同一 ASCII 查询，在网格、清单分别进入选择，确认同册 y 不变、导入隐藏、视图图标与当前视图一致；展开搜索并用输入法改查询，核对全选和移出确认只包含当前已选结果，再取消确认。清空查询，滚到末行长按，从当前位置点「完成」，短点同一本确认仍可开书。
