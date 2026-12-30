import { defineHook, type DefHandle, type Prototype } from '@proto.ui/core';

/**
 * The Base field, form, OTP, number-field, radio-group and checkbox-group hooks still
 * hand out Core state, Context and module handles. An Authoring prototype cannot read
 * those handles, so the rules and subscriptions that depend on them are declared by one
 * Core hook on the same instance, next to the Authoring declarations.
 */
export const useBaseVisual = defineHook<any, any, {}, (def: DefHandle<any, any>) => void>({
  name: 'liquid-glass-base-visual',
  setup: (def, paint) => paint(def),
});

/**
 * A 0.3 Base hook cannot take part in Authoring module probing. Keep the Authoring
 * prototype object and add the modules the Base hook declares, so the Adapter still
 * recognizes it.
 */
export function projectBase<P extends object, E>(
  prototype: Prototype,
  modules?: Prototype['modules']
): Prototype<P, E> {
  if (modules?.length) prototype.modules = [...new Set([...(prototype.modules ?? []), ...modules])];
  return prototype as Prototype<P, E>;
}
