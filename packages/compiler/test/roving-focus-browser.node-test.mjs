import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createParts, webEmitters } from './fixtures/web-hosts.mjs';

const component = createParts([], {
  'brutalist/tabs/moved': `
    import { definePrototype } from '@proto.ui/core/authoring';
    import Root from './root.proto';
    import List from './list.proto';
    import Trigger from './trigger.proto';
    export default definePrototype({
      rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'moved-tabs',
      setup: () => (r) => r.el('div', {}, [
        r.child(Root, { key: 'root', props: {} }),
        r.child(List, { key: 'list', props: {} }),
        r.child(Trigger, { key: 'trigger', props: {} }),
      ]),
    });`,
});
const tabs = component('brutalist/tabs/moved');

for (const target of ['web-components', 'react']) {
  test(`${target}: compiled Brutalist Tabs keep one tab stop after a synchronous move`, async (t) => {
    const source = webEmitters[target](tabs);
    const { outputFiles } = await build({
      stdin: {
        contents:
          target === 'react'
            ? `${source}\nexport { createElement } from 'react'; export { createRoot } from 'react-dom/client';`
            : source,
        resolveDir: import.meta.dirname,
        loader: 'ts',
      },
      bundle: true,
      write: false,
      globalName: 'parts',
    });
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate((target) => {
      const { Root, List, Trigger, createElement, createRoot } = window.parts;
      const shadow = document.body.attachShadow({ mode: 'open' });
      const host = shadow.appendChild(document.createElement('section'));
      if (target === 'react') {
        const h = createElement;
        createRoot(host).render(
          h(
            Root,
            { defaultValue: 'a' },
            h(List, {}, h(Trigger, { value: 'a' }, 'A'), h(Trigger, { value: 'b' }, 'B'))
          )
        );
      } else {
        customElements.define('test-root', Root);
        customElements.define('test-list', List);
        customElements.define('test-trigger', Trigger);
        const root = Object.assign(new Root(), { defaultValue: 'a' });
        const list = new List();
        list.append(
          Object.assign(new Trigger(), { value: 'a', textContent: 'A' }),
          Object.assign(new Trigger(), { value: 'b', textContent: 'B' })
        );
        root.append(list);
        host.append(root);
      }
    }, target);
    const triggers = page.getByRole('tab');
    await triggers.first().focus();
    const readFocus = () =>
      triggers.evaluateAll((items) => {
        let active = document.activeElement;
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
        return { focused: items.indexOf(active), tabIndex: items.map((item) => item.tabIndex) };
      });
    const first = { focused: 0, tabIndex: [0, -1] };
    const last = { focused: 1, tabIndex: [-1, 0] };
    assert.deepEqual(await readFocus(), first);
    await page.locator('section').evaluate((host) => host.parentNode.append(host));
    await triggers.first().focus();
    for (const [key, expected] of [
      ['ArrowRight', last],
      ['ArrowLeft', first],
      ['End', last],
      ['Home', first],
    ]) {
      await page.keyboard.press(key);
      assert.deepEqual(await readFocus(), expected, key);
    }
    if (target === 'web-components') {
      const retired = await page.getByRole('tablist').evaluate(async (list) => {
        list.remove();
        await Promise.resolve();
        return (
          !list.hasAttribute('data-pui-focus-roving') &&
          !list.querySelector('[data-pui-focus-roving-member]')
        );
      });
      assert.equal(retired, true);
    }
    assert.deepEqual(errors, []);
  });
}
