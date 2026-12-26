import type { EffectsPort } from '@proto.ui/core';
import type { VisualFeedbackSink } from '@proto.ui/module-feedback';
export type PreviewMaterialFactory = (
  host: HTMLElement,
  effects: EffectsPort
) => VisualFeedbackSink | null;
export type ProviderEntry = { factory: PreviewMaterialFactory };
const providers = new WeakMap<HTMLElement, ProviderEntry>();
const changes = new Set<() => void>();
export function findProviderEntry(host: HTMLElement): ProviderEntry | null {
  for (let parent: HTMLElement | null = host; parent; parent = parent.parentElement) {
    const provider = providers.get(parent);
    if (provider) return provider;
  }
  return null;
}
export function findPreviewMaterialProvider(host: HTMLElement): PreviewMaterialFactory | null {
  return findProviderEntry(host)?.factory ?? null;
}
function notifyProviderChanges() {
  for (const notify of [...changes]) {
    if (!changes.has(notify)) continue;
    try {
      notify();
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}
// 纯编译路径只查询场景归属。实际 portal 订阅由懒加载的 sink 持有。
export function onProviderChange(refresh: () => void) {
  changes.add(refresh);
  return () => changes.delete(refresh);
}
export function registerPreviewMaterialProvider(
  scope: HTMLElement,
  provider: PreviewMaterialFactory
): () => void {
  const entry = { factory: provider };
  providers.set(scope, entry);
  notifyProviderChanges();
  return () => {
    if (providers.get(scope) === entry) {
      providers.delete(scope);
      notifyProviderChanges();
    }
  };
}
