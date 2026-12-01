# 产品界面迁移到 Material 3 Expressive

## Status

accepted

## Problem

应用壳、阅读控件与不同设置页混用悬浮玻璃、定制控件和 shadcn-svelte 试用样式，同类操作的状态、尺寸和反馈不一致。

## Scope

以固定版本 `material@3.16.17` 迁移 Svelte 产品外围界面：主导航、书架及最近在读、记忆、应用设置及子页、经典/极简阅读控件、目录/搜索/进度/排版、选区、查词、笔记/对话、菜单、表单、确认以及空态。有等价组件的控件使用库组件的默认外观和主题，不为审美添加外观覆盖或重复控件；自有业务结构使用 Material 语义角色。保留书页 DOM/CSS、引擎和安全边界、持久化和偏好、原文回跳与历史快照、宿主 Back、键盘与手势。无发布、设备安装或用户数据操作。

## Architecture Impact

present

- Design purpose: 应用壳只使用一个组件系统，为标准操作提供统一交互；正文继续独立。
- Drivers / quality scenarios: 窄屏/宽屏、明暗、滑杆取消、输入法、键盘和焦点归还，兼顾系统 WebView 对新 API 的支持。
- Modules / Interfaces / Seams / Adapters: `reader/app` 展示层及平台事件边界；不改 IPC、数据模型、偏好键及阅读内核。
- Candidate and tradeoffs: 固定 md3.io 社区实现，使用 Svelte 组件或同库 light-DOM factory。拒绝重绘玻璃外壳或另加 React/Tailwind；需要按用到的组件核对事件与宿主兼容。
- Evidence / ADR / review trigger: 生产前端、公开夹具窄宽屏、隔离 WebKitGTK；Android System WebView / Windows WebView2 分级报告。若需改变平台门槛或组件方向，交父线程确认。

## Acceptance Criteria

- 窄屏采用贴底 NavigationBar，宽屏采用 NavigationRail；标准操作由库控件承载，旧皮肤实际退役。新增依赖固定在 lockfile，许可证随源分发，无外部字体或 CDN。
- 书架、记忆、设置与所有阅读交互入口仍可达；最近在读、进度和开书返回保留状态、位置和焦点。
- 读书、翻页、选区、查词、笔记和对话、原文和快照、设置和恢复确认保留业务语义；好用的原生输入、手势、取消与 Back 不因换控件而丢失。
- 应用色板使用 Material 默认；正文日间/夜间配色不变；安全区、触控区、键盘、可访问名称与状态保持。
- 定向验证及实际界面证据足以给独立审查复核；真实目标缺口逐一注明。

## Files And Steps

1. 对照 `46b1db68`、现行文档和全页覆盖清单核对入口和契约。
2. 先核对库构件与代表控件，继而迁移应用壳、阅读控件和业务界面。保留专业内容和内核边界。
3. 更新界面代码地图、第三方通知及定向检查。在独立 worktree 留候选，交父线程独立审查。

## Checks

Svelte 类型、生产构建、书架/互动/消息/设置定向检查、窄宽屏明暗主流程与隔离 Linux WebKitGTK（如可用）、工作流差异门。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `6`
- Unchanged-delta limit: `1`
- Human stop: 平台契约无法用所选库保留，或验证需要用户设备、用户数据或现有 GUI。
- Per-iteration receipt: 在 Result 和 Evidence And Residual Risks 汇总，原始输出按需留在 `artifacts/local/`。

## Rollback

回退本 change 的候选提交恢复原 UI 和 lockfile；无需数据迁移、清库或重置偏好。

## Approval

用户：「好，开始开一个 Sol xhigh 做实现，将整体全部换成这个。开之前，先把仓库清理一下，main，clean。」父线程在清洁 `main` 的 `46b1db68` 上创建独立工作树。

追加一轮获批：用户回复「改呗」，只处理 Chromium 选区复制验证和窄屏搜索／排版面板布局，不扩大迁移范围。

用户随后明确要求「所有控件都用默认，所有自己设计的的都给我换成默认」。紧接的收尾以实际组件库存为准：标准控件交给库，不手调外观或为审美调整间距；只有逻辑、遮挡、无障碍或兼容问题需要介入。书籍和内容呈现及无法等价替换的交互逐项列出，不把现状伪称为 Material 默认。

## Result

候选已迁移主导航、书架、记忆、应用设置、经典/极简阅读控件与二级工作区。主导航的运行时经典选项由[后续切片](runtime-navigation-style.md)单独记录；此处的 Material 控件仍是默认实现。Material 默认 baseline 色板覆盖应用壳；正文的纸面、字体和版式仍走原引擎。书架/记忆/设置动作、排序和消息菜单、选项和滑杆、确认及底部面板均实际实例化 Material 构件。专业内容的保留理由见[界面地图](../codebase/READER-MOBILE-UI.md#手工调整入口)。

- Iteration 1：核对 npm 包、构件、默认样式、MIT 和 Apache-2.0 归属；完成主导航、浅深主题映射和代表控件。条目、滑杆和输入保留 native DOM 接口；导航等独立构件用 Svelte 封装。Vite 实图暴露窄屏搜索最小宽度和操作入口位置问题。
- Iteration 2：完成全区域组合，恢复窄屏搜索与安全区；处理触摸取消、菜单双地标、对话框 Back、标签与面板对应关系。Chromium 走主流程、书架首开/最近在读、消息/设置专项。
- Iteration 3：按实机模拟与 WebKitGTK 证据修复焦点名称和工具栏包围盒，原生验证等待可信点击命中而非只等元素存在。隔离原生窗口使用公开 EPUB，实测选区经 Atha 工具条写入 X11 clipboard 并比对原文。余量是完整独立审查和未覆盖的真实目标。

- Iteration 4：窄屏把导入移到书架第二行，首行给搜索留空间；记忆用短占位语，书内排版将标题与关闭同行，字号和亮度窄屏各占一行。书架加载完成后重新同步 Material Tabs 的键盘停靠点，并保留强制色下的焦点和选中标记。Chromium 实际鼠标双击选中固定书文，分别检查 Material Shadow DOM 内的工具栏与插槽中的按钮，以免定位器漏查插槽；真实复制和注入拒绝均通过，拒绝时原文选区和操作栏仍在，Escape 正常退出。书架排序与键盘、记忆、320 浅色与 1440 深色主流程、生产构建和类型检查均通过；原生 Android/Windows 缺口不变，达到本地收尾条件。

- Iteration 5：盘点固定版本的控件和上游接口；迁移普通多行输入、记忆复选、挑书与配色单选、输入上下文 Chip、对话范围 Tabs 和工具栏余留按钮。去除第二个查询清空入口、旧菜单皮肤和排版重复关闭按钮。翻译与结构预览用库 Dialog；确认和编辑器仍连接既有业务处理。
- Iteration 6：按定向用例修复暖暗页引文色、各对话独立菜单锚点、进度弹层回焦和翻译初始焦点，保留原断言的定位、键盘与数据契约。范围外实机条件和独立审查见下节。

### 不能直接用库壳替换的对象

- 最近在读的 FAB 已是库组件；原生抽屉和横向封面条还负责右侧定位、手势、源封面测量和关闭后冷封面接力。具体替换前先拆开可交接的封面帧，再复验拖动取消、滚动与焦点。
- 脚注保留跟随原文坐标的原生模态预览；现有库弹层只有固定位置 Dialog/BottomSheet，Menu 无法承载注释正文。进度与查词使用库 Card 及内部控件，弹层定位、非模态阅读和回焦属于应用。
- 章节缩进和折叠、书架封面/分组、可换行复合记忆条目、对话时间线及原文链接保留内容结构。默认 List 会压缩原文并丢失命中标记或独立操作；不能用它替换正文片段、回跳和快照能力。标题/折叠、普通搜索结果、复选和菜单本身使用库控件。
- 内联查询保留库 TextField 和单一清空按钮；与库 Search 的建议面板、Escape 清空及 Enter 截获行为分开。Tiptap、CodeMirror 和分栏工作区保留各自的选择、草稿及诊断接口；Markdown 文本字段使用库组件。

完整对应关系见[界面代码地图](../codebase/READER-MOBILE-UI.md#保留的业务容器与必要适配)。

## Review

本次候选交父线程发起独立审查，状态保持 `accepted`。

## Evidence And Residual Risks

- 库为 md3.io 社区实现 `floor/material`，npm `3.16.17` 只解析 Svelte 可选 peer，使用上游默认 CSS。pnpm 为本次固定版本生成单项 release-age 例外，未放开其他版本。生产资源随包携带上游 LICENSE/NOTICE；没有联网字体或外部组件资源。
- `artifacts/local/material-expressive/` 保存本地截图与验证日志。Chromium 专项覆盖 320 CSS px 浅色、1440 CSS px 深色，包括导航、查询/排序、最近在读回焦、挑书、历史快照、排版滑杆取消、确认 Back、原书检索和笔记。隔离的 390 CSS px WebKitGTK 2.54.3 probe 覆盖 Shadow 导航、滑杆键盘输入和原生顶层模态；同机 Tauri/Xvfb 的 `clipboard` 专项另外验证可信鼠标、EPUB 章节/搜索及系统剪贴板。
- 定向单测 124 项、Svelte 类型与生产前端构建通过；Chromium 的 `--settings-sections`、`--memory`、书架分组、最近在读/首开、笔记搜索与 Android Insets/IME 模拟通过。
- 无 Android System WebView 或 Windows WebView2 实测；华为 WebView 114 的实现差异、实体键盘/软键盘、系统级返回及辅助技术需在对应目标复验。仓库的运行平台门槛保持不变。
