# Proto UI 0.3.0-rc.1

Proto UI `0.3.0-rc.1` 是 0.3 发行线的首个候选版本。全部 47 个公开 `@proto.ui/*` package 以精确版本 `0.3.0-rc.1` 统一发布至 npm `next` dist-tag。

## 主要变化

- **47 个全局精确对齐的公开包**：包含 4 个 0.3 新增语义模块（`@proto.ui/module-axis-input`、`@proto.ui/module-control-label`、`@proto.ui/module-native-link`、`@proto.ui/module-table-structure`）与官方 Vue 2.6 Adapter（`@proto.ui/adapter-vue2`），与 Web Components、React、Vue 3 保持同版本对齐。
- **补齐 6 组 Base 搜索与菜单语义能力**：
  - Autocomplete 分组（`Group` / `Label` / `Separator`）、多行 `Textarea` 与补全目标协议（`#2030`）。
  - Combobox 多选、`Chips` / `Chip` / `ChipRemove` 与无障碍分组（`#2031`）。
  - Command 分组与受控 `activeValue`（`#2031`）。
  - Dropdown Menu、Menubar 与 Context Menu 的 `CheckboxItem`、`RadioGroup` / `RadioItem`、嵌套 `Sub` / `SubTrigger` / `SubContent` 及分组（`#2036`）。
- **四大家族视觉投影与 CLI 注册表**：补齐 Shadcn、Brutalist、Duostrap（由 `bootstrap-2-3-2` 全局更名）与 Liquid Glass 的对应视觉投影及 CLI 注册表条目（`#2037`）。
- **公开文档对齐**：快速开始、组件库页面与 README 已更新至 `0.3.0-rc.1`（`#2038`）。

## 范围与边界

- 公开 npm 包集合覆盖 0.3 承诺家族（Base、Shadcn、Brutalist、Lucide）、core/runtime/modules、四套 Web Adapter（WC、React、Vue 3、Vue 2）及 CLI。
- Duostrap（`@proto.ui/prototypes-duostrap`）、Liquid Glass（`@proto.ui/prototypes-liquid-glass`）与 0.4 新编译器继续作为私有工作区包开发，不纳入本次公开 BOM。
- 单个 spec entity 的生命周期状态（`active` / `draft`）独立于包发布；新增搜索与菜单扩展的原生浏览器及 AT 证据继续在 `#1095`、`#1100`、`#1161` 追踪。

## 安装方式

```sh
npx @proto.ui/cli@0.3.0-rc.1 init
npx @proto.ui/cli@0.3.0-rc.1 add react shadcn-button
```
