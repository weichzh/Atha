# 开发与验收

## 工作路径

按[项目约定](../../AGENTS.md)确定本次目标和授权。独立任务从最新远端 main 开短期分支；依赖本地候选时先确认基线。多人或多工作树修改同一区域时，先明确归属和整合顺序。需要跨会话跟进时可用[已有 Issue](issue-tracker.md)交接。

修复缺陷时先复现，再按原条件验证。按风险决定是否需要额外的独立审查。提交前检查实际差异；提审时说明改动、验证结果和剩余问题。获得授权后再推送和开 PR，合入前确认当前提交已通过对应检查和审查。

## 预览并选择清理项

`mise run repo:cleanup` 显示本地分支、失效的 `origin` 跟踪引用和工作树。要实际清理，从与远端同步的本地 `main` 运行 `mise run repo:cleanup -- --apply`，输入要删除的编号；空行取消。未进主线的提交（包括只剩失效跟踪引用的提交）、仍被工作树占用或跟踪的引用，以及标记保留的分支不会列为可删。工作树由客户端管理；本命令不删文件、不推送。

## 提审前在本机检查

按影响范围选择，复用同一候选、基底和环境的有效结果。完整日志和本机验收材料按需放在 Git 忽略的 `artifacts/local/`。

- **候选差异**：`bash scripts/check-workflow.sh` 检查工作区已跟踪文件相对 HEAD 的空白错误及 Bash 脚本的平台边界。正式提审在干净工作树用 `bash scripts/check-workflow.sh --base origin/main`，按实际目标替换基底。只检查共同祖先到候选提交的差异，不要求同步修改文档。修改检查脚本后用 `python3 scripts/tests/test_doc_guard.py -v` 验证。
- **代码改动**：按实际范围跑指定文件、Rust test target 或既有专项。重复组合可用 `mise run reader:check -- shelf`（书架）、`interaction`（导航与选区）或 `messages`（消息模型与正文）。该入口只运行所选单测和前端类型检查。卷页的浏览器回归见 `reader/app/tests/page-turn.browser.mjs`，对页用 `--spread-only`；先准备 Vite 产物，结果按 Chromium 证据记录。
- **原生行为**：先用 `app=$(mise run linux:run -- --build-only)` 保留 Linux 候选，然后用 `mise run reader:verify -- shelf --application "$app"` 验书架往返。用 `mise run reader:verify -- --help` 选场景；例如正文复制用 `clipboard`、引用回跳用 `source-return`、公式用 [私有样本入口](references.md#linux-gnome-目标测试)。每次只执行一个场景，不编译、不打包。系统输入、安装或原生桥按对应平台验收。

旧 Windows WebView2 内核专项与 Linux 场景分开。用 `pwsh -File scripts/check-reader-gate.ps1 -Scenario Sample -SampleId <id>` 选一个样本；其他 Windows 项见[内核验收](../architecture/READER-CORE.md#m2-交付门槛)。

Linux 验收使用同次构建保留的候选及同目录下的 `fixtures/`。指定独立二进制、解包的 `AppRun` 或旧候选时，用 `--fixtures DIR` 指向与其对应的工具。夹具 writer 绑定构建时的工作树，从该工作树执行验证；不要将不同源码的工具或内核诊断数据当成候选证据。单独运行 `mise run linux:run` 会构建并按正常方式开窗；直接运行 `"$app"` 则试用同一候选，不会结束用户窗口。

## 发版单独验收

默认在 `0.1.x` 线上递增补丁版本；只有用户明确要求时才提高次版本或主版本。

每次发版从同一个版本标签交付 Linux x86_64 AppImage 和 Android ARM64 APK。APK 用 `hermes send` 作为附件发给维护者，核对附件回执。正式公开前，GitHub Release 的安装包只附 AppImage；维护者确认正式公开后，再把届时纳入支持范围并通过验收的各平台正式安装包一并附到 GitHub Release。

Linux AppImage 分开打包和复验。保留输出的包路径和 JSON 收据；脚本不装包、不触碰既有包：

```bash
app=$(mise run linux:run -- --build-only --release)
package=$(bash scripts/check-reader-candidate.sh --build-only --application "$app")
bash scripts/check-reader-candidate.sh --appimage "$package" --fixtures "$(dirname "$app")/fixtures"
```

Android APK 按[真机流程](references.md#pct-al10-真机与-adb-取证)构建和校验。发出前核对实际 APK 的版本、应用 ID、版本码和签名，确认与已交付版本的覆盖升级兼容性。正式公开前如需切换签名，先确认现有试装版的迁移路径。

记录上版 tag（首发记录公开基底）、本次候选提交、版本及实际安装包。从这段差异列出用户会遇到的变化，在预定目标平台验证安装或覆盖升级、启动和受影响的真实操作。记录所用包、证据和未测项；模拟器与 debug build 的结果分别记录。获准后发布已验证的包；重新构建或换包时，先复核受影响的证据。
