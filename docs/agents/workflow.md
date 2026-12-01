# Atha 仓库协作与检查入口

开始、恢复或关闭仓库任务前读取 `AGENTS.md`、`CONTEXT.md`、`docs/ACTIVE.md` 和对应 Context Bundle。外部技术与标准的官方入口见 `docs/agents/references.md`；涉及框架行为、API、兼容性、错误或性能时，按需核对对应版本的官方文档或源码。

## 工作路径

先按[工作协议](../workflow/PROTOCOL.md#任务分类)区分 `audit`、`fast` 和 `change`。在获批范围内工作，保留其他在途改动。

- **直接走 PR**：能在一个 PR 内改完、验完的 `fast` 改动，写清差异和验证即可。
- **用 Issue 跟踪**：需要排期、跨会话交接或等候后续验收时，按 [Issue 规则](issue-tracker.md)登记或复用已有条目。
- **先写 change**：需要按协议批准实施范围时，用 `docs/changes/<slug>.md` 定范围、验收和必要的回滚，获批后开工。有关联 Issue 时互相链接：Issue 跟踪还有什么待做，change 记录批准怎么做，PR 给出实际差异、检查和审查。

## GitHub Flow

1. **开短期分支**：完成[开工盘点](#先收尾再开工)后，独立任务从最新远端 `main` 开分支；经批准依赖未合入工作时，记录所依赖的分支和提交。串行任务可复用干净的项目工作区；需要隔离时，由当前客户端管理工作树，不以开工作树替代收尾。
2. **开发并提交**：一个分支只处理一项相关变化。修复可复现的行为时，先证明回归用例能抓到原问题，再确认修复后通过。
3. **验证后提审**：候选提交完成后，按[本地检查](#提审前在本机检查)验证干净工作树。获准外发后再推送、开 PR；需要早期反馈可先开 Draft，并标明未跑的检查。PR 写清被测提交、环境、结果和未覆盖项。
4. **审查并合入**：处理阻塞意见。候选或目标基底变化时，只复核受影响的检查与审查。确认 PR 当前 head 就是已审查的候选，获得明确授权后才合入 `main`。
5. **收尾**：更新受影响的文档与 `ACTIVE`；有关联 Issue 时，按[交接与关闭规则](issue-tracker.md)更新。交付时核对本任务的分支、工作树、未提交改动和 PR；对已获准清理且无后续依赖的产物，先保全要留的证据，再由客户端回收工作树、清理分支。仍待审查、验证或授权的，点名对象、缺什么、由谁做下一步。

## 先收尾再开工

默认串行开发。在创建任务分支、启动独立工作树或委派新实现之前，盘点整个仓库，而不是只看当前目录的 `git status`：

- 列出所有工作树及其占用者，检查每棵工作树的已暂存、未暂存和未跟踪改动。
- 核对本地 `main` 和最新远端 `main` 的同步状态，列出仍有独有改动的开发分支及其关联的开放 PR；也检查没有对应本地分支的开放 PR。
- 查阅在途工作的交接和验证，区分已合入可清理、已完成待合入、未完成、待放弃。未提交改动先审内容；只提交确定应该保留且归属明确的改动。

先完成已获授权的收尾。未经授权，不为清空分支而合入、关闭 PR、推送、丢弃改动或删除工作树。剩下需要决定的，开工前一次列明对象、未完成的原因、建议合入／暂缓／放弃，以及下一步和所需授权。查不到远端状态或有工作树无法检查时，说明缺口，不把未知算作已收尾。

没有遗留即可开工；有未收尾事项时，只有用户明确同意暂缓或并行，才能带着这项例外开工，并留下恢复条件。默认收尾状态是与远端同步、工作区干净的 `main`，没有未处置的开发分支、工作树或 PR。该盘点不阻止为处理遗留事项本身进行审查、修复、验证或维护收尾规则。

## 预览并选择清理项

`mise run repo:cleanup` 显示本地分支、失效的 `origin` 跟踪引用和工作树。要实际清理，从与远端同步的本地 `main` 运行 `mise run repo:cleanup -- --apply`，输入要删除的编号；空行取消。未进主线的提交（包括只剩失效跟踪引用的提交）、仍被工作树占用或跟踪的引用，以及标记保留的分支不会列为可删。工作树由客户端管理；本命令不删文件、不推送。

## Review、迭代与证据

独立审查与迭代记录按[变更协议](../workflow/PROTOCOL.md#change-记录)执行。

检查从成本最低且最能区分假设的步骤开始：配置、语法和静态预检，受影响 Module 的目标检查，仓库 gate，最后才是高成本 GUI、真实目标或 benchmark。低成本检查失败时先停止扩展并修复；预期拒绝必须由项目脚本确认正确失败类型并返回零，意外接受、错误失败类型或未完成检查返回非零。

## 提审前在本机检查

在 T3 中交付任务时，代理先在候选所在的干净工作树完成下列适用检查，失败先处理，再提审。已有同一候选、基底和环境的有效结果就直接引用。检查都在本机执行，`git push` 不启动测试。

- **候选差异**：`bash scripts/check-workflow.sh --base origin/main`。以实际 PR 目标替换基底；按协议走 `fast` 时加 `--kind fast`。检查共同祖先到候选的已提交差异及空白错误；检查工作树时不带参数。纯文档改动到这里即可。改动文档门本身时，用 `python3 scripts/tests/test_doc_guard.py -v` 复验真实 Git 历史的正反例。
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
