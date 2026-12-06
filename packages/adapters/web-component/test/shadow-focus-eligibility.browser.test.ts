// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';

const harness = useShadowBrowserHarness();

describe('Shadow focus entry eligibility native observation', () => {
  it('excludes an image-map area when its associated slotted image is not rendered', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(() => {
        const scope = document.createElement('div');
        scope.innerHTML =
          '<map name="slotted-map" style="display:block"><area id="slotted-area" href="#a" tabindex="0" style="display:block"></map>';
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const wrapper = document.createElement('div');
        const slot = document.createElement('slot');
        wrapper.append(slot);
        root.append(wrapper);
        const image = document.createElement('img');
        image.src =
          'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        image.useMap = '#slotted-map';
        carrier.append(image);
        document.body.append(scope, carrier);
        const sample = () =>
          (window as any).Closeout.sample(scope).targets.map((el: HTMLElement) => el.id);
        const visible = sample();
        wrapper.hidden = true;
        const hidden = sample();
        wrapper.hidden = false;
        return { assigned: image.assignedSlot === slot, visible, hidden, restored: sample() };
      });
      expect(result).toEqual({
        assigned: true,
        visible: ['slotted-area'],
        hidden: [],
        restored: ['slotted-area'],
      });
    } finally {
      await page.close();
    }
  });

  it('excludes an image-map area while its external image is in closed details content', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(() => {
        const scope = document.createElement('div');
        scope.innerHTML =
          '<map name="details-map" style="display:block"><area id="details-area" href="#destination" tabindex="0" style="display:block"></map>';
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'summary';
        const image = document.createElement('img');
        image.src =
          'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        image.useMap = '#details-map';
        details.append(summary, image);
        document.body.append(scope, details);
        const sample = () =>
          (window as any).Closeout.sample(scope).targets.map((el: HTMLElement) => el.id);
        const closed = sample();
        details.open = true;
        const open = sample();
        details.open = false;
        summary.append(image);
        return { closed, open, summary: sample() };
      });
      expect(result).toEqual({ closed: [], open: ['details-area'], summary: ['details-area'] });
    } finally {
      await page.close();
    }
  });

  it('samples and resolves adopted focus descendants in their owning iframe realm', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-adopted-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const host = foreignDocument.adoptNode(new C());
        host.id = 'adopted-entry';
        const button = foreignDocument.createElement('button');
        button.id = 'foreign-button';
        button.textContent = 'Foreign';
        const details = foreignDocument.createElement('details');
        const summary = foreignDocument.createElement('summary');
        summary.id = 'foreign-summary';
        summary.textContent = 'Summary';
        const closedInput = foreignDocument.createElement('input');
        closedInput.id = 'foreign-closed-input';
        details.append(summary, closedInput);
        const firstRadio = foreignDocument.createElement('input');
        firstRadio.id = 'foreign-radio-a';
        firstRadio.type = 'radio';
        firstRadio.name = 'foreign-group';
        const checkedRadio = foreignDocument.createElement('input');
        checkedRadio.id = 'foreign-radio-b';
        checkedRadio.type = 'radio';
        checkedRadio.name = 'foreign-group';
        checkedRadio.checked = true;
        const foreignShadowHost = foreignDocument.createElement('div');
        const foreignShadowButton = foreignDocument.createElement('button');
        foreignShadowButton.id = 'foreign-shadow-button';
        foreignShadowHost.attachShadow({ mode: 'open' }).append(foreignShadowButton);
        host.append(button, details, firstRadio, checkedRadio, foreignShadowHost);
        foreignDocument.body.append(host);
        await new Promise<void>((resolve) =>
          frame.contentWindow!.requestAnimationFrame(() => resolve())
        );
        const sample = p.sample(host);
        const observed = {
          targets: sample.targets.map((target: HTMLElement) => target.id),
          fallback: host.getAttribute('tabindex'),
          ownerMatches: button.ownerDocument === foreignDocument,
        };
        frame.remove();
        return observed;
      });
      expect(result).toEqual({
        targets: ['foreign-button', 'foreign-summary', 'foreign-radio-b', 'foreign-shadow-button'],
        fallback: null,
        ownerMatches: true,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('rebinds a retained focus-entry observation graph to its adopted document', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-retained-adopted-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'retained-adopted-entry';
        const button = document.createElement('button');
        button.textContent = 'Entry';
        host.append(button);
        document.body.append(host);
        const settle = (view: Window) =>
          new Promise<void>((resolve) => view.requestAnimationFrame(() => resolve()));
        await settle(window);
        const initial = host.getAttribute('tabindex');

        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const foreignWindow = frame.contentWindow!;
        const style = foreignDocument.createElement('style');
        foreignDocument.head.append(style);
        foreignDocument.adoptNode(host);
        foreignDocument.body.append(host);
        await settle(foreignWindow);
        const adopted = host.getAttribute('tabindex');

        style.sheet!.insertRule('#retained-adopted-entry button { visibility: hidden; }');
        // Stylesheet invalidation and the entry sample coalesce in separate
        // microtasks. Observe their result at the destination's render boundary.
        await settle(foreignWindow);
        const hidden = host.getAttribute('tabindex');
        style.sheet!.deleteRule(0);
        await settle(foreignWindow);
        const visible = host.getAttribute('tabindex');
        frame.remove();
        return { initial, adopted, hidden, visible };
      });
      expect(result).toEqual({ initial: null, adopted: null, hidden: '0', visible: null });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('rebinds retained scope focus history to its adopted document', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-retained-adopted-scope-history',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              def.expose('activate', () => scope.activate());
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'adopted-history-scope';
        host.innerHTML =
          '<button id="adopted-history-before">Before</button><button id="adopted-history-middle">Middle</button><button id="adopted-history-after">After</button>';
        document.body.append(host);
        host.getExposes().activate();
        const frame = document.createElement('iframe');
        frame.id = 'adopted-history-frame';
        document.body.append(frame);
        frame.contentDocument!.adoptNode(host);
        frame.contentDocument!.body.append(host);
      });
      const frame = page.frames().find((candidate) => candidate !== page.mainFrame())!;
      const active = () =>
        frame.evaluate(() => {
          let element = document.activeElement;
          while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
          return element?.id;
        });

      await frame.locator('#adopted-history-middle').focus();
      await frame.locator('body').evaluate((body: HTMLElement) => {
        body.tabIndex = -1;
        body.focus();
      });
      await page.keyboard.press('Tab');
      expect(await active()).toBe('adopted-history-after');

      await frame.locator('#adopted-history-middle').focus();
      await frame.locator('body').evaluate((body: HTMLElement) => body.focus());
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('adopted-history-before');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects an adopted radio entry after foreign-realm checkedness changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-adopted-radio-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const host = foreignDocument.adoptNode(new C());
        const inside = foreignDocument.createElement('input');
        inside.type = 'radio';
        inside.name = 'foreign-entry-group';
        const outside = foreignDocument.createElement('input');
        outside.type = 'radio';
        outside.name = 'foreign-entry-group';
        outside.checked = true;
        const form = foreignDocument.createElement('form');
        host.append(inside);
        form.append(host, outside);
        foreignDocument.body.append(form);
        await new Promise<void>((resolve) =>
          frame.contentWindow!.requestAnimationFrame(() => resolve())
        );
        const initial = host.getAttribute('tabindex');
        inside.click();
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const updated = host.getAttribute('tabindex');
        const checked = [inside.checked, outside.checked];
        frame.remove();
        return { initial, updated, checked };
      });
      expect(result).toEqual({ initial: '0', updated: null, checked: [true, false] });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects a composed radio entry after its form owner changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-radio-form-owner-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const formA = document.createElement('form');
        formA.id = 'form-a';
        const formB = document.createElement('form');
        formB.id = 'form-b';
        const host = new C();
        host.id = 'radio-form-entry';
        host.innerHTML =
          '<input id="inside-form-radio" type="radio" name="entry-group" form="form-a">';
        const outside = document.createElement('input');
        outside.type = 'radio';
        outside.name = 'entry-group';
        outside.setAttribute('form', 'form-a');
        outside.checked = true;
        document.body.append(formA, formB, host, outside);
      });
      const hostTabIndex = () =>
        page.locator('#radio-form-entry').evaluate((host) => host.getAttribute('tabindex'));
      expect(await hostTabIndex()).toBe('0');

      await page
        .locator('#inside-form-radio')
        .evaluate((radio) => radio.setAttribute('form', 'form-b'));
      await page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(resolve)));
      expect(await hostTabIndex()).toBeNull();

      await page
        .locator('#inside-form-radio')
        .evaluate((radio) => radio.setAttribute('form', 'form-a'));
      await page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(resolve)));
      expect(await hostTabIndex()).toBe('0');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects a composed radio entry after external group membership changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-external-radio-membership-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const formA = document.createElement('form');
        formA.id = 'external-radio-form-a';
        const formB = document.createElement('form');
        formB.id = 'external-radio-form-b';
        const host = new C();
        host.id = 'external-radio-membership-entry';
        host.innerHTML =
          '<input id="inside-membership-radio" type="radio" name="entry-group" form="external-radio-form-a">';
        const outside = document.createElement('input');
        outside.id = 'outside-membership-radio';
        outside.type = 'radio';
        outside.name = 'entry-group';
        outside.setAttribute('form', formA.id);
        outside.checked = true;
        document.body.append(formA, formB, host, outside);
      });
      const hostTabIndex = () =>
        page
          .locator('#external-radio-membership-entry')
          .evaluate((host) => host.getAttribute('tabindex'));
      const settle = () =>
        page.evaluate(() => new Promise<void>((resolve) => queueMicrotask(resolve)));
      expect(await hostTabIndex()).toBe('0');

      await page
        .locator('#outside-membership-radio')
        .evaluate((radio) => radio.setAttribute('name', 'other-group'));
      await settle();
      expect(await hostTabIndex()).toBeNull();

      await page
        .locator('#outside-membership-radio')
        .evaluate((radio) => radio.setAttribute('name', 'entry-group'));
      await settle();
      expect(await hostTabIndex()).toBe('0');

      await page
        .locator('#outside-membership-radio')
        .evaluate((radio) => radio.setAttribute('form', 'external-radio-form-b'));
      await settle();
      expect(await hostTabIndex()).toBeNull();

      await page
        .locator('#outside-membership-radio')
        .evaluate((radio) => radio.setAttribute('form', 'external-radio-form-a'));
      await settle();
      expect(await hostTabIndex()).toBe('0');

      await page.locator('#outside-membership-radio').evaluate((radio) => radio.remove());
      await settle();
      expect(await hostTabIndex()).toBeNull();

      await page.evaluate(() => {
        const outside = document.createElement('input');
        outside.id = 'outside-membership-radio-replacement';
        outside.type = 'radio';
        outside.name = 'entry-group';
        outside.setAttribute('form', 'external-radio-form-a');
        outside.checked = true;
        document.body.append(outside);
      });
      await settle();
      expect(await hostTabIndex()).toBe('0');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry eligibility for a recursively wrapped body relational selector', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const style = document.createElement('style');
        style.textContent =
          ':where(:is(body)):has(> .wrapped-body-entry-flag) #wrapped-body-entry button { visibility: hidden; }';
        const C = p.adapt(
          p.define({
            name: 'closeout-wrapped-body-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'wrapped-body-entry';
        host.innerHTML = '<button>Inside</button>';
        document.head.append(style);
        document.body.append(host);
      });
      const hostTabIndex = () =>
        page.locator('#wrapped-body-entry').evaluate((host) => host.getAttribute('tabindex'));
      expect(await hostTabIndex()).toBeNull();

      await page.evaluate(() => {
        const flag = document.createElement('span');
        flag.className = 'wrapped-body-entry-flag';
        document.body.append(flag);
      });
      await page.waitForFunction(
        () => document.querySelector('#wrapped-body-entry')?.getAttribute('tabindex') === '0'
      );
      expect(await hostTabIndex()).toBe('0');

      await page.locator('.wrapped-body-entry-flag').evaluate((flag) => flag.remove());
      await page.waitForFunction(
        () => !document.querySelector('#wrapped-body-entry')?.hasAttribute('tabindex')
      );
      expect(await hostTabIndex()).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry eligibility when only an external container ancestor resizes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const style = document.createElement('style');
        style.textContent = `
          #entry-query-layout { display: grid; grid-template-columns: auto minmax(0, 1fr); width: 600px; }
          #entry-query-container { container-type: inline-size; }
          @container (width < 300px) {
            #entry-query-button { visibility: hidden; }
          }
        `;
        const C = p.adapt(
          p.define({
            name: 'closeout-container-query-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const layout = document.createElement('div');
        layout.id = 'entry-query-layout';
        const spacer = document.createElement('div');
        spacer.id = 'entry-query-spacer';
        spacer.style.width = '100px';
        const container = document.createElement('div');
        container.id = 'entry-query-container';
        const host = new C();
        host.id = 'container-query-entry';
        host.innerHTML = '<button id="entry-query-button">Inside</button>';
        container.append(host);
        layout.append(spacer, container);
        document.head.append(style);
        document.body.append(layout);
      });
      const hostTabIndex = () =>
        page.locator('#container-query-entry').evaluate((host) => host.getAttribute('tabindex'));
      expect(await hostTabIndex()).toBeNull();

      // Only this sibling mutates. The entry subtree and its composed
      // ancestors receive no DOM/attribute change; the container ancestor's
      // ResizeObserver delivery owns the re-projection.
      await page.locator('#entry-query-spacer').evaluate((spacer: HTMLElement) => {
        spacer.style.width = '400px';
      });
      await page.waitForFunction(
        () => document.querySelector('#container-query-entry')?.getAttribute('tabindex') === '0'
      );
      expect(await hostTabIndex()).toBe('0');

      await page.locator('#entry-query-spacer').evaluate((spacer: HTMLElement) => {
        spacer.style.width = '100px';
      });
      await page.waitForFunction(
        () => !document.querySelector('#container-query-entry')?.hasAttribute('tabindex')
      );
      expect(await hostTabIndex()).toBeNull();
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('continues trapped traversal around deep focus in a negative-tabindex shadow host', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-negative-host-scope',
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
        scope.id = 'negative-host-scope';
        scope.innerHTML =
          '<button id="before-negative">Before</button><div id="negative-host" tabindex="-1"></div><button id="after-negative">After</button>';
        const host = scope.querySelector('#negative-host') as HTMLElement;
        host.attachShadow({ mode: 'open' }).innerHTML =
          '<button id="deep-negative-focus">Deep</button><svg><a id="deep-negative-focus-svg" href="#destination" tabindex="0"><text>Deep SVG</text></a></svg>';
        document.body.append(scope);
        scope.getExposes().activate();
      });
      const focusDeep = () =>
        page.evaluate(() => {
          document
            .querySelector('#negative-host-scope')!
            .querySelector('#negative-host')!
            .shadowRoot!.querySelector<HTMLElement>('#deep-negative-focus')!
            .focus();
        });
      const active = () =>
        page.evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el?.id ?? null;
        });

      await focusDeep();
      expect(await active()).toBe('deep-negative-focus');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('after-negative');

      await focusDeep();
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('before-negative');

      await page.evaluate(() => {
        (
          document
            .querySelector('#negative-host-scope')!
            .querySelector('#negative-host')!
            .shadowRoot!.querySelector('#deep-negative-focus-svg') as SVGElement
        ).focus();
      });
      expect(await active()).toBe('deep-negative-focus-svg');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('after-negative');

      await page.evaluate(() => {
        (
          document
            .querySelector('#negative-host-scope')!
            .querySelector('#negative-host')!
            .shadowRoot!.querySelector('#deep-negative-focus-svg') as SVGElement
        ).focus();
      });
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('before-negative');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('matches native scope-local tabindex order, descendant entry and trapped forward/reverse traversal', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate((artifact) => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-focus-scope',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              const entry = p.asFocusEntry();
              entry.configure({ strategy: 'descendant-first', fallback: 'self' });
              def.expose('activate', () => scope.activate());
              def.expose('deactivate', () => scope.deactivate());
              def.expose('enter', () => entry.focus());
              return (r: any) => r.slot();
            },
          }),
          { shadow: { mode: 'open', presentation: 'split', styleArtifact: artifact } }
        );
        const scope = new C();
        scope.id = 'scope';
        scope.innerHTML =
          '<div id="host"><button id="slotted" tabindex="3">S3</button><button id="slotted-first" tabindex="1">S1</button></div><button id="outer" tabindex="2">Outer</button><button id="last">Last</button>';
        scope.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML =
          '<slot></slot><button id="inner" tabindex="1">Inner</button>';
        document.body.append(scope);
      }, renderProtoShadowSplitStyleArtifact([]));
      const active = () =>
        page.evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el?.id;
        });
      const expected = ['outer', 'inner', 'slotted-first', 'slotted', 'last'];
      for (const index of [null, '1', '-1']) {
        await page.locator('#host').evaluate((el, index) => {
          if (index === null) el.removeAttribute('tabindex');
          else el.setAttribute('tabindex', index);
        }, index);
        const order =
          index === null
            ? expected
            : index === '1'
              ? ['host', 'inner', 'slotted-first', 'slotted', 'outer', 'last']
              : ['outer', 'last'];
        expect(
          await page.evaluate(() =>
            (window as any).Closeout.sample(document.getElementById('scope')).targets.map(
              (el: HTMLElement) => el.id
            )
          )
        ).toEqual(order);
        await page.locator(`#${order[0]}`).focus();
        for (const id of order.slice(1)) {
          await page.keyboard.press('Tab');
          expect(await active()).toBe(id);
        }
        for (const id of order.slice(0, -1).reverse()) {
          await page.keyboard.press('Shift+Tab');
          expect(await active()).toBe(id);
        }
      }
      await page.locator('#host').evaluate((el) => el.removeAttribute('tabindex'));
      await page.locator('#last').focus();
      await page.locator('#scope').evaluate((el: any) => el.getExposes().enter());
      expect(await active()).toBe('outer');
      await page.locator('#scope').evaluate((el: any) => el.getExposes().activate());
      for (const id of [...expected.slice(1), 'outer']) {
        await page.keyboard.press('Tab');
        expect(await active()).toBe(id);
      }
      for (const id of [...expected].reverse()) {
        await page.keyboard.press('Shift+Tab');
        expect(await active()).toBe(id);
      }
      for (const style of ['display:contents', 'visibility:hidden']) {
        await page.locator('#scope').evaluate((el: any) => el.getExposes().deactivate());
        await page.locator('#host').evaluate((el, style) => {
          el.setAttribute('tabindex', '1');
          el.setAttribute('style', style);
          el.shadowRoot!.querySelector('button')!.style.visibility = 'visible';
          for (const child of el.querySelectorAll('button')) child.style.visibility = 'visible';
        }, style);
        expect(
          await page.evaluate(() =>
            (window as any).Closeout.sample(document.getElementById('scope')).targets.map(
              (el: HTMLElement) => el.id
            )
          )
        ).toEqual(expected);
        await page.locator('#outer').focus();
        for (const id of expected.slice(1)) {
          await page.keyboard.press('Tab');
          expect(await active()).toBe(id);
        }
        for (const id of expected.slice(0, -1).reverse()) {
          await page.keyboard.press('Shift+Tab');
          expect(await active()).toBe(id);
        }
        await page.locator('#last').focus();
        await page.locator('#scope').evaluate((el: any) => el.getExposes().enter());
        expect(await active()).toBe('outer');
        await page.locator('#scope').evaluate((el: any) => el.getExposes().activate());
        for (const id of [...expected.slice(1), 'outer']) {
          await page.keyboard.press('Tab');
          expect(await active()).toBe(id);
        }
        for (const id of [...expected].reverse()) {
          await page.keyboard.press('Shift+Tab');
          expect(await active()).toBe(id);
        }
      }
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('keeps a projected self-entry container in trapped forward and reverse traversal', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-self-entry-scope',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              p.asFocusEntry().configure({ strategy: 'self', fallback: 'self' });
              def.expose('activate', () => scope.activate());
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const scope = new C();
        scope.id = 'self-entry-scope';
        scope.innerHTML = '<button id="self-entry-child">Child</button>';
        document.body.append(scope);
      });
      await page.waitForFunction(
        () => document.querySelector('#self-entry-scope')?.getAttribute('tabindex') === '0'
      );
      await page.locator('#self-entry-scope').evaluate((scope: any) => {
        scope.getExposes().activate();
        scope.focus();
      });
      const active = () =>
        page.evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el?.id;
        });
      expect(await active()).toBe('self-entry-scope');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('self-entry-child');
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('self-entry-scope');
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('self-entry-child');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('self-entry-scope');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('keeps a logical portal branch in trapped forward and reverse traversal', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-portaled-focus-scope',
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
        scope.id = 'portaled-focus-scope';
        scope.innerHTML =
          '<button id="portal-before">Before</button><section id="portal-branch"><button id="portal-target">Portaled</button><span id="portal-shadow-host"></span></section><button id="portal-after">After</button>';
        const shadowTarget = document.createElement('button');
        shadowTarget.id = 'portal-shadow-target';
        shadowTarget.textContent = 'Portaled shadow';
        scope
          .querySelector('#portal-shadow-host')!
          .attachShadow({ mode: 'open' })
          .append(shadowTarget);
        document.body.append(scope);
        const portal = p.createPortal();
        portal.mount(scope.querySelector('#portal-branch'));
        (scope as any)._testPortal = portal;
        scope.getExposes().activate();
      });
      expect(
        await page.evaluate(() =>
          (window as any).Closeout.sample(
            document.getElementById('portaled-focus-scope')
          ).targets.map((el: HTMLElement) => el.id)
        )
      ).toEqual(['portal-before', 'portal-target', 'portal-shadow-target', 'portal-after']);
      const active = () =>
        page.evaluate(() => {
          let el = document.activeElement;
          while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
          return el?.id;
        });

      await page.locator('#portal-before').focus();
      await page.keyboard.press('Tab');
      expect(await active()).toBe('portal-target');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('portal-shadow-target');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('portal-after');
      await page.keyboard.press('Tab');
      expect(await active()).toBe('portal-before');
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('portal-after');
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('portal-shadow-target');

      await page.locator('body').evaluate((body: HTMLElement) => {
        body.tabIndex = -1;
        body.focus();
      });
      await page.keyboard.press('Tab');
      expect(await active()).toBe('portal-after');

      await page
        .locator('#portal-shadow-host')
        .evaluate((host) => (host.shadowRoot!.querySelector('button') as HTMLElement).focus());
      await page.locator('body').evaluate((body: HTMLElement) => body.focus());
      await page.keyboard.press('Shift+Tab');
      expect(await active()).toBe('portal-target');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry when a body-mounted portal target changes eligibility', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-portaled-entry-projection',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.id = 'portaled-entry-projection';
        const branch = document.createElement('section');
        const button = document.createElement('button');
        button.textContent = 'Portaled entry target';
        branch.append(button);
        host.append(branch);
        document.body.append(host);
        await new Promise<void>((resolve) => queueMicrotask(resolve));

        const portal = p.createPortal();
        portal.mount(branch);
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const initial = host.getAttribute('tabindex');
        button.disabled = true;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const disabled = host.getAttribute('tabindex');
        button.disabled = false;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const restored = host.getAttribute('tabindex');
        portal.unmount(branch);
        return { initial, disabled, restored };
      });
      expect(result).toEqual({ initial: null, disabled: '0', restored: null });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects a descendant entry when its registered portal destination changes selector state', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content:
          '.unused:has(.flag), .destination[data-mode] .portal-root > .row:nth-child(1 of .row) button { visibility: hidden; }',
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-portaled-entry-destination',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        const destination = document.createElement('div');
        destination.className = 'destination';
        const branch = document.createElement('section');
        branch.className = 'portal-root';
        branch.innerHTML = '<div class="row"><button>Inside</button></div>';
        const button = branch.querySelector('button')!;
        host.append(branch);
        document.body.append(host, destination);
        const release = p.registerWebPortalDestination(document.body, destination);
        const portal = p.createPortal();
        const snapshot = async () => {
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
          return {
            visibility: getComputedStyle(button).visibility,
            tabIndex: host.getAttribute('tabindex'),
          };
        };
        try {
          portal.mount(branch);
          const mounted = branch.parentElement === destination;
          const initial = await snapshot();
          destination.setAttribute('data-mode', '');
          const hidden = await snapshot();
          destination.removeAttribute('data-mode');
          const restored = await snapshot();
          return { mounted, initial, hidden, restored };
        } finally {
          portal.unmount(branch);
          release();
        }
      });
      expect(result).toEqual({
        mounted: true,
        initial: { visibility: 'visible', tabIndex: null },
        hidden: { visibility: 'hidden', tabIndex: '0' },
        restored: { visibility: 'visible', tabIndex: null },
      });
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry after a filtered peer CustomStateSet mutation', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content:
          '.state-entry:not(:has(.flag)):nth-child(1 of :state(eligible), .state-entry) button { visibility: hidden; }',
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        class StatePeer extends HTMLElement {
          readonly states = this.attachInternals().states;
        }
        customElements.define('closeout-filtered-state-peer', StatePeer);
        const peer = new StatePeer();
        peer.className = 'state-peer';
        peer.hidden = true;
        const reference = new StatePeer();
        const native = {
          add: reference.states.add,
          delete: reference.states.delete,
          clear: reference.states.clear,
        };
        const describeReturn = (value: unknown, receiver: object) => ({
          type: typeof value,
          receiver: value === receiver,
          boolean: typeof value === 'boolean' ? value : null,
        });
        const captureError = (call: () => unknown) => {
          try {
            call();
            return null;
          } catch (error) {
            if (!(error instanceof Error)) throw error;
            return { name: error.name, message: error.message };
          }
        };
        const nativeReturns = {
          add: describeReturn(native.add.call(reference.states, 'eligible'), reference.states),
          delete: describeReturn(
            native.delete.call(reference.states, 'eligible'),
            reference.states
          ),
          clear: describeReturn(native.clear.call(reference.states), reference.states),
        };
        const nativeErrors = {
          addBrand: captureError(() => Reflect.apply(native.add, {}, ['eligible'])),
          deleteBrand: captureError(() => Reflect.apply(native.delete, {}, ['eligible'])),
          clearBrand: captureError(() => Reflect.apply(native.clear, {}, [])),
          addSymbol: captureError(() =>
            Reflect.apply(native.add, reference.states, [Symbol('state')])
          ),
        };
        const C = p.adapt(
          p.define({
            name: 'closeout-filtered-state-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        host.className = 'state-entry';
        const button = document.createElement('button');
        button.textContent = 'Inside';
        host.append(button);
        document.body.append(peer, host);
        // Observe native style and observer delivery across two real rendering frames.
        const settle = async () => {
          const frame = Promise.withResolvers<void>();
          requestAnimationFrame(() => requestAnimationFrame(() => frame.resolve()));
          await frame.promise;
        };
        const snapshot = async () => {
          await settle();
          return {
            peerState: peer.matches('.state-peer:state(eligible)'),
            visibility: getComputedStyle(button).visibility,
            tabIndex: host.getAttribute('tabindex'),
          };
        };
        const initial = await snapshot();
        const observedErrors = {
          addBrand: captureError(() => Reflect.apply(peer.states.add, {}, ['eligible'])),
          deleteBrand: captureError(() => Reflect.apply(peer.states.delete, {}, ['eligible'])),
          clearBrand: captureError(() => Reflect.apply(peer.states.clear, {}, [])),
          addSymbol: captureError(() =>
            Reflect.apply(peer.states.add, peer.states, [Symbol('state')])
          ),
        };
        let coercions = 0;
        const stateName = {
          toString() {
            coercions += 1;
            return 'eligible';
          },
        };
        const addReturn = describeReturn(
          Reflect.apply(peer.states.add, peer.states, [stateName]),
          peer.states
        );
        const added = await snapshot();
        peer.states.add('eligible');
        const repeatedAdd = await snapshot();
        const deleteReturn = describeReturn(peer.states.delete('eligible'), peer.states);
        const deleted = await snapshot();
        const missingDelete = peer.states.delete('eligible');
        peer.states.add('eligible');
        const beforeClear = await snapshot();
        const clearReturn = describeReturn(peer.states.clear(), peer.states);
        const cleared = await snapshot();
        peer.states.clear();
        await settle();
        host.remove();
        await settle();
        const detachedHTML = host.outerHTML;
        peer.states.add('eligible');
        await settle();
        return {
          samples: [initial, added, repeatedAdd, deleted, beforeClear, cleared],
          nativeReturns,
          observedReturns: { add: addReturn, delete: deleteReturn, clear: clearReturn },
          nativeErrors,
          observedErrors,
          coercions,
          missingDelete,
          detachedStable: host.outerHTML === detachedHTML,
        };
      });
      expect(
        result.samples.map(({ peerState, visibility }) => ({ peerState, visibility }))
      ).toEqual([
        { peerState: false, visibility: 'hidden' },
        { peerState: true, visibility: 'visible' },
        { peerState: true, visibility: 'visible' },
        { peerState: false, visibility: 'hidden' },
        { peerState: true, visibility: 'visible' },
        { peerState: false, visibility: 'hidden' },
      ]);
      expect(result.observedReturns).toEqual(result.nativeReturns);
      expect(result.observedErrors).toEqual(result.nativeErrors);
      expect(result.coercions).toBe(1);
      expect(result.missingDelete).toBe(false);
      expect(result.detachedStable).toBe(true);
      expect(result.samples.map(({ tabIndex }) => tabIndex)).toEqual([
        '0',
        null,
        null,
        '0',
        null,
        '0',
      ]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry when an unfiltered registered portal projection changes position', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      await page.addStyleTag({
        content: '.unused:has(.flag), .portal-root:first-child button { visibility: hidden; }',
      });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-unfiltered-portal-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        const destination = document.createElement('div');
        const branch = document.createElement('section');
        branch.className = 'portal-root';
        const button = document.createElement('button');
        button.textContent = 'Inside';
        branch.append(button);
        host.append(branch);
        document.body.append(host, destination);
        const release = p.registerWebPortalDestination(document.body, destination);
        const portal = p.createPortal();
        const peer = document.createElement('span');
        peer.hidden = true;
        const snapshot = async () => {
          const frame = Promise.withResolvers<void>();
          requestAnimationFrame(() => requestAnimationFrame(() => frame.resolve()));
          await frame.promise;
          return {
            visibility: getComputedStyle(button).visibility,
            tabIndex: host.getAttribute('tabindex'),
          };
        };
        try {
          portal.mount(branch);
          const mounted = branch.parentElement === destination;
          const initial = await snapshot();
          destination.prepend(peer);
          const prepended = await snapshot();
          peer.remove();
          const removed = await snapshot();
          destination.prepend(peer);
          const reinserted = await snapshot();
          return {
            mounted,
            samePeer: destination.firstElementChild === peer && peer.nextElementSibling === branch,
            samples: [initial, prepended, removed, reinserted],
          };
        } finally {
          portal.unmount(branch);
          release();
        }
      });
      expect(result.mounted).toBe(true);
      expect(result.samePeer).toBe(true);
      expect(result.samples.map(({ visibility }) => visibility)).toEqual([
        'hidden',
        'visible',
        'hidden',
        'visible',
      ]);
      expect(result.samples.map(({ tabIndex }) => tabIndex)).toEqual(['0', null, '0', null]);
    } finally {
      await page.close();
    }
  });

  it('reprojects descendant entry from styles in its registered portal destination ShadowRoot', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const carrier = document.createElement('div');
        const shadow = carrier.attachShadow({ mode: 'open' });
        const destination = document.createElement('div');
        destination.className = 'destination';
        shadow.append(destination);
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          '.unused:has(.flag), .destination[data-mode] .portal-root > .row:nth-child(1 of .row) button { visibility: hidden; }'
        );
        shadow.adoptedStyleSheets = [sheet];
        const C = p.adapt(
          p.define({
            name: 'closeout-shadow-destination-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const host = new C();
        const branch = document.createElement('section');
        branch.className = 'portal-root';
        branch.innerHTML = '<div class="row"><button>Inside</button></div>';
        const button = branch.querySelector('button')!;
        host.append(branch);
        document.body.append(host, carrier);
        const release = p.registerWebPortalDestination(document.body, destination);
        const portal = p.createPortal();
        const snapshot = async () => {
          const frame = Promise.withResolvers<void>();
          requestAnimationFrame(() => requestAnimationFrame(() => frame.resolve()));
          await frame.promise;
          return {
            visibility: getComputedStyle(button).visibility,
            tabIndex: host.getAttribute('tabindex'),
          };
        };
        try {
          portal.mount(branch);
          const mounted = branch.parentElement === destination;
          const destinationRoot = branch.getRootNode() === shadow;
          const initial = await snapshot();
          destination.setAttribute('data-mode', '');
          const hidden = await snapshot();
          destination.removeAttribute('data-mode');
          const restored = await snapshot();
          return { mounted, destinationRoot, samples: [initial, hidden, restored] };
        } finally {
          portal.unmount(branch);
          release();
        }
      });
      expect(result.mounted).toBe(true);
      expect(result.destinationRoot).toBe(true);
      expect(result.samples.map(({ visibility }) => visibility)).toEqual([
        'visible',
        'hidden',
        'visible',
      ]);
      expect(result.samples.map(({ tabIndex }) => tabIndex)).toEqual([null, '0', null]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry after motion completes on an external composed ancestor', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-external-motion-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent =
          '.wrapper { visibility: visible; transition: visibility 80ms linear; } .wrapper.hidden { visibility: hidden; }';
        const wrapper = document.createElement('div');
        wrapper.className = 'wrapper';
        const slot = document.createElement('slot');
        wrapper.append(slot);
        root.append(style, wrapper);
        const host = new C();
        host.id = 'external-motion-entry';
        host.innerHTML = '<button>Inside</button>';
        carrier.append(host);
        document.body.append(carrier);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );
        const initial = host.getAttribute('tabindex');
        let endpoints = 0;
        const ended = new Promise<void>((resolve) => {
          wrapper.addEventListener(
            'transitionend',
            () => {
              endpoints += 1;
              resolve();
            },
            { once: true }
          );
        });
        wrapper.classList.add('hidden');
        await ended;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        return {
          initial,
          endpoints,
          visibility: getComputedStyle(wrapper).visibility,
          fallback: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({
        initial: null,
        endpoints: 1,
        visibility: 'hidden',
        fallback: '0',
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry when an arbitrary author attribute changes external CSS eligibility', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-external-author-attribute-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: true }
        );
        const style = document.createElement('style');
        style.textContent = `.external-author-state[data-state='closed'] button { visibility: hidden; }`;
        const wrapper = document.createElement('div');
        wrapper.className = 'external-author-state';
        const host = new C();
        host.id = 'external-author-attribute-entry';
        host.innerHTML = '<button id="external-author-attribute-button">Target</button>';
        wrapper.append(host);
        document.head.append(style);
        document.body.append(wrapper);
      });
      const host = page.locator('#external-author-attribute-entry');
      const wrapper = page.locator('.external-author-state');
      expect(await host.getAttribute('tabindex')).toBe(null);

      await wrapper.evaluate((element) => element.setAttribute('data-state', 'closed'));
      await page.waitForFunction(
        () =>
          document.querySelector('#external-author-attribute-entry')?.getAttribute('tabindex') ===
          '0'
      );
      expect(
        await page
          .locator('#external-author-attribute-button')
          .evaluate((target) => getComputedStyle(target).visibility)
      ).toBe('hidden');

      await wrapper.evaluate((element) => element.setAttribute('data-state', 'open'));
      await page.waitForFunction(
        () => !document.querySelector('#external-author-attribute-entry')?.hasAttribute('tabindex')
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects zero-size entry descendants after direct CSSOM eligibility assignments', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-cssom-assignment-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent =
          '#cssom-zero-button { position: absolute; width: 0; height: 0; padding: 0; border: 0; }';
        document.head.append(style);
        const rule = style.sheet!.cssRules[0] as CSSStyleRule;
        const host = new C();
        host.id = 'cssom-assignment-entry';
        host.innerHTML = '<button id="cssom-zero-button">Zero</button>';
        document.body.append(host);
        const settle = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
        await settle();
        const initial = host.getAttribute('tabindex');
        rule.style.display = 'none';
        await settle();
        const displayHidden = host.getAttribute('tabindex');
        rule.style.display = '';
        await settle();
        const displayRestored = host.getAttribute('tabindex');
        rule.style.contentVisibility = 'hidden';
        await settle();
        const contentHidden = host.getAttribute('tabindex');
        rule.style.contentVisibility = '';
        await settle();
        return {
          initial,
          displayHidden,
          displayRestored,
          contentHidden,
          contentRestored: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({
        initial: null,
        displayHidden: '0',
        displayRestored: null,
        contentHidden: '0',
        contentRestored: null,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback after selector-only checked state changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-checked-selector-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent = '#checked-selector-entry input:checked + button { visibility: hidden }';
        const host = new C();
        host.id = 'checked-selector-entry';
        host.innerHTML =
          '<input id="checked-selector-toggle" type="checkbox" tabindex="-1"><button id="checked-selector-target">Target</button>';
        document.head.append(style);
        document.body.append(host);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const initial = host.getAttribute('tabindex');
        (host.querySelector('#checked-selector-toggle') as HTMLInputElement).checked = true;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        return {
          initial,
          visibility: getComputedStyle(host.querySelector('#checked-selector-target')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({ initial: null, visibility: 'hidden', fallback: '0' });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback after custom validity changes selector state', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-validity-selector-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent =
          '#validity-selector-entry input:invalid + button { visibility: hidden }';
        const host = new C();
        host.id = 'validity-selector-entry';
        host.innerHTML = '<input tabindex="-1"><button>Target</button>';
        document.head.append(style);
        document.body.append(host);
        const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
        await settle();
        const input = host.querySelector('input')!;
        const button = host.querySelector('button')!;
        const initial = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        input.setCustomValidity('invalid');
        await settle();
        const invalid = {
          visibility: getComputedStyle(button).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        input.setCustomValidity('');
        await settle();
        return {
          initial,
          invalid,
          restored: {
            visibility: getComputedStyle(button).visibility,
            fallback: host.getAttribute('tabindex'),
          },
        };
      });
      expect(result).toEqual({
        initial: { visibility: 'visible', fallback: null },
        invalid: { visibility: 'hidden', fallback: '0' },
        restored: { visibility: 'visible', fallback: null },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('resamples external sibling focus-visible before native Tab traversal', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-focus-visible-sibling-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent =
          '#focus-visible-flag:focus-visible ~ #focus-visible-entry button { visibility: hidden; }';
        const flag = document.createElement('button');
        flag.id = 'focus-visible-flag';
        flag.textContent = 'Flag';
        const host = new C();
        host.id = 'focus-visible-entry';
        host.innerHTML = '<button>Delegated target</button>';
        const after = document.createElement('button');
        after.id = 'focus-visible-after';
        after.textContent = 'After';
        document.head.append(style);
        document.body.append(flag, host, after);
      });
      await page.locator('#focus-visible-flag').click();
      expect(
        await page.locator('#focus-visible-entry').evaluate((host) => ({
          fallback: host.getAttribute('tabindex'),
          visibility: getComputedStyle(host.querySelector('button')!).visibility,
        }))
      ).toEqual({ fallback: null, visibility: 'visible' });

      await page.keyboard.press('Tab');
      const result = await page.evaluate(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve));
        return {
          active: document.activeElement?.id,
          fallback: document.querySelector('#focus-visible-entry')?.getAttribute('tabindex'),
          afterFocused: document.activeElement?.id === 'focus-visible-after',
        };
      });
      expect(result).toEqual({
        active: 'focus-visible-entry',
        fallback: '0',
        afterFocused: false,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback after native input stepping crosses range boundaries', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-step-selector-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent =
          '.step-selector-entry input:out-of-range + button { visibility: hidden }';
        document.head.append(style);
        const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
        const observations = [];
        for (const [method, initial] of [
          ['stepUp', -1],
          ['stepDown', 11],
        ] as const) {
          const host = new C();
          host.className = 'step-selector-entry';
          host.innerHTML = `<input type="number" min="0" max="10" step="1" value="${initial}" tabindex="-1"><button>Target</button>`;
          document.body.append(host);
          await settle();
          const input = host.querySelector('input')!;
          const button = host.querySelector('button')!;
          const before = {
            outOfRange: input.validity.rangeOverflow || input.validity.rangeUnderflow,
            visibility: getComputedStyle(button).visibility,
            fallback: host.getAttribute('tabindex'),
          };
          input[method]();
          await settle();
          observations.push({
            method,
            before,
            after: {
              value: input.valueAsNumber,
              outOfRange: input.validity.rangeOverflow || input.validity.rangeUnderflow,
              visibility: getComputedStyle(button).visibility,
              fallback: host.getAttribute('tabindex'),
            },
          });
          host.remove();
        }
        style.remove();
        return observations;
      });
      expect(result).toEqual([
        {
          method: 'stepUp',
          before: { outOfRange: true, visibility: 'hidden', fallback: '0' },
          after: { value: 0, outOfRange: false, visibility: 'visible', fallback: null },
        },
        {
          method: 'stepDown',
          before: { outOfRange: true, visibility: 'hidden', fallback: '0' },
          after: { value: 10, outOfRange: false, visibility: 'visible', fallback: null },
        },
      ]);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it.each(['input', 'textarea'] as const)(
    'reprojects entry fallback after direct %s value changes selector state',
    async (tag) => {
      const page = await harness.browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: harness.script });
        const result = await page.evaluate(async (controlTag) => {
          const p = (window as any).Closeout;
          const C = p.adapt(
            p.define({
              name: `closeout-${controlTag}-value-selector-entry`,
              setup() {
                p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
                return (r: any) => r.slot();
              },
            }),
            { shadow: false }
          );
          const id = `${controlTag}-value-selector-entry`;
          const style = document.createElement('style');
          style.textContent = `#${id} ${controlTag}:placeholder-shown + button { visibility: hidden }`;
          const host = new C();
          host.id = id;
          host.innerHTML =
            controlTag === 'input'
              ? '<input placeholder="Hint" tabindex="-1"><button>Target</button>'
              : '<textarea placeholder="Hint" tabindex="-1"></textarea><button>Target</button>';
          document.head.append(style);
          document.body.append(host);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const control = host.querySelector(controlTag) as HTMLInputElement | HTMLTextAreaElement;
          const button = host.querySelector('button')!;
          const initial = {
            visibility: getComputedStyle(button).visibility,
            fallback: host.getAttribute('tabindex'),
          };
          control.value = 'ready';
          await new Promise<void>((resolve) => queueMicrotask(resolve));
          const filled = {
            visibility: getComputedStyle(button).visibility,
            fallback: host.getAttribute('tabindex'),
          };
          control.value = '';
          await new Promise<void>((resolve) => queueMicrotask(resolve));
          return {
            initial,
            filled,
            empty: {
              visibility: getComputedStyle(button).visibility,
              fallback: host.getAttribute('tabindex'),
            },
          };
        }, tag);
        expect(result).toEqual({
          initial: { visibility: 'hidden', fallback: '0' },
          filled: { visibility: 'visible', fallback: null },
          empty: { visibility: 'hidden', fallback: '0' },
        });
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    }
  );

  it('reprojects a slotted entry when an external ShadowRoot stylesheet finishes loading', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let requestStarted!: () => void;
    let releaseResponse!: () => void;
    const started = new Promise<void>((resolve) => (requestStarted = resolve));
    const released = new Promise<void>((resolve) => (releaseResponse = resolve));
    await page.route('**/external-entry.css', async (route) => {
      requestStarted();
      await released;
      await route.fulfill({
        contentType: 'text/css',
        body: '::slotted(#external-shadow-link-entry) { visibility: hidden; }',
      });
    });
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-external-shadow-link-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://proto-ui.test/external-entry.css';
        const slot = document.createElement('slot');
        root.append(link, slot);
        const host = new C();
        host.id = 'external-shadow-link-entry';
        host.innerHTML = '<button>Target</button>';
        carrier.append(host);
        (window as any).__externalEntrySheetLoaded = new Promise<void>((resolve, reject) => {
          link.addEventListener('load', () => resolve(), { once: true });
          link.addEventListener('error', () => reject(new Error('stylesheet failed')), {
            once: true,
          });
        });
        document.body.append(carrier);
      });
      await started;
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      );
      expect(await page.locator('#external-shadow-link-entry').getAttribute('tabindex')).toBe(null);
      releaseResponse();
      const result = await page.evaluate(async () => {
        await (window as any).__externalEntrySheetLoaded;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const host = document.querySelector<HTMLElement>('#external-shadow-link-entry')!;
        return {
          visibility: getComputedStyle(host.querySelector('button')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({ visibility: 'hidden', fallback: '0' });
      expect(errors).toEqual([]);
    } finally {
      releaseResponse();
      await page.close();
    }
  });

  it('reprojects entry fallback across selector-only hover state changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-hover-selector-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent = '#hover-selector-entry:hover button { visibility: hidden }';
        const host = new C();
        host.id = 'hover-selector-entry';
        host.innerHTML = '<button id="hover-selector-target">Target</button>';
        document.head.append(style);
        document.body.append(host);
      });
      expect(await page.locator('#hover-selector-entry').getAttribute('tabindex')).toBe(null);
      await page.locator('#hover-selector-entry').hover();
      await page.waitForFunction(
        () => document.querySelector('#hover-selector-entry')?.getAttribute('tabindex') === '0'
      );
      expect(
        await page
          .locator('#hover-selector-target')
          .evaluate((target) => getComputedStyle(target).visibility)
      ).toBe('hidden');
      await page.mouse.move(0, 0);
      await page.waitForFunction(
        () => !document.querySelector('#hover-selector-entry')?.hasAttribute('tabindex')
      );
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback across focus-driven selector state changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-focus-selector-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent =
          '#focus-switch:focus + #focus-selector-entry button { visibility: hidden }';
        const input = document.createElement('input');
        input.id = 'focus-switch';
        const host = new C();
        host.id = 'focus-selector-entry';
        host.innerHTML = '<button>Target</button>';
        document.head.append(style);
        document.body.append(input, host);
        const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
        await settle();
        const initial = host.getAttribute('tabindex');
        input.focus();
        await settle();
        const focused = {
          visibility: getComputedStyle(host.querySelector('button')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        input.blur();
        await settle();
        return { initial, focused, restored: host.getAttribute('tabindex') };
      });
      expect(result).toEqual({
        initial: null,
        focused: { visibility: 'hidden', fallback: '0' },
        restored: null,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback after CSS rule selector and media changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-css-rule-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent = `
          #selector-no-match button { visibility: hidden }
          @media (max-width: 1px) { #css-rule-entry button { visibility: hidden } }
        `;
        const host = new C();
        host.id = 'css-rule-entry';
        host.innerHTML = '<button>Target</button>';
        document.head.append(style);
        document.body.append(host);
        const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
        await settle();
        const initial = host.getAttribute('tabindex');
        const selectorRule = style.sheet!.cssRules[0] as CSSStyleRule;
        selectorRule.selectorText = '#css-rule-entry button';
        await settle();
        const selectorChanged = host.getAttribute('tabindex');
        selectorRule.selectorText = '#selector-no-match button';
        await settle();
        const selectorRestored = host.getAttribute('tabindex');
        const mediaRule = style.sheet!.cssRules[1] as CSSMediaRule;
        mediaRule.media.appendMedium('all');
        await settle();
        const mediaChanged = host.getAttribute('tabindex');
        mediaRule.media.deleteMedium('all');
        await settle();
        return {
          initial,
          selectorChanged,
          selectorRestored,
          mediaChanged,
          mediaRestoredVisibility: getComputedStyle(host.querySelector('button')!).visibility,
          mediaRestored: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({
        initial: null,
        selectorChanged: '0',
        selectorRestored: null,
        mediaChanged: '0',
        mediaRestoredVisibility: 'visible',
        mediaRestored: null,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback after nested Shadow style Text mutations', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-shadow-style-text-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const host = new C();
        const carrier = document.createElement('div');
        const root = carrier.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        const text = document.createTextNode('button { visibility: hidden; }');
        style.append(text);
        root.append(style, document.createElement('button'));
        host.append(carrier);
        document.body.append(host);
        const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
        await settle();
        const initial = host.getAttribute('tabindex');
        text.data = 'button { visibility: visible; }';
        await settle();
        const visible = host.getAttribute('tabindex');
        text.nodeValue = 'button { visibility: hidden; }';
        await settle();
        return { initial, visible, hiddenAgain: host.getAttribute('tabindex') };
      });
      expect(result).toEqual({ initial: '0', visible: null, hiddenAgain: '0' });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback after CSSStyleSheet disabled state changes', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-disabled-sheet-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.textContent = '#disabled-sheet-entry button { visibility: hidden }';
        const host = new C();
        host.id = 'disabled-sheet-entry';
        host.innerHTML = '<button id="disabled-sheet-target">Target</button>';
        document.head.append(style);
        document.body.append(host);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const initial = host.getAttribute('tabindex');
        (style.sheet as CSSStyleSheet).disabled = true;
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        return {
          initial,
          visibility: getComputedStyle(host.querySelector('#disabled-sheet-target')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
      });
      expect(result).toEqual({ initial: '0', visibility: 'visible', fallback: null });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('reprojects entry fallback when style type changes eligibility', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-style-type-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const style = document.createElement('style');
        style.type = 'text/plain';
        style.textContent = '#style-type-entry button { visibility: hidden }';
        const host = new C();
        host.id = 'style-type-entry';
        host.innerHTML = '<button id="style-type-target">Target</button>';
        document.head.append(style);
        document.body.append(host);
        const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await settle();
        const initial = {
          visibility: getComputedStyle(host.querySelector('#style-type-target')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        style.type = 'text/css';
        await settle();
        const enabled = {
          visibility: getComputedStyle(host.querySelector('#style-type-target')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        style.type = 'text/plain';
        await settle();
        return {
          initial,
          enabled,
          disabledAgain: {
            visibility: getComputedStyle(host.querySelector('#style-type-target')!).visibility,
            fallback: host.getAttribute('tabindex'),
          },
        };
      });
      expect(result).toEqual({
        initial: { visibility: 'visible', fallback: null },
        enabled: { visibility: 'hidden', fallback: '0' },
        disabledAgain: { visibility: 'visible', fallback: null },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('rebinds target-selector invalidation after document adoption and tears it down', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-target-adoption-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const host = new C();
        host.id = 'target-adoption-entry';
        host.innerHTML = '<button id="target-adoption-button">Target</button>';
        document.body.append(host);
        const frame = document.createElement('iframe');
        frame.srcdoc =
          '<!doctype html><style>#target-adoption-entry:target button { visibility: hidden }</style><body></body>';
        document.body.append(frame);
        await new Promise<void>((resolve) =>
          frame.addEventListener('load', () => resolve(), { once: true })
        );
        const frameWindow = frame.contentWindow!;
        const frameDocument = frame.contentDocument!;
        frameDocument.adoptNode(host);
        frameDocument.body.append(host);
        const settle = () =>
          new Promise<void>((resolve) => frameWindow.requestAnimationFrame(() => resolve()));
        await settle();
        const initial = {
          visibility: frameWindow.getComputedStyle(host.querySelector('button')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        const changed = new Promise<void>((resolve) =>
          frameWindow.addEventListener('hashchange', () => resolve(), { once: true })
        );
        frameWindow.location.hash = 'target-adoption-entry';
        await changed;
        await settle();
        const targeted = {
          visibility: frameWindow.getComputedStyle(host.querySelector('button')!).visibility,
          fallback: host.getAttribute('tabindex'),
        };
        host.remove();
        await Promise.resolve();
        let writesAfterTeardown = 0;
        const setAttribute = host.setAttribute;
        const removeAttribute = host.removeAttribute;
        host.setAttribute = function (...args: Parameters<HTMLElement['setAttribute']>) {
          writesAfterTeardown += 1;
          return setAttribute.apply(this, args);
        };
        host.removeAttribute = function (...args: Parameters<HTMLElement['removeAttribute']>) {
          writesAfterTeardown += 1;
          return removeAttribute.apply(this, args);
        };
        const cleared = new Promise<void>((resolve) =>
          frameWindow.addEventListener('hashchange', () => resolve(), { once: true })
        );
        frameWindow.location.hash = '';
        await cleared;
        await settle();
        return { initial, targeted, writesAfterTeardown };
      });
      expect(result).toEqual({
        initial: { visibility: 'visible', fallback: null },
        targeted: { visibility: 'hidden', fallback: '0' },
        writesAfterTeardown: 0,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('does not hand trapped traversal to an iframe browsing context', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      await page.evaluate(() => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-iframe-scope',
            setup(def: any) {
              const scope = p.asFocusScope();
              scope.configure({ trap: true, loop: true, entry: 'manual' });
              def.expose('activate', () => scope.activate());
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const host = new C();
        host.id = 'iframe-scope';
        host.innerHTML =
          '<button id="iframe-before">Before</button><iframe id="unmanaged-frame" srcdoc="<button id=inside>Inside</button>"></iframe><button id="iframe-after">After</button>';
        document.body.append(host);
        (host as any).getExposes().activate();
        (host.querySelector('#iframe-before') as HTMLElement).focus();
      });
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('iframe-after');
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('matches native image-map entry eligibility for selected srcset sources', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const valid =
        'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      await page.evaluate((source) => {
        const p = (window as any).Closeout;
        const C = p.adapt(
          p.define({
            name: 'closeout-srcset-map-entry',
            setup() {
              p.asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const before = document.createElement('button');
        before.id = 'srcset-before';
        const host = new C();
        host.id = 'srcset-map-entry';
        host.innerHTML =
          '<map name="srcset-entry-map" style="display:block"><area id="srcset-area" href="#destination" shape="rect" coords="0,0,1,1" tabindex="0" style="display:block"></map>';
        const image = document.createElement('img');
        image.id = 'srcset-image';
        image.useMap = '#srcset-entry-map';
        image.srcset = `${source} 1x`;
        document.body.append(before, host, image);
      }, valid);
      await page.waitForFunction(() => {
        const image = document.querySelector('#srcset-image') as HTMLImageElement;
        return image.complete && image.naturalWidth === 1 && !!image.currentSrc;
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      const initial = await page.evaluate(() => {
        const host = document.querySelector('#srcset-map-entry')!;
        const image = document.querySelector('#srcset-image') as HTMLImageElement;
        (document.querySelector('#srcset-before') as HTMLElement).focus();
        return {
          fallback: host.getAttribute('tabindex'),
          src: image.getAttribute('src'),
          currentSrc: !!image.currentSrc,
          naturalWidth: image.naturalWidth,
        };
      });
      await page.keyboard.press('Tab');
      const initialActive = await page.evaluate(() => (document.activeElement as HTMLElement)?.id);

      await page.evaluate(() => {
        (document.querySelector('#srcset-image') as HTMLImageElement).srcset =
          'data:image/gif;base64,broken 1x';
      });
      await page.waitForFunction(() => {
        const image = document.querySelector('#srcset-image') as HTMLImageElement;
        return image.complete && image.naturalWidth === 0;
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      const failed = await page.locator('#srcset-map-entry').getAttribute('tabindex');

      await page.evaluate((source) => {
        (document.querySelector('#srcset-image') as HTMLImageElement).srcset = `${source} 1x`;
      }, valid);
      await page.waitForFunction(() => {
        const image = document.querySelector('#srcset-image') as HTMLImageElement;
        return image.complete && image.naturalWidth === 1 && !!image.currentSrc;
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      const restored = await page.evaluate(() => {
        (document.querySelector('#srcset-before') as HTMLElement).focus();
        return document.querySelector('#srcset-map-entry')!.getAttribute('tabindex');
      });
      await page.keyboard.press('Tab');
      const restoredActive = await page.evaluate(() => (document.activeElement as HTMLElement)?.id);

      await page.evaluate(() => {
        (document.querySelector('#srcset-image') as HTMLImageElement).removeAttribute('srcset');
      });
      await page.waitForFunction(
        () => !(document.querySelector('#srcset-image') as HTMLImageElement).currentSrc
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      const removed = await page.locator('#srcset-map-entry').getAttribute('tabindex');
      expect({ initial, initialActive, failed, restored, restoredActive, removed }).toEqual({
        initial: { fallback: null, src: null, currentSrc: true, naturalWidth: 1 },
        initialActive: 'srcset-area',
        failed: '0',
        restored: null,
        restoredActive: 'srcset-area',
        removed: '0',
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
