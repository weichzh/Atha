# 紧凑书架工具栏

## Status

implemented

## Problem

文字范围标签、独立导入和横向排序条争用窄屏空间。进入选择会收起搜索并隐藏导入；窄屏收起排序菜单后看不到当前字段和方向。

## Scope

按用户确认的 shadcn-svelte 样例调整书架工具栏：图标 Tabs、合并搜索与导入的 Input Group、常显排序字段及方向的 Dropdown Menu；第二行原地切换选择状态。保留现有 Atha 色板、封面、书架数据、平台导入、最近在读、分组及批量写入。文件夹保留标题和返回，不增加收藏与导入入口。

## Architecture Impact

none

## Acceptance Criteria

- 根书架首行是书架／心形图标和包含「+ 导入」的搜索框；名称供键盘及辅助技术读取，填色和短线标记当前范围。
- 第二行左侧常显字段与实际方向；菜单分开选择四个字段与两个有效方向，切换字段使用其默认方向。保持旧会话、菜单 Escape 与宿主 Back 回焦，以及开书返回行为。
- 选择时仅第二行换成全选、已选数与完成。首行元素、几何、范围、查询与可用性保持；全选、计数和批量操作沿用只作用于当前结果的约定。网格／清单不跳位，末行长按后仍能就地完成。
- 320 CSS px 显示最长排序状态及两个右侧入口；搜索和导入保持独立命中区，文件夹和范围切换无交叉副作用。

## Files And Steps

以 `fd5c01df` 为基底。复用现有 Bits UI、Lucide、Atha 主题和排序模型；更新书架界面及消费其控件的浏览器和平台验收入口。

## Checks

前端类型及生产构建；Chromium 的排序、分组、工具栏、Windows 路由和 Android inset 专项；核对实际窄屏、桌面、菜单及选择画面。平台脚本做对应静态检查；用隔离 Linux 候选验证书架往返。

## Iteration Control

- Mode: `iterative`
- Maximum repair iterations: `3`
- Unchanged-delta limit: `1`
- Human stop: 原生目标需要共享会话、安装或外部写入时停止并交用户决定。

## Approval

用户确认独立交互样例并指示「嗯，就这样。实现吧。」授权接入书架现有界面，不包含推送、合并或安装。

## Rollback

回退本切片提交；不迁移书库或会话 schema。

## Result

- 第 1 轮：旧构建的回归测试找不到常显字段和方向的排序入口。接入已确认的工具栏，删除两套排序控件及多选搜索的折叠状态。Chromium 复核八种排序及旧会话、320 px 最长排序状态、键盘／触摸／宿主 Back、网格和清单选择的几何、末行就地退出及开书回焦。独立审查发现新开放的导入按钮可与换封面并发，后返回的旧快照会覆盖先返回的更新。
- 第 2 轮：两个按钮复用书架写入门闩，并在取消或失败时释放；选择的可访问分组移至第二行。延迟 IPC 夹具修改前失败，修改后覆盖双向互斥、取消、失败重试和封面／新书结果留存。Chromium 书架专项、Windows 驱动的 Chromium 夹具、类型检查、生产构建及 Bash／PowerShell 静态检查通过。最终隔离 Linux Tauri／WebKitGTK 候选通过 `shelf` 与 `library`，覆盖导入、范围、搜索、反向清单、阅读往返与焦点；不再输出旧的 `expandedSearch` 收据字段，因为输入框常显。

## Review

独立只读审查提出 1 项阻塞：换封面期间导入可覆盖书架投影。已按上述回归闭环修复；其余范围未发现阻塞。

## Evidence And Residual Risks

`artifacts/local/shelf-toolbar-controls/` 保留 320 px 浅色／暗色、桌面与多选实图、专项日志及最终原生收据 `linux-shelf-final.json`、`linux-library-final.json`。Android inset／输入法只用 Chromium 模拟桥；Windows WebView2、Android 真机与原生选择器竞态未在此候选实测，竞态证据来自延迟 IPC 夹具。完成本地实现与验证，未推送或安装。
