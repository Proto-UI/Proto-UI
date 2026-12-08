/** Declarative Capability Registry across all 21 capabilities and 6 Tier-1 targets. */
import type { CapabilityKind, CapabilityUse, ProtoTarget, SvgTag, ValueType } from './ir.ts';

export type CapabilityInputKind = 'bool' | 'number' | 'text' | 'text-list' | 'optional-text' | 'tokens';
export type PreferenceKey = 'preference.reducedMotion' | 'preference.reducedTransparency' | 'preference.contrast' | 'preference.forcedColors';
export const PREFERENCE_KEYS: readonly PreferenceKey[] = ['preference.reducedMotion', 'preference.reducedTransparency', 'preference.contrast', 'preference.forcedColors'];

export interface CapabilityTargetBinding {
  reservedProps?: readonly string[];
  needsSyncRecord?: boolean;
}

export interface CapabilitySpec {
  kind: CapabilityKind;
  category: 'presentation' | 'native' | 'trait' | 'anatomy' | 'rule';
  singleton: boolean;
  modes?: readonly string[];
  inputs: Readonly<Record<string, CapabilityInputKind>>;
  required?: readonly string[];
  policies?: Readonly<Record<string, readonly string[]>>;
  callbackKey?: string;
  targets: Partial<Record<ProtoTarget, CapabilityTargetBinding>>;
}

const INPUT_KINDS: Record<string, CapabilityInputKind> = { b: 'bool', n: 'number', t: 'text', l: 'text-list', o: 'optional-text', k: 'tokens' };
const CATEGORIES: Record<string, CapabilitySpec['category']> = { p: 'presentation', n: 'native', t: 'trait', a: 'anatomy', r: 'rule' };
// Columns: kind | cat | inputs | required | modes | policies | callback | web(sync[:reserved]) | reactWcReserved
const CAPABILITY_ROWS = `
overlay|p|open:b,portal:b,container:t|open|||||
positioning|p|x:n,y:n,sideOffset:n,alignOffset:n,avoidCollisions:b,collisionPadding:n|||placement:top/right/bottom/left;align:start/center/end;strategy:fixed/absolute|onSample||
boundary|p|closeOnEscape:b,closeOnOutsidePress:b,closeOnFocusOutside:b||||onDismiss||
focusScope|p|trap:b,loop:b|||entry:first/container/manual;restore:trigger/previous/none|||
geometry|p|revision:n,request:n|revision|exact/at-least||onSample||
axis|p|reverse:b,disabled:b||horizontal/vertical/both||onSample||
scroll|p|preserveAnchor:b,position:n||vertical/horizontal||onSample||
window|p|keys:l,itemExtent:n,overscan:n,limit:n|keys,itemExtent|||onSample||renderItem
presence|p|present:b,duration:n|present|transition/immediate||onSample||
material|p|||||onSample|:preferenceSource,materialProvider|
text-control|n|value:o,defaultValue:t,disabled:b,readOnly:b,placeholder:t,maxLength:n,name:t||single/multiline||onEdit||
image-view|n|src:t,alt:t,decorative:b,fit:t||||onStatus||
file-picker|n|accept:t,multiple:b,disabled:b||||onSelection||
focus|t|disabled:b|||||1|
accessible|t|name:t,pressed:b,disabled:b||||activate||
trigger|t||||||:puiTriggerParent|
control-label|t|||||activate|:instanceAssociations|
preferences|t||||||:preferenceSource|
anatomy|a||||||1|
style-rule|r|when:b,style:k|when,style|||||
material-rule|r|when:b|when|||||
`.trim().split('\n');

export const CAPABILITY_REGISTRY: Readonly<Record<CapabilityKind, CapabilitySpec>> = Object.freeze(
  Object.fromEntries(CAPABILITY_ROWS.map((row) => {
    const [kind, catCode, inputSpec, reqSpec, modeSpec, policySpec, callbackKey, webSpec, reactWcReserved] = row.split('|');
    const targets: Partial<Record<ProtoTarget, CapabilityTargetBinding>> = {};
    if (webSpec || reactWcReserved) {
      const [syncFlag, reserved] = webSpec.split(':');
      const web: CapabilityTargetBinding = { ...(syncFlag ? { needsSyncRecord: true } : {}), ...(reserved ? { reservedProps: reserved.split(',') } : {}) };
      const reactWc = reactWcReserved ? { ...web, reservedProps: reactWcReserved.split(',') } : web;
      targets.react = reactWc; targets.vue3 = web; targets.vue2 = web; targets['web-components'] = reactWc;
    }
    const inputs = Object.fromEntries(inputSpec ? inputSpec.split(',').map((entry) => { const [name, code] = entry.split(':'); return [name!, INPUT_KINDS[code!]!]; }) : []);
    const policies = policySpec ? Object.fromEntries(policySpec.split(';').map((entry) => { const [name, vals] = entry.split(':'); return [name!, vals!.split('/')]; })) : undefined;
    return [kind!, {
      kind: kind as CapabilityKind, category: CATEGORIES[catCode!]!, singleton: catCode !== 'r' && catCode !== 'a', inputs,
      ...(reqSpec ? { required: reqSpec.split(',') } : {}), ...(modeSpec ? { modes: modeSpec.split('/') } : {}),
      ...(policies ? { policies } : {}), ...(callbackKey ? { callbackKey } : {}), targets,
    }];
  })) as unknown as Record<CapabilityKind, CapabilitySpec>,
);

export const capabilityTag = (use: CapabilityUse): 'input' | 'textarea' | 'img' | undefined =>
  use.kind === 'image-view' ? 'img' : use.kind === 'text-control' ? (use.mode === 'multiline' ? 'textarea' : 'input') : use.kind === 'file-picker' ? 'input' : undefined;

export function capabilityActionIds(cap: CapabilityUse): string[] {
  const out = cap.callback ? [cap.callback] : [];
  if (typeof cap.meta?.publish === 'string') out.push(cap.meta.publish);
  if (Array.isArray(cap.meta?.subscriptions)) {
    for (const sub of cap.meta.subscriptions) if (typeof (sub as { fn?: unknown })?.fn === 'string') out.push((sub as { fn: string }).fn);
  }
  return out;
}

export const capabilityReservedProps = (caps: readonly CapabilityUse[], target: ProtoTarget): string[] =>
  [...new Set(caps.flatMap((cap) => CAPABILITY_REGISTRY[cap.kind].targets[target]?.reservedProps ?? []))];

export const SVG_REQUIRED: Readonly<Record<SvgTag, readonly string[]>> = {
  svg: ['viewBox'], g: [], path: ['d'], circle: ['cx', 'cy', 'r'], rect: ['width', 'height'],
  line: ['x1', 'y1', 'x2', 'y2'], polyline: ['points'], ellipse: ['cx', 'cy', 'rx', 'ry'], polygon: ['points'],
};

const SVG_PAINT = new Set(['fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'fillRule', 'clipRule', 'opacity', 'transform']);
export const isSvgTag = (tag: string): tag is SvgTag => Object.hasOwn(SVG_REQUIRED, tag);

export function isSvgAttribute(tag: SvgTag, name: string, type: ValueType): boolean {
  const allowed = SVG_PAINT.has(name) || SVG_REQUIRED[tag].includes(name)
    || (tag === 'svg' && ['width', 'height', 'aria-hidden'].includes(name))
    || (tag === 'rect' && ['x', 'y', 'rx', 'ry'].includes(name));
  if (!allowed) return false;
  if (['viewBox', 'd', 'points', 'transform'].includes(name)) return type === 'text';
  if (tag === 'ellipse' && SVG_REQUIRED[tag].includes(name)) return type === 'number';
  return type === 'text' || type === 'number';
}

export const svgAttributeName = (name: string): string => (name === 'viewBox' ? name : name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`));
