# 阅读内核

[阅读内核](../../reader/web/)使用平台 WebView 解析和排版正文。Rust 后端负责导入、书根访问和持久化。当前构建只生成内核库，接入宿主时还需提供可用区域、受控资源和会话生命周期。

## 兼容性契约

HTML、CSS、字体、公式和 SVG 优先使用浏览器原生能力。只针对可复现、可从内容准确识别的引擎缺陷做局部兼容处理，保留原始书源。不得按书名特判。无法可靠呈现时报告错误。

书内文档不得执行脚本、联网或调用宿主命令。正文和搜索都在独立文档中检查 XHTML，拒绝活动内容、越界路径和未知资源。SVG、样式和快照也要分别校验。[Windows 独立宿主](../decisions/ADR-0003-webview2-reader-host.md)用自定义协议隔离应用和书籍资源。

## 书籍输入与阅读会话

阅读页的运行时书籍输入始终是受控书根内的 schema 1 manifest。manifest 以书籍内容哈希标识版本，声明有序且唯一的 section、可访问资源和可选 TOC；未知字段、重复项、超量输入、编码绕过、绝对路径、查询和书根越界均拒绝。目录项可声明 1–6 的整数 `level`，省略按第一层显示；`href`、顺序和 Locator 不因目录层级改变。单 XHTML `entry` 只作为现有样本的兼容入口。

[会话](../../reader/web/session.mjs)准备新章节时保留当前正文。目标通过解析、校验和资源准备后再替换，排版稳定后才可记录进度。换书、取消或关闭时让在途请求失效，释放会话资源，迟到的结果不得覆盖新会话。失败时保留上一个稳定位置。

## Locator 与导航

schema 1 Locator 绑定完整内容版本、章节 ID 和该章 DOM 文本顺序中的 UTF-16 偏移。范围终点须在同章，且不早于起点、不超出正文。跨章位置按 manifest 顺序比较。页码只对当前排版有效。

- 恢复时先应用有效偏好，再恢复同版本进度。重排前捕获可见 Locator，窗口、排版或迟到资源改变布局后重新定位。退出前写回最后的稳定位置。
- [普通导航](../../reader/web/navigation.mjs)可以回落到安全章节起点。核对引文时先校验版本、对话、根消息与原范围；原范围失效时，只接受同章唯一且可见的原文。无法确认时保留原进度和[历史快照](MESSAGE-READING.md)。回落位置不能证明引文命中。
- 书签和进度分别保存。临时查看、跳转历史、最近阅读时间和完读状态均不能代替进度。缺失的进度保持未知。

## 书内搜索

Search 按 manifest section 顺序只读获取 XHTML，与正文共享精确 DOCTYPE 白名单和剥离逻辑，再以 `DOMParser` 拒绝解析错误、残留 doctype 和 active content，移除样式节点后扫描与渲染 DOM 相同顺序的正文文本；明确隐藏的文本以不可匹配的等长哨兵保留 offset。它不加载书籍资源、不替换当前内容 DOM，也不改变 reading session；命中项使用原文本 UTF-16 偏移生成 schema 1 range Locator，再由 Navigation 跳转并验证目标起点。可定位结果必须在当前页可见，其他需完整渲染才能确定的候选明确报告失效。

字面量搜索不区分大小写，查询上限为 128 个 UTF-16 码元，最多保留 2000 条命中并报告截断。取消或开始新查询时终止旧扫描，避免旧结果覆盖新状态。

## 阅读设置和样式

全局默认和单书覆盖分别保存。保留阅读配色、亮度、字号、字体、行距、边距、段落、阅读模式、书源样式开关及用户模块。恢复旧记录时保留显式值，系统配色变化不改写偏好。快照冻结捕获时的实际呈现。

书籍 Shadow DOM 中固定按书源 CSS、Atha 阅读样式、可视排版 CSS 与已启用用户模块排列。书内 style、stylesheet link 和元素 inline style 都纳入书源样式开关，外链与内联 CSS 保持原 DOM 顺序。每书至多 32 个用户模块，新建或导入模块单个至多 32 KiB、启用组合至多 64 KiB；旧单段 CSS 仍按原 32768 UTF-16 字符上限完整迁移，超过组合上限时只保留为停用恢复副本。名称、分组、ID、顺序、启停和 schema 1 JSON 导入均严格校验。`style-module-package.mjs` 独立拥有模块包解析、序列化和结构限制，并注入 `content.validateStylesheet()` 复用同一 CSSOM 边界。旧 `userStylesheet` 迁移为 `legacy-user-css`。禁用模块仍保留原文。拒绝 `@import`、资源请求、转义绕过和穿透 Shadow DOM 的选择器。只有生效的布局输入改变时才需要重排；校验、重排或写入失败时恢复原样式和位置。

有序列表按字号和显示密度预留默认编号缩进，低优先级层让书源显式缩进先决定布局，编号仍由浏览器原生递增。Linux WebKitGTK 对书籍 Shadow DOM 内的自定义计数样式回退时，仅为无条件、无重名的括号十进制样式生成文档内临时别名；全局只注册应用提供的计数定义。快照保留书源规则，回放时再应用同一兼容逻辑。原生 Shadow DOM 的括号与起始序号通过同页对照后退役该规避。

## 格式和资源限制

### EPUB

Windows host 的 `--epub` 是运行时 manifest 之前的导入入口。后端 `reader::epub` module 读取单个 EPUB2 或 EPUB3 rendition 的 OCF、OPF manifest、spine 和 navigation document，把 spine XHTML 与当前支持的 CSS、SVG、PNG、JPEG、GIF、WebP 原子写入 `%LOCALAPPDATA%/Atha/ImportedBooks/<source-sha256>`，再交回既有 `BookRoot` 与 `ReadingSession`。EPUB2 按 OPF `spine@toc` 解析对应的 `application/x-dtbncx+xml` NCX，把 `navMap` 的嵌套 `navPoint` 按前序拍平成现有 `ReaderManifest.toc`；EPUB3 优先使用唯一 XHTML nav，缺失时回退到 `spine@toc` 指向的有效 NCX，两者都没有时以空 TOC 继续导入可读 spine。NCX 中多个目录项规范化到同一 href 时稳定保留文档顺序中的第一项。两条路径共享相同的 section、资源、路径、大小和 XML 深度边界，不建立第二套 importer。

v5 首次准备对同时缺少显式 `width` 与 `height`、可读取尺寸且未超预算的本地图片使用 `imagesize` 与 EXIF 方向补入原生 HTML 尺寸和 Atha 标记；8192 单边、20000000 像素预算不变。阅读器在书源 CSS 之前为最多 512 个唯一尺寸对生成零特异性的 `contain:size` / `contain-intrinsic-size` 规则，常见未分层作者与用户 CSS 可继续覆盖；额外尺寸对退回原生属性与 `height:auto`。旧 v4 `data-atha-intrinsic-*` 只为无耐久源缓存保留兼容。获得增强的普通图片在解码前已有稳定宽高比；几何盒随正文进入待揭示 DOM，像素随后异步绘制。首次章节渲染只在当前页资源与分页达到 `layout-stable` 后揭示，不等待章节剩余资源或全书。

失败图片优先保持连接状态下的非零实际盒，随后退回合法原生、固有或 HTML 属性尺寸；合法零像素盒或已经脱离 DOM 且只靠书源 CSS 定形时不承诺精确复原。损坏 EXIF、IDAT 后的 PNG `eXIf`、解析或 XML 增强失败只跳过提示，已经读到 SOF 的无 EXIF JPEG 可忽略后续扫描尾缺失。v2、v3、v4 与 v5 完整缓存都可读；有耐久源时 v2 至 v4 按需重建为 v5。XHTML 身份以 OPF manifest 的 `application/xhtml+xml` 为准，不依赖文件扩展名；`BookRoot` 只对 reader manifest 已声明的 section 返回 XHTML MIME。缓存目录和 `contentVersion` 都使用完整源文件 SHA-256，因此相同内容跨路径复用身份，内容改变则形成新身份；导入器不解释 Locator、分页或阅读状态。

EPUB 兼容边界是 UTF-8 XML、单 package 和最多 2000 个 XHTML spine；TOC 是可选能力，EPUB3 XHTML nav 缺失时先尝试兼容 NCX，导航成员缺失或内容不合法时再降级为空。NCX 可无 DOCTYPE，或只包含精确 canonical NCX 声明；带声明时要求合法且唯一的 `playOrder`，不加载外部 DTD 或通用实体；重复 href 只保留文档顺序中的第一项。正文和搜索在 `DOMParser` 前只白名单精确的 HTML5、XHTML 1.1 与兼容扩展 XHTML 1.0 Strict 声明，并先剥离声明；仅在该白名单分支把 XHTML 预定义外的 `&nbsp;` 规范为数值实体，未知、重复或带 internal subset 的声明继续拒绝。container 只允许位于根元素前的单一外部 DOCTYPE，OPF 继续拒绝 DOCTYPE；两者都不加载 DTD 或通用实体。

EPUB 后缀已由导入入口确认时，导入器以有界的 container 和 package 结构识别书籍，不再因 `mimetype` 成员缺失、压缩或排序不规范拒绝正文。归档成员只归一字面 `.` 段；OPF / nav 引用逐段严格解码一次百分号编码，仍拒绝编码后的点穿越、分隔符、控制字符、二次编码、查询、绝对路径和书根越界。多个 manifest ID 只有在规范路径、media type 和 properties 都相同时才可作为兼容别名；重复 ID 或冲突别名继续拒绝。缺失的 spine 成员被跳过，但至少保留一份可读 XHTML；缺失或无效封面不发布封面，缺失的已支持图片、样式表和 SVG 不进入 ReaderManifest。阅读内核只对这些同书可选资源使用替代文本或移除对应书源样式单元，不发起未声明或网络请求；脚本、事件处理器、表单、未知资源属性和外部 URL 仍硬拒绝。

### 归档安全

EPUB / CBZ / FBZ 共用 `reader::archive` 的 512 MiB 源文件与声明解压总量、10000 成员、加密、重叠、symlink、重复 / Windows 歧义和路径边界。索引阶段允许至多 32 MiB 的成员，以识别但不发布较大的可选字体；实际读取、写入与 WebView 资源仍受 16 MiB 单成员上限，写入成员与 CBZ 页面另按实际读取量累计。`zip 8.6` 没有打开前的 `max_entries` 配置；Atha 先以标准 terminal EOCD hint 拒绝超过 10000 项、trailing garbage 与歧义 terminal EOCD，再在打开后校验实际条目数。该 hint 不是完整 ZIP parser，fallback / ZIP64 在 post-open 检查前的最坏预分配仍受源文件上限约束；一个可由系统 ZIP 工具打开的 pseudo-ZIP64 变体仍受 `zip 8.6` 上游解析限制。`META-INF/encryption.xml` 只接受精确 IDPF 或 Adobe 字体混淆算法、已声明且存在的字体 MIME 和唯一安全路径；这些字体不发布并回退系统字体，其他加密或未知结构继续整书拒绝。UTF-16 XML、DTBook、OEBPS 文档、fallback 链、完整 EPUB2 Reading System、多 rendition、远程资源和通用修复框架尚未完成。

### Markdown 与 TXT

`reader::text` 是 Markdown / TXT 的具体导入 adapter，不建立格式 factory。Markdown 使用 `pulldown-cmark 0.13.4` 的事件流生成受控 XHTML：原始 HTML 转义，链接只保留 label，图片只保留 alt，占位不获取路径或网络；首个 H1 前内容和各 H1 形成 section / TOC，固定的最小样式只补齐代码换行、表格边框、等宽代码与引用缩进。TXT 由 BOM、严格 UTF-8 或 `chardetng 1.0.0` + `encoding_rs 0.8.35` 识别，至少两个高置信整行章节标题才建立语义 TOC；相邻章节按约 1 MiB 软上限合并为 XHTML section，每章保留受控 fragment。两种格式都在发布前复核源文件未变化，使用同文件系统 staging 与原子发布；Markdown 源与单 section 上限为 16 MiB，ReaderManifest 仍最多 1000 sections / 2000 TOC items。

### CBZ

`reader::cbz` 以路径分段 ASCII 数字自然序排列 ZIP 内的 JPEG / PNG，忽略隐藏段、`__MACOSX` 和非图片成员，并为每图生成一个 Atha 控制的 XHTML section 与一个声明资源。`imagesize 0.15` 只校验 JPEG / PNG 魔数、非零尺寸、8192 单边和 20000000 像素预算；ZIP CRC 与 WebView `img.decode()` 继续覆盖其余损坏，尾部损坏显示可访问占位并允许继续导航。

### FB2 与 FBZ

`reader::fb2` 用已有 `quick-xml 0.41` 的声明编码支持做两遍有界流式解析，并用 `base64 0.22.1` 解码书内二进制。它只接受直接 `.fb2` 或恰含一个根级 `.fb2` 成员的 `.fbz`，将正文、notes body、目录、内部锚点和 JPEG / PNG 图片投影为 Atha 控制的 XHTML 与 manifest；源 stylesheet、外链、DTD、处理指令、脚本、未知正文元素、未知二进制类型、损坏引用及超限输入均拒绝。直接 FB2 上限为 64 MiB；FBZ 复用共享 archive 边界，成员仍受 16 MiB 上限。

### MOBI、AZW 与 AZW3

`reader::kindle` 使用固定且关闭默认 features 的 `boko 0.5.0` 恢复 PalmDOC / MOBI6 与纯 KF8 / AZW3。进入依赖前，Atha 独立验证 256 MiB 源上限、PDB record 表、MOBI version、compression、encoding、encryption、词典索引和正文 / HUFF 预算；纯 KF8 按 header 路由，不信任 `.azw` 后缀。依赖输出继续经过 Atha XHTML 白名单、链接重写、JPEG / PNG / GIF magic 与尺寸检查、唯一目录目标和原子发布，DRM、字典、未知压缩 / 编码、活动内容、悬空资源与超限输入稳定拒绝。`boko` 的公共 raw API 当前不能加载 KF8 flow stylesheet，因此移除对应 link，不发布悬空 CSS；书内图片和安全 inline style 保留，源样式完整保真留待上游 API 或真实需求证明需要最小 fork 时再补。

HUFF/CDIC 的预算按实际正文输出与重组工作量计算。图片等非正文数据不能用于估算正文扩展量。分别限制解压、字典缓存、KF8 重组、记录和章节投影，保持原记录编号及资源引用关系。

## 离线词典

`reader::dictionary::LocalDictionaries` 独立于普通书籍导入器，在应用数据根的 `Dictionaries` 目录事务导入、列出和移除词典。MDict v2 的 MDX 与最多四个 MDD 固定交给 `mdict-rs 0.1.4`，MDX 精确查询最多跟随八层链接；MDD 先查资源范围和 32 MiB 上限，再按块读取。经典 Kindle 只支持当前样本所需的 MOBI6、CP1252、HUFF/CDIC 与正排 INDX 精确查询，导入时按真实 HUFF 解压长度生成有界 `dictionary.offsets`，查询按稀疏首键和正文累计偏移二分后只解压目标 records；旧导入缺失 sidecar 时可重建。ORDT、自定义排序、names / keys 屈折变化、KF8 词典、DRM、全文和模糊查询稳定拒绝或不命中。

词典源、查询、词头、释义和资源均属于私有内容。Tauri 只把词典 ID、查询和安全结果送入固定 command，后台 lookup 使用 blocking worker，日志只保留操作、格式、资源数、结果数、耗时与稳定错误码。释义先移除脚本、来源样式、表单、嵌入、媒体、图片和资源节点，再把未知元素降为 `span` 并删除全部来源属性；结果同时保留兼容纯文本 `definition` 与只含固定语义元素和后端生成角色标记的 `definitionHtml`。来源样式、地址与未登记资源不得进入呈现结果。
