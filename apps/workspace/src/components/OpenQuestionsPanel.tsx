import { useMemo } from 'react';

import type { SpecEntity } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';
import type { Locale } from '../types';
import { OpenQuestionCard } from './OpenQuestionCard';

export function OpenQuestionsPanel(props: {
  entities: SpecEntity[];
  entityIdSet: ReadonlySet<string>;
  locale: Locale;
  t: UiText;
  onSelectEntity(id: string): void;
}) {
  const questions = useMemo(
    () =>
      props.entities.flatMap((entity) =>
        entity.openQuestions.map((question) => ({ entity, question }))
      ),
    [props.entities]
  );

  return (
    <section className="panel work-panel">
      <div className="panel-heading">
        <p className="eyebrow">WIP</p>
        <h2>
          {props.t.openQuestions}
          <span>{questions.length}</span>
        </h2>
      </div>
      {questions.length === 0 ? (
        <p className="empty">{props.t.noOpenQuestions}</p>
      ) : (
        <div className="issue-list">
          {questions.map(({ entity, question }) => (
            <OpenQuestionCard
              key={question.id}
              entityId={entity.id}
              question={question}
              entityIdSet={props.entityIdSet}
              locale={props.locale}
              t={props.t}
              onSelectEntity={props.onSelectEntity}
            />
          ))}
        </div>
      )}
    </section>
  );
}
