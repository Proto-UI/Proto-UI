import { expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { declareTextControl } from '@proto.ui/module-text-control';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { AdaptToWebComponent } from '../src';

let sequence = 0;
it.each(['empty', 'div', 'span', 'slot', 'native-control'] as const)(
  'rejects missing standalone Root metadata before registration or setup (%s)',
  (shape) => {
    const setup = vi.fn();
    const proto = definePrototype({
      name: `missing-root-${++sequence}`,
      ...(shape === 'native-control'
        ? {
            modules: [
              declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' }),
            ],
          }
        : {}),
      setup() {
        setup();
        return (r) =>
          shape === 'empty'
            ? null
            : shape === 'slot'
              ? r.slot()
              : shape === 'native-control'
                ? r.nativeControl()
                : r.el(shape, 'child');
      },
    });
    for (const shadow of [
      false,
      true,
      {
        mode: 'open',
        presentation: 'split',
        styleArtifact: renderProtoShadowSplitStyleArtifact([]),
      },
    ] as const) {
      expect(() => AdaptToWebComponent(proto, { shadow })).toThrow(
        '[RootSurface] web-components: standalone Prototype requires explicit rootSurface.'
      );
      expect(customElements.get(proto.name)).toBeUndefined();
      expect(setup).not.toHaveBeenCalled();
    }
  }
);
