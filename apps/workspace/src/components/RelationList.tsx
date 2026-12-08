import type { SpecRelations, SpecRelationTarget } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';

export function RelationList(props: {
  title: string;
  relations: SpecRelations;
  entityIdSet?: ReadonlySet<string>;
  t: UiText;
  compact?: boolean;
  onSelectEntity?(id: string): void;
}) {
  if (!props.relations) return null;

  const entries = Object.entries(props.relations).flatMap(([kind, targets]) =>
    (targets ?? []).map((target) => ({ kind: kind as keyof NonNullable<SpecRelations>, target }))
  );

  if (entries.length === 0) return null;

  return (
    <div className={props.compact ? 'relations compact-relations' : 'relations'}>
      <h3>{props.title}</h3>
      <div className="relation-list">
        {entries.map(({ kind, target }, index) => (
          <RelationChip
            key={`${kind}:${target.id}:${target.since ?? ''}:${target.until ?? ''}:${index}`}
            kind={kind}
            target={target}
            entityIdSet={props.entityIdSet}
            t={props.t}
            onSelectEntity={props.onSelectEntity}
          />
        ))}
      </div>
    </div>
  );
}

function RelationChip(props: {
  kind: keyof NonNullable<SpecRelations>;
  target: SpecRelationTarget;
  entityIdSet?: ReadonlySet<string>;
  t: UiText;
  onSelectEntity?(id: string): void;
}) {
  const content = (
    <>
      <strong>{props.target.id}</strong>
      <small>{props.t.relationTargetKinds[props.kind]}</small>
      {props.target.anchors?.length ? <small>{props.target.anchors.join(', ')}</small> : null}
      {props.target.role ? <small>role={props.target.role}</small> : null}
      {props.target.coverageImpact ? (
        <small>coverageImpact={props.target.coverageImpact}</small>
      ) : null}
      {props.target.note ? <small>{props.target.note}</small> : null}
    </>
  );

  const canSelect =
    Boolean(props.onSelectEntity) &&
    (!props.entityIdSet || props.entityIdSet.has(props.target.id));

  if (!canSelect) {
    return <span className="relation-chip">{content}</span>;
  }

  return (
    <button
      className="relation-chip relation-button"
      data-relation-kind={props.kind}
      data-relation-target={props.target.id}
      type="button"
      onClick={() => props.onSelectEntity?.(props.target.id)}
    >
      {content}
    </button>
  );
}
