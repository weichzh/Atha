---
description: 让首开与重开从已见的书架封面连续交接到实际纸面。
---

# 首开书页与封面预览一致

## Status

accepted

## Problem

PCT-AL10 / Huawei WebView 114 新导入的公开 EPUB，首次和重开前都能看到绿色书架封面；首次早期出现白色预览板，重开早期已有封面。离散截图中的封面绿色像素分别为 0 和 582,332，中段均为 668,172；最终同为「卷首」。两次都从键盘聚焦的搜索结果进入，截图不测定帧时长。

## Scope

用户批准独立交付已确认的开书预览问题（界面优化方案 §4）。同文档书架入口自然承接实际正文；保留原生桌面跨文档开书、真实打开与 Locator、选区复制、标注、同书状态和资源信任边界。不加入右键切片，不延长动效掩盖等待，也不新增加载提示、持久数据或请求权限。实现基底为已验收复制与标注的合成提交 `a7b63939`；只交付其上的本切片增量，最终 PR 基底由父任务安排。

## Architecture Impact

none

## Acceptance Criteria

- [x] 本地：已绘制封面不让位于空白预览；首次和重开遵循同一顺序，展示原比例；慢图准备时保留来路，正文并行准备。
- [x] 本地：测得实际首屏几何后才翻开与放大，纸边、书脊、页眉页脚和单双页连续交接；首次与重开位置一致。
- [x] 本地：无封面、封面或开书失败、减少动态、等待中返回及随后换书均可恢复。
- [x] Linux 原生按跨文档路径复核书架往返；PCT 用新导入的公开样书对照键盘打开和收起时的首开／重开，并从最近在读恢复实际页。

## Files And Steps

1. 在浏览器构造已画书架封面与慢/失败的过渡图交接，检查实际像素。
2. 在同文档开书壳、过渡组件和 ReaderView 内实现最小修复，按测得的实际纸面交接，保留原生桌面路径。
3. 运行回归、窄/宽视觉验证、定向检查及候选门；交接独立审查与真机验收。

## Checks

本地最短路径：

```bash
mise exec -- pnpm --dir reader/app check
mise exec -- pnpm --dir reader/app build
mise exec -- node reader/app/tests/reader-first-open.browser.mjs
mise exec -- node --test reader/web/session.test.mjs reader/web/reader-state.test.mjs reader/app/tests/shelf-reading.test.ts
bash scripts/check-workflow.sh --base a7b63939
```

真实目标：给 Linux 合成候选运行 `bash scripts/check-reader-linux.sh --shelf --application "$candidate"`，走原生书架跨文档往返，不要求封面动画。PCT-AL10 按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)使用合成试用候选。复用父任务的公开样书；若已导入过，只生成 OPF 标题和标识不同的试读副本，不清空书架。聚焦搜索且确认封面已画，打开、返回不翻页、重开；再用另一新副本重复，打开前收起键盘并保留搜索。对比封面交接和「卷首」的纸边、页眉页脚；另翻页后返回、从「最近在读」抽屉重开确认续读与封面连续，等待中返回再打开另一公开样书确认取消。离散截图只核对画面，动作自然由手指试用判断。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要真机或超出批准范围才能关闭的差异，留待父任务和用户验收。

## Result

- Iteration: 1
- Review findings: 在 Chromium 只延迟克隆的资源响应，旧候选在同一截图窗口从 11,543 个绿色 CSS 像素变为 0；正文 ready 到翻盖前将窗口高度由 620 改为 844 CSS px，旧候选直接丢弃动效；零宽纸面仍能触发旧候选的全窗回退。页眉页脚此前只在动画结束后出现。
- Repair: 用 [HTML 图像解码](https://html.spec.whatwg.org/multipage/embedded-content.html#dom-img-decode) 成功信号交接封面；等待时保留书架原图，解码拒绝直接走既有阅读路径。翻盖前测量已分页的真实纸幅，等待有效尺寸；把页眉、页脚放进真实纸面。动效时序不变。
- Validation cases: 修复后慢图等待时仍有 11,543 个绿色 CSS 像素，正文已并行准备；首开与重开 Locator 相同。390 × 844 DPR 3 单页模拟 IME resize、1440 × 900 DPR 1 对页、零尺寸暂不可测、无封面与坏图、开书失败返回、减少动态和取消换书通过。开始交接时纸面左边、顶部与宽度偏差均小于 1 CSS px。18 项定向单测、公式稳定专项、类型检查和构建通过。
- Remaining delta: 独立审查、最终候选的 Linux 原生入口及 PCT-AL10 真机复验。
- Evidence level: Chromium 像素和几何、Node 状态单测、Svelte 类型与前端构建、自选基底候选门。
- Stop reason: 交给父任务独立审查及合成候选的目标验收。

- Iteration: 2
- Review findings: 初审在 `c9926f0e` 从「最近在读」抽屉开书时使克隆图像保持未就绪。原生抽屉关闭后，来源封面变为零宽，克隆就绪也无法抬升；同一区域的封面色像素从 10,285 降到 1,033。
- Repair: 原生抽屉按原路径关闭；仅在所选封面等待接手时，将同一 DOM 留作不可交互的画面，离开顶层后由开书的返回按钮获焦。克隆接手、取消或失败即释放画面；桌面跨文档路径不进入此状态。
- Validation cases: 抽屉区等待前后均为 10,285 个封面色 CSS 像素，原图位置不变；释放慢图后原地抬升一次，读到原页、原 Locator。普通 Escape 关闭回焦、等待中用可点击的返回按钮取消再换书、坏图、减少动态通过。四个抽屉场景 8.3 秒，既有十个开书专项场景 19.7 秒，类型检查 4.1 秒、构建 3.7 秒。时间是本机检查的用时，不是开书延迟。
- Remaining delta: 独立复核、Linux 原生跨文档入口与 PCT-AL10 原生抽屉交接。
- Evidence level: Chromium 实际像素、焦点、取消、定位及单／双页；Svelte 类型和 Vite 构建。
- Stop reason: 将独立修复提交交父任务复核，再合成一份真实目标候选。

## Review

初审发现「最近在读」抽屉抢先关闭导致开书封面丢失。独立复核 `c80993ad` 后关闭该阻塞：封面有画面、抬升一次，取消与晚到解码不覆盖下一本书。

## Evidence And Residual Risks

基线取证为 `ffcf3610`；合成候选 `289a5512` 含已复核的本切片及右键修复。Linux x86_64 WebKitGTK/X11 原生书架打开首屏、返回及状态恢复通过。PCT-AL10（Android 10、Huawei WebView 114.0.5.302、arm64）同签名覆盖后，用两本新导入的公开副本对照：键盘打开和收起时，首开及重开均拍到有图封面和实际卷首，未观察到白色替身；从「最近在读」打开有抬升，回到第 2 节的 1/19 页。抬升中使用系统返回可回到书架，未被迟到结果覆盖。手机证据为离散画面和页状态，不测帧时长。原生回执在 `artifacts/local/reader-first-open/`。若回归，仅回退本切片提交；不迁移数据。

既有 `android-reader-insets.browser.mjs` 在候选、原基底均于开书前的书架 `.nav-shell` 尺寸断言失败（390 × 96，x=0）；该断言未进入阅读阶段，不能作为整套原生避让已通过的证据。本切片只对开书几何做定向模拟，原生 IME 和系统栏由手机试用复验。
