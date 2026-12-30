import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputOtpRoot, type InputOtpRootExposes } from '@proto.ui/prototypes-base/input-otp';
import { projectBase, useBaseVisual } from '../field/base-projection';
import { BRUTALIST_DISABLED_TOKENS } from '../style';
import { useOtpRootVisual, type BrutalistInputOtpRootProps } from './visual';

const prototype = definePrototype({
  name: 'brutalist-input-otp-root',
  setup(def) {
    const { disabled } = asInputOtpRoot().stateHandles!;
    def.props.define({ invalid: { type: 'boolean', default: false, empty: 'fallback' } });
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-2 font-sans font-medium text-foreground'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(`${BRUTALIST_DISABLED_TOKENS} cursor-not-allowed`)),
      });
    });
    useOtpRootVisual(disabled);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<BrutalistInputOtpRootProps, InputOtpRootExposes>(
  prototype,
  asInputOtpRoot.modules
);
