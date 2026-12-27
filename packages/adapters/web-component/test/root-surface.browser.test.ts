// @vitest-environment node
import { expect, it } from 'vitest';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';
import {
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
} from '../../../cli/src/services/proto-style-css';
const harness = useShadowBrowserHarness();
it('native WC Root Surfaces own paint, focus and events across direct and split shadow profiles', async () => {
  const page = await harness.browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.addScriptTag({ content: harness.script });
    const css = renderProtoStyleTokenCss(['p-2']);
    await page.addStyleTag({ content: css });
    const results = await page.evaluate(
      async ({ css, artifact }) => {
        const { author, adapt, authorAccessible, authorFocusable, authorTrigger, tw } = (
          window as any
        ).Closeout;
        const settle = () =>
          new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        const out: any[] = [];
        let seq = 0;
        for (const kind of ['host', 'materialized', 'declared'])
          for (const mode of ['light', 'shadow', 'split']) {
            const proto = author({
              name: `browser-${++seq}`,
              rootSurface: {
                resolution: kind === 'declared' ? { kind, tag: 'section' } : { kind },
                layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
              },
              setup(def: any) {
                const count = def.state.define('count', { initialize: () => 0 });
                def.expose.state('count', count);
                const a11y = authorAccessible();
                a11y.role('region');
                a11y.name('Carrier');
                const focus = authorFocusable();
                def.expose.method('focusSelf', focus.focusSelf);
                authorTrigger();
                def.rule({ when: () => true, style: tw('p-2') });
                def.event.on(
                  'press.commit',
                  def.action('press', (run: any) => run.set(count, run.get(count) + 1))
                );
                return (r: any) => r.el('div', {}, [r.el('span', {}, ['child']), r.slot()]);
              },
            });
            const Element = adapt(proto, {
              registerAs: `browser-root-surface-${seq}`,
              shadow:
                mode === 'light'
                  ? false
                  : mode === 'shadow'
                    ? true
                    : { mode: 'open', presentation: 'split', styleArtifact: artifact },
            });
            const host = new Element();
            const caller = document.createElement('b');
            caller.textContent = 'caller';
            host.append(caller);
            document.body.append(host);
            await settle();
            const carrier =
              kind === 'host' && mode !== 'split'
                ? host
                : (host.shadowRoot ?? host).querySelector('[part="surface"]');
            if (mode === 'shadow' && kind !== 'host') {
              const sheet = document.createElement('style');
              sheet.textContent = css;
              host.shadowRoot.append(sheet);
            }
            host.getExposes().focusSelf();
            await settle();
            const templateRoot = kind === 'host' && mode === 'shadow' ? host.shadowRoot : carrier;
            const row = {
              kind,
              mode,
              role: carrier.getAttribute('role'),
              tab: carrier.tabIndex,
              display: getComputedStyle(carrier).display,
              padding: getComputedStyle(carrier).paddingTop,
              focused: (host.shadowRoot?.activeElement ?? document.activeElement) === carrier,
              childTag: templateRoot.firstElementChild?.localName,
              ownCount: 0,
              shellCount: 0,
              shellRole: carrier === host ? null : host.getAttribute('role'),
              parts: (host.shadowRoot ?? host).querySelectorAll('[part~="surface"]').length,
              caller:
                mode === 'light'
                  ? carrier.contains(caller)
                  : templateRoot.querySelector('slot').assignedNodes().includes(caller),
            };
            carrier.click();
            await settle();
            row.ownCount = host.getExposes().count.get();
            if (carrier !== host) host.click();
            await settle();
            row.shellCount = host.getExposes().count.get();
            out.push(row);
            host.remove();
            await settle();
          }
        const Neutral = adapt(
          author({
            name: 'neutral-browser',
            rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
            setup: () => (r: any) => r.el('div', {}, ['child']),
          }),
          { registerAs: 'neutral-browser-root' }
        );
        const n = new Neutral();
        document.body.append(n);
        await settle();
        out.push({
          neutral: true,
          display: getComputedStyle(n).display,
          width: n.getBoundingClientRect().width,
          childTag: n.firstElementChild.localName,
          childWidth: n.firstElementChild.getBoundingClientRect().width,
        });
        n.remove();
        await settle();
        return out;
      },
      { css, artifact: renderProtoShadowSplitStyleArtifact(['p-2']) }
    );
    expect(errors).toEqual([]);
    for (const row of results) {
      expect(row.childTag).toBe('div');
      if (row.neutral) {
        expect(row.display).toBe('contents');
        expect(row.width).toBe(0);
        expect(row.childWidth).toBeGreaterThan(0);
        continue;
      }
      expect(row, `${row.kind}/${row.mode}`).toMatchObject({
        role: 'region',
        tab: 0,
        focused: true,
        display: 'block',
        padding: '8px',
        ownCount: 1,
        shellCount: 1,
        shellRole: null,
        caller: true,
        parts: row.kind === 'host' && row.mode !== 'split' ? 0 : 1,
      });
    }
  } finally {
    await page.close();
  }
});
