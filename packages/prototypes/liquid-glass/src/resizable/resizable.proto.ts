import type {
  ResizableRootProps,
  ResizableRootExposes,
  ResizablePanelProps,
  ResizablePanelExposes,
  ResizableHandleProps,
  ResizableHandleExposes,
} from '@proto.ui/prototypes-base/resizable';
import { definePrototype, tw } from '@proto.ui/core';
import {
  asResizableRoot,
  asResizablePanel,
  asResizableHandle,
} from '@proto.ui/prototypes-base/resizable';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
export type * from '@proto.ui/prototypes-base/resizable';

export type LiquidGlassResizableRootProps = ResizableRootProps & {
  /** Top-level default applies concentric rounded-2xl framing; nested groups stay unframed to avoid chrome stacking. */
  variant?: 'default' | 'nested';
  /** Auto enables translucent layering when user preferences allow; opaque forces solid fallback fills. */
  material?: 'auto' | 'opaque';
};
export type LiquidGlassResizablePanelProps = ResizablePanelProps;
export type LiquidGlassResizableHandleProps = ResizableHandleProps & {
  /** Show a floating rounded-full capsule grabber inside the single handle owner. */
  withHandle?: boolean;
  /** Visual hierarchy for the grabber capsule. */
  prominence?: 'regular' | 'prominent';
  /** Auto enables translucent layering when user preferences allow; opaque forces solid fallback fills. */
  material?: 'auto' | 'opaque';
};

export const resizableRoot = definePrototype<LiquidGlassResizableRootProps, ResizableRootExposes>({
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
  name: 'liquid-glass-resizable-root',
  modules: asResizableRoot.modules,
  setup(def) {
    const behavior = asResizableRoot();
    def.props.define({
      variant: { type: 'enum', options: ['default', 'nested'], empty: 'fallback' },
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ variant: 'default', material: 'auto' });
    def.feedback.style.use(
      tw('h-full w-full min-w-0 min-h-0 max-w-full overflow-hidden font-sans text-foreground')
    );
    // Keep content panes neutral (no glass material slot) so nested split layouts
    // never stack glass-on-glass and reduced-transparency fallbacks stay solid.
    def.rule({
      when: (w) => w.prop('variant').eq('default'),
      intent: (i) =>
        i.feedback.style.use(tw('rounded-2xl border border-border bg-secondary shadow-sm')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('default'),
          w.prop('material').eq('auto'),
          w.meta('preference.reducedTransparency').eq('no-preference'),
          w.meta('preference.forcedColors').eq('none')
        ),
      intent: (i) => i.feedback.style.use(tw('bg-secondary/80 ring-1 ring-inset ring-border')),
    });
    return behavior.render;
  },
});
export { resizableRoot as liquidGlassResizableRoot };

export const resizablePanel = definePrototype<
  LiquidGlassResizablePanelProps,
  ResizablePanelExposes
>({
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
  name: 'liquid-glass-resizable-panel',
  modules: asResizablePanel.modules,
  setup(def) {
    const behavior = asResizablePanel();
    // Keep the sizing surface free of padding so zero means physically collapsed.
    def.feedback.style.use(
      tw('min-w-0 min-h-0 max-w-full overflow-hidden font-sans text-foreground')
    );
    return behavior.render;
  },
});
export { resizablePanel as liquidGlassResizablePanel };

export const resizableHandle = definePrototype<
  LiquidGlassResizableHandleProps,
  ResizableHandleExposes
>({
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
  name: 'liquid-glass-resizable-handle',
  modules: asResizableHandle.modules,
  setup(def) {
    const behavior = asResizableHandle();
    const states = behavior.stateHandles!;
    const hovered = def.state.bool('hovered', false);
    def.event.on('pointer.enter', () => hovered.set(true, '指针进入分隔条'));
    def.event.on('pointer.leave', () => hovered.set(false, '指针离开分隔条'));
    def.lifecycle.onUnmounted(() => hovered.set(false, '分隔条卸载'));
    def.props.define({
      withHandle: { type: 'boolean', empty: 'fallback' },
      prominence: { type: 'enum', options: ['regular', 'prominent'], empty: 'fallback' },
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ withHandle: false, prominence: 'regular', material: 'auto' });
    def.feedback.style.use(
      tw(
        'relative flex shrink-0 items-center justify-center bg-border text-foreground outline-none select-none touch-none transition-colors'
      )
    );
    // iPadOS 26.5 的分屏中缝宽 10pt，中央圆头条为 4×48pt。装饰不参与布局和命中。
    const seam = def.feedback.style.declareDecoration();
    const light = def.feedback.style.declareDecoration();
    const bar = def.feedback.style.declareDecoration();
    const layer = tw('absolute z-10 pointer-events-none select-none');
    def.feedback.style.to(seam).use(layer, tw('bg-secondary'));
    def.feedback.style.to(light).use(layer, tw('rounded-full opacity-0'));
    def.feedback.style.to(bar).use(layer, tw('rounded-full bg-foreground/60'));
    def.rule({
      when: (w) => w.prop('withHandle').eq(false),
      intent: (i) => {
        i.feedback.style.to(seam).use(tw('hidden'));
        i.feedback.style.to(light).use(tw('hidden'));
        i.feedback.style.to(bar).use(tw('hidden'));
      },
    });
    def.rule({
      when: (w) => w.state(states.orientation).eq('vertical'),
      intent: (i) => {
        i.feedback.style.use(tw('w-px h-full'));
        i.feedback.style.to(seam).use(tw('w-[10px] h-full'));
        i.feedback.style.to(light).use(tw('w-[10px] h-[56px]'));
        i.feedback.style.to(bar).use(tw('w-1 h-12'));
      },
    });
    def.rule({
      when: (w) => w.state(states.orientation).eq('horizontal'),
      intent: (i) => {
        i.feedback.style.use(tw('h-px w-full'));
        i.feedback.style.to(seam).use(tw('h-[10px] w-full'));
        i.feedback.style.to(light).use(tw('h-[10px] w-[56px]'));
        i.feedback.style.to(bar).use(tw('h-1 w-12'));
      },
    });
    def.rule({
      when: (w) =>
        w.all(w.state(states.orientation).eq('vertical'), w.state(states.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-ew-resize')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(states.orientation).eq('horizontal'), w.state(states.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-ns-resize')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('material').eq('auto'),
          w.state(states.disabled).eq(false),
          w.meta('preference.reducedTransparency').eq('no-preference'),
          w.meta('preference.forcedColors').eq('none'),
          w.not(w.meta('preference.contrast').eq('more'))
        ),
      intent: (i) => {
        i.feedback.style.use(tw('bg-border/60'));
        i.feedback.style.to(seam).use(tw('bg-foreground/10 backdrop-blur-xs'));
        i.feedback.style
          .to(light)
          .use(
            tw(
              'bg-[radial-gradient(ellipse_at_35%_30%,rgb(255_255_255/60%),transparent_72%)] shadow-[0_0.75px_10.5px_rgb(0_0_0/13%)]'
            )
          );
      },
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(states.disabled).eq(false),
          w.any(w.state(hovered).eq(true), w.state(states.dragging).eq(true))
        ),
      intent: (i) => {
        i.feedback.style.to(bar).use(tw('bg-foreground/80'));
        i.feedback.style.to(light).use(tw('opacity-70'));
      },
    });
    def.rule({
      when: (w) => w.prop('prominence').eq('prominent'),
      intent: (i) => i.feedback.style.to(bar).use(tw('bg-primary')),
    });
    def.rule({
      when: (w) => w.state(states.dragging).eq(true),
      intent: (i) => i.feedback.style.to(light).use(tw('opacity-100')),
    });
    // 保留同一装饰节点，松手时只让光晕收回，分隔条始终贴合指针。
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('no-preference'),
      intent: (i) =>
        i.feedback.style
          .to(light)
          .use(
            tw(
              'transition-[color,background-color,border-color,box-shadow,transform,opacity] ease-[cubic-bezier(0.2,0.1,0.25,1.09)] duration-350'
            )
          ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.meta('preference.reducedMotion').eq('no-preference'),
          w.state(states.dragging).eq(true)
        ),
      intent: (i) => i.feedback.style.to(light).use(tw('scale-[1.18] duration-200')),
    });
    def.rule({
      when: (w) => w.state(states.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(`z-10 bg-ring ${COMMAND_FOCUS}`)),
    });
    def.rule({
      when: (w) => w.state(states.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(`${COMMAND_DISABLED} bg-muted`)),
    });
    return (r) => {
      const content = behavior.render ? behavior.render(r) : r.slot();
      return [
        r.el('span', {
          style: tw('absolute block w-full h-full min-w-4 min-h-4 z-10 select-none'),
        }),
        r.decoration(seam),
        r.decoration(light),
        r.decoration(bar),
        ...(Array.isArray(content) ? content : [content]),
      ];
    };
  },
});
export { resizableHandle as liquidGlassResizableHandle };
