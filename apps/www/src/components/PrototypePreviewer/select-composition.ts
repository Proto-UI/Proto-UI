import type { DemoChild, DemoNode } from './demo-types';

// These are the explicitly verified compositions, not guesses based on prototype.name.
// Shadcn's legacy Select retains its own Surface and is not the five-piece Web group.
const lean = ['root', 'trigger', 'value', 'content', 'item'] as const;
const full = [...lean, 'surface', 'viewport', 'group', 'label', 'separator', 'item-text'];
const shadcnWebOwner = 'shadcn-select-web-';
const shadcnValueId = 'shadcn-select-value';
const groups: Readonly<Record<string, readonly string[]>> = {
  'brutalist-select-': lean,
  'duostrap-select-': full,
  'liquid-glass-select-': full,
  [shadcnWebOwner]: lean,
};

type SelectPart = { owner: string; role: string };
type ProtoNode = Extract<DemoNode, { kind: 'proto' }>;

// The Web shape reuses the existing Value producer and Adapter loader. A
// canonical Value is only compiled under its explicit Web root; the legacy
// root remains Adapter, and framework ID-wide bindings cannot mix the two.
function memberId(owner: string, role: string): string {
  return owner === shadcnWebOwner && role === 'value' ? shadcnValueId : owner + role;
}

export function selectPart(id: string): SelectPart | undefined {
  if (id === shadcnValueId) return { owner: shadcnWebOwner, role: 'value' };
  const match =
    /^((?:base|brutalist|duostrap|liquid-glass|shadcn)-select-(?:web-)?)([a-z][a-z-]*)$/.exec(id);
  return match ? { owner: match[1]!, role: match[2]! } : undefined;
}

/** Select's Field and Command bridges belong to their existing Adapter owner. */
export function selectLegacyBoundary(id: string): boolean {
  return /^(?:base|brutalist|duostrap|liquid-glass|shadcn)-(?:field-root|form-field|fieldset-root|fieldset-rows|field-select-trigger|command-root|command-input-wrapper|command-dialog-root)$/.test(
    id
  );
}

/** The nearest concrete root must own a complete checked family, not just a few native parts. */
export function completeSelectGroup(root: ProtoNode, available: (id: string) => boolean): boolean {
  const part = selectPart(root.prototypeId);
  if (!part || part.role !== 'root') return false;
  const owner = part.owner;
  const members = groups[owner];
  if (!members?.every((role) => available(memberId(owner, role)))) return false;
  const framed = members.includes('surface');
  const counts = new Map<string, number>();
  const count = (role: string) => counts.get(role) ?? 0;
  const parentFor = (role: string, parent: string) => {
    switch (role) {
      case 'trigger':
      case 'content':
        return parent === 'root';
      case 'value':
        return parent === 'trigger';
      case 'surface':
        return parent === 'content';
      case 'viewport':
        return parent === 'surface';
      case 'group':
        return parent === 'viewport';
      case 'label':
        return parent === 'group';
      case 'separator':
        return parent === 'viewport' || parent === 'group';
      case 'item':
        return framed ? parent === 'viewport' || parent === 'group' : parent === 'content';
      case 'item-text':
        return parent === 'item';
      default:
        return false;
    }
  };
  function visit(child: DemoChild, parent: string): boolean {
    if (typeof child === 'string' || child.kind === 'text') return true;
    if (child.kind === 'box') {
      // The topology of an open slot is not part of this verified composition.
      return (
        !child.dynamicChildren && (child.children?.every((node) => visit(node, parent)) ?? true)
      );
    }
    const other = selectPart(child.prototypeId);
    if (!other) return false;
    // A nested root at the root's own slot starts a separate group. Its parts
    // cannot supply any missing role here, nor nest a command under a trigger/item.
    if (other.role === 'root') return parent === 'root';
    if (
      other.owner !== owner ||
      !members.includes(other.role) ||
      child.prototypeId !== memberId(owner, other.role) ||
      !parentFor(other.role, parent)
    )
      return false;
    counts.set(other.role, count(other.role) + 1);
    const beforeText = count('item-text');
    if (child.children?.some((node) => !visit(node, other.role))) return false;
    return !framed || other.role !== 'item' || count('item-text') === beforeText + 1;
  }
  if (!root.children?.every((child) => visit(child, 'root'))) return false;
  return (
    ['trigger', 'value', 'content', ...(framed ? ['surface', 'viewport'] : [])].every(
      (role) => count(role) === 1
    ) && count('item') > 0
  );
}

/** Framework plans bind by id, so one invalid instance blocks that entire family for this render. */
export function selectAdapterIds(
  root: DemoChild | undefined,
  ids: readonly string[],
  available: (id: string) => boolean,
  trigger: (id: string) => boolean
): Set<string> {
  const admitted = new Set<string>();
  const rejected = new Set<string>();
  const requested = new Set(ids);
  const reject = (owner?: string) => {
    if (owner) rejected.add(owner);
  };
  function visit(
    node: DemoChild,
    owner?: string,
    legacy = false,
    parentTrigger = false,
    dynamic = false
  ) {
    if (typeof node === 'string' || node.kind === 'text') return;
    if (node.kind === 'box') {
      if (node.dynamicChildren) {
        reject(owner);
        for (const id of node.dynamicChildren.prototypeIds) reject(selectPart(id)?.owner);
        dynamic = true;
      }
    } else {
      const id = node.prototypeId;
      const part = selectPart(id);
      // A caller cannot bind only a subset of the concrete authored group.
      if (part && !requested.has(id)) reject(part.owner);
      if (selectLegacyBoundary(id)) {
        legacy = true;
        reject(owner);
      }
      if (part?.role === 'root') {
        owner = part.owner;
        if (legacy || parentTrigger || dynamic || !completeSelectGroup(node, available))
          reject(owner);
        else admitted.add(owner);
      } else if (part && (part.owner !== owner || !available(id))) {
        reject(owner);
        reject(part.owner);
      }
      parentTrigger = trigger(id);
    }
    for (const child of node.children ?? []) visit(child, owner, legacy, parentTrigger, dynamic);
  }
  if (root) visit(root);
  return new Set(
    ids.filter((id) => {
      const part = selectPart(id);
      return part && (!admitted.has(part.owner) || rejected.has(part.owner));
    })
  );
}
