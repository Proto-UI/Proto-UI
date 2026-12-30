import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { treeEntries, type TreeEntry, type TreeNode } from './model';
import { TREE_CONTEXT, TREE_FAMILY } from './shared';
import type { TreeRootHookResult } from './types';

export const asTreeRoot: AsHook<TreeRootHookResult> = defineAsHook<TreeRootHookResult>({
  name: 'as-tree-root',
  setup(def) {
    def.anatomy.claim(TREE_FAMILY, { role: 'root' });
    const props = def.props.define({
      value: { type: 'string', optional: true, controlMode: 'dynamic' },
      defaultValue: { type: 'string', default: '' },
      expandedKeys: {
        type: 'string-list',
        optional: true,
        controlMode: 'dynamic',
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
        return [
          ...(controlled.kind === 'present'
            ? controlled.value
            : read.get(props.defaultExpandedKeys)),
        ];
      },
    });
    const active = def.state.define<string>('active', { initialize: () => '' });
    const entries = def.state.define<TreeEntry[]>('entries', { initialize: () => [] });
    const invalid = def.state.define<boolean>('invalid', { initialize: () => false });
    def.context.provide(TREE_CONTEXT, (read) => ({
      value: read.get(value),
      expandedKeys: read.get(expanded),
      disabled: read.get(props.disabled),
      readOnly: read.get(props.readOnly),
      direction: read.get(props.direction),
      active: read.get(active),
      entries: read.get(entries),
    }));

    const refresh = (run: ActionContext) => {
      const items = run.anatomy.order.partsOf(TREE_FAMILY, 'item');
      const nodes: TreeNode[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items.at(i);
        nodes.push({
          key: item.get('nodeKey'),
          parentKey: item.get('parentKey'),
          textValue: item.get('textValue'),
          disabled: item.get('itemDisabled'),
        });
      }
      const before = run.get(entries);
      let next: TreeEntry[] = [];
      try {
        next = treeEntries(nodes, run.get(expanded));
        run.set(invalid, false);
      } catch {
        run.set(invalid, true);
      }
      run.set(entries, next);

      // The Tab key keeps its item. When that one is hidden or gone, its nearest ancestor follows.
      const enabled = next.filter((entry) => entry.visible && !entry.disabled);
      const has = (key: string) => enabled.some((entry) => entry.key === key);
      const old = run.get(active);
      const visited = new Set<string>();
      let ancestor = old;
      while (ancestor && !has(ancestor) && !visited.has(ancestor)) {
        visited.add(ancestor);
        const known = (entry: TreeEntry) => entry.key === ancestor;
        ancestor = (next.find(known) ?? before.find(known))?.parentKey ?? '';
      }
      const current = has(ancestor)
        ? ancestor
        : has(run.get(value))
          ? run.get(value)
          : (enabled[0]?.key ?? '');
      run.set(active, current);

      // Focus follows only when an item of this Tree had it and can no longer keep it.
      const focused = items.indexOfState('focused', true);
      if (focused < 0 || run.get(props.disabled) || has(items.at(focused).get('nodeKey'))) return;
      const target = items.indexOfState('nodeKey', current);
      if (target >= 0) items.at(target).focusSelf({ reason: 'programmatic' });
    };
    const refreshAction = def.action('refresh', refresh);
    const sync = def.action('syncProps', (run) => {
      const nextValue = run.get(props.value);
      if (nextValue.kind === 'present') run.set(value, nextValue.value);
      const nextExpanded = run.get(props.expandedKeys);
      if (nextExpanded.kind === 'present') run.set(expanded, [...nextExpanded.value]);
      refresh(run);
    });

    const valueChange = def.expose.event<{ value: string }>('valueChange');
    const requestValue = def.action<[string], boolean>('requestValue', (run, key) => {
      if (run.get(props.disabled) || run.get(props.readOnly) || key === run.get(value))
        return false;
      if (!run.get(entries).some((entry) => entry.key === key && entry.visible && !entry.disabled))
        return false;
      if (run.get(props.value).kind === 'omitted') run.set(value, key);
      run.emit(valueChange, { value: key });
      return true;
    });
    const expandedChange = def.expose.event<{ expandedKeys: string[] }>('expandedChange');
    const requestExpanded = def.action<[string, boolean], boolean>(
      'requestExpanded',
      (run, key, open) => {
        const current = run.get(expanded);
        if (run.get(props.disabled) || current.includes(key) === open) return false;
        if (!run.get(entries).some((entry) => entry.key === key && entry.branch && !entry.disabled))
          return false;
        const next = open ? [...current, key] : current.filter((other) => other !== key);
        if (run.get(props.expandedKeys).kind === 'omitted') {
          run.set(expanded, next);
          refresh(run);
        }
        run.emit(expandedChange, { expandedKeys: next });
        return true;
      }
    );
    const setActive = def.action<[string], void>('setActive', (run, key) => run.set(active, key));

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
      'getTree',
      def.action('getTree', (run) => run.get(entries).map((entry) => ({ ...entry })))
    );
    def.expose.action(
      'getExpandedKeys',
      def.action('getExpandedKeys', (run) => [...run.get(expanded)])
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
