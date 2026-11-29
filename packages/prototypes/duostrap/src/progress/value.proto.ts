import { definePrototype, tw } from '@proto.ui/core';
import {
  type ProgressPartProps,
  type ProgressPartExposes,
  asProgressValue,
} from '@proto.ui/prototypes-base/progress';
export default definePrototype<ProgressPartProps, ProgressPartExposes>({
  name: 'duostrap-progress-value',
  modules: asProgressValue.modules,
  setup(def) {
    const inherited = asProgressValue();
    def.feedback.style.use(
      tw('ms-auto text-[14px] leading-[20px] font-normal tabular-nums text-foreground')
    );
    return inherited.render;
  },
});
