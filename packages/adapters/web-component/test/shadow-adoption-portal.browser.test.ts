// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { useShadowBrowserHarness } from './helpers/shadow-browser-harness';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';

const harness = useShadowBrowserHarness();

describe('Shadow adoption, reconnect, and portal native boundaries', () => {
  it('binds a default Shadow environment to the host document and window', async () => {
    const page = await harness.browser.newPage();
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        document.documentElement.dataset.theme = 'light';
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const foreignWindow = frame.contentWindow!;
        foreignDocument.documentElement.removeAttribute('data-theme');
        foreignDocument.documentElement.className = '';

        let matches = true;
        const listeners = new Set<() => void>();
        Object.defineProperty(foreignWindow, 'matchMedia', {
          configurable: true,
          value: () => ({
            get matches() {
              return matches;
            },
            addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
            removeEventListener: (_type: string, listener: () => void) =>
              listeners.delete(listener),
          }),
        });
        const host = foreignDocument.createElement('x-shadow-foreign-environment');
        foreignDocument.body.append(host);
        const owner = p.createEnvironment(host);
        const initial = {
          scheme: owner.colorScheme,
          marker: host.getAttribute('data-pui-color-scheme'),
        };

        matches = false;
        for (const listener of listeners) listener();
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const updated = {
          scheme: owner.colorScheme,
          marker: host.getAttribute('data-pui-color-scheme'),
        };
        owner.dispose();
        frame.remove();
        return { initial, updated };
      });
      expect(result).toEqual({
        initial: { scheme: 'dark', marker: 'dark' },
        updated: { scheme: 'light', marker: 'light' },
      });
    } finally {
      await page.close();
    }
  });

  it('rebinds only the default split environment during synchronous cross-document adoption', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(
        async (artifact) => {
          const p = (window as any).Closeout;
          const profile = { mode: 'open', presentation: 'split', styleArtifact: artifact };
          const createPrototype = (name: string) =>
            p.define({
              name,
              setup(def: any) {
                def.feedback.style.use(p.tw('block'));
                return (r: any) => r.slot();
              },
            });
          const settle = () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            );
          document.documentElement.dataset.theme = 'light';
          const frame = document.createElement('iframe');
          document.body.append(frame);
          const foreignDocument = frame.contentDocument!;
          const foreignWindow = frame.contentWindow!;
          foreignDocument.documentElement.dataset.theme = 'dark';
          let sourceReducedMotion = false;
          let destinationReducedMotion = true;
          const media = (matches: () => boolean) => (query: string) => ({
            matches: query === '(prefers-reduced-motion: reduce)' ? matches() : false,
            addEventListener() {},
            removeEventListener() {},
          });
          Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: media(() => sourceReducedMotion),
          });
          Object.defineProperty(foreignWindow, 'matchMedia', {
            configurable: true,
            value: media(() => destinationReducedMotion),
          });

          const DefaultElement = p.adapt(createPrototype('closeout-default-adoption'), {
            shadow: profile,
            schedule: (task: () => void) => task(),
          });
          const defaultHost = new DefaultElement();
          document.body.append(defaultHost);
          await settle();
          const resources = (defaultHost as any)._splitResources;
          const environment = resources.environment;
          const source = environment.source;
          const surface = resources.surface;
          const artifactOwner = resources.artifact;
          const initialReducedMotion = resources.getMeta('reducedMotion');

          foreignDocument.adoptNode(defaultHost);
          foreignDocument.body.append(defaultHost);
          await settle();
          const adoptedResources = (defaultHost as any)._splitResources;
          const adopted = {
            marker: defaultHost.getAttribute('data-pui-color-scheme'),
            resourcesRetained: adoptedResources === resources,
            environmentRetained: adoptedResources.environment === environment,
            surfaceRetained: adoptedResources.surface === surface,
            artifactRetained: adoptedResources.artifact === artifactOwner,
            sourceRebound: adoptedResources.environment.source !== source,
            reducedMotion: adoptedResources.getMeta('reducedMotion'),
          };
          sourceReducedMotion = true;
          const afterSourceReducedMotionChange = adoptedResources.getMeta('reducedMotion');
          destinationReducedMotion = false;
          const afterDestinationReducedMotionChange = adoptedResources.getMeta('reducedMotion');
          document.documentElement.dataset.theme = 'dark';
          await settle();
          const afterOldDocumentChange = defaultHost.getAttribute('data-pui-color-scheme');
          foreignDocument.documentElement.dataset.theme = 'light';
          await settle();
          const afterNewDocumentChange = defaultHost.getAttribute('data-pui-color-scheme');

          let explicitSubscriptions = 0;
          const explicitSource = {
            get: () => 'light',
            subscribe() {
              explicitSubscriptions += 1;
              return () => {};
            },
          };
          const ExplicitElement = p.adapt(createPrototype('closeout-explicit-adoption'), {
            shadow: { ...profile, colorSchemeSource: explicitSource },
            getMeta: (key: string) =>
              key === 'reducedMotion' ? 'explicit-reduced-motion' : undefined,
            schedule: (task: () => void) => task(),
          });
          const explicitHost = new ExplicitElement();
          document.body.append(explicitHost);
          await settle();
          const explicitEnvironment = (explicitHost as any)._splitResources.environment;
          foreignDocument.adoptNode(explicitHost);
          foreignDocument.body.append(explicitHost);
          await settle();
          const explicit = {
            environmentRetained:
              (explicitHost as any)._splitResources.environment === explicitEnvironment,
            sourceRetained: explicitEnvironment.source === explicitSource,
            subscriptions: explicitSubscriptions,
            marker: explicitHost.getAttribute('data-pui-color-scheme'),
            reducedMotion: (explicitHost as any)._splitResources.getMeta('reducedMotion'),
          };
          frame.remove();
          return {
            initialReducedMotion,
            adopted,
            afterSourceReducedMotionChange,
            afterDestinationReducedMotionChange,
            afterOldDocumentChange,
            afterNewDocumentChange,
            explicit,
          };
        },
        renderProtoShadowSplitStyleArtifact(['block'])
      );
      expect(result).toEqual({
        initialReducedMotion: 'no-preference',
        adopted: {
          marker: 'dark',
          resourcesRetained: true,
          environmentRetained: true,
          surfaceRetained: true,
          artifactRetained: true,
          sourceRebound: true,
          reducedMotion: 'reduce',
        },
        afterSourceReducedMotionChange: 'reduce',
        afterDestinationReducedMotionChange: 'no-preference',
        afterOldDocumentChange: 'dark',
        afterNewDocumentChange: 'light',
        explicit: {
          environmentRetained: true,
          sourceRetained: true,
          subscriptions: 1,
          marker: 'light',
          reducedMotion: 'explicit-reduced-motion',
        },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('rebinds the default non-split color Rule source with its adopted document', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        document.documentElement.dataset.theme = 'light';
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        foreignDocument.documentElement.dataset.theme = 'dark';
        const C = p.adapt(
          p.define({
            name: 'closeout-default-meta-adoption',
            setup(def: any) {
              def.props.define({ enabled: { type: 'boolean', default: true } });
              def.feedback.style.use(p.tw('bg-primary'));
              def.rule({
                when: (w: any) =>
                  w.all(w.prop('enabled').eq(true), w.meta('colorScheme').eq('dark')),
                intent: (i: any) => i.feedback.style.use(p.tw('bg-black')),
              });
              return (r: any) => r.slot();
            },
          }),
          { schedule: (task: () => void) => task() }
        );
        const host = new C();
        document.body.append(host);
        const settle = async () => {
          await new Promise<void>((resolve) => queueMicrotask(resolve));
          await new Promise<void>((resolve) => queueMicrotask(resolve));
        };
        await settle();
        const initial = host.getAttribute('data-pui-style');
        foreignDocument.adoptNode(host);
        foreignDocument.body.append(host);
        await settle();
        const adopted = host.getAttribute('data-pui-style');
        document.documentElement.dataset.theme = 'dark';
        await settle();
        const afterSourceChange = host.getAttribute('data-pui-style');
        foreignDocument.documentElement.dataset.theme = 'light';
        await settle();
        const afterDestinationChange = host.getAttribute('data-pui-style');
        frame.remove();
        return { initial, adopted, afterSourceChange, afterDestinationChange };
      });
      expect(result).toEqual({
        initial: 'bg-primary',
        adopted: 'bg-black',
        afterSourceChange: 'bg-black',
        afterDestinationChange: 'bg-primary',
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('refreshes adopted logical ancestry through a destination-realm ShadowRoot', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        let childSetups = 0;
        const Parent = p.adapt(
          p.define({ name: 'closeout-adopted-logical-parent', setup: () => (r: any) => r.slot() })
        );
        const Child = p.adapt(
          p.define({
            name: 'closeout-adopted-logical-child',
            setup() {
              childSetups += 1;
              return (r: any) => r.slot();
            },
          })
        );
        const oldParent = new Parent();
        const child = new Child();
        oldParent.append(child);
        document.body.append(oldParent);

        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const nextParent = foreignDocument.adoptNode(new Parent());
        foreignDocument.body.append(nextParent);
        const carrier = foreignDocument.createElement('div');
        nextParent.append(carrier);
        const destinationRoot = carrier.attachShadow({ mode: 'open' });
        const childToken = (child as any)._instanceToken;
        const nextToken = (nextParent as any)._instanceToken;
        const adoptedChild = foreignDocument.adoptNode(child);
        const adopted = {
          parent: p.getProtoParent(child),
          logical: p.getLogicalParent(childToken),
        };
        destinationRoot.append(adoptedChild);
        const nested = {
          parent: p.getProtoParent(child) === nextParent,
          logical: p.getLogicalParent(childToken) === nextToken,
          destinationRealm: destinationRoot.ownerDocument === foreignDocument,
          setups: childSetups,
        };
        frame.remove();
        return {
          adopted: {
            parent: adopted.parent === null,
            logical: adopted.logical === null,
          },
          nested,
        };
      });
      expect(result).toEqual({
        adopted: { parent: true, logical: true },
        nested: { parent: true, logical: true, destinationRealm: true, setups: 1 },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('clears and rebinds logical ancestry during ordinary same-document reparenting', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(() => {
        const p = (window as any).Closeout;
        const Parent = p.adapt(
          p.define({ name: 'closeout-reparent-owner', setup: () => (r: any) => r.slot() })
        );
        const Child = p.adapt(
          p.define({ name: 'closeout-reparent-child', setup: () => (r: any) => r.slot() })
        );
        const first = new Parent();
        const second = new Parent();
        const plain = document.createElement('div');
        const child = new Child();
        first.append(child);
        document.body.append(first, plain, second);
        const childToken = (child as any)._instanceToken;
        const initial = p.getLogicalParent(childToken) === (first as any)._instanceToken;

        plain.append(child);
        const cleared = p.getLogicalParent(childToken) === null;

        second.append(child);
        const rebound = p.getLogicalParent(childToken) === (second as any)._instanceToken;
        return { initial, cleared, rebound };
      });
      expect(result).toEqual({ initial: true, cleared: true, rebound: true });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('routes portal input through the current Window after connected cross-document adoption', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        let setups = 0;
        let presses = 0;
        let keys = 0;
        const C = p.adapt(
          p.define({
            name: 'closeout-adopted-portal-event-route',
            setup(def: any) {
              setups += 1;
              def.event.on('press.commit', () => presses++);
              def.event.onGlobal('key.down', () => keys++);
              def.expose('snapshot', () => ({ setups, presses, keys }));
              return (r: any) => r.slot();
            },
          })
        );
        const host = new C();
        const button = document.createElement('button');
        button.textContent = 'Press';
        host.append(button);
        document.body.append(host);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

        const portal = p.createPortal();
        portal.mount(button);
        button.click();
        const beforeAdoption = host.getExposes().snapshot();
        portal.unmount(button);

        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const foreignWindow = frame.contentWindow!;
        foreignDocument.adoptNode(host);
        foreignDocument.body.append(host);
        const destinationButton = foreignDocument.createElement('button');
        destinationButton.textContent = 'Destination press';
        host.append(destinationButton);
        portal.mount(destinationButton);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'A' }));
        const afterOldWindow = host.getExposes().snapshot();
        foreignWindow.dispatchEvent(
          new (foreignWindow as any).KeyboardEvent('keydown', { key: 'A' })
        );
        const afterNewWindow = host.getExposes().snapshot();
        destinationButton.click();
        const afterAdoption = host.getExposes().snapshot();
        const projectedIntoCurrentBody = destinationButton.parentElement === foreignDocument.body;

        portal.unmount(destinationButton);
        frame.remove();
        return {
          beforeAdoption,
          afterOldWindow,
          afterNewWindow,
          afterAdoption,
          projectedIntoCurrentBody,
        };
      });
      expect(result).toEqual({
        beforeAdoption: { setups: 1, presses: 1, keys: 0 },
        afterOldWindow: { setups: 1, presses: 1, keys: 0 },
        afterNewWindow: { setups: 1, presses: 1, keys: 1 },
        afterAdoption: { setups: 1, presses: 2, keys: 1 },
        projectedIntoCurrentBody: true,
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('moves modal body-lock ownership across connected cross-document adoption', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        let setups = 0;
        const C = p.adapt(
          p.define({
            name: 'closeout-adopted-modal-lock',
            setup(def: any) {
              setups += 1;
              const overlay = p.asOverlay();
              overlay.keepMounted();
              overlay.configure({ modal: true, portal: false });
              def.expose('open', () => overlay.openOverlay('programmatic'));
              def.expose('close', () => overlay.close('programmatic'));
              def.expose('setups', () => setups);
              return (r: any) => r.slot();
            },
          })
        );
        const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;

        const closed = new C();
        document.body.append(closed);
        await settle();
        foreignDocument.adoptNode(closed);
        foreignDocument.body.append(closed);
        closed.getExposes().open();
        await settle();
        const afterClosedAdoption = {
          oldBody: document.body.style.overflow,
          newBody: foreignDocument.body.style.overflow,
          setups: closed.getExposes().setups(),
        };
        closed.getExposes().close();
        await settle();

        const open = new C();
        document.body.append(open);
        await settle();
        open.getExposes().open();
        await settle();
        const beforeOpenAdoption = {
          oldBody: document.body.style.overflow,
          newBody: foreignDocument.body.style.overflow,
        };
        foreignDocument.adoptNode(open);
        foreignDocument.body.append(open);
        await settle();
        const afterOpenAdoption = {
          oldBody: document.body.style.overflow,
          newBody: foreignDocument.body.style.overflow,
          setups: open.getExposes().setups(),
        };
        open.getExposes().close();
        await settle();
        const afterClose = {
          oldBody: document.body.style.overflow,
          newBody: foreignDocument.body.style.overflow,
        };
        frame.remove();
        return { afterClosedAdoption, beforeOpenAdoption, afterOpenAdoption, afterClose };
      });
      expect(result).toEqual({
        afterClosedAdoption: { oldBody: '', newBody: 'hidden', setups: 1 },
        beforeOpenAdoption: { oldBody: 'hidden', newBody: '' },
        afterOpenAdoption: { oldBody: '', newBody: 'hidden', setups: 2 },
        afterClose: { oldBody: '', newBody: '' },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it.each(['onUnmounted', 'onBeforeDispose'] as const)(
    'retains moves and restores styled resources after reconnect inside %s',
    async (checkpoint) => {
      // D-WEB-COMPONENT-SHADOW-STYLE-0001-K: use the real Runtime in Chrome.
      const page = await harness.browser.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      try {
        await page.addScriptTag({ content: harness.script });
        const observed = await page.evaluate(
          async ({ artifact, checkpoint }) => {
            const p = (window as any).Closeout;
            let host: any;
            let setups = 0;
            let scheme = 'light';
            const listeners = new Set<() => void>();
            const retained: (() => void)[] = [];
            const C = p.adapt(
              p.define({
                name: 'reentrant-shadow-generation',
                setup(def: any) {
                  const generation = ++setups;
                  let run: any;
                  def.lifecycle.onCreated((r: any) => {
                    run = r;
                  });
                  def.lifecycle[checkpoint](() => {
                    if (generation === 1) document.body.append(host);
                  });
                  def.expose('patch', () => run.feedback.style.patch(p.tw('p-2')));
                  return (r: any) => r.slot();
                },
              }),
              {
                shadow: {
                  mode: 'open',
                  presentation: 'split',
                  styleArtifact: artifact,
                  colorSchemeSource: {
                    get: () => scheme,
                    subscribe(listener: () => void) {
                      listeners.add(listener);
                      retained.push(listener);
                      return () => {
                        listeners.delete(listener);
                      };
                    },
                  },
                },
              }
            );
            host = new C();
            host.textContent = 'Consumer text survives';
            document.body.append(host);
            const first = host._splitResources;
            const carrier = document.createElement('section');
            document.body.append(carrier);
            carrier.append(host);
            await new Promise((resolve) => setTimeout(resolve, 10));
            const sameMove = host._splitResources === first && setups === 1;
            host.remove();
            await new Promise((resolve) => setTimeout(resolve, 20));
            const second = host._splitResources;
            host.getExposes().patch();
            await new Promise((resolve) => requestAnimationFrame(resolve));
            const surface = second.surface.element;
            const styleGeometry = {
              padding: getComputedStyle(surface).paddingTop,
              positiveBox: surface.getBoundingClientRect().height > 0,
            };
            scheme = 'dark';
            retained[0]();
            first.dispose();
            const staleIsInert = host.getAttribute('data-pui-color-scheme') === 'light';
            retained[1]();
            const result = {
              sameMove,
              setups,
              staleIsInert,
              fresh:
                second !== first &&
                second.surface !== first.surface &&
                second.environment !== first.environment &&
                second.artifact !== first.artifact,
              connected: surface.isConnected,
              styles: host.shadowRoot.querySelectorAll('style').length,
              subscriptions: listeners.size,
              scheme: host.getAttribute('data-pui-color-scheme'),
              text: host.textContent,
              styleGeometry,
            };
            host.remove();
            await new Promise((resolve) => setTimeout(resolve, 10));
            carrier.remove();
            return {
              ...result,
              terminalSubscriptions: listeners.size,
              terminalNodes: host.shadowRoot.childNodes.length,
            };
          },
          { artifact: renderProtoShadowSplitStyleArtifact(['p-2']), checkpoint }
        );
        expect(observed).toEqual({
          sameMove: true,
          setups: 2,
          staleIsInert: true,
          fresh: true,
          connected: true,
          styles: 1,
          subscriptions: 1,
          scheme: 'dark',
          text: 'Consumer text survives',
          styleGeometry: { padding: '8px', positiveBox: true },
          terminalSubscriptions: 0,
          terminalNodes: 0,
        });
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    }
  );

  it('reclaims a portal whose origin host leaves a foreign ShadowRoot', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const carrier = foreignDocument.createElement('div');
        const origin = carrier.attachShadow({ mode: 'open' });
        const parent = foreignDocument.createElement('section');
        const portal = foreignDocument.createElement('div');
        origin.append(parent);
        parent.append(portal);
        foreignDocument.body.append(carrier);
        const mount = p.createPortal();
        mount.mount(portal);
        const mounted = foreignDocument.body.lastElementChild === portal;
        carrier.remove();
        await new Promise<void>((resolve) =>
          frame.contentWindow!.requestAnimationFrame(() => resolve())
        );
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const reclaimed = !portal.isConnected && origin.contains(portal);
        mount.unmount(portal);
        frame.remove();
        return { mounted, reclaimed };
      });
      expect(result).toEqual({ mounted: true, reclaimed: true });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('preserves native DOM parent and query behavior while a portal is projected', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const { released, remounted, ...result } = await page.evaluate(() => {
        const p = (window as any).Closeout;
        const origin = document.createElement('section');
        const projected = document.createElement('div');
        projected.id = 'native-parent-portal';
        origin.append(projected);
        document.body.append(origin);
        const portal = p.createPortal();
        portal.mount(projected);
        const mounted = {
          parentNodeIsBody: projected.parentNode === document.body,
          parentElementIsBody: projected.parentElement === document.body,
          rootIsDocument: projected.getRootNode() === document,
          absentFromOriginQuery: origin.querySelector('#native-parent-portal') === null,
          presentInBodyQuery: document.body.querySelector('#native-parent-portal') === projected,
        };
        projected.parentNode!.removeChild(projected);
        const removed = {
          parentNode: projected.parentNode,
          absentFromBodyQuery: document.body.querySelector('#native-parent-portal') === null,
        };
        portal.unmount(projected);
        const released = projected.parentNode === null;
        // External removal ends that lease; restoration uses a fresh owned projection.
        origin.append(projected);
        portal.mount(projected);
        const remounted = projected.parentNode === document.body;
        portal.unmount(projected);
        const restored = {
          parentNodeIsOrigin: projected.parentNode === origin,
          presentInOriginQuery: origin.querySelector('#native-parent-portal') === projected,
        };
        origin.remove();
        return { mounted, removed, restored, released, remounted };
      });
      expect(released).toBe(true);
      expect(remounted).toBe(true);
      expect(result).toEqual({
        mounted: {
          parentNodeIsBody: true,
          parentElementIsBody: true,
          rootIsDocument: true,
          absentFromOriginQuery: true,
          presentInBodyQuery: true,
        },
        removed: { parentNode: null, absentFromBodyQuery: true },
        restored: { parentNodeIsOrigin: true, presentInOriginQuery: true },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('moves an active portal projection with its adopted logical owner', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        let setups = 0;
        let presses = 0;
        const C = p.adapt(
          p.define({
            name: 'closeout-active-portal-adoption',
            setup(def: any) {
              setups += 1;
              def.event.on('press.commit', () => presses++);
              def.expose('snapshot', () => ({ setups, presses }));
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const settle = (view: Window) =>
          new Promise<void>((resolve) =>
            view.requestAnimationFrame(() => view.requestAnimationFrame(() => resolve()))
          );
        const origin = document.createElement('section');
        const host = new C();
        host.id = 'active-portal-owner';
        const button = document.createElement('button');
        button.textContent = 'Portal press';
        host.append(button);
        origin.append(host);
        document.body.append(origin);
        await settle(window);
        const controller = (host as any)._controller;
        const generation = (host as any)._runtimeGeneration;
        const portal = p.createPortal();
        portal.mount(button);
        await settle(window);
        const before = {
          inOldBody: document.body.querySelector('button') === button,
          parentNodeIsOldBody: button.parentNode === document.body,
          ownerDocument: button.ownerDocument === document,
          snapshot: host.getExposes().snapshot(),
        };

        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const foreignWindow = frame.contentWindow!;
        foreignDocument.adoptNode(origin);
        foreignDocument.body.append(origin);
        const immediate = {
          oldBodyClean: document.body.querySelector('button') !== button,
          inNewBody: foreignDocument.body.querySelector('button') === button,
          parentNodeIsNewBody: button.parentNode === foreignDocument.body,
          ownerDocument: button.ownerDocument === foreignDocument,
        };
        button.click();
        const immediateSnapshot = host.getExposes().snapshot();
        await settle(foreignWindow);
        const after = {
          oldBodyClean: document.body.querySelector('button') !== button,
          inNewBody: foreignDocument.body.querySelector('button') === button,
          parentNodeIsNewBody: button.parentNode === foreignDocument.body,
          ownerDocument: button.ownerDocument === foreignDocument,
          markerMoved: Array.from(host.childNodes as NodeListOf<ChildNode>).some(
            (node) => node.nodeType === 8
          ),
          controllerRetained: (host as any)._controller === controller,
          generationRetained: (host as any)._runtimeGeneration === generation,
          snapshot: host.getExposes().snapshot(),
        };
        portal.unmount(button);
        portal.mount(button);
        document.adoptNode(origin);
        const abandonedImmediate = {
          inDestinationBody: document.body.querySelector('button') === button,
          ownerDocument: button.ownerDocument === document,
        };
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        const abandonedAfterCheckpoint = {
          destinationBodyClean: document.body.querySelector('button') !== button,
          restoredToOrigin: button.parentElement === host,
          originDisconnected: !origin.isConnected,
        };
        portal.unmount(button);
        frame.remove();
        return {
          before,
          immediate,
          immediateSnapshot,
          after,
          abandonedImmediate,
          abandonedAfterCheckpoint,
        };
      });
      expect(result).toEqual({
        before: {
          inOldBody: true,
          parentNodeIsOldBody: true,
          ownerDocument: true,
          snapshot: { setups: 1, presses: 0 },
        },
        immediate: {
          oldBodyClean: true,
          inNewBody: true,
          parentNodeIsNewBody: true,
          ownerDocument: true,
        },
        immediateSnapshot: { setups: 1, presses: 1 },
        after: {
          oldBodyClean: true,
          inNewBody: true,
          parentNodeIsNewBody: true,
          ownerDocument: true,
          markerMoved: true,
          controllerRetained: true,
          generationRetained: true,
          snapshot: { setups: 1, presses: 1 },
        },
        abandonedImmediate: {
          inDestinationBody: true,
          ownerDocument: true,
        },
        abandonedAfterCheckpoint: {
          destinationBodyClean: true,
          restoredToOrigin: true,
          originDisconnected: true,
        },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('rebinds active portal adoption after its origin moves to another owner', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        const Owner = p.adapt(
          p.define({ name: 'closeout-portal-rebind-owner', setup: () => (r: any) => r.slot() })
        );
        const Child = p.adapt(
          p.define({ name: 'closeout-portal-rebind-child', setup: () => (r: any) => r.slot() })
        );
        const first = new Owner();
        const second = new Owner();
        const wrapper = document.createElement('div');
        const child = new Child();
        child.id = 'portal-rebind-child';
        wrapper.append(child);
        first.append(wrapper);
        document.body.append(first, second);
        const portal = p.createPortal();
        portal.mount(child);

        second.append(wrapper);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));

        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        foreignDocument.adoptNode(second);
        foreignDocument.body.append(second);
        const immediate = {
          ownerDocument: child.ownerDocument === foreignDocument,
          inDestinationBody: foreignDocument.body.querySelector('#portal-rebind-child') === child,
          oldBodyClean: document.body.querySelector('#portal-rebind-child') === null,
        };
        portal.unmount(child);
        frame.remove();
        return immediate;
      });
      expect(result).toEqual({ ownerDocument: true, inDestinationBody: true, oldBodyClean: true });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('installs host display and detached-view rules in the adopted document', async () => {
    const page = await harness.browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.addScriptTag({ content: harness.script });
      const result = await page.evaluate(async () => {
        const p = (window as any).Closeout;
        let normalSetups = 0;
        let detachedSetups = 0;
        const Normal = p.adapt(
          p.define({
            name: 'closeout-adopted-host-display',
            setup() {
              normalSetups += 1;
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const Detached = p.adapt(
          p.define({
            name: 'closeout-adopted-detached-display',
            setup(def: any) {
              detachedSetups += 1;
              def.lifecycle.onCreated((run: any) => run.lifecycle.setPresent(false));
              return (r: any) => r.slot();
            },
          }),
          { shadow: false }
        );
        const settle = (view: Window) =>
          new Promise<void>((resolve) =>
            view.requestAnimationFrame(() => view.requestAnimationFrame(() => resolve()))
          );
        const normal = new Normal();
        const detached = new Detached();
        normal.id = 'adopted-host-display';
        detached.id = 'adopted-detached-display';
        document.body.append(normal, detached);
        await settle(window);
        const normalController = (normal as any)._controller;
        const detachedController = (detached as any)._controller;
        const normalGeneration = (normal as any)._runtimeGeneration;
        const detachedGeneration = (detached as any)._runtimeGeneration;
        const before = {
          normal: getComputedStyle(normal).display,
          detached: getComputedStyle(detached).display,
        };
        const frame = document.createElement('iframe');
        document.body.append(frame);
        const foreignDocument = frame.contentDocument!;
        const foreignWindow = frame.contentWindow!;
        const clean = foreignDocument.getElementById('proto-ui-wc-host-display') === null;
        foreignDocument.adoptNode(normal);
        foreignDocument.body.append(normal);
        foreignDocument.adoptNode(detached);
        foreignDocument.body.append(detached);
        await settle(foreignWindow);
        const after = {
          normal: foreignWindow.getComputedStyle(normal).display,
          detached: foreignWindow.getComputedStyle(detached).display,
          detachedMarker: detached.hasAttribute('data-pui-view-detached'),
          ruleInstalled: foreignDocument.getElementById('proto-ui-wc-host-display') !== null,
          controllersRetained:
            (normal as any)._controller === normalController &&
            (detached as any)._controller === detachedController,
          generationsRetained:
            (normal as any)._runtimeGeneration === normalGeneration &&
            (detached as any)._runtimeGeneration === detachedGeneration,
          setups: [normalSetups, detachedSetups],
        };
        frame.remove();
        return { clean, before, after };
      });
      expect(result).toEqual({
        clean: true,
        before: { normal: 'block', detached: 'none' },
        after: {
          normal: 'block',
          detached: 'none',
          detachedMarker: true,
          ruleInstalled: true,
          controllersRetained: true,
          generationsRetained: true,
          setups: [1, 1],
        },
      });
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
