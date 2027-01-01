import { PREFERRED_ADAPTER_KEY } from '../adapter-preference-key';
import { preloadDemoWc } from './demo-renderer';
import { collectPrototypeIds, type DemoChild, type DemoSpec } from './demo-types';
import { planPreviewStages } from './preview-stage-plan';
import { planCompiledHosts } from './renderers/compiled-framework';
import type { RuntimeId } from './runtimes/ids';
import { preferredEngine } from './preview-settings';
import { planPreviewWc } from './wc-registry';

/**
 * Keep the recipe intact. Only source acquisition depends on the selected host.
 * `ids` are exactly the ids this composition owns through its Adapter; every
 * other id is served by a compiler artifact and never requests source.
 */
export async function previewSources(root: DemoChild, runtime: RuntimeId, adapter = false) {
  if (runtime === 'wc') {
    const { ids, deferred } = planPreviewWc(root, true, adapter);
    return {
      ids,
      compiledOnly: ids.size === 0,
      stages: planPreviewStages({ adapter: ids.size > 0, compiled: deferred.size > 0 }),
    };
  }

  const ids = new Set<string>();
  collectPrototypeIds(root, ids);
  if (!ids.size)
    return {
      ids,
      compiledOnly: true,
      stages: planPreviewStages({ adapter: false, compiled: false }),
    };

  // Grouped triggers share their Adapter owner even when a standalone product exists.
  const plan = await planCompiledHosts(runtime, [...ids], root, true, adapter);
  for (const id of ids) if (plan.isCompiled(id)) ids.delete(id);
  return {
    ids,
    compiledOnly: ids.size === 0,
    stages: planPreviewStages({
      adapter: ids.size > 0,
      compiled: plan.compiledIds.length > 0,
    }),
  };
}

/** Speculation cannot claim a host or choose the runtime for activation. */
export function preloadPreviewer(
  root: HTMLElement,
  signal: AbortSignal,
  recipe?: Promise<DemoSpec | undefined>
) {
  if (signal.aborted || preferredEngine() === 'adapter') return;
  try {
    const preferred = root.ownerDocument.defaultView?.localStorage.getItem(PREFERRED_ADAPTER_KEY);
    if ((preferred || root.dataset.initialRuntime || 'wc') !== 'wc') return;
  } catch {
    if (root.dataset.initialRuntime !== 'wc') return;
  }
  const prepare = async () => {
    const demo = await recipe;
    if (signal.aborted) return;
    if (demo) await preloadDemoWc(demo.root, signal);
    else if (root.dataset.prototypeId)
      await preloadDemoWc(
        {
          kind: 'proto',
          prototypeId: root.dataset.prototypeId,
          props: JSON.parse(root.dataset.props || '{}'),
        },
        signal
      );
  };
  // The renderer repeats admission against the actual family, provider and
  // preference. Its generation remains the sole owner of recovery UI.
  void prepare().catch(() => {});
}
