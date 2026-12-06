// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';
import {
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
} from '../../../cli/src/services/proto-style-css';

const harness = useShadowBrowserHarness();

describe('Shadow template style native boundaries', () => {
  it('preserves document precedence between Template dark and data conditions', async () => {
    // Generated stylesheet consumer fixture; no automatic Template projection.
    const tokens = ['dark:p-2', 'data-[open]:p-4'];
    const page = await harness.browser.newPage();
    try {
      await page.addStyleTag({ content: renderProtoStyleTokenCss(tokens) });
      await page.evaluate(
        ({ tokens, css }) => {
          const light = document.createElement('div');
          light.className = 'dark';
          const reference = document.createElement('div');
          reference.id = 'reference';
          reference.textContent = 'Document';
          reference.setAttribute('data-pui-style', tokens.join(' '));
          light.append(reference);
          const host = document.createElement('div');
          host.id = 'shadow';
          host.setAttribute('data-pui-color-scheme', 'dark');
          const root = host.attachShadow({ mode: 'open' });
          const style = document.createElement('style');
          style.textContent = css;
          const local = reference.cloneNode(true) as HTMLElement;
          local.id = 'local';
          root.append(style, local);
          document.body.append(light, host);
        },
        {
          tokens,
          css: renderProtoShadowSplitStyleArtifact(tokens, {
            rootTokens: [],
            templateTokens: tokens,
          }).cssText,
        }
      );
      for (const open of [false, true, false]) {
        const result = await page.evaluate((open) => {
          const reference = document.querySelector<HTMLElement>('#reference')!;
          const local = document
            .querySelector('#shadow')!
            .shadowRoot!.querySelector<HTMLElement>('#local')!;
          for (const el of [reference, local]) el.toggleAttribute('data-open', open);
          return [reference, local].map((el) => getComputedStyle(el).paddingTop);
        }, open);
        expect(result[0]).toBe(open ? '16px' : '8px');
        expect(result[1]).toBe(result[0]);
      }
    } finally {
      await page.close();
    }
  });

  it.each(['light', 'direct', 'split'])(
    'refreshes native entry after input type changes in %s',
    async (profile) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        await page.evaluate(
          async ({ profile, artifact }) => {
            const p = (window as any).Closeout;
            const C = p.adapt(
              p.define({
                name: 'type-entry',
                setup() {
                  p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                  return (r: any) => r.slot();
                },
              }),
              {
                shadow:
                  profile === 'light'
                    ? false
                    : profile === 'direct'
                      ? true
                      : { mode: 'open', presentation: 'split', styleArtifact: artifact },
              }
            );
            const before = document.createElement('button');
            before.id = 'before';
            before.textContent = 'Before';
            const host = new C();
            host.id = 'entry';
            host.innerHTML = '<input id="input" type="hidden">';
            const after = document.createElement('button');
            after.id = 'after';
            after.textContent = 'After';
            document.body.append(before, host, after);
            await new Promise(requestAnimationFrame);
          },
          { profile, artifact: renderProtoShadowSplitStyleArtifact([]) }
        );
        for (const hidden of [true, false, true, false]) {
          await page.locator('#entry').evaluate(async (host, hidden) => {
            host.querySelector('input')!.type = hidden ? 'hidden' : 'text';
            // A frame boundary follows delivery of native mutation records.
            await new Promise(requestAnimationFrame);
          }, hidden);
          expect(await page.locator('#entry').getAttribute('tabindex')).toBe(hidden ? '0' : null);
          await page.locator('#before').focus();
          await page.keyboard.press('Tab');
          expect(await page.evaluate(() => document.activeElement?.id)).toBe(
            hidden ? 'entry' : 'input'
          );
          await page.keyboard.press('Tab');
          expect(await page.evaluate(() => document.activeElement?.id)).toBe('after');
        }
      } finally {
        await page.close();
      }
    }
  );

  it('makes Template-local percentage CSS usable without a Root recipe', async () => {
    // D-FEEDBACK-STYLE-ROLE-RESOLUTION-0001-F/K: this explicit stylesheet
    // consumer probe is not a claim of automatic WC Template style projection.
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const artifact = renderProtoShadowSplitStyleArtifact(['p-2', 'p-[10%]'], {
        rootTokens: ['p-2'],
        templateTokens: ['p-[10%]'],
      });
      const result = await page.evaluate(async (artifact) => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'template-style-scope',
            setup(def: any) {
              def.feedback.style.use(p.tw('p-2'));
              return (r: any) => r.el('div', { style: p.tw('p-[10%]') }, 'Template text');
            },
          }),
          { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
        );
        const host = new C();
        host.style.width = '240px';
        document.body.append(host);
        await new Promise(requestAnimationFrame);
        const surface = host._splitResources.surface.element as HTMLElement;
        const child = surface.querySelector('div') as HTMLElement;
        // WC Template handles remain ignored without a resolver. Explicitly
        // bind the generated ordinary selector in this CSS consumer fixture.
        child.setAttribute('data-pui-style', 'p-[10%]');
        const styles = getComputedStyle(surface);
        const contentWidth =
          surface.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
        return {
          rootPadding: styles.paddingTop,
          childPadding: parseFloat(getComputedStyle(child).paddingTop),
          contentWidth,
          visible: child.getBoundingClientRect().height > 0,
          rootTokens: host.getAttribute('data-pui-split-root-style'),
        };
      }, artifact);
      expect(result.rootPadding).toBe('8px');
      expect(result.childPadding).toBeCloseTo(result.contentWidth * 0.1, 1);
      expect(result.visible).toBe(true);
      expect(result.rootTokens).toBe('p-2');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
