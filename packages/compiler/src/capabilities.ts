/** Declarative Capability Registry across all 21 capabilities and 6 Tier-1 targets. */
import type { CapabilityKind, CapabilityUse, ProtoTarget, SvgTag, ValueType } from './ir.ts';

export type CapabilityInputKind =
  | 'bool'
  | 'number'
  | 'text'
  | 'text-list'
  | 'optional-text'
  | 'tokens';
export type PreferenceKey =
  | 'preference.reducedMotion'
  | 'preference.reducedTransparency'
  | 'preference.contrast'
  | 'preference.forcedColors';
export const PREFERENCE_KEYS: readonly PreferenceKey[] = [
  'preference.reducedMotion',
  'preference.reducedTransparency',
  'preference.contrast',
  'preference.forcedColors',
];

export interface CapabilityTargetBinding {
  supportModule?: string;
  hook?: string;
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

const INPUT_KINDS: Record<string, CapabilityInputKind> = {
  b: 'bool',
  n: 'number',
  t: 'text',
  l: 'text-list',
  o: 'optional-text',
  k: 'tokens',
};
const CATEGORIES: Record<string, CapabilitySpec['category']> = {
  p: 'presentation',
  n: 'native',
  t: 'trait',
  a: 'anatomy',
  r: 'rule',
};
const SUPPORT = '@proto.ui/compiler/support/';

// Columns: kind | cat | inputs | required | modes | policies | callback | web(mod:hook[:sync][:reserved]) | gpui | flutter | reactWcReserved
const CAPABILITY_ROWS = `
overlay|p|open:b,portal:b,container:t|open||||overlay:createOverlayController|overlay|OverlayPortal|
positioning|p|x:n,y:n,sideOffset:n,alignOffset:n,avoidCollisions:b,collisionPadding:n|||placement:top/right/bottom/left;align:start/center/end;strategy:fixed/absolute|onSample|overlay:createPositioningController|positioning|CompositedTransformFollower|
boundary|p|closeOnEscape:b,closeOnOutsidePress:b,closeOnFocusOutside:b||||onDismiss|overlay:createBoundaryController|boundary|TapRegion|
focusScope|p|trap:b,loop:b|||entry:first/container/manual;restore:trigger/previous/none||overlay:createFocusScopeController|focus_scope|FocusScope|
geometry|p|revision:n,request:n|revision|exact/at-least||onSample|view-geometry:createGeometryObserver||LayoutBuilder|
axis|p|reverse:b,disabled:b||horizontal/vertical/both||onSample|axis-gesture:createAxisController||GestureDetector|
scroll|p|preserveAnchor:b,position:n||vertical/horizontal||onSample|viewport:createScrollController||ScrollController|
window|p|keys:l,itemExtent:n,overscan:n,limit:n|keys,itemExtent|||onSample|viewport:createWindowController||ListView.builder|renderItem
presence|p|present:b,duration:n|present|transition/immediate||onSample|structural-presence:createPresenceController||AnimatedSwitcher|
material|p|||||onSample|material:createMaterialController::preferenceSource,materialProvider|material|BackdropFilter|
text-control|n|value:o,defaultValue:t,disabled:b,readOnly:b,placeholder:t,maxLength:n,name:t||single/multiline||onEdit|native-controls:bindTextControl||TextField|
image-view|n|src:t,alt:t,decorative:b,fit:t||||onStatus|native-controls:bindImageView||Image|
file-picker|n|accept:t,multiple:b,disabled:b||||onSelection|native-controls:bindFilePicker|||
focus|t|disabled:b|||||traits:bindFocusable:1|focusable|Focus|
accessible|t|name:t,pressed:b,disabled:b||||activate|traits:bindAccessible|accessible|Semantics|
trigger|t||||||traits:bindTrigger::puiTriggerParent|trigger||
control-label|t|||||activate|control-label:bindControlLabel::instanceAssociations|||
preferences|t||||||preferences:bindPreferences::preferenceSource||MediaQuery|
anatomy|a||||||anatomy:bindAnatomy:1|anatomy|InheritedWidget|
style-rule|r|when:b,style:k|when,style|||||||
material-rule|r|when:b|when|||||||
`
  .trim()
  .split('\n');

export const CAPABILITY_REGISTRY: Readonly<Record<CapabilityKind, CapabilitySpec>> = Object.freeze(
  Object.fromEntries(
    CAPABILITY_ROWS.map((row) => {
      const [
        kind,
        catCode,
        inputSpec,
        reqSpec,
        modeSpec,
        policySpec,
        callbackKey,
        webSpec,
        gpuiHook,
        flutterHook,
        reactWcReserved,
      ] = row.split('|');
      const targets: Partial<Record<ProtoTarget, CapabilityTargetBinding>> = {};
      if (webSpec) {
        const [mod, hook, syncFlag, reserved] = webSpec.split(':');
        const web: CapabilityTargetBinding = {
          supportModule: `${SUPPORT}${mod}`,
          hook,
          ...(syncFlag ? { needsSyncRecord: true } : {}),
          ...(reserved ? { reservedProps: reserved.split(',') } : {}),
        };
        const reactWc = reactWcReserved
          ? { ...web, reservedProps: reactWcReserved.split(',') }
          : web;
        targets.react = reactWc;
        targets.vue3 = web;
        targets.vue2 = web;
        targets['web-components'] = reactWc;
      }
      if (gpuiHook) targets.gpui = { hook: gpuiHook };
      if (flutterHook) targets.flutter = { hook: flutterHook };
      const inputs = Object.fromEntries(
        inputSpec
          ? inputSpec.split(',').map((entry) => {
              const [name, code] = entry.split(':');
              return [name!, INPUT_KINDS[code!]!];
            })
          : []
      );
      const policies = policySpec
        ? Object.fromEntries(
            policySpec.split(';').map((entry) => {
              const [name, vals] = entry.split(':');
              return [name!, vals!.split('/')];
            })
          )
        : undefined;
      return [
        kind!,
        {
          kind: kind as CapabilityKind,
          category: CATEGORIES[catCode!]!,
          singleton: catCode !== 'r' && catCode !== 'a',
          inputs,
          ...(reqSpec ? { required: reqSpec.split(',') } : {}),
          ...(modeSpec ? { modes: modeSpec.split('/') } : {}),
          ...(policies ? { policies } : {}),
          ...(callbackKey ? { callbackKey } : {}),
          targets,
        },
      ];
    })
  ) as unknown as Record<CapabilityKind, CapabilitySpec>
);

export const CAPABILITY_KINDS = Object.keys(CAPABILITY_REGISTRY) as readonly CapabilityKind[];
export const getCapabilitySpec = (kind: CapabilityKind): CapabilitySpec =>
  CAPABILITY_REGISTRY[kind];

export const capabilityTag = (use: CapabilityUse): 'input' | 'textarea' | 'img' | undefined =>
  use.kind === 'image-view'
    ? 'img'
    : use.kind === 'text-control'
      ? use.mode === 'multiline'
        ? 'textarea'
        : 'input'
      : use.kind === 'file-picker'
        ? 'input'
        : undefined;

export function capabilityActionIds(cap: CapabilityUse): string[] {
  const out = cap.callback ? [cap.callback] : [];
  if (typeof cap.meta?.publish === 'string') out.push(cap.meta.publish);
  if (Array.isArray(cap.meta?.subscriptions)) {
    for (const sub of cap.meta.subscriptions)
      if (typeof (sub as { fn?: unknown })?.fn === 'string') out.push((sub as { fn: string }).fn);
  }
  return out;
}

export const capabilityReadIds = (cap: CapabilityUse): string[] =>
  cap.inputs.map((input) => input.fn);

export function capabilitySupportImports(caps: readonly CapabilityUse[], target: ProtoTarget) {
  const seen = new Set<string>();
  const out: { module: string; hook: string; kind: CapabilityKind }[] = [];
  for (const cap of caps) {
    const binding = CAPABILITY_REGISTRY[cap.kind].targets[target];
    if (!binding?.supportModule || !binding.hook) continue;
    const key = `${binding.supportModule}\0${binding.hook}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ module: binding.supportModule, hook: binding.hook, kind: cap.kind });
    }
  }
  return out;
}

export const capabilityReservedProps = (
  caps: readonly CapabilityUse[],
  target: ProtoTarget
): string[] => [
  ...new Set(
    caps.flatMap((cap) => CAPABILITY_REGISTRY[cap.kind].targets[target]?.reservedProps ?? [])
  ),
];

export const SVG_REQUIRED: Readonly<Record<SvgTag, readonly string[]>> = {
  svg: ['viewBox'],
  g: [],
  path: ['d'],
  circle: ['cx', 'cy', 'r'],
  rect: ['width', 'height'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  polygon: ['points'],
};

const SVG_PAINT = new Set([
  'fill',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'fillRule',
  'clipRule',
  'opacity',
  'transform',
]);
export const isSvgTag = (tag: string): tag is SvgTag => Object.hasOwn(SVG_REQUIRED, tag);

export function isSvgAttribute(tag: SvgTag, name: string, type: ValueType): boolean {
  const allowed =
    SVG_PAINT.has(name) ||
    SVG_REQUIRED[tag].includes(name) ||
    (tag === 'svg' && ['width', 'height', 'aria-hidden'].includes(name)) ||
    (tag === 'rect' && ['x', 'y', 'rx', 'ry'].includes(name));
  if (!allowed) return false;
  if (['viewBox', 'd', 'points', 'transform'].includes(name)) return type === 'text';
  if (tag === 'ellipse' && SVG_REQUIRED[tag].includes(name)) return type === 'number';
  return type === 'text' || type === 'number';
}

export const svgAttributeName = (name: string): string =>
  name === 'viewBox' ? name : name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
