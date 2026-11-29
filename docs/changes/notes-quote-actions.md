# 书内对话：点原文回跳，快照收入菜单

## Status

accepted

## Problem

根引文下方的正文与上方「跳回原文」「历史快照」分离，常用跳转和低频快照并排。窄屏即使执行了回跳，笔记浮层也会遮住实际落点。

## Scope

只改书内笔记工作区的根引文操作、必要的正文显露和直接回归。沿用当前 Locator、对话、原文锚点、历史快照及展示安全边界；不改资料库「记忆」、聊天搜索与排版、数据契约或阅读内核。

## Architecture Impact

none

## Acceptance Criteria

- 已保存的根引文是实际可点、可触摸和可用键盘激活的回跳入口；待发草稿仍为静态摘录。
- 使用该根消息的当前 canonical Locator。笔记遮住或隐藏正文时，成功回跳直接显露原文；并排可见时保留工作区。
- 回看原文期间保留当前对话和未发送内容。再次打开笔记直接回到该对话；不自动发送或写入草稿，主动关闭与离开阅读器的行为不变。
- 历史快照只从同一根引文的更多菜单打开。只开合菜单不跳页；弹窗显示该根消息的原有存档版本，关闭后焦点回更多按钮。
- hover、按下、键盘焦点和菜单高亮用填色区分，不画状态框线。

## Files And Steps

- `NotesWorkspace` 将回跳放在引文本身，以 Bits UI 的菜单和对话框连接快照；`ReaderView` 按已有分栏与显示职责处理回跳后可见性。
- 扩充已有工作区定位回归，保留同章错页、阅读进度、原文可见性和记忆页来回断言；同步阅读界面说明。真实目标后续验收参考 [Issue #1](https://github.com/weichzh/Atha/issues/1)。

## Checks

使用同一公开多页夹具对照基底和候选。候选一次生产构建，Chromium 验证触摸、键盘、菜单和可见原文；在干净候选上按实际 PR 基底跑工作流门。Linux 原生由父任务单独验收，Android 合入用户指定的统一试装包再验。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 涉及原生设备、扩大界面范围、外部写入或合并时交给父任务。

## Rollback

回退此变更即可恢复独立按钮和既有工作区行为，无需迁移用户数据。

## Approval

用户明确指定「笔记/对话中点击原话跳回原文，历史快照放菜单，不再平铺两个按钮」。父任务确认以上范围作为独立切片实施。

## Result

- Iteration: 1。基底 `beb85cc3` 的源码预览在 360、1400 CSS px 显示两个独立按钮；点击引文不改变进度，点旧跳转按钮仍保留笔记浮层。首个候选构建的触摸检查抓到组件 trigger 未获得 scoped 样式，点按目标不足 44 CSS px。
- Repair: 将快捷菜单触发器样式作用到实际按钮；主文和更多菜单仍是两个独立命中区。桌面菜单专项在分栏重排后再制造同章错页，等待键盘真实聚焦后再选择快照，区分工作区布局变化与菜单导航。
- Validation cases: 最终生产产物的 Chromium 149 工作区专项通过 360×713、1000×713、1400×1100、1400×900。窄屏点按原话直接显露唯一可见 Range；1000 CSS px 鼠标回跳显露原文；桌面 Space 回跳保留并排对话。开菜单、查看版本、逐层返回不换页；历史和当前快照均正确，焦点在弹窗和原触发器之间恢复。标注专项另验草稿不出现入口、精确回跳和取消后仍可标注。Svelte 类型检查零错误、零警告。
- Remaining delta: Linux 原生检查。
- Evidence level: Linux 上的 Vite 生产产物、Chromium Playwright 和触摸/原生返回桥模拟。
- Stop reason: 原生及提审由父任务接手。

- Iteration: 2。Linux 检查首轮误读引文容器的排版空白，且窄屏笔记打开时页脚不挂载。
- Repair: 读取引文按钮的实际文案；笔记遮住正文期间比较完整存盘 Locator，重新显示正文后验证实际可见高亮。
- Validation cases: 使用同一 Linux 候选复验下列同章错页、历史焦点和引文回跳，未重复构建。
- Remaining delta: 统一包 Android 真机验证和独立审查。
- Evidence level: Linux WebKitGTK 独立 X11 环境。
- Stop reason: 原生专项通过，进入提审。

- Iteration: 3。Codex 审查发现，回跳时自动关闭工作区会卸载编辑器，丢失未发送的回复或修订。旧候选在 1000 CSS px 回跳后只能重新打开笔记列表，复现失败。
- Repair: 回看原文时隐藏当前对话但保留其编辑器；再次打开笔记恢复同一对话。真正关闭仍释放编辑器，不增加草稿存储。
- Validation cases: Chromium 在触屏与中宽分别验证回复目标、可视编辑文本、Markdown 源码及修订目标完整恢复；Linux WebKitGTK 的 `source-return` 复验窄屏显露原文、焦点归还与 Markdown 回复恢复。标注专项与类型检查通过。
- Remaining delta: 修订审查及统一包 Android 真机验证。
- Evidence level: Chromium 生产产物、Linux WebKitGTK 独立 X11 环境。
- Stop reason: 回归通过，交由 Codex 复审。

## Review

GitHub Codex 对 `29da285a` 提出草稿丢失问题，修复与复验见 Iteration 3。

## Evidence And Residual Risks

基底/候选的截图与运行记录位于 `artifacts/local/notes-quote-actions/{baseline,candidate}/`。使用 `node reader/app/tests/reader-app.browser.mjs --reader-workspace` 复用公开多页夹具和可见 Range 断言，不运行其他浏览器场景。标注验证沿用其独立入口。

Linux WebKitGTK 隔离窗口复用 `reader:verify -- source-return --application "$app"`。360 CSS px 下，从同章下一页打开「笔记」和原线程；快照关闭后 Locator 未变，焦点返回「更多原文操作」。输入未发送的 Markdown 回复，再点引文，唯一原文高亮实际可见，焦点返回阅读区；重开笔记，原回复仍在。收据位于 `artifacts/local/notes-quote-actions/draft-repair/source-return.json`。

宽屏保留对话由 Chromium 验证。PCT-AL10 在同一个统一试装包复验触摸和系统返回。
