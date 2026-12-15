/** Native input spelling admission used before either module construction path. */
import type { ComponentBody, InputBinding } from '../ir.ts';
import type { BodyAnalysis } from '../middle.ts';
import type { VueApi } from '../hosts/vue.ts';
import { checkSignalEventCollisions } from '../emit/ts-common.ts';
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
function reservedInput(
  name: string,
  projections: ComponentBody['projections'],
  { reservedProps }: BodyAnalysis
) {
  return (
    (name === 'appearance' && projections.length > 0) || reservedProps.some((prop) => prop === name)
  );
}
export function validateReactProps(
  { props, signals, projections }: ComponentBody,
  analysis: BodyAnalysis
): void {
  for (const p of props)
    if (RESERVED.has(p.name) || reservedInput(p.name, projections, analysis))
      unsupportedHostName('react', p.name, p.source, 'Reserved React prop name.', [p.id]);
  checkSignalEventCollisions('react', signals, new Map(props.map((p) => [p.name, p])));
}
export function validateVueProps(
  { props, signals, projections }: ComponentBody,
  analysis: BodyAnalysis,
  { target, composition: isVue3 }: VueApi
): Map<string, InputBinding> {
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
      reserved.has(camel) ||
      reservedInput(camel, projections, analysis)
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
  if (isVue3) checkSignalEventCollisions(target, signals, propBySpelling, vueProp);
  return propBySpelling;
}
