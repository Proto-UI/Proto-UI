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
        // Reuse the existing ownership matrix; native declarations add only the
        // missing single-carrier rows, not another copy of the generic cases.
        const cases = [
          { kind: 'host' },
          { kind: 'materialized' },
          { kind: 'declared', tag: 'section' },
          { kind: 'declared', tag: 'input', native: 'input' },
          { kind: 'declared', tag: 'textarea', native: 'textarea' },
          { kind: 'declared', tag: 'img', native: 'img' },
        ];
        const imageSource =
          'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        for (const { kind, tag, native } of cases)
          for (const mode of ['light', 'shadow', 'split']) {
            const proto = author({
              name: `browser-${++seq}`,
              rootSurface: {
                resolution: kind === 'declared' ? { kind, tag } : { kind },
                layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
              },
              setup(def: any) {
                const count = def.state.define('count', { initialize: () => 0 });
                def.expose.state('count', count);
                const a11y = authorAccessible();
                a11y.role(native === 'img' ? 'img' : native ? 'textbox' : 'region');
                a11y.name('Carrier');
                const focus = authorFocusable();
                def.expose.method('focusSelf', focus.focusSelf);
                authorTrigger();
                def.rule({ when: () => true, style: tw('p-2') });
                def.event.on(
                  'press.commit',
                  def.action('press', (run: any) => run.set(count, run.get(count) + 1))
                );
                if (native === 'img') def.native.imageView({ src: imageSource, alt: 'Carrier' });
                else if (native)
                  def.native.textControl({
                    lineMode: native === 'textarea' ? 'multiline' : 'single',
                    defaultValue: 'initial',
                  });
                if (native) return () => null;
                return (r: any) => r.el('div', {}, [r.el('span', {}, ['child']), r.slot()]);
              },
            });
            const options = {
              registerAs: `browser-root-surface-${seq}`,
              shadow:
                mode === 'light'
                  ? false
                  : mode === 'shadow'
                    ? true
                    : { mode: 'open', presentation: 'split', styleArtifact: artifact },
            };
            // D-WEB-COMPONENT-SHADOW-PROFILE-0001-J explicitly rejects image-view
            // in split. Admission must not fall back to a different carrier.
            if (native === 'img' && mode === 'split') {
              const before = document.body.childElementCount;
              let error: string | undefined;
              try {
                adapt(proto, options);
              } catch (failure) {
                error = String(failure);
              }
              out.push({
                kind,
                mode,
                native,
                unsupported: true,
                error,
                registered: customElements.get(options.registerAs) !== undefined,
                bodyDelta: document.body.childElementCount - before,
              });
              continue;
            }
            const Element = adapt(proto, options);
            const host = new Element();
            const caller = document.createElement('b');
            caller.textContent = 'caller';
            if (!native) host.append(caller);
            document.body.append(host);
            await settle();
            const carrier =
              kind === 'host' && mode !== 'split'
                ? host
                : (host.shadowRoot ?? host).querySelector('[part~="surface"]');
            if (mode === 'shadow' && kind !== 'host') {
              const sheet = document.createElement('style');
              sheet.textContent = css;
              host.shadowRoot.append(sheet);
            }
            host.getExposes().focusSelf();
            await settle();
            const templateRoot = kind === 'host' && mode === 'shadow' ? host.shadowRoot : carrier;
            const nodes = [
              host,
              ...Array.from(host.querySelectorAll('*')),
              ...(host.shadowRoot ? Array.from(host.shadowRoot.querySelectorAll('*')) : []),
            ] as HTMLElement[];
            const soleOwner = (matches: (node: HTMLElement) => boolean) => {
              const owners = nodes.filter(matches);
              return owners.length === 1 && owners[0] === carrier;
            };
            const parts = nodes.filter((node) => node.matches('[part~="surface"]'));
            const natives = nodes.filter((node) =>
              ['input', 'textarea', 'img'].includes(node.localName)
            );
            const row = {
              kind,
              mode,
              native,
              carrierTag: carrier.localName,
              carrierIsHost: carrier === host,
              shellPart: host.getAttribute('part'),
              allParts: parts.length,
              partOwner:
                parts.length === 0
                  ? 'none'
                  : parts.length === 1 && parts[0] === carrier
                    ? 'carrier'
                    : 'other',
              soleRoleOwner: soleOwner((node) => node.hasAttribute('role')),
              soleFocusOwner: soleOwner((node) => node.hasAttribute('tabindex')),
              soleStyleOwner: soleOwner((node) =>
                (node.getAttribute('data-pui-style') ?? '').split(/\s+/).includes('p-2')
              ),
              canonicalStateReceipt:
                host.style.getPropertyValue('--pui-count') ===
                String(host.getExposes().count.get()),
              equivalentStateMirror:
                carrier.style.getPropertyValue('--pui-count') ===
                host.style.getPropertyValue('--pui-count'),
              stateReceiptTargets: nodes.filter(
                (node) => node.style.getPropertyValue('--pui-count') !== ''
              ).length,
              mirrorDoesNotOwnState: true,
              stateUpdated: false,
              stateRetired: false,
              foreignMirrorRestored: false,
              stateRemounted: false,
              nativeOwners: natives.length,
              nativeIsCarrier: natives.length === 1 && natives[0] === carrier,
              nativeValue: native === 'input' || native === 'textarea' ? carrier.value : undefined,
              imageSource:
                native === 'img' ? carrier.getAttribute('src') === imageSource : undefined,
              imageAlt: native === 'img' ? carrier.alt : undefined,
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
              caller: native
                ? undefined
                : mode === 'light'
                  ? carrier.contains(caller)
                  : templateRoot.querySelector('slot').assignedNodes().includes(caller),
            };
            if (carrier !== host) {
              carrier.style.setProperty('--pui-count', '99');
              row.mirrorDoesNotOwnState =
                host.getExposes().count.get() === 0 &&
                host.style.getPropertyValue('--pui-count') === '0';
            }
            carrier.click();
            await settle();
            row.ownCount = host.getExposes().count.get();
            if (carrier !== host) host.click();
            await settle();
            row.shellCount = host.getExposes().count.get();
            row.stateUpdated =
              host.style.getPropertyValue('--pui-count') === '1' &&
              carrier.style.getPropertyValue('--pui-count') === '1';
            host.remove();
            await settle();
            row.foreignMirrorRestored =
              carrier === host || carrier.style.getPropertyValue('--pui-count') === '99';
            if (carrier !== host) carrier.style.removeProperty('--pui-count');
            row.stateRetired =
              host.style.getPropertyValue('--pui-count') === '' &&
              carrier.style.getPropertyValue('--pui-count') === '';
            document.body.append(host);
            await settle();
            const remounted =
              carrier === host
                ? host
                : (host.shadowRoot ?? host).querySelector('[part~="surface"]');
            row.stateRemounted =
              host.getExposes().count.get() === 0 &&
              host.style.getPropertyValue('--pui-count') === '0' &&
              remounted.style.getPropertyValue('--pui-count') === '0';
            host.remove();
            await settle();
            row.stateRetired =
              row.stateRetired &&
              host.style.getPropertyValue('--pui-count') === '' &&
              remounted.style.getPropertyValue('--pui-count') === '';
            out.push(row);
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
          parts: n.querySelectorAll('[part~="surface"]').length,
          part: n.getAttribute('part'),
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
    expect(results).toHaveLength(19); // Nine generic, eight native, one rejection, one neutral.
    for (const row of results) {
      if (row.unsupported) {
        expect(row).toMatchObject({
          kind: 'declared',
          mode: 'split',
          native: 'img',
          registered: false,
          bodyDelta: 0,
        });
        expect(row.error).toMatch(/shadow-split:image-view/);
        continue;
      }
      if (!row.neutral) {
        // The explicit split target profile resolves authored host to an inner
        // materialized Root. Ordinary host resolution remains the host itself.
        const hostOwnsRoot = row.kind === 'host' && row.mode !== 'split';
        expect(row, `${row.kind}/${row.native ?? 'ordinary'}/${row.mode}`).toMatchObject({
          carrierIsHost: hostOwnsRoot,
          shellPart: null,
          allParts: hostOwnsRoot ? 0 : 1,
          partOwner: hostOwnsRoot ? 'none' : 'carrier',
          soleRoleOwner: true,
          soleFocusOwner: true,
          soleStyleOwner: true,
          canonicalStateReceipt: true,
          equivalentStateMirror: true,
          stateReceiptTargets: hostOwnsRoot ? 1 : 2,
          mirrorDoesNotOwnState: true,
          stateUpdated: true,
          stateRetired: true,
          foreignMirrorRestored: true,
          stateRemounted: true,
          nativeOwners: row.native ? 1 : 0,
          nativeIsCarrier: Boolean(row.native),
        });
      }
      if (row.native) {
        expect(row, `${row.native}/${row.mode}`).toMatchObject({
          carrierTag: row.native,
          role: row.native === 'img' ? 'img' : 'textbox',
          tab: 0,
          focused: true,
          display: 'block',
          padding: '8px',
          ownCount: 1,
          shellCount: 1,
          shellRole: null,
          parts: 1,
        });
        expect(row.childTag).toBeUndefined();
        if (row.native === 'img')
          expect(row).toMatchObject({ imageSource: true, imageAlt: 'Carrier' });
        else expect(row.nativeValue).toBe('initial');
        continue;
      }
      expect(row.childTag).toBe('div');
      if (row.neutral) {
        expect(row.parts).toBe(0);
        expect(row.part).toBeNull();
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
