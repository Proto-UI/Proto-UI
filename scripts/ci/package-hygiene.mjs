#!/usr/bin/env node
// Package metadata, workspace identity/version policy, and release-closure gate (tidy-up items 33 and 12-14).
// Scope: Proto package manifests under packages/* and packages/*/* (library packages, not apps).
// Reuses launch-package-governance.json tiers for release identity; explicit experimental markers
// only (never inferred from description prose).

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const RULE_IDS = Object.freeze({
  statusComplete: 'status-complete',
  publicVersion: 'public-has-version',
  privateClosure: 'private-not-in-release-closure',
  experimentalDeps: 'experimental-not-depended-by-stable',
  exportsTarget: 'exports-target-exists',
  publicReadme: 'public-has-readme',
  statusMetadata: 'status-metadata-complete',
  metadataConsistency: 'status-release-consistency',
  publicRationale: 'public-rationale-present',
});

export const PACKAGE_STATUSES = Object.freeze([
  'public',
  'private',
  'experimental',
  'generated',
  'fixture-only',
  'deprecated',
]);

export const VERSION_POLICIES = Object.freeze([
  'lockstep-public',
  'private-fixed',
  'private-unversioned',
  'app-local',
]);

const DEP_FIELDS = Object.freeze(['dependencies', 'optionalDependencies', 'peerDependencies']);
const GOV_PUBLIC_LISTS = Object.freeze([
  'launchCommitmentPackages',
  'publicNonLaunchCommitmentPackages',
  'internalOrDependencyDirectedPackages',
]);
const GOV_COMMITMENT_LISTS = Object.freeze([
  'launchCommitmentPackages',
  'publicNonLaunchCommitmentPackages',
]);

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wildcardRegex(rel) {
  return new RegExp('^' + rel.split('*').map(escapeRegExp).join('.*') + '$');
}

export function isExplicitExperimental(manifest) {
  if (!manifest || typeof manifest !== 'object') return false;
  if (manifest.status === 'experimental') return true;
  const protoUi = manifest.protoUi;
  if (protoUi && typeof protoUi === 'object' && protoUi.experimental === true) return true;
  if (
    protoUi &&
    typeof protoUi === 'object' &&
    protoUi.release &&
    typeof protoUi.release === 'object' &&
    protoUi.release.experimental === true
  ) {
    return true;
  }
  const keywords = Array.isArray(manifest.keywords) ? manifest.keywords : [];
  return keywords.some((k) => typeof k === 'string' && k.toLowerCase() === 'experimental');
}

function collectExportTargets(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectExportTargets(item, out);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectExportTargets(v, out);
  }
  return out;
}

function targetResolvedInFiles(target, fileSet) {
  if (!target.startsWith('./')) return false;
  const rel = target.slice(2);
  if (!rel.includes('*')) {
    if (fileSet.has(rel)) return true;
    if (rel.startsWith('dist/')) {
      let stem = rel.slice('dist/'.length);
      for (const suffix of ['.d.ts', '.js', '.mjs', '.cjs']) {
        if (stem.endsWith(suffix)) {
          stem = stem.slice(0, -suffix.length);
          break;
        }
      }
      for (const ext of ['.ts', '.tsx', '.mts', '.cts']) {
        if (fileSet.has(`src/${stem}${ext}`)) return true;
      }
    }
    return false;
  }
  const rxMain = wildcardRegex(rel);
  for (const f of fileSet) {
    if (rxMain.test(f)) return true;
  }
  if (rel.startsWith('dist/')) {
    const srcRelBase = rel.slice('dist/'.length);
    const srcRel = 'src/' + srcRelBase;
    for (const ext of ['.ts', '.tsx', '.mts', '.cts']) {
      let mapped = srcRel;
      for (const suffix of ['.d.ts', '.js', '.mjs', '.cjs']) {
        if (mapped.endsWith(suffix)) {
          mapped = mapped.slice(0, -suffix.length);
          break;
        }
      }
      const rx = wildcardRegex(mapped + ext);
      for (const f of fileSet) {
        if (rx.test(f)) return true;
      }
    }
  }
  return false;
}

function depsOf(manifest, byName) {
  const out = [];
  for (const field of DEP_FIELDS) {
    const deps = manifest?.[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const dep of Object.keys(deps)) {
      if (byName.has(dep)) out.push(dep);
    }
  }
  return [...new Set(out)];
}

function findReachableTarget(startName, byName, predicate) {
  const queue = depsOf(byName.get(startName).manifest, byName).map((name) => ({
    name,
    trail: [startName, name],
  }));
  const seen = new Set();
  while (queue.length > 0) {
    const { name, trail } = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    if (predicate(name)) return trail;
    for (const next of depsOf(byName.get(name).manifest, byName)) {
      if (!seen.has(next)) queue.push({ name: next, trail: [...trail, next] });
    }
  }
  return null;
}

export function evaluatePackageHygiene({
  packages,
  governance = {},
  fileLists = {},
  workspaceProjects,
  releaseVersion,
}) {
  const wsProjects = Array.isArray(workspaceProjects) ? workspaceProjects : packages;
  const violations = [];
  const ruleCounts = Object.fromEntries(Object.values(RULE_IDS).map((id) => [id, 0]));
  const add = (rule, pkg, message) => {
    ruleCounts[rule] += 1;
    violations.push({ rule, package: pkg, message });
  };

  const byName = new Map();
  const relSeen = new Set();
  for (const entry of packages) {
    if (!entry || typeof entry.dirRel !== 'string') {
      add(RULE_IDS.statusComplete, '<unknown>', 'workspace package entry missing dirRel');
      continue;
    }
    if (relSeen.has(entry.dirRel)) {
      add(
        RULE_IDS.statusComplete,
        entry.manifest?.name ?? entry.dirRel,
        'duplicate package directory'
      );
    }
    relSeen.add(entry.dirRel);
    const m = entry.manifest;
    const label = isNonEmptyString(m?.name) ? m.name : entry.dirRel;
    if (!m || typeof m !== 'object' || !isNonEmptyString(m.name)) {
      add(RULE_IDS.statusComplete, label, 'manifest must declare a non-empty string name');
      continue;
    }
    if (byName.has(m.name)) {
      add(RULE_IDS.statusComplete, m.name, `duplicate workspace package name ${m.name}`);
      continue;
    }
    byName.set(m.name, { ...entry, manifest: m });
  }

  // Rule 1: package status complete.
  const govListMap = new Map();
  for (const listKey of GOV_PUBLIC_LISTS) {
    const list = Array.isArray(governance[listKey]) ? governance[listKey] : [];
    for (const name of list) {
      if (!isNonEmptyString(name)) {
        add(RULE_IDS.statusComplete, listKey, `non-string entry in governance ${listKey}`);
        continue;
      }
      if (govListMap.has(name)) {
        add(
          RULE_IDS.statusComplete,
          name,
          `duplicate governance listing in ${listKey} and ${govListMap.get(name)}`
        );
      }
      govListMap.set(name, listKey);
    }
  }
  for (const candidate of Array.isArray(governance.candidatePackages)
    ? governance.candidatePackages
    : []) {
    const cname = candidate?.name;
    const status = candidate?.status;
    if (!isNonEmptyString(cname) || !['approved', 'pending', 'deferred'].includes(status)) {
      add(
        RULE_IDS.statusComplete,
        cname ?? '<candidate>',
        `invalid candidate package entry status=${status}`
      );
      continue;
    }
    if (govListMap.has(cname)) {
      add(
        RULE_IDS.statusComplete,
        cname,
        `candidate package duplicates governance tier ${govListMap.get(cname)}`
      );
    }
    govListMap.set(cname, `candidatePackages:${status}`);
  }

  for (const [name, { manifest }] of byName) {
    if (typeof manifest.private !== 'boolean') {
      add(
        RULE_IDS.statusComplete,
        name,
        'private must be an explicit boolean (never inferred by omission)'
      );
    }
    if (manifest.protoUi !== undefined) {
      const pu = manifest.protoUi;
      if (!pu || typeof pu !== 'object' || Array.isArray(pu)) {
        add(RULE_IDS.statusComplete, name, 'protoUi field must be an object when present');
      } else if (
        pu.release !== undefined &&
        (!pu.release || typeof pu.release !== 'object' || Array.isArray(pu.release))
      ) {
        add(RULE_IDS.statusComplete, name, 'protoUi.release must be an object when present');
      }
    }
    if (manifest.private === false && !govListMap.has(name)) {
      add(
        RULE_IDS.statusComplete,
        name,
        'public package is not classified in launch-package-governance.json tiers'
      );
    }
  }

  // Rule 2: public packages have a version.
  for (const [name, { manifest }] of byName) {
    if (manifest.private === false) {
      if (!isNonEmptyString(manifest.version) || !/^\d+\.\d+\.\d+/.test(manifest.version)) {
        add(
          RULE_IDS.publicVersion,
          name,
          `public package version missing or invalid: ${manifest.version ?? '<missing>'}`
        );
      }
    }
  }

  // Rule 3: private packages not in public release or dependency closure.
  for (const listKey of GOV_COMMITMENT_LISTS) {
    const list = Array.isArray(governance[listKey]) ? governance[listKey] : [];
    for (const name of list) {
      const entry = byName.get(name);
      if (entry && entry.manifest.private === true) {
        add(
          RULE_IDS.privateClosure,
          name,
          `private package listed in public governance list ${listKey}`
        );
      }
    }
  }
  for (const [name, { manifest }] of byName) {
    if (manifest.private !== false) continue;
    const chain = findReachableTarget(
      name,
      byName,
      (target) => byName.get(target).manifest.private === true
    );
    if (chain) {
      add(
        RULE_IDS.privateClosure,
        name,
        `public package dependency closure reaches private package: ${chain.join(' -> ')}`
      );
    }
  }

  // Rule 4: experimental packages not depended on by stable public packages.
  for (const [name, { manifest }] of byName) {
    if (manifest.private !== false || isExplicitExperimental(manifest)) continue;
    const chain = findReachableTarget(name, byName, (target) =>
      isExplicitExperimental(byName.get(target).manifest)
    );
    if (chain) {
      add(
        RULE_IDS.experimentalDeps,
        name,
        `stable public package depends on explicit experimental package: ${chain.join(' -> ')}`
      );
    }
  }

  // Rules 5 and 6: exports targets and public README files.
  for (const [name, entry] of byName) {
    const files = new Set(fileLists[entry.dirRel] ?? entry.files ?? []);
    const manifest = entry.manifest;
    if (manifest.private === false && !files.has('README.md')) {
      add(RULE_IDS.publicReadme, name, 'public package must include README.md');
    }
    if (manifest.exports !== undefined) {
      const targets = collectExportTargets(manifest.exports);
      for (const target of targets) {
        if (!targetResolvedInFiles(target, files)) {
          add(
            RULE_IDS.exportsTarget,
            name,
            `exports target does not resolve to a real source or built file: ${target}`
          );
        }
      }
    }
  }

  // Rules 7-9: explicit workspace status/release/role/versionPolicy and public rationale (plan items 12-14).
  const validMetaShape = (m) => {
    const pu = m?.protoUi;
    const vp = pu && typeof pu === 'object' && !Array.isArray(pu) ? pu.versionPolicy : undefined;
    return (
      PACKAGE_STATUSES.includes(m?.status) &&
      typeof m.release === 'boolean' &&
      typeof m.role === 'string' &&
      m.role.trim().length >= 3 &&
      vp !== null &&
      typeof vp === 'object' &&
      !Array.isArray(vp) &&
      VERSION_POLICIES.includes(vp.policy) &&
      typeof vp.publish === 'boolean' &&
      typeof vp.reason === 'string' &&
      vp.reason.trim().length >= 16
    );
  };
  const wsSeen = new Set();
  for (const entry of wsProjects) {
    const m = entry?.manifest;
    const dirRel = entry?.dirRel ?? '<unknown>';
    const label = isNonEmptyString(m?.name) ? m.name : dirRel;
    if (wsSeen.has(dirRel)) {
      add(RULE_IDS.statusMetadata, label, `duplicate workspace project directory ${dirRel}`);
      continue;
    }
    wsSeen.add(dirRel);
    if (!m || typeof m !== 'object') {
      add(RULE_IDS.statusMetadata, label, 'workspace project manifest missing');
      continue;
    }
    if (typeof m.private !== 'boolean') {
      add(
        RULE_IDS.statusComplete,
        label,
        'private must be an explicit boolean on every workspace project'
      );
    }
    if (!validMetaShape(m)) {
      add(
        RULE_IDS.statusMetadata,
        label,
        'requires status (enum), boolean release, non-empty role, and protoUi.versionPolicy {policy, publish, reason >=16 chars}'
      );
      continue;
    }
    const vp = m.protoUi.versionPolicy;
    const semVer =
      typeof m.version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(m.version);
    if (m.private === false && m.status !== 'public' && m.status !== 'deprecated') {
      add(
        RULE_IDS.metadataConsistency,
        label,
        `private:false package must declare status public or deprecated, got ${m.status}`
      );
    }
    if (m.private === true && m.status === 'public') {
      add(RULE_IDS.metadataConsistency, label, 'private:true package cannot declare status public');
    }
    if (m.release !== vp.publish) {
      add(
        RULE_IDS.metadataConsistency,
        label,
        `release (${m.release}) and versionPolicy.publish (${vp.publish}) disagree`
      );
    }
    if (m.private === true && (m.release !== false || vp.publish !== false)) {
      add(
        RULE_IDS.metadataConsistency,
        label,
        'private package must declare release:false and versionPolicy.publish:false'
      );
    }
    if (m.status === 'experimental' && (m.private !== true || m.release !== false)) {
      add(
        RULE_IDS.metadataConsistency,
        label,
        'status experimental must be private:true with release:false'
      );
    }
    if (m.status === 'fixture-only' && (m.private !== true || m.release !== false)) {
      add(
        RULE_IDS.metadataConsistency,
        label,
        'status fixture-only must be private:true with release:false'
      );
    }
    if (vp.policy === 'lockstep-public') {
      if (
        m.private !== false ||
        !isNonEmptyString(m.version) ||
        (isNonEmptyString(releaseVersion) && m.version !== releaseVersion)
      ) {
        add(
          RULE_IDS.metadataConsistency,
          label,
          `lockstep-public requires public package with version equal to ${releaseVersion ?? 'release version'} (got ${m.version ?? '<missing>'})`
        );
      }
    } else if (vp.policy === 'private-unversioned') {
      if (m.private !== true || m.version !== undefined) {
        add(
          RULE_IDS.metadataConsistency,
          label,
          'private-unversioned policy requires private:true and omitted version field'
        );
      }
    } else {
      if (m.private !== true || !semVer) {
        add(
          RULE_IDS.metadataConsistency,
          label,
          `${vp.policy} policy requires private:true with a valid semver version string`
        );
      }
    }
    if (m.private === false) {
      const rat = m.protoUi.publicRationale;
      if (!isNonEmptyString(rat) || rat.trim().length < 24) {
        add(
          RULE_IDS.publicRationale,
          label,
          'public package must carry protoUi.publicRationale (one-sentence reason >=24 chars)'
        );
      }
    }
  }

  const versionExceptions = wsProjects
    .map((e) => e.manifest)
    .filter(
      (m) =>
        m &&
        typeof m === 'object' &&
        m.name &&
        (!isNonEmptyString(m.version) ||
          (isNonEmptyString(releaseVersion) && m.version !== releaseVersion))
    )
    .map((m) => ({
      name: m.name,
      version: m.version ?? null,
      policy: m.protoUi?.versionPolicy?.policy ?? '<undeclared>',
      publish: m.protoUi?.versionPolicy?.publish ?? null,
      reason: m.protoUi?.versionPolicy?.reason ?? '<undeclared>',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const byRule = {};
  for (const v of violations) {
    byRule[v.rule] = (byRule[v.rule] ?? 0) + 1;
  }
  return {
    ok: violations.length === 0,
    packageCount: byName.size,
    publicCount: [...byName.values()].filter((e) => e.manifest.private === false).length,
    privateCount: [...byName.values()].filter((e) => e.manifest.private === true).length,
    workspaceProjectCount: wsProjects.length,
    versionExceptionCount: versionExceptions.length,
    versionExceptions,
    violationCount: violations.length,
    ruleCounts,
    byRule,
    violations,
  };
}

function collectPackageDirs(rootDir) {
  const dirs = [];
  const packagesRoot = join(rootDir, 'packages');
  if (!existsSync(packagesRoot) || !statSync(packagesRoot).isDirectory()) return dirs;
  // Matches pnpm-workspace.yaml 'packages/*' and 'packages/*/*'.
  for (const first of readdirSync(packagesRoot).sort()) {
    if (first === 'node_modules' || first.startsWith('.')) continue;
    const d1 = join(packagesRoot, first);
    if (!statSync(d1).isDirectory()) continue;
    if (existsSync(join(d1, 'package.json')))
      dirs.push(relative(rootDir, d1).replaceAll('\\', '/'));
    for (const second of readdirSync(d1).sort()) {
      if (second === 'node_modules' || second === 'dist' || second.startsWith('.')) continue;
      const d2 = join(d1, second);
      if (!statSync(d2).isDirectory()) continue;
      if (existsSync(join(d2, 'package.json')))
        dirs.push(relative(rootDir, d2).replaceAll('\\', '/'));
    }
  }
  return dirs.sort();
}

function listFilesRelative(dir, current = dir, out = []) {
  for (const name of readdirSync(current).sort()) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(current, name);
    const st = statSync(p);
    if (st.isDirectory()) listFilesRelative(dir, p, out);
    else if (st.isFile()) out.push(relative(dir, p).replaceAll('\\', '/'));
  }
  return out;
}

export function collectWorkspaceInputs(rootDir) {
  const packages = [];
  const fileLists = {};
  for (const dirRel of collectPackageDirs(rootDir)) {
    const absDir = join(rootDir, dirRel);
    const manifest = JSON.parse(readFileSync(join(absDir, 'package.json'), 'utf8'));
    packages.push({ dirRel, manifest });
    fileLists[dirRel] = listFilesRelative(absDir);
  }
  const workspaceProjects = packages.map((p) => ({ dirRel: p.dirRel, manifest: p.manifest }));
  const rootManifestPath = join(rootDir, 'package.json');
  if (existsSync(rootManifestPath)) {
    workspaceProjects.push({
      dirRel: '.',
      manifest: JSON.parse(readFileSync(rootManifestPath, 'utf8')),
    });
  }
  const appsRoot = join(rootDir, 'apps');
  if (existsSync(appsRoot) && statSync(appsRoot).isDirectory()) {
    for (const name of readdirSync(appsRoot).sort()) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const dir = join(appsRoot, name);
      const mp = join(dir, 'package.json');
      if (statSync(dir).isDirectory() && existsSync(mp)) {
        workspaceProjects.push({
          dirRel: `apps/${name}`,
          manifest: JSON.parse(readFileSync(mp, 'utf8')),
        });
      }
    }
  }
  workspaceProjects.sort((a, b) => a.dirRel.localeCompare(b.dirRel));
  const versionFile = join(rootDir, 'VERSION');
  const releaseVersion = existsSync(versionFile)
    ? readFileSync(versionFile, 'utf8').trim()
    : undefined;
  const govPath = join(rootDir, 'internal', 'governance', 'launch-package-governance.json');
  const governance = JSON.parse(readFileSync(govPath, 'utf8'));
  return { packages, workspaceProjects, releaseVersion, governance, fileLists };
}

const USAGE = `Usage: node scripts/ci/package-hygiene.mjs [options]
  --root <dir>          repository root (default: repository containing this script)
  --json <path>         write JSON report atomically to this path
  --help                show this help

Rules: package status complete (all workspace projects require explicit boolean private), public version,
private not in public release closure, experimental not depended on by stable (status/protoUi/keyword markers),
exports targets exist, public packages have README, workspace status/release/role/versionPolicy complete and consistent,
public packages carry protoUi.publicRationale. Non-lockstep or unversioned versions are listed in versionExceptions
and printed on stdout; versions contradicting their declared policy fail status-release-consistency.`;

function parseArgs(argv) {
  const opts = { root: undefined, json: undefined, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help') {
      opts.help = true;
    } else if (arg === '--root' || arg === '--json') {
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) throw new Error(`${arg} requires a value`);
      const key = arg === '--root' ? 'root' : 'json';
      if (opts[key] !== undefined) throw new Error(`${arg} must not be repeated`);
      opts[key] = val;
      i += 1;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return opts;
}

function writeJsonAtomic(path, payload) {
  const abs = resolve(path);
  mkdirSync(dirname(abs), { recursive: true });
  const tmp = join(dirname(abs), `.${basename(abs)}.${process.pid}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    renameSync(tmp, abs);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const rootDir = opts.root ? resolve(opts.root) : scriptRoot;
    const result = evaluatePackageHygiene(collectWorkspaceInputs(rootDir));
    if (opts.json) writeJsonAtomic(opts.json, result);
    for (const v of result.violations) {
      process.stderr.write(`[${v.rule}] ${v.package}: ${v.message}\n`);
    }
    process.stdout.write(
      `[package-hygiene] ok=${result.ok} packages=${result.packageCount} public=${result.publicCount} private=${result.privateCount} violations=${result.violationCount}\n`
    );
    process.stdout.write(
      `[package-hygiene] workspace-projects=${result.workspaceProjectCount} version-exceptions=${result.versionExceptionCount} (declared non-lockstep or unversioned versions)\n`
    );
    for (const ex of result.versionExceptions) {
      process.stdout.write(
        `[version-exception] ${ex.name} version=${ex.version ?? '<none>'} policy=${ex.policy} publish=${ex.publish} reason=${ex.reason}\n`
      );
    }
    return result.ok ? 0 : 1;
  } catch (err) {
    process.stderr.write(
      `[package-hygiene] error: ${err instanceof Error ? err.message : String(err)}\n`
    );
    return 64;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
