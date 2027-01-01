/** The official Carousel in a browser: a hand, the wheel and the keys lead it to a Slide. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

/** Root, Viewport and Slide in one module, as they name one family. */
function carousel() {
  const file = fileURLToPath(new URL('./carousel.proto.ts', import.meta.url));
  const part = (name) => `
    export const ${name} = definePrototype({ name: 'test-carousel-${name.toLowerCase()}', setup() {
      asCarousel${name}();
      return (view) => view.el('div', {}, [view.slot()]);
    } });`;
  const from = '../../prototypes/base/src/carousel';
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(
        new URL('./fixtures/authoring-feedback/tsconfig.json', import.meta.url)
      ),
      sourceOverrides: {
        [file]: `import { definePrototype } from '@proto.ui/core/authoring';
          import { asCarouselRoot } from '${from}/root.proto';
          import { asCarouselViewport } from '${from}/viewport.proto';
          import { asCarouselSlide } from '${from}/slide.proto';
          ${['Root', 'Viewport', 'Slide'].map(part).join('')}
          export default definePrototype({ name: 'test-carousel', setup() {
            return (view) => view.el('div', {}, [
              view.child(Root, { key: 'root', props: {} }),
              view.child(Viewport, { key: 'viewport', props: {} }),
              view.child(Slide, { key: 'slide', props: {} }),
            ]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'Carousel' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

/** Two Carousels of five Slides, 300 wide. The owner of the second one keeps its index. */
function mount({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, Vue, Root, Viewport, Slide } =
    window.consumer;
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = `
    main { display: block; width: 300px; }
    main > * { display: block; }
    main > * > * { display: flex; width: 300px; height: 100px; }
    main > * > * > * { flex: none; width: 300px; height: 100px; }`;
  const parts = {};
  const asked = [];
  const five = [0, 1, 2, 3, 4];
  const own = { free: {}, kept: { index: 0 } };
  for (const name of Object.keys(own)) {
    const host = document.body.appendChild(document.createElement('main'));
    host.id = name;
    const hear = ({ index }) => asked.push([name, index]);
    const keep = (part) => (parts[name] = part ?? parts[name]);
    if (target === 'react')
      flushSync(() =>
        createRoot(host).render(
          createElement(
            Root,
            { ...own[name], onIndexChange: hear, ref: keep },
            createElement(Viewport, null, ...five.map((key) => createElement(Slide, { key })))
          )
        )
      );
    else if (target === 'vue2') {
      const vm = new Vue({
        render: (create) =>
          create(Root, { ref: 'root', props: own[name], on: { 'index-change': hear } }, [
            create(
              Viewport,
              {},
              five.map((key) => create(Slide, { key }))
            ),
          ]),
      }).$mount(host.appendChild(document.createElement('div')));
      keep(vm.$refs.root.handle);
    } else if (target === 'vue3')
      createApp({
        render: () =>
          h(Root, { ...own[name], onIndexChange: hear, ref: keep }, () =>
            h(Viewport, null, () => five.map((key) => h(Slide, { key })))
          ),
      }).mount(host);
    else {
      for (const [tag, Part] of Object.entries({ root: Root, viewport: Viewport, slide: Slide }))
        if (!customElements.get(`carousel-${tag}`)) customElements.define(`carousel-${tag}`, Part);
      const root = document.createElement('carousel-root');
      const viewport = document.createElement('carousel-viewport');
      root.setProps(own[name]);
      root.addEventListener('indexChange', ({ detail }) => hear(detail));
      viewport.append(...five.map(() => document.createElement('carousel-slide')));
      root.append(viewport);
      host.append(root);
      keep(root);
    }
  }
  window.carousel = { parts, asked };
}

test('a hand, the wheel and the keys lead the Carousel to a Slide', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const component = carousel();
  for (const [target, emit] of Object.entries(emitters))
    await t.test(target, async () => {
      const source = emit(component);
      typecheckNativeModule(source, target);
      const names = ['Root', 'Viewport', 'Slide'];
      await inputTraces(browser, target, names, { carousel: source }, mount, {
        exercise: async (page) => {
          const at = (name) =>
            page.evaluate((id) => document.querySelector(`#${id} > * > *`).scrollLeft, name);
          const reaches = (name, left, index) =>
            page.waitForFunction(
              ([id, left, index]) =>
                document.querySelector(`#${id} > * > *`).scrollLeft === left &&
                window.carousel.parts[id].index === index,
              [name, left, index],
              { timeout: 5000 }
            );
          const asked = () => page.evaluate(() => window.carousel.asked.splice(0));
          const drag = async (name) => {
            const { x, y } = await page.locator(`#${name} > * > *`).boundingBox();
            await page.mouse.move(x + 250, y + 50);
            await page.mouse.down();
            await page.mouse.move(x + 200, y + 50);
            await page.mouse.move(x + 50, y + 50);
          };
          await page.waitForFunction(() => window.carousel.parts.free.maxIndex === 4);

          await drag('free');
          assert.equal(await at('free'), 200);
          assert.equal(await page.evaluate(() => window.carousel.parts.free.index), 0);
          assert.deepEqual(await asked(), []);
          await page.mouse.up();
          await reaches('free', 300, 1);
          assert.deepEqual(await asked(), [['free', 1]]);

          await page.locator('#free > * > *').focus();
          await page.keyboard.press('ArrowRight');
          await reaches('free', 600, 2);
          await page.keyboard.press('End');
          await reaches('free', 1200, 4);
          await page.keyboard.press('ArrowRight');
          await page.keyboard.press('Home');
          await reaches('free', 0, 0);
          assert.deepEqual(
            await asked(),
            [2, 4, 0].map((index) => ['free', index])
          );

          await page.mouse.move(150, 50);
          await page.mouse.wheel(190, 0);
          await reaches('free', 300, 1);
          assert.deepEqual(await asked(), [['free', 1]]);
          await page.evaluate(() => window.carousel.parts.free.requestIndex(3));
          await reaches('free', 900, 3);

          // The owner keeps its index, so the place comes back.
          await asked();
          await drag('kept');
          assert.equal(await at('kept'), 200);
          await page.mouse.up();
          await reaches('kept', 0, 0);
          assert.deepEqual(await asked(), [['kept', 1]]);
        },
      });
    });
});
