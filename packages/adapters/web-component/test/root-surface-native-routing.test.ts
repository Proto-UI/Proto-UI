import { describe, expect, it } from 'vitest';
import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
import { definePrototype as legacy } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '../src';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import link from '../../../prototypes/shadcn/src/navigation-menu/link.proto';
import root from '../../../prototypes/shadcn/src/navigation-menu/root.proto';
import content from '../../../prototypes/shadcn/src/navigation-menu/content.proto';
import trigger from '../../../prototypes/shadcn/src/navigation-menu/trigger.proto';
import scope from '../../../prototypes/shadcn/src/style-scope/root.proto';
let seq = 0;
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
describe('explicit native Root Surface routing and projection', () => {
  it.each([
    false,
    true,
    { mode: 'open', presentation: 'split', styleArtifact: renderProtoShadowSplitStyleArtifact([]) },
  ] as const)(
    'routes local Enter exactly once to the owning declared input, not its shell (profile %#)',
    async (shadow) => {
      const proto = definePrototype({
        name: 'keyed-editor',
        rootSurface: {
          resolution: { kind: 'declared', tag: 'input' },
          layout: { kind: 'explicit', targets: {} },
        },
        setup(def) {
          def.native.textControl({ lineMode: 'single' });
          const commits = def.state.define<number>('commits', { initialize: () => 0 });
          def.expose.state('commits', commits);
          def.event.on(
            'key.down',
            def.action<[KeyFacts], void>('commit', (run, event) => {
              if (event.key === 'Enter') run.set(commits, run.get(commits) + 1);
            })
          );
          return () => null;
        },
      });
      const Element = AdaptToWebComponent(proto, { registerAs: `keyed-editor-${++seq}`, shadow });
      const host = new Element();
      document.body.append(host);
      try {
        await flush();
        const input = (host.shadowRoot ?? host).querySelector('input')!;
        input.focus();
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })
        );
        await flush();
        expect((host.getExposes() as any).commits.get()).toBe(1);
      } finally {
        host.remove();
        await flush();
      }
    }
  );
  it('keeps a declared native anchor label through live profile and href updates', async () => {
    const Root = AdaptToWebComponent(root as any, { registerAs: `anchor-root-${++seq}` });
    const Link = AdaptToWebComponent(
      legacy({
        ...link,
        rootSurface: {
          resolution: { kind: 'declared', tag: 'a' },
          layout: { kind: 'explicit', targets: {} },
        },
      }),
      { registerAs: `anchor-link-${++seq}` }
    );
    const Scope = AdaptToWebComponent(scope, { registerAs: `anchor-scope-${++seq}` }),
      Content = AdaptToWebComponent(content as any, { registerAs: `anchor-content-${++seq}` }),
      Trigger = AdaptToWebComponent(trigger as any, { registerAs: `anchor-trigger-${++seq}` });
    const container = new Scope(),
      host = new Root(),
      panel = new Content(),
      entry = new Trigger(),
      item = new Link();
    const label = document.createElement('span');
    label.textContent = 'Documentation';
    item.append(label);
    setElementProps(container, { styleProfile: 'rhea' });
    setElementProps(host, { value: 'docs' });
    setElementProps(panel, { value: 'docs' });
    setElementProps(entry, { value: 'docs' });
    setElementProps(item, { href: '/docs' });
    panel.append(item);
    host.append(entry, panel);
    container.append(host);
    document.body.append(container);
    try {
      await flush();
      const anchor = item.querySelector('a')!;
      expect(anchor.textContent).toBe('Documentation');
      setElementProps(container, { styleProfile: 'new-york-v4' });
      setElementProps(item, { href: '/guide' });
      await flush();
      expect(item.querySelector('a')).toBe(anchor);
      expect(anchor.getAttribute('href')).toBe('/guide');
      expect(anchor.textContent).toBe('Documentation');
      expect(anchor.contains(label)).toBe(true);
      label.textContent = 'Updated label';
      setElementProps(container, { styleProfile: 'rhea' });
      await flush();
      expect(anchor.contains(label)).toBe(true);
      expect(anchor.textContent).toBe('Updated label');
      expect(item.querySelectorAll('a')).toHaveLength(1);
    } finally {
      panel.remove();
      container.remove();
      await flush();
    }
  });
});
