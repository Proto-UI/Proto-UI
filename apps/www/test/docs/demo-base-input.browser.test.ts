// @vitest-environment node
import type { Browser } from 'playwright-core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  RUNTIMES,
  applyColorScheme,
  launchBrowser,
  selectRuntime,
  startServer,
  stopServer,
} from '../helpers/browser-harness';
import { createInputEvidence, type InputEvidenceSession } from './input-visual-evidence';

let browser: Browser;
let baseUrl = '';
let evidenceDir = '';
let evidence: InputEvidenceSession;
beforeAll(async () => {
  evidenceDir = process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR
    ? join(process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR, 'base-input')
    : await mkdtemp(join(tmpdir(), 'pui-input-base-'));
  console.info('[base-input-evidence] ' + evidenceDir);
  baseUrl = await startServer(['/en/ui-libraries/base/input/', '/zh-cn/ui-libraries/base/input/']);
  browser = await launchBrowser();
  evidence = await createInputEvidence(evidenceDir, 'base', browser);
}, 180_000);
afterAll(async () => {
  try {
    await browser?.close();
  } finally {
    try {
      await evidence?.finish();
    } finally {
      await stopServer();
    }
  }
}, 60_000);

// P-BASE-INPUT-PHYSICAL-TARGET, VALUE-OWNERSHIP, A11Y-AND-FOCUS, BOUNDARY.
// Real reader controls and actual editors; no fabricated preview state.
describe.sequential('Base Input live documentation RuntimeBox', () => {
  for (const locale of ['en', 'zh-cn'] as const)
    it.each(RUNTIMES)(
      locale + '/%s: real Base editors and runtime replacement',
      async (runtime) => {
        const context = await browser.newContext({
          viewport: { width: 960, height: 800 },
          colorScheme: 'light',
        });
        // Explicit unavailable-CDN condition, not a mocked framework or editor.
        const blockedFrameworkRequests: string[] = [];
        await context.route('https://esm.sh/**', async (route) => {
          blockedFrameworkRequests.push(route.request().url());
          await route.abort('blockedbyclient');
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          const response = await page.goto(baseUrl + '/' + locale + '/ui-libraries/base/input/', {
            waitUntil: 'domcontentloaded',
          });
          expect(response?.status()).toBe(200);
          await applyColorScheme(page, 'light');
          const preview = page.locator('[data-previewer-id]').first();
          // A reader reveals the lazy preview before operating its runtime control.
          await preview.scrollIntoViewIfNeeded();
          try {
            await selectRuntime(page, preview, runtime, 'input', 4);
          } catch (error) {
            console.error(
              '[base-input-readiness] ' +
                JSON.stringify({
                  locale,
                  runtime,
                  errors,
                  facts: await preview.evaluate((root) => ({
                    mode: (root as HTMLElement).dataset.projectionMode,
                    hostHTML: root.querySelector('.host')?.innerHTML.slice(0, 3600),
                    roots: [...root.querySelectorAll('[data-pui-root]')].map(
                      (node) => node.tagName
                    ),
                    physicalInputs: root.querySelectorAll('input').length,
                    runtimeControl: root
                      .querySelector('[data-adapter-select-root]')
                      ?.outerHTML.slice(0, 900),
                  })),
                })
            );
            await evidence.capture(preview, {
              locale,
              runtime,
              scheme: 'light',
              state: 'readiness-failed',
              observations: { errors },
            });
            throw error;
          }
          const host = preview.locator('.host');
          const capture = async (scheme: 'light' | 'dark', state: string) =>
            evidence.capture(preview, {
              locale,
              runtime,
              scheme,
              state,
              observations: await host.locator('input').evaluateAll((inputs) =>
                inputs.map((element) => {
                  const input = element as HTMLInputElement;
                  const rect = input.getBoundingClientRect();
                  return {
                    value: input.value,
                    disabled: input.disabled,
                    readOnly: input.readOnly,
                    focused: input === document.activeElement,
                    nativeFocusVisible: input.matches(':focus-visible'),
                    width: rect.width,
                    height: rect.height,
                  };
                })
              ),
            });
          expect(await host.locator('input,textarea,[contenteditable]').count()).toBe(4);
          expect(
            await host
              .locator('input')
              .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).type))
          ).toEqual(Array(4).fill('text'));
          const editable = host.getByRole('textbox', { name: 'Editable Base Input', exact: true });
          const controlled = host.getByRole('textbox', {
            name: 'Controlled Base Input',
            exact: true,
          });
          const disabled = host.getByRole('textbox', { name: 'Disabled Base Input', exact: true });
          const readonly = host.getByRole('textbox', { name: 'Read-only Base Input', exact: true });
          expect(await editable.inputValue()).toBe('Edit this Base Input');
          expect(await controlled.inputValue()).toBe('Owner-controlled value');
          expect(await disabled.isDisabled()).toBe(true);
          expect(await readonly.getAttribute('readonly')).not.toBeNull();
          await capture('light', 'initial');
          await editable.fill('Uncontrolled edit');
          expect(await editable.inputValue()).toBe('Uncontrolled edit');
          await capture('light', 'uncontrolled-edit');
          await host.getByRole('button', { name: 'Set latest default', exact: true }).click();
          expect(await editable.inputValue()).toBe('Uncontrolled edit');
          await expect
            .poll(async () => host.locator('[data-demo-ref="resetStatus"]').textContent())
            .toBe('Default changed to "Latest default"; current value: "Uncontrolled edit"');
          await host.getByRole('button', { name: 'Reset to default', exact: true }).click();
          await expect.poll(async () => editable.inputValue()).toBe('Latest default');
          await expect
            .poll(async () => host.locator('[data-demo-ref="resetStatus"]').textContent())
            .toBe('Reset accepted: true; value: "Latest default"; editing events: 0');
          await capture('light', 'reset-latest-default');
          await host.getByRole('button', { name: 'Reset to sample', exact: true }).click();
          await expect.poll(async () => editable.inputValue()).toBe('Newvalue');
          await expect
            .poll(async () => host.locator('[data-demo-ref="resetStatus"]').textContent())
            .toBe('Reset accepted: true; value: "Newvalue"; editing events: 0');
          await capture('light', 'reset-canonical-sample');
          await controlled.fill('Controlled accepted');
          await expect.poll(async () => controlled.inputValue()).toBe('Controlled accepted');
          await expect
            .poll(async () => host.locator('[data-demo-ref="status"]').textContent())
            .toBe('Owner accepted: Controlled accepted');
          await capture('light', 'owner-accepted');
          await host.getByRole('button', { name: 'Try controlled reset', exact: true }).click();
          expect(await controlled.inputValue()).toBe('Controlled accepted');
          await expect
            .poll(async () => host.locator('[data-demo-ref="resetStatus"]').textContent())
            .toBe('Reset accepted: false; value: "Controlled accepted"; editing events: 0');
          expect(await host.locator('input,textarea,[contenteditable]').count()).toBe(4);
          await capture('light', 'controlled-reset');
          await readonly.focus();
          expect(await readonly.evaluate((element) => element === document.activeElement)).toBe(
            true
          );
          await readonly.press('End');
          await readonly.press('x');
          expect(await readonly.inputValue()).toBe('Read-only value');
          expect(await disabled.inputValue()).toBe('Unavailable');
          const hints = await editable.evaluate((element) => {
            const input = element as HTMLInputElement;
            return {
              type: input.type,
              name: input.name,
              inputMode: input.inputMode,
              enterKeyHint: input.enterKeyHint,
              minLength: input.minLength,
              maxLength: input.maxLength,
            };
          });
          expect(hints).toEqual({
            type: 'text',
            name: 'protocol-note',
            inputMode: 'text',
            enterKeyHint: 'done',
            minLength: 1,
            maxLength: 120,
          });
          await capture('light', 'readonly');
          await applyColorScheme(page, 'dark');
          await capture('dark', 'readonly');
          const replacement = runtime === 'react' ? 'vue' : 'react';
          await selectRuntime(page, preview, replacement, 'input', 4);
          expect(await host.locator('input,textarea,[contenteditable]').count()).toBe(4);
          expect(
            await host
              .getByRole('textbox', { name: 'Editable Base Input', exact: true })
              .inputValue()
          ).toBe('Edit this Base Input');
          expect(
            await host
              .getByRole('textbox', { name: 'Controlled Base Input', exact: true })
              .inputValue()
          ).toBe('Owner-controlled value');
          expect(await host.locator('[data-demo-ref="resetStatus"]').textContent()).toBe(
            'No reset requested.'
          );
          await capture('dark', 'remounted');
          expect(errors).toEqual([]);
          expect(blockedFrameworkRequests).toEqual([]);
        } finally {
          await context.close();
        }
      },
      90_000
    );
});
