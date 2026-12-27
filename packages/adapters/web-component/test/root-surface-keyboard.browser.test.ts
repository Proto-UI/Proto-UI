// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';

const harness = useShadowBrowserHarness();
const artifact = renderProtoShadowSplitStyleArtifact(['block']);

async function mount(page: Awaited<ReturnType<typeof harness.browser.newPage>>, profile: string) {
  await page.addScriptTag({ content: harness.script });
  return page.evaluate(
    async ({ profile, artifact }) => {
      const p = (window as any).Closeout;
      const errors: string[] = [];
      window.addEventListener('error', (event) => errors.push(event.message));
      const events: string[] = [];
      const origins: boolean[] = [];
      const inner = profile === 'split' || profile.startsWith('declared-');
      const C = p.adapt(
        p.author({
          name: `native-keyboard-${profile}`,
          rootSurface: {
            resolution: profile.startsWith('declared-')
              ? { kind: 'declared', tag: profile === 'declared-button' ? 'button' : 'section' }
              : { kind: 'host' },
            layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
          },
          setup(def: any) {
            p.authorTrigger();
            const focus = p.authorFocusable();
            def.expose.state('focused', focus.focused);
            for (const type of ['press.start', 'press.end', 'press.commit', 'press.cancel'])
              def.event.on(
                type,
                def.action(type, () => {
                  events.push(type);
                })
              );
            return (r: any) => r.slot();
          },
        }),
        {
          shadow:
            profile === 'light'
              ? false
              : profile === 'split'
                ? { mode: 'open', presentation: 'split', styleArtifact: artifact }
                : true,
        }
      );
      const outside = document.createElement('button');
      outside.textContent = 'Outside';
      const host = new C();
      host.textContent = 'Action';
      document.body.append(outside, host);
      for (let i = 0; i < 20; i++) await Promise.resolve();
      if (errors.length) throw new Error(errors.join('\n'));
      const carrier = inner ? host.shadowRoot.querySelector('[part="surface"]') : host;
      carrier.addEventListener('keydown', (event: KeyboardEvent) =>
        origins.push(event.isTrusted && event.composedPath()[0] === carrier)
      );
      let overrideCalls = 0;
      host.focus = () => {
        overrideCalls++;
      };
      const sample = () => ({
        carrierFocused: inner
          ? !!host.shadowRoot.activeElement &&
            host.shadowRoot.activeElement === host.shadowRoot.querySelector('[part="surface"]')
          : document.activeElement === host,
        outsideFocused: document.activeElement === outside,
        shellIsSurface: carrier === host,
        shellTabIndex: host.getAttribute('tabindex'),
        carrierTabIndex: carrier.tabIndex,
        delegatesFocus: host.shadowRoot?.delegatesFocus ?? false,
        focused: host.getExposes().focused?.get() ?? false,
        events: [...events],
        origins: [...origins],
        overrideCalls,
      });
      (window as any).keyboardRoot = {
        host,
        outside,
        sample,
        acquire: () => {
          outside.focus();
          HTMLElement.prototype.focus.call(host);
        },
      };
      outside.focus();
      HTMLElement.prototype.focus.call(host);
      return sample();
    },
    { profile, artifact }
  );
}

async function sample(page: Awaited<ReturnType<typeof harness.browser.newPage>>) {
  return page.evaluate(() => (window as any).keyboardRoot.sample());
}

describe('native keyboard acquisition of explicit WC Root surfaces', () => {
  it.each(['light', 'host-shadow', 'split', 'declared-section'])(
    'routes native host focus and trusted activation to the sole Root (%s)',
    async (profile) => {
      const page = await harness.browser.newPage();
      try {
        const initial = await mount(page, profile);
        const inner = profile === 'split' || profile.startsWith('declared-');
        expect(initial).toMatchObject({
          carrierFocused: true,
          outsideFocused: false,
          shellIsSurface: !inner,
          shellTabIndex: inner ? null : '0',
          carrierTabIndex: 0,
          delegatesFocus: inner,
          focused: true,
          overrideCalls: 0,
          events: [],
        });
        await page.keyboard.down('Space');
        expect((await sample(page)).events).toEqual(['press.start']);
        await page.keyboard.down('Space');
        expect((await sample(page)).events).toEqual(['press.start']);
        await page.keyboard.up('Space');
        expect((await sample(page)).events).toEqual(['press.start', 'press.end', 'press.commit']);
        await page.keyboard.down('Enter');
        const complete = [
          'press.start',
          'press.end',
          'press.commit',
          'press.start',
          'press.end',
          'press.commit',
        ];
        expect((await sample(page)).events).toEqual(complete);
        await page.keyboard.up('Enter');
        expect(await sample(page)).toMatchObject({
          events: complete,
          origins: [true, true, true],
          overrideCalls: 0,
          carrierFocused: true,
          focused: true,
        });
      } finally {
        await page.close();
      }
    }
  );

  it('delegates native shell acquisition to a declared native button without a second focus stop', async () => {
    const page = await harness.browser.newPage();
    try {
      expect(await mount(page, 'declared-button')).toMatchObject({
        carrierFocused: true,
        outsideFocused: false,
        shellIsSurface: false,
        shellTabIndex: null,
        carrierTabIndex: 0,
        delegatesFocus: true,
        focused: true,
        overrideCalls: 0,
        events: [],
      });
    } finally {
      await page.close();
    }
  });

  it('does not acquire a retired split view and delegates to the new Root after reconnect', async () => {
    const page = await harness.browser.newPage();
    try {
      await mount(page, 'split');
      const withdrawn = await page.evaluate(async () => {
        const f = (window as any).keyboardRoot;
        f.retired = f.host.shadowRoot.querySelector('[part="surface"]');
        f.host.remove();
        for (let i = 0; i < 20; i++) await Promise.resolve();
        f.acquire();
        return f.sample();
      });
      expect(withdrawn).toMatchObject({
        carrierFocused: false,
        outsideFocused: true,
        overrideCalls: 0,
      });
      await page.keyboard.press('Space');
      expect((await sample(page)).events).toEqual([]);
      const remounted = await page.evaluate(async () => {
        const f = (window as any).keyboardRoot;
        document.body.append(f.host);
        for (let i = 0; i < 20; i++) await Promise.resolve();
        f.acquire();
        return {
          ...f.sample(),
          fresh: f.host.shadowRoot.querySelector('[part="surface"]') !== f.retired,
          retiredConnected: f.retired.isConnected,
        };
      });
      expect(remounted).toMatchObject({
        carrierFocused: true,
        outsideFocused: false,
        focused: true,
        fresh: true,
        retiredConnected: false,
      });
      await page.keyboard.press('Space');
      expect((await sample(page)).events).toEqual(['press.start', 'press.end', 'press.commit']);
      await page.evaluate(() => (window as any).keyboardRoot.host.remove());
    } finally {
      await page.close();
    }
  });
});
