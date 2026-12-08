import { defineAsHook, definePrototype, type DefHandle, type RendererHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { METER_FAMILY, METER_CONTEXT } from './shared';
import type { MeterPartProps, MeterPartExposes, MeterRootAsHookContract } from './types';
function setup(def: DefHandle<MeterPartProps, MeterPartExposes>) {
  def.anatomy.claim(METER_FAMILY, { role: 'indicator' });
  asAccessible().tree({ hidden: true });
  const states = {
    value: def.state.numberDiscrete('value', 0),
    percentage: def.state.numberRange('percentage', 0, { min: 0, max: 100 }),
    indeterminate: def.state.bool('indeterminate', false),
    status: def.state.string('status', ''),
  };
  for (const key of Object.keys(states) as (keyof typeof states)[])
    def.expose.state(key, states[key]);
  let syncRevision = 0;
  const sync = (run: import('@proto.ui/core').RunHandle<MeterPartProps>) => {
    const rev = ++syncRevision;
    const next = run.context.read(METER_CONTEXT);
    for (const key of Object.keys(states) as (keyof typeof states)[]) {
      if (rev !== syncRevision) return;
      states[key].set(next[key] as never, 'reason: meter part context');
    }
  };
  def.context.subscribe(METER_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onUnmounted(() => {
    syncRevision++;
  });
  def.lifecycle.onBeforeDispose(() => {
    syncRevision++;
  });
  return (r: RendererHandle<any>) => r.slot();
}
export const asMeterIndicator = defineAsHook<
  MeterPartProps,
  MeterPartExposes,
  MeterRootAsHookContract
>({ name: 'as-meter-indicator', setup });
export default definePrototype({ name: 'base-meter-indicator', setup });
