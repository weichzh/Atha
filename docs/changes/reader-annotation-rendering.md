---
description: 让已保存的正文标注可见且可点击，移除无实际动作的更新入口。
---

# 阅读正文标注可见性

## Status

accepted

## Problem

在主线 `6c67a760` 的等价标注代码上，PCT-AL10（Huawei WebView 114.0.5.302）保存公开样本的 `AthaClipboard`、收起原生选区后，正文框像素没有变化；点原文却能打开已有标注菜单。Linux WebKitGTK 2.54.3 在相同场景已有暖色底。注册表存在不是绘制证据。菜单「更新」只清选区和重载消息。

## Scope

修复现有标注的正文投影与命中，保留原生选区和可用的 WebView 原生高亮，移除「更新」。不调整其他选区动作、用户样式选项、翻译、右键、书籍权限、Locator、Message 或 SourceSnapshot。

## Architecture Impact

present

- 目的：标注跟随原生正文绘制；保存、位置解析和点击不以 CSS 支持检测为前提。
- 受影响的接口：标注 Range 投影保留在 ReaderEngine；Interaction 可在普通正文短按时交给命中的标注，未命中按原方式处理。
- 取舍：在 Chromium 114 先对比闭合 Shadow DOM 的变量与字面色。字面色有效时，保留原生绘制，不引入几何图层、样式复制或资源权限。
- 复查触发：如 PCT-AL10 的闭合 Shadow DOM 字面色也不绘制，但 light DOM 正对照绘制，重新评估绘制策略。规范入口见 [CSS Custom Highlight](https://www.w3.org/TR/css-highlight-api-1/#processing-model)。

## Acceptance Criteria

- 点「标注」保存但不打开对话；选区和手柄收起后，唯一原文仍有可见底色。重开之后可以点同一处，打开相同 Message 的对话、查词或删除；没有「更新」。
- 翻页、滚动、排版或主题切换不产生错位与旧页印记；打开和关闭对话、删除标注后，正文对应投影更新。
- Linux 原生高亮正常，不双画；查找结果和活跃引用的角色、原文定位、普通选区与复制保持现状。

## Files And Steps

1. 用公开文本与同一高亮范围对比现有规则、字面色及 light DOM 正对照。
2. 将 Range 命中与绘制分开。先用最小原生修复；仅对原生不可用的范围补偿，不往正文写标记节点。
3. 移除无效按钮，验证像素与交互。依照现有流程在 Linux 和 PCT-AL10 验实际候选。

## Checks

定向浏览器像素与交互回归、受影响单测、Svelte 检查、前端构建和干净候选文档门。原生候选合成、独立审查与真机验收由父任务执行，不启动模拟器。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要改信任边界、操作真机或扩大产品范围时交回父任务。
- Per-iteration receipt: 记录于 Result；本机输出放在忽略目录。

## Approval

用户批准按界面方案逐片实现，本片只处理正文标注可见性和无效入口。

## Rollback

回退此切片即可撤销绘制与菜单变化，无需迁移数据。

## Result

### 第 1 轮：区分 Range 登记和实际着色

- 发现：隔离 Chrome for Testing 114.0.5735.133 的同字对照，闭合 Shadow DOM 的变量规则改变 0 像素，字面色改变 2,587 像素，light DOM 改变 2,620 像素。Chromium 149 三项均绘制。基线上真实阅读器回归也复现了保存正确、选区已收起、原文像素不变。
- 修复：在书籍 Shadow DOM 内分别为日间／暖纸及夜间指定字面色。保留标注、带笔记标注、活跃引用和查找各自的原生角色；不另画一层。
- 验证：Chrome 114 在相同正文框实际绘制。浏览器检查发现，重开后点击位于翻页区的标注仍被当成页边点击。
- 剩余：精确命中的短按优先；然后复核浏览器与真实目标。证据为隔离 Chromium 实际像素和交互。

### 第 2 轮：让正文标注短按先于页边翻页

- 修复：短按确实落在原文 Range 内时打开标注动作；未命中继续按页区处理。正文切换和关闭清理旧 Range。无法用原偏移校验时，只在原文唯一时显示标注。删除无动作的「更新」。
- 验证：Chrome 114.0.5735.133 和 Chromium 149.0.7827.55 均通过：只给正确的重复文本着色、选区收起后读到实际像素、翻页往返、重开、点原文、对话与回跳、改对页、切夜间及纵滚、删除无残底、复制新选区、歧义定位不误画。指针单测验证了边缘按标注、滑动仍翻页和原生选择保持优先。
- 检查命令：`mise exec -- pnpm --dir reader/app check`（约 3.9 s）与 `mise exec -- pnpm --dir reader/app build`（约 3.3 s）；`mise exec -- node --test reader/web/{interaction,selection,message-store}.test.mjs`（约 0.12 s）；用同一次前端构建运行 `mise exec -- node reader/app/tests/reader-annotation.browser.mjs`（新旧浏览器各约 3.5 s，旧版通过 `CHROMIUM_PATH` 指向隔离 Chrome）。
- 停止点：浏览器与定向单测通过。剩余为独立审查、Linux WebKitGTK 与 PCT-AL10 候选实测。

### 第 3 轮：跨段标注不占用行尾空白

- 发现：独立审查复现跨段 Range 含中间段落的整块矩形。真实正文回归在点击 `x` 同一行右侧空白后不能翻页；点 `x` 本身能开标注菜单。
- 修复：保留完整 Range 原生着色，短按与关闭菜单只核对选中文本片段的实际行框；菜单也定位在命中的那一行，原生实时选择逻辑不变。
- 验证：对比同一跨段夹具的文本命中与右侧空白翻页，随后在含已验复制修复的合成候选验两个原生目标。

## Review

- Astra 独立审查确认绘制、Locator、历史快照、信任边界与复制合成未发现阻塞；跨段误抢翻页由第 3 轮定向回归负责。

## Evidence And Residual Risks

- 基线：公开 Markdown 的 `AthaClipboard`，真机正文框 29,058 个 RGB 像素完全相同，但能够命中已有标注；WebKitGTK 基线可见。
- Chromium 114 对照定位到主题变量，不能替代华为 WebView 测量。隔离截图、运行日志保存在 `artifacts/local/reader-annotation/`。候选不新增绘制层；样式偏好另行处理。

### 原生候选复验

1. 使用[公开 Markdown](../../reader/app/tests/fixtures/atha-clipboard.md)（内容与上一片已上机的样本相同），只在该公开书上操作。在 Linux 复用隔离资料库或新建隔离资料库；PCT-AL10 按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)验证并安装含已交付复制修复的合成候选，同签名覆盖，保留数据。
2. 若该书已有基线纯标注，先点 `AthaClipboard` 复查新候选能否画出已保存标注，再通过菜单删除该测试标注，保留其余数据。浅色、同一字号和位置截标注前图。Linux 用鼠标拖选该词，PCT-AL10 用手指长按并校准两端手柄；点「标注」，不应打开对话。手柄和工具栏收起、正文恢复稳定后截标注后图；对齐同一个原文字框，检查可见暖色底。除了该词，整句末尾的 `marker.` 不应着色。如果 WebKit 选择读取返回零矩形，用实际注册 Range 的矩形或截图上先校准的文字框，不用原生 Selection 包围框。
3. 返回书架再打开；点暖色位置（即使在页边）应见「对话／查词／删除」，点同一行未标正文不应命中。打开对话核对原文为 `AthaClipboard` 并使用「跳回原文」。返回书架后再开可清除临时回跳标记；切夜间确认可读，删除后同主题同位置不剩底色。
4. 另选 `marker` 复制并粘到公开输入框，核对没有把上一条标注文字或标点带进来。浏览器多页夹具承担翻页、双列和滚动回归；只有长书的原生实测才可用作这三项的目标证据。
5. 如果 PCT-AL10 候选仍不画，先用旧包或候选的 debug WebView 在公开样本页运行 [三行对照探针](../../reader/app/tests/reader-highlight-probe.js)：以调试表达式执行文件全文并截图；执行 `athaHighlightProbe(true)` 再截图，对比返回的三个文字框；结束执行 `athaHighlightProbe.dispose()`。变量行不变而字面色行有像素差，继续检查候选书页样式应用；字面色行也不变而 light DOM 正对照变了，才研究闭合 Shadow DOM 内的绘制补偿。
