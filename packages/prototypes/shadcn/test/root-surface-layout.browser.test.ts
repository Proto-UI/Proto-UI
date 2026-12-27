// @vitest-environment node
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';

it('keeps authored hidden participation above the explicit Tabs panel layout', async () => {
  const built = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import { tabsRoot, tabsContent } from './packages/prototypes/shadcn/src/tabs';
        import { styleScope } from './packages/prototypes/shadcn/src/style-scope';
        AdaptToWebComponent(styleScope);
        AdaptToWebComponent(tabsRoot);
        AdaptToWebComponent(tabsContent);
        window.mountTabs = async () => {
          const scope = document.createElement(styleScope.name);
          const root = document.createElement(tabsRoot.name);
          const a = document.createElement(tabsContent.name);
          const b = document.createElement(tabsContent.name);
          const first = document.createElement('span');
          const second = document.createElement('span');
          first.textContent = 'Alpha panel';
          second.textContent = 'Beta panel';
          a.append(first); b.append(second);
          setElementProps(root, { value: 'a' });
          setElementProps(a, { value: 'a', keepMounted: true });
          setElementProps(b, { value: 'b', keepMounted: true });
          root.append(a, b); scope.append(root); document.body.append(scope);
          const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
          const sample = () => ({
            displays: [getComputedStyle(a).display, getComputedStyle(b).display],
            neutralDisplay: getComputedStyle(scope).display,
            hidden: [a.getAttribute('aria-hidden'), b.getAttribute('aria-hidden')],
            contentRetained: a.contains(first) && b.contains(second),
          });
          await flush(); const before = sample();
          setElementProps(root, { value: 'b' }); await flush();
          return { before, after: sample() };
        };`,
    },
    bundle: true,
    platform: 'browser',
    format: 'iife',
    write: false,
  });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><head></head><body></body></html>');
    await page.addStyleTag({
      content: renderProtoStyleTokenCss(['hidden', 'data-[hidden]:hidden']),
    });
    await page.addScriptTag({ content: built.outputFiles[0].text });
    const result = await page.evaluate(() => (window as any).mountTabs());
    expect(result.before).toEqual({
      displays: ['block', 'none'],
      neutralDisplay: 'contents',
      hidden: ['false', 'true'],
      contentRetained: true,
    });
    expect(result.after).toEqual({
      displays: ['none', 'block'],
      neutralDisplay: 'contents',
      hidden: ['true', 'false'],
      contentRetained: true,
    });
  } finally {
    await browser.close();
  }
}, 30000);
