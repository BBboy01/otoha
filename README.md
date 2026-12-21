<p align="center">
  <img src="assets/otoha-icon.svg" alt="Otoha 图标" width="96" height="96">
</p>

<h1 align="center">Otoha</h1>

<p><strong>在 IINA 中生成、校对和导出双语字幕。</strong></p>

<p>选择本地视频的音轨和语言，用 Apple Speech 与 Translation 在 Mac 上完成转录与翻译，生成的字幕自动加载到播放器。</p>

## 界面预览

真实 IINA 中的开发版本截图，已发布功能以 [Releases](https://github.com/BBboy01/otoha/releases) 为准。

<p><img src="assets/otoha-bilingual-playback.png" alt="IINA 播放英日双语字幕及 Otoha 生成设置" width="720"></p>

| 生成字幕 | 校对字幕 |
| --- | --- |
| <img src="assets/otoha-generation.png" alt="IINA 中的 Otoha 字幕生成页面" width="300"> | <img src="assets/otoha-subtitle-editor.png" alt="IINA 中的 Otoha 字幕校对页面" width="300"> |

## 功能

- 生成双语 ASS 字幕，支持原文、译文或双语显示，长句自动换行。
- 逐句校对原文和译文，联动视频定位，保存后更新字幕。
- 按视频管理字幕版本，重新生成保留已有字幕及人工校对。
- 导出原文、译文或双语 SRT。

## 安装

需要已安装 IINA 的 Apple Silicon Mac，运行 macOS 26.4 或更新版本，并安装 FFmpeg 与 FFprobe：

```bash
brew install ffmpeg
```

从 [Releases](https://github.com/BBboy01/otoha/releases) 下载 `.iinaplgz` 插件包，用 IINA 打开，或在 Settings > Plugins 中安装。更新时先移除旧版，再安装新版。

源码构建与开发包更新见[开发指南](docs/development.md)。

## 使用

1. 在 IINA 打开本地视频，从 Plugins 菜单打开 Otoha 侧栏。
2. 选择音轨、源语言和目标语言，点击“生成”，完成后字幕自动加载。
3. 在“字幕”区域切换版本和显示方式，使用右侧图标进入校对或导出 SRT。

在 Otoha 全局设置的“播放”中开启“自动加载”后，再次打开视频会加载已有字幕；侧栏不再提供重复开关。字幕默认保存在 `~/Library/Application Support/Otoha/Subtitles/`，SRT 导出到字幕库的 `Exports` 子目录。字幕库位置和字号可在 Otoha Preferences 中调整。

在 Otoha 设置的“字幕样式”中，可实时预览字号、背景不透明度、字重和顶部或底部位置，也可调整字体、文字颜色、弱化原文或恢复默认样式。默认不限行，选择每种语言最多 1、2 或 3 行后，长句会在原片段时长内分屏显示。

修改后返回播放窗口即可应用，无需重新转录。生成或校对期间，请在操作结束后返回播放窗口。已有 ASS 文件保持不变，分屏和中等字重仅用于播放。实际字重取决于可用字体。SRT 不携带样式。

## 开发

构建、测试与贡献见[开发指南](docs/development.md)，其他说明见[文档索引](docs/README.md)。遇到问题可查阅[排障指南](docs/troubleshooting.md)。
