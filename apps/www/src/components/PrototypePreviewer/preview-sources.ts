import { PREFERRED_ADAPTER_KEY } from '../adapter-preference-key';
import { preloadDemoWc } from './demo-renderer';
import type { DemoChild, DemoSpec } from './demo-types';
import { planCompiledHosts } from './renderers/compiled-framework';
import type { RuntimeId } from './runtimes/ids';
import { resolveHostMode, type PreviewHostMode } from './host-mode';
import { previewPrototypeIds } from './wc-registry';

/** Keep the recipe intact. Only source acquisition depends on the selected host. */
export async function previewSources(
  root: DemoChild,
  runtime: RuntimeId,
  hostMode: PreviewHostMode = 'compiler'
) {
  if (hostMode === 'compiler') {
    // Compiler mode never acquires Adapter prototype source modules.
    return { ids: new Set<string>(), compiledOnly: true };
  }
  const ids = previewPrototypeIds(root, runtime);
  if (runtime === 'wc' || !ids.size) return { ids, compiledOnly: !ids.size };

  // Grouped triggers share their Adapter owner even when a standalone product exists.
  const plan = await planCompiledHosts(runtime, [...ids], root, true);
  if (plan.compiledOnly) ids.clear();
  else for (const id of ids) if (plan.isCompiled(id)) ids.delete(id);
  return { ids, compiledOnly: plan.compiledOnly };
}

/** Speculation cannot claim a host or choose the runtime for activation. */
export function preloadPreviewer(
  root: HTMLElement,
  signal: AbortSignal,
  recipe?: Promise<DemoSpec | undefined>
) {
  if (signal.aborted) return;
  try {
    const preferred = root.ownerDocument.defaultView?.localStorage.getItem(PREFERRED_ADAPTER_KEY);
    if ((preferred || root.dataset.initialRuntime || 'wc') !== 'wc') return;
  } catch {
    if (root.dataset.initialRuntime !== 'wc') return;
  }
  const hostMode = resolveHostMode(undefined, root);
  const prepare = async () => {
    const demo = await recipe;
    if (signal.aborted) return;
    if (demo) await preloadDemoWc(demo.root, signal, hostMode);
    else if (root.dataset.prototypeId)
      await preloadDemoWc(
        {
          kind: 'proto',
          prototypeId: root.dataset.prototypeId,
          props: JSON.parse(root.dataset.props || '{}'),
        },
        signal,
        hostMode
      );
  };
  // The renderer repeats admission against the actual family, provider and
  // preference. Its generation remains the sole owner of recovery UI.
  void prepare().catch(() => {});
}
