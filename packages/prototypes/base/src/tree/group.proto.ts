import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
} from '@proto.ui/core/authoring';
import { TREE_CONTEXT, TREE_FAMILY, hasChildren, isExpanded, isShown } from './shared';
import type { TreeGroupHookResult } from './types';

export const asTreeGroup: AsHook<TreeGroupHookResult> = defineAsHook<TreeGroupHookResult>({
  name: 'as-tree-group',
  setup(def) {
    def.anatomy.claim(TREE_FAMILY, { role: 'group' });
    const props = def.props.define({ nodeKey: { type: 'string', default: '' } });
    const tree = def.context.consumeOptional(TREE_CONTEXT);
    const hidden = def.derive<boolean>('hidden', (read) => {
      const key = read.get(props.nodeKey);
      const root = read.get(tree);
      return !hasChildren(root, key) || !isShown(root, key) || !isExpanded(root, key);
    });
    const rtl = def.derive<boolean>('rtl', (read) => {
      const root = read.get(tree);
      return root.kind === 'some' && root.value.direction === 'rtl';
    });
    def.rule({ when: (read) => read.get(hidden), style: tw('hidden') });
    const accessible = asAccessible();
    accessible.role('group');
    accessible.part(TREE_FAMILY, { key: props.nodeKey });
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: TREE_FAMILY, role: 'item', key: props.nodeKey },
    });
    accessible.state('hidden', hidden);
    return { hidden, rtl };
  },
});

const treeGroup = definePrototype({
  name: 'base-tree-group',
  setup() {
    asTreeGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default treeGroup;
