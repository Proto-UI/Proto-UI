import type { SpecLifecycleReport } from '@proto.ui/spec-engine';

import type { UiText } from '../i18n';
import { renderLocalizedText } from '../lib/format';
import type { Locale } from '../types';

export function LifecyclePanel(props: {
  report: SpecLifecycleReport | null;
  selectedId: string | null;
  locale: Locale;
  t: UiText;
  onSelectEntity(id: string): void;
}) {
  const report = props.report;
  const selected = report?.rows.find((row) => row.entityId === props.selectedId);

  return (
    <section className="panel work-panel lifecycle-panel" aria-label={props.t.lifecycleReview}>
      <div className="panel-heading">
        <h2>{props.t.lifecycleReview}</h2>
      </div>
      {!report ? (
        <p className="empty">{props.t.lifecycleUnavailable}</p>
      ) : (
        <>
          <p className="summary">
            {report.version} · {props.t.lifecycleBasis}
          </p>
          <dl className="entity-meta">
            <div>
              <dt>{props.t.recordedDispositions}</dt>
              <dd>
                {report.summary.reviewedDrafts} / {report.summary.drafts}
              </dd>
            </div>
            <div>
              <dt>{props.t.unreviewed}</dt>
              <dd>{report.unreviewedEntities.length}</dd>
            </div>
            <div>
              <dt>{props.t.legacyActivation}</dt>
              <dd>{report.summary.legacyActive}</dd>
            </div>
            <div>
              <dt>{props.t.unclassified}</dt>
              <dd>{report.summary.unclassifiedBlocks}</dd>
            </div>
          </dl>
          {selected ? (
            <article
              className="issue-row lifecycle-selection"
              data-lifecycle-entity={selected.entityId}
            >
              <strong>
                {selected.entityId} · {selected.status}
              </strong>
              {selected.draftAtVersion && selected.status !== 'draft' ? (
                <p>{props.t.draftAtVersion}</p>
              ) : null}
              <h3>{props.t.lifecycleRationale}</h3>
              <p>
                {selected.rationale
                  ? renderLocalizedText(selected.rationale, props.locale)
                  : props.t.noRationale}
              </p>
              <p>
                {selected.disposition
                  ? props.t.dispositions[selected.disposition.disposition]
                  : selected.draftAtVersion
                    ? props.t.unreviewed
                    : props.t.noDisposition}
              </p>
              {selected.disposition ? <p>{selected.disposition.rationale}</p> : null}
              {selected.activationProvenanceMissing ? <p>{props.t.legacyActivation}</p> : null}
              {selected.activationBlockers.map((block) => (
                <p key={`${block.sourceEntityId}:${block.questionId}:${block.target}`}>
                  {props.t.blocks}:{' '}
                  <button type="button" onClick={() => props.onSelectEntity(block.sourceEntityId)}>
                    {block.questionId}
                  </button>
                </p>
              ))}
              {selected.gaps.length ? (
                <details>
                  <summary>
                    {props.t.recordedGaps}: {selected.gaps.length}
                  </summary>
                  <ul>
                    {selected.gaps.map((gap, index) => (
                      <li key={`${gap.code}:${index}`}>{gap.message}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </article>
          ) : null}
          {report.issues.length ? (
            <ul>
              {report.issues.map((issue, index) => (
                <li key={index}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}
