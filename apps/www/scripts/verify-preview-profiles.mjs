// Exercise the production renderer. Dispatching keydown on a saved tab node
// would bypass the browser's focus routing and hide a lost second shortcut.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4321');
const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
try {
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(new URL('/en/ui-libraries/shadcn/tabs/', origin).href);
  const selector = '[data-previewer-id][data-demo-id="demo-shadcn-tabs-profile-switch"]';
  const root = page.locator(selector);
  await root.scrollIntoViewIfNeeded();
  const select = root.locator('[data-preview-profile] select[data-preview-profile-select]');
  const password = root.locator('.host [data-demo-ref="passwordTab"]');
  const panel = root.locator('.host [data-demo-ref="passwordContent"]');
  const focused = () => panel.evaluate((node) => node.ownerDocument.activeElement === node);
  const expectProfile = (name, key) =>
    page.waitForFunction(
      ({ selector, name, key }) => {
        const demo = document.querySelector(selector);
        const code = demo.querySelector('[data-code-content] code');
        const control = demo.querySelector(
          '[data-preview-profile] select[data-preview-profile-select]'
        );
        const labelId = control?.getAttribute('aria-labelledby');
        const labelText = labelId
          ? demo.querySelector('#' + CSS.escape(labelId))?.textContent?.trim()
          : '';
        return (
          control?.value === key &&
          control.selectedOptions[0]?.textContent === name &&
          Boolean(labelText) &&
          !control.disabled &&
          demo.querySelector('.host')?.textContent.includes('Active preset: ' + key) &&
          code?.dataset.previewProfile === key &&
          code.dataset.rawCode === code.textContent &&
          (code.textContent.includes(`styleProfile = '${key}'`) ||
            code.textContent.includes(`styleProfile: '${key}'`))
        );
      },
      { selector, name, key }
    );
  const labelOk = await select.evaluate((node) => {
    const id = node.getAttribute('aria-labelledby');
    const label = id ? node.ownerDocument.getElementById(id) : null;
    return Boolean(label && label.textContent?.trim());
  });
  assert(labelOk, 'profile select must keep an accessible label association');
  for (const runtime of ['wc', 'react', 'vue', 'vue2']) {
    if (runtime !== 'wc') {
      await root.locator(`[data-runtime-tab="${runtime}"]`).click();
      await page.waitForFunction(
        ({ selector, runtime }) =>
          document.querySelector(selector).__previewer__.getCurrentRuntime() === runtime,
        { selector, runtime }
      );
      await expectProfile('Nova', 'nova');
    }
    await select.selectOption('luma');
    assert.equal(await select.inputValue(), 'luma');
    await expectProfile('Luma', 'luma');
    await root.locator('.host [data-demo-ref="profile-nova"]').click();
    await expectProfile('Nova', 'nova');
    await password.click();
    await page.keyboard.press('Tab');
    assert(await focused(), runtime + ' did not enter Password');
    for (const [key, label, id] of [
      ['Alt+3', 'New York v4', 'new-york-v4'],
      ['Alt+1', 'Nova', 'nova'],
    ]) {
      await page.keyboard.press(key);
      await expectProfile(label, id);
      assert.equal(await password.getAttribute('aria-selected'), 'true');
      assert(await focused(), runtime + ' lost Password focus after ' + key);
    }
    console.log(runtime, 'profile, selection, focus and copied source agree');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
