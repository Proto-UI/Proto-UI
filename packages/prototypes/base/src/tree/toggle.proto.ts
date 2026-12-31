import { defineAsHook, definePrototype, list, type AsHook } from '@proto.ui/core/authoring';
import { setupOverlayCommand } from '../behaviors/overlay-command';
import { TREE_CONTEXT, TREE_FAMILY, isExpanded } from './shared';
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
    const selected = def.derive<boolean>('selected', (read) => {
      const root = read.get(tree);
      const key = read.get(props.nodeKey);
      return root.kind === 'some' && key !== '' && root.value.value === key;
    });
    const rtl = def.derive<boolean>('rtl', (read) => {
      const root = read.get(tree);
      return root.kind === 'some' && root.value.direction === 'rtl';
    });
    const unavailable = def.derive<boolean>('unavailable', (read) => {
      const root = read.get(tree);
      return (
        root.kind === 'some' &&
        (root.value.disabled || list.contains(root.value.disabledKeys, read.get(props.nodeKey)))
      );
    });
    const command = setupOverlayCommand(def, unavailable);
    const click = def.expose.event<void>('click');
    def.event.on(
      'press.commit',
      def.action('activate', (run) => {
        run.set(command.pressed, false);
        if (!run.get(command.disabled)) run.emit(click, undefined);
      })
    );
    // A listener of `click` may disable the Toggle, so the request asks again after it.
    const request = def.action('requestToggle', (run) => {
      if (run.get(command.disabledInput) || run.get(unavailable)) return;
      if (run.get(tree).kind === 'none') return;
      run.anatomy.order
        .partsOf(TREE_FAMILY, 'root')
        .at(0)
        .call('requestExpanded', run.get(props.nodeKey), !run.get(expanded));
    });
    def.event.on('press.commit', request);
    def.expose.state('expanded', expanded);
    return { ...command, expanded, selected, rtl };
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
