import { highlightAsset } from './highlight-assets';
import { formatPreviewCode } from './code-format';
import type { CodeLang } from './code-highlight';
import { AdapterIds, type RuntimeId } from './runtimes/ids';

export function codeLangForRuntime(runtime: RuntimeId): CodeLang {
  if (runtime === 'vue' || runtime === 'vue2') return 'vue';
  return runtime === 'react' ? 'tsx' : 'html';
}

// Server only. One index for both languages and the static source endpoints.
// Keep the original first matching code map when a demo is present twice.
const modules = import.meta.glob<{
  codeMap?: Partial<Record<RuntimeId, Record<string, string>>>;
}>('../../content/docs/demo_components/**/*Code.ts', { eager: true });
type Source = { lang: CodeLang; raw: string };
const catalog = new Map<string, Partial<Record<RuntimeId, Source>>>();

for (const { codeMap } of Object.values(modules)) {
  if (!codeMap) continue;
  const names = new Set(Object.values(codeMap).flatMap((entries) => Object.keys(entries)));
  for (const name of names) {
    if (catalog.has(name)) continue;
    const demo: Partial<Record<RuntimeId, Source>> = {};
    for (const runtime of AdapterIds) {
      const raw = codeMap[runtime]?.[name];
      if (!raw) continue;
      const lang = codeLangForRuntime(runtime);
      demo[runtime] = { lang, raw };
    }
    catalog.set(name, demo);
  }
}

export async function previewCode(name: string, initial: RuntimeId, runtimes: RuntimeId[]) {
  const demo = catalog.get(name);
  if (!demo) return;
  const links: Partial<Record<RuntimeId, string>> = {};
  for (const runtime of runtimes) {
    const source = demo[runtime];
    if (source && runtime !== initial) {
      const formatted = await formatPreviewCode(source.raw, source.lang);
      links[runtime] = await highlightAsset(formatted, source.lang);
    }
  }
  const first = demo[initial];
  return { links, code: first && (await formatPreviewCode(first.raw, first.lang)) };
}
