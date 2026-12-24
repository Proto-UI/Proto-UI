/** One compiled glass part as a browser script, for each Web target. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters } from '../input-consumer.mjs';

const compiler = fileURLToPath(new URL('../../../', import.meta.url));
const repoRoot = path.join(compiler, '../../');
const require = createRequire(import.meta.url);
const provider = path.join(repoRoot, 'packages/adapters/base/src/material/live-glass.ts');

/** `mountPart(container, props)` renders the part and returns `update(props)` and `unmount()`. */
const mounts = {
  react: `import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom'; import { createElement } from 'react';
    window.mountPart = (container, props) => { const root = createRoot(container); const update = (next) => flushSync(() => root.render(createElement(Part, next))); update(props); return { update, unmount: () => root.unmount() }; };`,
  vue3: `import { createApp, h, shallowReactive } from 'vue';
    window.mountPart = (container, props) => { const state = shallowReactive({ ...props }); const app = createApp({ render: () => h(Part, { ...state }) }); app.mount(container); return { update: (next) => { Object.assign(state, next); }, unmount: () => app.unmount() }; };`,
  vue2: `import Vue from 'vue';
    const box = ({ onSample, ...props }) => Object.freeze({ props, onSample });
    window.mountPart = (container, props) => { const vm = new Vue({ data: { box: box(props) }, render(h) { return h(Part, { props: this.box.props, on: { sample: this.box.onSample ?? (() => {}) } }); } }); container.append(document.createElement('div')); vm.$mount(container.firstChild); return { update: (next) => { vm.box = box(next); }, unmount: () => { vm.$destroy(); vm.$el.remove(); } }; };`,
  'web-components': `customElements.define('x-glass', class extends Part {});
    window.mountPart = (container, { onSample, ...props }) => { const part = document.createElement('x-glass'); if (onSample) part.addEventListener('sample', (event) => onSample(event.detail)); Object.assign(part, props); container.append(part); return { update: ({ onSample: _, ...next }) => { Object.assign(part, next); }, unmount: () => part.remove() }; };`,
};

export const hosts = Object.keys(emitters);

/** The script sets `window.mountPart` and `window.createLiveGlassProvider`. */
export async function bundleGlassPart(host) {
  const fileName = fileURLToPath(new URL('./card.proto.ts.txt', import.meta.url));
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    project: fileURLToPath(new URL('./tsconfig.json', import.meta.url)),
  });
  const compiled = produceComponentIR(program, {
    fileName,
    exportName: 'GlassCard',
    publicName: 'GlassCard',
  });
  assert.equal(compiled.status, 'produced', JSON.stringify(compiled.diagnostics));
  const { outputFiles } = await build({
    stdin: {
      contents: `import { GlassCard as Part } from 'made:part'; import { createLiveGlassProvider } from ${JSON.stringify(provider)};
        window.createLiveGlassProvider = createLiveGlassProvider; ${mounts[host]}`,
      resolveDir: compiler,
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    alias: host === 'vue2' ? { vue: path.dirname(require.resolve('vue2/package.json')) } : {},
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'made',
        setup(on) {
          on.onResolve({ filter: /^made:/ }, () => ({ path: 'part', namespace: 'made' }));
          on.onLoad({ filter: /.*/, namespace: 'made' }, () => ({
            contents: emitters[host](compiled.component),
            loader: 'tsx',
            resolveDir: compiler,
          }));
        },
      },
    ],
  });
  return outputFiles[0].text;
}
