import {
  asAccessible,
  asFocusable,
  asTrigger,
  createAnatomyFamily,
  createContextKey,
  type Definition,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';

export const NUMBER_FIELD_FAMILY = createAnatomyFamily('base-number-field', {
  roles: {
    root: {
      states: { dragging: 'boolean' },
      actions: {
        stepBy: ['number'],
        beginScrub: [],
        scrubBy: ['number'],
        endScrub: [],
        cancelScrub: [],
        requestInput: ['string', 'boolean'],
        __toBound: ['boolean'],
        commitValue: [],
        resetValue: [],
      },
    },
    input: {},
    increment: {},
    decrement: {},
    label: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    input: { min: 1, max: 1 },
    increment: { min: 0, max: 1 },
    decrement: { min: 0, max: 1 },
    label: { min: 0, max: 1 },
  },
  relations: ['input', 'increment', 'decrement', 'label'].map((child) => ({
    kind: 'contains' as const,
    parent: 'root',
    child,
  })),
});
/** What the step buttons need to know, apart from the numbers that change while typing. */
export const NUMBER_FIELD_STEP_CONTEXT = createContextKey<{
  incrementDisabled: boolean;
  decrementDisabled: boolean;
}>('base-number-field-step');

export interface NumberFieldStepHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly focusVisible: Focusable['focusVisible'];
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
}

export function setupNumberFieldStep(
  def: Definition,
  role: 'increment' | 'decrement'
): NumberFieldStepHookResult {
  def.anatomy.claim(NUMBER_FIELD_FAMILY, { role });
  asTrigger();
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const hovered = def.state.define<boolean>('stepPointerHovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('stepPointerPressed', { initialize: () => false });
  const focus = asFocusable();
  focus.configure({ disabled });
  def.expose.state('disabled', disabled);
  def.expose.state('focusVisible', focus.focusVisible);
  const context = def.context.consume(NUMBER_FIELD_STEP_CONTEXT);
  const increment = role === 'increment';
  const sync = def.action('syncStep', (run) => {
    const policy = run.get(context);
    const off = increment ? policy.incrementDisabled : policy.decrementDisabled;
    run.set(disabled, off);
    if (off) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.observe(context, sync);
  def.lifecycle.onCreated(sync);
  const clear = def.action('clearStep', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clear);
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.event.on('press.cancel', clear);
  def.event.on(
    'pointer.enter',
    def.action('hoverStep', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.down',
    def.action('pressStep', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('releaseStep', (run) => run.set(pressed, false))
  );
  def.event.onGlobal(
    'key.down',
    def.action('stepSpace', () => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
    }
  );
  const activate = def.action('activateStep', (run) => {
    run.set(pressed, false);
    if (run.get(disabled)) return;
    const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
    if (roots.length > 0) roots.at(0).call('stepBy', increment ? 1 : -1);
  });
  def.event.on('press.commit', activate);
  const a = asAccessible();
  a.role('button');
  a.nameFromContent();
  a.state('disabled', disabled);
  a.action('activate', activate);
  return { disabled, focusVisible: focus.focusVisible, hovered, pressed };
}
