# UI 默认动效规范

Atha 的交互动效以阅读专注为前提：提供克制的空间方向感与物理回弹，不干扰阅读排版和触摸命中，并始终尊重系统的减少动态效果设置。

## 核心原则

- **阅读内容优先。** 工具栏、状态栏与浮层显隐不得改变正文视口几何尺寸；阅读页顶底工具栏仅做 `opacity` 渐变，不使用位移。
- **仅动画合成属性。** 日常过渡优先使用 `transform` 与 `opacity`，避免触发布局重排。
- **减少动态效果为一等公民。** 所有 JS 动效均通过 `prefersReducedMotion()` 动态读取 `(prefers-reduced-motion: reduce)` 并归零时长或直接落位；CSS 按规则局部降级（不全局注入 `animation-duration: 0.01ms`），保留背景色与状态色等非位移反馈，确保元素最终状态正确可见。
- **触摸目标几何稳定。** 卡片长按手势触发期间不得缩动外层命中容器本身（例如书架卡片在 `:active` 时缩放内部封面 `.art`，而非 `<button>`）。

## 单一来源

- **TypeScript 预设与物理工具：** `reader/app/src/shared/motion.ts`
  - `prefersReducedMotion()`：实时读取系统偏好。
  - `haptic()`：安全触发 `window.AthaSystemBars?.postMessage("haptic:longPress")`。
  - `SPRING_INDICATOR`：`{ stiffness: 0.24, damping: 0.8 }`（标签/分段滑块指示器）。
  - `SPRING_GESTURE`：`{ stiffness: 0.28, damping: 0.72 }`（左滑回复、底部抽屉拖拽回弹）。
  - `DURATION`：标准毫秒常量（`fast: 120`、`crossfade: 140`、`base: 160`、`floating: 170`、`medium: 180`、`item: 200`、`disclosure: 210`、`panel: 240`、`swiper: 280`、`exitFast: 100`、`exitMenu: 110`、`exitBase: 130`、`exitPanel: 180`）。
  - `BOOK_OPENING`：开书过渡分阶段时长（`zoom: 420`、`turn: 640`、`hold: 180`、`enter: 420`）。
  - `motion.*`：预设工厂，自动处理减少动态效果。
  - `rubberBand(distance, maxOffset = 68, resistance = 88)`：非线性橡皮筋阻力曲线。
  - `bindSheetBackdropDismiss(containerSelector, onDismiss)`：在宿主容器上绑定 `.sheet-backdrop` 点击委托并在卸载时清理，避免 Framework7 Sheet 反复开关导致遮罩监听泄漏。
- **全局 CSS Token 与弹层样式：** `reader/app/src/styles/app.css`（定义在 `#app`，书架与阅读页共享）
  - 缓动：`--motion-ease-out: cubic-bezier(0.22, 1, 0.36, 1)`、`--motion-ease-std: ease`
  - 时长：`--motion-fast: 120ms`、`--motion-base: 160ms`、`--motion-medium: 200ms`、`--motion-panel: 240ms`
  - 按压缩放：`--motion-press-icon: 0.92`、`--motion-press-control: 0.96`、`--motion-press-card: 0.985`
  - 共享弹层类：`.atha-sheet`、`.atha-sheet-body`、`.atha-sheet-handle`、`.atha-popover`、`.atha-popover-menu`

## 常见交互默认模式

| 场景                              | 默认实现                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 覆盖式面板进出（如对话面板）      | `in:fly={motion.panelIn()}` / `out:fly={motion.panelOut()}`                                                                                                                                |
| 面板内子视图切换（如排版主/子页） | `in:fly={motion.subviewIn(dir)}`（按前进 `1` / 返回 `-1`）                                                                                                                                 |
| 顶部/底部阅读工具栏               | `in:fade={motion.chromeIn()}` / `out:fade={motion.chromeOut()}`（仅透明度）                                                                                                                |
| 底部操作栏 / 续读栏               | `in:fly={motion.barIn()}`，需要退场时用 `out:fly={motion.barOut()}`                                                                                                                        |
| 悬浮胶囊菜单 / Toast              | `in:scale={motion.floatingIn()}` / `out:fade={motion.floatingOut()}`                                                                                                                       |
| 锚定上下文菜单                    | `in:scale={motion.contextMenuIn()}` / `out:scale={motion.contextMenuOut()}`，按触发点设置 `transform-origin`                                                                               |
| 状态角标（置顶、选中、当前阅读）  | `in:scale={motion.badgeIn()}` / `out:fade={motion.floatingOut()}`                                                                                                                          |
| 遮罩 / 覆盖层                     | `transition:fade={motion.scrim()}`                                                                                                                                                         |
| 内容切换 / 提示 / 清除按钮        | `in:fade={motion.crossfade()}` / `transition:fade={motion.crossfade()}`                                                                                                                    |
| 折叠展开 / 上下文预览条           | `transition:slide={motion.disclosure()}` / `transition:slide={motion.contextBar()}`                                                                                                        |
| 标签 / 分段指示器                 | Svelte 5 `Spring(…, SPRING_INDICATOR)` 驱动 `translateX` 与 `width`                                                                                                                        |
| 拖拽与回弹手势                    | Svelte 5 `Spring(0, SPRING_GESTURE)` + `rubberBand()` + 阈值 `haptic()`                                                                                                                    |
| Framework7 Sheet                  | 使用 `class="atha-sheet"`、`animate={!prefersReducedMotion()}`、`.atha-sheet-body` 与 `.atha-sheet-handle`；多层共享宿主时用 `closeByBackdropClick={false}` + `bindSheetBackdropDismiss()` |
| Framework7 Popover                | 使用 `class="atha-popover"`、`animate={!prefersReducedMotion()}` 与 `.atha-popover-menu`                                                                                                   |
| 按压反馈                          | 图标按钮 `--motion-press-icon`、胶囊/芯片按钮 `--motion-press-control`、卡片/列表项 `--motion-press-card`                                                                                  |

## 新增 UI 的约束

后续设计或实现新界面时，直接复用 `shared/motion.ts` 中的预设与 `app.css` 中的 `--motion-*` / `.atha-sheet` / `.atha-popover` 类：

- 不在组件内另写 `matchMedia("(prefers-reduced-motion: reduce)")`、`haptic` 封装或裸弹簧参数。
- 不硬编码新的过渡时长、曲线或按压缩放比例；确需扩展时先补充到 `motion.ts` 或 `app.css`。
- 若组件在状态切换时有同步隐藏断言（例如选择模式立即替换续读栏），避免保留延迟退场的 `out:` 过渡。
