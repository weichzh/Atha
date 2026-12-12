---
description: 双主导航、Material 3 Expressive 应用壳与阅读外围界面的代码、行为和手工调整入口。
---

# 阅读界面代码地图

本文只说明当前产品前端界面代码放在哪里、结构怎样工作，以及手工调整时应改哪些组件与样式变量。阅读数据、EPUB、Locator、搜索、标注和持久化语义仍以 `architecture/READER-CORE.md` 为准；无框架静态兜底模板 `reader/atha-reader.html` 仍沿用 `reader/web/app.mjs` 独立组合方式。

## 文件位置

| 文件                                                                                                        | 负责内容                                                                                       |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `reader/app/src/main.ts`、`App.svelte`、`lib/data/back-stack.ts`                                            | 阅读入口、首屏外观预置、Android/Web 同文档开书、键盘与原生返回分发                             |
| `reader/app/src/lib/components/BookOpeningCover.svelte`、`lib/data/open-transition.ts`                      | 同文档开书：克隆封面解码后接替原图，测得真实纸幅才沿书脊翻开，等比放大正文及页眉页脚           |
| `reader/app/src/lib/components/{NavRail,ClassicNavigation}.svelte`                                          | 按风格渲染主导航；两者共用 `lib/primary-navigation.ts` 的目的地                                |
| `reader/app/src/lib/components/LibraryView.svelte`、`BookCover.svelte`                                      | Material 书架、双向排序与搜索、网格/清单、崩溃恢复、拖放导入与桌面单书菜单                     |
| `reader/app/src/lib/components/RecentReadingDrawer.svelte`                                                  | 最近在读浮动按钮、原生模态抽屉、把手手势与开书时原位保留封面                                   |
| `reader/app/src/lib/components/MemoryView.svelte`、`MemoryBookPicker.svelte`、`SnapshotPreview.svelte`      | 记忆：全文检索、密度切换、筛选排序、选择复制、按版本挑书与原文／快照                           |
| `reader/app/src/lib/components/AppSettingsView.svelte`、`ConfirmDialog.svelte`                              | 分组设置、应用外观、全书默认排版与恢复默认、离线词典与完整 `.atha-data` 备份/恢复/存储分类统计 |
| `reader/app/src/lib/components/ReaderView.svelte`                                                           | 经典与极简阅读控件、独立进度浮层、`directory` 目录/书签/搜索工作区与快捷键响应                 |
| `reader/app/src/lib/components/NotesWorkspace.svelte`、`MessageComposer.svelte`、`MessageActionMenu.svelte` | 竖屏两页/横屏 `A+B` / `A+B+C` 笔记对话工作区、按需 Tiptap/Markdown 输入器与 Material 消息菜单  |
| `reader/app/src/lib/components/ReaderSettingsDialog.svelte`、`CssModulesPanel.svelte`                       | 定高排版面板：默认、本书覆盖与 CodeMirror CSS 模块实时编辑                                     |
| `reader/app/src/lib/components/SelectionPill.svelte`、`DictionaryCard.svelte`、`StructuredLightbox.svelte`  | 正文选区 Material Toolbar、离线查词卡片与图片/公式/表格/代码 Material 对话框                   |
| `reader/app/src/lib/engine/reader-engine.svelte.ts`、`preferences.ts`、`kernel-globals.ts`                  | `ReaderEngine` 状态机与 `reader/web/*.mjs` 内核最小 DOM 桥接、阅读偏好同步与遥测上报           |
| `reader/app/src/lib/data/{runtime.ts,library-adapter.ts,message-adapter.ts,demo-seed.ts}`                   | Tauri 原生 IPC 与浏览器预览演示数据的双模式适配器                                              |
| `reader/app/src/styles/{tokens.css,app.css,book-theme.css,book-reader.css}`                                 | Material 角色映射、应用布局与独立书页呈现                                                      |
| `reader/web/*.mjs`、`reader/web/style-module-package.mjs`                                                   | 书页内容校验、Locator、分页、交互、会话、导航、书签、搜索、统计、消息适配与样式包 codec        |
| `reader/app/src-tauri/src/{lib.rs,desktop_open.rs,library_commands.rs,telemetry.rs,protocol.rs}`            | Tauri 组合根、单实例文件关联热打开、书架 IPC、遥测白名单与受控书本/封面协议                    |

## DOM 结构

当前产品壳在 `main.ts` 挂载 `App.svelte`：

```text
tauri://localhost/（或未带阅读参数的浏览器预览）
├─ NavRail（Material 3）或 ClassicNavigation（经典）
└─ LibraryView（main.library-shell[aria-busy]）| MemoryView | AppSettingsView
   └─ .shelf-catalog [data-shelf-open]（C4 同文档返回焦点与位置锚点）

tauri://localhost/index.html?manifest=...&state=...（或打开书籍后切换为 reader 视图）
└─ ReaderView（main.reader-shell[aria-busy]）
   ├─ .reader-workspace-layout
   │  ├─ section.region-a（正文画布）
   │  │  ├─ .reader-frame > .reader > .page > .reader-content-host
   │  │  ├─ .reader-controls（#reader-back、.reader-top-bar、.reader-bottom-bar）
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

- **颜色与动效 Token**：`reader/app/src/styles/tokens.css` 将业务外层接到 Material 的 baseline 角色；正文色板独立在 `book-theme.css`；`library.test.ts` 检查 `app.css` 等功能样式保持零硬编码颜色字面量；
- **界面图标**：正式应用控件统一用 `components/ui/FluentIcon.svelte`，从 `reader/assets/fluent-icons.json` 取 Microsoft Fluent System Icons。书架、收藏、书签和当前主导航用同一套线框／实心变体；图标按钮沿用控件名称，装饰 SVG 对读屏隐藏。静态阅读入口和书页图片失败图标从同一图标目录生成，`python3 scripts/update-fluent-icons.py --check` 离线检查投影。应用标志、封面和书中插图不在界面图标目录内。
- **书架封面光影**：只有书架网格和清单的单册封面使用 `BookCover.svelte` 的 `shelfShadow`。两层影画在实际封面上，清单缩短软影；同文档开书克隆接手时，隐藏原图及其阴影。分组预览和「最近在读」沿用原样式。
- **主导航风格**：设置 → 外观主题 → 主导航风格。设备偏好 `atha.ui.prefs.v1.uiStyle` 在首次挂载前读入；缺少或无法识别时使用 `material`。`classic` 只替换主导航，共享页面继续使用 Material。两套导航的断点以 CSS px 计：Material 在 900 起用可展开的库侧轨，否则用贴底的库导航栏；经典在 600 以下用浮动底栏，600 起用 84 px 侧轨，宽至少 1100 且高至少 560 时用 232 px 侧栏。经典导航颜色只在 `.classic-navigation` 上定义。
- **应用明暗**：「跟随系统／浅色／深色」独立于主导航风格；共享页面使用 Material baseline。阅读控件沿用和书页明暗相匹配的 Material 模式，色片与书页仍使用原阅读色板。
- **应用壳与阅读外围 UI**：`reader/app/src/styles/app.css` 及对应组件 scoped `<style>`；
- **标注高亮**：书内样式面板默认页由 `AnnotationHighlightControls.svelte` 提供颜色与清晰度预览；`annotation-highlight-style.ts` 维护纯标注的明暗色板，默认色与 `book-theme.css` 一致。
- **书内正文排版**：`reader/app/src/styles/book-reader.css`（及静态模板回退 `reader/atha-reader.css`）；
- **交互原语**：固定 `material@3.16.17`。Material 导航、AppBar、Toolbar、Badge、Card、Radios、Switch 直接走 `material/svelte`；`components/ui/` 通过同库 factory 生成 Button、Menu、Tabs、Slider、Select、TextField（含多行）、Checkbox、RadioChoice、InputChip、Dialog 和 BottomSheet，适配原生焦点、表单、输入法、宿主 Back 与提交。库控件使用默认主题和所选 stock variant，不加入 Tailwind、外部字体或运行时 CDN。

### 保留的业务容器与必要适配

| 对象                                     | 保留原因与接口                                                                                                                                                                                                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 书架网格、清单、分组及最近在读的书籍入口 | 入口绑定 Edition、长按／右键、焦点与滚动恢复；开书还要取得实际封面坐标。默认 List/Card 的主动作与封面分离，默认 Carousel 也不提供从书带原位把同一封面交给开书动画的接口。书封和分组预览保留为内容。                                                                                                        |
| 最近在读抽屉                             | FAB 用库控件。BottomSheet 只提供居中底部定位和开合状态，没有桌面右侧锚定、FAB 原位展开、关闭顶层后继续绘制旧封面的接口。保留原生 dialog、把手手势与短暂的不可交互封面帧；如要换外壳，先将开书接力和手势从原生抽屉拆开再验。                                                                                |
| 脚注                                     | 脚注根据正文链接坐标和剩余空间在上方／下方显示，窄屏才贴底；浏览前不换章，只有「跳转原文」触发导航。库 Dialog/BottomSheet 没有锚定模式，Menu 是动作列表，不适合承载脚注正文。保留原生模态定位，关闭和跳转使用库按钮。                                                                                      |
| 阅读进度、查词与选区                     | 进度的触发器、按钮、Slider 和 Card 使用库外观；Bits Popover 只管原位弹出、关闭与回焦。库 Menu 无滑杆控件语义，Dialog/BottomSheet 会把正文置为惰性。查词使用 Card 和库按钮，位置属于正文工作区。选区是库 Toolbar 和 IconButton，Floating UI 只负责从正文 Range 对齐与安全区避让。                           |
| 目录及正文／笔记搜索结果                 | 标题与折叠是两个独立动作，缩进和当前章节滚动属于章节树；使用库按钮。命中结果用库 Button，文本仍由正文或消息适配器输出并用 `mark` 标记。默认 List 的纯文本 headline/supporting 槽会截断多行原文，也不接受行内标记。                                                                                         |
| 记忆条目、笔记索引、引文及对话时间线     | 这些复合行承载可换行的真实引文、消息正文、日期和版本，且同一位置有选择、查看、菜单或回跳等不同操作。库 List 的固定文本槽会压成 1–3 行，Card 不提供选区和回跳的语义；保留内容与焦点锚点，独立的复选框、范围标签和操作菜单使用库控件。暖暗页的对话引文沿用原正文墨色和引文底色，其他控件仍是 Material 深色。 |
| 笔记工作区与编辑器                       | 按窗口宽度与正文组成 A+B、B+C 或 A+B+C，并保留搜索焦点、线程、草稿和输入位置。默认 Sheet 无此分栏生命周期。Tiptap 保留富文本选择，CodeMirror 保留语法诊断；Markdown 源码用库多行 TextField。书内排版的色片和标注色样是内容；选中态由库 Radio 呈现。                                                        |
| 内联搜索和操作区                         | 搜索使用库 TextField 与各自状态需要的单个清空 IconButton。库 Search 会拦截 Enter、用 Escape 清空并默认展开自己的建议视图，不符合原生表单、输入法和宿主 Back 规则。保留 44 CSS px 触控下限、窄屏装配宽度、系统栏避让和强制色焦点修正。书架批量区在窄屏临时接管主导航空间，条件操作仍是库按钮。              |
| 结构预览、历史快照和操作提示             | 浏览图片、表格、代码用库全宽 Dialog；媒体与安全 HTML 保留渲染路径。历史快照的 HTML/CSS、读者现有页色与历史版本不互相改写。加载结果、选区手势反馈和保存提示是只读状态；不引入可交互 Snackbar 或新的焦点停靠点。                                                                                             |

## 交互连接与当前状态

- 书架整理：从「选择」、长按进入多选，桌面右键或 Shift+F10 后选「选中此书」。滚动时顶栏仍可全选当前结果或完成；底栏随册数显示操作，窄屏暂替底部导航；经典侧轨仍可见时，操作区避开它。退出恢复原焦点。批量移出和删除逐册执行，确认时锁定目标，遇错停止后续写入。
- 书架工具栏：`LibraryView.svelte` 首行放 Material 图标 Tabs 和搜索（有查询时显示清除）；导入与视图、选择放在第二行右侧。`ShelfOrderMenu.svelte` 用 Material Menu 显示排序字段和方向；选择时不挪动或替换首行，第二行左侧原地换成全选和已选数，右侧保留导入（分组内没有）和完成。在选择中，Escape 或宿主 Back 先让正在编辑的搜索框失焦，查询保持；再次退出选择。文件夹独立保留返回和组名，其搜索组不含导入或收藏。
- 书架排序：收起的按钮常显当前字段与实际方向；菜单单独选字段和方向，选择另一个字段使用其默认方向。书名／作者默认 A–Z，进度默认由高到低，最近添加默认由新到旧；Escape 或宿主 Back 收起菜单并回到按钮。`shelf-browse.ts` 保留拼音与数字自然序，同值以书名及 Edition ID 定序；进度只用 `shelf-reading.ts` 投影的匹配 Edition 和保存 Locator 的百分比，未知两向都在末尾。搜索仍匹配书名、作者、标签、主题和系列。
- 书架会话：`atha.app.shelf.session.v1` 的 `range` 区分全部藏书与收藏，`scope` 仍是分组 ID。旧收藏排序两向都归为全部藏书和书名默认，旧书名 Z–A 映射书名反向，旧最近阅读回书名默认。开书返回恢复范围、查询、方向、布局、位置和来源焦点；来源书不再出现在当前结果中时，焦点回当前范围标签或分组标题。离开文件夹回原文件夹和位置。
- 最近在读：`RecentReadingDrawer.svelte` 在有真实阅读记录且不在多选时显示 56 CSS px 浮动按钮。窄屏与底部导航共用高度 token，宽屏的抽屉沿右侧对齐。原生模态使用 scrim；把手只在自身区域捕捉下滑，书带自行横向滚动。关闭后恢复按钮焦点与书带位置。打开书且克隆图未就绪时，抽屉退出顶层，仅保留不可交互的原位画面，焦点交给开书返回。
- 书架布局偏好：列数、密度和封面文字仅作用于当前设备。
- 设置：桌面同时显示可搜索分组与当前设置，窄屏在列表与子页间切换；返回保留查询、位置和进入按钮的焦点。数据操作仍以原确认和备份适配器为准。
- 阅读控件：经典底栏是目录、笔记、进度、日夜和样式；进度入口打开翻页、进度滑杆和阅读统计。极简顶栏是返回、章节目录与三点菜单；菜单只提供样式设置和退出极简模式，底栏的进度文字可打开同一进度浮层。极简分页可上滑打开笔记；连续滚动或关闭上滑时，展开的顶栏显示笔记按钮。两种控件都支持 N 快捷键。沉浸栏显示章节、时间、页码和可读到的 Android 电量；分页下拉可预览书签。
- 书内排版：「默认／本书／CSS」切换只替换定高面板的滚动内容；默认页先呈现字号和亮度（窄屏各占一整行），下方是当前及日夜默认色调。窗口宽度不超过 640 CSS px 时使用库 BottomSheet；宽屏用模态 SideSheet，目录靠起始侧，排版靠结束侧，正文留在另一边可预览；Escape 和宿主 Back 都归还入口焦点。CSS 在首次进入时加载，换标签保留当前编辑与验证提示。全书默认仍为所有书籍共用，本书覆盖和 CSS 仍按书写入；分页动效由所有分页书籍共用。
- 阅读配色：全书默认页的 `ReaderThemeSettings.svelte` 分开显示「当前书页色调」「日间默认」「夜间默认」。色片同时显示纸面和正文墨色；选择即时保存，关闭不写入未操作的项。跟随系统和日夜快捷切换使用同一对默认色调。
- 应用设置：分组卡片显示当前值，按需展开搜索。窄屏进入独立子页，返回恢复搜索与入口焦点；桌面并列展示。全书默认排版的 Material 滑杆在拖动时只预览，松手或键盘调整才保存；系统取消拖动时复原且不写入。书内的字号和亮度滑杆在实际焦点元素上提供名称和读数单位。全局控件样式和分页动效不改变某本书的连续滚动。
- 主导航：书架、记忆和设置是导航地标内的原生按钮，可用 Tab、Enter、Space 操作；仅当前页标记 `aria-current="page"`。页内的标签组仍使用 Tabs。
- 根记忆与根设置只为辅助技术保留标题。记忆首行放搜索、视图及选择，下一行放类别、挑书与结果排序；选择时可收起再展开搜索，保留原生输入法信号。设置搜索与首组标题同排，内页仍有具体标题和返回。
- 记忆：简约列表只呈现书名和命中摘要；详细列表呈现引文、实际正文和可用的作者、时间。普通浏览用整条打开 Material 详情对话框；挑书面板在窄屏用底部抽屉；点引文跳回对应 Edition，从「更多操作」打开历史快照，返回先回详情再回列表并恢复焦点与滚动。选择时整条只改变勾选，按消息身份复制当前结果的原文和笔记／回复；失败不清除选择。搜索保留原生输入法信号，选择时可收起再展开。同文档返回或恢复历史页面时按原条件重读书架与消息；只有当前请求能更新检索或快照结果。
- 挑书：筛选旁的单一入口在窄屏打开下拉抽屉、宽屏打开对话框。弹层复用书架的书名、作者、进度和添加顺序，并以最近阅读为默认；未读书不被过滤。确认前对照当前书架登记，登记已变更则重新选择。取消和 Back 都返回入口，不改变记忆查询。
- Android：书架、记忆、设置及其浮层使用可见系统栏、挖孔和底部手势区作为视觉安全区，书架在无左右遮挡时左右各留 16 CSS px，不为侧滑返回另留白。阅读器仍使用稳定系统栏和侧滑边界；不支持消息桥的旧 WebView 保留原生边距。软键盘仍由宿主避让；收起仅让搜索失焦，不清查询。正文选区让 Atha 菜单接管时保留原生手柄，编辑器菜单保持平台行为。
- 笔记对话：点击已保存的根引文回到原文。工作区遮住正文时暂时收起，再开笔记恢复同一对话和未发送内容；并排可见时保持对话。引文旁的「更多原文操作」可打开历史快照，关闭快照后焦点回到该按钮。新建对话的草稿摘录不可跳转。读者消息按发送日期分隔，气泡显示发送时刻与编辑标记；非根消息的回复预览只在同线程有可见目标时可定位。时间线和长输入各自滚动，发送按钮不随内容滚走。窄屏的笔记列表与对话共用底部面板。面板高度受阅读器顶部安全区限制，键盘展开后标题和按钮仍在状态栏下方；输入区只避让宿主保留的底部安全区。排版工具按需展开，桌面紧凑可视化编辑可用 Enter 发送，触控、Markdown 或展开编辑器中 Enter 保留换行。
- 正文选区工具条：`SelectionPill.svelte` 用等权图标依次显示标注、对话、查词、翻译和复制；已有标注仍显示对话、查词和删除。图标有可访问名称及桌面悬停说明；键盘焦点用底色标记。粗指针的 44 × 44 CSS px 按钮避开安全区，可用宽度不足时新选区工具条换行，不横滚。
- 翻译面板：`ReaderView.svelte` 复用阅读器对话框，只显示「暂未接入翻译」。关闭按钮、Esc 和宿主 Back 返回原阅读界面；入口不读取选中文字或 Range，不调用翻译服务。
- 正文复制：复制按钮在主指针按下时保留选区，点击后由 `ReaderEngine` 验证当前正文 Range，再读取原生 `Selection` 的原样字符串。写入成功后只清除仍匹配的选区；写入失败保留选区以便重试。查词、标注与引用仍按各自的文本契约处理。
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
