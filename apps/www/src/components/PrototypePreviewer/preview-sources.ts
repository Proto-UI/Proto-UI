import type { DemoChild } from './demo-types';
import { planCompiledHosts } from './renderers/compiled-framework';
import type { RuntimeId } from './runtimes/ids';
import { previewPrototypeIds } from './wc-registry';

/** Keep the recipe intact. Only source acquisition depends on the selected host. */
export async function previewSources(root: DemoChild, runtime: RuntimeId) {
  const ids = previewPrototypeIds(root, runtime);
  if (runtime === 'wc' || !ids.size) return { ids, compiledOnly: !ids.size };

  // Grouped triggers share their Adapter owner even when a standalone product exists.
  const plan = await planCompiledHosts(runtime, [...ids], root);
  if (plan.compiledOnly) ids.clear();
  else for (const id of ids) if (plan.isCompiled(id)) ids.delete(id);
  return { ids, compiledOnly: plan.compiledOnly };
}
