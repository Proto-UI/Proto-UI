import { expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { declareTextControl } from '@proto.ui/module-text-control';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';

it.each([
  ['single', false],
  ['multiline', false],
  ['single', true],
  ['multiline', true],
] as const)(
  'declared %s state stays canonical on the boundary and mirrors onto the editor (split=%s)',
  async (lineMode, split) => {
    const Element = AdaptToWebComponent(
      definePrototype({
        name: `declared-state-mirror-${lineMode}-${split}`,
        rootSurface: {
          resolution: { kind: 'declared', tag: lineMode === 'single' ? 'input' : 'textarea' },
          layout: { kind: 'explicit', targets: { 'web-components': 'inline-block' } },
        },
        modules: [declareTextControl({ content: 'plain-text', lineMode, engine: 'host' })],
        setup(def) {
          const selected = def.state.bool('selected', false);
          const count = def.state.numberDiscrete('count', 1);
          def.expose.state('selected', selected);
          def.expose.state('count', count);
          def.event.on('press.commit', () => {
            selected.set(!selected.get());
            count.set(count.get() + 1);
          });
          return () => null;
        },
      }),
      split
        ? {
            shadow: {
              mode: 'open',
              presentation: 'split',
              styleArtifact: renderProtoShadowSplitStyleArtifact([]),
            },
          }
        : {}
    );
    const boundary = new Element();
    document.body.append(boundary);
    const flush = async () => {
      for (let i = 0; i < 12; i++) await Promise.resolve();
    };
    try {
      await flush();
      const surface = (boundary.shadowRoot ?? boundary).querySelector(
        'input,textarea'
      ) as HTMLElement;
      for (const node of [boundary, surface]) {
        expect(node.hasAttribute('data-selected')).toBe(false);
        expect(node.style.getPropertyValue('--pui-count')).toBe('1');
      }
      surface.click();
      await flush();
      for (const node of [boundary, surface]) {
        expect(node.getAttribute('data-selected')).toBe('');
        expect(node.style.getPropertyValue('--pui-count')).toBe('2');
      }
      expect(boundary.hasAttribute('data-pui-root')).toBe(true);
      expect(surface.hasAttribute('data-pui-root')).toBe(false);
    } finally {
      boundary.remove();
      await flush();
    }
  }
);
