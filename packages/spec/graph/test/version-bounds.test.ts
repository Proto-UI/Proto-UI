import { buildSpecGraph } from '@proto.ui/spec-graph';
import { validateSpecEntity } from '@proto.ui/spec-schema';
import { describe, expect, it } from 'vitest';

describe('spec graph version range filtering', () => {
  it('excludes relation edges outside the snapshot version range', () => {
    const targetOld = validateSpecEntity({
      id: 'C-OLD-0001',
      type: 'contract',
      title: 'Old target',
      status: 'active',
      since: '0.1.0',
      activeSince: '0.1.0',
    });
    const targetCurrent = validateSpecEntity({
      id: 'C-CURRENT-0001',
      type: 'contract',
      title: 'Current target',
      status: 'active',
      since: '0.1.0',
      activeSince: '0.1.0',
    });
    const targetFuture = validateSpecEntity({
      id: 'C-FUTURE-0001',
      type: 'contract',
      title: 'Future target',
      status: 'active',
      since: '0.1.0',
      activeSince: '0.1.0',
    });
    const source = validateSpecEntity({
      id: 'P-VERSIONED',
      type: 'prototype',
      title: 'Versioned prototype',
      status: 'draft',
      since: '0.1.0',
      dependsOn: {
        contracts: [
          { id: 'C-OLD-0001', since: '0.1.0', until: '0.2.0' },
          { id: 'C-CURRENT-0001', since: '0.2.0', until: '0.3.0' },
          { id: 'C-FUTURE-0001', since: '0.3.0' },
        ],
      },
    });

    const entities = [targetOld, targetCurrent, targetFuture, source];

    const graph01 = buildSpecGraph({
      version: '0.1.0',
      generatedAt: '2026-07-18T00:00:00.000Z',
      entities,
    });
    expect(graph01.edges.map((edge) => edge.to)).toEqual(['C-OLD-0001']);

    const graph02 = buildSpecGraph({
      version: '0.2.0',
      generatedAt: '2026-07-18T00:00:00.000Z',
      entities,
    });
    expect(graph02.edges.map((edge) => edge.to)).toEqual(['C-CURRENT-0001']);

    const graph03 = buildSpecGraph({
      version: '0.3.0',
      generatedAt: '2026-07-18T00:00:00.000Z',
      entities,
    });
    expect(graph03.edges.map((edge) => edge.to)).toEqual(['C-FUTURE-0001']);
  });
});
