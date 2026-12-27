import type {
  TreeRootProps,
  TreeRootExposes,
  TreeRootAsHookContract,
  TreeItemProps,
  TreeItemExposes,
  TreeGroupProps,
  TreeGroupExposes,
  TreeGroupAsHookContract,
  TreeToggleProps,
  TreeToggleExposes,
  TreeToggleAsHookContract,
  TreeItemContract,
} from './types';
export type * from './types';
import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  tw,
  type AnatomyPartView,
  type DefHandle,
  type RunHandle,
} from '@proto.ui/core';
import {
  asAccessible,
  asCollection,
  asCollectionItem,
  asFocusable,
  asTrigger,
} from '@proto.ui/hooks';
import { asButton } from '../button';
import { readPartState } from '../collection-controls/shared';
import { treeEntries, type TreeNode, type TreeEntry } from './model';
export * from './model';
// A Context notification may arrive while a reparented/detaching view has lost
// its Anatomy domain. This is absence, not permission to use the retired Root.
function treeOwner(run: RunHandle<any>, method: string, ...args: unknown[]): unknown {
  let root: AnatomyPartView | undefined;
  try {
    root = run.anatomy.partsOf(TREE_FAMILY, 'root')[0];
  } catch (error) {
    // CLAIM_INVALID also covers malformed roles/profiles and duplicate claims.
    // Only the strict lookup's defined no-domain state denotes detachment.
    if (
      error instanceof Error &&
      (error as { code?: string }).code === 'ANATOMY_CLAIM_INVALID' &&
      error.message ===
        `[Anatomy] current instance is not part of a valid domain for '${TREE_FAMILY.debugName}'`
    )
      return false;
    throw error;
  }
  const action = root?.getExpose(method);
  return typeof action === 'function' ? action(...args) : false;
}
export const TREE_FAMILY = createAnatomyFamily('base-tree', {
  roles: {
    root: { cardinality: { min: 1, max: 1 } },
    item: { cardinality: { min: 0, max: '*' } },
    group: { cardinality: { min: 0, max: '*' } },
    toggle: { cardinality: { min: 0, max: '*' } },
  },
});
type TreeContext = {
  value: string;
  expandedKeys: string[];
  disabled: boolean;
  readOnly: boolean;
  direction: 'ltr' | 'rtl';
  active: string;
  revision: number;
};
export const TREE_CONTEXT = createContextKey<TreeContext>('base-tree');
const initial: TreeContext = {
  value: '',
  expandedKeys: [],
  disabled: false,
  readOnly: false,
  direction: 'ltr',
  active: '',
  revision: 0,
};
function nodes(run: RunHandle<any>): TreeNode[] {
  return run.anatomy.order.partsOf(TREE_FAMILY, 'item').flatMap((part) => {
    const fn = part.getExpose('getNode');
    return typeof fn === 'function' ? [fn() as TreeNode] : [];
  });
}
function setupRoot(def: DefHandle<TreeRootProps, TreeRootExposes>) {
  def.anatomy.claim(TREE_FAMILY, { role: 'root' });
  asCollection().configure({ family: TREE_FAMILY, itemRole: 'item' });
  const stringArray = (value: unknown) => {
    if (!Array.isArray(value)) return false;
    for (let index = 0; index < value.length; index++)
      if (!Object.hasOwn(value, index) || typeof value[index] !== 'string') return false;
    return true;
  };
  def.props.define({
    value: { type: 'string' },
    defaultValue: { type: 'string' },
    expandedKeys: { type: 'object', validator: stringArray, empty: 'fallback' },
    defaultExpandedKeys: { type: 'object', validator: stringArray, empty: 'fallback' },
    disabled: { type: 'boolean' },
    readOnly: { type: 'boolean' },
    direction: { type: 'enum', options: ['ltr', 'rtl'] },
    a11yLabel: { type: 'string' },
  });
  def.props.setDefaults({
    defaultValue: '',
    defaultExpandedKeys: [],
    disabled: false,
    readOnly: false,
    direction: 'ltr',
    a11yLabel: 'Tree',
  });
  def.context.provide(TREE_CONTEXT, initial);
  def.context.subscribe(TREE_CONTEXT);
  const value = def.state.string('value', ''),
    invalid = def.state.bool('invalid', false),
    label = def.state.string('a11yLabel', 'Tree'),
    direction = def.state.string('direction', 'ltr');
  for (const value of ['ltr', 'rtl'])
    def.rule({
      when: (w) => w.state(direction).eq(value),
      intent: (i) => i.feedback.style.use(tw(value === 'rtl' ? 'direction-rtl' : 'direction-ltr')),
    });
  const a = asAccessible();
  a.role('tree');
  a.name(label);
  a.state('invalid', invalid);
  def.expose.state('value', value);
  def.expose.state('invalid', invalid);
  def.expose.event('valueChange', { payload: 'json' });
  def.expose.event('expandedChange', { payload: 'json' });
  let expanded: string[] = [],
    owner: RunHandle<TreeRootProps> | null = null,
    snapshot: TreeEntry[] = [];
  let viewEpoch = 0,
    syncRevision = 0;
  const publish = (run: RunHandle<TreeRootProps>) => {
    const epoch = viewEpoch;
    const p = run.props.get(),
      old = run.context.read(TREE_CONTEXT);
    const previous = snapshot;
    const parts = run.anatomy.partsOf(TREE_FAMILY, 'item');
    const focused = parts.find((part) => readPartState<boolean>(part, 'focused'));
    const focusedNode = focused?.getExpose('getNode');
    const focusedKey = typeof focusedNode === 'function' ? (focusedNode() as TreeNode).key : '';
    try {
      snapshot = treeEntries(nodes(run), expanded);
      invalid.set(false, 'tree valid graph');
    } catch {
      snapshot = [];
      invalid.set(true, 'tree invalid graph');
    }
    if (owner !== run || viewEpoch !== epoch) return;
    const enabled = snapshot.filter((n) => n.visible && !n.disabled);
    // Preserve logical focus when collapse/reparent hides the current item.
    // Physical focus is repaired only if this Tree actually held it.
    let ancestor = old.active;
    const visited = new Set<string>();
    while (ancestor && !enabled.some((n) => n.key === ancestor) && !visited.has(ancestor)) {
      visited.add(ancestor);
      ancestor =
        (snapshot.find((n) => n.key === ancestor) ?? previous.find((n) => n.key === ancestor))
          ?.parentKey ?? '';
    }
    const active = enabled.some((n) => n.key === old.active)
      ? old.active
      : (enabled.find((n) => n.key === ancestor)?.key ??
        enabled.find((n) => n.key === value.get())?.key ??
        enabled[0]?.key ??
        '');
    direction.set(p.direction ?? 'ltr', 'tree direction');
    run.context.update(TREE_CONTEXT, {
      value: value.get(),
      expandedKeys: expanded,
      disabled: !!p.disabled,
      readOnly: !!p.readOnly,
      direction: p.direction ?? 'ltr',
      active,
      revision: old.revision + 1,
    });
    if (owner !== run || viewEpoch !== epoch || p.disabled || !focusedKey || focusedKey === active)
      return;
    if (enabled.some((n) => n.key === focusedKey)) return;
    const target = parts.find((part) => {
      const getNode = part.getExpose('getNode');
      return typeof getNode === 'function' && (getNode() as TreeNode).key === active;
    });
    const focusSelf = target?.getExpose('focusSelf');
    if (typeof focusSelf === 'function') focusSelf({ reason: 'programmatic' });
  };
  def.expose.method('getTree', () => snapshot.map((n) => ({ ...n })));
  def.expose.method('getExpandedKeys', () => [...expanded]);
  def.expose.method('refresh', () => {
    if (owner) publish(owner);
  });
  def.expose.method('requestValue', (key: string) => {
    if (
      !owner ||
      owner.props.get().disabled ||
      owner.props.get().readOnly ||
      invalid.get() ||
      !snapshot.some((n) => n.key === key && n.visible && !n.disabled) ||
      key === value.get()
    )
      return false;
    const current = owner,
      epoch = viewEpoch;
    if (!owner.props.isProvided('value')) value.set(key, 'tree selection request');
    if (owner !== current || viewEpoch !== epoch) return true;
    publish(owner);
    if (owner !== current || viewEpoch !== epoch) return true;
    owner.expose.emit('valueChange', { value: key });
    return true;
  });
  def.expose.method('requestExpanded', (key: string, open: boolean) => {
    if (
      !owner ||
      owner.props.get().disabled ||
      invalid.get() ||
      !snapshot.some((n) => n.key === key && n.branch && !n.disabled)
    )
      return false;
    const next = open ? [...new Set([...expanded, key])] : expanded.filter((k) => k !== key);
    if (JSON.stringify(next) === JSON.stringify(expanded)) return false;
    const current = owner,
      epoch = viewEpoch;
    if (!owner.props.isProvided('expandedKeys')) expanded = next;
    publish(owner);
    if (owner !== current || viewEpoch !== epoch) return true;
    owner.expose.emit('expandedChange', { expandedKeys: next });
    return true;
  });
  const sync = (run: RunHandle<TreeRootProps>, created = false) => {
    owner = run;
    const revision = ++syncRevision,
      epoch = viewEpoch;
    const p = run.props.get();
    if (created || run.props.isProvided('value'))
      value.set(
        (run.props.isProvided('value') ? p.value : p.defaultValue) ?? '',
        'tree owner value'
      );
    // Public State observers may synchronously accept a newer controlled
    // snapshot, detach this view, or issue a nested owner update.
    if (owner !== run || viewEpoch !== epoch || syncRevision !== revision) return;
    if (created || run.props.isProvided('expandedKeys'))
      expanded = [
        ...((run.props.isProvided('expandedKeys') ? p.expandedKeys : p.defaultExpandedKeys) ?? []),
      ];
    label.set(p.a11yLabel ?? 'Tree', 'tree name');
    publish(run);
  };
  def.lifecycle.onCreated((run) => sync(run, true));
  def.lifecycle.onMounted((run) => sync(run));
  def.props.watchAll((run) => sync(run));
  def.anatomy.subscribeParts(TREE_FAMILY, 'item', (run) => {
    if (owner) publish(run);
  });
  def.lifecycle.onUnmounted(() => {
    viewEpoch++;
    owner = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    owner = null;
  });
}
export const asTreeRoot = defineAsHook<TreeRootProps, TreeRootExposes, TreeRootAsHookContract>({
  name: 'as-tree-root',
  setup: setupRoot,
});
export const treeRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-tree-root',
  setup: setupRoot,
});
function setupItem(def: DefHandle<TreeItemProps, TreeItemExposes>) {
  def.props.define({
    nodeKey: { type: 'string' },
    parentKey: { type: 'string' },
    textValue: { type: 'string' },
    disabled: { type: 'boolean' },
  });
  def.props.setDefaults({ nodeKey: '', parentKey: '', textValue: '', disabled: false });
  asCollectionItem().configure({
    family: TREE_FAMILY,
    role: 'item',
    getMeta: (run) => ({
      value: run.props.get().nodeKey ?? '',
      disabled: !!run.props.get().disabled,
    }),
  });
  const selected = def.state.bool('selected', false),
    expanded = def.state.bool('expanded', false),
    hidden = def.state.bool('hidden', true),
    disabled = def.state.bool('disabled', false),
    level = def.state.numberDiscrete('level', 1),
    position = def.state.numberDiscrete('position', 1),
    setSize = def.state.numberDiscrete('setSize', 1),
    branch = def.state.bool('branch', false),
    expandedText = def.state.string('expandedText', ''),
    relationshipKey = def.state.string('relationshipKey', '');
  const focus = asFocusable<TreeItemProps>();
  focus.configure({ disabled: false, navParticipation: 'none' });
  asTrigger();
  const a = asAccessible();
  a.part(TREE_FAMILY, { key: relationshipKey });
  a.relation('controls', {
    target: { kind: 'part', family: TREE_FAMILY, role: 'group', key: relationshipKey },
  });
  a.role('treeitem');
  a.action('activate');
  a.nameFromContent();
  a.state('selected', selected);
  a.state('expanded', expandedText);
  a.state('disabled', disabled);
  a.state('hidden', hidden);
  a.state('level', level);
  a.state('posInSet', position);
  a.state('setSize', setSize);
  for (const [key, state] of Object.entries({
    selected,
    expanded,
    hidden,
    disabled,
    level,
    position,
    setSize,
    branch,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  }))
    def.expose.state(key as keyof TreeItemExposes, state);
  let node: TreeNode = { key: '', parentKey: '', textValue: '', disabled: false };
  def.expose.method('getNode', () => ({ ...node }));
  def.expose.method('focusSelf', (options) => {
    if (!disabled.get() && !hidden.get()) focus.focusSelf(options);
  });
  const sync = (run: RunHandle<TreeItemProps>) => {
    const p = run.props.get();
    node = {
      key: p.nodeKey ?? '',
      parentKey: p.parentKey ?? '',
      textValue: p.textValue ?? '',
      disabled: !!p.disabled,
    };
    const c = run.context.read(TREE_CONTEXT),
      key = p.nodeKey;
    relationshipKey.set(key ?? '', 'tree item relationship identity');
    const entries = treeOwner(run, 'getTree') as TreeEntry[] | false;
    const entry = entries ? entries.find((n) => n.key === key) : undefined;
    hidden.set(!entry?.visible, 'tree visibility');
    selected.set(c.value === key, 'tree selection');
    expanded.set(c.expandedKeys.includes(key ?? ''), 'tree expansion');
    branch.set(!!entry?.branch, 'tree branch');
    expandedText.set(entry?.branch ? String(expanded.get()) : '', 'tree branch expansion');
    disabled.set(c.disabled || !!run.props.get().disabled, 'tree disabled');
    level.set(entry?.level ?? 1, 'tree level');
    position.set(entry?.position ?? 1, 'tree position');
    setSize.set(entry?.setSize ?? 1, 'tree siblings');
    focus.setDisabled(disabled.get() || hidden.get());
    focus.setNavParticipation(!hidden.get() && c.active === key ? 'auto' : 'none');
  };
  def.context.subscribe(TREE_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted((run) => {
    sync(run);
    treeOwner(run, 'refresh');
  });
  def.props.watchAll((run) => {
    sync(run);
    treeOwner(run, 'refresh');
  });
  def.rule({
    when: (w) => w.state(hidden).eq(true),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
  focus.focused.watch((run, event) => {
    if (event.type !== 'next' || !event.next || hidden.get() || disabled.get()) return;
    const c = run.context.read(TREE_CONTEXT),
      key = run.props.get().nodeKey ?? '';
    if (c.active !== key) run.context.update(TREE_CONTEXT, { ...c, active: key });
  });
  def.event.on('press.commit', (run) => {
    if (!disabled.get() && !hidden.get()) treeOwner(run, 'requestValue', run.props.get().nodeKey);
  });
  def.event.on('key.down', (run, e) => {
    if (
      !focus.focused.get() ||
      disabled.get() ||
      hidden.get() ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    )
      return;
    if (e.key === ' ') {
      if (!run.context.read(TREE_CONTEXT).readOnly)
        e.control.requestDefaultActionPrevention({
          reason: 'tree.space-selection',
          source: 'base-tree-item',
        });
      return;
    }
    const list = ((treeOwner(run, 'getTree') || []) as TreeEntry[]).filter(
        (n) => n.visible && !n.disabled
      ),
      key = run.props.get().nodeKey ?? '',
      index = list.findIndex((n) => n.key === key),
      entry = list[index];
    if (!entry) return;
    let target: string | undefined;
    const forward = run.context.read(TREE_CONTEXT).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === 'ArrowDown') target = list[index + 1]?.key;
    if (e.key === 'ArrowUp') target = list[index - 1]?.key;
    if (e.key === 'Home') target = list[0]?.key;
    if (e.key === 'End') target = list.at(-1)?.key;
    if (e.key === forward) {
      if (entry.branch && !expanded.get()) treeOwner(run, 'requestExpanded', key, true);
      else target = list.find((n) => n.parentKey === key)?.key;
    }
    if (e.key === backward) {
      if (entry.branch && expanded.get()) treeOwner(run, 'requestExpanded', key, false);
      else target = entry.parentKey;
    }
    if (e.key?.length === 1 && e.key !== ' ') {
      const rotated = [...list.slice(index + 1), ...list.slice(0, index + 1)];
      target = rotated.find((n) =>
        (n.textValue || n.key).toLowerCase().startsWith((e.key ?? '').toLowerCase())
      )?.key;
    }
    if (!target && !['ArrowLeft', 'ArrowRight'].includes(e.key ?? '')) return;
    e.control.requestDefaultActionPrevention({
      reason: 'tree.navigation',
      source: 'base-tree-item',
    });
    if (target && list.some((node) => node.key === target)) {
      const c = run.context.read(TREE_CONTEXT);
      run.context.update(TREE_CONTEXT, { ...c, active: target });
      const part = run.anatomy.partsOf(TREE_FAMILY, 'item').find((p) => {
        const fn = p.getExpose('getNode');
        return typeof fn === 'function' && fn().key === target;
      });
      const fn = part?.getExpose('focusSelf');
      if (typeof fn === 'function') fn({ reason: 'keyboard' });
    }
  });
}
export const asTreeItem = defineAsHook<TreeItemProps, TreeItemExposes, TreeItemContract>({
  name: 'as-tree-item',
  setup: setupItem,
});
export const treeItem = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-tree-item',
  setup: setupItem,
});
function setupGroup(def: DefHandle<TreeGroupProps, TreeGroupExposes>) {
  def.anatomy.claim(TREE_FAMILY, { role: 'group' });
  def.props.define({ nodeKey: { type: 'string' } });
  def.props.setDefaults({ nodeKey: '' });
  const relationshipKey = def.state.string('relationshipKey', '');
  const hidden = def.state.bool('hidden', true);
  const direction = def.state.string('direction', 'ltr');
  const accessible = asAccessible();
  accessible.role('group');
  accessible.part(TREE_FAMILY, { key: relationshipKey });
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: TREE_FAMILY, role: 'item', key: relationshipKey },
  });
  accessible.state('hidden', hidden);
  const sync = (run: RunHandle<TreeGroupProps>) => {
    const key = run.props.get().nodeKey ?? '';
    direction.set(run.context.read(TREE_CONTEXT).direction, 'tree group direction');
    relationshipKey.set(key, 'tree group relationship identity');
    const entries = treeOwner(run, 'getTree') as TreeEntry[] | false;
    const entry = entries && entries.find((node) => node.key === key);
    hidden.set(
      !entry ||
        !entry.branch ||
        !entry.visible ||
        !run.context.read(TREE_CONTEXT).expandedKeys.includes(key),
      'tree group committed visibility'
    );
  };
  def.context.subscribe(TREE_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.props.watchAll(sync);
  def.rule({
    when: (w) => w.state(hidden).eq(true),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
}
export const asTreeGroup = defineAsHook<TreeGroupProps, TreeGroupExposes, TreeGroupAsHookContract>({
  name: 'as-tree-group',
  setup: setupGroup,
});
export const treeGroup = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-tree-group',
  setup: setupGroup,
});
function setupToggle(def: DefHandle<TreeToggleProps, TreeToggleExposes>) {
  const button = asButton();
  const focus = asFocusable();
  def.anatomy.claim(TREE_FAMILY, { role: 'toggle' });
  def.props.define({ nodeKey: { type: 'string' } });
  const isDisabled = (run: RunHandle<TreeToggleProps>) => {
    const entries = treeOwner(run, 'getTree') as TreeEntry[] | false;
    const entry = entries
      ? entries.find((node) => node.key === run.props.get().nodeKey)
      : undefined;
    return (
      !!run.props.get().disabled || run.context.read(TREE_CONTEXT).disabled || !!entry?.disabled
    );
  };
  const sync = (run: RunHandle<TreeToggleProps>) => {
    const disabled = isDisabled(run);
    const states = button.stateHandles!;
    states.disabled.set(disabled, 'tree toggle availability');
    focus.setDisabled(disabled);
    if (disabled) {
      states.hovered.set(false, 'tree toggle disabled');
      states.pressed.set(false, 'tree toggle disabled');
    }
  };
  def.context.subscribe(TREE_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.props.watchAll(sync);
  def.event.on('press.commit', (run) => {
    if (isDisabled(run)) return;
    const key = run.props.get().nodeKey ?? '';
    treeOwner(
      run,
      'requestExpanded',
      key,
      !run.context.read(TREE_CONTEXT).expandedKeys.includes(key)
    );
  });
}
export const asTreeToggle = defineAsHook<
  TreeToggleProps,
  TreeToggleExposes,
  TreeToggleAsHookContract
>({ name: 'as-tree-toggle', setup: setupToggle });
export const treeToggle = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-tree-toggle',
  setup: setupToggle,
});
