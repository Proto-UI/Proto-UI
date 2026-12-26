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
    const normalized = normalizeRootSurfaceContract({
      resolution: { kind: 'materialized' },
      layout: { kind: 'neutral' },
    });
    expect(normalized).toEqual({
      resolution: { kind: 'materialized' },
      layout: { kind: 'neutral' },
    });
    expect(Object.isFrozen(normalized)).toBe(true);
    expect(rootSurfaceIssue({ kind: 'transparent' })).toContain('no option');
    expect(
      rootSurfaceIssue({
        resolution: { kind: 'materialized' },
        layout: { kind: 'neutral' },
        transparent: true,
      })
    ).toContain('no option');
  });

  it('keeps neutral layout explicit while resolving one embodied carrier per target', () => {
    const neutral = { resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } } as const;
    const react = resolveRootSurface(neutral, 'react');
    const webComponents = resolveRootSurface(neutral, 'web-components');
    const gpui = resolveRootSurface(neutral, 'gpui');
    const wcHost = resolveRootSurface(
      { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      'web-components'
    );
    expect(react).toMatchObject({ resolution: { kind: 'materialized' }, layout: 'contents' });
    expect(webComponents).toMatchObject({
      resolution: { kind: 'materialized' },
      layout: 'contents',
      shell: 'separate',
      splitSurface: true,
    });
    expect(wcHost).toMatchObject({
      resolution: { kind: 'host' },
      layout: 'contents',
      shell: 'same',
      splitSurface: false,
    });
    expect(gpui).toMatchObject({ resolution: { kind: 'materialized' }, layout: 'boxless' });
    expect(rootSurfaceCarrierKind(webComponents as Exclude<typeof webComponents, string>)).toBe(
      'element'
    );
  });

  it('maps declared native tags per target instead of using the native-control sentinel', () => {
    for (const tag of ['button', 'input', 'textarea', 'select', 'tr', 'td', 'th', 'li', 'option']) {
      const result = resolveRootSurface(
        {
          resolution: { kind: 'declared', tag },
          layout: { kind: 'explicit', targets: {} },
        },
        'react'
      );
      expect(result).toMatchObject({ resolution: { kind: 'declared', tag } });
      expect(typeof result).toBe('object');
      if (typeof result !== 'string') {
        expect(result.layout).not.toBe('contents');
        expect(rootSurfaceCarrierKind(result)).toBe(
          ['button', 'input', 'textarea', 'select', 'option'].includes(tag)
            ? 'native-control'
            : 'element'
        );
      }
    }
    expect(
      resolveRootSurface(
        { resolution: { kind: 'declared', tag: 'tr' }, layout: { kind: 'explicit', targets: {} } },
        'gpui'
      )
    ).toMatchObject({ layout: 'row' });
  });

  it('does not allow neutral defaults for native content-model or root-capability surfaces', () => {
    expect(
      rootSurfaceIssue({ resolution: { kind: 'declared', tag: 'tr' }, layout: { kind: 'neutral' } })
    ).toContain('requires an explicit');
    expect(
      rootSurfaceIssue({
        resolution: { kind: 'materialized' },
        contentModel: 'table-row',
        layout: { kind: 'neutral' },
      })
    ).toContain('contentModel');
    const neutral = contract({ resolution: { kind: 'materialized' }, layout: { kind: 'neutral' } });
    expect(
      rootSurfaceCapabilityIssue({
        ...body(neutral),
        capabilities: [{ kind: 'focus', source } as never],
      })
    ).toContain('non-neutral');
    expect(
      rootSurfaceCapabilityIssue({
        ...body(neutral),
        connections: [{ scope: 'global', event: 'pointer.move', fn: 'global', source } as never],
      })
    ).toBeUndefined();
    expect(
      rootSurfaceCapabilityIssue({
        ...body(neutral),
        connections: [{ event: 'pointer.up', fn: 'local', source } as never],
      })
    ).toContain('non-neutral');
  });

  it('rejects missing target mappings instead of inferring from template shape', () => {
    const explicit = {
      resolution: { kind: 'materialized' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    } as const;
    expect(resolveRootSurface(explicit, 'react')).toMatchObject({ layout: 'block' });
    expect(resolveRootSurface(explicit, 'vue3')).toContain('no explicit layout mapping');
  });
});
