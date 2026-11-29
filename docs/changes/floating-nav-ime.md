# 窄屏悬浮导航与 Android 键盘避让

## Status

accepted

## Problem

窄屏主导航是一条贴边底栏。Android 宿主在软键盘出现时缩短 WebView，固定在底部的导航因此会上移到键盘上方。

## Scope

只改窄屏导航的外观、布局和软键盘避让，以及同一底部区域的最近在读按钮与内容间距。桌面侧栏、导航入口与当前项、系统 Back、搜索和最近在读状态、抽屉及封面接手保持原契约。不做动态玻璃，不改系统权限或其他输入框行为。

## Architecture Impact

present

- **目的与场景：** 旋转期间，已确认的 IME 收起且 WebView 回到完整窗口后才恢复导航；仅有搜索焦点与缩窗、未确认 IME 时，失焦即按当前尺寸恢复。
- **接口：** `MainActivity` 在既有同源主框架 `AthaSystemBars` 的几何消息中增加 `hostWidth` / `hostHeight`（设备像素）。两项取自未应用子 WebView 键盘 margin 的 `ReaderWebViewHost`，随 inset 或宿主尺寸变化发送。原生 margin、权限和消息入口不变。
- **取舍与复查：** 旋转后首次见到的 DOM 高度可能已被压缩，不能用它作完整窗口基线；也不能用固定延迟代替布局恢复。复用 host 的实测宽高；无桥时保留聚焦期视口观察，没有原生旋转尺寸确认。用 Chromium 交错投递三种信号顺序，PCT-AL10 验证真实宿主与 IME 时序。

## Acceptance Criteria

- [ ] 320–390 CSS px 和短横屏中，浮岛整体位于安全区内；三个入口可读、可命中、有可见焦点，每个触控区至少 44 × 44 CSS px。宽屏仍为原侧栏。
- [ ] 窄屏搜索打开软键盘时，主导航不先移到键盘上方。输入仍可见、可编辑，导航和底部留位同时退出；键盘收起后恢复导航，不清除查询，不改变原有 Back 顺序。
- [ ] 已确认 IME 时旋转，导航和 FAB 在横屏完整布局恢复前不出现；仅硬件键盘搜索缩窗时，失焦即恢复，下一次软键盘仍在首次收缩时隐藏它们。
- [ ] FAB 在正常状态与浮岛分开，键盘收起后恢复；抽屉仍按原路径关闭并回焦，从抽屉开书时原位封面交接不变。

## Files And Steps

父候选 `15bb69f35945ad9a516c53adf687b8bfa31528fc`，包含最近在读 `243c3db3`。复用窄屏布局 token 和 Android 几何消息；搜索期间以视口收缩保护异步消息前后的过渡。更新 `NavRail.svelte`、底部空间的直接消费者和现有浏览器专项。

## Checks

- Android insets 定向 Chromium：安全区壳体与控制项、模拟键盘打开及恢复、焦点、搜索和 Back。
- 书架入口与最近在读专项：窄屏、短横屏、宽屏、抽屉与原位封面接手；Svelte 检查、生产构建和候选文档门。
- 真实 WebView 验收及独立审查交还父任务。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 候选交还父任务做独立审查及 Linux WebKitGTK / PCT-AL10 验收。

## Rollback

回退本切片提交；无状态迁移。

## Approval

用户批准 Atha 界面优化计划中的窄屏静态玻璃导航和手机搜索键盘避让切片；本轮只在隔离分支本地提交。

## Result

- **Iteration 1 — 基线与红证据：** 父提交通过当前 Android insets runner。还原历史整壳断言则失败：390 × 844 视口的旧底栏为 `(0,748,390,96)`，横向贴边且延伸到视口底。该断言不适用于 `243c3db3` 明确记录的贴边设计；实际 IME 缺陷独立复现：搜索聚焦后将高度缩到 488、暂不投递桥消息，旧底栏立即上移至 `y=392`。
- **Iteration 2 — 修复与定向复验：** 共享浮岛及 FAB 的间距，既有桥消息和搜索时的视口收缩信号共同控制显示；IME 可见期间释放书架尾部留位。恢复 Android 整壳安全区断言并保留三个触控区检查；书架入口旧贴边断言在候选上因 `x=12` 失败，更新为明确的悬浮边距、无 backdrop blur 和 FAB 12 px 分离检查。
- **浏览器绿证据：** 320 × 640、390 × 844、740 × 328：浮岛距系统底部安全区 10 CSS px，FAB 与浮岛相隔 12 CSS px，三个入口均可命中。320 px 末行可滚到 FAB 之上。两种桥消息／视口变化顺序均通过；实际搜索框可见且保持焦点，恢复前不提前露出导航；原桥关闭时的搜索失焦和查询保留不变。360 × 760 的无桥模拟收起后保持输入焦点。书架入口和最近在读六项通过，原位冷图、取消和坏图像素分别为 2942→2942、9751→9751、9751→9751。检查 1280 × 820 侧栏、窄屏深浅主题及横屏实际截图。
- **Iteration 3 — Astra 发现与红证据：** `ed03aa16` 将带键盘转横屏的 202 CSS px 当作完整高度，收到旧宿主尺寸的 `false` 时导航和 FAB 提前出现。硬件键盘搜索同宽从 844 缩为 750 且未收到 `true` 时，不论是否有一次 `false`，失焦后两项仍隐藏。
- **Iteration 3 — 修复与绿证据：** 用宿主宽高确认已知 IME 的恢复；未获 IME 确认的收缩只在搜索聚焦期间有效，失焦即以当前尺寸重新建立基线。现有 Android Chromium runner 通过宿主尺寸先到、WebView 恢复先到和 `false` 先到三种顺序；两种硬件缩窗顺序均能在 750 px 恢复，下一次软键盘从 750 收缩到 749 px 时即隐藏，关闭过程中到 749 px 仍不恢复。带桥的搜索关闭失焦、查询保留、后续 Back 和无桥回退通过。Svelte 检查、生产构建、`./gradlew --offline --console=plain :app:compileUniversalReleaseKotlin` 通过。没有重复未改动的书架入口或开书专项。
- **剩余差异与停止条件：** 本地 Chromium 与 Kotlin 编译通过；父任务复核增量并验收 Linux WebKitGTK / PCT-AL10。真机键盘和宿主布局消息的实际时序尚未取证。

## Review

Astra 对 `ed03aa16` 提出带键盘旋转与未确认缩窗失焦两项阻塞，Iteration 3 已复现和修复；增量独立复核由父任务安排。

## Evidence And Residual Risks

Chromium 截图和命令输出保存在实现工作树的 `artifacts/local/floating-nav-ime/`。最耗时的是最近在读六项与书架入口，各约 17 秒；Svelte 检查约 5 秒、生产构建约 3.4 秒、Android insets 约 2.8 秒。复用同一 dist、现有 Vite / Playwright runner 和抽屉像素夹具；安装只用锁定依赖的本地缓存。未运行全套回归、原生壳、真机或模拟器。

Iteration 3 的 `iteration-3-red.log`、`iteration-3-green.log` 和 `iteration-3-kotlin.log` 位于同一目录；分别为父候选红证据、修订 Chromium 结果与 8.9 秒的定向编译。未构建 APK。无桥仅验证同宽同向的视口收缩、恢复和失焦；没有原生数据可确认无桥设备转屏时的新全高。

### 父任务原生验收

- **Linux WebKitGTK：** `bash scripts/check-reader-linux.sh --shelf`；已有当前候选可执行文件时加 `--application "$candidate"`。该门在隔离书库做 360 CSS px 书架往返；另在同一候选核对窄屏三个入口与焦点轮转、宽屏原侧栏，以及缩窄后 FAB 与浮岛分开。
- **PCT-AL10：** 按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)确认型号、serial 和签名。获准同签名覆盖后，试用签名入口为 `mise run android:run -- --device "$serial"`。用公开样书，竖屏聚焦搜索并输入，保持键盘时转横屏，再按系统 Back 收键盘；短录屏逐帧核对导航和 FAB 未在压缩视口出现、恢复时直接回到正确位置，且搜索框可用、查询保留。在横屏重新弹出、收起一次。若有硬件键盘和可放缩窗口，关闭软键盘后聚焦缩窗，再点出搜索框，应就地恢复；下一次软键盘首次收缩仍隐藏。最后从抽屉打开已有非首页 Locator 的样书，核对封面交接、原页及返回 FAB 回焦。
