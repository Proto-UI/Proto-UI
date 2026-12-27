import type { NumberFieldPartProps } from './types';
import type { NumberFieldLabelExposes } from './types';
import {
  defineAsHook,
  definePrototype,
  tw,
  type DefHandle,
  type RendererHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asAccessible, asAxisInput } from '@proto.ui/hooks';
import {
  NUMBER_FIELD_CONTEXT,
  NUMBER_FIELD_FAMILY,
  numberFieldMethod,
  type NumberFieldContext,
} from './shared';
function setup(def: DefHandle<{}>) {
  def.anatomy.claim(NUMBER_FIELD_FAMILY, { role: 'label' });
  asAccessible().part(NUMBER_FIELD_FAMILY, { key: 'label' });
  const input = asAxisInput();
  input.configure({ anatomy: NUMBER_FIELD_FAMILY, inputRole: 'label', geometryRole: 'label' });
  const scrub = def.state.bool('scrub', false);
  def.rule({
    when: (w) => w.state(scrub).eq(true),
    intent: (i) => i.feedback.style.use(tw('cursor-ew-resize select-none')),
  });
  let accepted = false;
  let cancelOwner: (() => unknown) | null = null;
  const cancelActive = () => {
    const cancel = cancelOwner;
    accepted = false;
    cancelOwner = null;
    cancel?.();
  };
  input.on((run, sample) => {
    if (sample.phase === 'cancel') {
      // Retain only the scoped semantic cancellation command, never a host
      // target. Detaching this Label must still end its original Root session.
      cancelActive();
      return;
    }
    if (sample.phase === 'start') {
      let owner: ReturnType<typeof run.anatomy.partsOf>[number] | undefined;
      try {
        owner = run.anatomy.partsOf(NUMBER_FIELD_FAMILY, 'root')[0];
      } catch (error) {
        if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
      }
      const cancel = owner?.getExpose('cancelScrub');
      cancelOwner = typeof cancel === 'function' ? () => cancel() : null;
      accepted = !!numberFieldMethod(run, 'beginScrub');
      if (!accepted) cancelOwner = null;
      return;
    }
    if (!accepted) return;
    if (sample.phase === 'end') {
      accepted = false;
      cancelOwner = null;
      numberFieldMethod(run, 'scrubBy', sample.totalDelta);
      numberFieldMethod(run, 'endScrub');
      return;
    }
    numberFieldMethod(run, 'scrubBy', sample.totalDelta);
  });
  const sync = (run: RunHandle<NumberFieldPartProps>) => {
    let c: NumberFieldContext | null = null;
    try {
      c = run.context.read(NUMBER_FIELD_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code !== 'CONTEXT_DISCONNECTED') throw error;
    }
    if (!c) {
      scrub.set(false, 'reason: number label disconnected');
      input.sync({ disabled: true });
      return;
    }
    const enabled = c.scrub && !c.disabled && !c.readOnly && !c.composing;
    scrub.set(enabled, 'reason: number label scrub affordance');
    input.sync({
      axis: 'horizontal',
      direction: c.direction,
      disabled: !enabled,
      readOnly: c.readOnly,
    });
  };
  def.context.subscribe(NUMBER_FIELD_CONTEXT, sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onUnmounted(cancelActive);
  def.lifecycle.onBeforeDispose(cancelActive);
  return (r: RendererHandle<any>) => r.slot();
}
export const asNumberFieldLabel = defineAsHook<NumberFieldPartProps, NumberFieldLabelExposes>({
  name: 'as-number-field-label',
  setup,
});
export default definePrototype<NumberFieldPartProps, NumberFieldLabelExposes>({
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
  name: 'base-number-field-label',
  setup,
});
