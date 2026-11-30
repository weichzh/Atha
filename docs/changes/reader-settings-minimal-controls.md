# 书内排版面板与极简菜单

## Status

accepted

## Problem

切换书内排版的三个作用域会改变桌面弹窗外框，窄屏虽共用抽屉高度，却得滚过逐列堆叠的控件。极简「更多」重复承载目录、进度、日夜等入口，底栏还常驻笔记手势提示。

## Scope

- 「默认／本书／CSS」共用一个定高面板，顶部把手收起，内容区独立滚动。控件按组排布；只有切换内容有短过渡，尊重减少动态。
- 极简「更多」只留「样式设置」「退出极简模式」。进度文字复用独立进度浮层；移除常驻手势提示，保留上滑与 N 快捷键。在极简、上滑不可用时，展开的阅读控件提供单个笔记入口。
- 不改变偏好写入作用域、CSS 校验与书源边界、正文重排、软键盘避让机制、经典控件、应用设置与全局样式。日夜独立主题、高亮样式和应用设置收口另议。

## Architecture Impact

none

## Acceptance Criteria

- 在窄屏与桌面分别切换三态：外框、把手及标签位置不变，CSS 加载、编辑与独立滚动不推动外框；减少动态时不播放切换动画。
- 把手、Escape 与宿主 Back 都能收起并恢复入口焦点；危险确认先于父面板处理，软键盘及编辑过程不改正文位置。
- 仅切换标签或收起面板不得写入偏好、移动 Locator；改变设置继续使用原写入作用域及重排契约。
- 极简菜单恰有两项，原上滑仍可用；连续滚动或关闭手势时可从展开的控件直接打开笔记，不强制分页。经典入口、阅读位置和其它原测试行为保留。

## Files And Steps

在 `beb85cc3` 独立实现。以 Bits UI 的 Tabs 组织 `ReaderSettingsDialog.svelte` 内部面板；在 `ReaderView.svelte` 收口极简菜单并复用进度、笔记与返回路径。更新读者 UI 地图及受影响的测试夹具。#37 共改默认表单与 Linux 验证，#38 共改 `ReaderView.svelte`，本切片不依赖二者。

## Checks

先用未修改源码复现外框变化或冗长菜单。候选只构建一次并复用：Chromium 阅读控件、设定面板与受改夹具，定向偏好/返回单测、类型检查和 `bash scripts/check-workflow.sh --base origin/main`。截图记录窄屏和桌面明暗。WebKitGTK 与 PCT-AL10 由后续授权验收。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `2`
- Unchanged-delta limit: `1`
- Human stop: 范围需要重新决定，或下一步须操作真实设备、共享桌面时停止。

## Rollback

回退本切片提交即可恢复旧面板和菜单；没有数据迁移。

## Approval

父任务交接确认用户批准以上切片；共用检出中由实现子任务编写和提交，父任务提审，独立审查由 GitHub Codex 完成。

## Result

| iteration | review findings                                                                                               | repair                                                                                                     | validation cases                                                                           | remaining_delta                                 | evidence level                  | stop reason                            |
| --------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------- | -------------------------------------- |
| 1         | 基线三态在桌面分别高 748.25、713.25、418.25 CSS px；极简菜单有 7 项。连续滚动与关闭上滑时，不能靠手势到笔记。 | 使用定高容器与 Bits UI Tabs，保留 CSS 编辑实例和各标签的滚动；菜单收为两项，复用进度和既有笔记入口。       | 三态外框、键盘切换、CSS 草稿与验证、两种笔记无手势场景、点击把手与 Back。                  | 检查暗色编辑器与连续 Back。                     | Chromium 预检。                 | 进入同候选的视觉与交互验证。           |
| 2         | 暗色选区对比不够；旧的返回防抖压住新开的浮层。对页夹具仍在翻页层的旧父节点找正文。                            | CSS 编辑器使用既有界面色彩 token；返回防抖只拦没有新浮层时的重复关闭；对页夹具改用实际父节点继续验证书脊。 | 单次生产构建复用给四条 Chromium 专项；核对排版设置、进度、笔记、标注、对页，并看明暗截图。 | GitHub Codex 审查；WebKitGTK 与 PCT-AL10 复验。 | Chromium、类型、72 项定向单测。 | 交给父任务提审；未操作共享桌面或设备。 |

## Review

等待父任务在 GitHub 提审。

## Evidence And Residual Risks

本机 Chromium 149.0.7827.55:390 × 844 视口三态外框均为 390 × 590.796875 CSS px；1280 × 820 视口三态均为 640 × 560 CSS px。把手与标签位置不变。窄屏减少动态，桌面保留内容过渡；CSS 编辑中缩短并恢复浏览器视口，编辑焦点、草稿与 Locator 保留。纯切换和关闭后持久记录不变；有效 CSS 写入本书，默认亮度只写入应用记录，非法 CSS 保留错误但不写入。

- `pnpm --dir reader/app build`、`pnpm --dir reader/app check` 及 `node --test reader/web/{reader-state,navigation,interaction,style-module-package}.test.mjs` 通过。
- 同一构建通过 `reader-chrome.browser.mjs`、`reader-app.browser.mjs --settings-sections`、`reader-annotation.browser.mjs` 和 `page-turn.browser.mjs --spread-only`（均位于 `reader/app/tests/`）。更新 Linux 驱动的标签选择器，`bash -n scripts/lib/reader-linux-ui.sh` 通过。
- 基线与候选截图、日志在 `artifacts/local/audits/reader-settings-minimal-controls/`。候选有桌面浅色、窄屏夜色的三态、CSS 编辑器及极简菜单截图。
- 收尾实图发现 CSS 编辑器焦点描边、作用域下划线和极简菜单分隔线。改用行号区对比色显示编辑焦点、用底色和字重显示当前作用域，菜单用间距组织。改前断言失败；改后定向 Chromium 实图、键盘、滚动和定位回归均通过。最终候选的隔离 Linux Tauri／WebKitGTK `workspace` 专项通过，五种宽度的阅读位置保持。
- 批次合成复验覆盖「收起排版 → 立即打开笔记 → 单次 Back」，新打开的笔记不沿用排版面板的重复返回拦截。默认页与日夜配色、高亮控件共存，字号与亮度同排；键盘亮度按两入口共用的 1% 步长保存。

各目标复跑入口：

- **WebKitGTK**：从本分支构建保留候选，运行 `mise run reader:verify -- workspace --application "$app"`。三态等高、CSS 编辑和焦点的具体断言来自 Chromium 专项。
- **PCT-AL10**：获准后按[真机流程](../agents/references.md#pct-al10-真机与-adb-取证)验收同一候选。真实输入法中编辑 CSS，检查输入焦点、未保存校验提示与原文位置。按系统 Back 先收键盘，再关面板；确认危险对话先取消。实手验证极简分页上滑，以及滚动或关手势时顶栏笔记入口。
