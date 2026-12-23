// Non-short-circuit Node test-chain runner (built-ins only; runs before `pnpm install`).
// Default: `spawn(command, args ?? [], { shell: false })` — no shell unless `shell: true` (`/bin/sh`).
// Non-excluded `dependsOn` must pass first; dependencies excluded by `from`/`only`/`skip` are ignored
// so `--only X` runs X directly. Failed deps block dependents transitively (`notRunDueToDependency`);
// unrelated steps always run. `budgetMs` gates starting NEW steps only (running steps finish normally).
// Per-step timeout `step.timeoutMs ?? options.timeoutMs ?? 600000` kills group (SIGTERM -> SIGKILL after 1s).
// Exit codes: 0 = all selected passed (`skipped` excluded from `selectedSteps`); 1 = any failed/timedOut;
// 2 = selected steps left unrun with no failures; 64 = CLI UsageError (0 steps run).

import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KILL_GRACE_MS = 1000;

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function posInt(v, label) {
  if (!Number.isSafeInteger(v) || v < 1) throw new UsageError(`${label} must be >= 1`);
  return v;
}

function makeRec(index, id, status) {
  const r = { index, id, status, durationMs: 0, exitCode: null, signal: null };
  return Object.assign(r, { stdoutTail: '', stderrTail: '' });
}

export function splitShellChain(command) {
  const out = [];
  const st = { quote: null, start: 0, esc: false };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (st.esc) st.esc = false;
    else if (c === '\\' && st.quote !== "'") st.esc = true;
    else if (st.quote && c === st.quote) st.quote = null;
    else if (!st.quote && (c === "'" || c === '"')) st.quote = c;
    else if (!st.quote && (c === ';' || command.startsWith('||', i)))
      throw new Error('Bad ; or ||');
    else if (!st.quote && c === '&' && command[i + 1] === '&') {
      out.push(command.slice(st.start, i).trim());
      i++;
      st.start = i + 1;
    }
  }
  if (st.quote) throw new Error('Unterminated quote in chain');
  out.push(command.slice(st.start).trim());
  if (out.some((s) => !s)) throw new Error('Empty segment in shell chain');
  return out;
}

export function stepsFromShellCommands(commands) {
  const used = new Set();
  return commands.map((cmd, i) => {
    const m = [...String(cmd).matchAll(/(?:^|\s)((?:check|test|build|release):[\w:-]+)/g)];
    const base = m.at(-1)?.[1] || path.basename(String(cmd).trim().split(/\s+/).pop() || 'step');
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { id, command: cmd, shell: true };
  });
}

export function parseTestChainArgs(argv) {
  const res = { only: [], skip: [], concurrency: 1 };
  if (argv.includes('--help') || argv.includes('-h')) return { ...res, help: true };
  const k1 = { '--from': 'from', '--only': 'only', '--skip': 'skip', '--report': 'reportPath' };
  const k2 = { '--concurrency': 'concurrency', '--timeout-ms': 'timeoutMs' };
  const keys = { ...k1, ...k2, '--budget-ms': 'budgetMs', '--steps-json': 'stepsJson' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const flag = eq > 0 ? a.slice(0, eq) : a;
    const key = keys[flag];
    if (!key) throw new UsageError(`Unknown argument: ${flag}`);
    const raw = eq > 0 ? a.slice(eq + 1) : argv[++i];
    if (raw === undefined || raw.startsWith('--')) throw new UsageError(`Missing value: ${flag}`);
    if (key === 'only' || key === 'skip') {
      const list = raw.split(',').map((s) => s.trim());
      if (list.some((s) => !s)) throw new UsageError(`${flag} needs non-empty ids`);
      res[key].push(...list);
    } else if (key === 'from') {
      res.from = /^\d+$/.test(raw.trim()) ? posInt(Number(raw), flag) : raw.trim();
    } else if (key === 'reportPath' || key === 'stepsJson') res[key] = raw.trim();
    else res[key] = posInt(/^\d+$/.test(raw.trim()) ? Number(raw) : NaN, flag);
  }
  return res;
}

function execStep(step, index, optionsTimeoutMs, defaultCwd) {
  const start = Date.now();
  const timeoutMs = step.timeoutMs ?? optionsTimeoutMs ?? 600000;
  return new Promise((resolve) => {
    const rec = makeRec(index + 1, step.id, 'failed');
    const st = { child: null, settled: false, timedOut: false, timer: null, grace: null };
    const finish = (status, code, sig, failureReason) => {
      if (st.settled) return;
      st.settled = true;
      clearTimeout(st.timer);
      clearTimeout(st.grace);
      Object.assign(rec, { status, durationMs: Date.now() - start, exitCode: code ?? null });
      Object.assign(rec, { signal: sig ?? null, timedOut: st.timedOut });
      if (failureReason) rec.failureReason = failureReason;
      resolve(rec);
    };
    const killTree = (sig) => {
      try {
        process.kill(-st.child.pid, sig);
      } catch {
        st.child.kill(sig);
      }
    };
    st.child = spawn(step.command, step.shell ? [] : (step.args ?? []), {
      shell: step.shell ? '/bin/sh' : false,
      cwd: step.cwd ?? defaultCwd,
      env: { ...process.env, ...step.env },
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    st.child.stdout.on('data', (c) => (rec.stdoutTail = (rec.stdoutTail + c).slice(-65536)));
    st.child.stderr.on('data', (c) => (rec.stderrTail = (rec.stderrTail + c).slice(-65536)));
    st.timer = setTimeout(() => {
      st.timedOut = true;
      killTree('SIGTERM');
      st.grace = setTimeout(() => killTree('SIGKILL'), KILL_GRACE_MS);
    }, timeoutMs);
    st.child.on('error', (e) => finish('failed', null, null, `Spawn error: ${e.message}`));
    st.child.on('close', (code, sig) => {
      if (st.timedOut) return finish('timedOut', code, sig, `Timed out after ${timeoutMs} ms`);
      if (code === 0 && !sig) return finish('passed', code, sig);
      finish('failed', code, sig, sig ? `Signal ${sig}` : `Exit code ${code}`);
    });
  });
}

export async function runTestChain(options = {}) {
  const { steps } = options;
  if (!Array.isArray(steps) || !steps.length) throw new UsageError('steps must be non-empty');
  const concurrency = posInt(options.concurrency ?? 1, 'concurrency');
  for (const k of ['timeoutMs', 'budgetMs']) if (options[k] != null) posInt(options[k], k);
  const ids = new Map();
  for (const s of steps) {
    if (typeof s?.id !== 'string' || !s.id.trim() || ids.has(s.id)) throw new UsageError('Bad id');
    ids.set(s.id, ids.size);
    if (typeof s.command !== 'string' || !s.command) throw new UsageError('Bad command');
  }
  const allDeps = steps.map((s) => (s.dependsOn ?? []).map((d) => ids.get(d) ?? -1));
  if (allDeps.some((ds) => ds.includes(-1))) throw new UsageError('Unknown dependency id');
  const order = [];
  const pending = steps.map((_, i) => i);
  const n = steps.length;
  while (pending.length) {
    const ready = pending.filter((i) => allDeps[i].every((d) => order.includes(d)));
    if (!ready.length) throw new UsageError('Dependency cycle');
    order.push(...ready);
    for (const i of ready) pending.splice(pending.indexOf(i), 1);
  }
  const f = options.from ?? 1;
  const fromIdx = typeof f === 'number' ? f - 1 : ids.get(f);
  if (!(fromIdx >= 0 && fromIdx < n && fromIdx % 1 === 0)) throw new UsageError('Bad --from');
  const only = options.only ?? [];
  const skip = options.skip ?? [];
  if ([...only, ...skip].some((id) => !ids.has(id))) throw new UsageError('Unknown filter id');
  const skipReasons = steps.map((s, i) =>
    i < fromIdx
      ? 'from'
      : only.length && !only.includes(s.id)
        ? 'only'
        : skip.includes(s.id)
          ? 'skip'
          : null
  );
  const deps = allDeps.map((ds) => ds.filter((d) => skipReasons[d] === null));
  const startMs = Date.now();
  const rec = (i, status, extra) => Object.assign(makeRec(i + 1, steps[i].id, status), extra);
  const out = skipReasons.map((r, i) => (r ? rec(i, 'skipped', { skipReason: r }) : null));
  const overBudget = () => options.budgetMs != null && Date.now() - startMs >= options.budgetMs;
  const active = new Set();
  const running = new Set();
  while (!out.every(Boolean)) {
    for (const i of order) {
      if (out[i] || running.has(i)) continue;
      const rs = deps[i].map((d) => out[d]);
      if (rs.some((r) => !r)) continue;
      const bad = rs.filter((r) => r.status !== 'passed').map((r) => r.id);
      if (bad.length) out[i] = rec(i, 'notRunDueToDependency', { failedDependencies: bad });
    }
    if (overBudget()) {
      for (let i = 0; i < n; i++) {
        if (!out[i] && !running.has(i)) out[i] = rec(i, 'notRunDueToBudget');
      }
    }
    for (let i = 0; i < n && !overBudget() && active.size < concurrency; i++) {
      if (out[i] || running.has(i) || !deps[i].every((d) => out[d] && out[d].status === 'passed'))
        continue;
      running.add(i);
      let p;
      p = execStep(steps[i], i, options.timeoutMs, options.cwd).then((r) => {
        out[i] = r;
        running.delete(i);
        active.delete(p);
      });
      active.add(p);
    }
    if (!out.every(Boolean) && active.size) await Promise.race(active);
  }
  out.sort((a, b) => a.index - b.index);
  const summary = { passed: 0, failed: 0, timedOut: 0, skipped: 0, notRunDueToBudget: 0 };
  summary.notRunDueToDependency = 0;
  for (const r of out) summary[r.status]++;
  const selectedSteps = n - summary.skipped;
  const ok = summary.passed === selectedSteps;
  const exitCode = ok ? 0 : summary.failed + summary.timedOut > 0 ? 1 : 2;
  const report = { schemaVersion: 1, totalSteps: n, selectedSteps, ok, exitCode, summary };
  report.steps = out;
  report.startedAt = new Date(startMs).toISOString();
  report.finishedAt = new Date().toISOString();
  report.durationMs = Date.now() - startMs;
  if (options.reportPath) {
    mkdirSync(path.dirname(path.resolve(options.reportPath)), { recursive: true });
    const tmp = `${options.reportPath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(report, null, 2) + '\n');
    renameSync(tmp, options.reportPath);
  }
  return report;
}

async function cliMain() {
  try {
    const args = parseTestChainArgs(process.argv.slice(2));
    if (args.help) return process.stdout.write('Usage: run-test-chain.mjs [options]\n');
    const root = fileURLToPath(new URL('../..', import.meta.url));
    let steps;
    let cwd = process.cwd();
    if (args.stepsJson) steps = JSON.parse(readFileSync(path.resolve(args.stepsJson), 'utf8'));
    else {
      const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
      steps = stepsFromShellCommands(splitShellChain(pkg.scripts.test));
      cwd = root;
    }
    const report = await runTestChain({ ...args, steps, cwd });
    const names = { passed: 'PASS', failed: 'FAIL', timedOut: 'TIMED OUT' };
    const lines = [];
    for (const r of report.steps) {
      const label =
        r.status === 'skipped' ? `SKIPPED (${r.skipReason})` : names[r.status] || r.status;
      lines.push(`[${r.index}/${report.totalSteps}] ${r.id}: ${label}`);
      if (r.status === 'passed' || r.status === 'skipped') continue;
      lines.push(`- ${r.id}: ${r.status} exit=${r.exitCode ?? 'null'}`);
      const tail = (r.stderrTail || '').split('\n').filter(Boolean).slice(-2);
      tail.forEach((l) => lines.push('  | ' + l));
    }
    process.stdout.write(lines.join('\n') + '\n');
    process.exitCode = report.exitCode;
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = err?.name === 'UsageError' ? 64 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await cliMain();
}
