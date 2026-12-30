import {
  asAccessible,
  defineAsHook,
  definePrototype,
  list,
  tw,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { TREE_CONTEXT, TREE_FAMILY } from './shared';
import type { TreeRootHookResult } from './types';

export const asTreeRoot: AsHook<TreeRootHookResult> = defineAsHook<TreeRootHookResult>({
  name: 'as-tree-root',
  setup(def) {
    def.anatomy.claim(TREE_FAMILY, { role: 'root' });
    const props = def.props.define({
      value: { type: 'string', optional: true },
      defaultValue: { type: 'string', default: '' },
      expandedKeys: {
        type: 'string-list',
        optional: true,
        empty: 'fallback',
      },
      defaultExpandedKeys: { type: 'string-list', default: [], empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      readOnly: { type: 'boolean', default: false, empty: 'fallback' },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
      a11yLabel: { type: 'string', default: 'Tree' },
    });
    const value = def.state.define<string>('value', {
      initialize: (read) => {
        const controlled = read.get(props.value);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
      },
    });
    const expanded = def.state.define<string[]>('expanded', {
      initialize: (read) => {
        const controlled = read.get(props.expandedKeys);
        return list.copy(
          controlled.kind === 'present' ? controlled.value : read.get(props.defaultExpandedKeys)
        );
      },
    });
    const active = def.state.define<string>('active', { initialize: () => '' });
    // The item that had the focus last. Before that, the chosen item takes the Tab key, or the first.
    const visited = def.state.define<string>('visited', { initialize: () => '' });
    const keys = def.state.define<string[]>('keys', { initialize: () => [] });
    const parents = def.state.define<string[]>('parents', { initialize: () => [] });
    const disabledKeys = def.state.define<string[]>('disabledKeys', { initialize: () => [] });
    const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
    def.context.provide(TREE_CONTEXT, (read) => ({
      value: read.get(value),
      expandedKeys: list.copy(read.get(expanded)),
      disabled: read.get(props.disabled),
      readOnly: read.get(props.readOnly),
      direction: read.get(props.direction),
      active: read.get(active),
      keys: list.copy(read.get(keys)),
      parents: list.copy(read.get(parents)),
      shown: list.preorder(read.get(keys), read.get(parents), read.get(expanded)),
      disabledKeys: list.copy(read.get(disabledKeys)),
    }));

    const refresh = (run: ActionContext) => {
      const items = run.anatomy.order.partsOf(TREE_FAMILY, 'item');
      const nextKeys = list.copy(items.values('nodeKey'));
      const nextParents = list.copy(items.values('parentKey'));
      const valid =
        items.length === 0 || list.length(list.preorder(nextKeys, nextParents, nextKeys)) > 0;
      // The Tab key keeps its item. When that one is hidden or gone, its nearest ancestor follows.
      const old = run.get(visited);
      const above = list.contains(nextKeys, old)
        ? list.ancestors(nextKeys, nextParents, old)
        : list.ancestors(run.get(keys), run.get(parents), old);
      const blocked = list.copy(items.where('itemDisabled', true).values('nodeKey'));
      const shown = list.preorder(nextKeys, nextParents, run.get(expanded));
      const enabled = list.withoutAll(shown, blocked);
      const wanted = list.append(list.concat([old], above), run.get(value));
      const kept = list.take(list.retain(list.concat(wanted, enabled), enabled), 1);
      const holder = items.whereIn('nodeKey', kept);
      run.set(invalid, !valid);
      run.set(keys, valid ? nextKeys : []);
      run.set(parents, valid ? nextParents : []);
      run.set(disabledKeys, blocked);
      run.set(active, holder.length > 0 ? holder.at(0).get('nodeKey') : '');
      if (old !== '') run.set(visited, run.get(active));

      // Focus follows only when an item of this Tree had it and can no longer keep it.
      const focused = items.where('focused', true);
      if (focused.length === 0 || run.get(props.disabled) || holder.length === 0) return;
      if (list.contains(enabled, focused.at(0).get('nodeKey'))) return;
      holder.at(0).focusSelf({ reason: 'programmatic' });
    };
    const refreshAction = def.action('refresh', refresh);
    const sync = def.action('syncProps', (run) => {
      const nextValue = run.get(props.value);
      if (nextValue.kind === 'present') run.set(value, nextValue.value);
      const nextExpanded = run.get(props.expandedKeys);
      if (nextExpanded.kind === 'present') run.set(expanded, list.copy(nextExpanded.value));
      refresh(run);
    });

    const valueChange = def.expose.event<{ value: string }>('valueChange');
    const requestValue = def.action<[string], boolean>('requestValue', (run, key) => {
      if (run.get(props.disabled) || run.get(props.readOnly) || key === run.get(value))
        return false;
      const shown = list.preorder(run.get(keys), run.get(parents), run.get(expanded));
      if (!list.contains(shown, key) || list.contains(run.get(disabledKeys), key)) return false;
      if (run.get(props.value).kind === 'omitted') run.set(value, key);
      run.emit(valueChange, { value: key });
      return true;
    });
    const expandedChange = def.expose.event<{ expandedKeys: string[] }>('expandedChange');
    const requestExpanded = def.action<[string, boolean], boolean>(
      'requestExpanded',
      (run, key, open) => {
        const current = run.get(expanded);
        if (run.get(props.disabled) || list.contains(current, key) === open) return false;
        if (key === '' || !list.contains(run.get(parents), key)) return false;
        if (list.contains(run.get(disabledKeys), key)) return false;
        const next = open ? list.append(current, key) : list.without(current, key);
        if (run.get(props.expandedKeys).kind === 'omitted') {
          run.set(expanded, next);
          refresh(run);
        }
        run.emit(expandedChange, { expandedKeys: next });
        return true;
      }
    );
    const setActive = def.action<[string], void>('setActive', (run, key) => {
      run.set(active, key);
      run.set(visited, key);
    });

    def.observe([props.value, props.expandedKeys, props.disabled], sync);
    def.anatomy.subscribeParts(TREE_FAMILY, 'item', refreshAction);
    def.lifecycle.onCreated(refreshAction);

    def.rule({
      when: (read) => read.get(props.direction) === 'ltr',
      style: tw('direction-ltr'),
    });
    def.rule({
      when: (read) => read.get(props.direction) === 'rtl',
      style: tw('direction-rtl'),
    });
    const accessible = asAccessible();
    accessible.role('tree');
    accessible.name(props.a11yLabel);
    accessible.state('invalid', invalid);

    def.expose.state('value', value);
    def.expose.state('invalid', invalid);
    def.expose.action(
      'getKeys',
      def.action('getKeys', (run) => list.preorder(run.get(keys), run.get(parents), run.get(keys)))
    );
    def.expose.action(
      'getExpandedKeys',
      def.action('getExpandedKeys', (run) => list.copy(run.get(expanded)))
    );
    def.expose.action('refresh', refreshAction);
    def.expose.action('setActive', setActive);
    def.expose.action('requestValue', requestValue);
    def.expose.action('requestExpanded', requestExpanded);
    return { value, invalid, direction: props.direction };
  },
});

const treeRoot = definePrototype({
  name: 'base-tree-root',
  setup() {
    asTreeRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default treeRoot;
