# 架构说明

Otoha 的侧栏负责交互，IINA 插件主进程管理媒体、任务和字幕轨道。随包的 Swift helper 在本机处理字幕文件，调用 FFmpeg 和 Apple 语言框架。

## 组件关系

```mermaid
flowchart TB
    subgraph IINA[IINA 插件]
        Sidebar[sidebar.html / sidebar.js]
        Main[main.js 与各操作控制器]
        Store[runtime-store.js]
        Track[subtitle-track-manager.js]
        Settings[插件偏好]
        Sidebar <--> Main
        Main <--> Store
        Main <--> Track
        Main <--> Settings
    end

    Main -->|执行命令| Helper[OtohaHelper.app]
    Helper -->|JSON 或 JSONL| Main
    Helper --> Core[OtohaCore]
    Helper --> Speech[SpeechTranscriber]
    Helper --> Translation[TranslationSession]
    Main -->|批量匹配音轨| Probe[ffprobe]
    Core -->|读取音轨起始时间| Probe
    Core --> FFmpeg[FFmpeg]
    Core <--> Library[字幕库]
    Track -->|加载或重载| IINATrack[IINA 外挂字幕轨道]
```

| 模块 | 责任 |
| --- | --- |
| `main.js`、`iina-adapter.js` | 装配控制器和宿主 API，处理媒体切换，向侧栏发布状态 |
| `runtime-store.js`、`runtime-state.js` | 保存不可变快照和操作令牌，生成用于展示的 `job` |
| `sidebar.js` 及配套模块 | 推导选择、更新 DOM、发送用户操作，详见[侧栏状态](sidebar-state.md) |
| `generation-workflow.js`、`generation-queue.js` | 分别编排单次生成和播放列表批量生成 |
| `subtitle-library-client.js`、`subtitle-settings.js` | 查询字幕库，按视频记忆语言和字幕版本，决定自动加载候选 |
| `subtitle-playback.js`、`subtitle-track-manager.js` | 准备显示文件，加载并确认轨道，处理重试和旧轨道清理 |
| `browser-controller.js`、`subtitle-editor-controller.js` | 管理浏览与校对会话，共用字幕快照读取逻辑 |
| `OtohaHelper` | 解析命令、输出事件，向流水线注入语言预检、转录和翻译实现 |
| `OtohaCore` | 校验任务、编排生成、处理 FFmpeg、缓存、字幕读写和发布 |

## 生成字幕

| 模式 | 输入与处理 | 输出 |
| --- | --- | --- |
| `bilingual` | 选中音轨，获取转录后翻译 | 双语 ASS |
| `source` | 选中音轨，只转录 | 原文 ASS |
| `translate` | 从字幕库 ASS 或导入的 SRT 读取原文和时间轴，跳过音轨提取与转录 | 新的双语 ASS |

1. 单次生成在异步检查前占用任务槽。侧栏请求显示进度页时，主进程等待对应任务的 `progressReady` 再继续。语言预检通过后，插件按模式解析 FFmpeg 路径，调用 helper 的 `--request-json` 并接收 JSONL 事件。
2. `SubtitleJobRunner` 校验配置，复查语言能力，按需准备翻译资源。音轨模式按媒体路径、完整内容摘要、音频流索引和源语言查找转录缓存。未命中时才用 ffprobe 读取音轨起始时间，再通过 FFmpeg 和 Speech 转录，可从有效的转录检查点继续。
3. 需要翻译时，helper 分批翻译，复用检查点中时间和原文仍匹配的片段。`forceTranscription` 跳过已有转录和检查点。普通转录缓存写入失败仍可继续生成。
4. 流水线检查取消状态和译文数量，`ASSOutput.publish` 原子发布 ASS，重名时保留旧版本并为新文件编号。单次生成完成后记忆结果，只有媒体仍匹配时才加载。加载失败可以重试，已保存文件仍在字幕库中。

单次音轨提取优先在 FFmpeg 同目录查找 ffprobe，未找到时再查找 helper 的 `PATH`。批量队列直接使用 FFmpeg 同目录的 ffprobe。

批量队列只接受播放列表中的本地视频，按路径去重并串行执行音轨生成。队列记录音轨顺序与语言，逐文件用 ffprobe 核对并取得实际流索引。单项失败后继续下一项。成功时记忆结果并按需刷新当前视频的版本列表，刷新时抑制自动加载。

## 字幕库与播放

- **版本与自动加载**　`--list-subtitles-json` 查询字幕库中当前视频对应的目录，按修改时间从新到旧列出字幕，同一时间按文件名排序。启用自动加载且操作空闲时，依次选择有效的首选版本、上次选择、列表第一项。`video_settings` 按视频保存版本路径、别名、校对和导入标记，修改别名不会重命名文件。
- **显示与轨道**　默认双语显示且无需调整样式时可直接加载源 ASS。其他显示模式或样式使用 `@data` 下的显示副本。插件加载或重载后通过 `track-list` 确认轨道，再清理旧显示轨道。
- **浏览与收藏**　浏览器按当前媒体和字幕路径读取快照。版本对比按时间区间匹配片段，`subtitle_favorites` 按视频、字幕文件、时间区间及重复出现的次序记录收藏。
- **校对与草稿**　编辑器支持修改文本、调整时间、拆分和合并片段。草稿包含已校对标记，同一版本可自动恢复仅含标记的草稿。恢复正文需用户确认。可选的自动写回与保存草稿分开。写回时 `ASSEditStore` 核对路径和文件版本，备份并原子替换，随后插件刷新列表和显示轨道。详见[字幕校对](runtime-state-and-protocol-v1.md#9-字幕校对)。
- **导出**　`--export-srt-json` 将原文、译文或双语文本与时间轴写入字幕库的 `Exports`，不保留 ASS 样式。重名时创建编号副本。

## 异步任务与取消

语言选择触发 `language-preflight-client.js` 调用 `--check-languages-json`。预检按媒体、语言、模式和请求序号隔离，不读取媒体内容或创建输出目录。

运行时状态变更立即推送快照。生成、加载和字幕库错误分别由 `generationJob`、`subtitleLoad`、`subtitleLibraryError` 表达。`job` 用于展示，`jobActive` 表示单次任务或批量队列仍占用生成入口。收到终态后可能还要等待进程退出和清理完成，按钮可用性遵循[操作互斥策略](operation-policy.md)。

媒体、字幕库和显示操作使用独立令牌。提交异步结果前，控制器核对相应令牌、路径或会话 ID。切换视频会请求取消旧视频的单次生成，批量队列可继续执行。取消时插件写入当前任务的取消标记，忽略迟到的进度事件。取消队列还会取消待执行项。

## 文件和进程

| 路径 | 用途 |
| --- | --- |
| `bin/OtohaHelper.app/Contents/MacOS/otoha-helper` | 插件包内的 helper 入口 |
| `@tmp/otoha-<jobId>.cancel` | 当前任务的取消标记 |
| `@data/otoha-display-*.ass` | 显示副本，源 ASS 保持不变 |
| `<字幕库>/<media-name>-<sha256-prefix>/*.ass` | 按视频存放字幕版本 |
| `<字幕库>/.TranscriptionCache`、`<字幕库>/Exports` | 转录缓存、转录与翻译检查点，以及 SRT 导出副本 |
| `<媒体字幕目录>/.otoha-history-<hash>/` | 每份字幕的 `draft.json` 和保存前备份 |

helper 的普通后台任务使用 `NSApplicationActivationPolicy.prohibited`。调试窗口通过 `--ui` 开启，`OTOHA_DEBUG_BUNDLE=1` 仅向标准错误输出 bundle 标识。导入 SRT 时 `--choose-subtitle-json` 使用系统文件选择面板。首次准备语言资源时 macOS 也可能提示授权或下载。

## 安全和可靠性边界

- helper 按模式校验路径、语言、音轨和字幕样式。取消、转录失败或翻译不完整时不发布半成品。
- 打包检查覆盖资源白名单、helper bundle 元数据、二进制 SHA-256、源码清单和 arm64 Mach-O。
- IINA 插件权限、macOS 文件权限和 FFmpeg 本地安装由运行环境提供。
