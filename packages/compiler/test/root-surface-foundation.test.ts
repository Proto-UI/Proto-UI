import { describe, expect, it } from 'vitest';
import {
  normalizeRootSurfaceContract,
  rootSurfaceIssue,
  type RootSurfaceContract,
} from '../../core/src/root-surface.ts';
import {
  resolveRootSurface,
  rootSurfaceCapabilityIssue,
  rootSurfaceCarrierKind,
} from '../src/root-surface.ts';
import type { ComponentBody, RootSurfaceIR } from '../src/ir.ts';

const source = { file: 'root-surface.test.ts', start: 0, end: 1 };

function body(
  rootSurface?: RootSurfaceIR
): Pick<ComponentBody, 'capabilities' | 'connections' | 'rootSurface'> {
  return { capabilities: [], ...(rootSurface === undefined ? {} : { rootSurface }) };
}

function contract(value: RootSurfaceContract): RootSurfaceIR {
  return { ...value, source };
}

describe('Root Surface contract foundation', () => {
  it('normalizes an explicit neutral declaration and rejects transparent or unknown options', () => {
    const normalized = normalizeRootSurfaceContract({ layout: { kind: 'neutral' } });
    expect(normalized).toEqual({ layout: { kind: 'neutral' } });
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(rootSurfaceIssue({ kind: 'transparent' })).toContain('no option');
    expect(rootSurfaceIssue({ layout: { kind: 'neutral' }, transparent: true })).toContain(
      'no option'
    );
  });

  it('keeps neutral layout explicit while resolving one embodied carrier per target', () => {
    const neutral = { layout: { kind: 'neutral' } } as const;
    const react = resolveRootSurface(neutral, 'react');
    const webComponents = resolveRootSurface(neutral, 'web-components');
    const gpui = resolveRootSurface(neutral, 'gpui');
    expect(react).toMatchObject({ resolution: { kind: 'materialized' }, layout: 'contents' });
    expect(webComponents).toMatchObject({ resolution: { kind: 'host' }, layout: 'contents' });
    expect(gpui).toMatchObject({ resolution: { kind: 'materialized' }, layout: 'boxless' });
    expect(rootSurfaceCarrierKind(webComponents as Exclude<typeof webComponents, string>)).toBe(
      'element'
    );
  });

  it('does not allow neutral defaults for native content-model or root-capability surfaces', () => {
    expect(rootSurfaceIssue({ tag: 'tr', layout: { kind: 'neutral' } })).toContain(
      'requires an explicit'
    );
    expect(rootSurfaceIssue({ contentModel: 'table-row', layout: { kind: 'neutral' } })).toContain(
      'contentModel'
    );
    const neutral = contract({ layout: { kind: 'neutral' } });
    expect(
      rootSurfaceCapabilityIssue({
        ...body(neutral),
        capabilities: [{ kind: 'focus', source } as never],
      })
    ).toContain('non-neutral');
  });

  it('rejects missing target mappings instead of inferring from template shape', () => {
    const explicit = { layout: { kind: 'explicit', targets: { react: 'block' } } } as const;
    expect(resolveRootSurface(explicit, 'react')).toMatchObject({ layout: 'block' });
    expect(resolveRootSurface(explicit, 'vue3')).toContain('no explicit layout mapping');
  });
});
