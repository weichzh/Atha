# 开发与验收

## 工作路径

按[项目约定](../../AGENTS.md)确定本次目标和授权。独立任务从最新远端 main 开短期分支；依赖本地候选时先确认基线。多人或多工作树修改同一区域时，先明确归属和整合顺序。需要跨会话跟进时可用[已有 Issue](issue-tracker.md)交接。

修复缺陷时先复现，再按原条件验证。按风险决定是否需要额外的独立审查。提交前检查实际差异；提审时说明改动、验证结果和剩余问题。获得授权后再推送和开 PR，合入前确认当前提交已通过对应检查和审查。

## 内核检查

在仓库根目录运行。Node 和 pnpm 版本见[项目工具配置](../../.mise.toml)，Rust 版本见[工具链配置](../../rust-toolchain.toml)。

```bash
mise exec -- pnpm --dir reader/app check
mise exec -- pnpm --dir reader/app build
```

`build` 仅生成内核库。[构建配置](../../reader/app/vite.config.ts)分别指定阅读和快照入口。按改动选择一项或多项专项检查：

| 范围                                      | 命令                                             |
| ----------------------------------------- | ------------------------------------------------ |
| Chromium 真实排版、书签、续读、快照和草稿 | `mise exec -- pnpm --dir reader/app test:kernel` |
| 输入、导航与选区                          | `mise run reader:check -- interaction`           |
| 消息与正文                                | `mise run reader:check -- messages`              |
| 书架数据与阅读状态                        | `mise run reader:check -- shelf`                 |

后端改动按[代码地图](../codebase/MAP.md)选择对应的 Rust 集成测试。使用公开或合成样本和真实依赖。修改 README 或阅读内核文档时，同步核对 [Markdown 导入测试](../../backend/atha-backend/tests/text_import.rs)依赖的标题、目录和正文。

## 验收范围

分别记录静态检查、本机、[独立 Windows 宿主](../decisions/ADR-0003-webview2-reader-host.md)、模拟器和真机结果。当前没有可运行的应用前端，应用端到端验收与发版暂停。恢复前端后，发布前需在目标平台完成[完整阅读和资产恢复验收](../ACTIVE.md)，核对所测版本与实际交付物。
