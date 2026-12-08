import { useEffect, useMemo, useState } from 'react';

import type { SpecGraph } from '@proto.ui/spec-graph';
import type { SpecEntity } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';
import { formatLocalizedText, renderInlineText } from '../lib/format';
import {
  GRAPH_VIEWBOX_HEIGHT,
  GRAPH_VIEWBOX_WIDTH,
  compactSpecId,
  createGraphLayout,
  getClippedEdge,
  getGraphNodeRadius,
  getVisibleGraphProjection,
  type GraphPoint,
} from '../lib/graph-layout';
import type { Locale } from '../types';

export function GraphPanel(props: {
  entities: SpecEntity[];
  graph: SpecGraph;
  locale: Locale;
  selectedId: string | null;
  t: UiText;
  onSelectEntity(id: string): void;
}) {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  useEffect(() => {
    setHoveredNodeId(null);
  }, [props.selectedId]);
  const visibleGraph = useMemo(
    () => getVisibleGraphProjection(props.graph, props.selectedId),
    [props.graph, props.selectedId]
  );
  const layout = useMemo(
    () => createGraphLayout(visibleGraph, props.selectedId),
    [visibleGraph, props.selectedId]
  );
  const entityById = useMemo(
    () => new Map(props.entities.map((entity) => [entity.id, entity])),
    [props.entities]
  );
  const hoveredEntity = hoveredNodeId ? (entityById.get(hoveredNodeId) ?? null) : null;
  const hoveredPoint = hoveredNodeId ? (layout.get(hoveredNodeId) ?? null) : null;

  return (
    <section className="panel graph-panel">
      <div className="panel-heading">
        <p className="eyebrow">{props.t.explicitRelations}</p>
        <h2>{props.t.graphProjection}</h2>
      </div>
      <div className="graph-canvas" aria-label={props.t.graphProjection}>
        {visibleGraph.edges.length === 0 ? (
          <p className="empty">{props.t.noActiveEdges}</p>
        ) : (
          <svg role="img" viewBox={`0 0 ${GRAPH_VIEWBOX_WIDTH} ${GRAPH_VIEWBOX_HEIGHT}`}>
            <defs>
              <marker
                id="arrowhead"
                markerHeight="6"
                markerUnits="userSpaceOnUse"
                markerWidth="8"
                orient="auto"
                refX="7"
                refY="3"
              >
                <path d="M0,0 L8,3 L0,6 Z" />
              </marker>
            </defs>
            <g className="graph-edges">
              {visibleGraph.edges.map((edge) => {
                const from = layout.get(edge.from);
                const to = layout.get(edge.to);
                if (!from || !to) return null;
                const clipped = getClippedEdge(
                  from,
                  to,
                  getGraphNodeRadius(edge.from, props.selectedId),
                  getGraphNodeRadius(edge.to, props.selectedId)
                );
                const direct =
                  props.selectedId === null ||
                  edge.from === props.selectedId ||
                  edge.to === props.selectedId;

                return (
                  <g className={direct ? 'direct' : 'context'} key={edge.id}>
                    <line
                      markerEnd="url(#arrowhead)"
                      x1={clipped.x1}
                      y1={clipped.y1}
                      x2={clipped.x2}
                      y2={clipped.y2}
                    />
                    <text x={(clipped.x1 + clipped.x2) / 2} y={(clipped.y1 + clipped.y2) / 2}>
                      {props.t.relationKinds[edge.kind]}
                    </text>
                  </g>
                );
              })}
            </g>
            <g className="graph-nodes">
              {visibleGraph.nodes.map((node) => {
                const point = layout.get(node.id);
                if (!point) return null;

                return (
                  <g
                    className={`graph-node type-${node.type} active`}
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    transform={`translate(${point.x} ${point.y})`}
                    onClick={() => {
                      setHoveredNodeId(null);
                      props.onSelectEntity(node.id);
                    }}
                    onFocus={() => setHoveredNodeId(node.id)}
                    onBlur={() => setHoveredNodeId(null)}
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId(null)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setHoveredNodeId(null);
                        props.onSelectEntity(node.id);
                      }
                    }}
                  >
                    <circle r={getGraphNodeRadius(node.id, props.selectedId)} />
                    <title>{node.id}</title>
                    <text>{compactSpecId(node.id)}</text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
        {hoveredEntity && hoveredPoint ? (
          <GraphHoverCard
            entity={hoveredEntity}
            locale={props.locale}
            point={hoveredPoint}
            t={props.t}
          />
        ) : null}
      </div>
      <div className="edge-list">
        {visibleGraph.edges.slice(0, 12).map((edge) => (
          <div className="edge-row" key={edge.id}>
            <span>{edge.from}</span>
            <strong>{props.t.relationKinds[edge.kind]}</strong>
            <span>{edge.to}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function GraphHoverCard(props: {
  entity: SpecEntity;
  locale: Locale;
  point: GraphPoint;
  t: UiText;
}) {
  const placement = props.point.y < 140 ? 'below' : 'above';
  const description = getGraphHoverDescription(props.entity, props.locale);

  return (
    <div
      className={`graph-hover-card is-${placement}`}
      style={{
        left: `${(props.point.x / GRAPH_VIEWBOX_WIDTH) * 100}%`,
        top: `${(props.point.y / GRAPH_VIEWBOX_HEIGHT) * 100}%`,
      }}
    >
      <strong>{props.entity.id}</strong>
      <p className="graph-hover-title">{renderInlineText(props.entity.title)}</p>
      {description ? <p>{renderInlineText(description)}</p> : null}
      <div>
        <span>
          {props.t.criteria}: {props.entity.criteria.length}
        </span>
        <span>
          {props.t.cases}: {props.entity.cases.length}
        </span>
        <span>
          {props.t.openQuestions}: {props.entity.openQuestions.length}
        </span>
      </div>
    </div>
  );
}

function getGraphHoverDescription(entity: SpecEntity, locale: Locale): string {
  if (entity.statement) {
    return formatLocalizedText(entity.statement, locale);
  }

  return entity.summary ?? '';
}
