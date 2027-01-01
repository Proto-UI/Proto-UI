import {
  defineAsHook,
  definePrototype,
  delay,
  number,
  text,
  type ActionContext,
  type AsHook,
  type Definition,
  type NumberFormatOptions,
  type ReadContext,
  type Renderer,
} from '@proto.ui/core/authoring';
import { setupFieldPolicy } from '../field/control-setup';
import { isFiniteNumber } from '../progress/range';
import { NUMBER_FIELD_FAMILY, NUMBER_FIELD_STEP_CONTEXT } from './authoring';
import { NUMBER_FIELD_AUTHORING_CONTEXT, type NumberFieldContext } from './authoring-context';
import { fitNumberFieldValue } from './range';

const FORMAT_TEXT = { type: 'string', optional: true } as const;
const FORMAT_COUNT = { type: 'number', optional: true } as const;

/**
 * The root owns the number and the text that is being typed. Only a request moves the number, and
 * a controlled owner answers it. What is typed stands until an edit ends.
 */
function setupNumberFieldRoot(def: Definition) {
  def.anatomy.claim(NUMBER_FIELD_FAMILY, { role: 'root' });
  const props = def.props.define({
    value: { type: 'number', optional: true, empty: 'accept' },
    defaultValue: { type: 'number', default: 0, empty: 'accept' },
    min: { type: 'number', default: 0, empty: 'accept' },
    max: { type: 'number', default: 100, empty: 'accept' },
    step: { type: 'number', default: 1, empty: 'fallback' },
    snapToStep: { type: 'boolean', default: true, empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    allowEmpty: { type: 'boolean', default: false, empty: 'fallback' },
    locale: { type: 'string', default: '', empty: 'fallback' },
    formatOptions: {
      type: 'object',
      optional: true,
      fields: {
        style: FORMAT_TEXT,
        currency: FORMAT_TEXT,
        currencyDisplay: FORMAT_TEXT,
        currencySign: FORMAT_TEXT,
        useGrouping: { type: 'boolean', optional: true },
        minimumIntegerDigits: FORMAT_COUNT,
        minimumFractionDigits: FORMAT_COUNT,
        maximumFractionDigits: FORMAT_COUNT,
        minimumSignificantDigits: FORMAT_COUNT,
        maximumSignificantDigits: FORMAT_COUNT,
        signDisplay: FORMAT_TEXT,
      },
    },
    scrub: { type: 'boolean', default: false, empty: 'fallback' },
    scrubSteps: { type: 'number', default: 100, empty: 'fallback' },
    direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
  });
  const policy = setupFieldPolicy(def, props);
  const step = def.derive<number>('step', (read) => {
    const given = read.get(props.step);
    return given > 0 ? given : 1;
  });

  const value = def.state.define<number>('value', { initialize: () => 0 });
  const empty = def.state.define<boolean>('empty', { initialize: () => false });
  const initialValue = def.state.define<number>('initialValue', { initialize: () => 0 });
  const initialEmpty = def.state.define<boolean>('initialEmpty', { initialize: () => false });
  const typed = def.state.define<string>('typed', { initialize: () => '' });
  /** The typed text stands for the number until the edit ends. */
  const edited = def.state.define<boolean>('edited', { initialize: () => false });
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const editRevision = def.state.define<number>('editRevision', { initialize: () => 0 });
  const requests = def.state.define<number>('requests', { initialize: () => 0 });
  const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
  const scrubStart = def.state.define<number>('scrubStart', { initialize: () => 0 });
  const scrubStartEmpty = def.state.define<boolean>('scrubStartEmpty', { initialize: () => false });
  const scrubbed = def.state.define<boolean>('scrubbed', { initialize: () => false });
  const scrubProposal = def.state.define<number>('scrubProposal', { initialize: () => 0 });
  /** False after the view has gone. A root that has no view yet already takes a number. */
  const live = def.state.define<boolean>('numberLive', { initialize: () => true });
  /** A commit that waits for the owner: of whatever it answers, or only of a changed number. */
  const waiting = def.state.define<'none' | 'always' | 'moved'>('commitWaiting', {
    initialize: () => 'none',
  });
  const commitFrom = def.state.define<number>('commitFrom', { initialize: () => 0 });
  const commitFromEmpty = def.state.define<boolean>('commitFromEmpty', { initialize: () => false });
  const answered = def.state.define<number>('commitAnswered', { initialize: () => 0 });

  const options = (read: ReadContext): NumberFormatOptions => {
    const given = read.get(props.formatOptions);
    return given.kind === 'present' ? given.value : {};
  };
  const formatted = def.derive<string>('formatted', (read) =>
    read.get(empty) ? '' : number.format(read.get(value), read.get(props.locale), options(read))
  );
  const draft = def.derive<string>('draft', (read) =>
    read.get(edited) || read.get(composing) ? read.get(typed) : read.get(formatted)
  );
  const formatInvalid = def.derive<boolean>(
    'formatInvalid',
    (read) => !number.canFormat(read.get(props.locale), options(read))
  );
  /** A maximum below the minimum counts as the minimum. */
  const upper = def.derive<number | null>('upperBound', (read) => {
    const max = read.get(props.max);
    const min = read.get(props.min);
    return max !== null && min !== null && max < min ? min : max;
  });
  def.expose.state('value', value);
  def.expose.state('empty', empty);
  def.expose.state('draft', draft);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('dragging', dragging);
  def.expose.state('formatInvalid', formatInvalid);
  const valueChange = def.expose.event<{ value: number | null }>('valueChange');
  const valueCommit = def.expose.event<{ value: number | null }>('valueCommit');

  def.context.provide(NUMBER_FIELD_STEP_CONTEXT, (read) => {
    const blocked = read.get(disabled) || read.get(readOnly) || read.get(composing);
    const min = read.get(props.min);
    const max = read.get(upper);
    const amount = read.get(value);
    const known = !read.get(empty);
    return {
      incrementDisabled: blocked || (known && max !== null && amount >= max),
      decrementDisabled: blocked || (known && min !== null && amount <= min),
    };
  });
  def.context.provide(
    NUMBER_FIELD_AUTHORING_CONTEXT,
    (read): NumberFieldContext => ({
      value: read.get(empty) ? null : read.get(value),
      readout: read.get(value),
      initialValue: read.get(initialEmpty) ? null : read.get(initialValue),
      draft: read.get(draft),
      min: read.get(props.min),
      max: read.get(upper),
      step: read.get(step),
      disabled: read.get(disabled),
      readOnly: read.get(readOnly),
      controlDisabled: read.get(props.disabled),
      controlReadOnly: read.get(props.readOnly),
      controlRequired: read.get(props.required),
      required: read.get(policy.required),
      label: read.get(props.ariaLabel),
      name: read.get(props.name),
      formatted: read.get(formatted),
      scrub: read.get(props.scrub),
      direction: read.get(props.direction),
      composing: read.get(composing),
      editRevision: read.get(editRevision),
      requests: read.get(requests),
    })
  );

  const fit = (run: ActionContext, amount: number) =>
    fitNumberFieldValue(
      amount,
      run.get(props.min),
      run.get(upper),
      run.get(step),
      run.get(props.snapToStep)
    );
  const isControlled = (run: ActionContext) => run.get(props.value).kind === 'present';
  const isOpen = (run: ActionContext) => run.get(live) && !run.get(disabled) && !run.get(readOnly);
  const differs = (run: ActionContext, toEmpty: boolean, next: number) =>
    toEmpty !== run.get(empty) || (!toEmpty && next !== run.get(value));
  const accept = (run: ActionContext, toEmpty: boolean, next: number) => {
    if (!toEmpty) run.set(value, next);
    run.set(empty, toEmpty);
  };
  const propose = (run: ActionContext, toEmpty: boolean, next: number) => {
    if (run.get(props.value).kind === 'omitted') accept(run, toEmpty, next);
    run.set(requests, run.get(requests) + 1);
    run.emit(valueChange, { value: toEmpty ? null : next });
  };
  /** Another source than the editor decides on the number, so its composition is over. */
  const endEdit = (run: ActionContext) => {
    if (run.get(composing)) run.set(editRevision, run.get(editRevision) + 1);
    run.set(composing, false);
    run.set(edited, false);
  };

  const answer = def.task<[], void>(
    'awaitCommitAnswer',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(answered, task.get(answered) + 1);
    }
  );
  const dropCommit = (run: ActionContext) => {
    run.set(waiting, 'none');
    run.cancel(answer);
  };
  def.observe(
    answered,
    def.action('commitAnswer', (run) => {
      const kind = run.get(waiting);
      if (kind === 'none') return;
      run.set(waiting, 'none');
      if (kind === 'moved' && !differs(run, run.get(commitFromEmpty), run.get(commitFrom))) return;
      run.emit(valueCommit, { value: run.get(empty) ? null : run.get(value) });
    })
  );
  /** A commit carries what the owner accepted, so it waits until the owner had its turn. */
  const awaitCommit = (
    run: ActionContext,
    kind: 'always' | 'moved',
    fromEmpty: boolean,
    from: number
  ) => {
    if (run.get(waiting) === 'none') {
      run.set(commitFromEmpty, fromEmpty);
      run.set(commitFrom, from);
    }
    run.set(
      waiting,
      kind === 'always' ? 'always' : run.get(waiting) === 'always' ? 'always' : kind
    );
    run.start(answer);
  };
  const emitCommit = (run: ActionContext) => {
    run.emit(valueCommit, { value: run.get(empty) ? null : run.get(value) });
  };

  /** Ends a drag. An uncontrolled number goes back to where the drag began. */
  const undoScrub = (run: ActionContext, notify: boolean) => {
    if (!run.get(dragging)) return;
    run.set(dragging, false);
    run.set(scrubbed, false);
    run.set(edited, false);
    if (isControlled(run)) return;
    const toEmpty = run.get(scrubStartEmpty);
    const start = run.get(scrubStart);
    if (!differs(run, toEmpty, start)) return;
    if (notify) propose(run, toEmpty, start);
    else accept(run, toEmpty, start);
  };

  // Methods, so a listener of the field can read and ask too.
  def.expose.method(
    'getValue',
    def.action<[], number | null>('getValue', (run) => (run.get(empty) ? null : run.get(value))),
    { disposed: null }
  );
  def.expose.method(
    'requestValue',
    def.action<[number | null], boolean>('requestValue', (run, next) => {
      if (!isOpen(run) || run.get(composing)) return false;
      undoScrub(run, true);
      run.set(edited, false);
      if (next === null) {
        if (run.get(empty)) return false;
        propose(run, true, 0);
        return true;
      }
      if (!isFiniteNumber(next)) return false;
      const fitted = fit(run, next);
      if (!differs(run, false, fitted)) return false;
      propose(run, false, fitted);
      return true;
    }),
    { disposed: false }
  );
  def.expose.action(
    'requestInput',
    def.action<[text: string, composing?: boolean], boolean>(
      'requestInput',
      (run, content, keeps = false) => {
        if (!isOpen(run)) return false;
        undoScrub(run, true);
        const changed = run.get(edited) || content !== run.get(draft);
        run.set(edited, changed);
        run.set(typed, content);
        run.set(composing, keeps);
        if (keeps || !changed) return true;
        const read = number.parse(content, run.get(props.locale), options(run));
        if (!isFiniteNumber(read)) return true;
        const fitted = fit(run, read);
        if (differs(run, false, fitted)) propose(run, false, fitted);
        return true;
      }
    )
  );
  def.expose.action(
    'commitValue',
    def.action<[], void>('commitValue', (run) => {
      if (!isOpen(run) || run.get(composing)) return;
      const content = run.get(typed);
      const wasEdited = run.get(edited);
      const read = number.parse(content, run.get(props.locale), options(run));
      const clears = wasEdited && text.trim(content) === '' && run.get(props.allowEmpty);
      const fitted = fit(run, isFiniteNumber(read) ? read : run.get(value));
      const asks = wasEdited && (clears || isFiniteNumber(read)) && differs(run, clears, fitted);
      run.set(edited, false);
      if (!asks) {
        if (run.get(waiting) === 'none') emitCommit(run);
        else awaitCommit(run, 'always', false, 0);
        return;
      }
      const waits = isControlled(run);
      if (waits) awaitCommit(run, 'always', run.get(empty), run.get(value));
      propose(run, clears, fitted);
      if (!waits) emitCommit(run);
    })
  );
  def.expose.action(
    '__toBound',
    def.action<[boolean], void>('toBound', (run, high) => {
      const bound = high ? run.get(upper) : run.get(props.min);
      if (bound === null || !isOpen(run) || run.get(composing)) return;
      undoScrub(run, true);
      run.set(edited, false);
      const next = fit(run, bound);
      const asks = differs(run, false, next);
      const waits = asks && isControlled(run);
      if (waits) awaitCommit(run, 'always', run.get(empty), run.get(value));
      if (asks) propose(run, false, next);
      if (!waits) emitCommit(run);
    })
  );
  def.expose.action(
    'stepBy',
    def.action<[number], boolean>('stepBy', (run, direction) => {
      if (!isOpen(run) || run.get(composing)) return false;
      if (!isFiniteNumber(direction) || direction === 0) return false;
      undoScrub(run, true);
      run.set(edited, false);
      // An empty field begins at the value nearest to zero.
      const next = fit(run, run.get(empty) ? 0 : run.get(value) + direction * run.get(step));
      if (!differs(run, false, next)) return false;
      const waits = isControlled(run);
      if (waits) awaitCommit(run, 'moved', run.get(empty), run.get(value));
      propose(run, false, next);
      if (!waits) emitCommit(run);
      return true;
    })
  );
  def.expose.action(
    'beginScrub',
    def.action<[], boolean>('beginScrub', (run) => {
      if (!isOpen(run) || !run.get(props.scrub) || run.get(composing) || run.get(dragging))
        return false;
      run.set(scrubStart, run.get(value));
      run.set(scrubStartEmpty, run.get(empty));
      run.set(scrubbed, false);
      run.set(dragging, true);
      run.set(edited, false);
      return true;
    })
  );
  def.expose.action(
    'scrubBy',
    def.action<[number], boolean>('scrubBy', (run, total) => {
      if (!isOpen(run) || !run.get(dragging) || !isFiniteNumber(total)) return false;
      if (total === 0 && !run.get(scrubbed)) return false;
      const start = run.get(scrubStartEmpty) ? fit(run, 0) : run.get(scrubStart);
      const steps = run.get(props.scrubSteps) > 0 ? run.get(props.scrubSteps) : 100;
      const next = fit(run, start + total * steps * run.get(step));
      if (!isFiniteNumber(next)) return false;
      const earlier = run.get(scrubbed);
      if (earlier && next === run.get(scrubProposal)) return false;
      run.set(scrubbed, true);
      run.set(scrubProposal, next);
      run.set(edited, false);
      // The owner may still hold an earlier proposal, so the way back to its number is a new one.
      if (!differs(run, false, next) && !(earlier && isControlled(run))) return false;
      propose(run, false, next);
      return true;
    })
  );
  def.expose.action(
    'endScrub',
    def.action<[], boolean>('endScrub', (run) => {
      if (!run.get(live) || !run.get(dragging)) return false;
      const asked = run.get(scrubbed);
      const fromEmpty = run.get(scrubStartEmpty);
      const from = run.get(scrubStart);
      run.set(dragging, false);
      run.set(scrubbed, false);
      run.set(edited, false);
      if (!asked || !isOpen(run)) return true;
      if (isControlled(run)) awaitCommit(run, 'moved', fromEmpty, from);
      else if (differs(run, fromEmpty, from)) emitCommit(run);
      return true;
    })
  );
  def.expose.action(
    'cancelScrub',
    def.action<[], boolean>('cancelScrub', (run) => {
      if (!run.get(live) || !run.get(dragging)) return false;
      undoScrub(run, true);
      return true;
    })
  );
  def.expose.action(
    'resetValue',
    def.action<[], boolean>('resetValue', (run) => {
      if (!run.get(live)) return false;
      dropCommit(run);
      run.set(dragging, false);
      run.set(scrubbed, false);
      run.set(composing, false);
      run.set(edited, false);
      run.set(editRevision, run.get(editRevision) + 1);
      const toEmpty = run.get(initialEmpty);
      const next = fit(run, run.get(initialValue));
      if (isControlled(run)) run.emit(valueChange, { value: toEmpty ? null : next });
      else accept(run, toEmpty, next);
      return true;
    })
  );

  const syncPolicy = def.action('syncNumberPolicy', (run) => {
    run.set(disabled, run.get(policy.disabled));
    run.set(readOnly, run.get(policy.readOnly));
    if (!run.get(disabled) && !run.get(readOnly)) return;
    dropCommit(run);
    undoScrub(run, true);
    run.set(composing, false);
    run.set(edited, false);
    run.set(editRevision, run.get(editRevision) + 1);
  });
  def.observe([policy.disabled, policy.readOnly], syncPolicy);
  const follow = (run: ActionContext) => {
    const owner = run.get(props.value);
    const next = owner.kind === 'present' ? owner.value : run.get(empty) ? null : run.get(value);
    accept(run, next === null, fit(run, next ?? 0));
    endEdit(run);
  };
  def.observe(
    props.value,
    def.action('followOwner', (run) => {
      const owner = run.get(props.value);
      const own = owner.kind === 'present' && owner.value === run.get(scrubProposal);
      if (!(own && run.get(scrubbed))) undoScrub(run, true);
      follow(run);
    })
  );
  def.observe(
    [props.min, props.max, props.step, props.snapToStep],
    def.action('followBounds', (run) => {
      undoScrub(run, true);
      follow(run);
    })
  );
  def.observe(
    [props.locale, props.formatOptions],
    def.action('followFormat', (run) => {
      undoScrub(run, true);
      endEdit(run);
    })
  );
  const stopScrub = def.action('stopScrub', (run) => undoScrub(run, true));
  def.observe([props.scrub, props.scrubSteps, props.direction], stopScrub);
  def.anatomy.subscribeParts(
    NUMBER_FIELD_FAMILY,
    'label',
    def.action('labelLeft', (run) => {
      if (run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'label').length === 0)
        undoScrub(run, true);
    })
  );
  def.lifecycle.onCreated(
    def.action('initNumber', (run) => {
      const owner = run.get(props.value);
      const first = owner.kind === 'present' ? owner.value : run.get(props.defaultValue);
      accept(run, first === null, fit(run, first ?? 0));
      run.set(initialEmpty, first === null);
      run.set(initialValue, run.get(value));
      run.set(disabled, run.get(policy.disabled));
      run.set(readOnly, run.get(policy.readOnly));
    })
  );
  def.lifecycle.onMounted(
    def.action('mountNumber', (run) => {
      run.set(live, true);
      run.set(waiting, 'none');
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountNumber', (run) => {
      undoScrub(run, false);
      endEdit(run);
      run.set(waiting, 'none');
      run.set(live, false);
    })
  );
  return { value, empty, draft, disabled, readOnly, dragging, formatInvalid };
}

export const asNumberFieldRoot: AsHook<ReturnType<typeof setupNumberFieldRoot>> = defineAsHook({
  name: 'as-number-field-root',
  setup: setupNumberFieldRoot,
  projectHandle: (captured) =>
    ({ ...captured, render: (renderer: Renderer) => renderer.slot() }) as never,
});

export default definePrototype({
  name: 'base-number-field-root',
  setup() {
    asNumberFieldRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
