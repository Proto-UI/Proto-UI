import { defineHook, tw, type DefHandle, type State } from '@proto.ui/core';
import {
  asTreeGroup,
  type TreeItemProps,
  type TreeItemExposes,
  type TreeItemContract,
  type TreeGroupProps,
  type TreeGroupExposes,
} from '@proto.ui/prototypes-base/tree';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonPressed,
} from '../button/paint';

/** Local pointer paint only; Base remains the sole focus, selection and activation owner. */
function setupItemHover(def: DefHandle<TreeItemProps, TreeItemExposes>, disabled: State<boolean>) {
  const hovered = def.state.bool('duostrapTreeItemPointerPaint', false);
  const clear = () => hovered.set(false, 'duostrap tree item pointer paint reset');
  def.event.on('pointer.enter', () => {
    if (!disabled.get()) hovered.set(true, 'duostrap tree item pointer paint enter');
  });
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.lifecycle.onUnmounted(clear);
  const watchable = disabled as State<boolean> & {
    watch?: (cb: (run: unknown, event: { type: string; next?: boolean }) => void) => void;
  };
  if (typeof watchable.watch === 'function') {
    watchable.watch((_run, event) => {
      if (event.type === 'next' && Boolean(event.next)) clear();
    });
  }
  return hovered;
}

export const useTreeItemPaint = defineHook<
  TreeItemProps,
  TreeItemExposes,
  {},
  TreeItemContract['state']
>({
  name: 'duostrap-tree-item-paint',
  setup(def, state) {
    const hovered = setupItemHover(def, state.disabled);
    // Do not impose a horizontal flex row on an arbitrary nested Group slot.
    def.feedback.style.use(
      tw('min-w-0 rounded-[3px] px-[10px] py-[3px] no-underline cursor-pointer select-none')
    );
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('block')),
    });
    def.rule({
      when: (w) => w.state(state.selected).eq(false),
      intent: (i) => i.feedback.style.use(tw('text-paint-[#08c_0_1px_0_rgb(255_255_255/50%)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.selected).eq(false),
          w.state(state.disabled).eq(false),
          w.any(w.state(hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw('bg-[#eee]')),
    });
    def.rule({
      when: (w) => w.all(w.state(state.selected).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[#08c] text-paint-[#fff_0_-1px_0_rgb(0_0_0/20%)]')),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-[#eee] text-[#999] cursor-default')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
  },
});

export const useTreeGroupPaint = defineHook<TreeGroupProps, TreeGroupExposes, {}>({
  name: 'duostrap-tree-group-paint',
  setup(def) {
    const behavior = asTreeGroup();
    const state = behavior.stateHandles!;
    def.feedback.style.use(tw('block min-w-0 m-0'));
    def.rule({
      when: (w) => w.state(state.direction).eq('ltr'),
      intent: (i) => i.feedback.style.use(tw('pl-[15px]')),
    });
    def.rule({
      when: (w) => w.state(state.direction).eq('rtl'),
      intent: (i) => i.feedback.style.use(tw('pr-[15px]')),
    });
  },
});

type TreeTogglePaintState = {
  disabled: State<boolean>;
  pressed: State<boolean>;
  hovered: State<boolean>;
  focused: State<boolean>;
  focusVisible: State<boolean>;
};

export const useTreeTogglePaint = defineHook<{}, {}, {}, TreeTogglePaintState>({
  name: 'duostrap-tree-toggle-paint',
  setup(def, state) {
    def.feedback.style.use(
      tw(
        'inline-flex shrink-0 items-center justify-center rounded-[3px] border px-[6px] py-[0px] text-[10.5px] font-normal leading-[20px] select-none cursor-pointer text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      )
    );
    def.feedback.style.use(tw(duostrapButtonRaised));
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.state(state.hovered).eq(false),
          w.not(w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonRestFill.default)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(false),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonInteractiveFill.default)),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.state(state.disabled).eq(true),
          w.all(
            w.state(state.pressed).eq(true),
            w.state(state.hovered).eq(false),
            w.not(w.state(state.focused).eq(true))
          )
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonFlatFill.default)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(true),
          w.any(w.state(state.hovered).eq(true), w.state(state.focused).eq(true))
        ),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonPressedFill.default)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.pressed).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw(duostrapButtonPressed)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-65 cursor-default shadow-none')),
    });
  },
});
