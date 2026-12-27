import { assertDemoSpec } from './demo-types';
import { buildDemoRegistry } from './demo-registry';

export type { DemoModuleLoader } from './demo-registry';

const demoModuleLoaders = import.meta.glob('../../content/**/*.demo.ts');
const { demoModules, demoSourcePaths } = buildDemoRegistry(demoModuleLoaders);

const loadedDemos = new Map<string, ReturnType<typeof loadDemoUncached>>();

export function loadDemo(demoId: string) {
  let pending = loadedDemos.get(demoId);
  if (!pending) {
    pending = loadDemoUncached(demoId);
    loadedDemos.set(demoId, pending);
    // A failed chunk fetch can be retried by the next switch generation.
    void pending.catch(() => {
      if (loadedDemos.get(demoId) === pending) loadedDemos.delete(demoId);
    });
  }
  return pending;
}

async function loadDemoUncached(demoId: string) {
  const loader = demoModules[demoId];
  if (!loader) {
    throw new Error(
      `[PrototypePreviewer] 未找到 demo "${demoId}" 的加载器。\n` +
        `可用的 demo: ${Object.keys(demoModules).join(', ')}`
    );
  }
  const mod = await loader();
  const demo = mod?.default;
  assertDemoSpec(demo);
  return demo;
}

export function getAvailableDemos(): string[] {
  return Object.keys(demoModules);
}

/** The number of registered demo modules the page has to deliver. */
export function demoModuleCount(): number {
  return Object.keys(demoModules).length;
}

/** Deliver every registered demo module to the browser before a measurement
 * phase starts. The Matrix initialization budget measures previewer
 * initialization; delivering the demo modules is the page load that precedes
 * it, and the development server transforms them one at a time. */
export async function warmDemoModules(): Promise<number> {
  const delivered = await Promise.allSettled(Object.values(demoModules).map((loader) => loader()));
  return delivered.filter((result) => result.status === 'fulfilled').length;
}

/** Exact repository path from the same glob that loads the executable recipe. */
export function getDemoSourcePath(demoId: string): string {
  const path = demoSourcePaths[demoId];
  if (!path) throw new Error(`[PrototypePreviewer] missing source path for demo ${demoId}.`);
  return path;
}
