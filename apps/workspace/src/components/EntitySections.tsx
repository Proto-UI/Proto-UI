import type { SpecEntity } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';
import { formatCardinality, formatPartialCardinality, renderLocalizedText } from '../lib/format';
import type { Locale } from '../types';

type AnatomyRelation = NonNullable<SpecEntity['anatomy']>['relations'][number];

function formatAnatomyRelation(relation: AnatomyRelation): string {
  return `${relation.kind}(${relation.parent}, ${relation.child})`;
}

function renderAnatomyRelation(relation: AnatomyRelation, index: number) {
  return (
    <code key={`${relation.kind}:${relation.parent}:${relation.child}:${index}`}>
      {formatAnatomyRelation(relation)}
    </code>
  );
}

export function AnatomySection(props: {
  anatomy: NonNullable<SpecEntity['anatomy']>;
  locale: Locale;
  t: UiText;
}) {
  const roles = Object.entries(props.anatomy.roles);
  const profiles = Object.entries(props.anatomy.profiles);

  return (
    <section className="detail-section anatomy-section">
      <h3>{props.t.anatomy}</h3>
      <div className="anatomy-family">
        <span>{props.t.family}</span>
        <code>{props.anatomy.family}</code>
      </div>
      <div className="anatomy-grid">
        <div className="anatomy-block">
          <h4>{props.t.roles}</h4>
          <div className="anatomy-role-list">
            {roles.map(([roleName, role]) => (
              <article className="anatomy-role" key={roleName}>
                <strong>{roleName}</strong>
                <small>
                  {props.t.cardinality}: {formatCardinality(role.cardinality)}
                </small>
                {role.summary ? <p>{renderLocalizedText(role.summary, props.locale)}</p> : null}
                {role.requires.length > 0 ? (
                  <div className="anatomy-requires">
                    <span>{props.t.requires}</span>
                    {role.requires.map((requirement) => (
                      <code key={`${requirement.kind}:${requirement.name}`}>
                        {requirement.kind}:{requirement.name}
                      </code>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </div>
        <div className="anatomy-block">
          <h4>{props.t.relations}</h4>
          {props.anatomy.relations.length > 0 ? (
            <div className="anatomy-relation-list">
              {props.anatomy.relations.map(renderAnatomyRelation)}
            </div>
          ) : (
            <p className="empty">{props.t.none}</p>
          )}
        </div>
      </div>
      {profiles.length > 0 ? (
        <div className="anatomy-block anatomy-profiles">
          <h4>{props.t.profiles}</h4>
          <div className="anatomy-role-list">
            {profiles.map(([profileName, profile]) => (
              <article className="anatomy-role" key={profileName}>
                <strong>{profileName}</strong>
                {Object.entries(profile.roles).map(([roleName, role]) => (
                  <small key={roleName}>
                    {roleName}
                    {role.cardinality ? ` ${formatPartialCardinality(role.cardinality)}` : ''}
                  </small>
                ))}
                {profile.relations.map(renderAnatomyRelation)}
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function AdapterProfileSection(props: {
  profile: NonNullable<SpecEntity['adapterProfile']>;
  t: UiText;
}) {
  return (
    <section className="detail-section">
      <h3>{props.t.adapterProfile}</h3>
      <dl className="entity-meta">
        <div>
          <dt>{props.t.packageName}</dt>
          <dd>{props.profile.package}</dd>
        </div>
        <div>
          <dt>{props.t.platform}</dt>
          <dd>{props.profile.target.platform}</dd>
        </div>
        {props.profile.target.runtime ? (
          <>
            <div>
              <dt>{props.t.runtime}</dt>
              <dd>{props.profile.target.runtime.name}</dd>
            </div>
            <div>
              <dt>{props.t.versionRange}</dt>
              <dd>{props.profile.target.runtime.versionRange ?? '—'}</dd>
            </div>
          </>
        ) : null}
      </dl>
    </section>
  );
}
