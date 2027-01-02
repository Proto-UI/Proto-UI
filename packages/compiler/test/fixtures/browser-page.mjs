import assert from 'node:assert/strict';
import { after } from 'node:test';

export async function openPage(t, browser, origin, script) {
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    try {
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
  await page.goto(origin);
  await page.addScriptTag({ content: script });
  return page;
}

// A test worker owns one lazily launched browser. A failed launch is retryable; the
// explicit suite hook cannot be kept alive by Chromium as a beforeExit hook could.
let launching;
function workerChromium() {
  if (!launching) {
    const attempt = import('playwright-core').then(({ chromium }) =>
      chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE })
    );
    launching = attempt;
    attempt.then(
      (browser) =>
        browser.once('disconnected', () => {
          if (launching === attempt) launching = undefined;
        }),
      () => {
        if (launching === attempt) launching = undefined;
      }
    );
  }
  return launching;
}

after(async () => {
  const pending = launching;
  launching = undefined;
  // A rejected launch already failed its requesting test, and owns no browser.
  const browser = await pending?.catch(() => undefined);
  if (browser) await browser.close();
});

/**
 * A fresh context, exposing newPage(), for one test. The callback form retires it in
 * finally; existing test bodies may omit the callback and the test hook owns cleanup.
 */
export async function withChromium(t, run) {
  const context = await (await workerChromium()).newContext();
  if (!run) {
    t.after(() => context.close());
    return context;
  }
  try {
    return await run(context);
  } finally {
    await context.close();
  }
}

/** An isolated page and its context, scoped to this callback. */
export function withPage(t, run) {
  return withChromium(t, async (context) => run(await context.newPage()));
}
