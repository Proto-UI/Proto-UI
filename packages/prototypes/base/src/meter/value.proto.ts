import { defineAsHook, definePrototype, type DefHandle, type RendererHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { METER_FAMILY, METER_CONTEXT } from './shared';
import type { MeterPartProps, MeterPartExposes, MeterRootAsHookContract } from './types';
function setup(def: DefHandle<MeterPartProps, MeterPartExposes>) {
  def.anatomy.claim(METER_FAMILY, { role: 'value' });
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
    run: import('@proto.ui/core').RunHandle<MeterPartProps>,
    requestRender: boolean
  ) => {
    const rev = ++syncRevision;
    const next = run.context.read(METER_CONTEXT);
    for (const key of Object.keys(states) as (keyof typeof states)[]) {
      if (rev !== syncRevision) return;
      states[key].set(next[key] as never, 'reason: meter part context');
    }
    if (rev !== syncRevision) return;
    text = next.valueText;
    if (requestRender && mounted && renderedText !== text) {
      run.update();
    }
  };
  def.context.subscribe(METER_CONTEXT, (run) => sync(run, true));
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
export const asMeterValue = defineAsHook<MeterPartProps, MeterPartExposes, MeterRootAsHookContract>(
  { name: 'as-meter-value', setup }
);
export default definePrototype({ name: 'base-meter-value', setup });
