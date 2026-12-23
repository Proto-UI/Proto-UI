// Guard the Compiler 99 acceptance ledger issue (default 2519) against premature
// closure. GitHub auto-closes issues when a closing keyword (`close`, `fix`,
// `resolve` and inflections) appears next to an issue reference — even inside
// negated prose ("does not close #...") or backtick code spans. Issue #2519 has
// been auto-closed four times this way (most recently by PR #2901).
//
// Two independent defenses live here:
//   1. Post-close safety net (`--event` on `issues: [closed]`): re-opens a closed
//      ledger issue unless the issue body itself proves 60/60 top-level C items
//      checked. Fails closed on denominator shrink / malformed structure.
//   2. Pre-merge lint (`--pr-event` in `pr-typecheck`): rejects PR title/body or
//      commit messages carrying a protected-ledger closing keyword, and local
//      `--keywords-stdin` / `--keywords-file` / `--body-stdin` helpers.
//
// Zero external dependencies: Node built-ins plus global fetch only.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_PROTECTED_ISSUES = Object.freeze([2519]);
export const GUARD_COMMENT_MARKER_PREFIX = '<!-- ledger-close-guard:';
export const EXPECTED_C_COUNT = 60;

const CLOSING_KEYWORDS = Object.freeze([
  'closes',
  'closed',
  'close',
  'fixes',
  'fixed',
  'fix',
  'resolves',
  'resolved',
  'resolve',
]);
const KEYWORD_ALTERNATION = CLOSING_KEYWORDS.join('|');

function normalizeIssueNumbers(issueNumbers) {
  if (!Array.isArray(issueNumbers)) return [];
  return [
    ...new Set(issueNumbers.map((n) => Number(n)).filter((n) => Number.isSafeInteger(n) && n > 0)),
  ].sort((a, b) => b - a);
}

export function getProtectedIssues(env = process.env) {
  const raw = env?.LEDGER_GUARD_ISSUES;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = normalizeIssueNumbers(raw.split(',').map((part) => part.trim()));
    if (parsed.length > 0) return parsed.sort((a, b) => a - b);
  }
  return [...DEFAULT_PROTECTED_ISSUES];
}

/**
 * Find GitHub auto-closing keyword + protected issue references in arbitrary text.
 * Intentionally pure regex scanning with no negation or markdown awareness: GitHub
 * itself ignores negation ("does not close #N") and code spans ("`close #N`").
 *
 * @returns {Array<{ keyword: string, index: number, match: string }>} sorted by index.
 */
export function findLedgerClosingKeywords(text, issueNumbers = DEFAULT_PROTECTED_ISSUES) {
  if (typeof text !== 'string' || text.length === 0) return [];
  const numbers = normalizeIssueNumbers(issueNumbers).sort((a, b) => b - a);
  if (numbers.length === 0) return [];

  const numAlt = numbers.join('|');
  const regex = new RegExp(
    `(?<![A-Za-z0-9_])(${KEYWORD_ALTERNATION})(?![A-Za-z0-9_])\\s*(?:#(?:${numAlt})(?!\\d)|https://github\\.com/[^/\\s]+/[^/\\s]+/issues/(?:${numAlt})(?!\\d))`,
    'gi'
  );

  const results = [];
  for (const m of text.matchAll(regex)) {
    results.push({
      keyword: m[1].toLowerCase(),
      index: m.index,
      match: m[0],
    });
  }
  results.sort((a, b) => a.index - b.index);
  return results;
}

const LEDGER_ROW_RE = /^-\s*\[([ xX])\]\s+\*\*C(\d{2})\b/gm;

function formatCId(n) {
  return `C${String(n).padStart(2, '0')}`;
}

/**
 * Fail-closed permission predicate for closing the ledger issue.
 * Only column-0 top-level rows `- [x] **Cxx` (or `- [ ] **Cxx`) count; indented
 * sub-bullets are ignored. Requires exactly C01..C60 once each (no shrink,
 * duplicate, missing, or out-of-range IDs) and every row checked.
 */
export function evaluateLedgerClosePermission(body) {
  const text = typeof body === 'string' ? body : '';
  const rows = [];
  const byNum = new Map();
  for (const m of text.matchAll(LEDGER_ROW_RE)) {
    const num = Number.parseInt(m[2], 10);
    const checked = m[1].toLowerCase() === 'x';
    rows.push({ num, checked });
    if (!byNum.has(num)) byNum.set(num, []);
    byNum.get(num).push(checked);
  }

  const total = rows.length;
  const checked = rows.reduce((acc, row) => acc + (row.checked ? 1 : 0), 0);
  const unique = new Set(rows.map((row) => row.num));
  const structureValid =
    total === EXPECTED_C_COUNT &&
    unique.size === EXPECTED_C_COUNT &&
    rows.every((row) => Number.isInteger(row.num) && row.num >= 1 && row.num <= 60) &&
    Array.from({ length: EXPECTED_C_COUNT }, (_, i) => i + 1).every((n) => unique.has(n));

  const missingOrUnchecked = [];
  for (let n = 1; n <= EXPECTED_C_COUNT; n += 1) {
    const flags = byNum.get(n);
    if (!flags || !flags.some(Boolean)) missingOrUnchecked.push(formatCId(n));
  }

  if (!structureValid) {
    return {
      allowClose: false,
      checked,
      total,
      missingOrUnchecked,
      reason: 'denominator-structure-invalid',
    };
  }
  if (checked === EXPECTED_C_COUNT && total === EXPECTED_C_COUNT) {
    return {
      allowClose: true,
      checked,
      total,
      missingOrUnchecked: [],
      reason: 'all-60-checked',
    };
  }
  return {
    allowClose: false,
    checked,
    total,
    missingOrUnchecked,
    reason: 'ledger-incomplete',
  };
}

function baseApiHeaders(token) {
  return {
    Authorization: `Bearer ${token ?? ''}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'proto-ui-ledger-close-guard',
  };
}

function buildReopenComment(num, checked, marker) {
  return [
    marker,
    `本台账 issue 刚被关闭，但当前顶层验收项仅完成 ${checked}/60（未满足 60/60）。守卫已自动将其重新打开（reopen）。`,
    '',
    '常见触发原因：PR 正文或提交信息中出现 GitHub 自动关闭关键词（close / fix / resolve 及其变体）并紧邻本 issue 编号或链接。GitHub 会解析否定句（例如“does not …”里的关闭词加编号）和反引号代码片段中的关键词，字面写着“不会关闭”同样会触发自动关闭。',
    '',
    '只有顶层 `- [x] **C01` 至 `- [x] **C60` 共 60 行全部勾选（60/60）时才允许关闭本 issue；行数缺失、编号重复或越界都会被 fail-closed 拒绝。',
    `如需仅关联台账，请单独写 \`Refs #${num}\`，并避免让任何关闭关键词（含否定句中的）紧邻本 issue 的 \`#编号\` 或 issue URL。`,
  ].join('\n');
}

/**
 * Handle a parsed GitHub `issues` webhook event.
 * Dependencies (`fetchImpl`, `apiBaseUrl`, `token`, `repoOwner`, `repoName`) are injected.
 *
 * Safety contract: once the PATCH reopen succeeds, the safety-critical state is
 * restored. A failure in the idempotent explanatory comment (GET or POST) is
 * logged to stderr and never throws, so a transient comment-permission hiccup
 * does not page/retry forever on an issue that is already open again. PATCH
 * failure itself always throws (with the HTTP status code).
 */
export async function handleLedgerCloseEvent(event, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    apiBaseUrl = 'https://api.github.com',
    token = '',
    repoOwner = '',
    repoName = '',
    issueNumbers = DEFAULT_PROTECTED_ISSUES,
  } = options;

  if (event?.action !== 'closed') return { action: 'ignored' };
  const num = event?.issue?.number;
  const protectedList = normalizeIssueNumbers(issueNumbers);
  if (!protectedList.includes(num)) return { action: 'ignored' };

  const perm = evaluateLedgerClosePermission(event.issue?.body);
  if (perm.allowClose) {
    return { action: 'allowed', checked: perm.checked, total: perm.total };
  }

  if (!fetchImpl || !apiBaseUrl || !token || !repoOwner || !repoName) {
    throw new Error(
      'ledger-close-guard: fetchImpl, apiBaseUrl, token, repoOwner and repoName are required to reopen'
    );
  }

  const root = String(apiBaseUrl).replace(/\/+$/, '');
  const issueUrl = `${root}/repos/${repoOwner}/${repoName}/issues/${num}`;
  const headers = baseApiHeaders(token);

  const patchRes = await fetchImpl(issueUrl, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: 'open' }),
  });
  if (!patchRes || !patchRes.ok) {
    throw new Error(
      `[ledger-close-guard] failed to reopen issue ${num}: HTTP ${patchRes?.status ?? 'unknown'}`
    );
  }

  const eventTag =
    String(event.issue.closed_at || event.issue.updated_at || 'unknown').replace(
      /[^A-Za-z0-9:._-]/g,
      ''
    ) || 'unknown';
  const eventMarker = `<!-- ledger-close-guard:${eventTag} -->`;

  try {
    // GitHub returns issue comments oldest-first (page 1 = oldest). Paginate at per_page=100
    // so markers beyond the first 100 comments are still found, and key the marker by this
    // close event's timestamp so a retry of the same close never posts a duplicate comment
    // while each new premature close gets one visible explanation.
    let alreadyCommented = false;
    for (let page = 1; page <= 20; page += 1) {
      const commentsRes = await fetchImpl(`${issueUrl}/comments?per_page=100&page=${page}`, {
        method: 'GET',
        headers,
      });
      if (!commentsRes || !commentsRes.ok) {
        throw new Error(`comments GET failed with HTTP ${commentsRes?.status ?? 'unknown'}`);
      }
      const batch = await commentsRes.json();
      if (!Array.isArray(batch)) {
        throw new Error('unexpected comments payload');
      }
      if (batch.some((c) => typeof c?.body === 'string' && c.body.includes(eventMarker))) {
        alreadyCommented = true;
        break;
      }
      if (batch.length < 100) break;
    }
    if (!alreadyCommented) {
      const postRes = await fetchImpl(`${issueUrl}/comments`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: buildReopenComment(num, perm.checked, eventMarker) }),
      });
      if (!postRes || !postRes.ok) {
        throw new Error(`comment POST failed with HTTP ${postRes?.status ?? 'unknown'}`);
      }
    }
  } catch (error) {
    // Issue is already reopened; warn visibly on stderr without failing the run.
    console.error(
      `[ledger-close-guard] warning: issue ${num} reopened, but comment step failed: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  return { action: 'reopened', checked: perm.checked, total: perm.total };
}

/**
 * Check a `pull_request` event's title, body, and paginated commit messages.
 * Returns `{ clean, findings }`; never includes the token in findings.
 */
export async function checkPullRequestEvent(event, options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    apiBaseUrl = 'https://api.github.com',
    token = '',
    repoFull = '',
    issueNumbers = DEFAULT_PROTECTED_ISSUES,
  } = options;

  const pr = event?.pull_request;
  if (!pr || typeof pr !== 'object') {
    return { clean: true, findings: [] };
  }

  const findings = [];
  const collect = (source, text) => {
    for (const hit of findLedgerClosingKeywords(text, issueNumbers)) {
      findings.push({ source, ...hit });
    }
  };

  collect('pull_request.title', String(pr.title ?? ''));
  collect('pull_request.body', String(pr.body ?? ''));

  const number = pr.number ?? event.number;
  if (!repoFull || !number) {
    throw new Error('ledger-close-guard: repoFull and PR number are required for commit scan');
  }
  const root = String(apiBaseUrl).replace(/\/+$/, '');
  const headers = baseApiHeaders(token);

  for (let page = 1; page <= 100; page += 1) {
    const url = `${root}/repos/${repoFull}/pulls/${number}/commits?per_page=100&page=${page}`;
    const res = await fetchImpl(url, { method: 'GET', headers });
    if (!res || !res.ok) {
      throw new Error(
        `[ledger-close-guard] failed to list PR ${number} commits: HTTP ${res?.status ?? 'unknown'}`
      );
    }
    const batch = await res.json();
    if (!Array.isArray(batch)) {
      throw new Error(`[ledger-close-guard] unexpected commits payload for PR ${number}`);
    }
    for (const commit of batch) {
      const sha = String(commit?.sha ?? 'unknown');
      collect(`commit ${sha}`, commit?.commit?.message ?? '');
    }
    if (batch.length < 100) break;
    if (page === 100) {
      throw new Error(`[ledger-close-guard] commit pagination exceeded safety cap on PR ${number}`);
    }
  }

  return { clean: findings.length === 0, findings };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function readEventFromEnv(env) {
  const file = env.GITHUB_EVENT_PATH;
  if (!file) throw new Error('GITHUB_EVENT_PATH is not set');
  return JSON.parse(readFileSync(file, 'utf8'));
}

export async function runCli(argv = process.argv.slice(2), env = process.env) {
  const [flag, extra] = argv;
  const issueNumbers = getProtectedIssues(env);

  if (flag === '--event' && argv.length === 1) {
    const event = readEventFromEnv(env);
    const [repoOwner = '', repoName = ''] = String(env.GITHUB_REPOSITORY || '').split('/');
    const result = await handleLedgerCloseEvent(event, {
      fetchImpl: globalThis.fetch,
      apiBaseUrl: env.GITHUB_API_URL || 'https://api.github.com',
      token: env.GITHUB_TOKEN || '',
      repoOwner,
      repoName,
      issueNumbers,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }

  if (flag === '--pr-event' && argv.length === 1) {
    const event = readEventFromEnv(env);
    const result = await checkPullRequestEvent(event, {
      fetchImpl: globalThis.fetch,
      apiBaseUrl: env.GITHUB_API_URL || 'https://api.github.com',
      token: env.GITHUB_TOKEN || '',
      repoFull: env.GITHUB_REPOSITORY || '',
      issueNumbers,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.clean) {
      console.error(
        '[ledger-close-guard] Protected ledger issue auto-close keyword found in PR title, body, or commit message(s):'
      );
      for (const f of result.findings) {
        console.error(`  - ${f.source}: ${JSON.stringify(f.match)} (keyword: ${f.keyword})`);
      }
      const refs = issueNumbers.map((n) => `Refs #${n}`).join(' or ');
      console.error(
        `Use a non-closing reference such as "${refs}" instead. GitHub parses closing keywords even inside negated prose (e.g. "does not close ...") or backticks, so remove the closing keyword adjacent to the protected issue number/URL from your PR text and commit messages.`
      );
      return 1;
    }
    console.error(
      '[ledger-close-guard] OK: PR title, body, and commit messages contain no protected ledger closing keywords.'
    );
    return 0;
  }

  if (
    (flag === '--keywords-stdin' && argv.length === 1) ||
    (flag === '--check-stdin' &&
      argv.length === 1 &&
      (env.LEDGER_GUARD_MODE === 'keywords' || env.LEDGER_GUARD_MODE === undefined)) ||
    (flag === '--keywords-file' && argv.length === 2)
  ) {
    let text;
    if (flag === '--keywords-file') {
      if (!extra) throw new Error('--keywords-file requires a file path');
      text = readFileSync(extra, 'utf8');
    } else {
      text = await readStdin();
    }
    const matches = findLedgerClosingKeywords(text, issueNumbers);
    process.stdout.write(`${JSON.stringify(matches)}\n`);
    if (matches.length > 0) {
      console.error(
        `[ledger-close-guard] Found ${matches.length} closing keyword reference(s) to protected issue(s) ${issueNumbers.join(', ')}. Use Refs #<num> instead.`
      );
      return 1;
    }
    return 0;
  }

  if (flag === '--body-stdin' && argv.length === 1) {
    const perm = evaluateLedgerClosePermission(await readStdin());
    process.stdout.write(`${JSON.stringify(perm)}\n`);
    return perm.allowClose ? 0 : 1;
  }

  console.error(
    'Usage: ledger-closing-guard.mjs --event | --pr-event | --keywords-stdin | --check-stdin (LEDGER_GUARD_MODE=keywords) | --keywords-file <path> | --body-stdin'
  );
  return 2;
}

const entry = process.argv[1];
const isMain =
  Boolean(entry) &&
  existsSync(entry) &&
  realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  try {
    process.exitCode = await runCli();
  } catch (error) {
    // Never print headers or tokens; error messages above only carry HTTP status codes.
    console.error(
      `[ledger-close-guard] ERROR: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exitCode = 1;
  }
}
