// @vitest-environment node
import { expect, it } from 'vitest';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';
const harness = useShadowBrowserHarness(`
export {setElementProps as setProps} from './packages/adapters/web-component/src';
export {asTabsRoot} from './packages/prototypes/base/src/tabs/root.proto';
export {asTabsContent} from './packages/prototypes/base/src/tabs/content.proto';
export {asTabsTrigger} from './packages/prototypes/base/src/tabs/trigger.proto';
`);
it('Root Surface layout is only the baseline: conditional hidden and presence rules win', async () => {
  const page = await harness.browser.newPage();
  try {
    await page.addScriptTag({ content: harness.script });
    await page.addStyleTag({
      content: '@layer proto-ui { :where([data-pui-style~="hidden"]) { display: none; } }',
    });
    const result = await page.evaluate(async () => {
      const { author, adapt, tw, setProps, asTabsRoot, asTabsContent, asTabsTrigger } = (
        window as any
      ).Closeout;
      let seq = 0;
      const settle = () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
      const rootSurface = {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      };
      const proto = author({
        name: 'conditional-layout',
        rootSurface,
        setup(def: any) {
          const p = def.props.define({ visible: { type: 'boolean', default: true } });
          def.rule({ when: (r: any) => !r.get(p.visible), style: tw('hidden') });
          return (r: any) => r.slot();
        },
      });
      const Element = adapt(proto, { registerAs: `conditional-layout-${++seq}` });
      const host = new Element();
      document.body.append(host);
      await settle();
      const shown = getComputedStyle(host).display;
      host.setProps({ visible: false });
      await settle();
      const hidden = getComputedStyle(host).display;

      host.setProps({ visible: true });
      await settle();
      const restored = getComputedStyle(host).display;
      const Neutral = adapt(
        author({
          name: `neutral-layout-${++seq}`,
          rootSurface: { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } },
          setup: () => (r: any) => r.slot(),
        }),
        { registerAs: `neutral-layout-${seq}` }
      );
      const neutral = new Neutral();
      document.body.append(neutral);
      await settle();
      const neutralLayout = {
        display: getComputedStyle(neutral).display,
        width: neutral.getBoundingClientRect().width,
      };
      const Presence = adapt(
        author({
          name: `conditional-presence-${++seq}`,
          rootSurface,
          setup(def: any) {
            const p = def.props.define({ visible: { type: 'boolean', default: true } });
            def.view.presence({ present: p.visible, mode: 'immediate' });
            def.rule({ when: (r: any) => !r.get(p.visible), style: tw('hidden') });
            return (r: any) => r.el('span', {}, ['panel']);
          },
        }),
        { registerAs: `conditional-presence-${seq}` }
      );
      const panel = new Presence();
      document.body.append(panel);
      await settle();
      const presenceShown = getComputedStyle(panel).display;
      panel.setProps({ visible: false });
      await settle();
      const presenceHidden = getComputedStyle(panel).display;
      const Root = adapt(
        author({
          name: 'tabs-layout-root',
          rootSurface,
          setup() {
            asTabsRoot();
            return (r: any) => r.slot();
          },
        }),
        { registerAs: 'tabs-layout-root' }
      );
      const Content = adapt(
        author({
          name: 'tabs-layout-content',
          rootSurface,
          setup() {
            asTabsContent();
            return (r: any) => r.slot();
          },
        }),
        { registerAs: 'tabs-layout-content' }
      );
      const Trigger = adapt(
        author({
          name: 'tabs-layout-trigger',
          rootSurface,
          setup() {
            asTabsTrigger();
            return (r: any) => r.slot();
          },
        }),
        { registerAs: 'tabs-layout-trigger' }
      );
      const tabs = new Root(),
        panels = [new Content(), new Content()],
        triggers = [new Trigger(), new Trigger()];
      setProps(tabs, { value: 'a' });
      const callers = panels.map((panel: any, i: number) => {
        const caller = document.createElement('span');
        caller.textContent = String(i);
        panel.append(caller);
        setProps(panel, { value: i ? 'b' : 'a', keepMounted: true });
        setProps(triggers[i], { value: i ? 'b' : 'a' });
        return caller;
      });
      tabs.append(...triggers, ...panels);
      document.body.append(tabs);
      await settle();
      const tabsBefore = panels.map((p: any) => ({
        display: getComputedStyle(p).display,
        hidden: p.getAttribute('aria-hidden'),
      }));
      setProps(tabs, { value: 'b' });
      await settle();
      const tabsAfter = panels.map((p: any, i: number) => ({
        display: getComputedStyle(p).display,
        hidden: p.getAttribute('aria-hidden'),
        same: p.contains(callers[i]),
      }));
      tabs.remove();
      host.remove();
      neutral.remove();
      panel.remove();
      await settle();
      return {
        shown,
        hidden,
        restored,
        neutralLayout,
        presenceShown,
        presenceHidden,
        tabsBefore,
        tabsAfter,
      };
    });

    expect(result.tabsBefore).toEqual([
      { display: 'block', hidden: 'false' },
      { display: 'none', hidden: 'true' },
    ]);
    expect(result.tabsAfter).toEqual([
      { display: 'none', hidden: 'true', same: true },
      { display: 'block', hidden: 'false', same: true },
    ]);
    expect(result.shown).toBe('block');
    expect(result.hidden).toBe('none');
    expect(result.restored).toBe('block');
    expect(result.neutralLayout).toEqual({ display: 'contents', width: 0 });
    expect(result.presenceShown).toBe('block');
    expect(result.presenceHidden).toBe('none');
  } finally {
    await page.close();
  }
});
