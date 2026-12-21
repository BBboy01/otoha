# 开发指南

本项目由 IINA JavaScript 插件和 Swift Package helper 组成。开发时优先修改小模块，并用对应测试验证。字幕渲染和 UI 检查使用合成或已获授权的测试素材。

UI 样式遵循 [主题变量规范](ui-theme.md)：设计值集中在 `plugin/theme.css`，组件引用变量，不直接写入间距、尺寸和色值。

## 环境

| 工具 | 要求 |
| --- | --- |
| macOS | 26.4+，Apple Silicon 目标包为 arm64 |
| IINA | 安装在 `/Applications/IINA.app`，用于手动侧栏验收 |
| Make | 3.81+，macOS 的 Xcode Command Line Tools 提供 |
| Node.js | 能运行插件 Node 测试 |
| Swift | 6.2 工具链，能构建 `helper/Package.swift` |
| FFmpeg | 真实转录和包验证需要；插件与 helper 单元测试不依赖媒体文件 |

请勿将 `.env`、凭据、媒体文件、生成的字幕、日志或 `helper/.build` 提交到仓库。

## 构建与测试

```bash
# 查看可用目标
make help

# 分别运行插件和 helper 测试，或一次运行全部测试
make test-plugin
make test-helper
make test

# 单独构建 Release helper
make build-helper

# 打包到 dist/Otoha.iinaplugin 并验证包内容
make package
make verify-package

# 运行 CI 使用的完整检查
make ci

# 仅检查语法和空白
node --check plugin/main.js
node --check plugin/sidebar.js
git diff --check
```

`make package` 会调用 `scripts/package-plugin.sh`：构建 helper，按 `scripts/plugin-files.txt` 复制插件资源，并写入 helper 源码哈希、二进制哈希和架构证据。输出目录必须不存在，以免旧文件混入新包。需要重建默认输出时，先运行 `make clean-package`；该目标只删除 `dist/Otoha.iinaplugin`。也可以用 `PACKAGE_DIR` 指定其他输出目录：

```bash
make package PACKAGE_DIR="$HOME/Desktop/Otoha.iinaplugin"
make verify-package PACKAGE_DIR="$HOME/Desktop/Otoha.iinaplugin"
```

打包完成后，手动安装开发包：

```bash
/Applications/IINA.app/Contents/MacOS/iina-plugin link "$PWD/dist/Otoha.iinaplugin"
```

如果默认输出已存在，使用 `make clean-package` 后再打包，或指定一个尚不存在的 `PACKAGE_DIR`。

`make ci` 依次运行插件和 helper 测试、构建并校验插件包、确认包校验器会拒绝未列出的资源和被替换的 helper，并对打包后的 helper CLI 执行 smoke test。CI 可以覆盖包路径：

```bash
make ci PACKAGE_DIR="$(mktemp -d)/Otoha.iinaplugin"
```

为 tag 构建本地发布归档时，包必须已构建，`RELEASE_TAG` 必须设置，归档目标也必须尚不存在：

```bash
make archive RELEASE_TAG=v0.1.0
```

归档写入 `dist/Otoha-<tag>-macos-arm64.iinaplgz`，并由 `unzip -t` 检查。

## 本地安装和卸载

```bash
IINA_PLUGIN=/Applications/IINA.app/Contents/MacOS/iina-plugin
"$IINA_PLUGIN" link /absolute/path/to/Otoha.iinaplugin
"$IINA_PLUGIN" unlink /absolute/path/to/Otoha.iinaplugin
```

开发链接会以 `*.iinaplugin-dev` 形式注册。切换安装包前先 unlink 旧链接；同一个 `io.otoha.iina` 同时存在多个链接会触发 IINA 的重复 identifier 警告。每次改动 JavaScript 后可在 IINA Plugins 设置中 reload；helper Swift 改动需要重新 package 并重新 link。

### 更新开发包

更新默认路径下的源码开发包时，先解除旧链接，再更新代码、重新打包并链接。可以在 IINA 的 Settings > Plugins 中移除旧包，或执行示例中的 `unlink` 命令；如果已在设置中移除旧包，跳过该命令：

```bash
IINA_PLUGIN=/Applications/IINA.app/Contents/MacOS/iina-plugin
PACKAGE_DIR="$PWD/dist/Otoha.iinaplugin"

"$IINA_PLUGIN" unlink "$PACKAGE_DIR"
git pull
make clean-package package verify-package
"$IINA_PLUGIN" link "$PACKAGE_DIR"
```

重新链接后，在 IINA Plugins 设置中 reload Otoha。如果只改了 JavaScript，可以直接 reload，不必重新打包；修改 helper Swift 代码后需要重新打包并重新链接。Release 版本的更新步骤见 [README](../README.md#安装)。

## 长任务反馈（#25）

focused tests：`node --test plugin/test/job-controller.test.js plugin/test/job-feedback.test.js plugin/test/protocol.test.js plugin/test/sidebar.test.js plugin/test/sidebar-display.test.js`。覆盖省略百分比的 JSONL、阶段切换、计时冻结、迟到阶段及终态、加载与侧栏状态。

实机验收须单独记录：使用较长的合成或获授权语音媒体，确认提取、资源准备、转录、翻译、保存和 IINA 加载阶段持续可见；转录没有固定百分比，耗时增长且能取消；媒体切换后不显示旧任务进度；失败可重新生成，加载失败可重试。记录 macOS 权限/资源提示、helper 是否抢焦点及 VoiceOver 读出的阶段。浏览器注入状态和 fake helper 测试不替代这项实机验收。
## 语言资源预检（#26）

- Node：`node --test plugin/test/language-preflight.test.js plugin/test/main-preflight.test.js plugin/test/sidebar-preflight.test.js`，覆盖支持、缺资源、失败重试、错误协议、切换语言及迟到结果。
- Swift：`swift test --package-path helper --filter LanguagePreflightTests`，覆盖请求校验、资源状态、失败前不创建输出目录、取消后保留旧 ASS。
- 实机 CLI：打包后运行 `otoha-helper --check-languages-json '{"protocolVersion":1,"requestId":"manual-check","sourceLanguage":"en","targetLanguage":"ja"}'`。这是实际 Apple 能力检查，不是转录验证；不依赖用户媒体。
- IINA 单独验收：改变语言后按钮等待预检；不支持或缺资源时显示原因，语言可改、资源可重新检查；Speech 资源准备仍可取消；视频切换和失败后已有字幕可继续播放。记录 macOS 权限/下载提示及 helper 是否抢焦点。

## 代码分层

- `plugin/`：IINA 适配、状态 store、侧栏 UI、字幕库客户端、任务控制器和协议解析。
- `generation-workflow.js` 管理从启动到清理的完整生成流程；`subtitle-playback.js` 管理加载与显示转换；`main.js` 装配二者和宿主事件。
- `helper/Sources/OtohaCore/`：无 UI 的任务核心、FFmpeg、字幕文件名/库、ASS 输出和取消令牌。
- `helper/Sources/OtohaHelper/`：macOS App 入口、Speech/Translation 适配、后台 JSONL 事件。
- `plugin/test/` 与 `helper/Tests/`：协议、状态并发、字幕渲染、文件发布和取消的 focused tests。
- `Makefile` 与 `scripts/`：本地和 CI 共用的测试、打包、包完整性验证及 Release 归档入口；`.github/workflows/ci.yml`：调用这些入口并负责 GitHub Release。

## 新增或修改功能

### 修改侧栏行为

1. 在状态或 controller 模块中定义行为，避免把任务真相塞进 DOM。
2. 用 `runtimeStore` 的完整快照驱动 UI；通过 sidebar message 发送用户意图。
3. 为媒体切换、重复点击、空字幕库、加载失败和取消增加 focused test。
4. 若改变用户可见结构，检查键盘顺序、`label`/`aria-*`、窄侧栏溢出和长文件名省略。

### 修改 helper protocol

1. 先更新 [protocol v1](runtime-state-and-protocol-v1.md) 的字段、阶段或错误码。
2. Swift 事件和 JavaScript `parseHelperEvent` 必须在同一个改动中更新。
3. 新字段优先可选；改变字段含义或状态机才升级 `protocolVersion`。
4. 增加一个有效事件测试和一个未知/无效事件测试，不能用中文 message 作为分支条件。

`runtime-bridge.test.js` 将真实主进程和侧栏逻辑通过异步消息连接，模拟宿主边界，覆盖加载互斥、字幕库失败、取消和媒体切换。`HelperProtocolContractTests` 将 Swift 实际编码的 JSONL 交给生产 JavaScript parser；需要开发环境中的 Node.js。打包 smoke 同时将真实 helper 的非法请求响应交给这个 parser，避免两端 mock 各自通过而协议不兼容。它们仍不替代 IINA 与 Apple Speech/Translation 的实机验收。

### 修改字幕输出

生成 ASS 必须通过临时文件和原子不覆盖发布路径；同一语言对重新生成时创建 ` (2)`、` (3)` 等编号版本，保留已有校对。文件名识别、列表、编辑、删除和导出都必须接受编号版本。校对保存仍通过版本校验和原子替换更新所选 ASS。SRT 是明示的导出副本，helper 只读当前视频库里的 ASS，并通过不覆盖写入处理重名。不要把 IINA 内存显示模式缓存写回字幕库。默认源文 38px、译文 34px，字号比例由 Preferences 的 50% 至 300% 设置控制，滑块与数值输入框同步，精度为 1%。源文约 31% 透明度，二者使用黑色描边和轻阴影。

`ASSWriter` 使用固定逻辑高度 1080，逻辑宽度由视频宽高比计算，`PlayRes` 与 `LayoutRes` 一致；左右各留约 5% 边距。同一画面比例在不同像素分辨率下输出相同布局，缺少有效尺寸时回退到 1920×1080。双语事件同为 Layer 0，底部布局先写 Translation，顶部布局先写 Source，让 libass 碰撞避让时原文始终位于译文上方。

英文默认使用 `WrapStyle: 1` 交给 libass 按可用宽度换行。限行播放副本使用 `WrapStyle: 2`，所有语言均由 CoreText 测量断行，避免播放器再次换行。IINA 的 mpv 不为原生 ASS 启用 `ASS_FEATURE_WRAP_UNICODE`，因此 `SubtitleLineBreaker` 为非 ASCII 文本使用 CoreText 的 Unicode 换行机会与字形测量，并保留显式换行。测量前按每个实际回退字体的 OpenType OS/2 Windows ascent/descent 将 ASS 字号换算为 CoreText point size，避免中文回退字体被高估而提前换行；没有 OS/2 表时使用 CoreText 行高度量。不要恢复按固定字符数切行或强制均分行宽。

修改字号、样式或换行策略时，保留源文/译文的顺序和时间戳，同时更新 Swift 输出测试、JavaScript 显示模式夹具和相关文档，并用合成媒体完成一次 IINA 实际渲染检查。截图应展示长英文、中日文、混排、窄画面以及双语避让。

字幕外观通过 `subtitle_style` JSON 偏好保存，兼容旧的 `subtitle_font` 和 `subtitle_scale`。旧版 `background` 开关分别映射到 50% 或 0% 黑底。设置页的双语预览仅供参考，实际排版和可用字重以 libass 为准。设置页 bridge 不保证提供 `sync()`，关闭设置页会持久化。播放窗口重新成为主窗口时检查偏好并重载当前字幕。生成、校对或删除期间延后到下一次回到播放器。

`SubtitleStyle` 在生成和播放时应用字体、字号、颜色、黑底、常规或粗体及位置，保留显式换行。仅播放副本使用中等字重标签和限行分屏，字幕库中的原文与译文仍按原时间配对，供校对和导出。原文与译文独立分页，每页至少占用一个 ASS 时间单位（0.01 秒）。片段过短时允许超出行数上限，保留全文。

打包后的 `--style-subtitle-file` 命令只接受系统临时目录下带指定前缀的请求和输出路径；内容与样式从请求文件读取，输出临时 ASS 内容。`scripts/test-subtitle-style.cjs` 验证真实 helper 的样式、内容保留、无效颜色与路径拒绝，包含在 `make smoke-package-helper` 中。

## 验证范围

### 字幕校对回归

自动化使用自编内容：`ASSEditingTests` 覆盖中日文/混排、显式换行、长文本与窄画面换行、CRLF、重复时间、文本转义、原子失败、外部版本冲突和路径/符号链接边界。`subtitle-editor-controller` / `subtitle-editor-ui` 测试覆盖临时请求清理、草稿保留、退出确认、保存失败和视频切换；`main-editor` 覆盖三种显示模式保存后恰好一次重载、语言记忆不变。可分别运行：

```bash
swift test --package-path helper --filter 'ASSEditingTests|ASSWriterTests'
node --test plugin/test/subtitle-editor-controller.test.js plugin/test/subtitle-editor-ui.test.js plugin/test/main-editor.test.js
```

实际 IINA 验收使用合成视频及自编的 canonical ASS：逐句修改中日文/长文本/显式换行，切换片段，取消并核对文件未改，保存并分别检查原文/译文/双语轨道只刷新一次，再模拟目录无写权限与外部编辑冲突。用键盘与 VoiceOver 检查对话框焦点、时间范围、片段定位和未保存确认。浏览器页面验证可覆盖布局和交互，但不代表 IINA WebKit、mpv 字幕渲染或 VoiceOver 已通过。

侧栏输入停止约一秒后持久化草稿，保存编辑位置；强制退出可能丢失尚未落盘的最后一次输入。重开时明确恢复或丢弃，revision 冲突保留旧草稿并禁止覆盖。每次正式保存/恢复前保留备份，每字幕最多 20 个；删除字幕同时清理对应状态。页面 `beforeunload` 只是补充保护，可靠的确认发生在侧栏内的关闭操作。保存中的退出被禁止，保存错误不清空输入。不要将 IINA 单语言显示缓存当作 canonical ASS 编辑。

### 字幕增强（#43–#49）

生成支持双语、仅原文以及导入 SRT/所选 ASS 重翻译；仅原文不检查 Translation，字幕翻译不检查 Speech 或提取音轨。已完成转录按媒体摘要、音轨和源语言复用，可在“高级配置”的“转录方式”中选择重新识别音频。重翻译另存编号版本。单语 ASS 可校对并导出原文 SRT。

校对工具提供普通文本搜索、当前/全部替换、撤销、当前句循环、时间调整、相邻合并和分别指定文字位置的拆分。字幕关联从当前库中选择旧视频字幕并复制，保留原件。低频全局路径仍在 Preferences。

`make smoke-package-helper` 包含 `scripts/test-subtitle-workflows.cjs`，对打包后的真实 helper 验证单语读写、草稿跨进程读取、拆分保存、备份恢复、关联独立复制、导出和删除清理。`bash scripts/test-subtitle-import-picker.sh` 编译验证文件选择合同。真实文件选择取消、Speech/Translation、IINA 加载、循环播放和 WebKit 交互仍须独立记录；浏览器 bridge stub 只证明页面渲染和消息，不证明播放器执行。

CI 和单元测试验证插件状态与协议、Swift 字幕流水线、包资源完整性和发布归档。它们不能代替以下需要 macOS 与 IINA 的人工检查：

- Apple Speech 和 Translation 首次准备资源时的系统提示。
- 不同容器和多音轨文件中的 `ff-index` 映射。
- IINA 确认外挂 ASS 轨道加载的行为。
- VoiceOver、深色模式、窄侧栏和长文件名下的界面表现。

需要截图或渲染证据时，使用合成或获授权的测试素材；不要把素材、字幕或包含本机路径的日志加入仓库。

## 测试重点

| 变更 | 至少验证 |
| --- | --- |
| 状态或 UI | `npm test --prefix plugin`，重点检查 sidebar、runtime、媒体切换 |
| protocol | parser、未知事件、错误码和 jobId 过滤 |
| helper 核心 | `swift test --package-path helper`，重点检查取消、FFmpeg、ASS 原子发布 |
| 包资源 | package + verify，另验证 unlisted resource 和替换 binary 会失败 |
| Release 工作流 | 本地 `git cliff --unreleased`，tag 由 CI 负责归档并校验 |

记录人工检查时，区分自动化结果和 IINA/macOS 实机结果，不要把 fixture 通过写成实机通过。

## 调试

- IINA 侧：使用插件 reload、Developer Tool 和插件日志；先记录当前媒体路径、音轨 `id`/`ff-index`、jobId 和 phase。
- helper 侧：正常任务保持后台模式。只有需要观察原生 SwiftUI 状态时，才用 `--ui` 或 `OTOHA_DEBUG_BUNDLE=1` 启动调试 bundle。
- helper 事件：插件按 `protocolVersion`、事件类型、阶段、任务 ID 和错误码校验 JSONL；未知值会被丢弃。分支逻辑使用稳定错误码，不要依赖展示用的中文 `message`，见 [protocol v1](runtime-state-and-protocol-v1.md#5-稳定错误码)。
- 临时打开 `OTOHA_DEBUG_ERRORS=1` 可在 helper 错误中包含 NSError domain/code；不要把可能含路径的调试输出提交到仓库。
- 遇到“字幕已生成但加载失败”，先保留 ASS，检查 `track-list` 是否出现对应绝对路径，再判断是 IINA 加载确认问题还是字幕内容问题。

## 提交约定

提交信息遵循 Conventional Commits，例如 `feat(plugin): remember display mode`、`fix(helper): clean up ffmpeg on cancel`、`docs: explain local installation`。不要提交生成的 `dist/`、运行日志、媒体或字幕文件。
