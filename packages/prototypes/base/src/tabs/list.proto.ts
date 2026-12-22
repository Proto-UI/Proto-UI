import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { TABS_AUTHORING_CONTEXT, TABS_FAMILY } from './shared';
import type { TabsListHookResult } from './types';

export const asTabsList: AsHook<TabsListHookResult> = defineAsHook<TabsListHookResult>({
  name: 'as-tabs-list',
  setup(def) {
    def.anatomy.claim(TABS_FAMILY, { role: 'list' });
    const props = def.props.define({
      orientation: { type: 'enum', options: ['horizontal', 'vertical'], default: 'horizontal' },
      loop: { type: 'boolean', default: false },
      a11yLabel: { type: 'string', default: '' },
    });
    const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
      initialize: (read) => read.get(props.orientation),
    });
    const label = def.state.define<string>('a11yLabel', {
      initialize: (read) => read.get(props.a11yLabel),
    });
    const context = def.context.consumeOptional(TABS_AUTHORING_CONTEXT);
    const roving = def.view.focusRoving({
      navigation: 'arrow',
      orientation,
      loop: props.loop,
      entry: 'manual',
    });
    const sync = def.action('syncContext', (run) => {
      const consumed = run.get(context);
      const nextOrientation =
        consumed.kind === 'some' ? consumed.value.orientation : run.get(props.orientation);
      run.set(orientation, nextOrientation);
      run.set(label, run.get(props.a11yLabel));
      roving.focusSelected();
    });
    def.observe([context, props.orientation, props.a11yLabel], sync);
    def.lifecycle.onCreated(sync);

    const focusFirst = def.action('focusFirst', () => roving.focusFirst());
    const focusLast = def.action('focusLast', () => roving.focusLast());
    const focusNext = def.action('focusNext', () => roving.focusNext());
    const focusPrev = def.action('focusPrev', () => roving.focusPrev());
    const focusSelected = def.action('focusSelected', () => roving.focusSelected());

    const keyDown = def.action<[KeyFacts], void>('keyDown', (run, event) => {
      if (event.key === 'Home') roving.focusFirst();
      else if (event.key === 'End') roving.focusLast();
      else if (run.get(orientation) === 'horizontal' && event.key === 'ArrowRight')
        roving.focusNext();
      else if (run.get(orientation) === 'horizontal' && event.key === 'ArrowLeft')
        roving.focusPrev();
      else if (run.get(orientation) === 'vertical' && event.key === 'ArrowDown') roving.focusNext();
      else if (run.get(orientation) === 'vertical' && event.key === 'ArrowUp') roving.focusPrev();
    });
    def.event.onGlobal('key.down', keyDown, {
      preventDefault: (read, event) =>
        event.key === 'Home' ||
        event.key === 'End' ||
        (read.get(orientation) === 'horizontal' &&
          (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) ||
        (read.get(orientation) === 'vertical' &&
          (event.key === 'ArrowDown' || event.key === 'ArrowUp')),
    });

    const accessible = asAccessible();
    accessible.role('tablist');
    accessible.name(label);
    def.expose.state('orientation', orientation);
    def.expose.state('a11yLabel', label);
    def.expose.action('focusFirst', focusFirst);
    def.expose.action('focusLast', focusLast);
    def.expose.action('focusNext', focusNext);
    def.expose.action('focusPrev', focusPrev);
    def.expose.action('focusSelected', focusSelected);
    return { focusFirst, focusLast, focusNext, focusPrev, focusSelected };
  },
});

const tabsList = definePrototype({
  name: 'base-tabs-list',
  setup() {
    asTabsList();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsList;
