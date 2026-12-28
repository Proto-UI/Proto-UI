import { missingBackend } from './compiler-preview-gaps';
import { loadReact } from '../src/components/PrototypePreviewer/runtimes/react-runtime';
import { loadVue } from '../src/components/PrototypePreviewer/runtimes/vue-runtime';
import { loadVue2 } from '../src/components/PrototypePreviewer/runtimes/vue2-runtime';
import { afterEach, expect, it } from 'vitest';
import {
  compilerPreviewWc,
  compiledPreviewWc,
  deferredPreviewWc,
} from '../src/generated/compiled/wc/previewer-registry.generated';
import * as react from '../src/generated/compiled/react/index.mjs';
import * as vue from '../src/generated/compiled/vue/index.mjs';
import * as vue2 from '../src/generated/compiled/vue2/index.mjs';
import {
  COMPILER_PREVIEW_ENTRIES,
  REQUIRED_WC_LINKS,
  IR_ONLY_PROTOTYPE_ENTRIES,
  previewId,
} from '../scripts/compiled-components-manifest.mjs';
import {
  compilerEntries,
  frameworkEntries,
} from '../scripts/compiled-framework-hosts-manifest.mjs';

afterEach(() => document.body.replaceChildren());

it('编译模式保留已发布入口，并为所有新增 WC 注册真实构造器', async () => {
  const manual = new Set([
    ...IR_ONLY_PROTOTYPE_ENTRIES,
    ...[...REQUIRED_WC_LINKS].filter((e) => !('surface' in e)),
  ]);
  const expected = COMPILER_PREVIEW_ENTRIES.filter((e) => !manual.has(e)).map(previewId);
  expect(Object.keys(compilerPreviewWc).sort()).toEqual(expected.sort());
  for (const [id, entry] of Object.entries(compilerPreviewWc)) {
    const ctor = 'ctor' in entry ? entry.ctor : await entry.load();
    expect(ctor.prototype instanceof HTMLElement, id).toBe(true);
    expect(new Set(entry.propKeys).size, id).toBe(entry.propKeys.length);
  }
  expect({ ...compiledPreviewWc, ...deferredPreviewWc }).not.toHaveProperty('base-fieldset-root');
  expect(compilerPreviewWc).toHaveProperty('shadcn-input-shell');
  expect(compilerPreviewWc).not.toHaveProperty('shadcn-input-shell-root');
}, 180000);

it('虚拟 Fieldset 与落盘 Legend 共享 Context，父项更新会传递给子项', async () => {
  const create = async (id: 'base-fieldset-root' | 'base-fieldset-legend') => {
    const entry = compilerPreviewWc[id];
    const ctor = await entry.load();
    if (!customElements.get(entry.tagName)) customElements.define(entry.tagName, ctor);
    return document.createElement(entry.tagName);
  };
  const root = await create('base-fieldset-root');
  const legend = await create('base-fieldset-legend');
  root.append(legend);
  document.body.append(root);
  await Promise.resolve();
  expect(legend).toHaveProperty('disabled', false);
  Object.assign(root, { disabled: true });
  await Promise.resolve();
  await Promise.resolve();
  expect(legend).toHaveProperty('disabled', true);
});

for (const [host, registry] of Object.entries({ react, vue, vue2 }))
  it(`${host} 编译模式按需加载扩展，默认入口保持不变`, async () => {
    expect([...registry.default.keys()].sort()).toEqual(frameworkEntries.map((e) => e.id).sort());
    expect([...registry.compilerHosts.keys()].sort()).toEqual(
      compilerEntries
        .map((e) => e.id)
        .filter((id) => !missingBackend(host).includes(id))
        .sort()
    );
    const reactRuntime = host === 'react' ? await loadReact() : undefined;
    const runtime = reactRuntime?.React ?? (host === 'vue' ? await loadVue() : await loadVue2());
    for (const [id, entry] of registry.compilerHosts) {
      if (registry.default.has(id)) expect(entry).toBe(registry.default.get(id));
      const { default: bind } = await entry.load();
      expect(bind, id).toBeTypeOf('function');
      expect(bind(runtime, reactRuntime?.ReactDOM), id).toBeTruthy();
    }
  }, 120000);
