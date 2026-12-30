import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupOverlayCommand } from '../behaviors/overlay-command';
import { TREE_CONTEXT, TREE_FAMILY, entryOf, isExpanded, rootOf } from './shared';
import type { TreeToggleHookResult } from './types';

export const asTreeToggle: AsHook<TreeToggleHookResult> = defineAsHook<TreeToggleHookResult>({
  name: 'as-tree-toggle',
  setup(def) {
    def.anatomy.claim(TREE_FAMILY, { role: 'toggle' });
    const props = def.props.define({ nodeKey: { type: 'string', default: '' } });
    const tree = def.context.consumeOptional(TREE_CONTEXT);
    const expanded = def.derive<boolean>('expanded', (read) =>
      isExpanded(read.get(tree), read.get(props.nodeKey))
    );
    const rtl = def.derive<boolean>('rtl', (read) => {
      const root = read.get(tree);
      return root.kind === 'some' && root.value.direction === 'rtl';
    });
    const command = setupOverlayCommand(
      def,
      def.derive<boolean>('treeDisabled', (read) => {
        const root = read.get(tree);
        return (
          (root.kind === 'some' && root.value.disabled) ||
          entryOf(root, read.get(props.nodeKey))?.disabled === true
        );
      })
    );
    const click = def.expose.event<void>('click');
    const activate = def.action('activate', (run) => {
      run.set(command.pressed, false);
      if (run.get(command.disabled)) return;
      run.emit(click, undefined);
      if (run.get(tree).kind === 'none') return;
      rootOf(run).call('requestExpanded', run.get(props.nodeKey), !run.get(expanded));
    });
    def.event.on('press.commit', activate);
    def.expose.state('expanded', expanded);
    return { ...command, expanded, rtl };
  },
});

const treeToggle = definePrototype({
  name: 'base-tree-toggle',
  setup() {
    asTreeToggle();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default treeToggle;
