# 书架完整封面与单行书名

## Status

implemented

## Problem

书架和「最近在读」把所有封面裁进同一个 5:7 圆角框，封面图案和边角被吃掉；长书名在网格和抽屉换行。仅改缩略图会让开书克隆在第一帧变形。

## Scope

沿用书架网格、清单及「最近在读」的入口和尺寸基准，等比显示整张原图、方角，书名一行；标题的完整文本及现有桌面提示仍可用。保留收藏、进度、触控与键盘回焦。只调整显示和同文档封面接手，不改书源、自定义封面、排序、导航、阅读记忆或其他抽屉行为。

## Architecture Impact

none

## Acceptance Criteria

- 横向、纵向与极窄的封面在原有尺寸上限内完整显示，边角无裁切，不给矮图补画统一背景；无封面、坏图有可识别占位。
- 窄屏网格、清单和「最近在读」长书名不挤掉进度或收藏；原有书目仍可点击、键盘打开及返回。
- 冷图与抽屉仍等到可绘制克隆才交帧，从原封面的实际位置和大小开始；翻盖承接真实单页／对页，不改已有 Locator、页眉页脚、取消、减少动态和桌面跨文档打开。

## Files And Steps

直接基于父候选 `85062818`（包含已双端验收的排序 `19e8aa02`），开工时 `origin/main` 为 `6c67a760`。先用带四色边标的公开原创图在旧候选取证，再改共享封面、书名和同文档动画；仅提交本切片供父候选拣选。

## Checks

```bash
pnpm --dir reader/app check
pnpm --dir reader/app build
node reader/app/tests/reader-first-open.browser.mjs
node reader/app/tests/reader-app.browser.mjs --shelf-entry
bash scripts/check-workflow.sh --base 85062818
```

### 父候选原生验收

Linux 先用 `bash scripts/check-reader-linux.sh --shelf --application "$candidate"` 验证原生跨文档往返；Linux 和 PCT-AL10 可共用两个原创 EPUB：

```bash
books=artifacts/local/shelf-cover-artwork/public-books
fixture=reader/app/tests/fixtures/shelf-cover-art.mjs
mkdir -p "$books"
for shape in landscape portrait; do
  node "$fixture" "$shape" | magick svg:- "PNG24:$books/$shape.png"
  python3 scripts/tests/reader-linux-epub.py "$books/Atha Cover QA $shape.epub" \
    --title "$(node "$fixture" "$shape" --title)" --cover "$books/$shape.png"
done
```

导入两本 EPUB，搜索 `Atha Cover QA`。网格与清单都应看到红上、黄右、蓝下、紫左，图案中的圆仍为圆，横图矮、竖图高，四角不圆；窄窗口或手机下长标题为单行。收藏其中一本并阅读到第 2 节，从书架打开、返回，再从「最近在读」开回同一位置。PCT-AL10 用首次／重开对照的离散画面核对：原位抬升，不出现统一白框，不先变形；另在抬升中返回，确认可继续打开另一本。Linux 桌面走原生跨文档，不要求封面抬升。已有同身份试读本时可给生成器传不同版本的 `--title`，无需清空书架。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要真实目标操作、发布或超出批准范围时交父任务。
- Per-iteration receipt: 记入 Result 与 Evidence And Residual Risks。

## Rollback

只回退本切片；无需恢复或转换任何图片和书库数据。

## Approval

用户已批准方角、原图完整原比例及书名一行，父任务转交已定范围。

## Result

- Iteration: 1
- Review findings: 基底 `85062818` 的 1100 px 网格把 16:9 横图、2:3 竖图和 1:6 极窄图都画成约 173 × 242 CSS px。24 个边缘／角落取样点有 16 个未显示预期颜色：横图左右边丢失、极窄图上下边丢失、三册四角均被切成圆角。
- Repair: 已解码图像的比例决定真实画面尺寸，旧 5:7 盒只作限幅和占位；收藏、进度放在画面外。过渡用测得的原图矩形作为首帧，纸面继续用真实分页测量。长标题用 CSS 省略，保留完整文本和现有桌面提示。
- Validation cases: Svelte 检查 3.84 秒（无诊断）、Vite 构建 3.37 秒；Chromium 首开定向 15 个用例分批约 30 秒，涵盖 1100 / 320 px 网格、清单、单双页、慢图与抽屉、坏图／无图、取消、减少动态、恢复 Locator 和开书错误；现役书架入口 3.28 秒。已查看变更前后、窄屏和过渡的实际画面。Bash 语法及 ShellCheck error 级通过。
- Remaining delta: Astra 独立 review，Linux WebKitGTK 和 PCT-AL10 合成候选。
- Evidence level: Chromium 绘制像素与几何；Svelte / Vite；两本公开 EPUB 的封装、封面尺寸与 PNG 字节一致性。
- Stop reason: 本地切片交父任务独立审查与双端原生验收。

## Review

Astra 独立审查 `467bda6d` 后准入原生验收。按审查建议保留网格开书按钮的收藏与进度描述，完整书名仍是按钮名称。Svelte 检查无诊断；只重跑受影响的 `artwork`（2.69 秒），实际绘制与状态描述通过。

## Evidence And Residual Risks

在 320 px 四列网格，横、竖和极窄图分别约 51 × 29、48 × 71、12 × 71 CSS px；清单保持原 44 px 缩略图宽上限。三种比例的四边、四角通过取样；冷图留在书架 7,375 → 7,375 个绿色 CSS 像素，抽屉留在原位 2,942 → 2,942。两处接手第一帧与来源的左、上、宽、高偏差均小于 1 CSS px；单页与对页从实际纸面开始，书脊、顶边和纸幅偏差均小于 1 CSS px。复用生成器制作的 PNG 原本打包，不将测试制品或用户数据提交。截图与日志在本切片工作树的 `artifacts/local/audits/reader-first-open/`，属于 Chromium 证据；桌面跨文档、PCT 原生过渡观感需对应目标确认。

实测产品候选 `2bc9439a`。Linux WebKitGTK/X11 在 1000 × 760 CSS px 下，两本不同宽高比 EPUB 的网格、清单共 32 个边角像素命中原图颜色；书名均一行，原生跨文档重开恢复到同一 Locator。既有 `--shelf` 入口也通过。PCT-AL10（Android 10、Huawei WebView 114）同签名覆盖后，两本的网格、清单双端实图均无裁切；横版首开／重开、竖版从清单及抽屉抬升的离散画面均保留原封面且没有白色替身。竖版保留收藏、进度和返回焦点；最近在读回到第 2 节 1/19 页，系统返回可退出抬升并打开另一册。图片取样只验证画面，不测帧时长。

本次各原生平台只构建一次。Linux 壳约 8.3 秒、书架与图像专项各约 5 秒；Android 构建 1 分 43 秒。复用同一组带四色边的 EPUB、Linux 隔离壳和手机开书取样脚本。像素检查要等封面淡入到 1，再按实际矩形在边内取样；不能把淡入或缩略图边宽误判成裁切。原生收据在 `artifacts/local/shelf-cover-artwork/`。未跑全量。
