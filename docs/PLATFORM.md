# 平台边界与取证

当前没有可运行的应用前端。以下记录宿主接入条件和已有平台经验。涉及主机连接先查用户级 `HOSTS.md`，操作设备、访问私人资料或使用外部服务前分别取得授权。

## Tauri 与 WebView

- [原生命令](../reader/app/src-tauri/src/)按调用窗口和路由校验权限，书内消息与资料库维护分开。拖放和文件关联输入仍要核验来源、数量、路径长度和格式，避免授予通用文件系统权限。书籍无脚本、网络、文件系统或剪贴板权限。
- Windows 和 Android 的自定义协议使用 `https://<scheme>.localhost`，Linux 使用 `<scheme>://localhost`。比对协议和主机，部分 WebView 对自定义协议返回的 `URL.origin` 为 `null`。切换 origin 会影响已有 Web Storage。书根和封面协议独立校验。
- 生命周期：仅在排版稳定、可见、聚焦且有近期活动时累加阅读时长。隐藏、失焦时暂停并提交；`pagehide` 只作补充。用单调时钟计算短区间，丢弃休眠长间隔，墙钟只用于按本地日期拆分时长。
- [诊断日志](../backend/atha-backend/src/reader/telemetry.rs)只记固定事件、阶段、错误码、耗时和计数。书名、路径、URI、原文、内容哈希、查询、词头、释义和笔记均属私密内容。

参考：[Tauri IPC](https://v2.tauri.app/develop/calling-rust/)、[页面可见性](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)、[可视视口](https://developer.mozilla.org/en-US/docs/Web/API/Visual_Viewport_API)。

更改路由时同步核对 [Tauri 安全配置](../reader/app/src-tauri/tauri.conf.json)、[命令权限](../reader/app/src-tauri/permissions/reader.toml)、[平台能力](../reader/app/src-tauri/capabilities/)和[书根与封面协议](../reader/app/src-tauri/src/protocol.rs)。阻塞式导入和备份交给后台执行。桌面文件交接依赖就绪或失败通知，取消开书后应忽略迟到结果。

诊断只接受白名单中的错误码与阶段。预期资源缺失等 4xx 不记日志。变更日志插件时复核字段过滤和轮转：单文件 1 MiB，保留当前文件和最近两个归档。

## 本机验证宿主

- Windows 使用 WebView2，应用数据根为 `%LOCALAPPDATA%\Atha`。[独立宿主](../reader/atha-reader-host/)的运行参数、性能测量和持久配置独立于 Tauri。
- [Windows 资源协议](../reader/atha-reader-host/src/windows/protocol.rs)在编译时按固定顺序嵌入共享脚本。修改内核时同步检查嵌入清单和初始化顺序。`atha` 只提供宿主资源，`atha-book` 只提供当前书根声明的资源，逐请求校验来源、路径与媒体类型。
- [Windows 性能检查](../scripts/check-reader-slice.ps1)分开测量冷热启动、首个稳定页、翻页和重排。记录设备、Runtime、样本、中位数和 P95。区分窗口逻辑像素、CSS 像素与设备像素。内存计入宿主及其 WebView2 子进程。
- Linux 使用 WebKitGTK。GNOME 图形会话依赖用户会话中的显示和运行时环境。测试时隔离 XDG 数据、缓存、配置和状态，剪贴板检查使用独立显示环境。WebKitGTK 2.52.5 曾在 WebDriver 触摸操作时挂起，鼠标事件只能作为鼠标操作证据。

## Android 文件与存储

- Android 使用应用私有数据目录。系统文件选择器返回的 content URI 通过 [PickerInput / PickerOutput](../reader/app/src-tauri/src/platform_file.rs) 在独占缓存目录中流式中转。以系统返回的显示文件名核对允许的扩展名，不从 URI 或正文猜格式，不申请宽泛存储权限。限制数量及各格式字节数，异常退出后清理遗留临时文件。
- Android 私有存储曾拒绝硬链接。独占缓存内可用同目录重命名；普通目录不具备同样的防覆盖条件。系统云备份和设备传输要排除应用资料，避免绕过整库恢复校验。
- Rust 1.97.1 的 Unix 标准库文件锁在 Android 上可能返回 `Unsupported`。MessageStore 使用 `fs2` 协调维护锁。变更实现前须在目标文件系统复核共享锁、排他锁与并发恢复。
- 键盘展开时以宿主提供的剩余区域为准，避免重复扣除输入法高度。分别验证候选词输入、保存、返回、横屏与恢复。模拟器、不同输入法与真实触摸分开记录。

参考：[Android 存储访问框架](https://developer.android.com/training/data-storage/shared/documents-files)、[16 KiB 页面](https://developer.android.com/guide/practices/page-sizes)、[系统备份](https://developer.android.com/identity/data/autobackup)、[文件锁](https://docs.rs/fs2/0.4.3/fs2/trait.FileExt.html)。

## PCT-AL10 真机与 ADB 取证

- 真机操作须明确授权。按 serial 指定并核对型号，避免自动选取第一台设备。包名、版本、签名和在用功能以目标设备和对应制品为准。设备写入、降级、清数据和卸载分别确认影响与恢复途径。禁止为取证改变全局安全设置。
- 截图、录屏、界面结构和日志仅存于忽略目录 `artifacts/local/`，分享前脱敏。按当前视口、密度和界面核对操作位置。自动化输入、静态截图与自然触摸分别取证。
- 记录 Android、WebView、ABI、页大小、视口、密度、应用版本和场景。PSS 纳入主进程及归属明确的 WebView 渲染进程；同设备、同构建、同场景至少三轮配对取中位数。交叉核对 logcat 与 AppLog。
- `gfxinfo` 的 0 帧可能意味着未覆盖 WebView 合成路径。每轮重新识别可见且时间戳持续增长的 SurfaceFlinger 图层。FrameTracker 仅有 128 条环形记录，短场景后立即采集并记录截断。API 29 缺少 FrameTimeline，呈现间隔无法独立区分应用和合成器耗时。录屏仅作视觉复核。

参考：[Android Debug Bridge](https://developer.android.com/tools/adb)、[`dumpsys`](https://developer.android.com/tools/dumpsys)、[UI Automator](https://developer.android.com/training/testing/other-components/ui-automator)、[慢帧与冻结帧](https://developer.android.com/topic/performance/vitals/render)、[Android 10 SurfaceFlinger latency 源码](https://android.googlesource.com/platform/frameworks/native/+/refs/heads/android10-release/services/surfaceflinger/SurfaceFlinger.cpp)、[AOSP FrameTracker 的 128 条环形记录](https://android.googlesource.com/platform/frameworks/native/+/60f3ab275ef3ddf3afcdfdce4eb09b59024fec51/services/surfaceflinger/FrameTracker.h)、[FrameTimeline 平台要求](https://android.googlesource.com/platform/external/perfetto/+/refs/heads/main/docs/data-sources/frametimeline.md)。
