import { describe, expect, it } from 'vitest';
import { definePrototype, type Prototype, type RootSurfaceContract } from '@proto.ui/core';
import { declareTextControl, declareFilePicker } from '@proto.ui/module-text-control';
import { declareImageView } from '@proto.ui/module-image-view';
import { declareNativeLink } from '@proto.ui/module-native-link';

const controls = [
  [
    'text',
    'input',
    declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' }),
  ],
  [
    'multiline',
    'textarea',
    declareTextControl({ content: 'plain-text', lineMode: 'multiline', engine: 'host' }),
  ],
  [
    'image',
    'img',
    declareImageView({
      source: 'image.png',
      alternativeText: '',
      a11yMode: 'decorative',
      fit: 'contain',
    }),
  ],
  ['file', 'input', declareFilePicker()],
  ['link', 'a', declareNativeLink()],
] as const;

type Options = { rootTag?: string };
export function rootSurfaceAdmission(
  target: 'react' | 'vue3' | 'vue2',
  adapt: (proto: Prototype, options?: Options) => unknown,
  mount: (
    proto: Prototype,
    options: Options
  ) => Promise<{ root: HTMLElement; dispose(): void | Promise<void> }>
) {
  const surface = (resolution: RootSurfaceContract['resolution']): RootSurfaceContract => ({
    resolution,
    layout: { kind: 'explicit', targets: { [target]: 'block' } },
  });
  const fixture = (rootSurface?: RootSurfaceContract, modules: Prototype['modules'] = []) =>
    definePrototype({
      name: 'root-admission',
      ...(rootSurface ? { rootSurface } : {}),
      modules,
      setup: () => () => null,
    });

  describe(`${target} explicit Root Surface admission`, () => {
    it.each(['empty', 'div', 'span', 'slot'] as const)(
      'rejects missing metadata for %s children even when rootTag is supplied',
      (shape) => {
        const proto = definePrototype({
          name: 'missing-root',
          setup: () => (r) =>
            shape === 'empty' ? null : shape === 'slot' ? r.slot() : r.el(shape, 'child'),
        });
        for (const options of [{}, { rootTag: 'section' }])
          expect(() => adapt(proto, options)).toThrow(
            `[RootSurface] ${target}: standalone Prototype requires explicit rootSurface.`
          );
      }
    );

    it('rejects rootTag overrides, including empty strings, instead of selecting a fallback', () => {
      for (const resolution of [
        { kind: 'host' },
        { kind: 'materialized' },
        { kind: 'declared', tag: 'section' },
      ] as const) {
        const proto = fixture(surface(resolution));
        for (const rootTag of ['', 'article'])
          expect(() => adapt(proto, { rootTag })).toThrow(
            `[RootSurface] ${target}: rootTag conflicts`
          );
      }
    });

    it.each(controls)(
      '%s metadata cannot supply or contradict an explicit carrier',
      (_name, tag, declaration) => {
        expect(() => adapt(fixture(undefined, [declaration]))).toThrow(
          `[RootSurface] ${target}: standalone Prototype requires explicit rootSurface.`
        );
        expect(() => adapt(fixture(undefined, [declaration]), { rootTag: tag })).toThrow(
          `[RootSurface] ${target}: standalone Prototype requires explicit rootSurface.`
        );
        const valid = fixture(surface({ kind: 'declared', tag }), [declaration]);
        expect(() => adapt(valid, { rootTag: 'section' })).toThrow(/rootTag/);
        expect(() => adapt(valid, { rootTag: '' })).toThrow(
          `[RootSurface] ${target}: rootTag conflicts`
        );
        for (const resolution of [{ kind: 'host' }, { kind: 'declared', tag: 'section' }] as const)
          expect(() => adapt(fixture(surface(resolution), [declaration]))).toThrow(
            `[RootSurface] ${target}: native capability requires declared(${tag}).`
          );
      }
    );

    it.each(['host', 'materialized', 'declared'] as const)(
      'renders one resolved %s surface and preserves its element children',
      async (kind) => {
        const tag = kind === 'declared' ? 'section' : 'div';
        const proto = definePrototype({
          name: 'resolved-root',
          rootSurface: surface(kind === 'declared' ? { kind, tag } : { kind }),
          setup: () => (r) => r.el('span', 'child'),
        });
        const view = await mount(proto, { rootTag: tag });
        try {
          expect(view.root.localName).toBe(tag);
          expect(view.root.getAttribute('data-pui-root-layout')).toBe('block');
          expect(view.root.firstElementChild?.localName).toBe('span');
          expect(view.root.textContent).toBe('child');
          expect(view.root.querySelector('[data-pui-root]')).toBeNull();
        } finally {
          await view.dispose();
        }
      }
    );

    it.each(controls)(
      'renders the explicit %s native carrier without a second root',
      async (_name, tag, declaration) => {
        const view = await mount(fixture(surface({ kind: 'declared', tag }), [declaration]), {
          rootTag: tag,
        });
        try {
          expect(view.root.localName).toBe(tag);
          expect(view.root.getAttribute('data-pui-root-layout')).toBe('block');
          expect(view.root.children).toHaveLength(0);
        } finally {
          await view.dispose();
        }
      }
    );
  });
}
