import { isValidElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SpecGraph } from '@proto.ui/spec-graph';
import {
  SPEC_ENTITY_PREFIXES,
  validateSpecEntity,
  type SpecEntity,
  type SpecTestImplementation,
} from '@proto.ui/spec-schema';

import {
  getCaseImplementations,
  getEntityScopeKey,
  getEntityTypeOrder,
  getEntityTypeSectionId,
  getOrderedEntityTypes,
  getScopeKey,
  getSpecScope,
  groupEntitiesByScope,
  groupEntitiesByType,
  sortImplementations,
} from '../src/lib/entities';
import {
  formatCardinality,
  formatLocalizedText,
  formatPartialCardinality,
  renderInlineText,
  renderLocalizedText,
} from '../src/lib/format';
import {
  GRAPH_VIEWBOX_HEIGHT,
  GRAPH_VIEWBOX_WIDTH,
  compactSpecId,
  createGraphLayout,
  getClippedEdge,
  getGraphNodeRadius,
  getHighlightedGraphIds,
  getVisibleGraphProjection,
} from '../src/lib/graph-layout';
import {
  getEntityIdFromLocation,
  scrollEntityTypeIntoView,
  writeEntityRoute,
} from '../src/lib/routing';

function makeEntity(
  id: string,
  type: SpecEntity['type'],
  extra: Record<string, unknown> = {}
): SpecEntity {
  return validateSpecEntity({
    id,
    type,
    title: id,
    status: 'draft',
    since: '0.2.0',
    ...extra,
  });
}

describe('lib/entities', () => {
  it('reuses SPEC_ENTITY_PREFIXES and orders entity types canonically', () => {
    const version = makeEntity('V-RELEASE-0001', 'version', {
      release: {
        version: '0.2.0',
        channel: 'stable',
        gitTag: 'v0.2.0',
        npmDistTag: 'latest',
        packageVersionPolicy: 'exact',
        packageScope: 'public-@proto.ui',
      },
    });
    const mod = makeEntity('M-STATE-0001', 'module');
    const contract = makeEntity('C-STATE-0001', 'contract');
    const proto = makeEntity('P-BUTTON', 'prototype');
    const test = makeEntity('T-STATE-0001', 'test');

    const grouped = groupEntitiesByType([version, mod, contract, proto, test]);
    expect(getOrderedEntityTypes(grouped)).toEqual([
      'contract',
      'prototype',
      'test',
      'module',
      'version',
    ]);
    expect(getEntityTypeOrder('contract')).toBeLessThan(getEntityTypeOrder('prototype'));
    expect(getEntityTypeOrder('prototype')).toBeLessThan(getEntityTypeOrder('test'));
    expect(SPEC_ENTITY_PREFIXES['host-cap']).toBe('HC');
  });

  it('derives scopes, scope keys, and section IDs', () => {
    expect(getSpecScope('C-A11Y-PART-0001')).toBe('C-A11Y-PART');
    expect(getSpecScope('C-STATE-0001')).toBe('C-STATE');
    expect(getSpecScope('P-BUTTON')).toBe('P-BUTTON');

    const entity = makeEntity('C-A11Y-PART-0002', 'contract');
    expect(getScopeKey('contract', 'C-A11Y-PART')).toBe('contract:C-A11Y-PART');
    expect(getEntityScopeKey(entity)).toBe('contract:C-A11Y-PART');
    expect(getEntityTypeSectionId('host-cap')).toBe('entity-section-host-cap');
  });

  it('groups entities by scope and sorts scopes and entities deterministically', () => {
    const entities = [
      makeEntity('C-STATE-0002', 'contract'),
      makeEntity('C-A11Y-0002', 'contract'),
      makeEntity('C-STATE-0001', 'contract'),
      makeEntity('C-A11Y-0001', 'contract'),
    ];

    const scopes = groupEntitiesByScope(entities);
    expect(scopes.map((scope) => scope.name)).toEqual(['C-A11Y', 'C-STATE']);
    expect(scopes[0].entities.map((entity) => entity.id)).toEqual(['C-A11Y-0001', 'C-A11Y-0002']);
    expect(scopes[1].entities.map((entity) => entity.id)).toEqual(['C-STATE-0001', 'C-STATE-0002']);
  });

  it('sorts implementations with primary first and maps case coverage', () => {
    const implementations: SpecTestImplementation[] = [
      {
        id: 'impl-z',
        kind: 'module-test',
        status: 'passing',
        required: false,
        consumesCases: ['T-STATE-0001-CASE-A'],
        exercises: [],
        notes: [],
      },
      {
        id: 'impl-b',
        kind: 'runtime-test',
        status: 'passing',
        required: true,
        consumesCases: ['T-STATE-0001-CASE-A', 'T-STATE-0001-CASE-B'],
        exercises: [],
        notes: [],
      },
      {
        id: 'impl-a',
        kind: 'adapter-test',
        status: 'planned',
        required: true,
        consumesCases: ['T-STATE-0001-CASE-A'],
        exercises: [],
        notes: [],
      },
    ];

    const sorted = sortImplementations(implementations);
    expect(sorted.map((item) => item.id)).toEqual(['impl-a', 'impl-b', 'impl-z']);
    // Does not mutate input array
    expect(implementations.map((item) => item.id)).toEqual(['impl-z', 'impl-b', 'impl-a']);

    const byCase = getCaseImplementations({ implementations });
    expect(byCase.get('T-STATE-0001-CASE-A')?.map((item) => item.id)).toEqual([
      'impl-a',
      'impl-b',
      'impl-z',
    ]);
    expect(byCase.get('T-STATE-0001-CASE-B')?.map((item) => item.id)).toEqual(['impl-b']);
    expect(byCase.get('T-STATE-0001-CASE-MISSING')).toBeUndefined();
  });
});

describe('lib/graph-layout', () => {
  const sampleGraph: SpecGraph = {
    nodes: [
      { id: 'C-A-0001', type: 'contract', title: 'A', status: 'active' },
      { id: 'C-B-0001', type: 'contract', title: 'B', status: 'active' },
      { id: 'M-C-0001', type: 'module', title: 'C', status: 'active' },
      { id: 'T-D-0001', type: 'test', title: 'D', status: 'draft' },
      { id: 'D-E-0001', type: 'decision', title: 'E', status: 'draft' },
    ],
    edges: [
      {
        id: 'e1',
        from: 'C-A-0001',
        to: 'C-B-0001',
        kind: 'dependsOn',
        relation: 'contracts',
        anchors: [],
      },
      {
        id: 'e2',
        from: 'C-B-0001',
        to: 'M-C-0001',
        kind: 'references',
        relation: 'modules',
        anchors: [],
      },
      {
        id: 'e3',
        from: 'C-B-0001',
        to: 'T-D-0001',
        kind: 'relates',
        relation: 'tests',
        anchors: [],
      },
      {
        id: 'e4',
        from: 'T-D-0001',
        to: 'C-B-0001',
        kind: 'verifies',
        relation: 'contracts',
        anchors: [],
      },
      {
        id: 'e5',
        from: 'M-C-0001',
        to: 'D-E-0001',
        kind: 'references',
        relation: 'decisions',
        anchors: [],
      },
    ],
  };

  it('exports expected viewBox dimensions and node radii', () => {
    expect(GRAPH_VIEWBOX_WIDTH).toBe(820);
    expect(GRAPH_VIEWBOX_HEIGHT).toBe(580);
    expect(getGraphNodeRadius('C-B-0001', 'C-B-0001')).toBe(28);
    expect(getGraphNodeRadius('C-A-0001', 'C-B-0001')).toBe(22);
    expect(getGraphNodeRadius('C-A-0001', null)).toBe(22);
  });

  it('computes highlighted IDs and visible graph projection for selected or unselected state', () => {
    expect([...getHighlightedGraphIds(sampleGraph, null)]).toHaveLength(5);
    expect(getVisibleGraphProjection(sampleGraph, null)).toBe(sampleGraph);

    const highlighted = getHighlightedGraphIds(sampleGraph, 'C-B-0001');
    expect([...highlighted].sort()).toEqual(['C-A-0001', 'C-B-0001', 'M-C-0001', 'T-D-0001']);
    expect(highlighted.has('D-E-0001')).toBe(false);

    const visible = getVisibleGraphProjection(sampleGraph, 'C-B-0001');
    expect(visible.nodes.map((node) => node.id)).toEqual([
      'C-A-0001',
      'C-B-0001',
      'M-C-0001',
      'T-D-0001',
    ]);
    expect(visible.edges.map((edge) => edge.id)).toEqual(['e1', 'e2', 'e3', 'e4']);
  });

  it('lays out a single node at center', () => {
    const singleGraph: SpecGraph = {
      nodes: [sampleGraph.nodes[0]],
      edges: [],
    };
    const layout = createGraphLayout(singleGraph, 'C-A-0001');
    expect(layout.get('C-A-0001')).toEqual({ x: 410, y: 280 });
  });

  it('lays out selected neighborhood into center, incoming left, outgoing right, and bidirectional top', () => {
    const visible = getVisibleGraphProjection(sampleGraph, 'C-B-0001');
    const layout = createGraphLayout(visible, 'C-B-0001');

    expect(layout.get('C-B-0001')).toEqual({ x: 410, y: 280 });
    expect(layout.get('C-A-0001')).toEqual({ x: 140, y: 280 });
    expect(layout.get('M-C-0001')).toEqual({ x: 680, y: 280 });
    expect(layout.get('T-D-0001')).toEqual({ x: 410, y: 84 });
  });

  it('lays out unselected multi-node graphs across relation levels without hanging on cycles', () => {
    const layout = createGraphLayout(sampleGraph, null);
    expect(layout.size).toBe(sampleGraph.nodes.length);

    const a = layout.get('C-A-0001')!;
    const b = layout.get('C-B-0001')!;
    expect(a.x).toBeLessThan(b.x);
  });

  it('clips edges by node radii plus arrowhead padding and handles zero-length edges', () => {
    const clipped = getClippedEdge({ x: 100, y: 200 }, { x: 300, y: 200 }, 22, 28);
    expect(clipped).toEqual({
      x1: 122,
      y1: 200,
      x2: 264,
      y2: 200,
    });

    const degenerate = getClippedEdge({ x: 50, y: 50 }, { x: 50, y: 50 }, 22, 22);
    expect(degenerate).toEqual({ x1: 50, y1: 50, x2: 50, y2: 50 });
  });

  it('compacts long spec IDs while keeping short IDs unchanged', () => {
    expect(compactSpecId('P-BUTTON')).toBe('P-BUTTON');
    expect(compactSpecId('C-STATE-0001')).toBe('C-STATE-0001');
    expect(compactSpecId('C-A11Y-PART-RELATIONSHIP-0001')).toBe('C-RELATIONSHIP-0001');
  });
});

describe('lib/format', () => {
  it('selects localized text with locale preference and fallback', () => {
    expect(formatLocalizedText('plain', 'zh')).toBe('plain');
    expect(formatLocalizedText({ en: 'English', 'zh-CN': '中文' }, 'zh')).toBe('中文');
    expect(formatLocalizedText({ en: 'English', 'zh-CN': '中文' }, 'en')).toBe('English');
    expect(formatLocalizedText({ en: 'Only EN' }, 'zh')).toBe('Only EN');
    expect(formatLocalizedText({ 'zh-CN': '仅中文' }, 'en')).toBe('仅中文');
    expect(formatLocalizedText({}, 'en')).toBe('');
  });

  it('renders inline backtick spans as <code> elements', () => {
    const rendered = renderInlineText('Use `def.state` with `watch` hook.');
    expect(Array.isArray(rendered)).toBe(true);
    const parts = rendered as Array<string | ReactElement<{ children: string }>>;
    expect(parts[0]).toBe('Use ');
    expect(isValidElement(parts[1])).toBe(true);
    expect((parts[1] as ReactElement<{ children: string }>).type).toBe('code');
    expect((parts[1] as ReactElement<{ children: string }>).props.children).toBe('def.state');
    expect(parts[2]).toBe(' with ');
    expect((parts[3] as ReactElement<{ children: string }>).props.children).toBe('watch');
    expect(parts[4]).toBe(' hook.');

    const localized = renderLocalizedText(
      { en: 'Call `setup()`', 'zh-CN': '调用 `setup()`' },
      'zh'
    ) as Array<string | ReactElement<{ children: string }>>;
    expect(localized[0]).toBe('调用 ');
    expect((localized[1] as ReactElement<{ children: string }>).props.children).toBe('setup()');
  });

  it('formats full and partial anatomy cardinalities', () => {
    expect(formatCardinality({ min: 1, max: 1 })).toBe('1..1');
    expect(formatCardinality({ min: 0, max: '*' })).toBe('0..*');
    expect(formatPartialCardinality({ min: 1 })).toBe('1..*');
    expect(formatPartialCardinality({ max: 3 })).toBe('*..3');
    expect(formatPartialCardinality({})).toBe('*..*');
  });
});

describe('lib/routing', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('extracts known entity IDs from hash routes and rejects invalid or unknown hashes', () => {
    const entities = [{ id: 'C-STATE-0001' }, { id: 'P-BUTTON' }];

    expect(getEntityIdFromLocation(entities, '#/entities/C-STATE-0001')).toBe('C-STATE-0001');
    expect(getEntityIdFromLocation(entities, '#/entities/C-STATE-0001?foo=bar')).toBeNull();
    expect(getEntityIdFromLocation(entities, '#/entities/C-UNKNOWN-9999')).toBeNull();
    expect(getEntityIdFromLocation(entities, '#/other/C-STATE-0001')).toBeNull();
    expect(getEntityIdFromLocation(entities, '#/entities/%E0%A4%A')).toBeNull();

    window.history.replaceState(null, '', '#/entities/P-BUTTON');
    expect(getEntityIdFromLocation(entities)).toBe('P-BUTTON');
  });

  it('writes entity hash route via history.pushState only when changed', () => {
    const pushSpy = vi.spyOn(window.history, 'pushState');

    writeEntityRoute('C-STATE-0001');
    expect(window.location.hash).toBe('#/entities/C-STATE-0001');
    expect(pushSpy).toHaveBeenCalledTimes(1);

    writeEntityRoute('C-STATE-0001');
    expect(pushSpy).toHaveBeenCalledTimes(1);
  });

  it('scrolls the matching entity type section into view when present', () => {
    const section = document.createElement('section');
    section.id = getEntityTypeSectionId('contract');
    const scrollIntoView = vi.fn();
    section.scrollIntoView = scrollIntoView;
    document.body.appendChild(section);

    scrollEntityTypeIntoView('contract');
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'start',
      behavior: 'smooth',
    });

    // Missing section is a safe no-op
    expect(() => scrollEntityTypeIntoView('adapter')).not.toThrow();
  });
});
