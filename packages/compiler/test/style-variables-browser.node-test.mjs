// Styles that read a published state, such as `var(--pui-percentage)`, need a layout to compare.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import {
  createParts,
  loadSources,
  partFile,
  repoRoot,
  webEmitters,
} from './fixtures/web-hosts.mjs';

const require = createRequire(import.meta.url);
const { renderProtoStyleTokenCss } = await loadSources(
  `export { renderProtoStyleTokenCss } from './packages/cli/src/services/proto-style-css.ts';`
);
const TRACK = ['relative', 'block', 'h-7', 'w-12'];
const rootSource = `
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { SWITCH_CONTEXT } from './shared';
export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'div' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
  name: 'live-track',
  setup(def) {
    def.rule({ when: () => true, style: tw(${JSON.stringify(TRACK.join(' '))}) });
    const props = def.props.define({
      at: { type: 'number', default: 0 },
      direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr' },
    });
    def.context.provide(SWITCH_CONTEXT, (read) => ({
      checked: false,
      disabled: false,
      percentage: read.get(props.at),
      pressed: false,
      dragging: false,
      draggable: false,
      direction: read.get(props.direction),
    }));
    return (r) => r.slot();
  },
});`;
const shellSource = (library) => `
import { definePrototype } from '@proto.ui/core/authoring';
import Track from './live-track.proto';
import Thumb from '../../../${library}/src/switch/thumb.proto';
export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'live-switch',
  setup: () => (r) =>
    [
      r.child(Track, { key: 'track', props: {} }),
      r.child(Thumb, { key: 'thumb', props: {} }),
    ],
});`;
const libraries = ['duostrap', 'liquid-glass'];
const virtual = {
  'base/switch/live-track': rootSource,
  ...Object.fromEntries(
    libraries.map((library) => [`base/switch/live-${library}`, shellSource(library)])
  ),
};
const component = createParts([], virtual);

/** Every style token of a composed module. */
function tokensOf(library) {
  const found = [];
  JSON.stringify(component(`base/switch/live-${library}`), (key, value) => {
    if (value?.kind === 'tokens') found.push(...value.values);
    return value;
  });
  return found;
}

/** The exports of one page module: the mount function of a host with the two parts in it. */
const entry = {
  adapter: () => `
    import * as React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { createReactAdapter } from '${repoRoot}/packages/adapters/react/src/index.ts';
    import track from 'virtual:track';
    import thumb from 'virtual:thumb';
    const adapt = createReactAdapter(React);
    const [Track, Thumb] = [track, thumb].map((part) => adapt(part, { schedule: (task) => task() }));
    ${react}`,
  react: () => `
    import * as React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { Track, Thumb } from 'virtual:compiled';
    ${react}`,
  vue3: () => `
    import * as Vue from 'vue';
    import { Track, Thumb } from 'virtual:compiled';
    export function mount(host) {
      const state = Vue.reactive({ at: 0, direction: 'ltr' });
      Vue.createApp({ render: () => Vue.h(Track, { ...state }, () => [Vue.h(Thumb)]) }).mount(host);
      return (props) => Object.assign(state, props);
    }`,
  vue2: () => `
    import Vue from 'vue';
    import { Track, Thumb } from 'virtual:compiled';
    export function mount(host) {
      const vm = new Vue({
        data: { state: { at: 0, direction: 'ltr' } },
        render(h) {
          return h(Track, { props: { ...this.state } }, [h(Thumb)]);
        },
      }).$mount(host.appendChild(document.createElement('div')));
      return (props) => (vm.state = props);
    }`,
  'web-components': () => `
    import { Track, Thumb } from 'virtual:compiled';
    customElements.define('x-track', Track);
    customElements.define('x-thumb', Thumb);
    export function mount(host) {
      const track = document.createElement('x-track');
      track.append(document.createElement('x-thumb'));
      host.append(track);
      return (props) => track.setProps(props);
    }`,
};
const react = `
    export function mount(host) {
      const root = createRoot(host);
      const draw = (props) =>
        flushSync(() =>
          root.render(React.createElement(Track, props, React.createElement(Thumb)))
        );
      draw({});
      return draw;
    }`;

async function bundle(target, library) {
  const compiled =
    target !== 'adapter' && webEmitters[target](component(`base/switch/live-${library}`));
  const { outputFiles } = await build({
    absWorkingDir: repoRoot,
    tsconfig: path.join(repoRoot, 'tsconfig.json'),
    stdin: { contents: entry[target](), resolveDir: import.meta.dirname, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'consumer',
    define: { 'process.env.NODE_ENV': '"production"' },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: 'virtual',
        setup(builder) {
          const files = {
            'virtual:track': [rootSource, path.dirname(partFile('base/switch/thumb'))],
            'virtual:thumb': [
              `export { default } from ${JSON.stringify(partFile(`${library}/switch/thumb`))};`,
              repoRoot,
            ],
            'virtual:compiled': [compiled, import.meta.dirname],
          };
          builder.onResolve({ filter: /^virtual:/ }, (args) => ({
            path: args.path,
            namespace: 'virtual',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'virtual' }, (args) => ({
            contents: files[args.path][0],
            resolveDir: files[args.path][1],
            loader: 'ts',
          }));
        },
      },
    ],
  });
  return outputFiles[0].text;
}

test('a style that reads a published state has the size and place that the Adapter gives it', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  /** The thumb inside the track at each state. */
  const boxes = async (target, library) => {
    const page = await browser.newPage();
    // The thumb has no transition then, so each box is final.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addScriptTag({ content: await bundle(target, library) });
    // The CLI addresses the attribute of the Adapter. A compiled part has its tokens as classes.
    const css = renderProtoStyleTokenCss(tokensOf(library));
    await page.addStyleTag({ content: css + css.replaceAll('data-pui-style', 'class') });
    const seen = await page.evaluate(async () => {
      const host = document.body.appendChild(document.createElement('main'));
      const update = globalThis.consumer.mount(host);
      const results = [];
      for (const props of [
        { at: 0, direction: 'ltr' },
        { at: 30, direction: 'ltr' },
        { at: 100, direction: 'ltr' },
        { at: 30, direction: 'rtl' },
      ]) {
        update(props);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const drawn = [...host.querySelectorAll('[class], [data-pui-style]')];
        const [track, thumb] = drawn.map((el) => el.getBoundingClientRect());
        results.push(
          [thumb.x - track.x, thumb.width].map((value) => Math.round(value * 100) / 100)
        );
      }
      return results;
    });
    await page.close();
    return seen;
  };
  for (const library of libraries) {
    const expected = await boxes('adapter', library);
    assert.equal(new Set(expected.map(String)).size, 4, `${library}: ${JSON.stringify(expected)}`);
    for (const target of Object.keys(webEmitters))
      await t.test(`${library}, ${target}`, async () =>
        assert.deepEqual(await boxes(target, library), expected)
      );
  }
});
