/** Native input spelling admission used before either module construction path. */
import type { InputBinding } from '../ir.ts';
import { unsupportedHostName } from './validate.ts';
const RESERVED = new Set(['key', 'ref', '__self', '__source', '__proto__']);
const VUE3_RES = new Set(
  'key ref ref_for ref_key class style is slot onVnodeBeforeMount onVnodeMounted onVnodeBeforeUpdate onVnodeUpdated onVnodeBeforeUnmount onVnodeUnmounted'.split(
    ' '
  )
);
export const VUE2_RES = new Set([
  'key',
  'ref',
  'slot',
  'slot-scope',
  'is',
  'class',
  'style',
  'handle',
  ...Object.getOwnPropertyNames(Object.prototype),
]);
export const vueProp = (name: string) =>
  name.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase());
export function validateReactProps(props: readonly InputBinding[]): Map<string, InputBinding> {
  for (const p of props)
    if (RESERVED.has(p.name))
      unsupportedHostName('react', p.name, p.source, 'Reserved React prop name.', [p.id]);
  return new Map(props.map((p) => [p.name, p]));
}
export function validateVueProps(
  props: readonly InputBinding[],
  target: 'vue2' | 'vue3'
): Map<string, InputBinding> {
  const isVue3 = target === 'vue3';
  const reserved = isVue3 ? VUE3_RES : VUE2_RES;
  const propBySpelling = new Map<string, InputBinding>();
  for (const p of props) {
    const camel = vueProp(p.name);
    if (vueProp(camel) !== camel)
      unsupportedHostName(target, p.name, p.source, 'Vue normalizes this prop name again.', [p.id]);
    if (
      (isVue3 && p.name.startsWith('$')) ||
      (!isVue3 && /^[$_]/.test(camel)) ||
      reserved.has(p.name) ||
      reserved.has(camel)
    ) {
      unsupportedHostName(
        target,
        p.name,
        p.source,
        `${target} reserves prop ${JSON.stringify(p.name)}.`,
        [p.id]
      );
    }
    propBySpelling.set(camel, p);
  }
  return propBySpelling;
}
