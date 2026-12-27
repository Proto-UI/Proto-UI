import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type AxisSample,
} from '@proto.ui/core/authoring';
import { isFiniteNumber } from '../progress/range';
import { SLIDER_CONTEXT, SLIDER_FAMILY } from './authoring';
import { setupSliderFacts } from './part';
import type { SliderPartHookResult } from './types';

export const asSliderTrack: AsHook<SliderPartHookResult> = defineAsHook<SliderPartHookResult>({
  name: 'as-slider-track',
  setup(def) {
    def.anatomy.claim(SLIDER_FAMILY, { role: 'track' });
    const facts = setupSliderFacts(def);
    const context = def.context.consume(SLIDER_CONTEXT);
    /** This Track's pointer owns the Root's present interaction. */
    const accepted = def.state.define<boolean>('accepted', { initialize: () => false });
    /** The Root session this Track's accepted pointer belongs to. */
    const acceptedSession = def.state.define<number>('acceptedSession', { initialize: () => 0 });
    const pendingSeek = def.state.define<boolean>('pendingSeek', { initialize: () => false });
    const pendingPosition = def.state.define<number>('pendingPosition', { initialize: () => 0 });

    const requestAt = (run: ActionContext, position: number) => {
      const root = run.get(context);
      const span = root.max - root.min;
      // The bounds are finite and ordered. A span that overflows has bounds of opposite sign, so
      // this combination keeps each product finite and cannot overflow their sum.
      const next = isFiniteNumber(span)
        ? root.min + position * span
        : root.min * (1 - position) + root.max * position;
      const roots = run.anatomy.order.partsOf(SLIDER_FAMILY, 'root');
      if (roots.length === 1) roots.at(0).call('requestValue', next);
    };
    const seekPending = def.action('seekPending', (run) => {
      if (!run.get(pendingSeek)) return;
      const position = run.get(pendingPosition);
      run.set(pendingSeek, false);
      const root = run.get(context);
      if (
        run.get(accepted) &&
        run.get(acceptedSession) === root.session &&
        root.interactionPhase === 'active'
      ) {
        requestAt(run, position);
      } else run.set(accepted, false);
    });
    def.observe([pendingSeek], seekPending);
    const onAxis = def.action<[AxisSample], void>('onAxis', (run, sample) => {
      const roots = run.anatomy.order.partsOf(SLIDER_FAMILY, 'root');
      if (sample.phase === 'cancel') {
        const owned = run.get(accepted);
        const currentSession = run.get(context).session;
        run.set(accepted, false);
        if (owned && run.get(acceptedSession) === currentSession && roots.length === 1)
          roots.at(0).call('cancelInteraction');
        return;
      }
      const position = run.get(facts.orientation) === 'vertical' ? sample.ratioY : sample.ratioX;
      if (sample.phase === 'start') {
        const thumbs = run.anatomy.order.partsOf(SLIDER_FAMILY, 'thumb');
        if (roots.length !== 1 || thumbs.length !== 1) return;
        if (run.get(context).interactionPhase === 'active') return;
        run.set(acceptedSession, run.get(context).session);
        run.set(accepted, true);
        roots.at(0).call('beginInteraction');
        thumbs.at(0).focusSelf({ reason: 'pointer' });
        run.set(pendingPosition, position);
        run.set(pendingSeek, true);
        return;
      }
      const root = run.get(context);
      if (!run.get(accepted) || run.get(acceptedSession) !== root.session) return;
      if (root.interactionPhase !== 'active') {
        run.set(accepted, false);
        return;
      }
      requestAt(run, position);
      if (sample.phase !== 'end') return;
      run.set(accepted, false);
      if (roots.length === 1) roots.at(0).call('commitValue');
    });
    def.view.axis({
      mode: facts.orientation,
      direction: facts.direction,
      reverse: def.derive<boolean>('upward', (read) => read.get(facts.orientation) === 'vertical'),
      disabled: facts.disabled,
      readOnly: facts.readOnly,
      // An interaction that the Root ended must not go on with the pointer that is still down.
      epoch: def.derive<number>('session', (read) => read.get(context).session),
      // The runtime attaches an axis only through a family, also when every region is this part.
      family: SLIDER_FAMILY,
      inputRole: 'track',
      geometryRole: 'track',
      onSample: onAxis,
    });
    return facts;
  },
});

const sliderTrack = definePrototype({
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
  name: 'base-slider-track',
  setup() {
    asSliderTrack();
    return (r) => r.slot();
  },
});

export default sliderTrack;
