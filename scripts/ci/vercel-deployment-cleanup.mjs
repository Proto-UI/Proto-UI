#!/usr/bin/env node
// Vercel deployment storage cleanup for Proto UI.
//
// Lists deployments for the configured project, always protects:
//   - newest KEEP_PREVIEW preview deployments and KEEP_PRODUCTION production
//     deployments;
//   - deployments referenced by project targets, aliases, or latestDeployments;
//   - deployments with any assigned alias (production domains, branch aliases);
//   - non-terminal, soft-deleted, rollback-in-progress, or too-young deployments.
// Remaining deployments are deleted oldest-first, capped by MAX_DELETE per run.
//
// Required env:
//   VERCEL_TOKEN        team-scoped Vercel access token with deployment read/delete
//   VERCEL_PROJECT_ID   Vercel project ID
//   VERCEL_TEAM_ID      Vercel team ID
// Optional env:
//   DRY_RUN (false), KEEP_PREVIEW (20), KEEP_PRODUCTION (10), MIN_AGE_HOURS (1),
//   MAX_DELETE (100), MAX_PAGES (20), REQUEST_DELAY_MS (150),
//   VERCEL_API_BASE_URL (https://api.vercel.com)

import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const DEFAULT_API_BASE_URL = 'https://api.vercel.com';
export const DEFAULT_KEEP_PREVIEW = 20;
export const DEFAULT_KEEP_PRODUCTION = 10;
export const DEFAULT_MIN_AGE_HOURS = 1;
export const DEFAULT_MAX_DELETE = 100;
export const DEFAULT_MAX_PAGES = 20;
export const DEFAULT_REQUEST_DELAY_MS = 150;
export const PAGE_SIZE = 100;
export const DELETABLE_STATES = new Set(['READY', 'ERROR', 'CANCELED']);

export class VercelApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'VercelApiError';
    this.status = status;
  }
}

function parseIntegerEnv(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const value = Number(String(raw).trim());
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(
      `${name} must be an integer between ${min} and ${max}, got ${JSON.stringify(raw)}`
    );
  }
  return value;
}

function parseNumberEnv(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const value = Number(String(raw).trim());
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(
      `${name} must be a number between ${min} and ${max}, got ${JSON.stringify(raw)}`
    );
  }
  return value;
}

function parseBooleanEnv(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const normalized = String(raw).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(normalized)) return true;
  if (['false', '0', 'no'].includes(normalized)) return false;
  throw new Error(`${name} must be a boolean, got ${JSON.stringify(raw)}`);
}

export function readConfig(env = process.env) {
  const token = String(env.VERCEL_TOKEN ?? '').trim();
  if (!token) throw new Error('VERCEL_TOKEN is required');
  const projectId = String(env.VERCEL_PROJECT_ID ?? '').trim();
  if (!projectId) throw new Error('VERCEL_PROJECT_ID is required');
  const teamId = String(env.VERCEL_TEAM_ID ?? '').trim();
  if (!teamId) throw new Error('VERCEL_TEAM_ID is required');

  return {
    token,
    projectId,
    teamId,
    apiBaseUrl: (String(env.VERCEL_API_BASE_URL ?? '').trim() || DEFAULT_API_BASE_URL).replace(
      /\/+$/u,
      ''
    ),
    dryRun: parseBooleanEnv(env, 'DRY_RUN', false),
    keepPreview: parseIntegerEnv(env, 'KEEP_PREVIEW', DEFAULT_KEEP_PREVIEW, {
      min: 0,
      max: 500,
    }),
    keepProduction: parseIntegerEnv(env, 'KEEP_PRODUCTION', DEFAULT_KEEP_PRODUCTION, {
      min: 0,
      max: 100,
    }),
    minAgeHours: parseNumberEnv(env, 'MIN_AGE_HOURS', DEFAULT_MIN_AGE_HOURS, {
      min: 0,
      max: 8760,
    }),
    maxDelete: parseIntegerEnv(env, 'MAX_DELETE', DEFAULT_MAX_DELETE, { min: 0, max: 500 }),
    maxPages: parseIntegerEnv(env, 'MAX_PAGES', DEFAULT_MAX_PAGES, { min: 1, max: 100 }),
    requestDelayMs: parseIntegerEnv(env, 'REQUEST_DELAY_MS', DEFAULT_REQUEST_DELAY_MS, {
      min: 0,
      max: 5000,
    }),
  };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function deploymentId(deployment) {
  return deployment?.uid ?? deployment?.id ?? null;
}

export function deploymentCreatedAt(deployment) {
  const value = Number(deployment?.createdAt ?? deployment?.created ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function collectDeploymentIds(value, ids = new Set()) {
  const deploymentIdPattern = /^dpl_[A-Za-z0-9_-]+$/u;
  if (typeof value === 'string') {
    if (deploymentIdPattern.test(value)) ids.add(value);
    return ids;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDeploymentIds(item, ids);
    return ids;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if ((key === 'id' || key === 'uid' || key === 'deploymentId') && typeof child === 'string') {
        if (deploymentIdPattern.test(child)) ids.add(child);
      } else {
        collectDeploymentIds(child, ids);
      }
    }
  }
  return ids;
}

export function selectCandidateDeployments(
  deployments,
  {
    keepPreview = DEFAULT_KEEP_PREVIEW,
    keepProduction = DEFAULT_KEEP_PRODUCTION,
    minAgeHours = DEFAULT_MIN_AGE_HOURS,
    now = Date.now(),
    protectedIds = new Set(),
    projectId = null,
  } = {}
) {
  const sorted = [...(deployments ?? [])]
    .filter((deployment) => deployment && typeof deployment === 'object')
    .sort((a, b) => deploymentCreatedAt(b) - deploymentCreatedAt(a));

  const kept = { preview: 0, production: 0 };
  const skipped = {
    invalid: 0,
    otherProject: 0,
    projectProtected: 0,
    nonTerminal: 0,
    softDeleted: 0,
    rollbackSubstate: 0,
    tooYoung: 0,
    unknownCreatedAt: 0,
  };
  const candidates = [];
  const minAgeMs = Math.max(0, Number(minAgeHours) || 0) * 60 * 60 * 1000;

  for (const deployment of sorted) {
    const id = deploymentId(deployment);
    if (!id) {
      skipped.invalid += 1;
      continue;
    }
    if (projectId && deployment.projectId && deployment.projectId !== projectId) {
      skipped.otherProject += 1;
      continue;
    }
    if (deployment.target === 'production') {
      if (kept.production < keepProduction) {
        kept.production += 1;
        continue;
      }
    } else if (kept.preview < keepPreview) {
      kept.preview += 1;
      continue;
    }
    if (protectedIds.has(id)) {
      skipped.projectProtected += 1;
      continue;
    }
    const state = deployment.state ?? deployment.readyState ?? 'UNKNOWN';
    if (!DELETABLE_STATES.has(state)) {
      skipped.nonTerminal += 1;
      continue;
    }
    if (deployment.softDeletedByRetention === true) {
      skipped.softDeleted += 1;
      continue;
    }
    if (deployment.readySubstate === 'ROLLING' || deployment.readySubstate === 'STAGED') {
      skipped.rollbackSubstate += 1;
      continue;
    }
    const createdAt = deploymentCreatedAt(deployment);
    if (createdAt <= 0) {
      skipped.unknownCreatedAt += 1;
      continue;
    }
    if (minAgeMs > 0 && now - createdAt < minAgeMs) {
      skipped.tooYoung += 1;
      continue;
    }
    candidates.push(deployment);
  }

  candidates.reverse();
  return { candidates, kept, skipped };
}

export function retryDelayMs(
  attempt,
  { baseDelayMs = 1000, maxDelayMs = 60000, headers = null, now = Date.now() } = {}
) {
  const retryAfter = headers?.get?.('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(maxDelayMs, seconds * 1000);
    }
    const parsed = Date.parse(retryAfter);
    if (Number.isFinite(parsed)) {
      return Math.min(maxDelayMs, Math.max(0, parsed - now));
    }
  }
  const reset = headers?.get?.('x-ratelimit-reset');
  if (reset) {
    const resetValue = Number(reset);
    if (Number.isFinite(resetValue) && resetValue > 0) {
      const resetMs = resetValue > 1e12 ? resetValue : resetValue * 1000;
      return Math.min(maxDelayMs, Math.max(1000, resetMs - now + 250));
    }
  }
  return Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
}

export async function fetchWithRetry(fetchImpl, url, init, options = {}) {
  const {
    maxAttempts = 5,
    sleepImpl = defaultSleep,
    baseDelayMs = 1000,
    maxDelayMs = 60000,
    onRetry = null,
  } = options;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, init);
    } catch (error) {
      if (attempt >= maxAttempts) throw error;
      const delay = retryDelayMs(attempt, { baseDelayMs, maxDelayMs });
      onRetry?.({ attempt, delay, error });
      await sleepImpl(delay);
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      if (attempt >= maxAttempts) return response;
      const delay = retryDelayMs(attempt, {
        baseDelayMs,
        maxDelayMs,
        headers: response.headers,
      });
      await response.text().catch(() => {});
      onRetry?.({ attempt, delay, status: response.status });
      await sleepImpl(delay);
      continue;
    }
    return response;
  }
  throw new Error('unreachable');
}

function buildUrl(apiBaseUrl, pathname, query = {}) {
  const url = new URL(pathname, `${apiBaseUrl}/`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

async function readResponseBody(response) {
  const text = await response.text().catch(() => '');
  if (!text) return { text, body: null };
  try {
    return { text, body: JSON.parse(text) };
  } catch {
    return { text, body: null };
  }
}

function responseErrorMessage(response, text) {
  const trimmed = text.trim();
  return `Vercel API ${response.status} ${response.statusText}${trimmed ? `: ${trimmed.slice(0, 500)}` : ''}`;
}

async function requestJson({
  url,
  token,
  method = 'GET',
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  retryOptions = {},
}) {
  const response = await fetchWithRetry(
    fetchImpl,
    url,
    {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    },
    { sleepImpl, ...retryOptions }
  );
  const { text, body } = await readResponseBody(response);
  if (!response.ok) throw new VercelApiError(response.status, responseErrorMessage(response, text));
  return body;
}

export async function listProjectDeployments({
  config,
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  retryOptions = {},
  onPage = null,
}) {
  const deployments = [];
  const seen = new Set();
  let until;
  let pages = 0;
  let truncated = false;

  while (pages < config.maxPages) {
    pages += 1;
    const url = buildUrl(config.apiBaseUrl, '/v7/deployments', {
      projectId: config.projectId,
      teamId: config.teamId,
      limit: PAGE_SIZE,
      until,
    });
    const body = await requestJson({
      url,
      token: config.token,
      fetchImpl,
      sleepImpl,
      retryOptions,
    });
    const page = Array.isArray(body?.deployments) ? body.deployments : [];
    for (const deployment of page) {
      const id = deploymentId(deployment);
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      deployments.push(deployment);
    }
    onPage?.({ page: pages, count: page.length, total: deployments.length });
    const next = body?.pagination?.next;
    if (next === null || next === undefined || page.length === 0) break;
    if (pages >= config.maxPages) {
      truncated = true;
      break;
    }
    until = next;
  }

  return { deployments, pages, truncated };
}

export async function fetchProjectProtectedIds({
  config,
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  retryOptions = {},
}) {
  const url = buildUrl(config.apiBaseUrl, `/v9/projects/${encodeURIComponent(config.projectId)}`, {
    teamId: config.teamId,
  });
  const project = await requestJson({
    url,
    token: config.token,
    fetchImpl,
    sleepImpl,
    retryOptions,
  });
  const ids = new Set();
  collectDeploymentIds(project?.targets, ids);
  collectDeploymentIds(project?.alias, ids);
  collectDeploymentIds(project?.latestDeployments, ids);
  return ids;
}

export async function listDeploymentAliases({
  config,
  id,
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  retryOptions = {},
}) {
  const url = buildUrl(config.apiBaseUrl, `/v2/deployments/${encodeURIComponent(id)}/aliases`, {
    teamId: config.teamId,
  });
  const body = await requestJson({
    url,
    token: config.token,
    fetchImpl,
    sleepImpl,
    retryOptions,
  });
  return Array.isArray(body?.aliases) ? body.aliases : [];
}

export async function deleteDeployment({
  config,
  id,
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  retryOptions = {},
}) {
  const url = buildUrl(config.apiBaseUrl, `/v13/deployments/${encodeURIComponent(id)}`, {
    teamId: config.teamId,
  });
  const response = await fetchWithRetry(
    fetchImpl,
    url,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/json' },
    },
    { sleepImpl, ...retryOptions }
  );
  const { text } = await readResponseBody(response);
  if (response.ok) return { outcome: 'deleted', status: response.status };
  if (response.status === 404 || response.status === 410) {
    return { outcome: 'gone', status: response.status };
  }
  if (response.status === 409) {
    return {
      outcome: 'conflict',
      status: response.status,
      message: text.trim().slice(0, 300),
    };
  }
  const error = new VercelApiError(response.status, responseErrorMessage(response, text));
  if (response.status === 401 || response.status === 403) throw error;
  return { outcome: 'failed', status: response.status, message: error.message };
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

export async function runCleanup({
  config,
  fetchImpl = fetch,
  sleepImpl = defaultSleep,
  now = Date.now(),
  logger = console,
  retryOptions = {},
}) {
  if (!config?.token) throw new Error('VERCEL_TOKEN is required');
  logger.log(
    `[vercel-cleanup] project=${config.projectId} team=${config.teamId} dryRun=${config.dryRun} ` +
      `keepPreview=${config.keepPreview} keepProduction=${config.keepProduction} ` +
      `minAgeHours=${config.minAgeHours} maxDelete=${config.maxDelete}`
  );

  const listed = await listProjectDeployments({
    config,
    fetchImpl,
    sleepImpl,
    retryOptions,
    onPage: ({ page, count, total }) =>
      logger.log(`[vercel-cleanup] page ${page}: ${count} deployments (${total} total)`),
  });
  if (listed.truncated) {
    logger.warn(
      `[vercel-cleanup] stopped after ${listed.pages} pages (MAX_PAGES=${config.maxPages}); older deployments remain unscanned`
    );
  }

  const protectedIds = await fetchProjectProtectedIds({
    config,
    fetchImpl,
    sleepImpl,
    retryOptions,
  });
  const selection = selectCandidateDeployments(listed.deployments, {
    keepPreview: config.keepPreview,
    keepProduction: config.keepProduction,
    minAgeHours: config.minAgeHours,
    now,
    protectedIds,
    projectId: config.projectId,
  });
  logger.log(
    `[vercel-cleanup] scanned=${listed.deployments.length} eligible=${selection.candidates.length} ` +
      `kept=${selection.kept.production} production/${selection.kept.preview} preview ` +
      `skipped=${JSON.stringify(selection.skipped)}`
  );

  const planned = [];
  const aliased = [];
  const failures = [];
  let gone = 0;

  for (const candidate of selection.candidates) {
    if (planned.length >= config.maxDelete) break;
    const id = deploymentId(candidate);
    let aliases;
    try {
      aliases = await listDeploymentAliases({
        config,
        id,
        fetchImpl,
        sleepImpl,
        retryOptions,
      });
    } catch (error) {
      if (error instanceof VercelApiError && (error.status === 404 || error.status === 410)) {
        gone += 1;
        continue;
      }
      if (error instanceof VercelApiError && (error.status === 401 || error.status === 403)) {
        throw error;
      }
      failures.push({ id, stage: 'aliases', message: formatError(error) });
      continue;
    }
    if (aliases.length > 0) {
      aliased.push({
        id,
        aliases: aliases.map((entry) => entry?.alias).filter(Boolean),
      });
      continue;
    }
    planned.push(candidate);
  }

  const inspected = planned.length + aliased.length + gone + failures.length;
  const remainingEligible = Math.max(0, selection.candidates.length - inspected);
  const deletedDeployments = [];
  let conflicts = 0;

  if (!config.dryRun) {
    for (const deployment of planned) {
      const id = deploymentId(deployment);
      if (config.requestDelayMs > 0 && deletedDeployments.length > 0) {
        await sleepImpl(config.requestDelayMs);
      }
      try {
        const result = await deleteDeployment({
          config,
          id,
          fetchImpl,
          sleepImpl,
          retryOptions,
        });
        if (result.outcome === 'deleted') {
          deletedDeployments.push(deployment);
        } else if (result.outcome === 'gone') {
          gone += 1;
        } else if (result.outcome === 'conflict') {
          conflicts += 1;
        } else {
          failures.push({ id, stage: 'delete', message: result.message });
        }
      } catch (error) {
        if (error instanceof VercelApiError && (error.status === 401 || error.status === 403)) {
          throw error;
        }
        failures.push({ id, stage: 'delete', message: formatError(error) });
      }
    }
  }

  logger.log(
    `[vercel-cleanup] ${config.dryRun ? 'planned' : 'deleted'}=${config.dryRun ? planned.length : deletedDeployments.length} ` +
      `aliased=${aliased.length} gone=${gone} conflicts=${conflicts} failed=${failures.length} remaining=${remainingEligible}`
  );

  return {
    config,
    scanned: listed.deployments.length,
    pages: listed.pages,
    truncated: listed.truncated,
    kept: selection.kept,
    skipped: selection.skipped,
    eligible: selection.candidates.length,
    planned: planned.length,
    plannedDeployments: planned,
    deleted: deletedDeployments.length,
    deletedDeployments,
    aliased: aliased.length,
    gone,
    conflicts,
    failures,
    remainingEligible,
  };
}

function formatCreatedAt(deployment) {
  const createdAt = deploymentCreatedAt(deployment);
  if (createdAt <= 0) return '?';
  return new Date(createdAt).toISOString().replace(/\.000Z$/u, 'Z');
}

export function buildSummaryMarkdown(result) {
  const config = result.config;
  const lines = [
    '## Vercel deployment cleanup',
    '',
    `- Project: \`${config.projectId}\` (team \`${config.teamId}\`)`,
    `- Mode: ${config.dryRun ? 'dry run (no deletions)' : 'delete'}`,
    `- Policy: keep newest ${config.keepPreview} preview + ${config.keepProduction} production; ` +
      `min age ${config.minAgeHours}h; max delete ${config.maxDelete}/run`,
    `- Scanned: ${result.scanned} deployments across ${result.pages} page(s)` +
      `${result.truncated ? ' (truncated by MAX_PAGES)' : ''}`,
    `- Eligible after retention checks: ${result.eligible}; ` +
      `aliased skipped: ${result.aliased}; already gone: ${result.gone}; ` +
      `conflicts: ${result.conflicts}; failed: ${result.failures.length}`,
  ];
  if (config.dryRun) {
    lines.push(`- Would delete: ${result.planned} (dry run)`);
  } else {
    lines.push(`- Deleted: ${result.deleted}`);
  }
  if (result.remainingEligible > 0) {
    lines.push(
      `- Remaining eligible beyond this run: ${result.remainingEligible} ` +
        '(rerun or raise `max_delete`)'
    );
  }
  const skipped = result.skipped;
  lines.push(
    `- Selection skips: non-terminal=${skipped.nonTerminal}, ` +
      `project-protected=${skipped.projectProtected}, too-young=${skipped.tooYoung}, ` +
      `soft-deleted=${skipped.softDeleted}, rollback-substate=${skipped.rollbackSubstate}, ` +
      `other=${skipped.invalid + skipped.otherProject + skipped.unknownCreatedAt}`
  );

  const rows = config.dryRun ? result.plannedDeployments : result.deletedDeployments;
  if (rows.length > 0) {
    lines.push(
      '',
      `| ${config.dryRun ? 'Would delete' : 'Deleted'} | Target | State | Created (UTC) | URL |`
    );
    lines.push('| --- | --- | --- | --- | --- |');
    for (const deployment of rows.slice(0, 50)) {
      const target = deployment.target ?? 'preview';
      const state = deployment.state ?? deployment.readyState ?? '?';
      const url = deployment.url ? `https://${deployment.url}` : '';
      lines.push(
        `| \`${deploymentId(deployment)}\` | ${target} | ${state} | ${formatCreatedAt(deployment)} | ${url} |`
      );
    }
    if (rows.length > 50) {
      lines.push('', `_Showing 50 of ${rows.length} deployments._`);
    }
  }

  if (result.failures.length > 0) {
    lines.push('', '### Failures', '');
    for (const failure of result.failures.slice(0, 20)) {
      lines.push(`- \`${failure.id}\` (${failure.stage}): ${failure.message}`);
    }
    if (result.failures.length > 20) {
      lines.push(`- ...and ${result.failures.length - 20} more`);
    }
  }

  return `${lines.join('\n')}\n`;
}

async function main() {
  const config = readConfig(process.env);
  const result = await runCleanup({ config });
  const summary = buildSummaryMarkdown(result);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary, 'utf8');
  }
  if (result.failures.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[vercel-cleanup] ${formatError(error)}`);
    process.exitCode = 1;
  });
}
