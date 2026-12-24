# Otoha 产品与技术决策

Otoha 在 IINA 内为本地视频生成和维护字幕。播放器负责音视频与字幕轨道，插件负责选择、任务和交互，随包的 Swift helper 负责系统语言能力与字幕文件。操作步骤见[使用指南](usage.md)，各组件的边界见[架构说明](architecture.md)。

## 从素材到字幕

```mermaid
flowchart TD
    A[打开本地视频] --> B{选择输入}
    B -->|视频内音轨| C[复用原文或用 Speech 转录]
    B -->|导入 SRT 或重译库内 ASS| D[读取原文和时间轴]
    C -->|仅原文| F[保存新版本 ASS]
    C -->|双语| E[用 Translation 翻译]
    D --> E
    E --> F
    F -->|单次生成| G[加载并确认 IINA 字幕轨道]
    B -->|直接使用已有版本| G
    G --> H[浏览和循环播放]
    H --> I[校对并保存所选版本]
    I --> G
    H --> J[导出 SRT]
```

## 关键取舍

| 主题 | 决策与原因 |
| --- | --- |
| 平台 | 发行包面向 Apple Silicon 和 macOS 26.4 及以上版本。Swift helper 与插件一起分发并校验版本，使用系统 Speech 和 Translation |
| 输入 | 用户确认源语言和音轨，音轨标签仅作建议。FFmpeg 提取音频，FFprobe 读取时间偏移。翻译已有字幕只需要原文和时间轴 |
| 触发 | 生成由用户启动。默认关闭自动加载，开启后仅为已有字幕选择轨道，避免打开视频即消耗转录资源 |
| 队列 | 播放列表批量生成按文件串行处理，每项有独立任务和进程。失败可单项重试，避免一个文件阻塞后续文件 |
| 进度 | 只在阶段能量化时展示数值。转录和翻译分别保留可复用的进度，重试时校验输入，详见[缓存与断点](runtime-state-and-protocol-v1.md#缓存与断点) |
| 字幕库 | 每个视频有独立目录。重新生成、导入、重译和关联会写入新文件，保留旧版本和人工校对。移动视频后可从当前库复制旧版 |
| 浏览 | 播放器显示模式按视频记忆。侧栏独立支持隐藏译文、搜索、收藏和循环播放，便于练习听力 |
| 校对 | 联动默认开启。可逐句修改文字和时间、整体偏移、合并或拆分。草稿与正式文件分开，自动写回需主动开启。保存前检查文件版本并备份 |
| 输出 | ASS 保留可编辑的原文和译文配对。单语显示、限行分屏等播放调整使用副本。SRT 仅包含选定文本和时间，导出重名时保留编号副本 |
| 焦点 | 常规后台任务不激活窗口。选择 SRT、系统权限及下载资源时可能出现原生界面 |

## 操作边界

当前视频的语言、版本、显示和生成选项集中在侧栏。默认语言、工具与字幕库路径、自动加载、字幕样式和术语表放在偏好设置。修改交互前检查[侧栏状态](sidebar-state.md)、[操作互斥](operation-policy.md)和[主题规范](ui-theme.md)。

生成成功与字幕加载成功分别记录。播放器未确认轨道时允许重试加载，避免重复转录。切换视频会取消旧视频的单次生成并隔离过期结果，批量队列可继续处理已选文件。状态字段和错误码见[运行时协议](runtime-state-and-protocol-v1.md)。

## 当前范围以外

- 播放期间实时转录、外部音轨转录、同时处理多条音轨。
- 自动判定语音语言、自动选择最佳音轨或从字幕网站下载字幕。
- 云端转录、翻译或多设备同步。
- 独立 helper 安装器、Intel 或 Universal 发行包。

自动化与实机检查见[开发指南](development.md#验证范围)。

## 参考

- [IINA Creating Plugins](https://docs.iina.io/pages/creating-plugins.html)
- [IINA Developer Guide](https://docs.iina.io/pages/dev-guide.html)
- [Khuaplayer CaptionTranscriber](https://github.com/nake13/khuaplayer/blob/main/Modules/Captions/CaptionTranscriber.swift)
- [Khuaplayer CaptionTranslator](https://github.com/nake13/khuaplayer/blob/main/Apps/Mac/CaptionsHost/CaptionTranslator.swift)
- [Khuaplayer MediaCore audio reader](https://github.com/nake13/khuaplayer/blob/main/Modules/MediaCore/Bridge/SPCaptionAudioReader.mm)
