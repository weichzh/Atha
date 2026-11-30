# 修复移动界面审查确认的五项问题

## Status

accepted

## Problem

侧滑返回区域被当作整页视觉留白；最窄书架的末个排序项几乎看不到。主导航宣告为标签页却没有对应的键盘模式。书内字号和亮度滑块无可访问名称，应用设置的试用滑杆取消触摸时仍可能保存。

## Scope

修复本轮五项。保留三页导航、书架等既有内容、四项双向排序、全书默认排版存储和阅读器手势。经 PR 将已验证的局部试用和修复一并合入；不迁移其他界面、不发布或安装。

## Architecture Impact

present

Android 桥将应用壳的实际视觉遮挡和阅读器稳定避让分开：书架、记忆、设置不用让出只被系统侧滑占用的区域；阅读器沿用原避让和翻页契约。相比减少各页固定内边距，分离数据可以保留横屏挖孔以及真正需要的系统栏空间。保持原有 IME resize、来源边界和存储格式。同一 APK 构建宿主与前端；用模拟桥验证布局，再编译 Android 宿主。

## Acceptance Criteria

- 普通竖屏书架左右各 16 CSS px；同样真实视觉 inset 有无侧滑区域不改变应用壳宽度。可见状态栏、横屏挖孔、底栏和键盘仍避让。
- 320 CSS px 有可直接操作的排序入口，仍可换字段及反转当前字段，不减触控热区。
- 主导航分别可通过键盘激活并只标明一个当前页；原导航和 Back 行为不变。
- 书内两个滑块在实际焦点元素上分别有读屏名字和单位。试用滑杆正常松手或键盘可保存，取消不写入且还原，保存失败可重试。

## Files And Steps

基于试用提交 `d6d9877c`。先拆分桥的布局数据，再修窄屏工具栏、导航和两个排版入口。保留并更新实际受影响的浏览器／平台驱动。

## Checks

同一生产构建跑 Android 模拟桥、窄屏排序、应用排版和书内无障碍正反例；做 Kotlin 定向编译。记录当前设备未验证的真实触摸与 TalkBack。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 完成本地候选，若需装机单独安排。

## Result

- `iteration: 1` — `review findings:` 试用版在模拟 30 CSS px 侧滑区下把书架左右边距扩大至 46 px；320 px 工具栏裁切排序，滑杆取消误存，书内滑杆无名称，主导航误标为标签页。 `repair:` 分离视觉与阅读安全区，加入窄屏排序菜单，修正两个入口的滑杆及导航语义。 `validation cases:` Chromium 复现修前读数并验证书架边距、真遮挡、输入法时序、返回、滑杆录入与回退、名称和单位。 `remaining_delta:` 实图发现窄屏两个图标未靠右、排序菜单带默认焦点框。 `evidence level:` 生产前端与模拟桥。 `stop reason:` 修正可见问题后再验。
- `iteration: 2` — `review findings:` 菜单打开时仍须按右对齐与无框线约束验收。 `repair:` 右侧图标保持原位，弹层用实体底色、阴影及行高亮。 `validation cases:` Chromium 320 px 键盘和触摸选项、双向排序、Back、回焦；390 px 无实际遮挡时书架各留 16 CSS px，真实左遮挡 20 px 时边距为 36 px；取消触摸后亮度预览及持久值都回到 93%，松手和键盘可正常保存。设置／书内偏好往返、记忆、选区及强制色反馈专项通过；Svelte 检查、Vite 构建、Android arm64 Release Kotlin 编译通过。同一 Linux WebKitGTK 候选通过 `settings` 与 `shelf`。 `remaining_delta:` Android 真机手势、实际系统遮挡和 TalkBack 尚未实测。 `evidence level:` Chromium、Android Kotlin 编译、Linux 真实 WebView。 `stop reason:` 本地候选完成，未试装。

## Review

以审查正反例、消费端兼容检查和实际窄屏界面复核；按 GitHub Codex 审查结果处理合入前问题。

## Evidence And Residual Risks

修前复现在 `artifacts/local/ui-audit-d6d9877c/`，修后专项日志和 Linux 收据在 `artifacts/local/ui-audit-fixed/`，320 px 排序菜单实图在 `artifacts/local/shelf-favorites-switcher/mobile-320-sort.png`。Linux 复验直接消费 `linux-candidate.path` 所指的候选，同一次构建运行两个专项，不跑全量。回退本修复提交即可恢复旧行为，不需还原任何用户数据。
