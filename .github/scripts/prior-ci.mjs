// A PR title/body edit may reuse the code checks only after this workflow
// passed on the same PR, head, target and synthetic merge. The merge and
// current PR text/commit guards always run in the new pr-typecheck job.
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function priorSuccess(event, env, request = fetch) {
  const changes = Object.keys(event.changes ?? {});
  if (
    event.action !== 'edited' ||
    !changes.length ||
    !changes.every((key) => key === 'title' || key === 'body')
  )
    return;

  const { number, pull_request: pr } = event;
  const head = pr?.head?.sha;
  const base = pr?.base?.sha;
  if (
    !Number.isSafeInteger(number) ||
    !pr?.base?.ref ||
    ![head, base, env.GITHUB_SHA].every((sha) => /^[a-f0-9]{40}$/.test(sha))
  )
    return;

  // One bounded history page. Never select only successes: a newer failure,
  // cancellation or rerun on the same proposal must invalidate older evidence.
  const url = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=100`;
  let runs;
  try {
    const response = await request(url, {
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return;
    runs = (await response.json()).workflow_runs;
  } catch {
    return;
  }
  if (!Array.isArray(runs)) return;
  // Only runs that unconditionally check source carry this title. An edit
  // may not in turn vouch for later edits after a source rerun fails.
  const title = `CI PR #${number} ${env.GITHUB_SHA} ${base} ${pr.base.ref}`;
  const previous = runs
    .filter(
      (run) =>
        run?.event === 'pull_request' &&
        run.head_sha === head &&
        run.display_title === title &&
        Number.isSafeInteger(run.run_number)
    )
    .sort((a, b) => b.run_number - a.run_number)[0];
  if (
    previous?.status === 'completed' &&
    previous.run_number < Number(env.GITHUB_RUN_NUMBER) &&
    previous.conclusion === 'success' &&
    Number.isSafeInteger(previous.id)
  )
    return previous.id;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const id = await priorSuccess(event, process.env);
  if (id) {
    console.log(`Reusing source checks from CI run ${id} for ${process.env.GITHUB_SHA}.`);
    appendFileSync(process.env.GITHUB_OUTPUT, 'passed=true\n');
  } else console.log('No verified prior run. Running all PR checks.');
}
