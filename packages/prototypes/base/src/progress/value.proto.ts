import { defineAsHook, definePrototype, type DefHandle, type RendererHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { PROGRESS_FAMILY, PROGRESS_CONTEXT } from './shared';
import type { ProgressPartProps, ProgressPartExposes, ProgressRootAsHookContract } from './types';
function setup(def: DefHandle<ProgressPartProps, ProgressPartExposes>) {
  def.anatomy.claim(PROGRESS_FAMILY, { role: 'value' });
  asAccessible().tree({ hidden: true });
  const states = {
    value: def.state.numberDiscrete('value', 0),
    percentage: def.state.numberRange('percentage', 0, { min: 0, max: 100 }),
    indeterminate: def.state.bool('indeterminate', false),
    status: def.state.string('status', ''),
  };
  for (const key of Object.keys(states) as (keyof typeof states)[])
    def.expose.state(key, states[key]);
  let mounted = false;
  let syncRevision = 0;
  let text = '';
  let renderedText: string | null = null;
  const sync = (
    run: import('@proto.ui/core').RunHandle<ProgressPartProps>,
    requestRender: boolean
  ) => {
    const rev = ++syncRevision;
    const next = run.context.read(PROGRESS_CONTEXT);
    for (const key of Object.keys(states) as (keyof typeof states)[]) {
      if (rev !== syncRevision) return;
      states[key].set(next[key] as never, 'reason: progress part context');
    }
    if (rev !== syncRevision) return;
    text = next.valueText;
    if (requestRender && mounted && renderedText !== text) {
      run.update();
    }
  };
  def.context.subscribe(PROGRESS_CONTEXT, (run) => sync(run, true));
  def.lifecycle.onCreated((run) => sync(run, false));
  def.lifecycle.onMounted((run) => {
    mounted = true;
    sync(run, true);
  });
  def.lifecycle.onUpdated((run) => sync(run, true));
  def.lifecycle.onUnmounted(() => {
    mounted = false;
    syncRevision++;
  });
  def.lifecycle.onBeforeDispose(() => {
    mounted = false;
    syncRevision++;
  });
  return (r: RendererHandle<any>) => {
    renderedText = text;
    return text;
  };
}
export const asProgressValue = defineAsHook<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
>({ name: 'as-progress-value', setup });
export default definePrototype({ name: 'base-progress-value', setup });
