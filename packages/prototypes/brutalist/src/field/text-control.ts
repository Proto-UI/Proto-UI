import type { Prototype } from '@proto.ui/core';

// 旧 Base hook 负责输入行为，Authoring 的模块探测看不到它声明的 text-control。
// 保留原型对象身份，让 Adapter 仍能找到注册的 Authoring 安装函数。
export function projectTextControl<P extends object, E>(
  prototype: Prototype,
  modules: Prototype['modules']
): Prototype<P, E> {
  prototype.modules = modules;
  return prototype as Prototype<P, E>;
}
