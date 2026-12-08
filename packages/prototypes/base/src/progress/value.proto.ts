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
  let renderMissed = false;
  let syncRevision = 0;
  let text = '';
  const sync = (
    run: import('@proto.ui/core').RunHandle<ProgressPartProps>,
    requestRender: boolean
  ) => {
    const rev = ++syncRevision;
    const next = run.context.read(PROGRESS_CONTEXT);
    for (const key of Object.keys(states) as (keyof typeof states)[]) {
      if (rev !== syncRevision) return false;
      states[key].set(next[key] as never, 'reason: progress part context');
    }
    if (rev !== syncRevision) return false;
    if (text === next.valueText) return false;
    text = next.valueText;
    if (!requestRender) return true;
    if (mounted) run.update();
    else renderMissed = true;
    return true;
  };
  def.context.subscribe(PROGRESS_CONTEXT, (run) => {
    sync(run, true);
  });
  def.lifecycle.onCreated((run) => {
    sync(run, false);
  });
  def.lifecycle.onMounted((run) => {
    mounted = true;
    const hadMissed = renderMissed;
    renderMissed = false;
    const changed = sync(run, true);
    if (!changed && hadMissed) {
      run.update();
    }
  });
  def.lifecycle.onUpdated((run) => {
    sync(run, true);
  });
  def.lifecycle.onUnmounted(() => {
    mounted = false;
    renderMissed = false;
    syncRevision++;
  });
  def.lifecycle.onBeforeDispose(() => {
    mounted = false;
    renderMissed = false;
    syncRevision++;
  });
  return (r: RendererHandle<any>) => text;
}
export const asProgressValue = defineAsHook<
  ProgressPartProps,
  ProgressPartExposes,
  ProgressRootAsHookContract
>({ name: 'as-progress-value', setup });
export default definePrototype({ name: 'base-progress-value', setup });
