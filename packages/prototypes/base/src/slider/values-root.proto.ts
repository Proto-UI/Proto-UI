import {
  asAccessible,
  asControlLabel,
  defineAsHook,
  definePrototype,
  delay,
  list,
  type ActionContext,
  type AsHook,
  type Renderer,
} from '@proto.ui/core/authoring';
import { FIELD_LABEL_PAIR } from '../field/authoring';
import { reportChoices } from '../field/choice-report';
import { setupFieldControl, setupFieldPolicy } from '../field/control-setup';
import { clamp, isFiniteNumber, percentage, quantize } from '../progress/range';
import { SLIDER_VALUES_CONTEXT, SLIDER_VALUES_FAMILY } from './values-authoring';
import {
  collide,
  constrainSlot,
  finiteValues,
  isStepKey,
  isValuesKey,
  keyValue,
  nearestSlot,
  sameValues,
  slotsMapped,
  sortedValues,
} from './values-numeric';
import type { SliderValuesRootHookResult } from './values-types';

export const asSliderValuesRoot: AsHook<SliderValuesRootHookResult> =
  defineAsHook<SliderValuesRootHookResult>({
    name: 'as-slider-values-root',
    setup(def) {
      def.anatomy.claim(SLIDER_VALUES_FAMILY, { role: 'root' });
      const props = def.props.define({
        value: { type: 'number-list', optional: true, empty: 'fallback' },
        defaultValue: { type: 'number-list', optional: true, empty: 'fallback' },
        min: { type: 'number', default: 0, empty: 'fallback' },
        max: { type: 'number', default: 100, empty: 'fallback' },
        step: { type: 'number', default: 1, empty: 'fallback' },
        largeStep: { type: 'number', default: 10, empty: 'fallback' },
        minStepsBetweenValues: { type: 'number', default: 0, empty: 'fallback' },
        thumbCollisionBehavior: {
          type: 'enum',
          options: ['push', 'swap', 'none'],
          default: 'push',
          empty: 'fallback',
        },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
        orientation: {
          type: 'enum',
          options: ['horizontal', 'vertical'],
          default: 'horizontal',
          empty: 'fallback',
        },
        direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
        ariaLabel: { type: 'string', default: '', empty: 'fallback' },
      });

      /** The owner's values, in the order the owner gave them. */
      const values = def.state.define<number[]>('values', {
        // Any list of finite numbers.
        constraints: { minLength: 0 },
        initialize: (read) => {
          const owned = read.get(props.value);
          if (owned.kind === 'present') return list.copy(owned.value);
          const given = read.get(props.defaultValue);
          return given.kind === 'present' ? list.copy(given.value) : [read.get(props.min)];
        },
      });
      const initial = def.state.define<number[]>('initialValues', {
        initialize: (read) => list.copy(read.get(values)),
      });
      const displayValues = def.derive<number[]>('displayValues', (read) =>
        sortedValues(read.get(values))
      );

      const problem = def.derive<string>('problem', (read) => {
        const min = read.get(props.min);
        const max = read.get(props.max);
        const step = read.get(props.step);
        const large = read.get(props.largeStep);
        const apart = read.get(props.minStepsBetweenValues);
        if (!isFiniteNumber(min) || !isFiniteNumber(max) || min > max) return 'invalid-bounds';
        if (!isFiniteNumber(step) || step <= 0) return 'invalid-step';
        if (!isFiniteNumber(large) || large < 0) return 'invalid-large-step';
        if (!isFiniteNumber(apart) || apart < 0 || !isFiniteNumber(step * apart))
          return 'invalid-minimum-steps';
        return finiteValues(read.get(values)) ? '' : 'invalid-values';
      });
      const ready = def.derive<boolean>('ready', (read) => read.get(problem) === '');
      /** Why the last request came to nothing. */
      const refusal = def.state.define<string>('refusal', { initialize: () => '' });
      const diagnostic = def.derive<string>('diagnostic', (read) => {
        const now = read.get(problem);
        return now === '' ? read.get(refusal) : now;
      });
      /** The names of the Thumbs' slots, as the Thumbs last told them. */
      const slots = def.state.define<string[]>('slots', { initialize: () => [] });
      const editable = def.derive<boolean>(
        'editable',
        (read) => read.get(ready) && slotsMapped(read.get(slots), list.length(read.get(values)))
      );

      const mounted = def.state.define<boolean>('valuesMounted', { initialize: () => false });
      const interacting = def.state.define<boolean>('interacting', { initialize: () => false });
      const activeIndex = def.state.define<number>('activeIndex', { initialize: () => -1 });
      const session = def.state.define<number>('session', { initialize: () => 0 });
      const start = def.state.define<number[]>('sessionStart', { initialize: () => [] });
      /** The Track's pointer owns the present interaction. */
      const pointer = def.state.define<boolean>('pointer', { initialize: () => false });
      /** The pointer holds a Thumb at this place, from 0 to 1. Below 0 it seeks. */
      const grabbed = def.state.define<number>('grabbed', { initialize: () => -1 });

      // The last list this Root asked for. An owner that has not taken it may still hear its commit.
      const proposal = def.state.define<number[]>('proposal', { initialize: () => [] });
      const proposalIndex = def.state.define<number>('proposalIndex', { initialize: () => -1 });
      const proposalReason = def.state.define<string>('proposalReason', { initialize: () => '' });
      const uncommitted = def.state.define<boolean>('uncommitted', { initialize: () => false });

      const focused = def.state.define<boolean>('groupFocused', { initialize: () => false });
      // Every Thumb of a disabled group is disabled.
      const focusSelf = def.action('focusSelf', (run) => {
        const thumbs = run.anatomy.order
          .partsOf(SLIDER_VALUES_FAMILY, 'thumb')
          .where('disabled', false);
        if (thumbs.length > 0) thumbs.at(0).focusSelf();
      });
      const own = {
        disabled: def.derive<boolean>(
          'ownDisabled',
          (read) => read.get(props.disabled) || !read.get(ready)
        ),
        readOnly: props.readOnly,
        required: props.required,
      };
      const policy = setupFieldPolicy(def, own);
      const openChoices = def.state.define<number>('openChoices', { initialize: () => 0 });
      const chosenFrom = def.state.define<number[]>('chosenFrom', { initialize: () => [] });

      const accessible = asAccessible();
      accessible.role('group');
      accessible.name(props.ariaLabel);
      accessible.state('disabled', policy.disabled);
      def.context.provide(SLIDER_VALUES_CONTEXT, (read) => ({
        values: list.copy(read.get(displayValues)),
        editable: read.get(editable),
        min: read.get(props.min),
        max: read.get(props.max),
        disabled: read.get(policy.disabled),
        readOnly: read.get(policy.readOnly),
        orientation: read.get(props.orientation),
        direction: read.get(props.direction),
        label: read.get(props.ariaLabel),
        interacting: read.get(interacting),
        activeIndex: read.get(activeIndex),
        session: read.get(session),
      }));

      // The owner hears of a request after the group has followed it, unless its view is gone.
      const valueChange = def.expose.event<{
        value: number[];
        activeThumbIndex: number;
        reason: string;
      }>('valueChange');
      const valueCommit = def.expose.event<{
        value: number[];
        activeThumbIndex: number;
        reason: string;
      }>('valueCommit');
      const views = def.state.define<number>('valuesViews', { initialize: () => 0 });
      const askedView = def.state.define<number>('askedView', { initialize: () => 0 });
      const tellChange = def.state.define<boolean>('tellChange', { initialize: () => false });
      const tellCommit = def.state.define<boolean>('tellCommit', { initialize: () => false });
      const requests = def.state.define<number>('valueRequests', { initialize: () => 0 });
      def.observe(
        requests,
        def.action('tellOwner', (run) => {
          const change = run.get(tellChange);
          const commit = run.get(tellCommit);
          run.set(tellChange, false);
          run.set(tellCommit, false);
          if (!run.get(mounted) || run.get(askedView) !== run.get(views)) return;
          const index = run.get(proposalIndex);
          const reason = run.get(proposalReason);
          if (change)
            run.emit(valueChange, {
              value: list.copy(run.get(proposal)),
              activeThumbIndex: index,
              reason,
            });
          if (commit)
            run.emit(valueCommit, {
              value: list.copy(run.get(proposal)),
              activeThumbIndex: index,
              reason,
            });
        })
      );
      const tell = (run: ActionContext) => {
        run.set(askedView, run.get(views));
        run.set(requests, run.get(requests) + 1);
      };

      const limits = (run: ActionContext) => ({
        min: run.get(props.min),
        max: run.get(props.max),
        step: run.get(props.step),
        gap: run.get(props.step) * run.get(props.minStepsBetweenValues),
      });
      const refuses = (run: ActionContext) =>
        !run.get(mounted) ||
        !run.get(ready) ||
        run.get(policy.disabled) ||
        run.get(policy.readOnly);
      const thumbAt = (run: ActionContext, index: number) =>
        run.anatomy.order
          .partsOf(SLIDER_VALUES_FAMILY, 'thumb')
          .where('__locked', false)
          .indexOfState('index', index);

      const endSession = (run: ActionContext) => {
        if (run.get(interacting) || run.get(uncommitted)) run.set(session, run.get(session) + 1);
        run.set(interacting, false);
        run.set(pointer, false);
        run.set(activeIndex, -1);
        run.set(uncommitted, false);
      };
      const begin = (run: ActionContext, index: number) => {
        run.set(start, list.copy(run.get(displayValues)));
        run.set(uncommitted, false);
        run.set(activeIndex, index);
        run.set(interacting, true);
      };
      const propose = (
        run: ActionContext,
        next: readonly number[],
        index: number,
        reason: string
      ) => {
        const previous = run.get(values);
        if (sameValues(next, previous)) return;
        if (run.get(openChoices) === 0) run.set(chosenFrom, list.copy(previous));
        if (run.get(props.value).kind === 'omitted') run.set(values, list.copy(next));
        run.set(refusal, '');
        run.set(proposal, list.copy(next));
        run.set(proposalIndex, index);
        run.set(proposalReason, reason);
        run.set(uncommitted, true);
        run.set(activeIndex, index);
        run.set(openChoices, run.get(openChoices) + 1);
        run.set(tellChange, true);
        tell(run);
      };
      const resetValue = def.action<[], boolean>('resetValue', (run) => {
        if (!run.get(mounted) || !run.get(ready)) return false;
        endSession(run);
        const before = run.get(requests);
        propose(run, run.get(initial), -1, 'reset');
        // A reset waits for no commit, and the Field does not take it for a choice.
        run.set(uncommitted, false);
        run.set(openChoices, 0);
        return run.get(requests) !== before;
      });
      def.expose.action('resetValue', resetValue);
      const field = setupFieldControl<number[]>(
        def,
        {
          reset: resetValue,
          focus: focusSelf,
          value: values,
          initialValue: initial,
          focused,
          composing: def.derive<boolean>('valuesComposing', () => false),
          ...own,
        },
        policy
      );
      reportChoices(def, field, {
        proposals: openChoices,
        moved: def.derive<boolean>(
          'valuesMoved',
          (read) => !sameValues(read.get(values), read.get(chosenFrom))
        ),
      });
      const commit = (run: ActionContext) => {
        if (run.get(uncommitted)) {
          run.set(tellCommit, true);
          tell(run);
        }
        endSession(run);
      };
      const proposeSlot = (run: ActionContext, index: number, wanted: number, reason: string) => {
        if (!run.get(editable) || thumbAt(run, index) < 0) {
          run.set(refusal, 'invalid-thumb-mapping');
          return;
        }
        const next = constrainSlot(run.get(displayValues), index, wanted, limits(run));
        if (next.problem === '') propose(run, next.values, index, reason);
        else run.set(refusal, next.problem);
      };
      const moveTo = (run: ActionContext, wanted: number) => {
        const index = run.get(activeIndex);
        if (!run.get(editable) || thumbAt(run, index) < 0) {
          run.set(refusal, 'invalid-thumb-mapping');
          return;
        }
        // A controlled owner may not answer. The drag then goes on from what it asked for last.
        const next = collide(
          run.get(props.thumbCollisionBehavior),
          run.get(uncommitted) ? sortedValues(run.get(proposal)) : run.get(displayValues),
          run.get(start),
          index,
          wanted,
          limits(run)
        );
        if (next.problem !== '') run.set(refusal, next.problem);
        else if (thumbAt(run, next.index) < 0) run.set(refusal, 'invalid-thumb-mapping');
        else propose(run, next.values, next.index, 'interaction');
      };

      // Limits that make no sense leave nothing to read.
      def.expose.action(
        'getValue',
        def.action<[], number[]>('getValue', (run) =>
          run.get(ready) ? list.copy(run.get(values)) : []
        )
      );
      def.expose.action(
        'getDisplayValue',
        def.action<[], number[]>('getDisplayValue', (run) =>
          run.get(ready) ? list.copy(run.get(displayValues)) : []
        )
      );
      def.expose.action(
        'requestValues',
        def.action<[readonly number[]], boolean>('requestValues', (run, next) => {
          if (refuses(run)) return false;
          if (!finiteValues(next)) {
            run.set(refusal, 'invalid-value-entry');
            return false;
          }
          const before = run.get(requests);
          propose(run, next, -1, 'imperative');
          return run.get(requests) !== before;
        })
      );
      def.expose.action(
        'requestThumbValue',
        def.action<[number, number], boolean>('requestThumbValue', (run, index, next) => {
          if (refuses(run)) return false;
          const before = run.get(requests);
          proposeSlot(run, index, next, 'input');
          return run.get(requests) !== before;
        })
      );
      def.expose.action(
        'requestKeyboardValue',
        def.action<[number, string, boolean], boolean>(
          'requestKeyboardValue',
          (run, index, key, shift) => {
            if (refuses(run) || !isValuesKey(key)) return false;
            const before = run.get(requests);
            const amount =
              shift || !isStepKey(key) ? run.get(props.largeStep) : run.get(props.step);
            const wanted = keyValue(
              run.get(displayValues),
              index,
              key,
              amount,
              run.get(props.direction) === 'rtl',
              limits(run)
            );
            proposeSlot(run, index, wanted, 'keyboard');
            if (run.get(requests) === before) return false;
            commit(run);
            return true;
          }
        )
      );
      def.expose.action(
        'beginInteraction',
        def.action<[index?: number], boolean>('beginInteraction', (run, index = -1) => {
          if (refuses(run) || run.get(interacting) || index < -1 || index % 1 !== 0) return false;
          if (index >= 0 && (!run.get(editable) || thumbAt(run, index) < 0)) return false;
          // Without an index the interaction is about the whole list.
          begin(run, index >= 0 ? index : -1);
          return true;
        })
      );
      def.expose.action(
        'requestInteractionValue',
        def.action<[number], boolean>('requestInteractionValue', (run, next) => {
          if (refuses(run) || !run.get(interacting)) return false;
          const before = run.get(requests);
          moveTo(run, next);
          return run.get(requests) !== before;
        })
      );
      def.expose.action(
        'commitValue',
        def.action<[], boolean>('commitValue', (run) => {
          if (refuses(run)) return false;
          const before = run.get(requests);
          commit(run);
          return run.get(requests) !== before;
        })
      );
      def.expose.action(
        'cancelInteraction',
        def.action<[], boolean>('cancelInteraction', (run) => {
          if (!run.get(mounted)) return false;
          endSession(run);
          return true;
        })
      );

      // The Track's pointer.
      const place = (fraction: number) => clamp(fraction, 0, 1);
      const valueAt = (run: ActionContext, fraction: number) => {
        const min = run.get(props.min);
        const max = run.get(props.max);
        const at = place(fraction);
        // Bounds whose span overflows have opposite signs, so this sum cannot overflow.
        const value = isFiniteNumber(max - min)
          ? min + at * (max - min)
          : min * (1 - at) + max * at;
        return quantize(value, min, max, run.get(props.step));
      };
      const focusActive = (run: ActionContext) => {
        const thumbs = run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'thumb');
        const active = thumbs.indexOfState('index', run.get(activeIndex));
        if (active >= 0) thumbs.at(active).focusSelf({ reason: 'pointer' });
      };
      const drag = (run: ActionContext, position: number, travel: number) => {
        const before = run.get(activeIndex);
        const held = run.get(grabbed);
        moveTo(run, valueAt(run, held < 0 ? position : held + travel));
        if (run.get(activeIndex) !== before) focusActive(run);
      };
      def.expose.action(
        '__press',
        def.action<[number, number], void>('pressTrack', (run, position, origin) => {
          if (refuses(run) || !run.get(editable) || run.get(interacting)) return;
          const thumbs = run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'thumb');
          const shown = run.get(displayValues);
          const free = thumbs.where('__locked', false).values('__slot');
          const index =
            origin < 0
              ? nearestSlot(shown, free, position, limits(run))
              : thumbs.at(origin).get('__locked')
                ? -1
                : thumbs.at(origin).get('index');
          if (index < 0) return;
          begin(run, index);
          run.set(pointer, true);
          run.set(
            grabbed,
            origin < 0
              ? -1
              : percentage(list.at(shown, index, 0), run.get(props.min), run.get(props.max)) / 100
          );
          focusActive(run);
          if (origin < 0) moveTo(run, valueAt(run, position));
        })
      );
      def.expose.action(
        '__drag',
        def.action<[number, number], void>('dragTrack', (run, position, travel) => {
          if (run.get(pointer)) drag(run, position, travel);
        })
      );
      def.expose.action(
        '__release',
        def.action<[number, number], void>('releaseTrack', (run, position, travel) => {
          if (!run.get(pointer)) return;
          drag(run, position, travel);
          commit(run);
        })
      );
      def.expose.action(
        '__abandon',
        def.action<[], void>('abandonTrack', (run) => {
          if (run.get(pointer)) endSession(run);
        })
      );

      // The Thumbs. Each tells the Root when its slot or its own policy changes.
      const syncThumbs = (run: ActionContext) => {
        run.set(
          slots,
          list.copy(run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'thumb').values('__slot'))
        );
        const index = run.get(activeIndex);
        if (index >= 0 && (!run.get(editable) || thumbAt(run, index) < 0)) endSession(run);
      };
      def.expose.action('__syncThumbs', def.action<[], void>('syncThumbs', syncThumbs));

      // The host reports the end of one focus before the start of the next. Read both afterwards,
      // so that a step between two Thumbs is no blur of the group.
      const focusTick = def.state.define<number>('focusTick', { initialize: () => 0 });
      const readFocusLater = def.task<[], void>(
        'readValuesFocus',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          const waited = await task.await(delay, 0);
          if (waited.kind === 'ok') task.set(focusTick, task.get(focusTick) + 1);
        }
      );
      def.observe(
        focusTick,
        def.action('takeValuesFocus', (run) => {
          const now =
            run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'thumb').where('focused', true).length >
            0;
          const left = run.get(focused) && !now;
          run.set(focused, now);
          if (left) field.notify(run, 'blur');
        })
      );
      def.expose.action(
        '__focusMoved',
        def.action<[], void>('valuesFocusMoved', (run) => {
          if (run.get(mounted)) run.start(readFocusLater);
        })
      );
      def.expose.action('focusSelf', focusSelf);
      asControlLabel().target(focusSelf, FIELD_LABEL_PAIR);
      def.anatomy.subscribeParts(
        SLIDER_VALUES_FAMILY,
        'thumb',
        def.action('valuesThumbsMoved', (run) => {
          syncThumbs(run);
          if (run.get(mounted)) run.start(readFocusLater);
        })
      );
      // A removed Track cannot finish its own interaction.
      def.anatomy.subscribeParts(SLIDER_VALUES_FAMILY, 'track', (run, parts) => {
        if (parts.length === 0 && run.get(pointer)) endSession(run);
      });

      def.observe(
        props.value,
        def.action('takeValues', (run) => {
          const next = run.get(props.value);
          // An owner that lets go leaves the values as they are.
          if (next.kind !== 'present') return;
          const resized = list.length(next.value) !== list.length(run.get(values));
          run.set(values, list.copy(next.value));
          if (resized) endSession(run);
        })
      );
      def.observe(
        [
          props.min,
          props.max,
          props.step,
          props.largeStep,
          props.minStepsBetweenValues,
          props.thumbCollisionBehavior,
          props.orientation,
          props.direction,
        ],
        def.action('takeLimits', endSession)
      );
      def.observe(
        [policy.disabled, policy.readOnly],
        def.action('takePolicy', (run) => {
          endSession(run);
          run.set(openChoices, 0);
        })
      );
      def.lifecycle.onMounted(
        def.action('mountValues', (run) => {
          run.set(mounted, true);
          run.set(focused, false);
          // A choice of an earlier view is no longer waiting for its owner.
          run.set(openChoices, 0);
          syncThumbs(run);
        })
      );
      def.lifecycle.onUnmounted(
        def.action('unmountValues', (run) => {
          run.set(mounted, false);
          run.set(views, run.get(views) + 1);
          endSession(run);
        })
      );

      def.expose.state('values', values);
      def.expose.state('displayValues', displayValues);
      def.expose.state('disabled', policy.disabled);
      def.expose.state('readOnly', policy.readOnly);
      def.expose.state('ready', ready);
      def.expose.state('diagnostic', diagnostic);
      def.expose.state('activeIndex', activeIndex);
      def.expose.state('interacting', interacting);
      return {
        orientation: props.orientation,
        direction: props.direction,
        values,
        displayValues,
        disabled: policy.disabled,
        readOnly: policy.readOnly,
        ready,
        diagnostic,
        activeIndex,
        interacting,
        render: (renderer: Renderer) => renderer.slot(),
      };
    },
    projectHandle(captured) {
      return {
        ...captured,
        render: (renderer: Renderer) => renderer.slot(),
      } as unknown as SliderValuesRootHookResult;
    },
  });

const sliderValuesRoot = definePrototype({
  name: 'base-slider-values-root',
  setup() {
    asSliderValuesRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderValuesRoot;
