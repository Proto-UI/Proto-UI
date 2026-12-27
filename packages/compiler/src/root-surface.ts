/** Compiler-side admission and target-profile resolution for explicit Root Surface contracts. */
import {
  isNeutralRootSurfaceLayoutToken,
  rootSurfaceIssue,
  type RootSurfaceContract,
  type RootSurfaceLayoutToken,
  type RootSurfaceResolution,
  type RootSurfaceTarget,
} from '@proto.ui/core/internal';
import { TARGET_DESCRIPTIONS, type TargetDescription } from './target-description.ts';
import type { CapabilityKind } from './capabilities.ts';
import type {
  CapabilityUse,
  ComponentBody,
  EventConnection,
  ProtoTarget,
  ResolvedRootSurfaceIR,
  RootSurfaceIR,
} from './ir.ts';

const NON_NEUTRAL_CAPABILITIES: ReadonlySet<CapabilityKind> = new Set([
  'accessible',
  'control-label',
  'style-rule',
  'material-rule',
  'material',
  'focus',
  'focusRoving',
  'focusEntry',
  'trigger',
  'overlay',
  'positioning',
  'boundary',
  'presence',
  'geometry',
  'scroll',
  'window',
  'axis',
  'hitParticipation',
  'motion',
  'text-control',
  'image-view',
  'file-picker',
]);

const DOM_TAG_LAYOUT: Readonly<Record<string, RootSurfaceLayoutToken>> = Object.freeze({
  div: 'block',
  section: 'block',
  main: 'block',
  nav: 'block',
  article: 'block',
  aside: 'block',
  header: 'block',
  footer: 'block',
  form: 'block',
  table: 'table',
  caption: 'table-caption',
  ul: 'block',
  ol: 'block',
  span: 'inline',
  i: 'inline',
  label: 'inline',
  a: 'inline',
  button: 'inline-block',
  input: 'inline-block',
  textarea: 'inline-block',
  img: 'inline-block',
  select: 'inline-block',
  tr: 'table-row',
  tbody: 'table-row-group',
  thead: 'table-row-group',
  tfoot: 'table-row-group',
  td: 'table-cell',
  th: 'table-cell',
  li: 'list-item',
  option: 'block',
});

const NATIVE_TAG_LAYOUT: Readonly<Record<string, RootSurfaceLayoutToken>> = Object.freeze({
  div: 'box',
  section: 'box',
  main: 'box',
  nav: 'box',
  article: 'box',
  aside: 'box',
  header: 'box',
  footer: 'box',
  form: 'box',
  table: 'box',
  ul: 'box',
  ol: 'box',
  span: 'box',
  i: 'box',
  label: 'box',
  a: 'box',
  button: 'box',
  input: 'box',
  textarea: 'box',
  img: 'box',
  select: 'box',
  tr: 'row',
  tbody: 'box',
  thead: 'box',
  tfoot: 'box',
  td: 'cell',
  th: 'cell',
  li: 'item',
  option: 'option',
});

const isDomTarget = (target: ProtoTarget): boolean =>
  target === 'react' || target === 'vue3' || target === 'vue2' || target === 'web-components';

function profileTagLayout(target: ProtoTarget, tag: string): RootSurfaceLayoutToken | undefined {
  return (isDomTarget(target) ? DOM_TAG_LAYOUT : NATIVE_TAG_LAYOUT)[tag];
}

export function rootSurfaceContractOf(ir: RootSurfaceIR): RootSurfaceContract {
  return {
    resolution: ir.resolution,
    layout: ir.layout,
    ...(ir.contentModel === undefined ? {} : { contentModel: ir.contentModel }),
  };
}

/** Strip IR source metadata and validate the portable contract again at the admission boundary. */
export function rootSurfaceIssueOf(ir: RootSurfaceIR): string | undefined {
  return rootSurfaceIssue(rootSurfaceContractOf(ir));
}

/** Root responsibilities are derived from capabilities, never from TemplateChildren shape. */
function rootSurfaceIsNonNeutral(
  body: Pick<ComponentBody, 'capabilities' | 'connections'>
): boolean {
  return (
    body.capabilities.some((use) => NON_NEUTRAL_CAPABILITIES.has(use.kind)) ||
    Boolean(body.connections?.some((connection) => connection.scope !== 'global'))
  );
}

/**
 * Enforce the contract's layout policy against the root capabilities. This never chooses
 * or replaces a Root Surface; it only rejects an inconsistent authored declaration.
 */
export function rootSurfaceCapabilityIssue(
  body: Pick<ComponentBody, 'capabilities' | 'connections' | 'rootSurface'>
): string | undefined {
  const ir = body.rootSurface;
  if (!ir) return 'Standalone components require explicit rootSurface metadata.';
  const issue = rootSurfaceIssueOf(ir);
  if (issue) return issue;
  const contract = rootSurfaceContractOf(ir);
  const nonNeutral = rootSurfaceIsNonNeutral(body);
  if (!nonNeutral) return undefined;

  if (contract.layout.kind === 'neutral')
    return 'A non-neutral Root Surface must declare an explicit non-neutral layout/tag policy.';

  for (const [target, token] of Object.entries(contract.layout.targets)) {
    if (isNeutralRootSurfaceLayoutToken(target as RootSurfaceTarget, token))
      return `Root Surface layout for ${target} cannot use the neutral default ${JSON.stringify(token)} when the surface carries root responsibilities.`;
  }
  if (contract.contentModel !== undefined) {
    for (const token of Object.values(contract.layout.targets)) {
      if (
        isNeutralRootSurfaceLayoutToken('react', token) ||
        isNeutralRootSurfaceLayoutToken('gpui', token)
      )
        return 'A content-model Root Surface cannot use a neutral layout default.';
    }
  }
  return undefined;
}

/**
 * Resolve one explicit contract through a target profile. The returned resolution is
 * exactly one of host/materialized/declared(tag); no member is transparent or inferred
 * from the template. A missing faithful layout mapping fails closed with a diagnostic.
 */
export function resolveRootSurface(
  contract: RootSurfaceContract,
  target: ProtoTarget
): ResolvedRootSurfaceIR | string {
  const issue = rootSurfaceIssue(contract);
  if (issue) return issue;

  const layout: RootSurfaceLayoutToken | undefined =
    contract.layout.kind === 'neutral'
      ? isDomTarget(target)
        ? 'contents'
        : 'boxless'
      : (contract.layout.targets[target] ??
        (contract.resolution.kind === 'declared'
          ? profileTagLayout(target, contract.resolution.tag)
          : undefined));

  if (layout === undefined)
    return `Root Surface for ${target} has no explicit layout mapping for its contract.`;

  const resolution: RootSurfaceResolution = contract.resolution;
  const boundary = TARGET_DESCRIPTIONS[target].componentElement;
  const separateShell = boundary?.innerSurface === 'light-dom' && resolution.kind !== 'host';
  return {
    owner: 'root-surface',
    resolution,
    layout,
    layoutKind: contract.layout.kind,
    shell: separateShell ? 'separate' : 'same',
    splitSurface: separateShell,
  };
}

/** Only an explicit host resolution can embody the target's own component element. */
export function rootSurfaceIsComponentElement(
  root: ResolvedRootSurfaceIR,
  target: TargetDescription
): boolean {
  return target.componentElement?.kind === 'custom-element' && root.resolution.kind === 'host';
}

export type RootSurfaceCarrierKind = 'element' | 'native-control';

/** The carrier kind used to admit capabilities against an explicitly resolved surface. */
export function rootSurfaceCarrierKind(root: ResolvedRootSurfaceIR): RootSurfaceCarrierKind {
  // A host resolution is an embodied host carrier, not a template slot.
  // Keep capability admission independent of the authored template's outer node.
  if (root.resolution.kind === 'host') return 'element';
  // A declared button remains a drawable element surface; unlike an editor,
  // its tag alone does not install a host-owned native control capability.
  if (
    root.resolution.kind === 'declared' &&
    new Set(['input', 'textarea', 'select', 'option']).has(root.resolution.tag)
  )
    return 'native-control';
  return 'element';
}

export function rootSurfaceUse(
  capabilities: readonly CapabilityUse[],
  connections?: readonly EventConnection[]
): Pick<ComponentBody, 'capabilities' | 'connections'> {
  return { capabilities, ...(connections === undefined ? {} : { connections }) };
}
