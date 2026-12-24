# Otoha 文档

## 安装与使用

- [安装与快速开始](../README.md#安装) · [IINA 界面预览](../README.md#界面预览)
- [使用指南](usage.md)涵盖音轨生成、导入与重译、批量任务、字幕浏览、校对、版本管理、导出及偏好设置。
- [排障指南](troubleshooting.md)按现象排查安装、语言资源、音轨、草稿和字幕加载问题。

## 开发与维护

| 文档 | 内容 |
| --- | --- |
| [开发指南](development.md) | 构建、测试、开发包更新和实机验收 |
| [产品与技术决策](iina-transcription-translation-plugin-plan.md) | 产品范围、输入输出和数据保留策略 |
| [架构说明](architecture.md) | 插件与 helper 的职责、生成时序、存储和播放 |
| [运行时状态与协议](runtime-state-and-protocol-v1.md) | 状态快照、侧栏消息、helper 命令、事件和错误码 |
| [操作互斥](operation-policy.md) | 任务和会话占用、控制器复核和例外 |
| [侧栏状态与渲染](sidebar-state.md) | 选择、预检、刷新、浏览和校对 |
| [UI 主题规范](ui-theme.md) | 颜色、字号、尺寸和动效 |
| [编辑器与运行时性能](editor-performance.md) | 基准复现、实机证据和验收边界 |
| [发布指南](release.md) | 版本、标签、CI、GitHub Release 和附件复验 |

## 历史设计

[UI 美化方案](ryugi/specs/2026-11-05-otoha-ui-beautification-design.md)和[字幕增强实施设计](ryugi/specs/2026-11-13-subtitle-enhancements-design.md)保留当时的设计取舍。当前操作以[使用指南](usage.md)为准。
