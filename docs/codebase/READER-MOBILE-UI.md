---
description: 现代极简书房无框线前端的代码位置、结构、尺寸和手工调整入口。
---

# 阅读界面代码地图

本文只说明当前产品前端界面代码放在哪里、结构怎样工作，以及手工调整时应改哪些组件与样式变量。阅读数据、EPUB、Locator、搜索、标注和持久化语义仍以 `architecture/READER-CORE.md` 为准；无框架静态兜底模板 `reader/atha-reader.html` 仍沿用 `reader/web/app.mjs` 独立组合方式。

## 文件位置

| 文件                                                                                                        | 负责内容                                                                                                |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `reader/app/src/main.ts`、`App.svelte`、`lib/data/back-stack.ts`                                            | 阅读入口、首屏外观预置、Android/Web 同文档开书、键盘与原生返回分发                                      |
| `reader/app/src/lib/components/BookOpeningCover.svelte`、`lib/data/open-transition.ts`                      | 同文档开书：克隆封面解码后接替原图，测得真实纸幅才沿书脊翻开，等比放大正文及页眉页脚                    |
| `reader/app/src/lib/components/NavRail.svelte`                                                              | 悬浮玻璃左侧导航轨（>= 900 px）与贴底的图标加标签导航（< 900 px）                                       |
| `reader/app/src/lib/components/LibraryView.svelte`、`BookCover.svelte`                                      | 无框线书架、双向排序与搜索、网格/清单、崩溃恢复、拖放导入与桌面单书菜单                                 |
| `reader/app/src/lib/components/RecentReadingDrawer.svelte`                                                  | 最近在读浮动按钮、原生模态抽屉、把手手势与开书时原位保留封面                                            |
| `reader/app/src/lib/components/MemoryView.svelte`、`SnapshotPreview.svelte`                                 | 记忆：全文检索、密度切换、筛选排序、选择复制、最近翻阅与原文／快照                                      |
| `reader/app/src/lib/components/AppSettingsView.svelte`、`ConfirmDialog.svelte`                              | 分组设置、应用外观、全书阅读默认重置、离线词典与完整 `.atha-data` 备份/恢复/存储分类统计                |
| `reader/app/src/lib/components/ReaderView.svelte`                                                           | 经典与极简阅读控件、独立进度浮层、`directory` 目录/书签/搜索工作区与快捷键响应                          |
| `reader/app/src/lib/components/NotesWorkspace.svelte`、`MessageComposer.svelte`、`MessageActionMenu.svelte` | 竖屏两页/横屏 `A+B` / `A+B+C` 笔记对话工作区、按需 Tiptap/Markdown 输入器与 `@floating-ui/dom` 消息菜单 |
| `reader/app/src/lib/components/ReaderSettingsDialog.svelte`、`CssModulesPanel.svelte`                       | 全书默认、本书覆盖与 32 模块 CSS 管理/CodeMirror 实时编辑弹窗                                           |
| `reader/app/src/lib/components/SelectionPill.svelte`、`DictionaryCard.svelte`、`StructuredLightbox.svelte`  | 正文选区悬浮动作胶囊、离线查词浮卡与图片/公式/表格/代码安全灯箱查看器                                   |
| `reader/app/src/lib/engine/reader-engine.svelte.ts`、`preferences.ts`、`kernel-globals.ts`                  | `ReaderEngine` 状态机与 `reader/web/*.mjs` 内核最小 DOM 桥接、阅读偏好同步与遥测上报                    |
| `reader/app/src/lib/data/{runtime.ts,library-adapter.ts,message-adapter.ts,demo-seed.ts}`                   | Tauri 原生 IPC 与浏览器预览演示数据的双模式适配器                                                       |
| `reader/app/src/styles/{tokens.css,app.css,book-theme.css,book-reader.css}`                                 | 暖纸墨色调语义 token、无框线应用壳样式与书内安全排版样式                                                |
| `reader/web/*.mjs`、`reader/web/style-module-package.mjs`                                                   | 书页内容校验、Locator、分页、交互、会话、导航、书签、搜索、统计、消息适配与样式包 codec                 |
| `reader/app/src-tauri/src/{lib.rs,desktop_open.rs,library_commands.rs,telemetry.rs,protocol.rs}`            | Tauri 组合根、单实例文件关联热打开、书架 IPC、遥测白名单与受控书本/封面协议                             |

## DOM 结构

当前产品壳在 `main.ts` 挂载 `App.svelte`：

```text
tauri://localhost/（或未带阅读参数的浏览器预览）
├─ NavRail（桌面左侧悬浮玻璃轨 / 窄屏贴底导航）
└─ LibraryView（main.library-shell[aria-busy]）| MemoryView | AppSettingsView
   └─ .shelf-catalog [data-shelf-open]（C4 同文档返回焦点与位置锚点）

tauri://localhost/index.html?manifest=...&state=...（或打开书籍后切换为 reader 视图）
└─ ReaderView（main.reader-shell[aria-busy]）
   ├─ .reader-workspace-layout
   │  ├─ section.region-a（正文画布）
   │  │  ├─ .reader-frame > .reader > .page > .reader-content-host
   │  │  ├─ .reader-controls（#reader-back、.top-island、.bottom-island）
   │  │  └─ .kernel-bridge（隐藏最小契约节点供 reader/web/*.mjs 读取）
   │  ├─ NotesWorkspace（800–1439 px 为 A+B/B+C，>= 1440 px 支持 A+B+C 与专注对话）
   │  └─ SelectionPill / DictionaryCard / ReaderSettingsDialog / StructuredLightbox / #error-back
```

`.reader-controls` 仅位于 `.region-a` 内（`position: absolute; inset: 0`）并与正文同层受工作区分栏约束，不参与 `.reader` 内部设备像素分页。所有书籍 DOM 解析、安全剥离、CSS Shadow/Scoped 注入和翻页动画仍由 `reader/web/*.mjs` 执行；`ReaderEngine` 通过状态订阅将章节标题、页码百分比、书签、选区和高亮同步给 Svelte 视图。

`main.ts` 预置主题与阅读亮度。Android 和浏览器预览从书架同文档进入阅读：首屏恢复后才翻开封面，页与字在原有布局外统一缩放。无可用封面或减少动态时，保持来路至首屏就绪。返回在正文还挂载时保存进度，再恢复书架滚动和触发焦点。桌面原生打开仍跨文档，具有精确书架来源凭据时走 `history.back()`，否则回到应用根。原生文件打开也沿用这一返回契约。

## 尺寸与缩放

- `.reader` 与内部 `--page-scale` 逻辑保持不变：`pagination.mjs` 将视口 CSS px 乘 `devicePixelRatio` 写入内部画布并按 `1 / devicePixelRatio` 反向缩放；
- 字号 16–40 视觉 CSS px，左右边距在 24 / 32 / 48 视觉 CSS px 间选择并限制单栏正文约 760 CSS px；上下安全区保持 144 设备像素；
- 书架采用响应式网格/清单与 `contain` 优化；封面缺失时以稳定哈希色调 + 首字印章生成封面。

## 手工调整入口

- **颜色与动效 Token**：`reader/app/src/styles/tokens.css` 与 `book-theme.css`；`library.test.ts` 检查 `app.css` 等功能样式保持零硬编码颜色字面量；
- **深色应用壳**：「黑曜石暗色」在书架、记忆和设置使用石墨表面、暖铜强调和不透明导航；导航尺寸和阅读正文配色不随应用壳色板改变。
- **应用壳与阅读外围 UI**：`reader/app/src/styles/app.css` 及对应组件 scoped `<style>`；
- **书内正文排版**：`reader/app/src/styles/book-reader.css`（及静态模板回退 `reader/atha-reader.css`）；
- **交互原语**：统一使用 `bits-ui@2.22.0`（Dialog / AlertDialog / DropdownMenu / Popover / Select / Slider / Switch）与 `@floating-ui/dom@1.8.0`、按需加载 Tiptap 与 CodeMirror 6，不引入 Tailwind CSS。

## 交互连接与当前状态

- 书架整理：从「选择」、长按进入多选，桌面右键或 Shift+F10 后选「选中此书」。滚动时顶栏仍可全选当前结果或完成；底栏随册数显示操作，窄屏暂替底部导航。退出恢复原焦点。批量移出和删除逐册执行，确认时锁定目标，遇错停止后续写入。
- 书架工具栏：搜索、视图与多选同排。下面的排序条只重排当前结果，书名／作者默认 A–Z、进度默认由高到低、最近添加默认由新到旧、收藏默认收藏在前；再点当前项反向，换项使用该项默认方向。按钮组用底线和方向箭头标记当前项，窄屏可横滑。旧筛选不再参与显示；书名、作者、标签、主题和系列仍可搜索。
- 书架排序：`shelf-browse.ts` 保留拼音与数字自然序，同值以书名及 Edition ID 定序。进度只用 `shelf-reading.ts` 投影的当前 Edition 与保存 Locator 对应百分比，未知进度两向都在末尾；收藏只按布尔值。会话保留查询、排序方向、视图、位置和开书来源；旧书名 Z–A 映射书名反向，旧最近阅读回默认书名。
- 最近在读：`RecentReadingDrawer.svelte` 在有真实阅读记录且不在多选时显示 56 CSS px 浮动按钮。窄屏与底部导航共用高度 token，宽屏的抽屉沿右侧对齐。原生模态背景静态模糊；胶囊只在自身区域捕捉下滑，书带自行横向滚动。关闭后恢复按钮焦点与书带位置。打开书且克隆图未就绪时，抽屉退出顶层，仅保留不可交互的原位画面，焦点交给开书返回。
- 书架布局偏好：列数、密度和封面文字仅作用于当前设备。
- 设置：桌面同时显示可搜索分组与当前设置，窄屏在列表与子页间切换；返回保留查询、位置和进入按钮的焦点。数据操作仍以原确认和备份适配器为准。
- 阅读控件：经典底栏是目录、笔记、进度、日夜和样式；进度入口打开翻页、进度滑杆和阅读统计。极简顶栏是返回、章节与三点菜单，底栏是切章与进度。沉浸栏显示章节、时间、页码和可读到的 Android 电量。分页下拉可预览书签，极简分页可上滑打开笔记。
- 应用设置：分组卡片显示当前值，按需展开搜索。窄屏进入独立子页，返回恢复搜索与入口焦点；桌面并列展示。全局控件样式和分页动效不改变某本书的连续滚动。
- 记忆：工具槽与书架对齐，搜索保留原生输入法信号，选择时可收起再展开。按消息身份选择当前结果，复制原文和笔记／回复；失败不清除选择。同文档返回或恢复历史页面时按原条件重读书架与消息。只有当前请求能更新检索或快照结果；读取失败保留条件以便重试。
- Android：书架、阅读控件和浮层使用宿主给出的同一安全区。软键盘由宿主避让；收起仅让搜索失焦，不清查询。正文选区让 Atha 菜单接管时保留原生手柄，编辑器菜单保持平台行为。
- 正文复制：`SelectionPill.svelte` 在复制按钮的主指针按下时保留选区，在 click 时由 `ReaderEngine` 读取当前正文 Range 的原样字符串。写入成功后只清除仍匹配的选区；写入失败保留选区以便重试。查词、标注与引用仍按各自的文本契约处理。
- 笔记对话：点击已保存的根引文回到原文。工作区遮住正文时暂时收起，再开笔记恢复同一对话和未发送内容；并排可见时保持对话。引文旁的「更多原文操作」可打开历史快照，关闭快照后焦点回到该按钮。新建对话的草稿摘录不可跳转。读者消息按发送日期分隔，气泡显示发送时刻与编辑标记；非根消息的回复预览只在同线程有可见目标时可定位。时间线和长输入各自滚动，发送按钮不随内容滚走。窄屏的笔记列表与对话共用底部面板；排版工具按需展开，桌面紧凑可视化编辑可用 Enter 发送，触控、Markdown 或展开编辑器中 Enter 保留换行。
- 目录：`ReaderDirectoryToc.svelte` 从 manifest 层级显示可折叠章节。标题跳转，箭头只折叠；重新打开时展现当前章节路径，旧缓存仍用平面目录。
- 笔记搜索：输入后显示本书或所选章节的笔记、回复、根引文命中；清空后回到根列表。点结果直接在对话里标出命中的内容，返回恢复结果位置与焦点。输入法组合期间不发起查询；搜索状态不占用输入器。
- 脚注：`FootnotePopover.svelte` 在当前页展示注释纯文本。跨章预读不激活章节；关闭后仍在原处，选择「跳转原文」才走章节导航。
- 书架冷启动：初始挂载执行崩溃恢复、`resumeBookDataDeletions()`、`listLibraryBooks()`，并消费一次性 `takeStartupImport()`；非持久化 `pageshow` 不再取消初始加载，BFCache 持久化 `pageshow` 仅执行轻量刷新与 `restoreSessionAndFocus()`；
- 翻页：`PageTurnStage.svelte` 以临时只读图层呈现覆盖或柱面卷页，图形能力不足时转用 Canvas2D，复杂内容保留原 DOM 覆盖。减少动态、跨章及超长章节保持原导航；连续滚动仍是本书布局。
- 阅读内核：保留 `PageDown`/方向键/触摸/滚轮/选区查词/标注高亮/消息修订/历史快照跳回；`ReaderEngine` 在打开完成后先基于真实 64 位 `contentVersion` 初始化阅读统计并在标记 `data-reader-ready` 前 `flushProgress()`，再向 Tauri 发送 `ready|<pages>|0|0|0` 或白名单 `error|<code>|<stage>`；
- `reader/atha-reader.html` 无框架兜底模板及 `reader/web/app.mjs` 仍完整保留供独立打开校验，不依赖 Svelte 壳。

## 验证与截图证据

- **2026-11-26 新版无框线前端正式切换（`docs/changes/borderless-reader-frontend.md`）**：
  - 当时的本地检查通过（145/145 Node 测试、`svelte-check` 0 errors/0 warnings、Cargo workspace 测试、`vite build`、CSP 无内联脚本检查）；
  - Chromium Playwright：`node reader/app/tests/reader-app.browser.mjs` 通过，11 张全端截图存 `artifacts/local/audits/borderless-reader-20261126/`；
  - 隔离 Xvfb Linux Tauri release 真壳：256 本合成书架 `bench-library-shelf.py native --samples 2` 四轮均 `books: 256`、`history_same_document: true`（`startup_usable_observed_ms` 684.35–713.34 ms、`return_usable_observed_ms` 170–185 ms），`check-tauri-hot-open.py` 全项通过（`tauri_hot_open=passed`），收据存 `artifacts/local/audits/borderless-reader-20261126/{native-replay.log,hot-open/}`。
  - 当时的 Linux AppImage 验收：以原创 EPUB 验证导入、查找、鼠标选区、保存笔记及回复。360、1000、1600 CSS px 回跳后都能在正文看见原文高亮，并拒绝同章错页。1000 CSS px 约 1600 字的单段回复在栏内换行，能继续发送。Windows WebView2、Android PCT-AL10、自然触摸和真实输入法分开验收。
- 旧版各轮专项截图与真机历史收据保留于 `artifacts/local/audits/` 与 Git 历史。
