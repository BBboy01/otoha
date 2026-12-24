# UI 主题规范

`plugin/theme.css` 是侧栏、校对页、弹窗和插件设置页共用的设计变量入口。两个 HTML 页面必须先加载它，再加载各自的组件样式。新增样式资源同时加入 `scripts/plugin-files.txt`。

深浅色跟随系统。公共样式同时响应强制颜色和减少动态效果偏好。设置页的字幕样式预设只作用于字幕及其预览。

## 变量分层

所有变量使用 `--otoha-` 前缀。

| 类别     | 示例                                                       | 使用规则                                                     |
| -------- | ---------------------------------------------------------- | ------------------------------------------------------------ |
| 基础间距 | `--otoha-space-unit`、`--otoha-space-2`                    | 基础单位为 4px，尺度通过 `calc()` 派生；半级用于密集工具界面 |
| 语义间距 | `--otoha-sidebar-padding-inline`、`--otoha-dialog-padding` | 组件优先表达用途，再引用基础尺度                             |
| 文字     | `--otoha-font-size-body`、`--otoha-font-weight-heading`    | 字族、字号、字重、行高统一引用变量                           |
| 颜色     | `--otoha-color-surface`、`--otoha-color-text-secondary`    | 按表面、文字、边框、操作和状态命名，组件不直接使用色值       |
| 尺寸     | `--otoha-control-height`、`--otoha-icon-size`              | 高度、图标、弹窗宽度、编辑区尺寸按用途命名                   |
| 细节     | `--otoha-radius-control`、`--otoha-shadow-menu`            | 圆角、边框、焦点、阴影、层级和禁用透明度集中定义             |

不为每个选择器或每个数值创建独立变量。同一用途复用同一变量；即使当前数值相同，不同用途也不能强行绑定，例如图标大小与面板留白。

辅助说明、文件元信息和次要内容统一使用 `--otoha-color-text-secondary`，控件及中性状态边框统一使用 `--otoha-color-border-control`。成功反馈使用成功色标识和中性背景。普通弹窗复用公共遮罩，删除弹窗使用 `--otoha-color-backdrop-soft`。

## 组件使用

```css
.subtitle-actions {
  gap: var(--otoha-space-1-5);
}

#export-dialog {
  padding: var(--otoha-dialog-padding);
  border-radius: var(--otoha-radius-dialog);
  background: var(--otoha-color-surface);
}
```

设计值只能在 `theme.css` 中定义。组件可以引用或重映射已有变量，不写入新的尺寸、颜色、字号或阴影字面量。`0`、`auto`、`none`、`currentColor`、`transparent`、布局比例及 SVG 路径坐标不属于主题设计值。

设置页将 `--otoha-control-height` 映射到 `--otoha-control-height-roomy`。两个变量当前均为 32px，可分别调整。设置页通过 `--otoha-control-accent: auto` 保留系统强调色。改主题时同时检查强调色的默认、悬停、边框和前景状态。

`preferences-style.js` 根据规范化后的字幕偏好更新预览区的 `--otoha-subtitle-preview-*` 变量，包括缩放、颜色、背景不透明度和行数。运行时更新只作用于预览区。

## 兼容与断点

操作与标签间距引用 `--otoha-space-1`，行间距引用 `--otoha-space-2`，分区内边距引用 `--otoha-space-3`，侧栏顶部留白和分区间距引用 `--otoha-space-4`。新组件优先复用对应的语义变量。

媒体查询保留断点常量。侧栏按宽度 280px / 281px 切换布局，校对页在高度不超过 600px 时收紧布局，设置页在宽度不超过 390px 时调整布局。查询内的声明仍使用主题变量。

## 验证

在仓库根目录运行 `node --test plugin/test/theme-contract.test.js` 可检查两个页面的加载顺序、资源打包清单、变量引用完整性，以及组件样式中的尺寸和色值字面量。

修改基础变量后，检查深浅色、强制颜色、减少动态效果和各断点。覆盖首页、版本管理、字幕浏览、生成进度、导出、删除确认、校对、错误反馈及设置页预览，核对实际控件高度、间距、焦点和强调色。
