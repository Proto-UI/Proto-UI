---
title: '原型的跨宿主避坑'
description: '同一份原型换一个宿主才暴露的问题：名字、受控值、更新时机、实例寿命和视图词汇，以及作者能做什么。'
---

同一份原型会被 Adapter 在运行时执行，也会被编译器翻译成宿主代码。下面这些问题都不是语义写错了：原型在一个宿主上工作正常，换一个宿主才暴露。它们来自把同一批组件放到 React、Vue 3、Vue 2.6、Web Components、GPUI、Flutter 和 Qt Quick 上的实际结果。

## 名字会撞上宿主

宿主的组件载体自己就有成员，而且每个宿主的都不一样。

### Props

| 宿主 | 被占用的名字 | 结果 |
| --- | --- | --- |
| React Adapter | `children`、`className`、`style` | Adapter 默认把它们留给宿主，原型收不到 |
| Vue Adapter | `class`、`style` | 同上 |
| React 与 Vue Adapter | 值是函数的 `onXxx` | 被当成事件回调，不进入 Props |
| Vue 编译目标 | `key`、`ref`、`class`、`style`、`is`、`slot` | 编译被拒绝，报 `host-name` |
| Web Components 编译目标 | `HTMLElement` 的任何成员，例如 `title`、`hidden`、`id`、`prefix` | 编译被拒绝，报 `host-name` |

给 Props 起名时避开宿主的属性名。一个输入真的就是宿主属性时，交给宿主处理，不要再声明成同名的 Props。

### 公开的状态和方法

Adapter 把它们收在 `getExposes()` 后面，所以不会和载体相撞。编译目标把它们直接放在句柄或组件上，这时宿主已有的成员就挡在前面：`activate` 是 Flutter `State` 的生命周期方法，`state`、`enabled`、`update` 属于每个 Qt `Item`，`focus`、`click`、`remove` 属于每个 HTML 元素。

已有的公开名不必因此改动，冲突由翻译层报告，命名规则统一之后会一起处理。新增公开名时先查一遍这几个宿主，能用领域里的词就不要用生命周期或通用的动词。

### 事件

React 使用 `onXxx` 回调，Vue 2 使用连字符写法，Web Components 发出的 `CustomEvent` 保留声明的事件名和大小写。可移植的事件名使用 camelCase，并避免两个名字在某个目标上被转换为同一个名字。在 Vue 2 中，`valueChange` 和 `value-change` 都会变成 `value-change`。

## 受控值要成组出现

一个受控值有三个部分：输入 `value`，初始值 `defaultValue`，变更请求 `valueChange`。Base 原型都按这个词干命名：`open` / `defaultOpen` / `openChange`，`checked` / `defaultChecked` / `checkedChange`。

翻译层要把这一组认成一个整体才能给出宿主的惯用写法：React 的受控 props，Vue 的 `v-model`，QML 里则是同一个属性。名字不成组，或者公开的实际值换了一个名字，翻译层就认不出来。

## 改了 State 不等于重新渲染

Props、State、Context 的变化不会隐式触发 render。外观随状态变化交给 Rule 与 Feedback；确实需要重新渲染 template 时，用 `run.update()` 表达。

渲染和提交归 Runtime 所有，每个宿主只报告自己这边提交完成。所以"在这个宿主上碰巧会刷新"不能当作依据：要更新就把意图写出来。

## 卸载不等于销毁

实例在 detached 期间保留 State、已解析的 Props 和回调登记，同一个实例可以多次挂载。不要假设组件一隐藏状态就会重置，也不要把属于实例的清理写在卸载里。

属于视图的资源按每次挂载释放：DOM 监听器、observer、定位会话。属于实例的状态和逻辑身份留到销毁。这条界线在每个宿主上对应的信号都不一样，见 [Adapter 指南](/zh-cn/build/adapter-guide/#2-实例和视图各由哪个宿主信号决定)。

## 视图不要依赖 Web

标签和 class token 是 Web 的词汇。非 DOM 宿主把标签映射成自己的部件，token 的含义由应用的主题给出。原型里依赖具体 DOM 结构、CSS 选择器或浏览器事件细节的部分，到 GPUI、Flutter 或 Qt 上不成立。

把外观写成 token 和 Rule，把交互写成语义事件（例如 `press.commit`）而不是原始的 DOM 事件。

## 差异修在翻译层

原型里出现"如果是 Vue"这样的分支时停下来。宿主之间的差异属于 Adapter 或能力层：在那里修，或者把它记成一项 omission。用原型层的特判盖住差异，会让下一个宿主再踩一次。

## 交付前换一个宿主验证

- 在官网 Demo 里切换 runtime，至少看一个拉模型的宿主和一个推模型的宿主，例如 React 和 Web Components。
- 复合原型验证 owner 的视图不在时 Context 作用域仍然保留。
- 受控和非受控两种用法各走一遍：owner 不接受请求时，界面保持原值。
- 源码进入 0.4 作者表面之后，用 `compile --target` 对每个目标编译一次，拒绝信息会直接指出撞名和尚未覆盖的构造。

逐项自检见[原型作者检查清单](/zh-cn/build/prototypes/checklist/)，这些坑在翻译层那一侧的样子见[构建总览](/zh-cn/build/#反复出现的五类坑)。
