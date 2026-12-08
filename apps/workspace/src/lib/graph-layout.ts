import type { SpecGraph } from '@proto.ui/spec-graph';

import { getEntityTypeOrder } from './entities';

export const GRAPH_VIEWBOX_WIDTH = 820;
export const GRAPH_VIEWBOX_HEIGHT = 580;

export type GraphPoint = { x: number; y: number };

export function getHighlightedGraphIds(graph: SpecGraph, selectedId: string | null): Set<string> {
  if (!selectedId) return new Set(graph.nodes.map((node) => node.id));

  const ids = new Set([selectedId]);

  for (const edge of graph.edges) {
    if (edge.from === selectedId) ids.add(edge.to);
    if (edge.to === selectedId) ids.add(edge.from);
  }

  return ids;
}

export function getVisibleGraphProjection(graph: SpecGraph, selectedId: string | null): SpecGraph {
  if (!selectedId) return graph;

  const visibleIds = getHighlightedGraphIds(graph, selectedId);
  const visibleNodes = graph.nodes.filter((node) => visibleIds.has(node.id));
  const visibleEdges = graph.edges.filter(
    (edge) => visibleIds.has(edge.from) && visibleIds.has(edge.to)
  );

  return {
    nodes: visibleNodes,
    edges: visibleEdges,
  };
}

export function createGraphLayout(
  graph: SpecGraph,
  selectedId: string | null
): Map<string, GraphPoint> {
  const center: GraphPoint = { x: GRAPH_VIEWBOX_WIDTH / 2, y: 280 };
  const layout = new Map<string, GraphPoint>();

  if (graph.nodes.length === 1) {
    layout.set(graph.nodes[0].id, center);
    return layout;
  }

  const nodeIds = new Set(graph.nodes.map((node) => node.id));

  if (selectedId && nodeIds.has(selectedId)) {
    const incoming = new Set<string>();
    const outgoing = new Set<string>();

    for (const edge of graph.edges) {
      if (edge.to === selectedId && edge.from !== selectedId) incoming.add(edge.from);
      if (edge.from === selectedId && edge.to !== selectedId) outgoing.add(edge.to);
    }

    const bidirectional = [...incoming].filter((id) => outgoing.has(id)).sort();
    const left = [...incoming].filter((id) => !outgoing.has(id)).sort();
    const right = [...outgoing].filter((id) => !incoming.has(id)).sort();

    layout.set(selectedId, center);
    placeVerticalGraphGroup(layout, left, 140, 110, 450);
    placeVerticalGraphGroup(layout, right, 680, 110, 450);
    placeHorizontalGraphGroup(layout, bidirectional, 250, 570, 84);

    return layout;
  }

  const levels = createRelationLevels(graph);
  const levelsByValue = new Map<number, SpecGraph['nodes']>();

  for (const node of [...graph.nodes].sort(compareGraphNodes)) {
    const level = levels.get(node.id) ?? 0;
    const nodes = levelsByValue.get(level) ?? [];
    nodes.push(node);
    levelsByValue.set(level, nodes);
  }

  const orderedLevels = [...levelsByValue.keys()].sort((a, b) => a - b);
  const maxLevelIndex = Math.max(orderedLevels.length - 1, 1);

  orderedLevels.forEach((level, levelIndex) => {
    const nodes = levelsByValue.get(level) ?? [];
    const x = 90 + (levelIndex / maxLevelIndex) * 640;
    placeVerticalGraphGroup(
      layout,
      nodes.map((node) => node.id),
      x,
      70,
      510
    );
  });

  return layout;
}

function createRelationLevels(graph: SpecGraph): Map<string, number> {
  const levels = new Map(graph.nodes.map((node) => [node.id, 0]));
  const ids = new Set(graph.nodes.map((node) => node.id));

  for (let index = 0; index < graph.nodes.length; index += 1) {
    let changed = false;

    for (const edge of graph.edges) {
      if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
      const nextLevel = Math.min((levels.get(edge.from) ?? 0) + 1, 6);
      if (nextLevel > (levels.get(edge.to) ?? 0)) {
        levels.set(edge.to, nextLevel);
        changed = true;
      }
    }

    if (!changed) break;
  }

  return levels;
}

function placeVerticalGraphGroup(
  layout: Map<string, GraphPoint>,
  ids: string[],
  x: number,
  minY: number,
  maxY: number
) {
  if (ids.length === 0) return;
  if (ids.length === 1) {
    layout.set(ids[0], { x, y: (minY + maxY) / 2 });
    return;
  }

  const step = (maxY - minY) / (ids.length - 1);
  ids.forEach((id, index) => {
    layout.set(id, { x, y: minY + step * index });
  });
}

function placeHorizontalGraphGroup(
  layout: Map<string, GraphPoint>,
  ids: string[],
  minX: number,
  maxX: number,
  y: number
) {
  if (ids.length === 0) return;
  if (ids.length === 1) {
    layout.set(ids[0], { x: (minX + maxX) / 2, y });
    return;
  }

  const step = (maxX - minX) / (ids.length - 1);
  ids.forEach((id, index) => {
    layout.set(id, { x: minX + step * index, y });
  });
}

function compareGraphNodes(a: SpecGraph['nodes'][number], b: SpecGraph['nodes'][number]) {
  const typeDiff = getEntityTypeOrder(a.type) - getEntityTypeOrder(b.type);
  if (typeDiff !== 0) return typeDiff;
  return a.id.localeCompare(b.id);
}

export function compactSpecId(id: string): string {
  const parts = id.split('-');
  if (parts.length <= 3) return id;

  return `${parts[0]}-${parts.at(-2)}-${parts.at(-1)}`;
}

export function getClippedEdge(
  from: GraphPoint,
  to: GraphPoint,
  fromRadius: number,
  toRadius: number
): { x1: number; y1: number; x2: number; y2: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  if (length === 0) return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };

  const ux = dx / length;
  const uy = dy / length;
  const endPadding = toRadius + 8;
  const totalPadding = fromRadius + endPadding;

  if (length <= totalPadding) {
    const scale = (length * 0.9) / totalPadding;
    const startPad = fromRadius * scale;
    const endPad = endPadding * scale;
    return {
      x1: from.x + ux * startPad,
      y1: from.y + uy * startPad,
      x2: to.x - ux * endPad,
      y2: to.y - uy * endPad,
    };
  }

  return {
    x1: from.x + ux * fromRadius,
    y1: from.y + uy * fromRadius,
    x2: to.x - ux * endPadding,
    y2: to.y - uy * endPadding,
  };
}

export function getGraphNodeRadius(id: string, selectedId: string | null): number {
  return id === selectedId ? 28 : 22;
}
