# 书架五项双向排序

## Status

implemented

## Problem

旧「阅读进度」与「最近添加」都按导入时间排列。旧会话会恢复仅收藏、标签等筛选；只移除按钮会让部分藏书继续隐形。

## Scope

在同一书架提供书名、作者、阅读进度、最近添加、收藏五项排序。移除书架筛选 UI 和会话条件，保留全文字匹配、元数据、批量整理、网格／清单、开书返回及独立的「最近在读」。不改封面、分组、导航、阅读记忆或抽屉行为。

## Architecture Impact

none

## Acceptance Criteria

- 同项再次点击反向；切换到另一项用其默认方向：书名／作者 A–Z、进度高到低、添加新到旧、收藏在前。拼音、数字自然排序和同值顺序稳定。
- 进度只用当前 Edition 和已保存 Locator 匹配的百分比；未知双向在底部，即使标为已读完。收藏只重排，不隐藏或使用收藏时间。
- 旧书名 Z–A 保留为书名反向；旧最近阅读回书名默认；退出筛选不清空正常会话、搜索、元数据或开书来源。
- 排序用紧凑的 Fluent 式按钮组，选中有底线和方向，窄屏可横滑，键盘可聚焦全部五项。开书返回保留查询、布局、方向和实际焦点。

## Files And Steps

依赖父候选本地 `dda7b7cc`（首开、复制、标注、原生菜单）；开工时 `origin/main` 为 `6c67a760`。只提交书架切片供父候选拣选，正式提审按实际 PR 基底重做候选门。先取旧排序及隐藏状态的最小反例，再改书架投影、会话和排序栏，最后对齐浏览器与原生检查入口。

## Checks

以下记录对应当时的五项排序候选。现行范围和原生复跑入口见[在全部藏书与收藏之间切换](shelf-favorites-switcher.md)。

```bash
node --test reader/app/tests/shelf-{browse,reading,session}.test.ts reader/app/tests/library-organization.test.ts
pnpm --dir reader/app check
pnpm --dir reader/app build
node reader/app/tests/shelf-sort.browser.mjs
node reader/app/tests/reader-app.browser.mjs --shelf-entry
bash scripts/check-workflow.sh --base dda7b7cc
```

Windows 驱动的 Chromium 夹具：在根目录用 `node --input-type=module` 导入 `./reader/app/node_modules/playwright/index.mjs` 的 `chromium` 与 `./reader/app/tests/windows-library-shelf.browser.mjs` 的 `runBrowser`，将独立 `chromium.launch()` 实例及截图目录传给 `runBrowser(browser, directory)`，结束后关闭实例。它复用导入、两向排序、收藏写入、搜索、开书返回和移出检查。实际 WebView2 仍用原 PowerShell 包装入口。

### 父候选真实目标验收

先在合成候选运行 `bash scripts/check-reader-linux.sh --shelf --application "$candidate"`，核对隔离导入、收藏双向不隐藏、窄窗列表、原生跨文档打开与返回焦点，以及 AppLog 隐私。PCT-AL10 由父任务按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)同签名试装。

```bash
node reader/app/tests/fixtures/shelf-sort.mjs artifacts/local/shelf-bidirectional-sort/public-books
python3 reader/app/tests/fixtures/shelf-sort-epub.py \
  artifacts/local/shelf-bidirectional-sort/public-books \
  artifacts/local/shelf-bidirectional-sort/pct-epubs --series 'Atha Shelf Sort QA'
```

以上生成同一组原创 FB2 和 EPUB，目标目录需为空或不存在。PCT 系统文件选择器的 FB2 项呈禁用态，真机用 EPUB 承载相同的标题、作者与章节。按文件号依次导入，在书架搜 `Atha Shelf Sort QA`，只看这五本；ASCII 检索词可直接由设备工具输入。切清单，分别把 1、2、4 号书打开到第 8、1、1 节；若第 1 节尚未写出进度，先跳第 2 节再回第 1 节。返回书架后读实际百分比（每节一页时为 80%、10%、10%）。3、5 号不读，收藏 1、3 号。各项再点一次的预期：

| 排序     | 默认（文件号） | 反向（文件号） |
| -------- | -------------- | -------------- |
| 书名     | 1、2、3、4、5  | 5、4、3、2、1  |
| 作者     | 2、4、3、1、5  | 1、3、2、4、5  |
| 进度     | 1、2、4、3、5  | 2、4、1、3、5  |
| 最近添加 | 5、4、3、2、1  | 1、2、3、4、5  |
| 收藏     | 1、3、2、4、5  | 2、4、5、1、3  |

收藏两向均五册；清空搜索时总数也不因收藏排序变化。留在反向和清单下，从结果开书再返回，核对同一查询、方向、清单与来源焦点；展开独立「最近在读」并打开有进度的一册，从原位置继续。Linux 旧会话需要补验时只在隔离 WebView 用同一个会话键 `atha.app.shelf.session.v1` 写入旧 `sort: "title-desc"` 和不会命中任何书的 `filters: { favorite: true, tags: ["不存在"] }`，重新加载应显示全部、书名反向；旧 `"recent"` 应回书名默认。完成但 Locator 不匹配的百分比由 Chromium 和单测专门构造；手机只验真实读进度和无记录的未知，不注入用户书库。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 需要真机、原生候选或超出批准范围时交父任务。
- Per-iteration receipt: 记入 Result 与 Evidence And Residual Risks。

## Rollback

仅回退本切片，无书库数据迁移。已写回的新会话继续保存查询、视图和位置；退役过滤条件不还原。

## Approval

用户已批准并恢复本切片，父任务转交已定方案。

## Result

- Iteration: 1
- Review findings: 在基底 `dda7b7cc`，80% 最早导入、10% 最晚导入、已读完但未知进度居中导入。旧「进度」和「最近添加」都给出 10%、未知、80%；旧会话的仅收藏及标签把三册藏成一册。
- Repair: 两向比较只反转主键，缺失末置，按书名与 Edition ID 稳定打破并列；删除筛选投影与入口，在同一会话键读取旧值。浏览器开书往返用变化后的匹配百分比触发重排，核对焦点仍是原来的书。
- Validation cases: 10 项定向单测 0.17 秒；类型检查 3.71 秒（无诊断），构建 3.43 秒；Chromium 排序专项 3.90 秒（1280 / 360 px，另实测 320 px 触摸横滑、Tab 滚入和 Space 操作）；Windows 驱动的 Chromium 夹具 4.90 秒。已查看桌面与窄屏实图；Bash、ShellCheck error 级和活动 JS 路由语法通过。耗时是本地检查时间。
- Remaining delta: 父任务独立审查、Linux 原生和 PCT-AL10 真实目标验收；Windows 原生仍待其目标机。
- Evidence level: Node、Svelte / Vite 和 Chromium；Linux / Windows 路由静态对齐。
- Stop reason: 交接单提交到依赖候选，不操作父工作树、原生或真机。

- Iteration: 2
- Review findings: 主浏览器回归会在点击已删除的筛选按钮时超时，后面的阅读流程无法运行。
- Repair: 同一书架入口改验收藏正反向均不藏书，恢复默认书名顺序后保留清单／网格切换和开书；新增 `--shelf-entry` 复用同一段检查。
- Validation cases: 复用 `6a615024` 已构建产物，只跑 `--shelf-entry`，3.31 秒通过。
- Remaining delta: 候选的 Linux WebKitGTK 和 PCT-AL10 原生验收。
- Evidence level: 生产前端构建上的真实 Chromium 交互。
- Stop reason: 已修复唯一审查阻塞，进入原生专项。

## Review

独立审查 `6a615024` 发现主浏览器回归的必经路径仍触发已删除的筛选入口；第二轮修复关闭了唯一提交阻塞。

## Evidence And Residual Risks

实测产品候选 `19e8aa02`。Linux WebKitGTK／X11 的 `--shelf` 通过收藏双向、清单、搜索、开书返回状态与 AppLog 隐私检查。PCT-AL10 Android 10／Huawei WebView 114 同签名覆盖，五本公开 EPUB 的十种实际次序全部匹配表格；未知进度两向置底。反向收藏下开书返回保留查询、清单、方向及原书焦点；从「最近在读」回到第 8 节。真机本次搜索原系列的「书架」前缀；后来补了同一夹具的 ASCII 系列选项，已验证五个 EPUB 的封装、标题、系列及各十节。Windows WebView2 未实测。旧筛选退役不改书籍分类、收藏、读完状态或持久阅读记录。

基线与实测收据在本地 `artifacts/local/shelf-bidirectional-sort/`。复盘：Android 与 Linux 各构建一次，Linux 复用同一 dist；Linux 壳 6.9 秒、真壳专项 5.4 秒，Android 构建 2 分 33 秒、十种排序检查 22.7 秒。准备夹具时改用 EPUB 和 ASCII 检索词，避免文件选择器拒绝 FB2 与注入中文两类重复操作。未跑全量。
