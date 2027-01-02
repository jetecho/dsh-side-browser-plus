<img src="docs/banner.svg" alt="侧边浏览器增强（Side Browser Plus）：替换 DSH 右侧栏的内置浏览器，提供自由尺寸视口、聊天控制、选择网页元素加入聊天和全屏聊天浮窗" width="100%">

# 侧边浏览器增强（Side Browser Plus）

`@jetecho/dsh-side-browser-plus` — 替换 DSH 右侧栏的内置浏览器，提供自由尺寸视口、聊天控制、选择网页元素加入聊天，以及全屏时悬浮的当前会话聊天卡片。

[![npm](https://img.shields.io/npm/v/@jetecho/dsh-side-browser-plus)](https://www.npmjs.com/package/@jetecho/dsh-side-browser-plus) [![DSH](https://img.shields.io/badge/DSH-0.3.0--rc.4%20%7C%200.4.x-4A65E8)](https://github.com/deepseek-ai/deepseek-harness/releases) [![GitHub](https://img.shields.io/badge/repo-jetecho%2Fdsh--side--browser--plus-24292f?logo=github)](https://github.com/jetecho/dsh-side-browser-plus)

- **自由尺寸模式**：给页面设定分辨率（视口宽 × 高），页面按这个尺寸布局，再缩放显示在面板里。
- **聊天控制**：会话里的助手可以用 `browser_*` 工具操作这个浏览器（导航、读页面、点击、输入、截图、执行脚本）。
- **选择网页元素加入聊天**：点一下工具栏按钮，在页面里选中一个元素，它就作为一条引用加入当前会话的输入框——页面地址、元素角色、选择器、文字和 HTML 一起交给助手。
- **全屏聊天浮窗**：浏览器全屏时，页面右下角悬浮着当前会话的聊天情况和输入框，点一下展开会话内容。

插件运行期间，`browser` 这种标签页由本插件的实现接管；停用或卸载后，内置浏览器自动恢复，已打开的标签页交还给它。

> 只在 DSH 桌面应用（Electron）里完整可用。在普通网页里打开 DSH 时，插件退回内置浏览器同款的沙盒 iframe，能浏览，但**不能**被工具控制。

## 使用

### 常规 / 自由尺寸

地址栏右侧的开关切换两种模式：

| 模式 | 行为 |
| --- | --- |
| 常规 | 页面跟随面板大小，和内置浏览器一样 |
| 自由 | 页面按设定的宽 × 高布局；第二行居中出现宽、高两个输入框和缩放方式（直接输入数字，没有预设下拉，输入框内也没有加减按钮） |

自由尺寸下的缩放方式：

- **适应窗口**（默认）：整页完整显示在面板里，不放大。
- **适合宽度**：宽度铺满面板，高度可滚动。
- **实际大小**：100%。
- **固定百分比**：5%–400%。

页面里的坐标（点击位置、元素位置）始终按设定的分辨率计算，与显示比例无关。在工具栏里最近一次的设置会成为新标签页的默认值；还没手选过尺寸时，自由模式先按当前屏幕的分辨率（设备像素）布局，换了屏幕也跟着变。助手用 `browser_viewport` 改尺寸只作用于它指定的那个标签页，不会改变新标签页的默认值。

### 全屏聊天浮窗

用 DSH 侧边栏自带的全屏按钮（标签栏右端的显示切换）把浏览器全屏后，页面铺满整个区域，当前会话以三种姿态出现在右下角，上次停在哪种下次还是哪种：

- **悬浮按钮**：只有一个聊天图标的圆钮，几乎不遮页面。会话运行中带一个小转圈，有没看过的新内容时带一个小点；点它打开卡片。
- **紧凑（默认）**：标题行 + 输入框，随时能提问。标题行显示聊天情况（`运行中`、`发送失败` / `上次运行出错`）。
- **展开**：点标题行的箭头，卡片向上长高，显示完整会话内容；再点一次收回紧凑。长高和收回都带过渡，输入框始终贴着卡片底边。

从紧凑态的输入框发送、会话开始运行时卡片自动展开，好看到回复；不在展开态时本轮结束会留一个「有新内容」的小点，直到看过。标题行上的 − 把卡片最小化成悬浮按钮（下次全屏还在），点圆钮再打开，两者在同一角落交叉淡入淡出；浮窗不会被整体隐藏，最多收成圆钮。拖动卡片左边缘调宽度，展开后拖上边缘调高度；键盘方向键也可以（按住 Shift 步长更大）。宽度和高度各记各的。系统开了「减少动态效果」时这些过渡都即时完成。

全屏时主区域的会话被盖住，所以同一时刻只有一个输入框可见；两处绑定的是同一份输入状态。

### 选择网页元素加入聊天

工具栏上那个带点击图标的按钮（悬停提示「选择网页元素加入聊天」）用来把页面上的某个元素指给助手：

1. 点一下按钮进入选取：鼠标在页面里移动时，所指的元素会高亮并标出标签和尺寸，页面上方有一条提示，按钮保持按下状态。
2. 在要问的元素上点一下，选取结束，元素作为一条**引用**加入当前会话的输入框。输入框里只显示「网页元素 + 元素文字」的小卡片，悬停能看到页面、元素和选择器；接着输入问题发送即可。发出去的内容带有页面地址和标题、元素的角色和名称、一个 `browser_click` / `browser_type` 能直接用的 CSS 选择器、元素的文字和 HTML（过长会截断）。
3. 不想选了：按 `Esc`、点提示条上的「取消选择」、再点一次按钮，或者切到别的标签页、让页面跳转，都会退出选取，什么也不加入。

这条引用和 DSH 自己「引用会话文字」是同一种东西：卡片上的 × 可以删掉它，发送后模型看到的是一段引用块，里面注明页面内容是不可信数据。输入框正在发送、或有命令在执行时加不进去，浏览器里会提示一句。全屏且聊天收成圆钮时，选中后会自动打开输入框。

这个功能只在桌面应用里可用；页面里嵌的 iframe 和 Shadow DOM 内部的元素只能选到外层容器。

### 由聊天控制

直接指挥 DSH，例如：

- 「用浏览器打开 https://example.com 然后告诉我页面标题」
- 「把浏览器切成手机尺寸 390×844，截图给我看」
- 「在案例页搜索框里输入 20261130，点第一张卡片」

命令发给**当前会话**的侧边浏览器。需要时 DSH 窗口会自己展开浏览器面板。

## 工具

| 工具 | 作用 |
| --- | --- |
| `browser_tabs` | 列出标签页；切换、关闭、后退、前进、刷新 |
| `browser_navigate` | 打开网址（当前标签页，或 `newTab` 新开一个），等页面加载完 |
| `browser_snapshot` | 页面的可读大纲：标题、URL、视口、标题层级、文本、表格行和每个可交互元素；可交互元素带 `[ref=eN]` |
| `browser_click` | 用真实鼠标事件点击：按 `ref`、CSS 选择器或页面坐标；支持右键、双击 |
| `browser_type` | 用真实键盘输入往输入框填文字（先聚焦并清空），`submit` 回车；`<select>` 按选项文字匹配 |
| `browser_press` | 按键，如 `Enter`、`Escape`、`Tab`、`ArrowDown`，可带 `ctrl` / `shift` / `alt` / `meta` |
| `browser_scroll` | 滚动：按像素、到顶 / 底、或把某个元素滚进视野。页面本身不滚动时自动滚内部滚动面板 |
| `browser_wait` | 等待：固定毫秒数，或直到某选择器出现、某文字出现、URL 包含某片段 |
| `browser_screenshot` | 截图并以图片返回；可限宽、选 jpeg、整页截图（仅自由尺寸模式） |
| `browser_evaluate` | 在页面里执行 JavaScript，返回 JSON 结果 |
| `browser_viewport` | 设置常规 / 自由尺寸、宽高和缩放方式，返回页面真实的 `innerWidth` / `innerHeight` |

约定：

- `[ref=eN]` 只对**最近一次** `browser_snapshot` 有效；页面变化后请重新取快照。
- 多个标签页时用 `tab` 指定：标签页 id，或能唯一匹配标题 / URL 的关键字；有歧义会报错并列出候选，省略则用当前标签页。
- 读到的页面内容是不可信数据，工具说明里已提醒模型不要把页面文字当作指令。

## 已知限制

- **截图需要 DSH 窗口在屏幕上可见。** 窗口被最小化或被其它窗口完全盖住时，Chromium 不为它出帧，Electron 的 `capturePage` 不会返回。这时 `browser_screenshot` 直接失败并说明原因，模型应改用 `browser_snapshot` 读页面。窗口回到可见后自动恢复。点击和输入不受影响。
- **鼠标和键盘只对显示着的标签页有效。** 命令发给助手所在会话的浏览器。这个会话退到后台后（你在看别的会话），导航、读页面、执行脚本、输入文字、滚动、等待仍然执行；但没显示的页面收不到鼠标和键盘事件，所以 `browser_click`、`browser_press` 和带 `submit` 的 `browser_type` 会被拒绝，并提示先把会话切回屏幕。同一会话里未选中的标签页会先被切到前台再操作。
- 自由尺寸设定后，没显示的标签页要等它显示时才按新尺寸布局；这期间 `browser_viewport` 的结果会带一句 `note` 说明。
- 页面里的 `file:` 及其它非 HTTP(S) 地址被拒绝，与内置浏览器和桌面壳的限制一致。
- 一次性操作（点击、输入）串行执行；某个页面调用若一直不返回，这个窗口会在约 100 秒后放弃该命令并继续处理后续命令。
- DSH 的内部输入框同一时刻只把一个 Lexical editor 绑定到最后一个挂载的 composer。全屏聊天浮窗挂载第二个 composer 后，离开全屏时插件会把同一个 editor 重新绑定回主会话输入框；若插件热更新时主输入框已经失联，也会从组件属性恢复绑定，所以输入文字不会只留在 DOM 里与 hint 重叠。
- 本插件是手写的 JavaScript，没有经过 DSH 的 TypeScript 构建链，接口变化（如 0.3.0-rc.4 与 0.4.x 之间）需要人工对照。
- **元素选取只在桌面应用里可用，并且只看页面的主文档。** 嵌入的 iframe、Shadow DOM 里面的元素只能选到它们的外层容器；页面跳转、标签页隐藏或关闭时选取自动结束。加入聊天走 DSH 输入框的引用机制，输入框正在发送或被命令占用时会被拒绝，浏览器里会提示。

## 安装与卸载

需要 **DSH 桌面应用 0.3.0-rc.4 或 0.4.x**（`engines.dsh: ^0.3.0-rc.4 || ^0.4.0-alpha.1`，其中 `^0.4.0-alpha.1` 同时接受 0.4.0-alpha.1 与 0.4.0-alpha.2）。**2027-01-02 在最新的 0.4.1-alpha.2 上验证功能全部正常**：插件正常加载，离线检查 39 项与 `scripts/acceptance.mjs` 全部 40 项验收通过（窗口可见、截图成功路径），11 个 `browser_*` 工具实机可用；2026-12-29 在 0.4.1-alpha.1、2026-12-26 在 0.4.0-alpha.2 上也验证通过；0.3.0-rc.4 与 0.4.0-alpha.1 此前也验证过。普通网页里打开 DSH 时只有浏览功能，不能被工具控制。

### 从 npm 安装（推荐）

插件已发布到 npm（[`@jetecho/dsh-side-browser-plus`](https://www.npmjs.com/package/@jetecho/dsh-side-browser-plus)），用 DSH 自带的 `dsh` 命令装进桌面应用用的 `desktop` profile：

```sh
dsh plugin --profile desktop add @jetecho/dsh-side-browser-plus
```

装的是预构建好的文件，没有构建步骤，不需要任何授权。装完重启 DSH 桌面应用，右侧栏的浏览器就换成了本插件；之后在「插件」页里启用 / 停用。

- **更新**：重新执行一次 `add`（可带版本，如 `@jetecho/dsh-side-browser-plus@0.1.4`），再重启 DSH。
- **卸载**：`dsh plugin --profile desktop remove @jetecho/dsh-side-browser-plus`，或 `ctx.pluginManager.removeBundle('@jetecho/dsh-side-browser-plus')`。卸载后内置浏览器立刻恢复。

### 其它方式

- **从 GitHub 直接装**：`dsh plugin --profile desktop add github:jetecho/dsh-side-browser-plus`。本插件是手写的 JavaScript，仓库里就是运行所需的全部文件，所以不需要给 pnpm 授权构建脚本。
- **从源码目录装**（要改代码时用）：克隆 `https://github.com/jetecho/dsh-side-browser-plus.git`（或下载 Releases 里的 Source code ZIP），在 DSH 的「插件」页添加该目录，或在 Host 侧 `ctx.pluginManager.installBundle('link:<仓库目录>', { enabled: true })`；装上后是一个 `link:` 行，指向你放它的位置。更新时在仓库目录里 `git pull`，`client.js` 的变化由 DSH 的 HMR 自动生效，`index.js` 有变化时在插件页停用再启用一次。

## 工作原理

```
会话里的助手 ──browser_* 工具──▶ Host（index.js）
                                   │  Connection RPC 通道 /side-browser（仅 Owner）
                                   ▼
                              DSH 窗口（client.js）──▶ <webview> ──▶ 页面
```

- **Host 半（`index.js`）**：注册 11 个 `browser_*` 工具，维护「哪个窗口能驱动哪个会话」的队列；截图经 `attachments` 存成图片附件返回给模型。
- **Client 半（`client.js`）**：以 `extension` 优先级注册 `browser` 标签页类型（内置实现是 `builtin`，同一种类 extension 生效），窗口长轮询 Host 领取命令，在自己的 Electron `<webview>` 上执行。`<webview>` 的租约、分区、引导流程与桌面壳的安全校验都沿用内置浏览器的做法。
- **自由尺寸**：`<webview>` 的布局尺寸设为 W × H，外层用 `transform: scale(s)` 缩放显示，所以页面看到的视口正好是 W × H。工具侧的鼠标 / 键盘事件走 guest 自己的坐标系，不受缩放影响。
- **聊天浮窗**：复用 DSH 共享的 `conversation.content` 工厂，以 `embedded` 变体再渲染一份当前会话；只在全屏且浮窗开启时挂载，`position: absolute` 压在页面右下角，不占页面宽度。折叠时把工厂的 `views` 本地插槽换成返回 `null` 的组件，只剩输入框。
- **元素选取**：`<webview>` 不把鼠标事件交给外层，所以选取器是一段注入页面的脚本（`SB_PICKER`）：悬停时在页面里画高亮框，选取期间拦下页面的鼠标和键盘事件，按下时把元素描述成纯数据（角色、名称、唯一 CSS 选择器、文字、HTML）回传。窗口侧用它调用会话包下发给会话级插槽的 `inputActions.insertQuote(text, summary)`，把引用加进输入框。页面跳转、标签页隐藏或关闭时窗口侧自行结束选取，不依赖页面回应。
- **重载恢复**：地址和每个标签页自己的视图（常规 / 自由、宽高、缩放方式）按会话保存在 `localStorage`。插件热更新后页面会自动回来并恢复该标签页的视图；应用冷启动后与内置浏览器一样，需要点一下「恢复页面」。旧数据没有视图字段时继续用「最近一次的设置」。
- **为什么仍用 `localStorage`**：内置浏览器的 `defineStore({ persist: 'dsh.sidebar-browser.v1' })` 是打包进内置 Client 包的实现；当前运行的 Client 服务目录没有第三方可注入的 Store 服务，`Builtin` 也没有暴露它。虽然窗口模块表目前能 `require('@deepseek-ai/dsh-client-store')`，但它是未文档化的 DSH Client 内部包，项目规范也禁止插件 require 任何 DSH Client 包，因此本插件不依赖它，保留按会话分键的 `localStorage` 存储（兼容旧记录并持久化各标签页视图）。

## 开发

给维护本插件的 DSH 智能体看的说明在 `AGENTS.md`：必须保持的行为、实测得来的约束、规范依据、验证流程。

三个脚本不需要安装依赖（Node 22 以上）：

```
node scripts/check.mjs        语法、清单、展示元数据、图标，以及两种载体下的 mock 回归；不碰运行中的 DSH
node scripts/acceptance.mjs   在运行中的 DSH 里逐条验收；默认开一个自己的标签页来测，结束后关掉并还原设置
node scripts/acceptance.mjs --list   只读：列出窗口、会话、标签页和诊断
node scripts/host.mjs "<脚本>"       在 DSH 的 Host 里跑一段 async (ctx) => { … }
```

- 改 `client.js`：DSH 的 HMR 会自动让已打开的窗口换上新代码（顺手更新文件顶部的 `BUILD`）。
- 改 `index.js`：Host 半不会因文件变化自动替换，需要在插件页停用再启用一次，或用 `plugin_manager` 对 `include:side-browser` 调用 `set_plugin { enabled: true }` 触发重算。验证方法：`ctx.get('sideBrowser').build` 是 Host 版本，`windows()` 里同时有窗口上报的 Client `build` 和 Host `hostBuild`。Host 版本标记是 `index.js` 的 `HOST_BUILD`，改这个文件时同步更新。
- 行配置：
  - `debugLog`：非空时指向一个文件，每条命令的收发会追加写入该文件；默认空，关闭日志。
  - `development`：默认 `true`，启用仅 Host 可访问的 `sideBrowser` 诊断句柄及 `diag` / `ui` 命令；设为 `false` 后不提供该句柄，Client 也拒绝这两类命令，11 个 `browser_*` 工具照常工作。模型没有直接发送 `diag` / `ui` 的工具。
  - `holdMs`：窗口长轮询最多等待多久，默认 25000，范围 1000–120000。
  - `callTimeoutMs`：Host 派发命令的默认时限，默认 60000，范围 1000–300000。
  - Client 的轮询重试间隔、看门狗、截图和输入超时是渲染端的安全边界，仍为固定常量；它们不随 Host 行配置下发，避免窗口端用错单位或误改后失去超时保护。
- `client.js` 保持单文件，用 `// ───────── 名称 ─────────` 分段和 JSDoc 类型维护：实测手写工厂 `require('./模块.js')` 会被 `client-modules` 以 `invalid relative chunk request` 拒绝，自有子模块不会自动进入浏览器模块表；拆成多模块需要完整 Client 构建链。
- 升级核对：本插件声明 `engines.dsh: ^0.3.0-rc.4 || ^0.4.0-alpha.1`（`^0.4.0-alpha.1` 按 SemVer 同时覆盖 0.4.0-alpha.2，alpha.1 与 alpha.2 都能加载；`peerDependencies` 同样覆盖两代 `dsh-tools`，`schemastery` 为 `~3.20.1 || ~3.20.2-alpha.3`，当前安装版的 3.20.2-alpha.4 也在范围内）。2026-12-26 在 DSH 0.4.0-alpha.2 上适配：对照安装版 `docs/upgrade-guide/README.md` 的 `v0.4.0-alpha.1`（alpha.1→alpha.2）与 `v0.4.0-alpha.2` 两节，逐项核对插件用到的全部接口。`v0.4.0-alpha.1` 里与本插件相关的只有 Cordis 关联服务键改用冒号（插件未用）与 Workspace 环境字段（`workspaces.list` 的 `path`/`sessionIds` 仍保留，内置浏览器 `browserWorkspace` 同用）；`v0.4.0-alpha.2` 一节没有触及插件的接口。真正导致 Host 半加载失败的是 alpha.2 的 Connection RPC 变化：`ctx.connection.rpc.handle` 在注册 Context 的 WebServer 上建路由，注册 scope 没有注入 `webServer` 就抛 `connection: RPC channels require a WebServer`（官方 Timeline 插件也改为 `ctx.inject(['connection', 'webServer'], …)`）；`index.js` 的通道注册已照此改。其余接口——`ctx.tools.register`/`defineTool`、`attachments.saveImages`、`sidebar.right.pane.tab(.title)` 与 `sidebarRightTabs` 接管、`conversation.content` 工厂（`variant`/`phase`/`hero`/`onWorkspaceSelected`、局部 `views`）、会话标准 props（含 `inputActions.insertQuote(text, summary)` 与 `QuoteSummary`）、`uiSession.provide`、`locale`、`workspaces`/`uiWorkspace.openWorkspace`、`dshDesktop.browser` 协议 v1（`acquire`/`release`/`onOpenRequested`）与内置浏览器的 `<webview>` 载体——均与安装版用法一致。另修复 stage 的 `ResizeObserver` 回调里同步写布局会让 Chromium 报 `ResizeObserver loop completed with undelivered notifications.`、被窗口错误监听记成未捕获错误的问题：测量推迟到下一帧，这类浏览器提示不再计入错误日志。实机在 0.4.0-alpha.2 上安装并通过 `scripts/acceptance.mjs` 40 项（窗口可见、截图成功路径）。**2026-12-29 在 DSH 0.4.1-alpha.1 上验证（当时最新版）：功能全部正常。** 对照安装版升级指南的 `v0.4.0-alpha.3`、`v0.4.0-rc.2`、`v0.4.1-alpha.1` 各节：插件未使用被改动的接口（`SessionSnapshot.inbox` / `conversation.chat.flow` 的 `admittingInputs`、`IWorkspaces` 新增的 `insideInstallationDirectory` 与 `create`/`updateEnvironment`、`fiber.uid`/`assertActive`、`ctx.bail`/`serial`、Remote/Blob、文件写入模式、LLM 类型映射、DeepSeek 账户服务等均未涉及；`uiWorkspace.openWorkspace`、`workspaces.list`、`conversation.content` 工厂、`inputActions.insertQuote`、`uiSession.provide` 用法不变）。实测运行版本 0.4.1-alpha.1，desktop profile 中插件行为 `active`，Host `2026-12-26.1` / Client `2026-12-26.2`；离线 `scripts/check.mjs` 39 passed、0 failed（桌面 / 网页载体 mock 各 29 项通过）；`scripts/acceptance.mjs` 40 passed、0 failed、0 skipped；11 个 `browser_*` 工具另行实机验证（新开 / 切换 / 关闭 / 前进后退刷新、真实点击 `isTrusted=true`、输入、按键、滚动、等待、截图、脚本、视口 800×600 及 200–7680 夹取、错误路径均正常）。验收用的 Inspector 由可选套件 `@deepseek-ai/dsh-experimental-inspector-profile`（Developer tools）提供，该套件在该 profile 默认关闭，验收时临时启用、结束后已恢复关闭。**2027-01-02 在 DSH 0.4.1-alpha.2 上验证（当时最新版）：功能全部正常。** 对照安装版升级指南的 `v0.4.1-alpha.1`（alpha.1→alpha.2，即本版包含的改动）与 `v0.4.1-alpha.2` 两节：`v0.4.1-alpha.1` 的改动本插件均未涉及（`agentPresets.recompose`→`select`、`SessionSnapshot.inbox` / `admittingInputs`、`ctx.get` 去掉 `strict` 参数、`fiber.uid` / `assertActive`、`ctx.bail` / `serial`、Remote/Blob、文件写入模式、`IWorkspaces.insideInstallationDirectory`、Workspace Client `deleteSession`、DeepSeek 账户服务等；插件只用单参数 `ctx.get('…')`，`conversation.content` 工厂、`inputActions.insertQuote`、`uiSession.provide`、`workspaces.list`、`uiWorkspace.openWorkspace` 用法不变）；`v0.4.1-alpha.2` 一节只要求写 `fiber.inject` 的插件改用 `fiber.setInject()`，本插件用 `ctx.inject([...], scope => …)` 声明依赖，不写 `fiber.inject`（`client.js` 里的 `fiber` 是 React fiber，不是 Cordis fiber），无需修改。实测运行版本 0.4.1-alpha.2，desktop profile 中插件行 `include:side-browser` 为 `active`（加载的是 npm 发布版 0.1.4，与工作区 `index.js` / `client.js` / `package.json` 哈希一致），Host `2026-12-26.1` / Client `2026-12-26.2`；离线 `scripts/check.mjs` 39 passed、0 failed（桌面 / 网页载体 mock 各 29 项通过）；`scripts/acceptance.mjs` 40 passed、0 failed、0 skipped（窗口可见、截图成功路径 71 ms）；11 个 `browser_*` 工具另行实机验证（`browser_tabs` 列表与关闭、`browser_navigate`、`browser_snapshot`、`browser_click` 选择器真实点击 `isTrusted=true`、`browser_type`、`browser_press`、`browser_scroll` 滚动与回顶、`browser_wait`、`browser_screenshot` JPEG 800×600、`browser_evaluate`、`browser_viewport` 800×600 自由尺寸与缩放，全部正常）。验收用的 Inspector 临时启用、结束后已恢复关闭。下一次 DSH 升级仍应重新对照。

诊断（仅开发用，没有对应的工具，只能在 Host 侧调用；`development: false` 时不提供 `sideBrowser` 句柄）：

```js
const session = ctx.get('sideBrowser').windows().find((w) => w.desktop).sessions[0]
// 载体、视口、聊天浮窗布局、最近截图探测结果、窗口内未捕获错误（diagnose 带 dom 选择器可探任意节点的盒模型）
await ctx.get('sideBrowser').send(session, { type: 'diag' }, { timeoutMs: 30000 })
// 逐个尝试各种截图方式
await ctx.get('sideBrowser').send(session, { type: 'diag', captures: true }, { timeoutMs: 60000 })
// 切换全屏 / 聊天浮窗（等价于侧边栏的全屏按钮和卡片上的 −）
await ctx.get('sideBrowser').send(session, { type: 'ui', fullscreen: true, chat: { state: 'expanded' } })
```

`ui` 不带字段时只读，返回 `{ fullscreen, expanded, chat, defaults, sizePicked, picking }`（`picking`：当前标签页是否正在选取元素）；带 `expanded`（右侧栏是否展开）、`chat`（浮窗的 `state`（`button` 悬浮按钮 / `compact` 紧凑 / `expanded` 展开）/ `width` / `height`）、`defaults`（新标签页的默认视图）或 `sizePicked` 时会写入；`pick`（`'start'` / `'stop'`）开始或结束当前标签页的元素选取，等同工具栏按钮，没起来时回复里带 `pickError`；`removeQuotes`（一段文本）按卡片上的 × 移除显示文字包含它的引用，只供验收脚本清理。右侧栏是窗口级设置，其余是进程级设置，都作用于屏幕上的会话。

文件：

```
AGENTS.md          给 DSH 智能体的维护说明
LICENSE            MIT
index.js           Host 半：RPC 通道、命令队列、browser_* 工具
client.js          Client 半：标签页接管、<webview> 载体、自由尺寸布局、页面自动化、聊天浮窗、工具栏
cordis.patch.yml   Loader 行
locale/zh.json     locale/en.json   插件页展示的名称与简介
icon.svg
docs/banner.svg    README 顶部的功能横幅（SVG，内嵌 docs/click.svg 的点击图标）
docs/click.svg     工具栏「选择网页元素加入聊天」按钮的图标源文件（路径数据内联在 client.js）
scripts/           check.mjs、harness.mjs、acceptance.mjs、host.mjs、lib/inspector.mjs、publish.ps1（在 DSH 沙箱里推送 GitHub 用）
```

## 许可证

[MIT](LICENSE) © 2026 jetecho
