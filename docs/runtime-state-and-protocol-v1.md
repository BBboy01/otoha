# Otoha 运行时状态与 helper protocol v1

侧栏通过消息与 IINA 插件通信。插件以 `--request-json` 启动 Swift helper 生成字幕并接收 JSONL 事件。预检、字幕库、校对等独立命令各自返回一次结果。模块分工见[架构说明](architecture.md)。

## 1. 状态快照

插件通过 `state` 发送完整快照。侧栏将局部 `job` 消息合入同一视图，重新计算进度和可用操作。下面节选了手动加载已有字幕成功后的字段。

```json
{
  "title": "episode.mkv",
  "media": { "path": "/Videos/episode.mkv", "name": "episode.mkv" },
  "mediaError": "",
  "tracks": [{ "id": 7, "streamIndex": 2, "lang": "ja", "title": "Japanese", "available": true }],
  "selectedTrackId": 7,
  "suggestedLanguages": ["ja"],
  "sourceLanguage": "ja",
  "targetLanguage": "zh-Hans",
  "selectedSubtitlePath": "/.../episode [ja to zh-Hans].ass",
  "loadedSubtitlePath": "/.../episode [ja to zh-Hans].ass",
  "displayMode": "bilingual",
  "autoLoad": true,
  "outputDirectory": "",
  "effectiveOutputDirectory": "/Users/me/Library/Application Support/Otoha/Subtitles",
  "availableSubtitles": [{ "path": "/.../episode [ja to zh-Hans].ass", "sourceLanguage": "ja", "targetLanguage": "zh-Hans", "mode": "bilingual", "cueCount": 420 }],
  "subtitleLibraryLoading": false,
  "subtitleLibraryError": null,
  "jobActive": false,
  "queueActive": false,
  "editorOpen": false,
  "ffmpegPath": "/opt/homebrew/bin/ffmpeg",
  "job": {
    "jobId": null,
    "status": "completed",
    "phase": "",
    "progress": null,
    "path": "/.../episode [ja to zh-Hans].ass",
    "loaded": true,
    "displayMode": "bilingual",
    "errorCode": null,
    "message": "字幕已加载"
  },
  "hasOutput": true
}
```

`selectedTrackId` 是 IINA 音轨 ID。生成时要取对应的 `streamIndex`（mpv 的 `ff-index`），外部音轨或索引缺失时 `available` 为 false。`suggestedLanguages` 与音轨顺序一致。

`selectedSubtitlePath` 表示字幕库选择，`loadedSubtitlePath` 仅在播放器选中相应外挂轨道时有值。`hasOutput` 表示有当前字幕路径或列表非空。`autoLoad` 开启时优先加载首选版本，再尝试记忆的选择或列表首项。插件按媒体和字幕路径保存别名、首选、导入与校对标记，别名不改文件名。

### 任务状态与阶段

`generationJob` 记录单次生成，`subtitleLoad` 记录播放器加载，`job` 供侧栏展示当前反馈。`subtitleLibraryError` 为 `null` 或 `{code,message}`。字幕库读取失败只在空闲时投影为 `available` 或 `error`，不改变生成和加载状态。`jobActive` 表示单次生成或批量队列占用任务槽，`queueActive` 单独表示队列正在运行。

| `job.status` | 含义 |
| --- | --- |
| `idle` | 没有活动任务 |
| `running` | 单次生成已占用任务槽，包含启动 helper 前的检查 |
| `canceling` | 正在等待取消完成 |
| `loading` | 插件正在请求 IINA 加载字幕 |
| `completed` | 生成完成或加载成功。确认已加载还要检查 `loaded` 和当前轨道 |
| `cancelled` | 任务已取消 |
| `available` | 字幕库仍有可选文件 |
| `error` | 生成失败或空闲时字幕库读取失败 |
| `load-error` | IINA 未确认字幕加载，可重试加载已保存的文件 |
| `checking` | 侧栏在字幕库查询期间合成的临时展示状态 |

`job.phase` 表示当前步骤。各模式可跳过部分阶段，同一阶段可多次上报。

| 阶段 | 含义 |
| --- | --- |
| `checkingEnvironment` | 检查 FFmpeg 和输入文件 |
| `checkingTranscriptionCache` | 计算媒体摘要并检查转录缓存 |
| `preparingLanguageResources` | 准备 Apple Speech/Translation 资源 |
| `extractingAudio` | 从选定音轨提取音频 |
| `transcribing` | 按指定的源语言转录并生成带时间戳的文本 |
| `translating` | 翻译识别结果 |
| `saving` | 写入 ASS 字幕文件 |
| `loading` | 插件请求 IINA 加载字幕 |

### 单次生成与批量队列

单次生成先占用任务槽。需要侧栏确认时，插件最多等待 5 秒接收匹配 `jobId` 的 `progressReady`，超时报告 `ui.progressUnavailable`。预检、启动和加载前检查任务归属、媒体路径及加载序号。切换媒体会取消单次生成。已写入的字幕仍归原视频，不能加载到新视频。插件等待进程退出、加载收尾并清理取消标记后释放任务槽。

侧栏通过 `listQueue`、`startQueue`、`cancelQueue` 操作批量任务，`queue` 消息返回 `{items,active,cancelled,message}`。插件按播放列表顺序对选中的本地路径去重，逐项用 ffprobe 解析音轨与尺寸，串行启动 `source` 或 `bilingual` 任务。每次调用 helper 使用独立 `jobId`。队列项状态为 `pending/running/completed/error/cancelled`。单项失败继续处理下一项，取消会通知当前 helper 并停止后续任务。成功后记忆对应视频的字幕，刷新当前视频列表时不自动切换轨道。

## 2. 请求 JSON

插件通过 `--request-json` 传入一个 JSON 对象，`?` 表示字段可省略，具体要求取决于生成模式。

| 字段 | 类型 | 要求 |
| --- | --- | --- |
| `protocolVersion` | `1` | 必须为数字 1 |
| `jobId` | string | 插件生成的非空任务 ID，事件原样回传 |
| `backend` | string | 当前为 `apple` |
| `mediaPath` | string | 本地绝对路径 |
| `generationMode` | string? | `bilingual`（默认）、`source`（仅转录）、`translate`（翻译字幕文本） |
| `forceTranscription` | boolean? | 默认 false。开启后跳过已有转录缓存和转录、翻译断点的读取，仍可写入新结果 |
| `inputSubtitlePath` | string? | `translate` 必填，UTF-8 SRT 或当前视频字幕库内的 canonical ASS |
| `ffmpegPath` | string? | 转录时必填，为可执行 FFmpeg 的绝对路径。`translate` 可省略 |
| `audioStreamIndex` | integer? | 转录时必填，为非负的 FFmpeg 全局流索引。`translate` 可省略，默认 -1 |
| `sourceLanguage` / `targetLanguage` | string / string? | 源语言必填。`source` 可省略目标语言，其余模式要求两个不同的语言标识 |
| `translationGlossary` | string? | 默认空。每行 `原译文 = 首选译文`，左侧不能重复。全文最多 8192 个 UTF-16 码元，单条首选译文最多 128 个。翻译后优先匹配长词，替换结果不再递归匹配 |
| `subtitleScale` | number? | 0.5 到 3.0，默认 1.0 |
| `subtitleFont` | string? | 默认 Arial。1 到 128 个字符，不含逗号或控制字符，用于 ASS 样式与换行测量 |
| `subtitleStyle` | object? | 包含 `font`、`scale`、`color`（#RRGGBB）、`dimSource`。扩展字段为 `backgroundOpacity`（0–100，缺省兼容布尔值 `background`）、`weight`（regular、medium、bold）、`position`（bottom、top）、`maxLines`（每种语言 1–3 行，0 不限）。medium 和分屏只用于播放副本 |
| `videoWidth` / `videoHeight` | integer? | 视频尺寸，用宽高比计算 ASS 逻辑画布与可用文字宽度。缺失或无效时使用 1920×1080 基准 |
| `outputDirectoryPath` | string? | 空值表示 `~/Library/Application Support/Otoha/Subtitles` |
| `cancellationFilePath` | string | 当前任务的取消标记文件绝对路径 |

helper 拒绝缺少 `protocolVersion` 或 `jobId` 的任务。解析失败时输出 v1 `error` 事件，无法读取任务 ID 时使用 `unknown`。

## 3. JSONL 事件

`--request-json` 向 stdout 写 JSONL，每行一个对象，日志写 stderr。所有事件包含 `protocolVersion: 1`、`type` 和非空 `jobId`。以下三个任务分别完成、取消和失败。

```jsonl
{"protocolVersion":1,"type":"phase","jobId":"a","phase":"transcribing","message":"正在转录"}
{"protocolVersion":1,"type":"phase","jobId":"a","phase":"translating","progress":0.4,"message":"正在翻译"}
{"protocolVersion":1,"type":"completed","jobId":"a","path":"/.../episode [ja to zh-Hans].ass"}
{"protocolVersion":1,"type":"cancelled","jobId":"b","code":"job.cancelled"}
{"protocolVersion":1,"type":"error","jobId":"c","code":"speech.noSpeech","message":"所选音轨中没有识别到语音。"}
```

| type | 必填字段 | 语义 |
| --- | --- | --- |
| `phase` | `phase` | 进入阶段或更新进度。`progress` 可省略，存在时必须为 0 到 1 的有限数值 |
| `completed` | `path` | ASS 已写入，返回绝对路径。播放器加载由插件单独处理 |
| `cancelled` | 无 | 任务响应取消，Swift 同时发送 `code: "job.cancelled"` |
| `error` | `code`, `message` | 稳定错误码用于逻辑分支，非空 `message` 用于展示 |

插件丢弃无效 JSON、未知版本、未知类型、非法阶段或错误码的事件。单次生成只接收当前 `jobId` 的事件，解析失败的 `error` 可使用 `unknown`。helper 退出时若未收到有效终态，单次生成按 `helper.unknown` 处理。

每次阶段事件替换旧 `progress`。计算媒体摘要按读取字节数上报进度，语音模型下载和 Translation 翻译也可提供实测百分比。翻译只在整数百分比变化时更新。Speech 转录没有可靠的媒体进度时省略 `progress`，侧栏显示不确定进度。

插件从占用任务槽时记录 `startedAt`，取消请求或终态记录 `finishedAt`。两者均为毫秒时间戳，跨阶段及侧栏重载保留，来自插件本地计时。侧栏每秒只更新耗时文本。进入 `canceling` 后冻结耗时、忽略迟到的阶段事件，等待取消完成。

## 4. helper 启动与首次运行

正常生成任务在后台运行。插件写入 `cancellationFilePath` 通知 helper 取消，helper 通过 JSONL 返回进度和终态。显式传入 `--ui` 可打开调试窗口。`--choose-subtitle-json` 只在用户导入时打开原生文件选择器。

首次转录时，macOS 可能要求授予语音识别权限或下载语言模型。翻译所需语言资源需提前安装，缺失时预检会提示用户下载后重试。

`--list-subtitles-json` 接收 `{mediaPath,outputDirectoryPath?}`，返回 `{rootDirectoryPath,files:[{path,mode?,cueCount?,modifiedAt?}]}`。`modifiedAt` 为 Unix 时间戳（秒）。`mode` 和 `cueCount` 按 ASS 实际事件解析，无法识别时省略。客户端保留 helper 返回的 `source` 或 `bilingual`，文件名只提供语言提示。

## 5. 语言预检

`--check-languages-json` 在后台执行只读能力检查，不接收媒体或输出路径，不提取音频、不下载模型、不写字幕。

```json
{"protocolVersion":1,"requestId":"language-1","sourceLanguage":"en","targetLanguage":"ja"}
```

stdout 返回一行 JSON，包含相同的版本、requestId 和语言对，以及 `speech` / `translation` 状态（`installed`、`supported`、`downloading`、`unsupported`）、用户文案 `message`，不可用时包含 `errorCode`。非法请求或系统错误退出非零，原因写 stderr。能力查询最多等待 30 秒，超时可重试。

预检接受可选 `generationMode`，默认 `bilingual`。`source` 只检查 Speech，`translate` 只检查 Translation。客户端忽略无需检查的能力占位值。

`languagePreflight.status` 为 `idle/checking/ready/unavailable/error`。单次生成按媒体路径、源语言、目标语言和生成模式匹配 `ready`。相同的进行中请求可复用，`readyChecks` 最多保留 64 条成功结果。强制重查会移除该项，迟到结果按请求序号丢弃。预检失败保留选择，可重新检查。实际生成时 helper 仍会检查所需能力。

Speech 的 `supported/downloading` 可继续，生成时准备资源。后台 Translation 使用 `installedSource` 和高保真策略，要求显式源语言和 `installed` 状态。`supported` 表示需先通过 macOS 翻译功能下载资源再重试。预检失败不会覆盖已有 ASS。

详见 Apple [LanguageAvailability](https://developer.apple.com/documentation/translation/languageavailability) 和 [installedSource 会话](https://developer.apple.com/documentation/translation/translationsession/init(installedsource:target:preferredstrategy:)) 的下载边界。

## 6. SRT 导出与字幕删除

`--export-srt-json` 接收 `{protocolVersion,mediaPath,subtitlePath,libraryRootPath,destinationDirectoryPath,mode}`。路径必须为绝对路径，`mode` 可选 `source`、`translation` 或 `bilingual`。成功输出 `{"path":"...srt"}`，失败通过 stderr 和非零退出码返回。

helper 只读取当前视频字幕库内的 ASS，自动创建库根目录下的 `Exports`。其他指定目录必须已存在，目标目录本身不能是符号链接。重复导出时追加 `(2)`、`(3)`，保留已有文件。媒体切换后不再向侧栏发布旧导出结果。

`--delete-subtitle-json` 接收 `{protocolVersion,requestId,mediaPath,subtitlePath,outputDirectoryPath?}`，只允许删除该媒体目录内符合命名规则的普通 ASS。成功返回 `{protocolVersion,requestId,path}`，拒绝时返回 `{protocolVersion,requestId,code,message}`。插件匹配请求 ID 与路径后更新选择、轨道和列表。

## 7. 稳定错误码

下表列出[插件解析器](../plugin/protocol.js)与 [Swift 事件定义](../helper/Sources/OtohaCore/HelperEvent.swift)使用的错误码。`subtitle.libraryFailed` 与 `subtitle.loadFailed` 由插件在字幕库和播放器边界产生。插件本地的 `ui.progressUnavailable` 和独立关联命令的 `subtitle.associationFailed` 不属于 JSONL 错误码。

| code | 适用情况 |
| --- | --- |
| `helper.invalidRequest` | 请求 JSON 缺失或字段无效 |
| `helper.unsupportedSystem` | 当前 macOS 不满足 Apple API 要求 |
| `helper.unknown` | 未分类的 helper 错误 |
| `ffmpeg.notFound` | FFmpeg/FFprobe 不存在或不可执行 |
| `ffmpeg.invalidAudioStream` | 音频 stream index 无效 |
| `ffmpeg.extractionFailed` | 音轨提取失败 |
| `speech.unsupportedLanguage` | 本机不支持所选转录语言 |
| `speech.noAudio` / `speech.noSpeech` | 没有音频或没有识别到语音 |
| `speech.missingFormat` | 没有可用的 SpeechAnalyzer 音频格式 |
| `translation.failed` | Apple 翻译任务失败 |
| `translation.unsupportedLanguage` | 本机不支持所选翻译语言对 |
| `translation.resourcesMissing` | 后台翻译所需的语言资源尚未安装 |
| `subtitle.incompleteTranslation` | 翻译结果数量不完整 |
| `subtitle.publishFailed` | ASS 写入或替换失败 |
| `subtitle.libraryFailed` | 字幕列表读取失败 |
| `subtitle.loadFailed` | IINA 未确认外挂字幕轨道加载 |
| `subtitle.deleteOutsideLibrary` | 删除目标不符合当前视频的字幕库范围或文件规则 |
| `subtitle.deleteMissing` | 删除目标已不存在 |
| `subtitle.deleteFailed` | 删除文件失败 |
| `subtitle.editUnsupported` | 不是可校对的 Otoha ASS，包含内联样式或不支持的格式 |
| `subtitle.editInvalidText` | 文本、时间、cue ID 或来源映射无效 |
| `subtitle.editOutsideLibrary` | 目标不在当前视频字幕库、是符号链接，或编辑期间切换了视频/字幕库 |
| `subtitle.editConflict` | 外部修改使文件 SHA-256 与读取版本不符 |
| `subtitle.editTooLarge` | 原文件/保存结果超过 16 MiB，或请求超过 32 MiB |
| `job.cancelled` | 用户或媒体切换取消任务 |

## 8. 兼容与演进

v1 可增加可选字段、独立命令和 registry 条目。改变已有字段、事件状态机或错误码的含义时递增 `protocolVersion`，并在插件和 helper 同一个 PR 中更新 Node/Swift 契约测试。旧事件不做隐式兼容，避免把失真的进度或错误当成成功。

## 9. 字幕校对

### 请求与响应

`--read-subtitle-json <JSON>` 读取当前视频字幕库内的原始 ASS，`--save-subtitle-file <绝对路径>` 读取临时文件中的保存请求。插件用 `--subtitle-response-file <绝对路径>` 接收两种命令的响应，避免长字幕超过进程参数或标准输出限制。直接调用时若省略响应文件，读写命令向 stdout 输出一行 JSON。

请求含 `protocolVersion: 1`、非空 `requestId`、绝对路径 `mediaPath`、`subtitlePath` 及可选 `outputDirectoryPath`。成功返回 `{protocolVersion,requestId,snapshot}`，其中 `snapshot` 为 `{path,revision,mode,cues,draft?,history}`。`revision` 是原文件 SHA-256，`mode` 由 ASS 事件判断为 `source` 或 `bilingual`，单语的 `translation` 为空。

业务错误返回 `{protocolVersion,requestId,code,message}`。插件检查进程退出状态、版本、请求 ID、路径、版本摘要和片段，拒绝无效结果。保存请求和下述单句翻译请求使用 `@tmp/otoha-edit-*.json`，响应使用 `@tmp/otoha-edit-response-*.json`。插件将路径解析为绝对路径，调用结束后清理临时文件。

### 正式保存

保存要求读取时的 `revision` 和 `cues: [{id,origins,start,end,source,translation}]`，兼容旧 `texts: [{source,translation}]`。`origins` 引用当前版本的片段。合并只接受相邻来源，拆分保留同一来源。时间单位为秒，起点非负，终点晚于起点，写入精度为 0.01 秒。原文件与保存结果各限 16 MiB，请求限 32 MiB。

解析器保留头部、样式和 LF/CRLF，相同时间的重复片段按出现顺序配对。只有 `OtohaSource` 和 `OtohaTranslation` 事件可校对。含无法安全还原的内联 ASS 样式时拒绝编辑。修改后的文本按原画布、字体、水平缩放和边距重新换行，未修改的文本逐字保留。

保存前确认文件属于当前视频字幕库并拒绝符号链接。在同目录创建独占临时文件、写入并执行 fsync，再次检查版本后用 rename 替换。失败时清理临时文件。版本检查提供乐观并发保护，不加跨进程文件锁。

### 会话与草稿

`editor` 通过 `sessionId` 区分会话，主要状态为 `loading/ready/saving/saved/error`，关闭后发送 `{status:"closed"}`。切换视频保留会话并禁用保存和定位，回到原视频后可继续。保存或恢复成功后刷新列表与显示缓存。对应播放轨道已存在时调用 `sub-reload`，否则加载一次。

| `--save-subtitle-file` 操作 | 行为 |
| --- | --- |
| `action: "draft"` | 原子写入 `draft: {revision,cues,reviewedOrigins,index,scrollTop}`，保留正式 ASS。侧栏收到 `draftSaved` 或 `draftError` |
| `action: "discardDraft"` | 清除草稿 |
| `action: "restore"` | 携带 `revision` 和 `backupID` 恢复指定备份 |
| 省略 `action` | 正式保存校对结果 |

`reviewedOrigins` 保存已校对来源 ID 的去重集合，旧草稿缺省为空。拆分后子句继承来源标记，合并后所有来源都已标记才视为已校对。编辑会清除该标记，撤销可恢复。

同一版本且正文未变的草稿自动恢复。含正文变更时，需在“校对工具 → 草稿与历史”中恢复或丢弃草稿才能继续修改。版本冲突时保留草稿并禁止恢复覆盖。

草稿写入与可选的自动写回分开，分别延迟 1 秒和 3 秒触发。保存、恢复和关闭会等待进行中的草稿写入，保存期间不能关闭。正式保存或恢复前先备份，最多保留最近 20 个旧版本，成功后才清理草稿。删除字幕时一并清理草稿和历史。

### 单句翻译

`--translate-cue-file <请求文件> --subtitle-response-file <响应文件>` 只处理一条原文。输入 `{protocolVersion,requestId,source,sourceLanguage,targetLanguage,translationGlossary?}`，请求文件限 256 KiB。插件从双语字幕读取语言对。helper 使用已安装的翻译资源，应用术语表后返回 `{protocolVersion,requestId,translation}`，最多等待 60 秒。侧栏按会话和请求 ID 接收 `translated` 或 `translationError`，单句翻译不直接写入 ASS。

## 10. 导入、缓存和字幕关联

### 导入与重新翻译

`--choose-subtitle-json` 打开单选 SRT 的 NSOpenPanel，成功输出 `{path}`，取消输出 `{path:null}`，失败输出 `{path:null,message}`。插件再次匹配媒体和输出目录，取消或过期结果不启动任务。SRT 限 16 MiB UTF-8，兼容 BOM、CRLF 和多行。重译已有 ASS 时使用当前原文与时间，保留原文件和人工译文。单语文件名以 `[en].ass` 结尾，双语以 `[en to ja].ass` 结尾，重复生成时编号。

### 缓存与断点

字幕库根目录的 `.TranscriptionCache` 同时保存以下三类记录。单条最多 16 MiB，写入后按修改时间保留最多 100 个、合计不超过 256 MiB 的摘要 JSON 文件。无效记录回退到重新处理，清理缓存不影响校对草稿。

| 类型 | 复用条件 |
| --- | --- |
| 完整转录 | 按版本、媒体路径、内容 SHA-256、音轨和源语言匹配。更换目标语言或翻译失败后可复用 |
| 转录断点 | 按转录缓存键隔离，校验已确认片段与时间偏移，从最后一段的结束时间继续。处理期间检查媒体文件是否变化 |
| 翻译断点 | 按媒体路径、音轨、语言对和输入字幕路径隔离。按起止时间、原文和相同片段的出现顺序匹配，只复用非空译文。其余片段分批翻译，每批最多 64 条 |

### 浏览、关联与播放样式

侧栏 `browseSubtitle` 通过 `--read-subtitle-json` 读取已保存的字幕，用于浏览和对照。`browser` 消息返回片段、收藏或播放位置等信息。收藏按媒体和字幕路径保存在插件偏好中。

`--browse-subtitles-json` 用于跨视频关联。它与 `--associate-subtitle-json` 都接收版本、`requestId` 和可选的 `outputDirectoryPath`。浏览可传 `directoryPath`，列出直属视频目录或目录内 ASS，返回 `{protocolVersion,requestId,entries}`。复制传 `subtitlePath` 和当前 `mediaPath`，返回 `{protocolVersion,requestId,path}`。失败含 `code` 和 `message`。复制只接受库内普通 Otoha ASS，拒绝符号链接和库外路径。副本不覆盖文件，也不迁移草稿和缓存。

`--style-subtitle-file <输入> <输出>` 生成播放副本，保留原始 ASS。两个路径分别指向临时目录中的 `otoha-style-input-*.json` 和 `otoha-style-output-*.json`。输入是 `{content,style}`，限 32 MiB。输出文件虽带 `.json` 后缀，内容为 UTF-8 ASS 文本，限 16 MiB。
