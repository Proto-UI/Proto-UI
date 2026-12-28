import { describe, expect, it } from 'vitest';
import { resolveRuntimeRootSurface, validateRootSurfaceTemplate } from '../src/host/root-surface';
import type { RootSurfaceContract } from '@proto.ui/core';
const targets = ['react', 'vue3', 'vue2', 'web-components'] as const;
describe('runtime Root Surface resolution', () => {
  it('preserves the explicit taxonomy and rejects missing standalone contracts', () => {
    for (const target of targets) {
      expect(() => resolveRuntimeRootSurface({}, target)).toThrow(
        `[RootSurface] ${target}: standalone Prototype requires explicit rootSurface.`
      );
      for (const kind of ['host', 'materialized'] as const) {
        const resolved = resolveRuntimeRootSurface(
          { rootSurface: { resolution: { kind }, layout: { kind: 'neutral' } } },
          target
        )!;
        expect(resolved.contract.resolution.kind).toBe(kind);
        expect(resolved.tag).toBe('div');
        expect(resolved.display).toBe('contents');
        expect(resolved.customElementIsSurface).toBe(
          target === 'web-components' && kind === 'host'
        );
      }
    }
  });
  it('keeps the default host carrier and rejects explicit rootTag overrides, including empty strings', () => {
    const host: { rootSurface: RootSurfaceContract } = {
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    };
    expect(resolveRuntimeRootSurface(host, 'react')).toMatchObject({
      tag: 'div',
      display: 'contents',
    });
    expect(resolveRuntimeRootSurface(host, 'react', { rootTag: 'div' })).toMatchObject({
      tag: 'div',
      display: 'contents',
    });
    for (const rootTag of ['', 'span', 'article'])
      expect(() => resolveRuntimeRootSurface(host, 'react', { rootTag })).toThrow(
        /rootTag conflicts with host\(div\)/
      );
    expect(() =>
      resolveRuntimeRootSurface(
        {
          rootSurface: {
            resolution: { kind: 'declared', tag: 'input' },
            layout: { kind: 'explicit', targets: {} },
          },
        },
        'react',
        { rootTag: 'span' }
      )
    ).toThrow(/rootTag conflicts with declared\(input\)/);
  });
  it('resolves native content models without examining the template', () => {
    for (const [tag, contentModel, display] of [
      ['tr', 'table-row', 'table-row'],
      ['td', 'table-cell', 'table-cell'],
      ['li', 'list-item', 'list-item'],
      ['option', 'select-option', 'block'],
    ] as const)
      for (const target of targets) {
        const rootSurface: RootSurfaceContract = {
          resolution: { kind: 'declared', tag },
          contentModel,
          layout: { kind: 'explicit', targets: {} },
        };
        expect(resolveRuntimeRootSurface({ rootSurface }, target)).toMatchObject({
          tag,
          display,
          customElementIsSurface: false,
        });
      }
  });
  it('admits faithful table and caption layouts while rejecting neutral carriers', () => {
    for (const [tag, display] of [
      ['table', 'table'],
      ['caption', 'table-caption'],
    ] as const) {
      for (const target of targets) {
        for (const mappings of [{}, { [target]: display }]) {
          expect(
            resolveRuntimeRootSurface(
              {
                rootSurface: {
                  resolution: { kind: 'declared', tag },
                  layout: { kind: 'explicit', targets: mappings },
                },
              },
              target
            )
          ).toMatchObject({ tag, display });
        }
        expect(() =>
          resolveRuntimeRootSurface(
            { rootSurface: { resolution: { kind: 'declared', tag }, layout: { kind: 'neutral' } } },
            target
          )
        ).toThrow(/non-neutral layout/);
        expect(() =>
          resolveRuntimeRootSurface(
            {
              rootSurface: {
                resolution: { kind: 'declared', tag },
                layout: { kind: 'explicit', targets: { [target]: 'contents' } },
              },
            },
            target
          )
        ).toThrow(/display: contents/);
      }
    }
  });
  it('fails closed for inconsistent tags, content models, options and missing mappings', () => {
    const rootSurface: RootSurfaceContract = {
      resolution: { kind: 'materialized' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    };
    expect(() => resolveRuntimeRootSurface({ rootSurface }, 'vue3')).toThrow(
      /RootSurface.*no faithful DOM mapping/
    );
    expect(() =>
      resolveRuntimeRootSurface({ rootSurface }, 'react', { rootTag: 'button' })
    ).toThrow(/rootTag conflicts/);
    expect(() =>
      resolveRuntimeRootSurface({ rootSurface }, 'react', { nativeTag: 'input' })
    ).toThrow(/requires declared\(input\)/);
    expect(() =>
      resolveRuntimeRootSurface(
        {
          rootSurface: {
            resolution: { kind: 'declared', tag: 'div' },
            contentModel: 'table-row',
            layout: { kind: 'explicit', targets: {} },
          },
        },
        'react'
      )
    ).toThrow(/requires its declared native tag/);
    expect(() =>
      resolveRuntimeRootSurface(
        {
          rootSurface: {
            resolution: { kind: 'declared', tag: 'input' },
            layout: { kind: 'explicit', targets: { react: 'contents' } },
          },
        },
        'react'
      )
    ).toThrow(/cannot use display: contents/);
  });
  it('does not admit native-control sentinels as explicit template children', () => {
    const surface = resolveRuntimeRootSurface(
      {
        rootSurface: {
          resolution: { kind: 'declared', tag: 'input' },
          layout: { kind: 'explicit', targets: {} },
        },
      },
      'react'
    )!;
    expect(() => validateRootSurfaceTemplate(surface, null, true)).not.toThrow();
    expect(() =>
      validateRootSurfaceTemplate(surface, { type: { kind: 'native-control' } }, true)
    ).toThrow(/empty TemplateChildren/);
    const ordinary = resolveRuntimeRootSurface(
      { rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } } },
      'react'
    )!;
    expect(() =>
      validateRootSurfaceTemplate(ordinary, {
        type: 'div',
        children: { type: { kind: 'native-control' } },
      })
    ).toThrow(/cannot declare an explicit/);
  });
});

describe('declared custom-element carriers', () => {
  it('requires an explicit DOM layout instead of guessing an unknown tag default', () => {
    for (const target of targets) {
      const resolution = { kind: 'declared', tag: 'probe-material' } as const;
      expect(
        resolveRuntimeRootSurface(
          {
            rootSurface: {
              resolution,
              layout: { kind: 'explicit', targets: { [target]: 'block' } },
            },
          },
          target
        )
      ).toMatchObject({ tag: 'probe-material', display: 'block', customElementIsSurface: false });
      for (const layout of [{ kind: 'neutral' }, { kind: 'explicit', targets: {} }] as const) {
        expect(() =>
          resolveRuntimeRootSurface({ rootSurface: { resolution, layout } }, target)
        ).toThrow(/no faithful DOM mapping/);
      }
    }
  });
});
