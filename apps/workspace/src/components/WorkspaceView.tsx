import { useEffect, useMemo, useState } from 'react';

import type { SpecLifecycleReport, SpecSnapshot, SpecSnapshotDiff } from '@proto.ui/spec-engine';
import type { SpecGraph } from '@proto.ui/spec-graph';
import type { SpecEntity } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';
import {
  SPEC_ENTITY_PREFIXES,
  getEntityScopeKey,
  getEntityTypeSectionId,
  getOrderedEntityTypes,
  getScopeKey,
  groupEntitiesByScope,
  groupEntitiesByType,
} from '../lib/entities';
import { renderInlineText } from '../lib/format';
import { scrollEntityTypeIntoView } from '../lib/routing';
import type { Locale, SpecWorkspaceDataset } from '../types';
import { DiffPanel } from './DiffPanel';
import { EntityInspector } from './EntityInspector';
import { GraphPanel } from './GraphPanel';
import { IssuesPanel } from './IssuesPanel';
import { LifecyclePanel } from './LifecyclePanel';
import { OpenQuestionsPanel } from './OpenQuestionsPanel';

export function WorkspaceView(props: {
  dataset: SpecWorkspaceDataset;
  snapshot: SpecSnapshot;
  snapshotEntityIds: ReadonlySet<string>;
  diff: SpecSnapshotDiff;
  graph: SpecGraph;
  lifecycleReport: SpecLifecycleReport | null;
  selectedEntity: SpecEntity | null;
  selectedId: string | null;
  locale: Locale;
  t: UiText;
  fromVersion: string;
  toVersion: string;
  onSelectEntity(id: string): void;
  onSelectLocale(locale: Locale): void;
  onSelectFromVersion(version: string): void;
  onSelectToVersion(version: string): void;
}) {
  const typeSummaries = useMemo(() => {
    const entityGroups = groupEntitiesByType(props.snapshot.entities);
    return getOrderedEntityTypes(entityGroups).map((type) => {
      const entities = entityGroups[type] ?? [];
      return {
        type,
        entities,
        scopes: groupEntitiesByScope(entities),
      };
    });
  }, [props.snapshot.entities]);

  const { criteriaCount, openQuestionCount } = useMemo(
    () =>
      props.snapshot.entities.reduce(
        (counts, entity) => {
          counts.criteriaCount += entity.criteria.length;
          counts.openQuestionCount += entity.openQuestions.length;
          return counts;
        },
        { criteriaCount: 0, openQuestionCount: 0 }
      ),
    [props.snapshot.entities]
  );

  const [expandedScopes, setExpandedScopes] = useState<Set<string>>(new Set());
  const selectedEntity = props.selectedEntity;

  useEffect(() => {
    if (!selectedEntity) return;

    const scopeKey = getEntityScopeKey(selectedEntity);
    setExpandedScopes((previous) => {
      if (previous.has(scopeKey)) return previous;
      const next = new Set(previous);
      next.add(scopeKey);
      return next;
    });
  }, [selectedEntity]);

  const toggleScope = (scopeKey: string) => {
    setExpandedScopes((previous) => {
      const next = new Set(previous);
      if (next.has(scopeKey)) next.delete(scopeKey);
      else next.add(scopeKey);
      return next;
    });
  };

  return (
    <main className="workspace-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <div>
            <p className="eyebrow">Proto UI</p>
            <h1>{props.t.appTitle}</h1>
          </div>
          <span className="version-pill">{props.toVersion}</span>
        </div>

        <div className="language-control" aria-label={props.t.language}>
          <button
            className={props.locale === 'zh' ? 'active' : ''}
            type="button"
            onClick={() => props.onSelectLocale('zh')}
          >
            中文
          </button>
          <button
            className={props.locale === 'en' ? 'active' : ''}
            type="button"
            onClick={() => props.onSelectLocale('en')}
          >
            English
          </button>
        </div>

        <div className="version-controls">
          <label>
            <span>{props.t.from}</span>
            <select
              value={props.fromVersion}
              onChange={(event) => props.onSelectFromVersion(event.target.value)}
            >
              {props.dataset.versions.map((version) => (
                <option key={version}>{version}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{props.t.to}</span>
            <select
              value={props.toVersion}
              onChange={(event) => props.onSelectToVersion(event.target.value)}
            >
              {props.dataset.versions.map((version) => (
                <option key={version}>{version}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="entity-jumpbar" aria-label={props.t.quickJump}>
          {typeSummaries.map(({ type, entities }) => (
            <button
              className={selectedEntity?.type === type ? 'active' : ''}
              key={type}
              title={props.t.entityTypes[type] ?? type}
              type="button"
              onClick={() => scrollEntityTypeIntoView(type)}
            >
              <span>{SPEC_ENTITY_PREFIXES[type]}</span>
              <small>{entities.length}</small>
            </button>
          ))}
        </div>

        <nav className="entity-nav" aria-label={props.t.navLabel}>
          {typeSummaries.map(({ type, entities, scopes }) => (
            <section id={getEntityTypeSectionId(type)} key={type}>
              <h2>
                {props.t.entityTypes[type] ?? type}
                <span>{entities.length}</span>
              </h2>
              {scopes.map((scope) => {
                const scopeKey = getScopeKey(type, scope.name);
                const expanded = expandedScopes.has(scopeKey);
                const selectedInScope = scope.entities.some(
                  (entity) => entity.id === props.selectedId
                );

                return (
                  <div className="entity-scope" key={scopeKey}>
                    <button
                      aria-expanded={expanded}
                      className={`scope-toggle ${selectedInScope ? 'active' : ''}`}
                      type="button"
                      onClick={() => toggleScope(scopeKey)}
                    >
                      <span>{scope.name}</span>
                      <small>{scope.entities.length}</small>
                    </button>
                    {expanded ? (
                      <div className="scope-entities">
                        {scope.entities.map((entity) => (
                          <button
                            className={
                              entity.id === props.selectedId ? 'entity-link active' : 'entity-link'
                            }
                            key={entity.id}
                            type="button"
                            onClick={() => props.onSelectEntity(entity.id)}
                          >
                            <strong>{entity.id}</strong>
                            <span>{renderInlineText(entity.title)}</span>
                            {entity.openQuestions.length > 0 ? (
                              <em>{entity.openQuestions.length}</em>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </section>
          ))}
        </nav>
      </aside>

      <section className="content">
        <header className="topbar">
          <SummaryMetric label={props.t.entities} value={props.snapshot.entities.length} />
          <SummaryMetric label={props.t.graphNodes} value={props.graph.nodes.length} />
          <SummaryMetric label={props.t.graphEdges} value={props.graph.edges.length} />
          <SummaryMetric label={props.t.criteria} value={criteriaCount} />
          <SummaryMetric
            label={props.t.openQuestions}
            value={openQuestionCount}
            tone={openQuestionCount > 0 ? 'warn' : 'ok'}
          />
          <SummaryMetric
            label={props.t.issues}
            value={props.dataset.issues.length}
            tone={props.dataset.issues.length > 0 ? 'warn' : 'ok'}
          />
        </header>

        <section className="main-grid">
          <LifecyclePanel
            report={props.lifecycleReport}
            selectedId={props.selectedId}
            locale={props.locale}
            t={props.t}
            onSelectEntity={props.onSelectEntity}
          />
          <EntityInspector
            entity={props.selectedEntity}
            entityIdSet={props.snapshotEntityIds}
            version={props.snapshot.version}
            locale={props.locale}
            t={props.t}
            onSelectEntity={props.onSelectEntity}
          />
          <DiffPanel diff={props.diff} t={props.t} />
          <GraphPanel
            entities={props.snapshot.entities}
            graph={props.graph}
            locale={props.locale}
            selectedId={props.selectedId}
            t={props.t}
            onSelectEntity={props.onSelectEntity}
          />
          <OpenQuestionsPanel
            entities={props.snapshot.entities}
            entityIdSet={props.snapshotEntityIds}
            locale={props.locale}
            t={props.t}
            onSelectEntity={props.onSelectEntity}
          />
          <IssuesPanel issues={props.dataset.issues} t={props.t} />
        </section>
      </section>
    </main>
  );
}

function SummaryMetric(props: { label: string; value: number; tone?: 'ok' | 'warn' }) {
  return (
    <div className={`metric ${props.tone ?? ''}`}>
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
}
