/** The official Drawer in a browser: a hand leads its panel through the handle on every Web target. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

/** Root, content and handle in one module, as they name one family. */
function drawer() {
  const file = fileURLToPath(new URL('./drawer.proto.ts', import.meta.url));
  const part = (name) => `
    export const ${name} = definePrototype({ name: 'test-drawer-${name.toLowerCase()}', setup() {
      asDrawer${name}();
      return (view) => view.el('div', {}, [view.slot()]);
    } });`;
  const from = '../../prototypes/base/src/drawer';
  const result = produceComponentIR(
    createProtoProgram({
      rootNames: [file],
      project: fileURLToPath(
        new URL('./fixtures/authoring-feedback/tsconfig.json', import.meta.url)
      ),
      sourceOverrides: {
        [file]: `import { definePrototype } from '@proto.ui/core/authoring';
          import { asDrawerRoot } from '${from}/root.proto';
          import { asDrawerContent } from '${from}/content.proto';
          import { asDrawerHandle } from '${from}/handle.proto';
          ${['Root', 'Content', 'Handle'].map(part).join('')}
          export default definePrototype({ name: 'test-drawer', setup() {
            return (view) => view.el('div', {}, [
              view.child(Root, { key: 'root', props: {} }),
              view.child(Content, { key: 'content', props: {} }),
              view.child(Handle, { key: 'handle', props: {} }),
            ]);
          } });`,
      },
    }),
    { fileName: file, publicName: 'Drawer' }
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function mount({ target }) {
  const { createElement, createRoot, flushSync, createApp, h, Vue, Root, Content, Handle } =
    window.consumer;
  const host = document.body.appendChild(document.createElement('main'));
  const root = { defaultOpen: true };
  const content = { snapPoints: [0.4, 0.8] };
  if (target === 'react')
    flushSync(() =>
      createRoot(host).render(
        createElement(Root, root, createElement(Content, content, createElement(Handle)))
      )
    );
  else if (target === 'vue2')
    new Vue({
      render: (create) =>
        create(Root, { props: root }, [create(Content, { props: content }, [create(Handle)])]),
    }).$mount(host.appendChild(document.createElement('div')));
  else if (target === 'vue3')
    createApp({
      render: () => h(Root, root, () => h(Content, content, () => h(Handle))),
    }).mount(host);
  else {
    const part = (name, Part, props) => {
      customElements.define(name, Part);
      const element = document.createElement(name);
      element.setProps(props);
      return element;
    };
    const elements = [
      part('drawer-root', Root, root),
      part('drawer-content', Content, content),
      part('drawer-handle', Handle, {}),
    ];
    elements[1].append(elements[2]);
    elements[0].append(elements[1]);
    host.append(elements[0]);
  }
}

test('a hand leads the panel of the Drawer, and a spring takes it on', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const component = drawer();
  for (const target of Object.keys(emitters))
    await t.test(target, async () => {
      const module = emitters[target](component);
      typecheckNativeModule(module, target);
      const exercise = async (page) => {
        await page.addStyleTag({
          content: '.fixed { position: fixed } [role=separator] { height: 20px; width: 100% }',
        });
        const panel = page.locator('[role=dialog]');
        const { width, height } = page.viewportSize();
        const shown = async () => (height - (await panel.boundingBox()).y) / height;
        const near = async (share, at) => {
          const now = await shown();
          assert.ok(Math.abs(now - share) < 0.01, `${at}: ${now}`);
        };
        const to = (share) => page.mouse.move(width / 2, height * (1 - share) + 10);
        await page.waitForTimeout(600);
        await near(0.8, 'open');
        await to(0.8);
        await page.mouse.down();
        await to(0.65);
        await to(0.5);
        await page.waitForTimeout(150);
        await near(0.5, 'in the hand');
        await page.mouse.up();
        await page.waitForTimeout(900);
        await near(0.4, 'at the nearest point');
        await to(0.4);
        await page.mouse.down();
        await to(0.2);
        await to(0.05);
        await page.waitForTimeout(150);
        await near(0.05, 'below the lowest point');
        await page.mouse.up();
        await page.waitForTimeout(900);
        assert.equal(await panel.isVisible(), false, 'dismissed');
      };
      await inputTraces(browser, target, ['Root', 'Content', 'Handle'], { module }, mount, {
        exercise,
      });
    });
});
