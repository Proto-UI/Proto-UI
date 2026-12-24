import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  PACKAGE_STATUSES,
  RULE_IDS,
  VERSION_POLICIES,
  collectWorkspaceInputs,
  evaluatePackageHygiene,
} from '../package-hygiene.mjs';

const SCRIPT = fileURLToPath(new URL('../package-hygiene.mjs', import.meta.url));
const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function basePackages() {
  return [
    {
      dirRel: 'packages/pub-a',
      manifest: {
        name: '@proto.ui/pub-a',
        private: false,
        version: '0.4.0-alpha.0',
        status: 'public',
        release: true,
        role: 'test-public-module',
        protoUi: {
          versionPolicy: {
            policy: 'lockstep-public',
            publish: true,
            reason: 'Synthetic public lockstep fixture package for hygiene unit tests',
          },
          publicRationale:
            'Synthetic public rationale sentence explaining why this test package exists.',
        },
        dependencies: { '@proto.ui/pub-b': 'workspace:*' },
      },
      files: ['package.json', 'README.md', 'src/index.ts'],
    },
    {
      dirRel: 'packages/pub-b',
      manifest: {
        name: '@proto.ui/pub-b',
        private: false,
        version: '0.4.0-alpha.0',
        status: 'public',
        release: true,
        role: 'test-public-module',
        protoUi: {
          versionPolicy: {
            policy: 'lockstep-public',
            publish: true,
            reason: 'Synthetic public lockstep fixture package for hygiene unit tests',
          },
          publicRationale:
            'Second synthetic public rationale sentence distinct from package A for uniqueness checks.',
        },
        exports: {
          '.': { types: './dist/index.d.ts', import: './dist/index.js' },
          './widgets/*': './dist/widgets/*.js',
        },
      },
      files: ['package.json', 'README.md', 'src/index.ts', 'src/widgets/a.ts'],
    },
    {
      dirRel: 'packages/priv-c',
      manifest: {
        name: '@proto.ui/priv-c',
        private: true,
        status: 'private',
        release: false,
        role: 'test-private-helper',
        protoUi: {
          versionPolicy: {
            policy: 'private-unversioned',
            publish: false,
            reason: 'Synthetic private helper without version field for version policy unit tests',
          },
        },
      },
      files: ['package.json'],
    },
  ];
}

function baseGovernance() {
  return {
    launchCommitmentPackages: ['@proto.ui/pub-a'],
    publicNonLaunchCommitmentPackages: ['@proto.ui/pub-b'],
    internalOrDependencyDirectedPackages: [],
    candidatePackages: [],
  };
}

function evaluate(packages = basePackages(), governance = baseGovernance()) {
  const fileLists = Object.fromEntries(packages.map((p) => [p.dirRel, p.files ?? []]));
  return evaluatePackageHygiene({ packages, governance, fileLists });
}

test('healthy synthetic workspace passes package hygiene and metadata rules', () => {
  const result = evaluate();
  assert.equal(result.ok, true, JSON.stringify(result.violations));
  assert.equal(result.packageCount, 3);
  assert.equal(result.publicCount, 2);
  assert.equal(result.privateCount, 1);
  assert.equal(result.violationCount, 0);
});

test('rule 1 status-complete catches missing private flag, duplicate governance and unclassified public package', () => {
  const missingPriv = basePackages();
  delete missingPriv[2].manifest.private;
  assert.ok(
    evaluate(missingPriv).violations.some(
      (v) => v.rule === RULE_IDS.statusComplete && v.package === '@proto.ui/priv-c'
    )
  );

  const unlisted = basePackages();
  unlisted.push({
    dirRel: 'packages/pub-extra',
    manifest: { name: '@proto.ui/pub-extra', private: false, version: '0.4.0-alpha.0' },
    files: ['package.json', 'README.md'],
  });
  assert.ok(
    evaluate(unlisted).violations.some(
      (v) => v.rule === RULE_IDS.statusComplete && v.message.includes('governance')
    )
  );

  const dupGov = baseGovernance();
  dupGov.internalOrDependencyDirectedPackages.push('@proto.ui/pub-a');
  assert.ok(
    evaluate(basePackages(), dupGov).violations.some((v) => v.rule === RULE_IDS.statusComplete)
  );
});

test('rule 2 public-has-version catches missing or invalid public version but allows private without version', () => {
  const pkgs = basePackages();
  delete pkgs[2].manifest.version;
  assert.equal(evaluate(pkgs).ok, true);

  pkgs[1].manifest.version = 'not-a-version';
  const r = evaluate(pkgs);
  assert.equal(r.ruleCounts[RULE_IDS.publicVersion], 1);
  assert.equal(
    r.violations.find((v) => v.rule === RULE_IDS.publicVersion).package,
    '@proto.ui/pub-b'
  );
});

test('rule 3 private-not-in-release-closure catches transitive dependency on private package', () => {
  const pkgs = basePackages();
  pkgs[1].manifest.dependencies = { '@proto.ui/priv-c': 'workspace:*' };
  const r = evaluate(pkgs);
  const v = r.violations.find(
    (item) => item.rule === RULE_IDS.privateClosure && item.package === '@proto.ui/pub-a'
  );
  assert.ok(v, JSON.stringify(r.violations));
  assert.match(v.message, /@proto\.ui\/pub-a -> @proto\.ui\/pub-b -> @proto\.ui\/priv-c/);
  assert.equal(r.ruleCounts[RULE_IDS.publicVersion], 0);

  const gov = baseGovernance();
  gov.launchCommitmentPackages.push('@proto.ui/priv-c');
  assert.ok(
    evaluate(basePackages(), gov).violations.some((item) => item.rule === RULE_IDS.privateClosure)
  );
});

test('rule 4 experimental rule uses explicit markers (status/protoUi/keyword) only and checks transitive stable dependencies', () => {
  const mkChain = () => {
    const pkgs = basePackages();
    pkgs[1].manifest.dependencies = { '@proto.ui/priv-c': 'workspace:*' }; // pub-a -> pub-b -> priv-c
    pkgs[2].manifest.private = false;
    pkgs[2].manifest.version = '0.4.0-alpha.0';
    pkgs[2].manifest.status = 'public';
    pkgs[2].manifest.release = true;
    pkgs[2].manifest.protoUi = {
      versionPolicy: {
        policy: 'lockstep-public',
        publish: true,
        reason: 'Synthetic promoted public package for dependency closure chain tests',
      },
      publicRationale: 'Promoted synthetic public rationale sentence for chain tests in rule four.',
    };
    pkgs[2].manifest.description = 'Experimental module description prose without explicit marker';
    pkgs[2].files.push('README.md');
    return pkgs;
  };
  const cleanGov = {
    launchCommitmentPackages: ['@proto.ui/pub-a'],
    publicNonLaunchCommitmentPackages: ['@proto.ui/pub-b'],
    internalOrDependencyDirectedPackages: ['@proto.ui/priv-c'],
    candidatePackages: [],
  };

  assert.equal(
    evaluate(mkChain(), cleanGov).ok,
    true,
    'prose-only Experimental is not misclassified'
  );

  const marked = mkChain();
  marked[2].manifest.keywords = ['experimental'];
  const r = evaluate(marked, cleanGov);
  assert.equal(
    r.ruleCounts[RULE_IDS.experimentalDeps],
    2,
    'both pub-a (transitive) and pub-b (direct) flagged'
  );
  assert.deepEqual(
    new Set(r.violations.filter((v) => v.rule === RULE_IDS.experimentalDeps).map((v) => v.package)),
    new Set(['@proto.ui/pub-a', '@proto.ui/pub-b'])
  );

  marked[0].manifest.keywords = ['experimental'];
  marked[1].manifest.keywords = ['experimental'];
  assert.equal(
    evaluate(marked, cleanGov).ok,
    true,
    'experimental consumers may depend on experimental'
  );

  const protoMarked = mkChain();
  protoMarked[2].manifest.protoUi = { ...protoMarked[2].manifest.protoUi, experimental: true };
  assert.equal(evaluate(protoMarked, cleanGov).ruleCounts[RULE_IDS.experimentalDeps], 2);
});

test('rule 5 exports-target-exists checks exact, dist stem, array and wildcard targets', () => {
  const pkgs = basePackages();
  pkgs[1].manifest.exports['./missing-src'] = './src/nonexistent.ts';
  assert.equal(evaluate(pkgs).ruleCounts[RULE_IDS.exportsTarget], 1);

  pkgs[1].manifest.exports['./missing-src'] = { default: ['./missing-a.js', './src/index.ts'] };
  assert.equal(evaluate(pkgs).ruleCounts[RULE_IDS.exportsTarget], 1);

  pkgs[1].manifest.exports['./missing-src'] = './src/index.ts';
  assert.equal(evaluate(pkgs).ok, true);

  pkgs[1].manifest.exports['./widgets/*'] = './dist/widgets/*.js';
  assert.equal(evaluate(pkgs).ok, true, 'dist wildcard matches mapped src .ts files');

  pkgs[1].manifest.exports['./widgets/*'] = './dist/none/*.js';
  assert.equal(evaluate(pkgs).ruleCounts[RULE_IDS.exportsTarget], 1);
});

test('rule 6 public-has-readme requires README.md only for public packages', () => {
  const pkgs = basePackages();
  pkgs[1].files = pkgs[1].files.filter((f) => f !== 'README.md');
  const r = evaluate(pkgs);
  assert.equal(r.ruleCounts[RULE_IDS.publicReadme], 1);
  assert.equal(r.violations[0].package, '@proto.ui/pub-b');
});

test('real repository packages pass package hygiene and metadata rules with zero violations', () => {
  const result = evaluatePackageHygiene(collectWorkspaceInputs(REPO_ROOT));
  assert.equal(result.ok, true, JSON.stringify(result.violations.slice(0, 10), null, 2));
  assert.ok(result.packageCount >= 50, `expected library packages, got ${result.packageCount}`);
});

test('CLI --help exits 0 and --root on a fixture repo writes JSON and returns proper exit codes', (t) => {
  const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);

  const root = mkdtempSync(join(tmpdir(), 'pkg-hygiene-fixture-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'packages/a/src'), { recursive: true });
  writeFileSync(
    join(root, 'packages/a/package.json'),
    JSON.stringify({
      name: '@proto.ui/a',
      private: false,
      version: '0.4.0-alpha.0',
      status: 'public',
      release: true,
      role: 'fixture-library',
      protoUi: {
        versionPolicy: {
          policy: 'lockstep-public',
          publish: true,
          reason: 'Fixture package for CLI hygiene integration test coverage',
        },
        publicRationale: 'Fixture public rationale sentence for CLI integration test verification.',
      },
      exports: { '.': './src/index.ts' },
    }),
    'utf8'
  );
  writeFileSync(join(root, 'packages/a/src/index.ts'), 'export const a = 1;\n', 'utf8');
  writeFileSync(join(root, 'packages/a/README.md'), '# A\n', 'utf8');
  mkdirSync(join(root, 'internal/governance'), { recursive: true });
  writeFileSync(
    join(root, 'internal/governance/launch-package-governance.json'),
    JSON.stringify({
      launchCommitmentPackages: ['@proto.ui/a'],
      publicNonLaunchCommitmentPackages: [],
      internalOrDependencyDirectedPackages: [],
    }),
    'utf8'
  );

  const outJson = join(root, 'out', 'report.json');
  const okRun = spawnSync(process.execPath, [SCRIPT, '--root', root, '--json', outJson], {
    encoding: 'utf8',
  });
  assert.equal(okRun.status, 0, okRun.stderr);
  assert.equal(JSON.parse(readFileSync(outJson, 'utf8')).ok, true);

  writeFileSync(
    join(root, 'packages/a/package.json'),
    JSON.stringify({
      name: '@proto.ui/a',
      private: false,
      version: '0.4.0-alpha.0',
      exports: { '.': './src/missing-does-not-exist.ts' },
    }),
    'utf8'
  );
  const badRun = spawnSync(process.execPath, [SCRIPT, '--root', root], { encoding: 'utf8' });
  assert.equal(badRun.status, 1);
  assert.match(badRun.stderr, /exports-target-exists/);

  const usageErr = spawnSync(process.execPath, [SCRIPT, '--unknown-flag'], { encoding: 'utf8' });
  assert.equal(usageErr.status, 64);
});

test('status vocabularies export the six statuses and four version policies', () => {
  assert.deepEqual(
    [...PACKAGE_STATUSES],
    ['public', 'private', 'experimental', 'generated', 'fixture-only', 'deprecated']
  );
  assert.deepEqual(
    [...VERSION_POLICIES],
    ['lockstep-public', 'private-fixed', 'private-unversioned', 'app-local']
  );
});

test('status-metadata-complete catches missing or invalid status, release, role, and versionPolicy fields', () => {
  const mutations = [
    (m) => delete m.status,
    (m) => (m.status = 'guessed-status'),
    (m) => delete m.release,
    (m) => (m.role = 'x'),
    (m) => delete m.protoUi.versionPolicy,
    (m) => (m.protoUi.versionPolicy.reason = 'too short'),
    (m) => (m.protoUi.versionPolicy.policy = 'guess-from-dir'),
    (m) => delete m.protoUi.versionPolicy.publish,
  ];
  for (const mutate of mutations) {
    const pkgs = basePackages();
    mutate(pkgs[2].manifest);
    const r = evaluate(pkgs);
    assert.equal(r.ok, false);
    assert.equal(r.ruleCounts[RULE_IDS.statusMetadata], 1, JSON.stringify(r.violations));
  }

  const ws = [
    ...basePackages(),
    {
      dirRel: 'apps/demo',
      manifest: { name: 'demo-app' },
    },
  ];
  const r = evaluatePackageHygiene({
    packages: basePackages(),
    workspaceProjects: ws,
    governance: baseGovernance(),
    fileLists: {},
  });
  assert.ok(
    r.violations.some((v) => v.rule === RULE_IDS.statusMetadata && v.package === 'demo-app')
  );
  assert.ok(
    r.violations.some(
      (v) => v.rule === RULE_IDS.statusComplete && v.message.includes('every workspace project')
    )
  );
});

test('status-release-consistency enforces private, status, release, publish, and version policy coherence', () => {
  const cases = [
    (p) => {
      p[2].manifest.release = true;
      p[2].manifest.protoUi.versionPolicy.publish = true;
    },
    (p) => {
      p[0].manifest.status = 'experimental';
    },
    (p) => {
      p[0].manifest.version = '0.3.0';
    },
    (p) => {
      p[2].manifest.version = '0.1.0';
    },
    (p) => {
      p[2].manifest.version = 'not-semver';
      p[2].manifest.protoUi.versionPolicy.policy = 'private-fixed';
    },
    (p) => {
      p[2].manifest.protoUi.versionPolicy.publish = true;
    },
    (p) => {
      p[2].manifest.status = 'public';
    },
  ];
  for (const mutate of cases) {
    const pkgs = basePackages();
    mutate(pkgs);
    const r = evaluatePackageHygiene({
      packages: pkgs,
      governance: baseGovernance(),
      fileLists: Object.fromEntries(pkgs.map((p) => [p.dirRel, p.files])),
      releaseVersion: '0.4.0-alpha.0',
    });
    assert.equal(r.ok, false);
    assert.ok(r.ruleCounts[RULE_IDS.metadataConsistency] >= 1, JSON.stringify(r.violations));
  }
});

test('public-rationale-present requires a substantive one-sentence rationale on public packages only', () => {
  const pkgs = basePackages();
  pkgs[1].manifest.protoUi.publicRationale = 'short';
  const r = evaluate(pkgs);
  assert.equal(r.ruleCounts[RULE_IDS.publicRationale], 1);
  assert.equal(
    r.violations.find((v) => v.rule === RULE_IDS.publicRationale).package,
    '@proto.ui/pub-b'
  );
  assert.equal(evaluate().ok, true);
});

test('status experimental participates in rule 4 experimental dependency protection', () => {
  const pkgs = basePackages();
  pkgs[2].manifest.status = 'experimental';
  pkgs[1].manifest.dependencies = { '@proto.ui/priv-c': 'workspace:*' };
  const r = evaluate(pkgs);
  assert.equal(r.ruleCounts[RULE_IDS.experimentalDeps], 2, JSON.stringify(r.violations));
});

test('versionExceptions explicitly lists sanctioned non-lockstep versions and fails unsanctioned ones', () => {
  const sanctioned = basePackages();
  sanctioned[2].manifest.version = '0.1.0';
  sanctioned[2].manifest.protoUi.versionPolicy = {
    policy: 'private-fixed',
    publish: false,
    reason:
      'Pinned 0.1.0 internal tool version retained for workspace consumers and never published',
  };
  const sancWs = [
    ...sanctioned,
    {
      dirRel: '.',
      manifest: {
        name: 'proto-ui-root',
        private: true,
        status: 'private',
        release: false,
        role: 'workspace-root',
        protoUi: {
          versionPolicy: {
            policy: 'private-unversioned',
            publish: false,
            reason: 'Root workspace manifest intentionally unversioned and unpublished',
          },
        },
      },
    },
  ];
  const r1 = evaluatePackageHygiene({
    packages: sanctioned,
    workspaceProjects: sancWs,
    governance: baseGovernance(),
    fileLists: Object.fromEntries(sanctioned.map((p) => [p.dirRel, p.files])),
    releaseVersion: '0.4.0-alpha.0',
  });
  assert.equal(r1.ok, true, JSON.stringify(r1.violations));
  assert.equal(r1.versionExceptionCount, 2);
  const byName = Object.fromEntries(r1.versionExceptions.map((e) => [e.name, e]));
  assert.equal(byName['@proto.ui/priv-c'].version, '0.1.0');
  assert.equal(byName['@proto.ui/priv-c'].policy, 'private-fixed');
  assert.ok(byName['proto-ui-root'] && byName['proto-ui-root'].version === null);
  assert.ok(r1.versionExceptions.every((e) => e.reason.length >= 16 && e.publish === false));

  const unsanctioned = basePackages();
  unsanctioned[2].manifest.version = '0.1.0';
  const r2 = evaluatePackageHygiene({
    packages: unsanctioned,
    governance: baseGovernance(),
    fileLists: Object.fromEntries(unsanctioned.map((p) => [p.dirRel, p.files])),
    releaseVersion: '0.4.0-alpha.0',
  });
  assert.equal(r2.ok, false);
  assert.ok(r2.ruleCounts[RULE_IDS.metadataConsistency] >= 1);
});

test('live workspaceProjects covers root and apps with explicit private flag and policy-backed exceptions', () => {
  const inputs = collectWorkspaceInputs(REPO_ROOT);
  const byDir = Object.fromEntries(inputs.workspaceProjects.map((e) => [e.dirRel, e.manifest]));
  assert.equal(byDir['.'].private, true);
  assert.equal(byDir['apps/www'].private, true);
  assert.equal(byDir['apps/workspace'].private, true);
  assert.equal(inputs.releaseVersion, inputs.packages[0].manifest.version);
  const result = evaluatePackageHygiene(inputs);
  assert.equal(result.ok, true, JSON.stringify(result.violations.slice(0, 10)));
  assert.ok(result.workspaceProjectCount >= 63);
  assert.ok(result.versionExceptionCount >= 16);
  assert.ok(result.versionExceptions.every((e) => e.publish === false));
});
