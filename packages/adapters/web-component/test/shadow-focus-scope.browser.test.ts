// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';

const harness = useShadowBrowserHarness();

describe('Shadow focus scope native traversal and entry boundaries', () => {
  it('keeps native same-name radio stops distinct across form owners and DOM trees', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      await page.setContent(
        '<div id="scope"><button id="before">Before</button><form id="one"><input id="a" type="radio" name="g"><input id="b" type="radio" name="g" checked></form><form id="two"><input id="c" type="radio" name="g"><input id="d" type="radio" name="g" checked></form><input id="e" type="radio" name="g" form="one"><input id="free" type="radio" name="g"><input id="unnamed-a" type="radio"><input id="unnamed-b" type="radio"><div id="host"></div><button id="after">After</button></div>'
      );
      await page.locator('#host').evaluate((el) => {
        el.attachShadow({ mode: 'open' }).innerHTML =
          '<input id="inner-a" type="radio" name="g"><input id="inner-b" type="radio" name="g" checked>';
      });
      for (const changed of [false, true]) {
        if (changed)
          await page.locator('#e').evaluate((el) => {
            (el as HTMLInputElement).checked = true;
          });
        const expected = [
          'before',
          ...(changed ? ['d', 'e'] : ['b', 'd']),
          'free',
          'unnamed-a',
          'unnamed-b',
          'inner-b',
          'after',
        ];
        expect(
          await page.evaluate(() =>
            (window as any).Closeout.sample(document.querySelector('#scope')).targets.map(
              (el: HTMLElement) => el.id
            )
          )
        ).toEqual(expected);
        await page.locator('#before').focus();
        for (const id of expected.slice(1)) {
          await page.keyboard.press('Tab');
          expect(
            await page.evaluate(() => {
              let el = document.activeElement;
              while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
              return el?.id;
            })
          ).toBe(id);
        }
        for (const id of expected.slice(0, -1).reverse()) {
          await page.keyboard.press('Shift+Tab');
          expect(
            await page.evaluate(() => {
              let el = document.activeElement;
              while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
              return el?.id;
            })
          ).toBe(id);
        }
      }
    } finally {
      await page.close();
    }
  });

  it.each(
    [
      'checked-first',
      'checked-second',
      'unchecked',
      'disabled-checked',
      'hidden-checked',
      'negative-checked',
      'focused-unchecked',
      'outside-checked',
      'programmatic-negative',
    ].flatMap((scenario) => [false, true].map((reverse) => ({ scenario, reverse })))
  )(
    'matches native radio Tab stops: $scenario (reverse: $reverse)',
    async ({ scenario, reverse }) => {
      // C-AS-FOCUS-SCOPE-0002-H/J: fresh native/trapped instances, real keys,
      // unchanged selection. Unchecked groups have direction-dependent entry.
      const paths: string[][] = [];
      for (const trapped of [false, true]) {
        const page = await harness.browser.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        try {
          await page.addScriptTag({ content: harness.script });
          const initial = await page.evaluate(
            ({ artifact, scenario, trapped }) => {
              const p = (window as any).Closeout;
              const C = p.adapt(
                p.define({
                  name: 'radio-scope',
                  setup(def: any) {
                    const scope = p.asFocusScope();
                    scope.configure({ trap: true, loop: true, entry: 'manual' });
                    def.expose('activate', () => scope.activate());
                    return (r: any) => r.slot();
                  },
                }),
                { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
              );
              const scope = new C();
              scope.id = 'scope';
              scope.innerHTML =
                '<button id="before">Before</button><input id="a" type="radio" name="group"><input id="b" type="radio" name="group"><input id="c" type="radio" name="group"><button id="after">After</button>';
              const a = scope.querySelector('#a') as HTMLInputElement;
              const b = scope.querySelector('#b') as HTMLInputElement;
              if (scenario !== 'unchecked') a.checked = true;
              if (scenario === 'checked-second') b.checked = true;
              if (scenario === 'disabled-checked') a.disabled = true;
              if (scenario === 'hidden-checked') a.hidden = true;
              if (scenario === 'negative-checked') a.tabIndex = -1;
              if (scenario === 'programmatic-negative') {
                a.tabIndex = -1;
                b.checked = true;
              }
              document.body.append(scope);
              if (scenario === 'outside-checked') {
                const outside = document.createElement('input');
                outside.type = 'radio';
                outside.name = 'group';
                outside.checked = true;
                document.body.prepend(outside);
              }
              if (trapped) scope.getExposes().activate();
              return [...scope.querySelectorAll('input')].map((el: any) => el.checked);
            },
            { artifact: renderProtoShadowSplitStyleArtifact([]), scenario, trapped }
          );
          await page
            .locator(
              scenario === 'programmatic-negative'
                ? '#a'
                : scenario === 'focused-unchecked'
                  ? '#b'
                  : reverse
                    ? '#after'
                    : '#before'
            )
            .focus();
          const path: string[] = [];
          for (
            let i = 0;
            i <
            (['focused-unchecked', 'outside-checked', 'programmatic-negative'].includes(scenario)
              ? 1
              : 2);
            i++
          ) {
            await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
            path.push(await page.evaluate(() => document.activeElement!.id));
          }
          if (scenario === 'unchecked') {
            // Chrome remembers the last focused member even without selection.
            await page.keyboard.press(reverse ? 'Tab' : 'Shift+Tab');
            path.push(await page.evaluate(() => document.activeElement!.id));
          }
          expect(
            await page
              .locator('#scope input')
              .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).checked))
          ).toEqual(initial);
          expect(errors).toEqual([]);
          paths.push(path);
        } finally {
          await page.close();
        }
      }
      const radio =
        scenario === 'checked-second'
          ? 'b'
          : scenario === 'checked-first'
            ? 'a'
            : reverse
              ? 'c'
              : scenario === 'unchecked'
                ? 'a'
                : 'b';
      const expected =
        scenario === 'programmatic-negative'
          ? [reverse ? 'before' : 'b']
          : scenario === 'outside-checked'
            ? [reverse ? 'before' : 'after']
            : scenario === 'focused-unchecked'
              ? [reverse ? 'a' : 'after']
              : [radio, reverse ? 'before' : 'after'];
      if (scenario === 'unchecked') expected.push(radio);
      expect(paths[0]).toEqual(expected);
      expect(paths[1]).toEqual(paths[0]);
    }
  );

  it('does not let split-editor focus retries reclaim focus after the caller moves on', async () => {
    // FOCUS_REQUEST_FOCUS_CAP must decide success from the deepest composed
    // active element: a focused editor inside the split open ShadowRoot leaves
    // document.activeElement on the host, and a false "pending" verdict would
    // schedule retries that steal focus back.
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate((artifact) => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-split-editor-focus',
            modules: [
              p.declareTextControl({ content: 'plain-text', engine: 'host', lineMode: 'single' }),
            ],
            setup(def: any) {
              const control = p.asTextControl();
              const focusable = p.asFocusable();
              focusable.configure({ disabled: false });
              def.lifecycle.onCreated(() => {
                control.sync({ valueMode: 'uncontrolled', defaultValue: 'editor' });
              });
              def.expose('enter', () => focusable.focus());
              return () => null;
            },
          }),
          { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
        );
        const host = new C();
        const after = document.createElement('button');
        after.id = 'after';
        after.textContent = 'after';
        document.body.append(host, after);
        (window as any).__host = host;
      }, renderProtoShadowSplitStyleArtifact([]));
      await page.evaluate(() => (window as any).__host.getExposes().enter());
      const editorFocused = await page.evaluate(() => {
        const host = (window as any).__host;
        const editor = host.shadowRoot.querySelector('input,textarea');
        return !!editor && host.shadowRoot.activeElement === editor;
      });
      expect(editorFocused).toBe(true);
      await page.locator('#after').focus();
      // Outwait the layout-scheduled retry window; no retry may reclaim focus.
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('after');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('recovers trapped traversal from the remembered pointer focus after focus leaves the scope', async () => {
    // C-AS-FOCUS-SCOPE-0002-I: the scope remembers its most recent native
    // focus (pointer or programmatic), so a Tab after focus moved to the
    // document body resumes from that anchor instead of the first target.
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-scope-recovery',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              def.expose('activate', () => scope.activate());
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const scope = new C();
        scope.id = 'recovery-scope';
        scope.innerHTML =
          '<button id="ra">A</button><button id="rb">B</button><button id="rc">C</button>';
        document.body.append(scope);
        (window as any).__scope = scope;
      });
      const active = () =>
        page.evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el?.id ?? null;
        });
      await page.evaluate(() => (window as any).__scope.getExposes().activate());
      await page.locator('#rb').click();
      expect(await active()).toBe('rb');
      // Move focus to a blank, non-scope target without deactivating the trap.
      await page.evaluate(() => {
        document.body.tabIndex = -1;
        document.body.focus();
      });
      expect(await active()).toBe('');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('rc');
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('rb');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it.each([false, true])(
    'recovers trapped traversal from remembered programmatic-only focus (reverse: %s)',
    async (reverse) => {
      const page = await harness.browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: harness.script });
        await page.evaluate(() => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: 'closeout-programmatic-history-scope',
              setup(def: any) {
                const scope = p.asFocusScope();
                scope.configure({ trap: true, loop: true, entry: 'manual' });
                def.expose('activate', () => scope.activate());
                return (r: any) => r.slot();
              },
            }),
            { shadow: true }
          );
          const scope = new C();
          scope.id = 'programmatic-history-scope';
          scope.innerHTML =
            '<button id="pha">A</button><button id="phb" tabindex="-1">B</button><button id="phc">C</button>';
          document.body.append(scope);
          (window as any).__scope = scope;
        });
        await page.evaluate(() => (window as any).__scope.getExposes().activate());
        await page.locator('#phb').focus();
        await page.evaluate(() => {
          document.body.tabIndex = -1;
          document.body.focus();
        });
        await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
        expect(await page.evaluate(() => document.activeElement?.id)).toBe(reverse ? 'pha' : 'phc');
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    }
  );

  it('recovers trapped forward and reverse traversal from remembered SVG focus', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-svg-scope-recovery',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              def.expose('activate', () => scope.activate());
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const scope = new C();
        scope.id = 'svg-recovery-scope';
        scope.innerHTML =
          '<button id="svg-recovery-before">Before</button><svg><a id="svg-recovery-link" href="#destination" tabindex="0"><text>SVG</text></a></svg><button id="svg-recovery-after">After</button>';
        document.body.append(scope);
        scope.getExposes().activate();
      });
      const active = () =>
        page.evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el?.id ?? null;
        });
      const focusSvgThenBlank = async () => {
        await page.locator('#svg-recovery-link').focus();
        expect(await active()).toBe('svg-recovery-link');
        await page.evaluate(() => {
          document.body.tabIndex = -1;
          document.body.focus();
        });
        expect(await active()).toBe('');
      };

      await focusSvgThenBlank();
      await page.keyboard.press('Tab');
      expect(await active()).toBe('svg-recovery-after');

      await focusSvgThenBlank();
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('svg-recovery-before');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('skips a sampled target whose native focus request is rejected', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        customElements.define(
          'closeout-rejected-focus',
          class extends HTMLElement {
            focus() {}
          }
        );
        const C = p.adapt(
          p.define({
            name: 'closeout-rejected-focus-scope',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              def.expose('activate', () => scope.activate());
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const scope = new C();
        scope.id = 'rejected-focus-scope';
        scope.innerHTML =
          '<closeout-rejected-focus id="rejected-focus" tabindex="0"></closeout-rejected-focus><button id="accepted-focus">Accepted</button>';
        document.body.append(scope);
        document.body.tabIndex = -1;
        document.body.focus();
        scope.getExposes().activate();
      });

      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('accepted-focus');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects a composed entry after external radio selection and form reset', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-live-radio-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const form = document.createElement('form');
        const host = new C();
        host.id = 'radio-entry';
        host.innerHTML =
          '<input id="inside-radio" type="radio" name="entry-group" checked><label for="inside-radio">Inside</label>';
        const outside = document.createElement('input');
        outside.id = 'outside-radio';
        outside.type = 'radio';
        outside.name = 'entry-group';
        const label = document.createElement('label');
        label.htmlFor = outside.id;
        label.textContent = 'Outside';
        form.append(host, outside, label);
        document.body.append(form);
      });
      const projection = () =>
        page.evaluate(() => {
          const host = document.querySelector<HTMLElement>('#radio-entry')!;
          return {
            hostTabIndex: host.getAttribute('tabindex'),
            inside: document.querySelector<HTMLInputElement>('#inside-radio')!.checked,
            outside: document.querySelector<HTMLInputElement>('#outside-radio')!.checked,
          };
        });
      expect(await projection()).toEqual({ hostTabIndex: null, inside: true, outside: false });

      await page.locator('#outside-radio').click();
      expect(await projection()).toEqual({ hostTabIndex: '0', inside: false, outside: true });

      await page.locator('#inside-radio').click();
      expect(await projection()).toEqual({ hostTabIndex: null, inside: true, outside: false });

      await page.locator('#outside-radio').click();
      await page.locator('form').evaluate((form: HTMLFormElement) => form.reset());
      await page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(resolve)));
      expect(await projection()).toEqual({ hostTabIndex: null, inside: true, outside: false });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects a checkbox-dependent entry after its form resets', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: '#reset-checkbox:checked + button { visibility: hidden; }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-reset-checkbox-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const form = document.createElement('form');
        const host = new C();
        host.id = 'reset-checkbox-entry';
        host.innerHTML =
          '<input id="reset-checkbox" type="checkbox" tabindex="-1"><button id="reset-dependent">Target</button>';
        form.append(host);
        document.body.append(form);
      });
      const tabIndex = () =>
        page.locator('#reset-checkbox-entry').evaluate((host) => host.getAttribute('tabindex'));
      expect(await tabIndex()).toBeNull();
      await page.locator('#reset-checkbox').click();
      await expect.poll(tabIndex).toBe('0');
      await page.locator('form').evaluate((form: HTMLFormElement) => form.reset());
      await expect.poll(tabIndex).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects radio entries after in-entry checked and form-id attributes change', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-radio-attribute-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const checkedHost = new C();
        checkedHost.id = 'checked-attribute-entry';
        checkedHost.innerHTML = '<input id="checked-inside" type="radio" name="checked-group">';
        const checkedOutside = document.createElement('input');
        checkedOutside.type = 'radio';
        checkedOutside.name = 'checked-group';
        checkedOutside.checked = true;

        const formHost = new C();
        formHost.id = 'form-id-entry';
        formHost.innerHTML = '<form id="entry-form"><input type="radio" name="form-group"></form>';
        const formOutside = document.createElement('input');
        formOutside.type = 'radio';
        formOutside.name = 'form-group';
        formOutside.setAttribute('form', 'entry-form');
        formOutside.checked = true;
        document.body.append(checkedHost, checkedOutside, formHost, formOutside);
      });
      await page.waitForFunction(
        () =>
          document.querySelector('#checked-attribute-entry')?.getAttribute('tabindex') === '0' &&
          document.querySelector('#form-id-entry')?.getAttribute('tabindex') === '0'
      );

      await page.locator('#checked-inside').evaluate((radio) => radio.setAttribute('checked', ''));
      await page.locator('#entry-form').evaluate((form) => {
        form.id = 'renamed-entry-form';
      });
      await page.waitForFunction(
        () =>
          document.querySelector('#checked-attribute-entry')?.getAttribute('tabindex') === null &&
          document.querySelector('#form-id-entry')?.getAttribute('tabindex') === null
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entries after external fieldset and image disclosure changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const createEntry = (name: string, shadow = true) =>
          p.adapt(
            p.define({
              name,
              setup() {
                p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                return (r: any) => r.slot();
              },
            }),
            { shadow }
          );
        const settle = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );

        const FieldsetEntry = createEntry('closeout-external-fieldset-entry');
        const fieldset = document.createElement('fieldset');
        const fieldsetHost = new FieldsetEntry();
        fieldsetHost.append(document.createElement('input'));
        fieldset.append(fieldsetHost);
        document.body.append(fieldset);

        const MapEntry = createEntry('closeout-external-map-entry', false);
        const mapHost = new MapEntry();
        mapHost.id = 'observed-map-entry';
        const map = document.createElement('map');
        map.name = 'closeout-observed-details-map';
        map.style.display = 'block';
        const area = document.createElement('area');
        area.id = 'observed-details-area';
        area.href = '#destination';
        area.tabIndex = 0;
        area.style.display = 'block';
        map.append(area);
        mapHost.append(map);
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        const image = document.createElement('img');
        image.src =
          'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        image.useMap = '#closeout-observed-details-map';
        details.append(summary, image);
        document.body.append(mapHost, details);
        await settle();

        const snapshot = () => ({
          fieldset: fieldsetHost.getAttribute('tabindex'),
          image: mapHost.getAttribute('tabindex'),
        });
        const initial = snapshot();
        fieldset.disabled = true;
        details.open = true;
        await settle();
        const changed = snapshot();
        const directOpen = p.sample(mapHost).targets.map((target: HTMLElement) => target.id);
        fieldset.disabled = false;
        details.open = false;
        await settle();
        const directClosed = p.sample(mapHost).targets.map((target: HTMLElement) => target.id);
        return { initial, changed, restored: snapshot(), directOpen, directClosed };
      });
      expect(result).toEqual({
        initial: { fieldset: null, image: '0' },
        changed: { fieldset: '0', image: null },
        restored: { fieldset: null, image: '0' },
        directOpen: ['observed-details-area'],
        directClosed: ['observed-map-entry'],
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  describe('native value-driven direction', () => {
    const fixtures = new Map<
      'input' | 'textarea',
      { page: Awaited<ReturnType<typeof harness.browser.newPage>>; errors: string[] }
    >();

    beforeAll(async () => {
      // Browser page creation and loading the shared Adapter are preparation,
      // under the same 30-second budget as the outer browser setup. Each case
      // retains its own fresh page/DOM and its original five-second test bound.
      for (const tag of ['input', 'textarea'] as const) {
        const page = await harness.browser.newPage();
        const errors: string[] = [];
        fixtures.set(tag, { page, errors });
        page.on('pageerror', (error) => errors.push(error.message));
        await page.addScriptTag({ content: harness.script });
        await page.addStyleTag({
          content:
            'body:has(#entry-direction-editor:dir(rtl)) #native-direction-entry button { visibility: hidden; }',
        });
      }
    }, 30_000);

    afterAll(async () => {
      await Promise.all([...fixtures.values()].map(({ page }) => page.close()));
    });

    it.each(['input', 'textarea'] as const)(
      'reprojects entry during native dir=auto %s input without an attribute change',
      async (tag) => {
        const { page, errors } = fixtures.get(tag)!;
        const initial = await page.evaluate(async (editorTag) => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: 'closeout-input-direction-entry',
              setup() {
                p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                return (r: any) => r.slot();
              },
            })
          );
          const editor = document.createElement(editorTag);
          editor.id = 'entry-direction-editor';
          editor.dir = 'auto';
          editor.value = 'Latin';
          const host = new C();
          host.id = 'native-direction-entry';
          const button = document.createElement('button');
          button.textContent = 'Direction-dependent entry target';
          host.append(button);
          document.body.append(editor, host);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const snapshot = () => ({
            fallback: host.getAttribute('tabindex'),
            direction: getComputedStyle(editor).direction,
            visibility: getComputedStyle(button).visibility,
            dir: editor.getAttribute('dir'),
          });
          (window as any).entryDirectionObservations = [];
          document.addEventListener('input', (event) => {
            if (event.target !== editor) return;
            // The observer runs in the same native input dispatch, after the
            // Adapter's capture listeners and before later microtask repairs.
            (window as any).entryDirectionObservations.push({
              trusted: event.isTrusted,
              ...snapshot(),
            });
          });
          return snapshot();
        }, tag);
        expect(initial).toEqual({
          fallback: null,
          direction: 'ltr',
          visibility: 'visible',
          dir: 'auto',
        });

        await page.locator('#entry-direction-editor').fill('עברית');
        await page.locator('#entry-direction-editor').fill('Latin');
        expect(await page.evaluate(() => (window as any).entryDirectionObservations)).toEqual([
          { trusted: true, fallback: '0', direction: 'rtl', visibility: 'hidden', dir: 'auto' },
          { trusted: true, fallback: null, direction: 'ltr', visibility: 'visible', dir: 'auto' },
        ]);
        expect(errors).toEqual([]);
      }
    );
  });

  describe('native input-dependent scope boundaries', () => {
    const fixtures = new Map<
      'start' | 'end',
      { page: Awaited<ReturnType<typeof harness.browser.newPage>>; errors: string[] }
    >();

    beforeAll(async () => {
      // Preparation retains the existing browser setup bound. Each scope case
      // has a fresh page and the original five-second interaction test bound.
      for (const boundary of ['start', 'end'] as const) {
        const page = await harness.browser.newPage();
        const errors: string[] = [];
        fixtures.set(boundary, { page, errors });
        page.on('pageerror', (error) => errors.push(error.message));
        await page.addScriptTag({ content: harness.script });
        const style = await page.addStyleTag({
          content:
            boundary === 'start'
              ? '@scope (body:has(#entry-scope-toggle:checked)) { #native-scope-entry button { visibility: hidden; } }'
              : '@scope (body) to (#entry-scope-toggle:checked + #entry-scope-limit) { #native-scope-entry button { visibility: hidden; } }',
        });
        await style.evaluate((node) => {
          if (!(node instanceof HTMLStyleElement))
            throw new Error('Expected the native scope fixture style element');
          node.id = 'entry-scope-fixture';
        });
        await style.dispose();
      }
    }, 30_000);

    afterAll(async () => {
      await Promise.all([...fixtures.values()].map(({ page }) => page.close()));
    });

    it.each(['start', 'end'] as const)(
      'reprojects entry during native input in an @scope %s selector',
      async (boundary) => {
        const { page, errors } = fixtures.get(boundary)!;
        const initial = await page.evaluate(async () => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: 'closeout-input-scope-entry',
              setup() {
                p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                return (r: any) => r.slot();
              },
            })
          );
          const editor = document.createElement('input');
          editor.type = 'checkbox';
          editor.id = 'entry-scope-toggle';
          const limit = document.createElement('div');
          limit.id = 'entry-scope-limit';
          const host = new C();
          host.id = 'native-scope-entry';
          const button = document.createElement('button');
          button.textContent = 'Scope-dependent entry target';
          host.append(button);
          limit.append(host);
          document.body.append(editor, limit);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

          const rule = (document.getElementById('entry-scope-fixture') as HTMLStyleElement).sheet!
            .cssRules[0];
          const ScopeRule = (window as any).CSSScopeRule;
          const scope = rule as CSSRule & { start: string | null; end: string | null };
          const snapshot = () => ({
            checked: editor.checked,
            checkedAttribute: editor.getAttribute('checked'),
            fallback: host.getAttribute('tabindex'),
            visibility: getComputedStyle(button).visibility,
          });
          (window as any).entryScopeObservations = [];
          document.addEventListener('input', (event) => {
            if (event.target !== editor) return;
            // Observe this native dispatch after Adapter capture and before
            // a later observer or rendering checkpoint can repair projection.
            (window as any).entryScopeObservations.push({
              trusted: event.isTrusted,
              ...snapshot(),
            });
          });
          return {
            nativeScope: typeof ScopeRule === 'function' && rule instanceof ScopeRule,
            start: scope.start,
            end: scope.end,
            related: host.contains(editor) || editor.contains(host),
            snapshot: snapshot(),
          };
        });
        const initiallyVisible = boundary === 'start';
        expect(initial).toEqual({
          nativeScope: true,
          start: initiallyVisible ? 'body:has(#entry-scope-toggle:checked)' : 'body',
          end: initiallyVisible ? null : '#entry-scope-toggle:checked + #entry-scope-limit',
          related: false,
          snapshot: {
            checked: false,
            checkedAttribute: null,
            fallback: initiallyVisible ? null : '0',
            visibility: initiallyVisible ? 'visible' : 'hidden',
          },
        });

        await page.locator('#entry-scope-toggle').check();
        await page.locator('#entry-scope-toggle').uncheck();
        expect(await page.evaluate(() => (window as any).entryScopeObservations)).toEqual([
          {
            trusted: true,
            checked: true,
            checkedAttribute: null,
            fallback: initiallyVisible ? '0' : null,
            visibility: initiallyVisible ? 'hidden' : 'visible',
          },
          {
            trusted: true,
            checked: false,
            checkedAttribute: null,
            fallback: initiallyVisible ? null : '0',
            visibility: initiallyVisible ? 'visible' : 'hidden',
          },
        ]);
        expect(errors).toEqual([]);
      }
    );
  });

  it('reprojects descendant entry at a native visibility transition endpoint', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: `
          #transition-entry button { transition: visibility 80ms linear; }
          #transition-entry.conceal button { visibility: hidden; }
        `,
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-transition-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          })
        );
        const host = new C();
        host.id = 'transition-entry';
        const button = document.createElement('button');
        button.textContent = 'Transition target';
        host.append(button);
        document.body.append(host);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        const completed = new Promise<string>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('visibility transition timeout')),
            1000
          );
          button.addEventListener(
            'transitionend',
            (event) => {
              if (event.propertyName !== 'visibility') return;
              clearTimeout(timeout);
              resolve(event.propertyName);
            },
            { once: true }
          );
        });
        host.classList.add('conceal');
        const start = {
          visibility: getComputedStyle(button).visibility,
          hostTabIndex: host.getAttribute('tabindex'),
        };
        const property = await completed;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const end = {
          visibility: getComputedStyle(button).visibility,
          hostTabIndex: host.getAttribute('tabindex'),
        };
        return { start, property, end };
      });
      expect(result).toEqual({
        start: { visibility: 'visible', hostTabIndex: null },
        property: 'visibility',
        end: { visibility: 'hidden', hostTabIndex: '0' },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry when a delayed transition starts affecting visibility', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: `
          #delayed-transition-entry button {
            visibility: hidden;
            transition: visibility 120ms linear 120ms;
          }
          #delayed-transition-entry.reveal button { visibility: visible; }
        `,
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-delayed-transition-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          })
        );
        const host = new C();
        host.id = 'delayed-transition-entry';
        const button = document.createElement('button');
        button.textContent = 'Delayed transition target';
        host.append(button);
        document.body.append(host);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        const started = new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('transitionstart timeout')), 1000);
          button.addEventListener(
            'transitionstart',
            (event) => {
              if (event.propertyName !== 'visibility') return;
              clearTimeout(timeout);
              resolve();
            },
            { once: true }
          );
        });
        host.classList.add('reveal');
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const delayed = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        await started;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const active = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        return { delayed, active };
      });
      expect(result).toEqual({
        delayed: { visibility: 'hidden', fallback: '0' },
        active: { visibility: 'visible', fallback: null },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects a descendant open-root entry at a non-composed transition start', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-shadow-transition-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const host = new C();
        const carrier = document.createElement('span');
        const root = carrier.attachShadow({ mode: 'open' });
        root.innerHTML = `<style>
          button { visibility: hidden; transition: visibility 80ms linear 80ms; }
          :host(.reveal) button { visibility: visible; }
        </style><button>Nested transition target</button>`;
        host.append(carrier);
        document.body.append(host);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const button = root.querySelector('button')!;
        const started = new Promise<Event>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('nested transitionstart timeout')),
            1000
          );
          button.addEventListener(
            'transitionstart',
            (event) => {
              clearTimeout(timeout);
              resolve(event);
            },
            { once: true }
          );
        });
        const initial = host.getAttribute('tabindex');
        carrier.classList.add('reveal');
        const event = await started;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        return {
          initial,
          composed: event.composed,
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({
        initial: '0',
        composed: false,
        visibility: 'visible',
        fallback: null,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry when a delayed animation starts affecting visibility', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: `
          #delayed-animation-entry button { visibility: hidden; }
          #delayed-animation-entry.reveal button {
            animation: reveal-delayed-entry 120ms linear 120ms;
          }
          @keyframes reveal-delayed-entry {
            from, to { visibility: visible; }
          }
        `,
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-delayed-animation-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          })
        );
        const host = new C();
        host.id = 'delayed-animation-entry';
        const button = document.createElement('button');
        button.textContent = 'Delayed animation target';
        host.append(button);
        document.body.append(host);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );

        const started = new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('animationstart timeout')), 1000);
          button.addEventListener(
            'animationstart',
            () => {
              clearTimeout(timeout);
              resolve();
            },
            { once: true }
          );
        });
        const initial = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        host.classList.add('reveal');
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const delayed = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        await started;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const active = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        return { initial, delayed, active };
      });
      expect(result).toEqual({
        initial: { visibility: 'hidden', fallback: '0' },
        delayed: { visibility: 'hidden', fallback: '0' },
        active: { visibility: 'visible', fallback: null },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry across intermediate animation keyframe states', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: `
          #keyframe-entry.run button { animation: keyframe-entry-visibility 20s linear infinite; }
          @keyframes keyframe-entry-visibility {
            0%, 20% { visibility: visible; }
            25%, 75% { visibility: hidden; }
            80%, 100% { visibility: visible; }
          }
        `,
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-keyframe-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          })
        );
        const host = new C();
        host.id = 'keyframe-entry';
        const button = document.createElement('button');
        button.textContent = 'Animated eligibility';
        host.append(button);
        document.body.append(host);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
        const started = new Promise<void>((resolve) =>
          button.addEventListener('animationstart', () => resolve(), { once: true })
        );
        host.classList.add('run');
        await started;
        const animation = button.getAnimations()[0]!;
        const waitFor = async (predicate: () => boolean) => {
          for (let frame = 0; frame < 120; frame += 1) {
            if (predicate()) return;
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
          throw new Error('entry animation projection timeout');
        };

        animation.currentTime = 10_000;
        await waitFor(
          () =>
            getComputedStyle(button).visibility === 'hidden' &&
            host.getAttribute('tabindex') === '0'
        );
        const hidden = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };

        animation.currentTime = 19_000;
        await waitFor(
          () =>
            getComputedStyle(button).visibility === 'visible' &&
            host.getAttribute('tabindex') === null
        );
        const visible = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        animation.cancel();
        return { hidden, visible };
      });
      expect(result).toEqual({
        hidden: { visibility: 'hidden', fallback: '0' },
        visible: { visibility: 'visible', fallback: null },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry after CSS-only media-query eligibility changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.setViewportSize({ width: 800, height: 600 });
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: '@media (max-width: 500px) { #css-only-entry-button { display: none; } }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-css-only-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'css-only-entry';
        host.innerHTML = '<button id="css-only-entry-button">Button</button>';
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = '.entry-outer-hidden { visibility: hidden; }';
        const outer = document.createElement('div');
        outer.append(document.createElement('slot'));
        root.append(style, outer);
        carrier.append(host);
        document.body.append(carrier);
        (window as any).__cssOnlyEntryOuter = outer;
        (window as any).__cssOnlyEntryStyle = style;
      });
      await page.waitForFunction(
        () => document.querySelector('#css-only-entry')?.getAttribute('tabindex') === null
      );

      const visibleBox = await page.locator('#css-only-entry-button').boundingBox();
      await page.evaluate(() => {
        (window as any).__cssOnlyEntryStyle.textContent = 'div { visibility: hidden; }';
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      await page.evaluate(() => {
        const replacement = document.createElement('style');
        replacement.textContent = '.entry-outer-hidden { visibility: hidden; }';
        (window as any).__cssOnlyEntryStyle.replaceWith(replacement);
        (window as any).__cssOnlyEntryStyle = replacement;
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();
      await page.evaluate(() =>
        (window as any).__cssOnlyEntryOuter.classList.add('entry-outer-hidden')
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      await page.evaluate(() =>
        (window as any).__cssOnlyEntryOuter.classList.remove('entry-outer-hidden')
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();

      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (window as any).__cssGroupingRule = sheet.insertRule(
          '@media all {}',
          sheet.cssRules.length
        );
        const group = sheet.cssRules[(window as any).__cssGroupingRule] as CSSMediaRule;
        group.insertRule('#css-only-entry-button { visibility: hidden; }', 0);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        const group = sheet.cssRules[(window as any).__cssGroupingRule] as CSSMediaRule;
        group.deleteRule(0);
        sheet.deleteRule((window as any).__cssGroupingRule);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();

      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (window as any).__cssVisibilityRule = sheet.insertRule(
          '#css-only-entry-button { visibility: hidden; }',
          sheet.cssRules.length
        );
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      expect(await page.locator('#css-only-entry-button').boundingBox()).toEqual(visibleBox);
      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        sheet.deleteRule((window as any).__cssVisibilityRule);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();

      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (window as any).__cssDeclarationRule = sheet.insertRule(
          '#css-only-entry-button {}',
          sheet.cssRules.length
        );
        (sheet.cssRules[(window as any).__cssDeclarationRule] as CSSStyleRule).style.visibility =
          'hidden';
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (sheet.cssRules[(window as any).__cssDeclarationRule] as CSSStyleRule).style.visibility =
          '';
        sheet.deleteRule((window as any).__cssDeclarationRule);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();

      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (window as any).__cssDeclarationRule = sheet.insertRule(
          '#css-only-entry-button {}',
          sheet.cssRules.length
        );
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();
      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (sheet.cssRules[(window as any).__cssDeclarationRule] as CSSStyleRule).style.cssText =
          'visibility: hidden;';
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      expect(await page.locator('#css-only-entry-button').boundingBox()).toEqual(visibleBox);
      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (sheet.cssRules[(window as any).__cssDeclarationRule] as CSSStyleRule).style.cssText = '';
        sheet.deleteRule((window as any).__cssDeclarationRule);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();

      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        (window as any).__cssOnlyRule = sheet.insertRule(
          '#css-only-entry-button { display: none; }',
          sheet.cssRules.length
        );
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');
      await page.evaluate(() => {
        const sheet = Array.from(document.styleSheets).at(-1) as CSSStyleSheet;
        sheet.deleteRule((window as any).__cssOnlyRule);
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();

      await page.setViewportSize({ width: 400, height: 600 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBe('0');

      await page.setViewportSize({ width: 800, height: 600 });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(await page.locator('#css-only-entry').getAttribute('tabindex')).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry after non-viewport media-query changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content:
          '@media (prefers-reduced-motion: reduce) { #media-entry-button { visibility: hidden; } }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-media-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'media-entry';
        host.innerHTML = '<button id="media-entry-button">Button</button>';
        document.body.append(host);
      });
      await page.waitForFunction(
        () => document.querySelector('#media-entry')?.getAttribute('tabindex') === null
      );

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.waitForFunction(
        () => document.querySelector('#media-entry')?.getAttribute('tabindex') === '0'
      );

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.waitForFunction(
        () => document.querySelector('#media-entry')?.getAttribute('tabindex') === null
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry after arbitrary author media-query changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.emulateMedia({ contrast: 'no-preference' });
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content:
          '@media (prefers-contrast: more) { #arbitrary-media-entry-button { visibility: hidden; } }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-arbitrary-media-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'arbitrary-media-entry';
        host.innerHTML = '<button id="arbitrary-media-entry-button">Button</button>';
        document.body.append(host);
      });
      await page.waitForFunction(
        () => document.querySelector('#arbitrary-media-entry')?.getAttribute('tabindex') === null
      );

      await page.emulateMedia({ contrast: 'more' });
      await page.waitForFunction(
        () => document.querySelector('#arbitrary-media-entry')?.getAttribute('tabindex') === '0'
      );

      await page.emulateMedia({ contrast: 'no-preference' });
      await page.waitForFunction(
        () => document.querySelector('#arbitrary-media-entry')?.getAttribute('tabindex') === null
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry after an external relational-selector dependency changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: '.relational-wrapper:has(.flag) #relational-entry-button { visibility: hidden; }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-relational-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const wrapper = document.createElement('div');
        wrapper.className = 'relational-wrapper';
        const inner = document.createElement('div');
        const host = new C();
        host.id = 'relational-entry';
        host.innerHTML = '<button id="relational-entry-button">Button</button>';
        inner.append(host);
        wrapper.append(inner);
        document.body.append(wrapper);
        (window as any).__relationalWrapper = wrapper;
      });
      await page.waitForFunction(
        () => document.querySelector('#relational-entry')?.getAttribute('tabindex') === null
      );

      await page.evaluate(() => {
        const flag = document.createElement('span');
        flag.className = 'flag';
        (window as any).__relationalWrapper.append(flag);
      });
      await page.waitForFunction(
        () => document.querySelector('#relational-entry')?.getAttribute('tabindex') === '0'
      );

      await page.evaluate(() => document.querySelector('.flag')?.remove());
      await page.waitForFunction(
        () => document.querySelector('#relational-entry')?.getAttribute('tabindex') === null
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('stops entry projection at an eligible descendant and resolves ordered focus on request', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-entry-presence',
            setup(def: any) {
              const entry = p.asFocusEntry();
              entry.configure({ strategy: 'descendant-first', fallback: 'self' });
              def.expose('enter', () => entry.focus());
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C() as HTMLElement & { getExposes(): { enter(): void } };
        host.innerHTML =
          '<button id="ordinary">Ordinary</button><button id="positive" tabindex="1">Positive</button>';
        document.body.append(host);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
        const ordinary = host.querySelector<HTMLButtonElement>('#ordinary')!;
        const positive = host.querySelector<HTMLButtonElement>('#positive')!;
        const native = window.getComputedStyle;
        let laterReads = 0;
        window.getComputedStyle = (element, pseudo) => {
          if (element === positive) laterReads++;
          return native.call(window, element, pseudo);
        };
        const settle = () =>
          new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)));
        try {
          ordinary.style.color = 'red';
          await settle();
          const projected = { laterReads, tabindex: host.getAttribute('tabindex') };
          host.getExposes().enter();
          const requested = document.activeElement?.id;
          positive.blur();
          ordinary.hidden = true;
          positive.hidden = true;
          await settle();
          return { projected, requested, fallback: host.getAttribute('tabindex') };
        } finally {
          window.getComputedStyle = native;
        }
      });
      expect(result).toEqual({
        projected: { laterReads: 0, tabindex: null },
        requested: 'positive',
        fallback: '0',
      });
    } finally {
      await page.close();
    }
  });

  it('samples descendant entry after neighboring mutation callbacks finish', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-entry-mutation-turn',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.innerHTML = '<button>Inside</button>';
        document.body.append(host);
      });
      const result = await page.evaluate(async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
        const host = document.querySelector('closeout-entry-mutation-turn')!;
        const button = host.querySelector('button')!;
        const sentinel = document.createElement('div');
        document.body.append(sentinel);
        const observer = new MutationObserver(() => {
          button.style.visibility = 'hidden';
          observer.disconnect();
        });
        observer.observe(sentinel, { attributes: true });
        const native = window.getComputedStyle;
        let samples = 0;
        window.getComputedStyle = (element, pseudo) => {
          if (element === button) samples++;
          return native.call(window, element, pseudo);
        };
        try {
          button.style.color = 'red';
          sentinel.setAttribute('data-trigger', '');
          await new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)));
          return { samples, tabindex: host.getAttribute('tabindex') };
        } finally {
          window.getComputedStyle = native;
          observer.disconnect();
          sentinel.remove();
        }
      });
      expect(result).toEqual({ samples: 1, tabindex: '0' });
    } finally {
      await page.close();
    }
  });

  it.each([
    { initialSibling: false, bodyPosition: null, selectorList: false },
    { initialSibling: true, bodyPosition: null, selectorList: false },
    { initialSibling: false, bodyPosition: '1', selectorList: false },
    { initialSibling: true, bodyPosition: '1', selectorList: false },
    { initialSibling: false, bodyPosition: '2n+1', selectorList: false },
    { initialSibling: true, bodyPosition: '2n+1', selectorList: false },
    { initialSibling: false, bodyPosition: 'grouped', selectorList: false },
    { initialSibling: true, bodyPosition: 'grouped', selectorList: false },
    { initialSibling: false, bodyPosition: 'functional', selectorList: false },
    { initialSibling: true, bodyPosition: 'functional', selectorList: false },
    { initialSibling: false, bodyPosition: 'hover', selectorList: false },
    { initialSibling: true, bodyPosition: 'hover', selectorList: false },
    { initialSibling: false, bodyPosition: 'grouped-shadow', selectorList: false },
    { initialSibling: true, bodyPosition: 'grouped-shadow', selectorList: false },
    { initialSibling: false, bodyPosition: 'functional-shadow', selectorList: false },
    { initialSibling: true, bodyPosition: 'functional-shadow', selectorList: false },
    { initialSibling: false, bodyPosition: 'hover-shadow', selectorList: false },
    { initialSibling: true, bodyPosition: 'hover-shadow', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered', selectorList: false },
    { initialSibling: true, bodyPosition: 'filtered', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-shadow', selectorList: false },
    { initialSibling: true, bodyPosition: 'filtered-shadow', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-target', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-target-shadow', selectorList: false },
    { initialSibling: true, bodyPosition: 'filtered-internal', selectorList: false },
    {
      initialSibling: false,
      bodyPosition: 'filtered-after-document-relation-shadow',
      selectorList: false,
    },
    {
      initialSibling: true,
      bodyPosition: 'filtered-after-document-relation-shadow',
      selectorList: false,
    },
    { initialSibling: false, bodyPosition: 'filtered-defined', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-defined-shadow', selectorList: false },
    { initialSibling: false, bodyPosition: 'grouped-independent', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-built-in', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-parent', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-ancestor', selectorList: false },
    { initialSibling: false, bodyPosition: 'filtered-reset', selectorList: false },
    { initialSibling: false, bodyPosition: '1', selectorList: true },
    { initialSibling: true, bodyPosition: '1', selectorList: true },
  ])(
    'reprojects descendant entry when its negated relational subject changes sibling position (initial sibling: $initialSibling, body position: $bodyPosition, selector list: $selectorList)',
    async ({ initialSibling, bodyPosition, selectorList }) => {
      const page = await harness.browser.newPage();
      const inShadow = bodyPosition?.endsWith('-shadow') ?? false;
      const shape = bodyPosition?.replace(/-shadow$/, '') ?? null;
      const atBody = shape !== null && !inShadow;
      const filteredTarget = shape === 'filtered-target';
      const filteredInternal = shape === 'filtered-internal';
      const filteredBuiltIn = shape === 'filtered-built-in';
      const filteredDefined = shape === 'filtered-defined' || filteredBuiltIn;
      const filteredParent = shape === 'filtered-parent';
      const filteredAncestor = shape === 'filtered-ancestor';
      const filteredReset = shape === 'filtered-reset';
      const afterDocumentRelation = shape === 'filtered-after-document-relation';
      const filtered = shape === 'filtered' || afterDocumentRelation;
      const selectors: Record<string, string> = {
        grouped: '.positional-entry:not(:has(.flag)):nth-child(2n+1) button, .unrelated',
        'grouped-independent': '.unrelated:has(.flag), .positional-entry:first-child button',
        'filtered-reset':
          '.positional-entry:not(:has(.flag)):nth-child(1 of :checked, .positional-entry) a',
        'filtered-ancestor':
          '.positional-entry:not(:has(.flag)) > .section[data-mode] > .container > .row:nth-child(1 of .row) button',
        'filtered-parent':
          '.positional-entry[data-mode]:not(:has(.flag)) > .row:nth-child(1 of .row) button',
        'filtered-built-in':
          '.positional-entry.eligible:not(:has(.flag)):nth-child(1 of .eligible:defined) button',
        functional: '.positional-entry:not(:has(.flag)):not(:first-child) button',
        hover: '.positional-entry:not(:has(.flag)):hover:first-child button',
        'filtered-target':
          '.positional-entry[data-eligible]:not(:has(.flag)):nth-child(1 of [data-eligible]) button',
        'filtered-internal':
          '.positional-entry:not(:has(.flag)) > .row:nth-child(1 of .row, [data-eligible]) button',
        'filtered-defined':
          '.positional-entry.eligible:not(:has(.flag)):nth-child(1 of .eligible:defined) button',
      };
      const selector = selectorList
        ? '.positional-entry:first-child:not(:has(.flag)) button, .unrelated'
        : filtered
          ? '.positional-entry.eligible:not(:has(.flag)):nth-child(1 of .eligible) button'
          : (selectors[shape ?? ''] ??
            `.positional-entry${atBody ? `:not(:has(.flag)):nth-child(${bodyPosition})` : ':first-child:not(:has(.flag))'} button`);
      const css = `
        ${shape ? '.positional-entry:has(.other-flag) button { visibility: visible; }' : ''}
        ${filteredInternal ? '.positional-entry > [data-eligible] ~ .row button { color: red; }' : ''}
        ${filteredDefined ? '.eligible:defined ~ .positional-entry button { color: red; }' : ''}
        ${filteredReset ? 'input:checked ~ .positional-entry a { color: red; }' : ''}
        ${selector} { visibility: hidden; }
      `;
      try {
        await page.addScriptTag({ content: harness.script });
        if (afterDocumentRelation)
          await page.addStyleTag({
            content:
              'body:has(.unrelated-root-flag) .unrelated-root-target { visibility: hidden; }',
          });
        if (!inShadow) await page.addStyleTag({ content: css });
        await page.evaluate(
          ({
            initialSibling,
            atBody,
            inShadow,
            filtered,
            filteredTarget,
            filteredInternal,
            filteredDefined,
            filteredBuiltIn,
            filteredParent,
            filteredAncestor,
            filteredReset,
            hover,
            css,
          }) => {
            const p = (window as any).Closeout;
            const C = p.adapt(
              p.define({
                name: 'closeout-positional-entry',
                setup() {
                  p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                  return (r: any) => r.slot();
                },
              }),
              { shadow: true }
            );
            const boundary = document.createElement('div');
            boundary.id = 'positional-entry-shadow-host';
            const parent = filteredReset
              ? document.createElement('form')
              : inShadow
                ? boundary.attachShadow({ mode: 'open' })
                : atBody
                  ? document.body
                  : document.createElement('div');
            if (parent instanceof ShadowRoot) {
              const sheet = new CSSStyleSheet();
              sheet.replaceSync(css);
              parent.adoptedStyleSheets = [sheet];
            } else parent.id = 'positional-entry-parent';
            const peer = document.createElement('template');
            peer.innerHTML = '<button is="closeout-filtered-peer"></button>';
            const sibling = filteredBuiltIn
              ? (peer.content.firstElementChild as HTMLButtonElement)
              : document.createElement(
                  filteredReset ? 'input' : filteredDefined ? 'closeout-filtered-peer' : 'span'
                );
            if (sibling instanceof HTMLInputElement && filteredReset) {
              sibling.type = 'checkbox';
              sibling.checked = true;
            }
            sibling.id = 'positional-entry-sibling';
            sibling.hidden = true;
            const wrapper = document.createElement('div');
            wrapper.className =
              filtered || filteredDefined ? 'positional-entry eligible' : 'positional-entry';
            const host = new C();
            host.innerHTML = filteredInternal
              ? '<span hidden data-eligible></span><div class="row"><button>Inside</button></div>'
              : filteredParent
                ? '<div class="row"><button>Inside</button></div>'
                : filteredAncestor
                  ? '<section class="section"><div class="container"><div class="row"><button>Inside</button></div></div></section>'
                  : filteredReset
                    ? '<a href="#entry">Inside</a>'
                    : '<button>Inside</button>';
            if (filteredTarget || filteredInternal || filteredParent || filteredAncestor)
              host.className = 'positional-entry';
            wrapper.append(host);
            if (initialSibling || filteredDefined) sibling.className = 'eligible';
            if (
              (initialSibling || filtered || filteredDefined || filteredReset) &&
              !filteredInternal
            )
              parent.append(sibling);
            // Retain the same native peer across removal and reinsertion.
            const fixture = window as unknown as Window & {
              __positionalEntrySibling: HTMLElement;
              __positionalEntryPointer?: { x: number; y: number; trusted: boolean };
            };
            fixture.__positionalEntrySibling = sibling;
            if (hover) {
              wrapper.style.padding = '12px';
              wrapper.style.minHeight = '48px';
              wrapper.addEventListener('pointermove', (event) => {
                fixture.__positionalEntryPointer = {
                  x: event.clientX,
                  y: event.clientY,
                  trusted: event.isTrusted,
                };
              });
            }
            parent.append(
              filteredTarget || filteredInternal || filteredParent || filteredAncestor
                ? host
                : wrapper
            );
            if (inShadow) document.body.append(boundary);
            else if (!atBody || filteredReset) document.body.append(parent);
          },
          {
            initialSibling,
            atBody,
            inShadow,
            filtered,
            filteredTarget,
            filteredInternal,
            filteredDefined,
            filteredBuiltIn,
            filteredParent,
            filteredAncestor,
            filteredReset,
            hover: shape === 'hover',
            css,
          }
        );
        const snapshot = () =>
          page.evaluate(
            () =>
              new Promise<{ visibility: string; tabIndex: string | null }>((resolve) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    const root =
                      document.querySelector('#positional-entry-shadow-host')?.shadowRoot ??
                      document;
                    const host = root.querySelector('closeout-positional-entry')!;
                    resolve({
                      visibility: getComputedStyle(host.querySelector('button, a')!).visibility,
                      tabIndex: host.getAttribute('tabindex'),
                    });
                  })
                )
              )
          );
        const nativeHoverSnapshot = () =>
          page.locator('.positional-entry').evaluate((element) => {
            // Read the point recorded from actual native input in this fixture.
            const fixture = window as Window & {
              __positionalEntryPointer?: { x: number; y: number; trusted: boolean };
            };
            const pointer = fixture.__positionalEntryPointer ?? null;
            const root = element.getRootNode();
            const hit =
              pointer && (root instanceof Document || root instanceof ShadowRoot)
                ? root.elementFromPoint(pointer.x, pointer.y)
                : null;
            const rect = element.getBoundingClientRect();
            return {
              // Qualify the fixture: bare :hover excludes non-links in quirks mode.
              hovered: element.matches('.positional-entry:hover'),
              pointer,
              hitSelf: hit === element,
              rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
            };
          });
        const visible = { visibility: 'visible', tabIndex: null };
        const hidden = { visibility: 'hidden', tabIndex: '0' };
        if (filteredReset) {
          expect(await snapshot()).toEqual(visible);
          await page.locator('#positional-entry-parent').evaluate((element) => {
            (element as HTMLFormElement).reset();
          });
          expect(await snapshot()).toEqual(hidden);
          return;
        }
        if (filteredDefined) {
          expect(await snapshot()).toEqual(hidden);
          await page.evaluate((builtIn) => {
            if (builtIn)
              customElements.define('closeout-filtered-peer', class extends HTMLButtonElement {}, {
                extends: 'button',
              });
            else customElements.define('closeout-filtered-peer', class extends HTMLElement {});
          }, filteredBuiltIn);
          expect(await snapshot()).toEqual(visible);
          return;
        }
        if (filteredInternal) {
          const peer = page.locator('closeout-positional-entry > span');
          expect(await snapshot()).toEqual(visible);
          await peer.evaluate((element) => element.removeAttribute('data-eligible'));
          expect(await snapshot()).toEqual(hidden);
          await peer.evaluate((element) => element.setAttribute('data-eligible', ''));
          expect(await snapshot()).toEqual(visible);
          return;
        }
        if (filteredTarget || filteredParent || filteredAncestor) {
          const attr = filteredParent || filteredAncestor ? 'data-mode' : 'data-eligible';
          const host = page.locator(
            filteredAncestor ? 'closeout-positional-entry > .section' : 'closeout-positional-entry'
          );
          expect(await snapshot()).toEqual(visible);
          await host.evaluate((element, name) => element.setAttribute(name, ''), attr);
          expect(await snapshot()).toEqual(hidden);
          await host.evaluate((element, name) => element.removeAttribute(name), attr);
          expect(await snapshot()).toEqual(visible);
          return;
        }
        if (shape === 'hover') {
          expect(await snapshot()).toEqual(visible);
          expect(await nativeHoverSnapshot()).toMatchObject({ hovered: false, pointer: null });
          await page.locator('.positional-entry').hover({ position: { x: 6, y: 6 } });
        }
        const withSibling = shape === 'functional' ? hidden : visible;
        const withoutSibling = shape === 'functional' ? visible : hidden;
        expect(await snapshot()).toEqual(initialSibling ? withSibling : withoutSibling);
        const initialHover = shape === 'hover' ? await nativeHoverSnapshot() : undefined;
        const expectNativeHover = async () => {
          expect(await nativeHoverSnapshot()).toMatchObject({
            hovered: true,
            pointer: {
              x: initialHover?.pointer?.x,
              y: initialHover?.pointer?.y,
              trusted: true,
            },
            hitSelf: true,
            rect: initialHover?.rect,
          });
        };
        if (shape === 'hover') await expectNativeHover();

        const toggleSibling = () =>
          page.evaluate((filtered) => {
            const root = document.querySelector('#positional-entry-shadow-host')?.shadowRoot;
            // The fixture retains this native peer while it is detached.
            const fixture = window as unknown as Window & { __positionalEntrySibling: HTMLElement };
            const sibling = fixture.__positionalEntrySibling;
            if (filtered) {
              sibling.classList.toggle('eligible');
              return;
            }
            if (sibling.isConnected) {
              sibling.remove();
              return;
            }
            (root ?? document.querySelector('#positional-entry-parent')!).prepend(sibling);
          }, filtered);
        await toggleSibling();
        expect(await snapshot()).toEqual(initialSibling ? withoutSibling : withSibling);
        if (shape === 'hover') await expectNativeHover();
        await toggleSibling();
        expect(await snapshot()).toEqual(initialSibling ? withSibling : withoutSibling);
        if (shape === 'hover') await expectNativeHover();
        if (filtered) {
          await page.evaluate(() => {
            const root = document.querySelector('#positional-entry-shadow-host')?.shadowRoot;
            const peer = (root ?? document).querySelector('#positional-entry-sibling')!;
            const replacement = document.createElement('span');
            replacement.id = peer.id;
            replacement.hidden = true;
            peer.replaceWith(replacement);
            // Continue the authored membership check on the replacement peer.
            const fixture = window as unknown as Window & { __positionalEntrySibling: HTMLElement };
            fixture.__positionalEntrySibling = replacement;
          });
          expect(await snapshot()).toEqual(withoutSibling);
          await toggleSibling();
          expect(await snapshot()).toEqual(withSibling);
        } else {
          await toggleSibling();
          expect(await snapshot()).toEqual(initialSibling ? withoutSibling : withSibling);
          if (shape === 'hover') await expectNativeHover();
        }
      } finally {
        await page.close();
      }
    }
  );

  it('reprojects descendant entry after a preceding sibling selector changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: '.sibling-entry-flag.active ~ .sibling-entry button { visibility: hidden; }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-sibling-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const wrapper = document.createElement('div');
        const flag = document.createElement('div');
        flag.className = 'sibling-entry-flag';
        const host = new C();
        host.id = 'sibling-entry';
        host.className = 'sibling-entry';
        host.innerHTML = '<button>Button</button>';
        wrapper.append(flag, host);
        document.body.append(wrapper);
        (window as any).__siblingEntryFlag = flag;
      });
      await page.waitForFunction(
        () => document.querySelector('#sibling-entry')?.getAttribute('tabindex') === null
      );

      await page.evaluate(() => (window as any).__siblingEntryFlag.classList.add('active'));
      await page.waitForFunction(
        () => document.querySelector('#sibling-entry')?.getAttribute('tabindex') === '0'
      );

      await page.evaluate(() => (window as any).__siblingEntryFlag.classList.remove('active'));
      await page.waitForFunction(
        () => document.querySelector('#sibling-entry')?.getAttribute('tabindex') === null
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry after a preceding popover toggles selector matching', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: '#entry-popover:popover-open ~ .popover-entry button { visibility: hidden; }',
      });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-popover-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const popover = document.createElement('div');
        popover.id = 'entry-popover';
        popover.popover = 'manual';
        const host = new C();
        host.id = 'popover-entry';
        host.className = 'popover-entry';
        host.innerHTML = '<button>Target</button>';
        document.body.append(popover, host);
        (window as any).__entryPopover = popover;
      });
      const tabIndex = () =>
        page.locator('#popover-entry').evaluate((host) => host.getAttribute('tabindex'));
      expect(await tabIndex()).toBeNull();
      await page.evaluate(() => (window as any).__entryPopover.showPopover());
      await expect.poll(tabIndex).toBe('0');
      await page.evaluate(() => (window as any).__entryPopover.hidePopover());
      await expect.poll(tabIndex).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry when populated sheets are adopted into document and shadow roots', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-adopted-sheet-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );

        const documentHost = new C();
        documentHost.id = 'document-adopted-entry';
        documentHost.innerHTML = '<button id="document-adopted-button">Document</button>';

        const shadowHost = new C();
        shadowHost.id = 'shadow-adopted-entry';
        const carrier = document.createElement('div');
        carrier.id = 'adopted-sheet-carrier';
        carrier.attachShadow({ mode: 'open' }).innerHTML =
          '<button id="shadow-adopted-button">Shadow</button>';
        shadowHost.append(carrier);
        (window as any).__originalDocumentAdoptedSetter = Object.getOwnPropertyDescriptor(
          Document.prototype,
          'adoptedStyleSheets'
        )!.set;
        (window as any).__originalShadowAdoptedSetter = Object.getOwnPropertyDescriptor(
          ShadowRoot.prototype,
          'adoptedStyleSheets'
        )!.set;
        document.body.append(documentHost, shadowHost);
      });
      await page.waitForFunction(
        () =>
          document.querySelector('#document-adopted-entry')?.getAttribute('tabindex') === null &&
          document.querySelector('#shadow-adopted-entry')?.getAttribute('tabindex') === null
      );
      const settleStyles = () =>
        page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            )
        );
      expect(
        await page.evaluate(
          () =>
            Object.getOwnPropertyDescriptor(Document.prototype, 'adoptedStyleSheets')!.set !==
            (window as any).__originalDocumentAdoptedSetter
        )
      ).toBe(true);
      expect(
        await page.evaluate(
          () =>
            Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'adoptedStyleSheets')!.set !==
            (window as any).__originalShadowAdoptedSetter
        )
      ).toBe(true);

      await page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('#document-adopted-button { visibility: hidden; }');
        (window as any).__documentAdoptedEntrySheet = sheet;
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      });
      await settleStyles();
      expect(await page.locator('#document-adopted-entry').getAttribute('tabindex')).toBe('0');
      expect(
        await page
          .locator('#document-adopted-button')
          .evaluate((el) => getComputedStyle(el).visibility)
      ).toBe('hidden');

      await page.evaluate(() => {
        const sheet = (window as any).__documentAdoptedEntrySheet as CSSStyleSheet;
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
          (candidate) => candidate !== sheet
        );
      });
      await settleStyles();
      expect(await page.locator('#document-adopted-entry').getAttribute('tabindex')).toBeNull();

      await page.evaluate(() => {
        const root = document.querySelector('#adopted-sheet-carrier')!.shadowRoot!;
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('#shadow-adopted-button { visibility: hidden; }');
        (window as any).__shadowAdoptedEntrySheet = sheet;
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      });
      await settleStyles();
      expect(await page.locator('#shadow-adopted-entry').getAttribute('tabindex')).toBe('0');
      expect(
        await page
          .locator('#adopted-sheet-carrier')
          .evaluate((el) => getComputedStyle(el.shadowRoot!.querySelector('button')!).visibility)
      ).toBe('hidden');

      await page.evaluate(() => {
        const root = document.querySelector('#adopted-sheet-carrier')!.shadowRoot!;
        const sheet = (window as any).__shadowAdoptedEntrySheet as CSSStyleSheet;
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter(
          (candidate) => candidate !== sheet
        );
      });
      await settleStyles();
      expect(await page.locator('#shadow-adopted-entry').getAttribute('tabindex')).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it.each([false, true])(
    'reprojects required-attribute CSS eligibility (shadow: %s)',
    async (shadow) => {
      const page = await harness.browser.newPage();
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(async (shadow) => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: `closeout-constraint-entry-${shadow ? 'shadow' : 'light'}`,
              setup() {
                p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                return (r: any) => r.slot();
              },
            }),
            { shadow }
          );
          const host = new C();
          const input = document.createElement('input');
          input.className = 'entry-constraint-input';
          input.setAttribute('tabindex', '-1');
          const button = document.createElement('button');
          button.textContent = 'Continue';
          const style = document.createElement('style');
          style.textContent = '.entry-constraint-input:required + button { visibility: hidden; }';
          host.append(input, button);
          document.body.append(style, host);
          const frame = () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            );
          const sample = () => ({
            required: input.matches(':required'),
            visibility: getComputedStyle(button).visibility,
            fallback: host.getAttribute('tabindex'),
          });
          await frame();
          const initial = sample();
          input.required = true;
          await frame();
          const constrained = sample();
          input.required = false;
          await frame();
          return { initial, constrained, restored: sample() };
        }, shadow);
        expect(result).toEqual({
          initial: { required: false, visibility: 'visible', fallback: null },
          constrained: { required: true, visibility: 'hidden', fallback: '0' },
          restored: { required: false, visibility: 'visible', fallback: null },
        });
      } finally {
        await page.close();
      }
    }
  );

  it('uses rendered Light DOM eligibility for descendant entry fallback', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-light-rendered-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const host = new C();
        const button = document.createElement('button');
        host.append(button);
        document.body.append(host);
        const frame = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
        await frame();
        const visible = host.getAttribute('tabindex');
        button.style.visibility = 'hidden';
        await frame();
        const hidden = host.getAttribute('tabindex');
        button.style.visibility = '';
        await frame();
        return { visible, hidden, restored: host.getAttribute('tabindex') };
      });
      expect(result).toEqual({ visible: null, hidden: '0', restored: null });
    } finally {
      await page.close();
    }
  });

  it('rebuilds external entry ancestry after slot reassignment', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-slot-reassignment-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const hidden = document.createElement('div');
        hidden.inert = true;
        const hiddenSlot = document.createElement('slot');
        hiddenSlot.name = 'entry';
        hidden.append(hiddenSlot);
        const visibleSlot = document.createElement('slot');
        visibleSlot.name = 'visible';
        root.append(hidden, visibleSlot);
        const host = new C();
        host.slot = 'entry';
        host.innerHTML = '<button>inside</button>';
        carrier.append(host);
        document.body.append(carrier);
        const frame = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
        await frame();
        const hiddenState = host.getAttribute('tabindex');
        hiddenSlot.name = 'old';
        visibleSlot.name = 'entry';
        await frame();
        const visibleState = host.getAttribute('tabindex');
        visibleSlot.name = 'visible';
        hiddenSlot.name = 'entry';
        await frame();
        return {
          hiddenState,
          visibleState,
          hiddenAgain: host.getAttribute('tabindex'),
          assignedVisible: host.assignedSlot === hiddenSlot,
        };
      });
      expect(result).toEqual({
        hiddenState: '0',
        visibleState: null,
        hiddenAgain: '0',
        assignedVisible: true,
      });
    } finally {
      await page.close();
    }
  });

  it('samples native SVG links and explicit SVG tabindex targets', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(() => {
        const scope = document.createElement('div');
        scope.innerHTML =
          '<svg><a id="svg-link" href="#destination"><text>link</text></a><circle id="svg-circle" tabindex="0"></circle><rect id="svg-container"></rect></svg>';
        document.body.append(scope);
        return (window as any).Closeout.sample(scope).targets.map((el: Element) => el.id);
      });
      expect(result).toEqual(['svg-link', 'svg-circle']);
    } finally {
      await page.close();
    }
  });

  it('prunes a slotted scope through hidden flat-tree ancestors outside the container', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(() => {
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const hidden = document.createElement('div');
        hidden.id = 'flat-tree-hidden';
        const slot = document.createElement('slot');
        hidden.append(slot);
        root.append(hidden);
        const scope = document.createElement('div');
        scope.id = 'slotted-scope';
        scope.innerHTML = '<button id="slotted-inside" tabindex="0"></button>';
        carrier.append(scope);
        document.body.append(carrier);
        const sample = () =>
          (window as any).Closeout.sample(scope).targets.map((el: HTMLElement) => el.id);
        const visible = sample();
        hidden.setAttribute('inert', '');
        const inert = sample();
        hidden.removeAttribute('inert');
        hidden.style.contentVisibility = 'hidden';
        const skipped = sample();
        hidden.style.contentVisibility = '';
        return {
          assigned: scope.assignedSlot === slot,
          visible,
          inert,
          skipped,
          restored: sample(),
        };
      });
      expect(result).toEqual({
        assigned: true,
        visible: ['slotted-inside'],
        inert: [],
        skipped: [],
        restored: ['slotted-inside'],
      });
    } finally {
      await page.close();
    }
  });

  it('prunes a scope in closed details content while retaining the first summary branch', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(() => {
        const p = (window as any).Closeout;
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        const summaryScope = document.createElement('div');
        summaryScope.innerHTML = '<button id="summary-scope-button"></button>';
        summary.append(summaryScope);
        const contentScope = document.createElement('div');
        contentScope.innerHTML = '<button id="details-content-button"></button>';
        details.append(summary, contentScope);
        document.body.append(details);
        const sample = (scope: HTMLElement) =>
          p.sample(scope).targets.map((target: HTMLElement) => target.id);
        const closed = { summary: sample(summaryScope), content: sample(contentScope) };
        details.open = true;
        const open = sample(contentScope);
        details.open = false;
        return { closed, open, closedAgain: sample(contentScope) };
      });
      expect(result).toEqual({
        closed: { summary: ['summary-scope-button'], content: [] },
        open: ['details-content-button'],
        closedAgain: [],
      });
    } finally {
      await page.close();
    }
  });
});
