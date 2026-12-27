import { setupSelectStyle } from './style';
import { SHADCN_STYLE_SCOPE, type ShadcnStyleId } from '../style-scope';
import { definePrototype, delay, type DelayTask, type RendererHandle, tw } from '@proto.ui/core';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import type { ShadcnSelectItemExposes, ShadcnSelectItemProps } from './types';
import {
  SELECT_ITEM_INDICATOR_STYLE,
  SELECT_ITEM_SURFACE,
  SELECT_TRANSLUCENT_STYLES,
} from './recipes';

function renderCheck(
  renderer: Pick<RendererHandle<ShadcnSelectItemProps>, 'svg' | 'el'>,
  selected: boolean,
  profile: ShadcnStyleId
) {
  const px = profile === 'mira' || profile === 'sera' ? 14 : 16;
  return renderer.el(
    'span',
    {
      style: SELECT_ITEM_INDICATOR_STYLE[profile],
    },
    selected
      ? renderer.svg.root(
          {
            viewBox: '0 0 24 24',
            'aria-hidden': 'true',
            width: px,
            height: px,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          },
          renderer.svg.path({ d: 'm20 6-11 11-5-5' })
        )
      : null
  );
}

const selectItem = definePrototype<ShadcnSelectItemProps, ShadcnSelectItemExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-select-item',
  setup(def) {
    const style = setupSelectStyle(def);
    // P-SHADCN-SELECT-ITEM-BASE-INHERITANCE,
    // P-SHADCN-SELECT-ITEM-CURRENT-BASE-DEVIATIONS
    const state = asSelectItem().stateHandles;
    if (!state) throw new Error('[shadcn-select-item] Select Item must project option states.');
    const { disabled, focused, focusVisible, pressed, active, selected } = state;

    // P-SHADCN-SELECT-ITEM-CURRENT-VISUAL-SURFACE
    def.feedback.style.use(
      tw('relative flex w-full cursor-default items-center outline-none select-none')
    );
    def.rule({
      when: (w) => w.state(style).eq('new-york-v4'),
      // The row reserves its inline-end space for the check indicator with
      // logical inline padding, so the same reservation holds in an RTL row.
      intent: (i) => i.feedback.style.use(tw('gap-2 rounded-sm ps-2 pe-8 py-1.5 text-sm')),
    });
    for (const profile of SELECT_TRANSLUCENT_STYLES)
      def.rule({
        when: (w) => w.state(style).eq(profile),
        intent: (i) => i.feedback.style.use(tw(SELECT_ITEM_SURFACE[profile])),
      });
    // P-SHADCN-SELECT-ITEM-STATE-DRIVEN-STYLES
    // Base pointer.move hands off Focus/active directly; hovered alone must not
    // leave a second painted row behind after keyboard navigation moves focus.
    def.rule({
      when: (w) =>
        w.all(
          w.state(style).eq('new-york-v4'),
          w.any(w.state(active).eq(true), w.state(focused).eq(true), w.state(focusVisible).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
    });
    def.rule({
      when: (w) => w.all(w.state(style).eq('new-york-v4'), w.state(pressed).eq(true)),
      intent: (i) => i.feedback.style.use(tw('bg-accent/80')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50')),
    });

    def.rule({
      when: (w) =>
        w.all(
          w.not(w.state(style).eq('new-york-v4')),
          w.any(w.state(active).eq(true), w.state(focused).eq(true), w.state(focusVisible).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-foreground/10 text-accent-foreground')),
    });
    let renderedStyle = style.get();
    let renderTask: DelayTask | null = null;
    // P-SHADCN-SELECT-ITEM-SELECTED-INDICATOR
    selected.watch((run, event) => {
      if (event.type !== 'next') return;
      renderTask?.cancel();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    });
    const repaint = (run: import('@proto.ui/core').RunHandle<ShadcnSelectItemProps>) => {
      if (renderedStyle === style.get()) return;
      renderTask?.cancel();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    };
    def.context.trySubscribe(SHADCN_STYLE_SCOPE, repaint);
    def.props.watchRaw(['styleProfile'], repaint);
    def.lifecycle.onMounted(repaint);
    def.lifecycle.onUpdated(repaint);
    def.lifecycle.onBeforeDispose(() => {
      renderTask?.cancel();
      renderTask = null;
    });
    def.lifecycle.onUnmounted(() => {
      renderTask?.cancel();
      renderTask = null;
    });

    return (renderer) => {
      renderedStyle = style.get();
      return [renderer.r.slot(), renderCheck(renderer, selected.get(), renderedStyle)];
    };
  },
});

/** P-SHADCN-SELECT-ITEM-DIRECT-ENTRY; parity is bounded by P-SHADCN-SELECT-ITEM-COMPATIBILITY-SUBSET. */

export default selectItem;
