# 开发与验收

在仓库根目录使用[项目工具版本](../.mise.toml)和 [Rust 工具链](../rust-toolchain.toml)。按改动选择专项检查，默认使用公开或合成样本。

## 内核与后端

| 范围                                                           | 命令                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 类型检查                                                       | `mise exec -- pnpm --dir reader/app check`                                     |
| 只构建阅读与快照库                                             | `mise exec -- pnpm --dir reader/app build`                                     |
| 构建后用 Chromium 验证检索、分页、书签、续读、配色、快照和草稿 | `mise exec -- pnpm --dir reader/app test:kernel`                               |
| 输入、导航与选区                                               | `mise run reader:check -- interaction`                                         |
| 消息与正文                                                     | `mise run reader:check -- messages`                                            |
| 书架数据与阅读状态                                             | `mise run reader:check -- shelf`                                               |
| 整库备份、删除与中断恢复                                       | `bash scripts/check-local-data.sh`                                             |
| 仓库 Markdown 导入                                             | `mise exec -- cargo test --locked -p atha-backend --test text_import imports_` |

[Markdown 导入测试](../backend/atha-backend/tests/text_import.rs)直接读取 [README](../README.md) 和[阅读内核](READER-CORE.md)，检查标题、目录、正文和生成样式。移动样本时一并更新 [Windows 验证脚本](../scripts/check-text-source.ps1)。

## 目标平台验收

[Windows 专项检查](../scripts/check-reader-gate.ps1)可按 SampleId 运行单个样本。Search、Memory、Recovery 和 Performance 使用指定的 173 节大书，使用前确认样本访问权限。Search 在 Chromium 核对 288 条命中、104 个章节及无截断；内存、重启恢复与性能使用[独立宿主](PLATFORM.md#本机验证宿主)。

当前应用前端已移除。重新接入后，发布前在实际交付版本上完成以下验收：

- [完整阅读体验](https://github.com/weichzh/Atha/issues/1)：在 Windows WebView2 和 Android 真机验证原创 EPUB 导入、阅读、选区、笔记及原文回跳。重点核对失效引文是否误跳章首。
- [阅读资产耐久性](https://github.com/weichzh/Atha/issues/2)：获授权后用隔离的真实书库副本验证重启、备份恢复和原文回跳。覆盖 WebView 写入失败、Android 文件写入中断和恢复后草稿归属。
