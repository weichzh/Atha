# ADR-0007：本地诊断与隐私

## 决策

1. 使用 Tauri 官方 `tauri-plugin-log` 与标准 `log` facade。默认目标保留平台 stdout 和 AppLog，生产最低级别为 Info；target filter 只接受 `atha::`，避免依赖日志绕过字段约束。
2. 单文件达到 1 MiB 时轮转，只保留当前文件和最近两个归档；记录使用 UTC 和插件默认格式。
3. Tauri Adapter 只写固定键值：event / operation、outcome、mode、stage、code、duration_ms、count 与 reader 页面数值。禁止书名、路径、内容哈希、原文、笔记、查询和提示词。
4. reader error IPC 使用 `error|code|stage`；code 与 stage 都由 backend 白名单验证。显示文案不进入 IPC 或日志。
5. 预期的无书资源、非法路径、未支持 MIME 等 4xx 不记录；只有锁中毒、读取失败等 5xx 类内部错误记录稳定 code。
6. Windows benchmark Recorder 保留正式 CSV 和安全探针；普通日志不复制其全量热路径指标。

升级日志插件后，在对应平台复核轮转、保留数和字段过滤。以正常读取和固定失败两种场景检查日志，敏感字段及预期 4xx 均应为零。性能测量使用有明确起止点、样本和环境记录的独立基准。

参见[遥测校验](../../backend/atha-backend/src/reader/telemetry.rs)、[阅读内核测试](../../backend/atha-backend/tests/reader_slice.rs)与[平台取证](../agents/references.md)。
