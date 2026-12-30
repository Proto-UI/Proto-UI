import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type ActionContext,
  type AsHook,
  type AxisSample,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { NUMBER_FIELD_FAMILY } from './authoring';
import {
  NUMBER_FIELD_AUTHORING_CONTEXT,
  type NumberFieldContext,
} from './authoring-context';

export interface NumberFieldLabelHookResult {
  readonly scrub: StateHandle<boolean>;
}

function setup(def: Definition) {
  def.anatomy.claim(NUMBER_FIELD_FAMILY, { role: 'label' });
  asAccessible().part(NUMBER_FIELD_FAMILY, { key: 'label' });
  const context = def.context.consumeOptional<NumberFieldContext>(
    NUMBER_FIELD_AUTHORING_CONTEXT
  );
  const scrub = def.state.define<boolean>('scrub', { initialize: () => false });
  def.rule({
    when: (read) => read.get(scrub),
    style: tw('cursor-ew-resize select-none'),
  });
  const enabled = def.derive<boolean>('scrubEnabled', (read) => {
    const c = read.get(context);
    return (
      c.kind === 'some' &&
      c.value.scrub &&
      !c.value.disabled &&
      !c.value.readOnly &&
      !c.value.composing
    );
  });
  const direction = def.derive<'ltr' | 'rtl'>('scrubDirection', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.direction : 'ltr';
  });
  const axisReadOnly = def.derive<boolean>('scrubReadOnly', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.readOnly : false;
  });
  const sync = def.action('syncLabel', (run) => {
    run.set(scrub, run.get(enabled));
  });
  def.observe(context, sync);
  def.lifecycle.onCreated(sync);
  const cancelRun = (run: ActionContext) => {
    try {
      const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('cancelScrub');
    } catch (error) {
      if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
    }
  };
  const cancelActive = def.action('cancelActive', (run) => {
    cancelRun(run);
  });
  const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
    if (sample.phase === 'cancel') {
      cancelRun(run);
      return;
    }
    if (sample.phase === 'start') {
      try {
        const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('beginScrub');
      } catch (error) {
        if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
      }
      return;
    }
    try {
      const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('scrubBy', sample.totalX);
      if (sample.phase === 'end') roots.at(0).call('endScrub');
    } catch (error) {
      if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
    }
  });
  def.view.axis({
    mode: 'horizontal',
    direction,
    disabled: def.derive<boolean>('scrubAxisDisabled', (read) => !read.get(enabled)),
    readOnly: axisReadOnly,
    family: NUMBER_FIELD_FAMILY,
    inputRole: 'label',
    geometryRole: 'label',
    onSample: onAxis,
  });
  def.lifecycle.onUnmounted(cancelActive);
  def.lifecycle.onBeforeDispose(cancelActive);
  return { scrub };
}

export const asNumberFieldLabel: AsHook<NumberFieldLabelHookResult> =
  defineAsHook<NumberFieldLabelHookResult>({
    name: 'as-number-field-label',
    setup,
    projectHandle(_captured, result) {
      return { ...result, render: (r: { slot(): unknown }) => r.slot() };
    },
  });

export default definePrototype({
  name: 'base-number-field-label',
  setup() {
    asNumberFieldLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
