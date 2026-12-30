import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type KeyFacts,
  type Option,
} from '@proto.ui/core/authoring';
import { TREE_CONTEXT, TREE_FAMILY, entryOf, isExpanded, rootOf, type TreeContext } from './shared';
import type { TreeItemHookResult } from './types';

type Place = Option<Readonly<{ tree: TreeContext; key: string }>>;
type KeyMove = { kind: 'none' | 'stay' | 'open' | 'close' | 'focus'; target: string };
const NONE: KeyMove = { kind: 'none', target: '' };

/** What a key does on the item `key`. `stay` belongs to the Tree although nothing moves. */
function keyMove(tree: TreeContext, key: string, event: KeyFacts): KeyMove {
  if (event.altKey || event.ctrlKey || event.metaKey) return NONE;
  if (event.key === ' ') return tree.readOnly ? NONE : { kind: 'stay', target: '' };
  const list = tree.entries.filter((entry) => entry.visible && !entry.disabled);
  const index = list.findIndex((entry) => entry.key === key);
  const own = list[index];
  if (!own) return NONE;
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
  const forward = event.key === (tree.direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
  const open = own.branch && tree.expandedKeys.includes(key);
  let target: string | undefined;
  if (event.key === 'ArrowDown') target = list[index + 1]?.key;
  else if (event.key === 'ArrowUp') target = list[index - 1]?.key;
  else if (event.key === 'Home') target = list[0]?.key;
  else if (event.key === 'End') target = list[list.length - 1]?.key;
  else if (horizontal && forward) {
    if (own.branch && !open) return { kind: 'open', target: '' };
    target = list.find((entry) => entry.parentKey === key)?.key;
  } else if (horizontal) {
    if (open) return { kind: 'close', target: '' };
    target = list.some((entry) => entry.key === own.parentKey) ? own.parentKey : undefined;
  } else if (event.key.length === 1) {
    const typed = event.key.toLowerCase();
    target = [...list.slice(index + 1), ...list.slice(0, index + 1)].find((entry) =>
      (entry.textValue || entry.key).toLowerCase().startsWith(typed)
    )?.key;
  }
  if (target) return { kind: 'focus', target };
  return horizontal ? { kind: 'stay', target: '' } : NONE;
}

export const asTreeItem: AsHook<TreeItemHookResult> = defineAsHook<TreeItemHookResult>({
  name: 'as-tree-item',
  setup(def) {
    def.anatomy.claim(TREE_FAMILY, { role: 'item' });
    asTrigger();
    const props = def.props.define({
      nodeKey: { type: 'string', default: '' },
      parentKey: { type: 'string', default: '' },
      textValue: { type: 'string', default: '' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const tree = def.context.consumeOptional(TREE_CONTEXT);
    const selected = def.derive<boolean>('selected', (read) => {
      const root = read.get(tree);
      const key = read.get(props.nodeKey);
      return root.kind === 'some' && key !== '' && root.value.value === key;
    });
    const expanded = def.derive<boolean>('expanded', (read) =>
      isExpanded(read.get(tree), read.get(props.nodeKey))
    );
    const branch = def.derive<boolean>(
      'branch',
      (read) => entryOf(read.get(tree), read.get(props.nodeKey))?.branch === true
    );
    const hidden = def.derive<boolean>(
      'hidden',
      (read) => entryOf(read.get(tree), read.get(props.nodeKey))?.visible !== true
    );
    const disabled = def.derive<boolean>('disabled', (read) => {
      const root = read.get(tree);
      return read.get(props.disabled) || (root.kind === 'some' && root.value.disabled);
    });
    const level = def.derive<number>(
      'level',
      (read) => entryOf(read.get(tree), read.get(props.nodeKey))?.level ?? 1
    );
    const position = def.derive<number>(
      'position',
      (read) => entryOf(read.get(tree), read.get(props.nodeKey))?.position ?? 1
    );
    const setSize = def.derive<number>(
      'setSize',
      (read) => entryOf(read.get(tree), read.get(props.nodeKey))?.setSize ?? 1
    );
    const unavailable = def.derive<boolean>(
      'unavailable',
      (read) => read.get(disabled) || read.get(hidden)
    );
    const active = def.derive<boolean>('active', (read) => {
      const root = read.get(tree);
      return root.kind === 'some' && root.value.active === read.get(props.nodeKey);
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const focus = asFocusable();
    focus.configure({ disabled: unavailable });
    focus.roving({ active });

    const clear = def.action('clearTransient', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    def.observe(unavailable, clear);
    def.lifecycle.onUnmounted(clear);
    const announce = def.action('announce', (run) => {
      if (run.get(tree).kind === 'some') rootOf(run).call('refresh');
    });
    def.observe([props.nodeKey, props.parentKey, props.textValue, props.disabled], announce);
    const focusEntered = def.action('focusEntered', (run) => {
      if (!run.get(focus.focused) || run.get(unavailable) || run.get(tree).kind === 'none') return;
      rootOf(run).call('setActive', run.get(props.nodeKey));
    });
    def.observe(focus.focused, focusEntered);
    const activate = def.action('activate', (run) => {
      run.set(pressed, false);
      if (run.get(unavailable) || run.get(tree).kind === 'none') return;
      rootOf(run).call('requestValue', run.get(props.nodeKey));
    });
    // The host asks at once whether a key belongs to the Tree, and may read only state for that.
    const place = def.state.define<Place>('place', { initialize: () => ({ kind: 'none' }) });
    const syncPlace = def.action('syncPlace', (run) => {
      const root = run.get(tree);
      const next: Place =
        root.kind === 'none' || run.get(unavailable)
          ? { kind: 'none' }
          : { kind: 'some', value: { tree: root.value, key: run.get(props.nodeKey) } };
      run.set(place, next);
    });
    def.observe([tree, props.nodeKey, props.disabled], syncPlace);
    def.lifecycle.onCreated(syncPlace);
    const move = def.action<[KeyFacts], void>('keyDown', (run, event) => {
      const own = run.get(place);
      if (own.kind === 'none' || !run.get(focus.focused)) return;
      const next = keyMove(own.value.tree, own.value.key, event);
      if (next.kind === 'open' || next.kind === 'close')
        rootOf(run).call('requestExpanded', own.value.key, next.kind === 'open');
      if (next.kind !== 'focus') return;
      const items = run.anatomy.order.partsOf(TREE_FAMILY, 'item');
      const target = items.indexOfState('nodeKey', next.target);
      if (target < 0) return;
      rootOf(run).call('setActive', next.target);
      items.at(target).focusSelf({ reason: 'keyboard' });
    });

    def.event.on('press.commit', activate);
    def.event.on('key.down', move, {
      preventDefault: (read, event) => {
        const own = read.get(place);
        return (
          own.kind === 'some' &&
          read.get(focus.focused) &&
          keyMove(own.value.tree, own.value.key, event).kind !== 'none'
        );
      },
    });
    def.event.on(
      'pointer.enter',
      def.action('pointerEnter', (run) => {
        if (!run.get(unavailable)) run.set(hovered, true);
      })
    );
    def.event.on(
      'pointer.down',
      def.action('pointerDown', (run) => {
        if (!run.get(unavailable)) run.set(pressed, true);
      })
    );
    def.event.on(
      'pointer.up',
      def.action('pointerUp', (run) => run.set(pressed, false))
    );
    def.event.on('pointer.leave', clear);
    def.event.on('pointer.cancel', clear);
    def.event.on('press.cancel', clear);

    def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
    const accessible = asAccessible();
    accessible.part(TREE_FAMILY, { key: props.nodeKey });
    accessible.relation('controls', {
      target: { kind: 'part', family: TREE_FAMILY, role: 'group', key: props.nodeKey },
    });
    accessible.role('treeitem');
    accessible.nameFromContent();
    accessible.action('activate', activate);
    accessible.state('selected', selected);
    // Only an item with children says whether it is open.
    accessible.state(
      'expanded',
      def.derive<'' | 'true' | 'false'>('branchExpanded', (read) =>
        !read.get(branch) ? '' : read.get(expanded) ? 'true' : 'false'
      )
    );
    accessible.state('disabled', disabled);
    accessible.state('hidden', hidden);
    accessible.state('level', level);
    accessible.state('posInSet', position);
    accessible.state('setSize', setSize);

    def.expose.state('nodeKey', props.nodeKey);
    def.expose.state('parentKey', props.parentKey);
    def.expose.state('textValue', props.textValue);
    def.expose.state('itemDisabled', props.disabled);
    def.expose.state('selected', selected);
    def.expose.state('expanded', expanded);
    def.expose.state('branch', branch);
    def.expose.state('hidden', hidden);
    def.expose.state('disabled', disabled);
    def.expose.state('level', level);
    def.expose.state('position', position);
    def.expose.state('setSize', setSize);
    def.expose.state('hovered', hovered);
    def.expose.state('pressed', pressed);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', focus.focusSelf);
    return {
      selected,
      expanded,
      branch,
      hidden,
      disabled,
      level,
      hovered,
      pressed,
      focused: focus.focused,
      focusVisible: focus.focusVisible,
    };
  },
});

const treeItem = definePrototype({
  name: 'base-tree-item',
  setup() {
    asTreeItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default treeItem;
