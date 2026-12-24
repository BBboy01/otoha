# 操作互斥

主进程和侧栏共用 `operation-policy.js` 的纯函数 `operationCapabilities(state, continuing)`。它从现有任务和会话状态推导操作权限。侧栏据此禁用按钮，主进程收到消息时重新判断。

## 判断顺序

| 状态 | 对新操作的影响 |
| --- | --- |
| `jobActive`、`editorOpen`、`deletionOpen`、`associationOpen`、`importOpen` 任一为真 | 暂停所有受控操作，包括语言预检 |
| `job`、`generationJob`、`subtitleLoad` 任一的 `status` 为 `running` 或 `canceling` | 同上 |
| 只有 `loading`，且没有任务或会话占用 | 仅允许只读语言预检，避免自动加载字幕时漏掉首次检测 |
| 以上均不满足 | 允许生成、加载、校对、删除、关联、导入、切换显示、应用样式、导出、配置和预检，仍需通过各自的参数校验 |

`jobActive` 包括单个生成任务和批量队列。单个任务收到 helper 终态后仍可能在等待进程退出、加载字幕或清理取消标记。此时以任务占用状态为准。`cancel` 与 `cancelQueue` 单独处理。

## 会话与列表

保存校对、确认删除或关联、继续导入时，控制器可以传入对应的 `continuing`。只有该操作可忽略自己的占用标志，其他会话和忙碌状态仍然有效。会话 ID、当前媒体、文件路径和重复提交由各控制器校验。

`subtitleLibraryLoading` 只影响侧栏的候选和部分按钮，例如列表尚未返回时不能开始生成。字幕浏览也有独立的会话校验。两者都不占用上述操作。导出入口遵守互斥规则，导出本身没有独立的占用标志。

回归测试见 [operation-policy.test.js](../plugin/test/operation-policy.test.js)。修改策略时同时检查主进程能否拒绝冲突消息，以及侧栏能否在任务清理后恢复操作。
