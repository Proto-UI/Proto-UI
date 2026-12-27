import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type PressCommitFacts,
} from '@proto.ui/core/authoring';
import { setupOverlayCommand, type OverlayCommand } from '../behaviors/overlay-command';
import { POPOVER_CONTEXT, POPOVER_FAMILY } from './authoring';

export type { OverlayCommand };

export const asPopoverTrigger: AsHook<OverlayCommand> = defineAsHook<OverlayCommand>({
  name: 'as-popover-trigger',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'trigger' });
    const popover = def.context.consumeOptional(POPOVER_CONTEXT);
    const familyDisabled = def.derive<boolean>('popoverDisabled', (read) => {
      const facts = read.get(popover);
      return facts.kind === 'some' && facts.value.disabled;
    });
    const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
    const hasPopup = def.state.define<'dialog'>('hasPopup', { initialize: () => 'dialog' });
    const syncPopover = def.action('syncPopover', (run) => {
      const facts = run.get(popover);
      run.set(expanded, facts.kind === 'some' && facts.value.open);
    });
    def.observe(popover, syncPopover);
    def.lifecycle.onCreated(syncPopover);
    const command = setupOverlayCommand(def, familyDisabled);

    const request = (run: ActionContext, source: 'keyboard' | 'pointer') => {
      run.set(command.pressed, false);
      const facts = run.get(popover);
      if (run.get(command.disabled) || facts.kind === 'none') return;
      const roots = run.anatomy.order.partsOf(POPOVER_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('request', !facts.value.open, 'trigger.press', source);
    };
    const accessible = asAccessible();
    accessible.state('expanded', expanded);
    accessible.state('hasPopup', hasPopup);
    accessible.relation('controls', {
      target: { kind: 'part', family: POPOVER_FAMILY, role: 'content', key: 'content' },
    });
    accessible.action(
      'activate',
      def.action('activate', (run) => request(run, 'pointer'))
    );
    def.event.on(
      'press.commit',
      def.action<[PressCommitFacts], void>('pressCommit', (run, press) =>
        request(run, press.key === '' ? 'pointer' : 'keyboard')
      )
    );
    return command;
  },
});

const popoverTrigger = definePrototype({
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
  name: 'base-popover-trigger',
  setup() {
    asPopoverTrigger();
    return (r) => r.slot();
  },
});

export default popoverTrigger;
