import type { SpecSnapshotDiff } from '@proto.ui/spec-engine';
import type { SpecEntity } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';

export function DiffPanel(props: { diff: SpecSnapshotDiff; t: UiText }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <p className="eyebrow">
          {props.diff.fromVersion} to {props.diff.toVersion}
        </p>
        <h2>{props.t.semanticDiff}</h2>
      </div>
      <div className="diff-grid">
        <DiffColumn title={props.t.added} entities={props.diff.added} emptyLabel={props.t.none} />
        <DiffColumn
          title={props.t.removed}
          entities={props.diff.removed}
          emptyLabel={props.t.none}
        />
        <DiffColumn
          title={props.t.revised}
          entities={props.diff.revised.map((entry) => entry.after)}
          emptyLabel={props.t.none}
        />
      </div>
    </section>
  );
}

function DiffColumn(props: { title: string; entities: SpecEntity[]; emptyLabel: string }) {
  return (
    <div className="diff-column">
      <h3>{props.title}</h3>
      {props.entities.length === 0 ? (
        <p className="empty">{props.emptyLabel}</p>
      ) : (
        props.entities.map((entity) => (
          <span className="diff-item" key={entity.id}>
            {entity.id}
          </span>
        ))
      )}
    </div>
  );
}
