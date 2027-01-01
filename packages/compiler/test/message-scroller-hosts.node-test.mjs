/** The official Message Scroller in a browser: it stays at the newest message until a person leaves. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

/** Root, Viewport and Jump in one module, as they name one family. */
function scroller() {
  const file = fileURLToPath(new URL('./message-scroller.proto.ts', import.meta.url));
  const part = (name) => `
    export const ${name} = definePrototype({ name: 'test-messages-${name.toLowerCase()}', setup() {
      asMessageScroller${name}();
      return (view) => view.el('div', {}, [view.slot()]);
    } });`;
  const from = '../../prototypes/base/src/message-scroller';
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(
        new URL('./fixtures/authoring-feedback/tsconfig.json', import.meta.url)
      ),
      sourceOverrides: {
        [file]: `import { definePrototype } from '@proto.ui/core/authoring';
          import { asMessageScrollerRoot } from '${from}/root.proto';
          import { asMessageScrollerViewport } from '${from}/viewport.proto';
          import { asMessageScrollerJump } from '${from}/jump.proto';
          ${['Root', 'Viewport', 'Jump'].map(part).join('')}
          export default definePrototype({ name: 'test-messages', setup() {
            return (view) => view.el('div', {}, [
              view.child(Root, { key: 'root', props: {} }),
              view.child(Viewport, { key: 'viewport', props: {} }),
              view.child(Jump, { key: 'jump', props: {} }),
            ]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'Messages' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

/** Five messages of 100 in a Viewport of 200, and a Jump below it. */
function mount({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, Vue, Root, Viewport, Jump } =
    window.consumer;
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = `
    main > *, main > * > * { display: block; width: 300px; }
    main > * > :first-child { height: 200px; }
    main > * > :last-child { height: 40px; }`;
  const host = document.body.appendChild(document.createElement('main'));
  const view = {};
  const props = { newContentCount: 2.5, a11yLabel: 'Team' };
  const keep = (name) => (part) => (view[name] = part ?? view[name]);
  if (target === 'react')
    flushSync(() =>
      createRoot(host).render(
        createElement(
          Root,
          props,
          createElement(Viewport, { ref: keep('viewport') }),
          createElement(Jump, { ref: keep('jump') })
        )
      )
    );
  else if (target === 'vue2') {
    const vm = new Vue({
      render: (create) =>
        create(Root, { props }, [
          create(Viewport, { ref: 'viewport' }),
          create(Jump, { ref: 'jump' }),
        ]),
    }).$mount(host.appendChild(document.createElement('div')));
    keep('viewport')(vm.$refs.viewport.handle);
    keep('jump')(vm.$refs.jump.handle);
  } else if (target === 'vue3')
    createApp({
      render: () =>
        h(Root, props, () => [
          h(Viewport, { ref: keep('viewport') }),
          h(Jump, { ref: keep('jump') }),
        ]),
    }).mount(host);
  else {
    for (const [tag, Part] of Object.entries({ root: Root, viewport: Viewport, jump: Jump }))
      customElements.define(`messages-${tag}`, Part);
    const root = document.createElement('messages-root');
    root.setProps(props);
    for (const name of ['viewport', 'jump'])
      keep(name)(root.appendChild(document.createElement(`messages-${name}`)));
    host.append(root);
  }
  view.surface = host.querySelector(':scope > * > :first-child');
  view.add = (where) => {
    const row = document.createElement('div');
    row.style.cssText = 'height:100px';
    view.surface[where](row);
  };
  for (let row = 0; row < 5; row++) view.add('append');
  window.messages = view;
}

test('it stays at the newest message, lets a person go and comes back with Jump', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const component = scroller();
  for (const [target, emit] of Object.entries(emitters))
    await t.test(target, async () => {
      const source = emit(component);
      typecheckNativeModule(source, target);
      const names = ['Root', 'Viewport', 'Jump'];
      await inputTraces(browser, target, names, { messages: source }, mount, {
        exercise: async (page) => {
          /** The place of the surface, its two facts, and what Jump has heard. */
          const reaches = (top, atEnd, following) =>
            page.waitForFunction(
              (wanted) => {
                const { surface, viewport, jump } = window.messages;
                const now = [surface.scrollTop, viewport.atEnd, viewport.following, jump.atEnd];
                return JSON.stringify(now) === wanted;
              },
              JSON.stringify([top, atEnd, following, atEnd]),
              { timeout: 5000 }
            );
          const add = (where) => page.evaluate((where) => window.messages.add(where), where);
          await reaches(300, true, true);
          const surface = page.getByRole('region', { name: 'Team' });
          assert.equal(await surface.getAttribute('tabindex'), '0');
          assert.equal(await page.evaluate(() => window.messages.jump.newContentCount), 2);
          await add('append');
          await reaches(400, true, true);

          await page.mouse.move(150, 100);
          await page.mouse.wheel(0, -250);
          await reaches(150, false, false);
          await add('append');
          await page.waitForTimeout(100);
          await reaches(150, false, false);
          await add('prepend');
          await reaches(250, false, false);

          await page.mouse.click(150, 220);
          await reaches(600, true, true);
          await page.evaluate(() => window.messages.viewport.pauseFollowing());
          await reaches(600, true, false);
          await add('append');
          await reaches(600, false, false);
          await page.evaluate(() => window.messages.viewport.jumpToEnd());
          await reaches(700, true, true);
        },
      });
    });
});
