import {
  delay,
  tw,
  type ObservedStateHandle,
  type RenderFn,
  type RendererHandle,
  type State,
} from '@proto.ui/core';

type MarkState = Extract<State<boolean>, ObservedStateHandle<boolean, any>>;
type MarkDef = {
  lifecycle: Record<'onBeforeDispose' | 'onUnmounted', (cb: () => void) => void>;
};

export const TICK = 'm2.7 8.5 3.5 4 5.9-9';
export const DASH = 'M3 8h9';

/** Apple marks a chosen row with a tick in its own column in front of the label. A
 * mixed row gets a dash. The children stay the same when the state changes, so the
 * slotted label stays too. */
export function renderMenuMark(
  def: MarkDef,
  chosen: State<boolean>,
  mixed?: State<boolean>
): RenderFn {
  let renderTask: { cancel(): void } | null = null;
  const clearRenderTask = () => {
    renderTask?.cancel();
    renderTask = null;
  };
  for (const state of [chosen, mixed]) {
    if (!state) continue;
    (state as MarkState).watch((run, event) => {
      if (event.type !== 'next') return;
      clearRenderTask();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    });
  }
  def.lifecycle.onBeforeDispose(clearRenderTask);
  def.lifecycle.onUnmounted(clearRenderTask);
  return (renderer: RendererHandle<any>) => {
    const path = mixed?.get() ? DASH : chosen.get() ? TICK : null;
    return [
      renderer.el(
        'span',
        { style: tw('pointer-events-none absolute left-[2px] flex size-4 items-center') },
        path
          ? renderer.svg.root(
              {
                viewBox: '0 0 16 16',
                'aria-hidden': 'true',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.7,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              renderer.svg.path({ d: path })
            )
          : null
      ),
      renderer.r.slot(),
    ];
  };
}
