<p align="center">
  <img src="assets/otoha-icon.svg" alt="Otoha 图标" width="96" height="96">
</p>

<h1 align="center">Otoha</h1>

<p><strong>在 IINA 中生成、校对和导出字幕。</strong></p>

<p>Otoha 用 Apple Speech 和 Translation 在 Mac 上转录本地视频、翻译字幕。你可以从音轨生成原文或双语字幕，也可以直接翻译已有字幕。</p>

## 界面预览

真实 IINA 中的开发版本截图，已发布功能以 [Releases](https://github.com/BBboy01/otoha/releases) 为准。

<p><img src="assets/otoha-bilingual-playback.png" alt="IINA 播放英日双语字幕及 Otoha 生成设置" width="720"></p>

| 生成字幕 | 校对字幕 |
| --- | --- |
| <img src="assets/otoha-generation.png" alt="IINA 中的 Otoha 字幕生成页面" width="300"> | <img src="assets/otoha-subtitle-editor.png" alt="IINA 中的 Otoha 字幕校对页面" width="300"> |

## 安装

需要 Apple Silicon Mac、macOS 26.4 或更新版本，以及已启用插件的 IINA。

1. 从 [最新版本](https://github.com/BBboy01/otoha/releases/latest) 下载 `.iinaplgz`，用 IINA 打开或在 Settings → Plugins 中安装。更新时先移除旧插件，保留字幕库。
2. 音轨转录需要 FFmpeg 和 FFprobe。建议用 Homebrew 一起安装，批量生成会在 FFmpeg 同一目录查找 FFprobe。

```bash
brew install ffmpeg
```

## 快速开始

1. 在 IINA 打开本地视频，从插件菜单选择“显示 Otoha 侧栏”。
2. 展开“生成字幕”，选择“从音轨生成”、音轨和源语言。需要双语时再选一个不同的目标语言。已有 SRT 可直接[导入并翻译](docs/usage.md#生成字幕)。
3. 点击“生成字幕”。完成后播放器会加载 ASS，在侧栏切换原文、译文或双语。再次生成会保留旧版本。
4. 点击“校对字幕”修改台词和时间，或用“导出字幕”将所选版本另存为 SRT。

再次打开视频时，若希望自动加载已有字幕，在 Otoha 偏好设置的“播放”中开启“自动加载”。默认字幕库位于 `~/Library/Application Support/Otoha/Subtitles/`，导出的 SRT 存在其中的 `Exports/` 目录。

## 使用指南

- [按播放列表批量生成、继续中断的任务](docs/usage.md#批量生成与中断重试)
- [搜索、收藏、循环播放和隐藏译文](docs/usage.md#浏览字幕)
- [逐句校对、快捷键、草稿恢复与历史备份](docs/usage.md#校对与草稿)
- [对比版本、关联移动前的字幕和导出 SRT](docs/usage.md#版本与导出)
- [预览字幕样式、调整行数和配置术语表](docs/usage.md#样式与术语表)

[排障指南](docs/troubleshooting.md) · [开发指南](docs/development.md) · [文档索引](docs/README.md)
