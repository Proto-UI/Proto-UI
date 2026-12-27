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

export const asPopoverClose: AsHook<OverlayCommand> = defineAsHook<OverlayCommand>({
  name: 'as-popover-close',
  setup(def) {
    def.anatomy.claim(POPOVER_FAMILY, { role: 'close' });
    const popover = def.context.consumeOptional(POPOVER_CONTEXT);
    const familyDisabled = def.derive<boolean>('popoverDisabled', (read) => {
      const facts = read.get(popover);
      return facts.kind === 'some' && facts.value.disabled;
    });
    const command = setupOverlayCommand(def, familyDisabled);

    const request = (run: ActionContext, source: 'keyboard' | 'pointer') => {
      run.set(command.pressed, false);
      if (run.get(command.disabled) || run.get(popover).kind === 'none') return;
      const roots = run.anatomy.order.partsOf(POPOVER_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('request', false, 'close.press', source);
    };
    asAccessible().action(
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

const popoverClose = definePrototype({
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
  name: 'base-popover-close',
  setup() {
    asPopoverClose();
    return (r) => r.slot();
  },
});

export default popoverClose;
