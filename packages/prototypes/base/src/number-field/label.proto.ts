import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type AxisSample,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { NUMBER_FIELD_FAMILY } from './authoring';
import {
  NUMBER_FIELD_AUTHORING_CONTEXT,
  type NumberFieldContextData,
} from './authoring-context';

export interface NumberFieldLabelHookResult {
  readonly scrub: StateHandle<boolean>;
}

function setup(def: Definition) {
  def.anatomy.claim(NUMBER_FIELD_FAMILY, { role: 'label' });
  asAccessible().part(NUMBER_FIELD_FAMILY, { key: 'label' });
  const context = def.context.consumeOptional<NumberFieldContextData>(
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
  const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
    if (sample.phase === 'cancel') {
      // Detaching the Label retires its own axis session; the Root cancels the
      // active scrub from its part subscription while this instance has no domain.
      if (sample.reason === 'target-detached' || sample.reason === 'disposed') return;
      const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('cancelScrub');
      return;
    }
    const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
    if (sample.phase === 'start') {
      if (roots.length > 0) roots.at(0).call('beginScrub');
      return;
    }
    if (roots.length === 0) return;
    roots.at(0).call('scrubBy', sample.totalX);
    if (sample.phase === 'end') roots.at(0).call('endScrub');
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
  def.lifecycle.onUnmounted(
    def.action('clearLabelScrub', (run) => {
      run.set(scrub, false);
    })
  );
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
