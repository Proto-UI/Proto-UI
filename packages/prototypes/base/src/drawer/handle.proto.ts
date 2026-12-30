import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  tw,
  type AccessibleRoleValue,
  type AsHook,
  type Focusable,
  type InputReadContext,
  type KeyFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';
import { bindHandleInput } from './handle-input';
import { contentContext as DRAWER_CONTENT_CONTEXT, createDrawerPartId } from './shared';
import type { DrawerSide } from './types';

type Handle = { side: StateHandle<string>; focusVisible: Focusable['focusVisible'] };
const expand = { bottom: 'ArrowUp', top: 'ArrowDown', left: 'ArrowRight', right: 'ArrowLeft' };
const collapse = { bottom: 'ArrowDown', top: 'ArrowUp', left: 'ArrowLeft', right: 'ArrowRight' };

export const asDrawerHandle: AsHook<Handle> = defineAsHook<Handle>({
  name: 'as-drawer-handle',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'handle' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: 'Resize drawer', empty: 'fallback' },
    });
    const root = def.context.consumeOptional(DRAWER_CONTEXT);
    const content = def.context.consumeOptional(DRAWER_CONTENT_CONTEXT);
    const disabled = def.state.define<boolean>('disabled', { initialize: () => true });
    const decorative = def.state.define<boolean>('decorativeHandle', { initialize: () => true });
    const side = def.state.define<string>('side', { initialize: () => 'bottom' });
    const focus = asFocusable();
    focus.configure({
      disabled: def.derive<boolean>(
        'focusDisabled',
        (read) => read.get(disabled) || read.get(decorative)
      ),
    });
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', focus.focusSelf);
    const accessible = asAccessible();
    accessible.role(
      def.derive<AccessibleRoleValue>('handleRole', (read) =>
        read.get(decorative) ? 'presentation' : 'separator'
      )
    );
    accessible.tree({ hidden: decorative });
    accessible.name(props.a11yLabel);
    accessible.state('disabled', disabled);
    accessible.relation('controls', {
      target: def.derive<string>('controls', (read) => {
        const owner = read.get(root);
        return owner.kind === 'some' ? createDrawerPartId(owner.value.rootId, 'content') : '';
      }),
    });
    const syncInput = bindHandleInput();
    const sync = def.action('syncHandle', (run) => {
      const current = run.get(content);
      if (current.kind === 'none') {
        run.set(disabled, true);
        syncInput(undefined, true);
        return;
      }
      const model = current.value;
      const intrinsic = model.extentMode === 'intrinsic';
      const off =
        !model.open ||
        model.disabled ||
        !model.extentValid ||
        run.get(props.disabled) ||
        (intrinsic && !model.dismissible);
      run.set(side, model.side);
      run.set(decorative, intrinsic);
      run.set(disabled, off);
      syncInput(model, off);
    });
    def.observe([content, props.disabled], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onUpdated(sync);

    const handlesKey = (read: InputReadContext, event: KeyFacts) => {
      if (!read.get(focus.focused) || read.get(disabled) || read.get(decorative)) return false;
      if (event.altKey || event.ctrlKey || event.metaKey) return false;
      const edge = read.get(side) as DrawerSide;
      return (
        event.key === 'Home' ||
        event.key === 'End' ||
        event.key === expand[edge] ||
        event.key === collapse[edge]
      );
    };
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('resize', (run, event) => {
        if (!handlesKey(run, event)) return;
        const current = run.get(content);
        if (current.kind === 'none') return;
        const { snapPoints, snapPoint, side, dismissible } = current.value;
        let index = 0;
        while (index < snapPoints.length && snapPoints[index] !== snapPoint) index++;
        if (index === snapPoints.length) index = -1;
        let next: number;
        if (event.key === 'Home') next = snapPoints[0];
        else if (event.key === 'End') next = snapPoints[snapPoints.length - 1];
        else if (event.key === expand[side])
          next = snapPoints[index + 1 < snapPoints.length ? index + 1 : snapPoints.length - 1];
        else next = index > 0 ? snapPoints[index - 1] : dismissible ? 0 : snapPoints[0];
        if (next === 0) {
          const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
          if (roots.length > 0)
            roots.at(0).call('requestFromCommand', false, 'handle.dismiss', 'keyboard');
        } else {
          const panels = run.anatomy.order.partsOf(DRAWER_FAMILY, 'content');
          if (panels.length === 0) return;
          // requestSnapPoint 是布局 hook 已有的同步方法。
          const request = panels.at(0).getExpose('requestSnapPoint');
          if (typeof request === 'function') request(next, 'keyboard');
        }
      }),
      { preventDefault: handlesKey }
    );
    return { side, focusVisible: focus.focusVisible };
  },
});

export const handleStyle = {
  base: tw('select-none rounded-full'),
  focus: tw('ring-2'),
  edges: {
    bottom: tw('absolute z-10 top-1 left-1/2 -translate-x-1/2 h-2 w-12 cursor-ns-resize'),
    top: tw('absolute z-10 bottom-1 left-1/2 -translate-x-1/2 h-2 w-12 cursor-ns-resize'),
    left: tw('absolute z-10 right-1 top-1/2 -translate-y-1/2 h-12 w-2 cursor-ew-resize'),
    right: tw('absolute z-10 left-1 top-1/2 -translate-y-1/2 h-12 w-2 cursor-ew-resize'),
  },
};

export default definePrototype({
  name: 'base-drawer-handle',
  setup(def) {
    const { side, focusVisible } = asDrawerHandle();
    def.rule({ when: () => true, style: handleStyle.base });
    def.rule({ when: (read) => read.get(focusVisible), style: handleStyle.focus });
    def.rule({ when: (read) => read.get(side) === 'bottom', style: handleStyle.edges.bottom });
    def.rule({ when: (read) => read.get(side) === 'top', style: handleStyle.edges.top });
    def.rule({ when: (read) => read.get(side) === 'left', style: handleStyle.edges.left });
    def.rule({ when: (read) => read.get(side) === 'right', style: handleStyle.edges.right });
    return (r) => r.slot();
  },
});
