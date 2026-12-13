# 开发与验收

在仓库根目录使用[项目工具版本](../.mise.toml)和 [Rust 工具链](../rust-toolchain.toml)。按改动选择专项检查，默认使用公开或合成样本。

## 验证一次改动

在任务分支运行 `mise run verify`。默认从本地 `main` 与当前提交的共同祖先比较到工作区，包含分支提交、暂存、未暂存和未忽略的新文件。重命名按旧路径删除和新路径增加分别判断。只检查尚未提交的工作时指定 `--base HEAD`。

```bash
mise run verify -- --plan
mise run verify -- --base HEAD
```

`--plan` 只列计划。执行时，[选择规则](../scripts/verify.py)按路径合并专项。例如改动归档读取会检查 EPUB、CBZ 和 FB2；改动消息备份会检查资源持久化和整库恢复。检查失败返回 1，存在无法归类的文件或基准无效返回 2。无差异时明确报告未执行检查。

路径规则无法推断全部间接依赖。按实际消费者补验，尤其要核对跨平台、数据兼容和重启恢复。日常检查与发布验收分开，变更验证不会自动安装应用或选择私人样本。

## 内核与后端

| 范围                                                           | 命令                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 工作区差异、Rust 格式与类型检查                                | `mise run check`                                                               |
| 只构建阅读与快照库                                             | `mise exec -- pnpm --dir reader/app build`                                     |
| 构建后用 Chromium 验证检索、分页、书签、续读、配色、快照和草稿 | `mise run test:kernel`                                                         |
| 输入、导航与选区                                               | `mise run reader:check -- interaction`                                         |
| 消息与正文                                                     | `mise run reader:check -- messages`                                            |
| 书架数据与阅读状态                                             | `mise run reader:check -- shelf`                                               |
| 消息存储、快照、修订与检索                                     | `mise run test:storage`                                                        |
| 整库备份、删除与中断恢复                                       | `mise run test:recovery`                                                       |
| 仓库 Markdown 导入                                             | `mise exec -- cargo test --locked -p atha-backend --test text_import imports_` |

[Markdown 导入测试](../backend/atha-backend/tests/text_import.rs)直接读取 [README](../README.md) 和[阅读内核](READER-CORE.md)，检查标题、目录、正文和生成样式。移动样本时一并更新 [Windows 验证脚本](../scripts/check-text-source.ps1)。

## 目标平台验收

[Windows 专项检查](../scripts/check-reader-gate.ps1)可按 SampleId 运行单个样本。Search、Memory、Recovery 和 Performance 使用指定的 173 节大书，使用前确认样本访问权限。Search 在 Chromium 核对 288 条命中、104 个章节及无截断；内存、重启恢复与性能使用[独立宿主](PLATFORM.md#本机验证宿主)。

当前应用前端已移除。重新接入后，发布前在实际交付版本上完成以下验收：

- [完整阅读体验](https://github.com/weichzh/Atha/issues/1)：在 Windows WebView2 和 Android 真机验证原创 EPUB 导入、阅读、选区、笔记及原文回跳。用窄屏、大字和读屏检查完整书名，分别用触摸和键盘完成阅读操作。测试不同 Android 输入法下的编辑、保存和返回。引文失效时，确认没有误跳章首，重新打开书籍后仍保留原进度。
- [阅读资产耐久性](https://github.com/weichzh/Atha/issues/2)：获授权后用隔离的真实书库副本验证重启、备份恢复和原文回跳。覆盖 WebView 写入失败和 Android 文件写入中断。批量操作中断、备份缺源或取消恢复时，核对已完成和未处理的项目，重启后确认书籍、进度、笔记和快照属于同一套资料。在同一设备恢复另一份备份后，核对旧草稿是否仍对应原书版本和写作对象。
