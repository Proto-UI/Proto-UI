import { filterRelationsForVersion } from '@proto.ui/spec-engine';
import { SPEC_RELATION_KINDS, type SpecEntity } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';
import { getCaseImplementations, sortImplementations } from '../lib/entities';
import { renderInlineText, renderLocalizedText } from '../lib/format';
import type { Locale } from '../types';
import { AdapterProfileSection, AnatomySection } from './EntitySections';
import { OpenQuestionCard } from './OpenQuestionCard';
import { RelationList } from './RelationList';

export function EntityInspector(props: {
  entity: SpecEntity | null;
  entityIdSet: ReadonlySet<string>;
  version: string;
  locale: Locale;
  t: UiText;
  onSelectEntity(id: string): void;
}) {
  if (!props.entity) {
    return <section className="panel">{props.t.noEntity}</section>;
  }

  const entity = props.entity;
  const caseImplementations = getCaseImplementations(entity);
  const sortedImplementations = sortImplementations(entity.implementations);

  return (
    <section className="panel entity-panel">
      <div className="panel-heading">
        <p className="eyebrow">{entity.type}</p>
        <h2>{renderInlineText(entity.title)}</h2>
      </div>
      <dl className="entity-meta">
        <div>
          <dt>{props.t.id}</dt>
          <dd>{entity.id}</dd>
        </div>
        <div>
          <dt>{props.t.status}</dt>
          <dd>{entity.status}</dd>
        </div>
        <div>
          <dt>{props.t.since}</dt>
          <dd>{entity.since}</dd>
        </div>
        {entity.activeSince ? (
          <div>
            <dt>{props.t.activeSince}</dt>
            <dd>{entity.activeSince}</dd>
          </div>
        ) : null}
      </dl>
      {entity.summary ? <p className="summary">{renderInlineText(entity.summary)}</p> : null}
      {entity.statement ? (
        <section className="detail-section">
          <h3>{props.t.statement}</h3>
          <p>{renderLocalizedText(entity.statement, props.locale)}</p>
        </section>
      ) : null}
      {entity.anatomy ? (
        <AnatomySection anatomy={entity.anatomy} locale={props.locale} t={props.t} />
      ) : null}
      {entity.adapterProfile ? (
        <AdapterProfileSection profile={entity.adapterProfile} t={props.t} />
      ) : null}
      {entity.criteria.length > 0 ? (
        <section className="detail-section">
          <h3>{props.t.criteria}</h3>
          <div className="criteria-list">
            {entity.criteria.map((criterion) => (
              <article
                className="criterion-row"
                data-criterion-id={criterion.id}
                key={criterion.id}
              >
                <strong>{criterion.id}</strong>
                <p>{renderLocalizedText(criterion.text, props.locale)}</p>
                {criterion.rationale ? (
                  <p className="rationale">
                    <span>{props.t.rationale}: </span>
                    {renderLocalizedText(criterion.rationale, props.locale)}
                  </p>
                ) : null}
                <RelationList
                  compact
                  relations={filterRelationsForVersion(criterion.dependsOn, props.version)}
                  entityIdSet={props.entityIdSet}
                  title={props.t.relationKinds.dependsOn}
                  t={props.t}
                  onSelectEntity={props.onSelectEntity}
                />
                <RelationList
                  compact
                  relations={filterRelationsForVersion(criterion.references, props.version)}
                  entityIdSet={props.entityIdSet}
                  title={props.t.relationKinds.references}
                  t={props.t}
                  onSelectEntity={props.onSelectEntity}
                />
              </article>
            ))}
          </div>
        </section>
      ) : null}
      {entity.openQuestions.length > 0 ? (
        <section className="detail-section">
          <h3>{props.t.openQuestions}</h3>
          <div className="issue-list compact">
            {entity.openQuestions.map((question) => (
              <OpenQuestionCard
                key={question.id}
                question={question}
                showContext
                entityIdSet={props.entityIdSet}
                locale={props.locale}
                t={props.t}
                onSelectEntity={props.onSelectEntity}
              />
            ))}
          </div>
        </section>
      ) : null}
      {entity.cases.length > 0 ? (
        <section className="detail-section">
          <h3>{props.t.cases}</h3>
          <div className="criteria-list">
            {entity.cases.map((testCase) => {
              const coveredBy = caseImplementations.get(testCase.id);
              return (
                <article className="criterion-row" key={testCase.id}>
                  <strong>{testCase.id}</strong>
                  <p>{renderInlineText(testCase.title)}</p>
                  <p className="rationale">
                    <span>{props.t.expectation}: </span>
                    {renderInlineText(testCase.expectation)}
                  </p>
                  {testCase.covers.length > 0 ? (
                    <p className="rationale">
                      <span>{props.t.covers}: </span>
                      {testCase.covers.join(', ')}
                    </p>
                  ) : null}
                  {coveredBy && coveredBy.length > 0 ? (
                    <CaseCoverageList
                      label={props.t.coveredBy}
                      implementations={coveredBy}
                      t={props.t}
                    />
                  ) : null}
                  {testCase.notes.length > 0 ? (
                    <ul className="case-notes">
                      {testCase.notes.map((note) => (
                        <li key={note}>{renderInlineText(note)}</li>
                      ))}
                    </ul>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
      {entity.implementations.length > 0 ? (
        <section className="detail-section">
          <h3>{props.t.implementations}</h3>
          <div className="implementation-list">
            {sortedImplementations.map((implementation) => (
              <article
                className={`implementation-card status-${implementation.status} ${
                  implementation.required ? 'is-primary' : 'is-supporting'
                }`}
                key={implementation.id}
              >
                <div className="implementation-header">
                  <strong>{implementation.id}</strong>
                  <div className="implementation-tags">
                    <span className="kind-badge">
                      {props.t.implementationKinds[implementation.kind]}
                    </span>
                    <span className={`status-badge status-${implementation.status}`}>
                      {props.t.implementationStatuses[implementation.status]}
                    </span>
                    <span
                      className={implementation.required ? 'primary-badge' : 'supporting-badge'}
                    >
                      {implementation.required ? props.t.primary : props.t.supporting}
                    </span>
                  </div>
                </div>
                {implementation.path ? (
                  <p className="implementation-path">
                    <span>{props.t.path}</span>
                    <code>{implementation.path}</code>
                  </p>
                ) : null}
                <ImplementationChipGroup
                  label={props.t.consumes}
                  values={implementation.consumesCases}
                />
                <ImplementationChipGroup
                  label={props.t.exercises}
                  values={implementation.exercises}
                />
                {implementation.notes.length > 0 ? (
                  <div className="implementation-notes">
                    <span>{props.t.notes}</span>
                    <ul>
                      {implementation.notes.map((note) => (
                        <li key={note}>{renderInlineText(note)}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
      <section className="detail-section">
        <h3>{props.t.relationships}</h3>
        {SPEC_RELATION_KINDS.map((relationKind) => (
          <RelationList
            key={relationKind}
            title={props.t.relationKinds[relationKind]}
            relations={filterRelationsForVersion(entity[relationKind], props.version)}
            entityIdSet={props.entityIdSet}
            t={props.t}
            onSelectEntity={props.onSelectEntity}
          />
        ))}
      </section>
    </section>
  );
}

function CaseCoverageList(props: {
  label: string;
  implementations: SpecEntity['implementations'];
  t: UiText;
}) {
  return (
    <div className="case-coverage">
      <span>{props.label}</span>
      <div>
        {props.implementations.map((implementation) => (
          <span
            className={`coverage-chip ${implementation.required ? 'is-primary' : 'is-supporting'}`}
            key={implementation.id}
          >
            <code>{implementation.id}</code>
            <small>{props.t.implementationStatuses[implementation.status]}</small>
            <small>{implementation.required ? props.t.primary : props.t.supporting}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

function ImplementationChipGroup(props: { label: string; values: string[] }) {
  if (props.values.length === 0) return null;

  return (
    <div className="implementation-chip-group">
      <span>{props.label}</span>
      <div>
        {props.values.map((value) => (
          <code key={value}>{value}</code>
        ))}
      </div>
    </div>
  );
}
