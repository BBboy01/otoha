# 侧栏状态与渲染

`main.js` 将运行时快照、媒体和偏好投影为 `state`。`sidebar.js` 合并局部 `job` 消息后沿用同一渲染入口。批量队列、字幕浏览和校对会话分别通过 `queue`、`browser`、`editor` 更新，消息结构见[运行时协议](runtime-state-and-protocol-v1.md)。

## 选择与生成条件

`sidebar-state.js` 的 `deriveSidebarState(state, selection, previous)` 是纯函数。它比较上一次宿主状态与当前状态，保留用户在侧栏的选择。切换媒体或宿主更新对应字段时，重新采用宿主提供的音轨、语言或字幕路径。选中的字幕不在候选中时，回退到第一项。

| 生成来源 | 字幕候选 | 启动条件 |
| --- | --- | --- |
| 音轨 | 语言对匹配的版本，以及语言信息不全的版本 | 有可用的选中音轨和源语言。双语模式还需要不同的目标语言 |
| 已有字幕 | 当前视频的所有版本 | 选中字幕，优先读取该版本的源语言，并选择不同的目标语言。无需音轨 |

两种来源都需要本地媒体、字幕库列表读取结束及[操作策略](operation-policy.md)允许。`canGenerate` 只包含这些条件和表内校验，渲染时还要检查语言预检是否就绪。

`sidebar-preflight.js` 负责请求去重，渲染预检结果本身不发送请求。匹配键由媒体路径、源语言、目标语言和生成模式组成。仅原文模式使用空目标语言，已有字幕翻译使用 `translate` 模式。当前结果和已成功的 `readyChecks` 都按完整键匹配。显式重查发送 `force`。

## 刷新与交互

- `sidebar-render.js` 集中 DOM 引用和选项更新。候选内容不变时复用原节点，选中值相同时跳过写入，避免每 2.5 秒的宿主刷新打断键盘操作。任务进度和可用性由消息更新。
- `home-actions.js` 根据当前视频和已有版本决定生成区的展开状态。音轨语言建议需要用户确认。重新生成的确认流程由 `sidebar-workflow.js` 处理，批量任务由 `sidebar-queue.js` 展示。
- `version-panel.js` 管理字幕版本操作。`subtitle-browser.js` 每页展示 50 条，支持收藏和版本对比。仅在浏览区可见且启用跟随或循环时轮询播放位置，手动滚动可暂停跟随。
- `subtitle-editor.js` 管理校对草稿、未保存确认和焦点恢复。`subtitle-cues.js` 按可见范围渲染片段，保留完整列表的滚动高度。

修改选择逻辑时运行 [sidebar-state](../plugin/test/sidebar-state.test.js)、[sidebar-preflight](../plugin/test/sidebar-preflight.test.js) 和 [sidebar-refresh](../plugin/test/sidebar-refresh.test.js) 测试。真实 IINA 中的宿主消息、键盘焦点和轨道切换仍需单独验证。
