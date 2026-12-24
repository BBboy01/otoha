# 开发指南

先看[架构说明](architecture.md)了解插件、Swift helper 和运行时状态的边界。修改 UI 时参考[侧栏状态](sidebar-state.md)与[主题规范](ui-theme.md)。字幕渲染和交互验收请使用合成或已获授权的素材。

## 环境

| 工具 | 用途 |
| --- | --- |
| Apple Silicon Mac，macOS 26.4+ | 构建和运行 arm64 插件包 |
| Xcode、Swift 6.2 工具链、Make | 编译 `helper/Package.swift` 和打包 |
| Node.js（支持 `node --test`）和 npm | 插件测试、跨语言协议和包校验 |
| 启用插件的 IINA | 侧栏、WebKit 和播放轨道验收，示例使用 `/Applications/IINA.app` |
| FFmpeg 和 FFprobe | 实际音轨转录。批量生成从 FFmpeg 同目录查找 FFprobe |

## 构建与测试

在仓库根目录按改动范围选择命令。

```bash
make help
make test-plugin
make test-helper
make test
make build-helper
git diff --check
```

复现 CI 时使用一个新目录，避免与开发链接或上一次构建冲突。

```bash
work="$(mktemp -d)"
make ci PACKAGE_DIR="$work/Otoha.iinaplugin"
```

`make ci` 运行插件和 Swift 测试，构建并校验插件包，确认校验器拒绝额外资源和被替换的 helper，再运行真实 helper 的冒烟测试。归档和发布见[发布指南](release.md)。

## 本地安装和卸载

`make package` 构建 Release helper，按 `scripts/plugin-files.txt` 复制插件资源，写入源码清单、二进制哈希和架构信息。输出目录必须尚不存在。默认目录是 `dist/Otoha.iinaplugin`。

先移除 IINA 中同一标识符 `io.otoha.iina` 的其他安装包或开发链接，再构建并链接。

```bash
IINA_PLUGIN=/Applications/IINA.app/Contents/MacOS/iina-plugin
PACKAGE_DIR="$PWD/dist/Otoha.iinaplugin"
make package
make verify-package
"$IINA_PLUGIN" link "$PACKAGE_DIR"
```

开发链接以 `*.iinaplugin-dev` 注册。卸载时在同一终端运行 `"$IINA_PLUGIN" unlink "$PACKAGE_DIR"`，也可在 IINA 插件设置中移除。

### 更新开发包

链接指向打包后的副本。修改仓库中的 JavaScript、HTML、CSS 或 Swift 源码后，需要先更新包。单独 reload 只会读取当前链接目录里的文件。以下命令适用于上面已链接的默认输出目录。

```bash
IINA_PLUGIN=/Applications/IINA.app/Contents/MacOS/iina-plugin
PACKAGE_DIR="$PWD/dist/Otoha.iinaplugin"
"$IINA_PLUGIN" unlink "$PACKAGE_DIR"
make clean-package
make package
make verify-package
"$IINA_PLUGIN" link "$PACKAGE_DIR"
```

`make clean-package` 只删除默认输出包。需要保留旧包时，给 `package` 和 `verify-package` 传入同一个新 `PACKAGE_DIR`，再链接新路径。重新链接后在 IINA 插件设置中 reload Otoha，必要时重启 IINA。正式版安装见 [README](../README.md#安装)。

## 长任务反馈

运行 `node --test plugin/test/job-controller.test.js plugin/test/job-feedback.test.js plugin/test/protocol.test.js plugin/test/sidebar.test.js plugin/test/sidebar-display.test.js`，覆盖省略百分比的 JSONL、阶段切换、计时冻结、迟到阶段及终态、加载与侧栏状态。

实机验收须单独记录。使用较长的合成或获授权语音媒体，确认提取、资源准备、转录、翻译、保存和 IINA 加载阶段持续可见；转录没有固定百分比，耗时增长且能取消；媒体切换后不显示旧任务进度；失败可重新生成，加载失败可重试。记录 macOS 权限/资源提示、helper 是否抢焦点及 VoiceOver 读出的阶段。浏览器注入状态和 fake helper 测试不替代这项实机验收。

## 语言资源预检

- Node：`node --test plugin/test/language-preflight.test.js plugin/test/main-preflight.test.js plugin/test/sidebar-preflight.test.js`，覆盖支持、缺资源、失败重试、错误协议、切换语言及迟到结果。
- Swift：`swift test --package-path helper --filter LanguagePreflightTests`，覆盖请求校验、资源状态、失败前不创建输出目录、取消后保留旧 ASS。
- 实机 CLI：在默认目录打包后运行 `dist/Otoha.iinaplugin/bin/OtohaHelper.app/Contents/MacOS/otoha-helper --check-languages-json '{"protocolVersion":1,"requestId":"manual-check","sourceLanguage":"en","targetLanguage":"ja"}'`。该命令只检查 Apple 语言能力，不读取用户媒体。
- IINA 单独验收：改变语言后按钮等待预检；不支持或缺资源时显示原因，语言可改、资源可重新检查；Speech 资源准备仍可取消；视频切换和失败后已有字幕可继续播放。记录 macOS 权限/下载提示及 helper 是否抢焦点。

## 新增或修改功能

### 修改侧栏行为

1. 在状态或控制器模块中定义行为，避免从 DOM 反推任务状态。
2. 用运行时快照驱动 UI，通过侧栏消息发送用户意图。涉及[操作互斥](operation-policy.md)时，同时检查主进程能否拒绝过期或冲突消息。
3. 为媒体切换、重复点击、空字幕库、加载失败和取消增加回归测试。
4. 若改变用户可见结构，检查键盘顺序、`label`/`aria-*`、窄侧栏溢出和长文件名省略。

### 修改 helper protocol

1. 先更新 [protocol v1](runtime-state-and-protocol-v1.md) 的字段、阶段或错误码。
2. Swift 事件和 JavaScript `parseHelperEvent` 必须在同一个改动中更新。
3. 新字段优先可选；改变字段含义或状态机才升级 `protocolVersion`。
4. 增加一个有效事件测试和一个未知/无效事件测试，不能用中文 message 作为分支条件。

`runtime-bridge.test.js` 将真实主进程和侧栏逻辑通过异步消息连接，模拟宿主边界，覆盖加载互斥、字幕库失败、取消和媒体切换。`HelperProtocolContractTests` 将 Swift 实际编码的 JSONL 交给生产 JavaScript parser；需要开发环境中的 Node.js。打包 smoke 同时将真实 helper 的非法请求响应交给这个 parser，避免两端 mock 各自通过而协议不兼容。它们仍不替代 IINA 与 Apple Speech/Translation 的实机验收。

### 修改字幕输出

生成 ASS 必须通过临时文件和原子不覆盖发布路径；同一语言对重新生成时创建 ` (2)`、` (3)` 等编号版本，保留已有校对。文件名识别、列表、编辑、删除和导出都必须接受编号版本。校对保存仍通过版本校验和原子替换更新所选 ASS。SRT 是明示的导出副本，helper 只读当前视频库里的 ASS，并通过不覆盖写入处理重名。不要把 `@data` 的播放副本写回字幕库。默认源文 38px、译文 34px，字号比例由 Preferences 的 50% 至 300% 设置控制，滑块与数值输入框同步，精度为 1%。源文约 31% 透明度，二者使用黑色描边和轻阴影。

`ASSWriter` 使用固定逻辑高度 1080，逻辑宽度由视频宽高比计算，`PlayRes` 与 `LayoutRes` 一致；左右各留约 5% 边距。同一画面比例在不同像素分辨率下输出相同布局，缺少有效尺寸时回退到 1920×1080。双语事件同为 Layer 0，底部布局先写 Translation，顶部布局先写 Source，让 libass 碰撞避让时原文始终位于译文上方。

英文默认使用 `WrapStyle: 1` 交给 libass 按可用宽度换行。限行播放副本使用 `WrapStyle: 2`，所有语言均由 CoreText 测量断行，避免播放器再次换行。IINA 的 mpv 不为原生 ASS 启用 `ASS_FEATURE_WRAP_UNICODE`，因此 `SubtitleLineBreaker` 为非 ASCII 文本使用 CoreText 的 Unicode 换行机会与字形测量，并保留显式换行。测量前按每个实际回退字体的 OpenType OS/2 Windows ascent/descent 将 ASS 字号换算为 CoreText point size，避免中文回退字体被高估而提前换行；没有 OS/2 表时使用 CoreText 行高度量。不要恢复按固定字符数切行或强制均分行宽。

修改字号、样式或换行策略时，保留源文/译文的顺序和时间戳，同时更新 Swift 输出测试、JavaScript 显示模式夹具和相关文档，并用合成媒体完成一次 IINA 实际渲染检查。截图应展示长英文、中日文、混排、窄画面以及双语避让。

字幕外观通过 `subtitle_style` JSON 偏好保存，兼容旧的 `subtitle_font` 和 `subtitle_scale`。旧版 `background` 开关分别映射到 50% 或 0% 黑底。设置页的双语预览仅供参考，实际排版和可用字重以 libass 为准。设置页 bridge 不保证提供 `sync()`，关闭设置页会持久化。播放窗口重新成为主窗口时检查偏好并重载当前字幕。生成、校对或删除期间延后到下一次回到播放器。

`SubtitleStyle` 在生成和播放时应用字体、字号、颜色、黑底、常规或粗体及位置，保留显式换行。仅播放副本使用中等字重标签和限行分屏，字幕库中的原文与译文仍按原时间配对，供校对和导出。原文与译文独立分页，每页至少占用一个 ASS 时间单位（0.01 秒）。片段过短时允许超出行数上限，保留全文。

打包后的 `--style-subtitle-file` 命令只接受系统临时目录下带指定前缀的请求和输出路径；内容与样式从请求文件读取，输出临时 ASS 内容。`scripts/test-subtitle-style.cjs` 验证真实 helper 的样式、内容保留、无效颜色与路径拒绝，包含在 `make smoke-package-helper` 中。

## 验证范围

### 字幕校对回归

自动化使用自编内容。`ASSEditingTests` 覆盖中日文/混排、显式换行、长文本与窄画面换行、CRLF、重复时间、文本转义、原子失败、外部版本冲突和路径/符号链接边界。`subtitle-editor-controller` / `subtitle-editor-ui` 测试覆盖临时请求清理、草稿保留、退出确认、保存失败和视频切换；`main-editor` 覆盖三种显示模式保存后恰好一次重载、语言记忆不变。

```bash
swift test --package-path helper --filter 'ASSEditingTests|ASSWriterTests'
node --test plugin/test/subtitle-editor-controller.test.js plugin/test/subtitle-editor-ui.test.js plugin/test/main-editor.test.js
```

实际 IINA 验收使用合成视频及自编的 canonical ASS：逐句修改中日文/长文本/显式换行，切换片段，取消并核对文件未改，保存并分别检查原文/译文/双语轨道只刷新一次，再模拟目录无写权限与外部编辑冲突。用键盘与 VoiceOver 检查对话框焦点、时间范围、片段定位和未保存确认。浏览器页面验证可覆盖布局和交互，但不代表 IINA WebKit、mpv 字幕渲染或 VoiceOver 已通过。

侧栏停止输入约 1 秒后写入草稿和编辑位置。强制退出可能丢失尚未落盘的输入。只有已校对标记变化时，同一版本重开可自动恢复标记。正文草稿需在“校对工具 → 草稿与历史”中选择恢复或丢弃。revision 冲突保留旧草稿并禁止覆盖。开启自动保存后约 3 秒写回有效修改。每次正式保存或恢复前保留备份，每份字幕最多 20 个。删除字幕同时清理对应状态。页面 `beforeunload` 只是补充保护，可靠的确认发生在侧栏内的关闭操作。保存中的退出被禁止，保存错误不清空输入。不要将 IINA 单语言显示缓存当作 canonical ASS 编辑。

大列表、草稿和自动保存可单独运行以下回归，基准和 5,000 句实机记录见[编辑器与运行时性能](editor-performance.md)。

```bash
node --test plugin/test/subtitle-cues.test.js plugin/test/subtitle-draft-recovery.test.js plugin/test/subtitle-editor-persistence.test.js plugin/test/subtitle-editor-performance.test.js
swift test --package-path helper --filter 'SubtitlePersistenceTests|SubtitleStructureTests'
```

### 字幕生成、浏览和版本

生成支持双语、仅原文以及导入 SRT/所选 ASS 重翻译；仅原文不检查 Translation，字幕翻译不检查 Speech 或提取音轨。已完成转录按媒体摘要、音轨和源语言复用，可在“高级配置”的“转录方式”中选择重新识别音频。重翻译另存编号版本。单语 ASS 可校对并导出原文 SRT。

校对工具提供普通文本搜索、当前/全部替换、撤销、当前句循环、时间调整、相邻合并和分别指定文字位置的拆分。字幕关联从当前库中选择旧视频字幕并复制，保留原件。版本对比按起止时间匹配。批量任务需检查单项失败、取消和重试，断点继续需检查输入或媒体内容改变时的行为。

```bash
node --test plugin/test/generation-queue.test.js plugin/test/subtitle-browser.test.js plugin/test/version-settings.test.js plugin/test/main-library-workflows.test.js
swift test --package-path helper --filter 'GenerationCheckpointTests|GenerationWorkflowTests|TranscriptionCacheFailureTests|TranslationGlossaryTests'
```

`make smoke-package-helper` 包含 `scripts/test-subtitle-workflows.cjs`，对打包后的真实 helper 验证单语读写、草稿跨进程读取、拆分保存、备份恢复、关联独立复制、导出和删除清理。`bash scripts/test-subtitle-import-picker.sh` 编译验证文件选择合同。真实文件选择取消、Speech/Translation、IINA 加载、循环播放和 WebKit 交互仍须独立记录；浏览器 bridge stub 只证明页面渲染和消息，不证明播放器执行。

### 实机检查

CI 和单元测试验证插件状态与协议、Swift 字幕流水线、包资源完整性和发布归档。以下项目还要在 macOS 与 IINA 中检查。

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
- helper 侧：正常任务保持后台模式。`--ui` 打开调试界面，`OTOHA_DEBUG_BUNDLE=1` 仅向标准错误输出 bundle 标识。
- helper 事件：插件按 `protocolVersion`、事件类型、阶段、任务 ID 和错误码校验 JSONL；未知值会被丢弃。分支逻辑使用稳定错误码，不要依赖展示用的中文 `message`，见 [protocol v1](runtime-state-and-protocol-v1.md#7-稳定错误码)。
- 临时打开 `OTOHA_DEBUG_ERRORS=1` 可在 helper 错误中包含 NSError domain/code；不要把可能含路径的调试输出提交到仓库。
- 遇到“字幕已生成但加载失败”，先保留 ASS，检查 `track-list` 是否出现对应绝对路径，再判断是 IINA 加载确认问题还是字幕内容问题。

## 提交约定

提交信息遵循 Conventional Commits，例如 `feat(plugin): remember display mode`、`fix(helper): clean up ffmpeg on cancel`、`docs: explain local installation`。不要提交生成的 `dist/`、运行日志、媒体或字幕文件。
