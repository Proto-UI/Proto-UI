import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupAlertDialogContent } from '@proto.ui/prototypes-base/alert-dialog/content/proto';
import { setupDialogRing } from '../dialog/paint';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { ALERT_PANEL } from './recipes';

const alertDialogContent = definePrototype({
  name: 'shadcn-alert-dialog-content',
  setup(def) {
    const { open } = setupAlertDialogContent(def, { enterDuration: 150, leaveDuration: 150 });
    const props = def.props.define({
      size: { type: 'enum', options: ['default', 'sm'], default: 'default', empty: 'fallback' },
    });
    const style = setupShadcnProfilePaint04(def, ALERT_PANEL, 'new-york-v4');
    const ringed = def.derive<boolean>('ringed', () => true);
    setupDialogRing(def, style, ringed);
    def.rule({
      when: () => true,
      style: tw(
        'fixed z-50 left-[var(--proto-ui-available-region-center-x,50%)] top-[var(--proto-ui-available-region-center-y,50%)] -translate-x-1/2 -translate-y-1/2 w-full max-h-[calc(var(--proto-ui-available-region-height,100%)_-_2rem)] overflow-y-auto grid outline-none transition-opacity'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(props.size) === 'default',
      style: tw('max-w-[min(32rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(props.size) === 'default',
      style: tw('max-w-[min(28rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'sm',
      style: tw('max-w-[min(20rem,calc(var(--proto-ui-available-region-width,100%)_-_2rem))]'),
    });
    def.rule({
      when: (read) => read.get(open),
      style: tw('animate-in fade-in-0 zoom-in-95'),
    });
    def.rule({
      when: (read) => !read.get(open),
      style: tw('animate-out fade-out-0 zoom-out-95'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogContent;
