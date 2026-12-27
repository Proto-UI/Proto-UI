import { expect, it } from 'vitest';
import { definePrototype as legacy } from '@proto.ui/core';
import { definePrototype } from '@proto.ui/core/authoring';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import {
  authoringConformance,
  type PilotContent,
} from '../../base/test/fixtures/authoring-conformance';
import { AdaptToWebComponent, setElementProps } from '../src';
let seq = 0;
authoringConformance('web-components', async (proto, opt, initial, content) => {
  const Element = AdaptToWebComponent(proto, { ...opt, registerAs: `host-bridge-${++seq}` });
  const element = new Element();
  setElementProps(element, initial);
  const renderContent = (parent: HTMLElement, value: PilotContent | undefined): void => {
    if (value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((child) => renderContent(parent, child));
      return;
    }
    if (typeof value === 'string') {
      const span = document.createElement('span');
      span.textContent = value;
      parent.append(span);
      return;
    }
    const node = value as Exclude<PilotContent, string | readonly PilotContent[]>;
    const child = node.prototype
      ? new (AdaptToWebComponent(node.prototype, { registerAs: `pilot-child-${++seq}` }))()
      : document.createElement(node.tag!);
    if (node.props) setElementProps(child, node.props);
    renderContent(child, node.children);
    parent.append(child);
  };
  renderContent(element, content);
  document.body.appendChild(element);
  const flush = async (fn?: () => void) => {
    fn?.();
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  };
  await flush();
  return {
    root: () => element,
    exposes: () => element.getExposes() as Record<string, (...args: unknown[]) => unknown>,
    async update(next) {
      setElementProps(element, next);
      await flush();
    },
    flush,
    async dispose() {
      element.remove();
      await flush();
    },
  };
});

const splitProfile = {
  mode: 'open',
  presentation: 'split',
  styleArtifact: renderProtoShadowSplitStyleArtifact(['p-2']),
} as const;

it.each([undefined, false, true, splitProfile] as const)(
  'inherits the parent profile and updates keyed child props (case %#)',
  async (shadow) => {
    const leaf = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'profile-leaf',
      setup(def) {
        const { label } = def.props.define({ label: { type: 'string', default: 'empty' } });
        return (r) => r.el('section', {}, [r.get(label)]);
      },
    });
    const parent = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'profile-parent',
      setup(def) {
        const { label } = def.props.define({ label: { type: 'string', default: 'first' } });
        return (r) =>
          r.el('section', {}, [r.child(leaf, { key: 1, props: { label: r.get(label) } })]);
      },
    });
    const Root = AdaptToWebComponent(parent, {
      registerAs: `host-bridge-${++seq}`,
      ...(shadow === undefined ? {} : { shadow }),
    });
    const host = new Root();
    document.body.append(host);
    try {
      const child = () => (host.shadowRoot ?? host).querySelector('section')!.firstElementChild!;
      const first = child();
      const content = first.shadowRoot ?? first;
      expect(content.querySelector('section')?.textContent).toBe('first');
      if (!shadow) {
        expect(first.shadowRoot).toBeNull();
        expect(document.querySelector(`${host.localName} section section`)).toBe(
          content.querySelector('section')
        );
      } else if (shadow === true) {
        expect(first.shadowRoot).not.toBeNull();
        expect(content.querySelector('[part="surface"]')).toBeNull();
      } else {
        expect(first.shadowRoot?.querySelector('[part="surface"] section')).not.toBeNull();
        expect(
          content.querySelector('style[data-pui-shadow-stylesheet]')?.textContent ===
            shadow.styleArtifact.cssText
        ).toBe(true);
      }
      setElementProps(host, { label: 'next' });
      await expect.poll(() => content.querySelector('section')?.textContent).toBe('next');
      expect(child()).toBe(first);
    } finally {
      host.remove();
    }
  }
);

// happy-dom dispatches disconnect before attaching the new parent. The native
// ViewOperation check needs Chromium reactions (authoring-children.browser.test.ts).
it('keeps a focused descendant and the same keyed child across split commits', () => {
  let mounts = 0;
  const leaf = legacy({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'split-focus-leaf',
    setup(def) {
      def.lifecycle.onCreated(() => {
        mounts++;
      });
      return (r) => r.slot();
    },
  });
  const parent = definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'split-focus-parent',
    setup() {
      return (r) => r.el('section', {}, [r.child(leaf, { key: 'stable', props: {} })]);
    },
  });
  const Root = AdaptToWebComponent(parent, {
    registerAs: `host-bridge-${++seq}`,
    shadow: splitProfile,
  });
  const host = new Root();
  document.body.append(host);
  try {
    const surface = host.shadowRoot!.querySelector('[part="surface"]')!;
    const original = surface.querySelector('section')!;
    const child = original.firstElementChild!;
    const input = document.createElement('input');
    child.append(input);
    input.focus();
    expect(host.shadowRoot!.activeElement).toBe(input);
    host.update();
    expect(surface.querySelector('section')).not.toBe(original);
    expect(surface.querySelector('section')!.firstElementChild).toBe(child);
    expect(mounts).toBe(1);
    expect(host.shadowRoot!.activeElement === input).toBe(true);
  } finally {
    host.remove();
  }
});
