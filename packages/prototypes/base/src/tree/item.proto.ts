import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  list,
  text,
  tw,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { TREE_CONTEXT, TREE_FAMILY, hasChildren, isExpanded, isShown } from './shared';
import type { TreeItemHookResult } from './types';

/** Navigation keys belong to the Tree even where nothing moves, so the page does not scroll. */
function isTreeKey(event: KeyFacts): boolean {
  return (
    event.key === 'ArrowUp' ||
    event.key === 'ArrowDown' ||
    event.key === 'ArrowLeft' ||
    event.key === 'ArrowRight' ||
    event.key === 'Home' ||
    event.key === 'End' ||
    event.key === ' '
  );
}

function hasModifier(event: KeyFacts): boolean {
  return event.altKey || event.ctrlKey || event.metaKey;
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
    const branch = def.derive<boolean>('branch', (read) =>
      hasChildren(read.get(tree), read.get(props.nodeKey))
    );
    const hidden = def.derive<boolean>(
      'hidden',
      (read) => !isShown(read.get(tree), read.get(props.nodeKey))
    );
    const disabled = def.derive<boolean>('disabled', (read) => {
      const root = read.get(tree);
      return read.get(props.disabled) || (root.kind === 'some' && root.value.disabled);
    });
    const level = def.derive<number>('level', (read) => {
      const root = read.get(tree);
      if (root.kind === 'none') return 1;
      return (
        list.length(list.ancestors(root.value.keys, root.value.parents, read.get(props.nodeKey))) +
        1
      );
    });
    const position = def.derive<number>('position', (read) => {
      const root = read.get(tree);
      const key = read.get(props.nodeKey);
      if (root.kind === 'none' || !list.contains(root.value.keys, key)) return 1;
      return (
        list.indexOf(
          list.children(root.value.keys, root.value.parents, read.get(props.parentKey)),
          key
        ) + 1
      );
    });
    const setSize = def.derive<number>('setSize', (read) => {
      const root = read.get(tree);
      if (root.kind === 'none' || !list.contains(root.value.keys, read.get(props.nodeKey)))
        return 1;
      return list.length(
        list.children(root.value.keys, root.value.parents, read.get(props.parentKey))
      );
    });
    // What a typed letter looks for.
    const textValue = def.derive<string>('textValue', (read) =>
      read.get(props.textValue) === '' ? read.get(props.nodeKey) : read.get(props.textValue)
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
      if (run.get(tree).kind === 'some')
        run.anatomy.order.partsOf(TREE_FAMILY, 'root').at(0).call('refresh');
    });
    def.observe([props.nodeKey, props.parentKey, props.textValue, props.disabled], announce);
    const focusEntered = def.action('focusEntered', (run) => {
      if (!run.get(focus.focused) || run.get(unavailable) || run.get(tree).kind === 'none') return;
      run.anatomy.order
        .partsOf(TREE_FAMILY, 'root')
        .at(0)
        .call('setActive', run.get(props.nodeKey));
    });
    def.observe(focus.focused, focusEntered);
    const activate = def.action('activate', (run) => {
      run.set(pressed, false);
      if (run.get(unavailable) || run.get(tree).kind === 'none') return;
      run.anatomy.order
        .partsOf(TREE_FAMILY, 'root')
        .at(0)
        .call('requestValue', run.get(props.nodeKey));
    });
    const move = def.action<[KeyFacts], void>('keyDown', (run, event) => {
      const root = run.get(tree);
      if (root.kind === 'none' || !run.get(focus.focused) || hasModifier(event)) return;
      const key = run.get(props.nodeKey);
      const items = run.anatomy.order
        .partsOf(TREE_FAMILY, 'item')
        .where('hidden', false)
        .where('disabled', false);
      const own = items.indexOfState('nodeKey', key);
      if (own < 0) return;
      const forward = root.value.direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      const open = run.get(branch) && run.get(expanded);
      if (horizontal && run.get(branch) && open !== (event.key === forward)) {
        run.anatomy.order.partsOf(TREE_FAMILY, 'root').at(0).call('requestExpanded', key, !open);
        return;
      }
      const target = horizontal
        ? event.key === forward
          ? items.indexOfState('parentKey', key)
          : items.indexOfState('nodeKey', run.get(props.parentKey))
        : event.key === 'ArrowDown'
          ? own + 1
          : event.key === 'ArrowUp'
            ? own - 1
            : event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? items.length - 1
                : event.key !== ' ' && text.utf16Length(event.key) === 1
                  ? items.matchPrefix('textValue', event.key, own + 1)
                  : own;
      if (target < 0 || target >= items.length || target === own) return;
      run.anatomy.order
        .partsOf(TREE_FAMILY, 'root')
        .at(0)
        .call('setActive', items.at(target).get('nodeKey'));
      items.at(target).focusSelf({ reason: 'keyboard' });
    });

    def.event.on('press.commit', activate);
    def.event.on('key.down', move, {
      preventDefault: (read, event) =>
        read.get(focus.focused) && !hasModifier(event) && isTreeKey(event),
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
    def.expose.state('textValue', textValue);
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
