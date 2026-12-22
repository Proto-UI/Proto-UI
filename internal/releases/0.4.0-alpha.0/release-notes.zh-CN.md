# Proto UI 0.4.0-alpha.0

> 已准备，尚未发布。本页说明为 npm `next` 频道准备的 `0.4.0-alpha.0` 源码。

这个版本开启 0.4 系列。alpha 表示各版本之间的 API 仍可能变化。`latest` 仍为 0.3.0。

## 相对 0.3.0 的变化

- **Authoring API。** 新的 Prototype 使用 `@proto.ui/core/authoring`。同一份源码既能在 Web 适配器中运行，也能被编译器读取。0.3 API 继续保留。
- **官方组件库。** Base、Shadcn 和 Brutalist 开始迁移到 Authoring API，首批包括 Button、Toggle、Text、Label、Tabs、Switch 和 Collapsible。多数组件仍使用 0.3 API。
- **Base 的浮层、菜单和表单。** 修复了受控 `open` 与 `value` 的更新、组件卸载后仍在执行的工作，以及子菜单中的方向键。
- **Web 适配器。** Vue 2 与 Vue 3 适配器接受 `dir`。所有适配器都会转发原生控件、材质和用户偏好。
- **CLI。** 选项支持 `--flag=true` 与 `--flag=false`。`add` 写入 Vue 2 组件前会检查已安装的 Vue 版本。

## 包范围

公开包与 0.3.0 相同，共 47 个。编译器及其 GPUI、Flutter 目标、app 层、Duostrap 和 Liquid Glass 是工作区私有包，不随此版本安装。[包清单](package-bom.json) · [生命周期处置](lifecycle-dispositions.json)

## 发布后安装

```sh
npx @proto.ui/cli@0.4.0-alpha.0 init
npx @proto.ui/cli@0.4.0-alpha.0 add react shadcn-button
```
