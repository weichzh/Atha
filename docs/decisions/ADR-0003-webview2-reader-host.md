# ADR-0003：Windows 独立阅读验证宿主

[atha-reader-host](../../reader/atha-reader-host/Cargo.toml) 通过 Wry 0.56、Tao 0.36 和 WebView2 独立验证排版、恢复、安全与性能。其结果只覆盖所测宿主和运行环境。应用前端仍不可用。

## 输入和资源隔离

- [启动参数](../../reader/atha-reader-host/src/windows/launch.rs)中 `--epub` 与 `--book-root` 互斥。后者必须在 `--manifest` 与单 XHTML 兼容入口 `--entry` 中选一个。`--verify-import` 只接受 EPUB 或 manifest。持久 WebView2 配置使用规范入口路径派生的 16 位十六进制状态键，页面不接收本地路径。
- [资源协议](../../reader/atha-reader-host/src/windows/protocol.rs)在编译时嵌入 HTML、CSS 和按固定顺序拼接的 `reader/web/` 模块。修改公共模块时要核对嵌入清单和初始化顺序。该宿主独立于内核库构建产物。
- `atha` 仅提供指定的宿主资源，`atha-book` 只读取当前 BookRoot。逐请求校验路径、媒体类型与来源；CORS 限定阅读器来源。CSP 默认拒绝，限制导航、新窗口、下载和外联。书籍无宿主命令权限，IPC 只接受经校验的非内容诊断事件。
- 采用自定义协议以逐项校验资源，避免开放目录映射或监听端口。正文解析、CSS 多栏分页和重排后的 Locator 恢复由[阅读内核](../architecture/READER-CORE.md)负责。测量时区分窗口逻辑像素、CSS 像素与设备像素。

## 验证基线

[Windows 专项脚本](../../scripts/check-reader-gate.ps1)支持 Sample、Memory、Recovery 和 Performance。Sample 按 SampleId 选择单个样本，其余三项校验固定大书夹具的源身份和 173 节清单。恢复验证在新进程核对中断前的状态；内存分三轮记录宿主与全部 WebView2 子进程的工作集。样本及私有内容留在获准的本地环境。

[性能检查](../../scripts/check-reader-slice.ps1)用单调时钟分阶段采样，记录设备、Runtime、样本、冷热状态、中位数和最近秩 P95。普通样本的本机 P95 上限为冷启动 2000 ms、首个稳定页 750 ms、热打开 120 ms、翻页 50 ms、字号重排 150 ms。公式密集样本的冷启动和热打开上限分别为 1500 ms 和 200 ms。翻页测到下一绘制帧，重排测到连续两个稳定绘制帧。内存单独记录。这些值仅用于对应的 Windows 基线。
