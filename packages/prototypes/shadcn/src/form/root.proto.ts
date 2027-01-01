import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import type { FormRootExposes } from '@proto.ui/prototypes-base/form';
import { asFormRoot } from '@proto.ui/prototypes-base/form/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import type { ShadcnFormRootProps } from './types';

/** Policy and layout of a Form of this library, and not the FormProvider of react-hook-form. */
export default definePrototype({
  name: 'shadcn-form-root',
  setup(def) {
    asFormRoot();
    const scope = setupShadcnStyleScope04(def);
    const close = def.derive<boolean>('formClose', (read) => {
      const style = read.get(scope);
      return style === 'inherit' || style === 'nova' || style === 'lyra' || style === 'mira';
    });
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 flex-col text-foreground') });
    def.rule({ when: (read) => read.get(close), style: tw('gap-5') });
    def.rule({ when: (read) => !read.get(close), style: tw('gap-6') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnFormRootProps, FormRootExposes>;
