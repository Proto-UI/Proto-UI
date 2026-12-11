import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { equals } from '../../core/src/authoring.ts';
import { authoredEqualsSource } from './fixtures/authoring-source.mjs';
import { bundleInputConsumer, emitters } from './fixtures/input-consumer.mjs';

const cases = [
  { leftNum: +0, rightNum: -0, leftText: 'x', rightText: 'x', ok: true },
  { leftNum: NaN, rightNum: NaN, leftText: 'x', rightText: 'x', ok: true },
  { leftNum: 1, rightNum: 1, leftText: 'x', rightText: 'y', optA: 'p', optB: 'p', ok: true },
  { leftNum: 1, rightNum: 1, leftText: 'x', rightText: 'x', optA: 'p', ok: false },
  {
    leftNum: 2,
    rightNum: 2,
    leftText: 'ContextKey',
    rightText: 'ContextKey',
    optA: 'p',
    optB: 'q',
    ok: true,
  },
  { leftNum: 2, rightNum: 3, leftText: 'ContextKey', rightText: 'AnatomyFamily', ok: true },
  { leftNum: +0, rightNum: -0, leftText: 'x', rightText: 'x', ok: true },
];

function expected(input) {
  const presence = (value) =>
    value === undefined ? { kind: 'omitted' } : { kind: 'present', value };
  const holder = (brand) => ({ tag: { __brand: brand, debugName: 'same' }, count: 1 });
  const flags = [
    equals(
      { score: input.leftNum, label: input.leftText },
      { score: input.rightNum, label: input.rightText }
    ),
    equals(presence(input.optA), presence(input.optB)),
    equals(
      input.ok ? { kind: 'ok', value: input.leftNum } : { kind: 'err', error: input.leftText },
      { kind: 'ok', value: input.rightNum }
    ),
    equals(holder(input.leftText), holder(input.rightText)),
  ].map((value) => (value ? '1' : '0'));
  return { flags, rendered: flags.join('') };
}

test('generated Web consumers preserve Core equality through live input updates', async (t) => {
  const source = authoredEqualsSource();
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-equals-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bundles = new Map();
  for (const host of Object.keys(emitters)) {
    await t.test(`${host} generated consumer typechecks and bundles`, async () => {
      bundles.set(
        host,
        await bundleInputConsumer(
          directory,
          host,
          source.component,
          host === 'react' ? 'equals-consumer.tsx' : 'equals-consumer.ts',
          'shared/equals-inputs.ts'
        )
      );
    });
  }
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [host, content] of bundles) {
    await t.test(`${host} equality matches Core and rendered text`, async () => {
      const page = await browser.newPage();
      try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.setContent('<main id="app"></main>');
        await page.addScriptTag({ content });
        for (const [index, input] of cases.entries()) {
          assert.deepEqual(
            await page.evaluate((input) => window.compare(input), input),
            expected(input),
            `${host} update ${index}`
          );
        }
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }
});
