import {
  defineAsHook,
  definePrototype,
  tw,
  type Definition,
  type Prototype,
  type Renderer,
} from '@proto.ui/core/authoring';
import { setupSelectContent } from '@proto.ui/prototypes-base/select/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SELECT_VISUAL_04 } from './visual-authoring';
import type { ShadcnSelectContentExposes, ShadcnSelectContentProps } from './types';

// The skin supplies policy defaults to Base. Adapter-only presentation handles stay
// within the hook, not in the exported component ABI.
function setupContentVariant(def: Definition, content?: 'retain') {
  return setupSelectContent(def, {
    position: 'item-aligned',
    overAnchor: false,
    sideOffset: 0,
    content,
    enterDuration: 150,
    leaveDuration: 0,
  });
}

const asShadcnSelectContent = defineAsHook({
  name: 'as-shadcn-select-content',
  setup(def) {
    return setupContentVariant(def);
  },
});

const asShadcnSelectContentWebRetained = defineAsHook({
  name: 'as-shadcn-select-content-web-retained',
  setup(def) {
    return setupContentVariant(def, 'retain');
  },
});

function setupSkin(def: Definition, panel: ReturnType<typeof setupSelectContent>) {
  // P-SHADCN-SELECT-CONTENT-TRANSITION: Base is the sole placement and presence owner.
  const { open, alignmentFull: full, position, side, transitionState: phase, asTransition } = panel;
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  def.observe(
    open,
    def.action('completeImmediateClose', (run) => {
      if (!run.get(open) && run.get(phase) === 'leaving') asTransition.controls.complete();
    })
  );
  def.context.provide(SELECT_VISUAL_04, (read) => ({
    phase: read.get(phase),
    position: read.get(position),
    side: read.get(position) === 'popper' ? read.get(side) : '',
  }));
  def.rule({ when: (read) => read.get(full), style: tw('flex flex-col') });
  def.rule({
    when: (read) => read.get(full) && read.get(position) === 'popper',
    style: tw('max-h-[var(--proto-ui-available-height)]'),
  });
  // P-SHADCN-SELECT-CONTENT-CURRENT-VISUAL-SURFACE
  const standalone = def.derive(
    'standalone',
    (read) => read.get(style) === 'new-york-v4' && !read.get(full)
  );
  def.rule({
    when: (read) => read.get(standalone),
    style: tw(
      'relative z-50 w-[var(--proto-ui-anchor-width)] min-w-[var(--proto-ui-anchor-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none transition-none duration-150'
    ),
  });
  // P-SHADCN-SELECT-CONTENT-OPEN-AND-SIDE-STYLES
  def.rule({
    when: (read) =>
      read.get(standalone) && (read.get(phase) === 'entering' || read.get(phase) === 'entered'),
    style: tw('animate-in fade-in-0 zoom-in-95'),
  });
  def.rule({
    when: (read) => read.get(standalone) && !read.get(open),
    style: tw('animate-out fade-out-0 zoom-out-95'),
  });
  const paintSide = (placement: 'bottom' | 'top' | 'left' | 'right', tokens: string) => {
    def.rule({
      when: (read) =>
        read.get(standalone) &&
        read.get(open) &&
        read.get(position) === 'popper' &&
        read.get(side) === placement,
      style: tw(tokens),
    });
  };
  paintSide('bottom', 'slide-in-from-top-2');
  paintSide('top', 'slide-in-from-bottom-2');
  paintSide('left', 'slide-in-from-right-2');
  paintSide('right', 'slide-in-from-left-2');
  // Do not reject an initially valid tree while its anatomy is still connecting.
  const committed = def.state.define<boolean>('compositionCommitted', {
    initialize: () => false,
  });
  def.lifecycle.onMounted(def.action('commitComposition', (run) => run.set(committed, true)));
  def.lifecycle.onUnmounted(def.action('releaseComposition', (run) => run.set(committed, false)));
  const validate = def.action('validateComposition', (run) => {
    const profile = run.get(style);
    if (run.get(committed) && run.get(open) && !run.get(full) && profile !== 'new-york-v4') {
      throw new Error(
        `[shadcn-select] ${profile} requires the complete Select Surface/Viewport/ItemText composition.`
      );
    }
  });
  def.lifecycle.onUpdated(validate);
  def.observe(style, validate);
  return (r: Renderer) => r.el('div', {}, [r.slot()]);
}

export default definePrototype({
  name: 'shadcn-select-content',
  setup(def) {
    return setupSkin(def, asShadcnSelectContent());
  },
}) as Prototype<ShadcnSelectContentProps, ShadcnSelectContentExposes>;

// Explicit Web-only opt-in. The standard cross-platform component is unchanged.
export const webRetainedSelectContent: Prototype<
  ShadcnSelectContentProps,
  ShadcnSelectContentExposes
> = definePrototype({
  name: 'shadcn-select-content-web-retained',
  setup(def) {
    return setupSkin(def, asShadcnSelectContentWebRetained());
  },
});
