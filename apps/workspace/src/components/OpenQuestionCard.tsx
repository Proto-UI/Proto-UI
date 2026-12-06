import type { SpecOpenQuestion } from '@proto.ui/spec-schema';

import type { UiText } from '../i18n';
import { renderLocalizedText } from '../lib/format';
import type { Locale } from '../types';
import { BlockTargets } from './BlockTargets';

export function OpenQuestionCard(props: {
  question: SpecOpenQuestion;
  entityId?: string;
  showContext?: boolean;
  entityIdSet: ReadonlySet<string>;
  locale: Locale;
  t: UiText;
  onSelectEntity(id: string): void;
}) {
  const { question, entityId, showContext } = props;

  return (
    <article className="issue-row">
      {entityId ? (
        <button type="button" onClick={() => props.onSelectEntity(entityId)}>
          {entityId}
        </button>
      ) : null}
      <p className="issue-file">{question.id}</p>
      <p>{renderLocalizedText(question.question, props.locale)}</p>
      {showContext && question.context ? (
        <p className="issue-context">{renderLocalizedText(question.context, props.locale)}</p>
      ) : null}
      <BlockTargets
        targets={question.blocks}
        entityIdSet={props.entityIdSet}
        t={props.t}
        onSelectEntity={props.onSelectEntity}
      />
    </article>
  );
}
