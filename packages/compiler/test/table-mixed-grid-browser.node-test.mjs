import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { inputTraces } from './fixtures/input-consumer.mjs';
import { MIXED_TABLE_SOURCE, mountMixedGrid } from './fixtures/mixed-table-grid.mjs';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

test(
  'FR-4 mixed grid: actual compiled Web queries retain primary-role identity across interleaved cells',
  { timeout: 120000 },
  async (t) => {
    const entry = path.join(import.meta.dirname, '__mixed_grid.proto.ts');
    const program = createProtoProgram({
      rootNames: [entry],
      currentDirectory: repoRoot,
      compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      sourceOverrides: { [entry]: MIXED_TABLE_SOURCE },
    });
    const produced = produceComponentIR(program, { fileName: entry, publicName: 'MixedGridShell' });
    assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
    const ir = produced.component;
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    try {
      for (const [target, emit] of [
        ['react', emitReact],
        ['vue3', emitVue3],
        ['vue2', emitVue2],
        ['web-components', emitWebComponents],
      ]) {
        await t.test(target, async () => {
          const code = emit(ir, { componentName: 'MixedGridShell' });
          await inputTraces(
            browser,
            target,
            ['Grid', 'Row', 'Header', 'Data'],
            { grid: code },
            mountMixedGrid,
            {
              exercise: async (page) => {
                page.setDefaultTimeout(5000);
                // The row contexts have actually published their live identities.
                await page.waitForFunction(
                  () => document.querySelectorAll('[role=row][aria-rowindex]').length === 2
                );
                const d2 = page.getByText('D2', { exact: true });
                await d2.click();
                await page.waitForFunction(
                  () =>
                    [...document.querySelectorAll('[role=cell]')]
                      .find((el) => el.textContent === 'D2')
                      ?.getAttribute('aria-colindex') === '3'
                );
                await page.evaluate(() => {
                  const header = document.querySelector('[role=columnheader]');
                  window.originalDataCell = [...document.querySelectorAll('[role=cell]')].find(
                    (el) => el.textContent === 'D2'
                  );
                  header.parentNode.append(header);
                });
                await d2.click();
                await page.waitForFunction(
                  () => window.originalDataCell.getAttribute('aria-colindex') === '1'
                );
                assert.equal(
                  await page.evaluate(
                    () =>
                      window.originalDataCell ===
                      [...document.querySelectorAll('[role=cell]')].find(
                        (el) => el.textContent === 'D2'
                      )
                  ),
                  true
                );
                await page.evaluate(() => window.retireGrid());
                await page.waitForFunction(() => !document.querySelector('[role=table]'));
              },
            }
          );
        });
      }
    } finally {
      await browser.close();
    }
  }
);
