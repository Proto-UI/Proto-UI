import type { UiText } from '../i18n';
import type { SpecWorkspaceDataset } from '../types';

export function IssuesPanel(props: { issues: SpecWorkspaceDataset['issues']; t: UiText }) {
  return (
    <section className="panel issues-panel">
      <div className="panel-heading">
        <p className="eyebrow">{props.t.validation}</p>
        <h2>
          {props.t.issues}
          <span>{props.issues.length}</span>
        </h2>
      </div>
      {props.issues.length === 0 ? (
        <p className="empty">{props.t.noIssues}</p>
      ) : (
        <div className="issue-list">
          {props.issues.map((issue, index) => (
            <article className="issue-row" key={`${issue.filePath ?? 'workspace'}:${index}`}>
              {issue.filePath ? (
                <p className="issue-file">
                  {props.t.file}: {issue.filePath}
                </p>
              ) : null}
              <p>{issue.message}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
