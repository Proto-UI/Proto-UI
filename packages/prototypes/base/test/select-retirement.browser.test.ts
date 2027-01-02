// @vitest-environment node
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

let browser: Awaited<ReturnType<typeof launchBrowser>>;
let script: string;

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const bundle = await build({
    stdin: {
      contents: `
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import { selectRoot, selectTrigger, selectValue, selectContent, selectItem }
          from './packages/prototypes/base/src/select';
        for (const proto of [
          selectRoot, selectTrigger, selectValue, selectContent, selectItem
        ]) AdaptToWebComponent(proto);
        const part = (name, props = {}) => {
          const element = document.createElement(name);
          setElementProps(element, props);
          return element;
        };
        const root = part(selectRoot.name, { defaultValue: 'alpha' });
        const trigger = part(selectTrigger.name, { accessibleLabel: 'Choose' });
        const value = part(selectValue.name, { placeholder: 'Pick one' });
        const content = part(selectContent.name);
        const alpha = part(selectItem.name, { value: 'alpha', textValue: 'Alpha' });
        const beta = part(selectItem.name, { value: 'beta', textValue: 'Beta' });
        alpha.textContent = 'Alpha';
        beta.textContent = 'Beta';
        content.append(alpha, beta);
        trigger.append(value);
        root.append(trigger, content);
        document.body.append(root);
        window.fixture = { root, trigger, value, content, alpha, beta };
        window.renameAlpha = () => {
          setElementProps(alpha, { value: 'alpha', textValue: 'Alpha revised' });
          alpha.textContent = 'Alpha revised';
        };
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'browser',
    tsconfig: 'tsconfig.json',
    // Bundle the exact source under test without requiring regenerated package outputs.
    // Subpath exports use the existing project aliases.
    plugins: [
      {
        name: 'adapter-regression-source',
        setup(builder) {
          builder.onResolve({ filter: /^@proto\.ui\/[^/]+$/ }, ({ path: id }) => {
            const name = id.slice('@proto.ui/'.length);
            const family = [
              ['module-', 'modules'],
              ['adapter-', 'adapters'],
              ['prototypes-', 'prototypes'],
              ['compositions-', 'compositions'],
              ['spec-', 'spec'],
            ].find(([prefix]) => name.startsWith(prefix));
            const dir = family ? path.join(family[1]!, name.slice(family[0]!.length)) : name;
            const source = path.resolve('packages', dir, 'src/index.ts');
            return existsSync(source) ? { path: source } : undefined;
          });
          builder.onResolve({ filter: /^@floating-ui\/dom$/ }, () => ({
            path: require.resolve('@floating-ui/dom', {
              paths: [path.resolve('packages/modules/positioning')],
            }),
          }));
        },
      },
    ],
  });
  script = bundle.outputFiles[0]!.text;
  browser = await launchBrowser();
}, 30_000);

afterAll(async () => {
  await browser?.close();
});

it('does not release active selection through an already retired Select domain', async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: script });
    const label = () => page.locator('base-select-value').textContent();
    const trigger = page.locator('base-select-trigger');
    const alpha = page.locator('base-select-item').nth(0);
    const beta = page.locator('base-select-item').nth(1);
    await expect.poll(label).toBe('Alpha');
    expect(await alpha.isVisible()).toBe(false);

    // Native focus rejection while closed must remain intact.
    await trigger.focus();
    await alpha.evaluate((element) => (element as HTMLElement).focus());
    expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true);
    await page.evaluate(() => (window as any).renameAlpha());
    await expect.poll(label).toBe('Alpha revised');

    await trigger.click();
    await expect.poll(() => alpha.isVisible()).toBe(true);
    await beta.click();
    await expect.poll(label).toBe('Beta');
    await expect.poll(() => alpha.isVisible()).toBe(false);
    await trigger.focus();
    await alpha.evaluate((element) => (element as HTMLElement).focus());
    expect(await trigger.evaluate((element) => document.activeElement === element)).toBe(true);

    await trigger.click();
    await expect.poll(() => beta.isVisible()).toBe(true);
    await page.evaluate(() => (window as any).fixture.root.remove());
    await page.waitForFunction(() => {
      const { content, alpha, beta } = (window as any).fixture;
      return !content.isConnected && !alpha.isConnected && !beta.isConnected;
    });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 20_000);
