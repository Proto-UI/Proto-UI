import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli-entry.mjs', import.meta.url));
const emitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};
const targets = Object.keys(emitters);
const fixtures = [
  {
    id: 'badge',
    file: 'badge.proto.ts',
    source: path.join(repoRoot, 'internal/compiler/examples/readonly-badge.proto.ts.txt'),
    publicName: 'AuthoringBadge',
  },
  {
    id: 'toggle',
    file: 'toggle.proto.ts',
    source: path.join(repoRoot, 'internal/compiler/examples/controlled-toggle.proto.ts.txt'),
    publicName: 'ControlledToggle',
  },
  {
    id: 'context',
    file: 'context.proto.ts',
    source: path.join(
      repoRoot,
      'packages/compiler/test/fixtures/authoring-context/owner.proto.ts.txt'
    ),
    publicName: 'LevelOwner',
  },
];
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function assertSameGeneratedArtifact(actual, expected, label) {
  if (actual === expected) {
    const digest = sha256(actual);
    if (digest === sha256(expected)) return;
  }
  throw new Error(
    `${label}: generated artifact bytes differ ` +
      `(sha256 ${sha256(actual)} != ${sha256(expected)})`
  );
}

function createWorkspace(t) {
  const directory = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'proto-fresh-order-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const fixture of fixtures) {
    writeFileSync(path.join(directory, fixture.file), readFileSync(fixture.source, 'utf8'));
  }
  const projectFile = path.join(directory, 'tsconfig.json');
  writeFileSync(
    projectFile,
    JSON.stringify(
      {
        compilerOptions: {
          paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] },
        },
        files: fixtures.map((fixture) => fixture.file),
      },
      null,
      2
    )
  );
  return {
    directory,
    projectFile,
    roots: fixtures.map((fixture) => path.join(directory, fixture.file)),
  };
}

function compileInProcess(workspace, roots, fixture, target, publicName = fixture.publicName) {
  const program = createProtoProgram({
    rootNames: roots,
    currentDirectory: workspace.directory,
    project: workspace.projectFile,
  });
  const production = produceComponentIR(program, {
    fileName: path.join(workspace.directory, fixture.file),
    exportName: 'default',
    publicName,
  });
  assert.equal(
    production.status,
    'produced',
    `${fixture.id}: ${JSON.stringify(production.diagnostics)}`
  );
  const componentBeforeEmit = JSON.stringify(production.component);
  const output = emitters[target](production.component);
  assert.equal(
    JSON.stringify(production.component),
    componentBeforeEmit,
    `${fixture.id}/${target}: emission mutated ComponentIR`
  );
  return { closure: production.sourceClosure, component: production.component, output };
}

function runCli(cwd, args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function freshLintReport(workspace, roots) {
  const relativeRoots = roots.map((root) => path.relative(workspace.directory, root));
  const result = runCli(workspace.directory, [
    'lint',
    ...relativeRoots,
    '--project',
    'tsconfig.json',
    '--json',
  ]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.equal(report.analysisComplete, true);
  assert.equal(report.sourceValid, true);
  return report;
}

function freshCompile(workspace, fixture, target, extraArgs = []) {
  const result = runCli(workspace.directory, [
    'compile',
    fixture.file,
    '--target',
    target,
    '--project',
    'tsconfig.json',
    // Without --name the CLI names a default export after the file stem (`context.proto.ts`
    // compiles as `Context`); the in-process baseline passes the fixture's public name.
    '--name',
    fixture.publicName,
    ...extraArgs,
  ]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  return result.stdout;
}

test('module order permutations keep source closures and generated artifacts byte-identical', (t) => {
  const workspace = createWorkspace(t);
  const roots = workspace.roots;
  const orders = [roots, [...roots].reverse(), [roots[1], roots[2], roots[0]]];
  const sortedRoots = [...roots].sort();
  assert.equal(new Set(orders.map((order) => order.join('\0'))).size, orders.length);

  const baselines = new Map();
  let baselineDigest;
  let baselineConfigurationHash;
  for (const [orderIndex, order] of orders.entries()) {
    const program = createProtoProgram({
      rootNames: order,
      currentDirectory: workspace.directory,
      project: workspace.projectFile,
    });
    for (const fixture of fixtures) {
      for (const target of targets) {
        const production = produceComponentIR(program, {
          fileName: path.join(workspace.directory, fixture.file),
          exportName: 'default',
          publicName: fixture.publicName,
        });
        assert.equal(
          production.status,
          'produced',
          `${fixture.id}/${target}: ${JSON.stringify(production.diagnostics)}`
        );
        const closure = production.sourceClosure;
        assert.equal(closure.complete, true, JSON.stringify(closure.missing));
        assert.deepEqual(closure.rootNames, sortedRoots);
        assert.match(closure.digest, /^[\da-f]{64}$/);
        assert.match(closure.configurationHash, /^[\da-f]{64}$/);
        if (baselineDigest === undefined) {
          baselineDigest = closure.digest;
          baselineConfigurationHash = closure.configurationHash;
        } else {
          assert.equal(closure.digest, baselineDigest, `${fixture.id}/${target} closure digest`);
          assert.equal(
            closure.configurationHash,
            baselineConfigurationHash,
            `${fixture.id}/${target} configuration hash`
          );
        }

        const componentBeforeEmit = JSON.stringify(production.component);
        const output = emitters[target](production.component);
        assert.equal(
          JSON.stringify(production.component),
          componentBeforeEmit,
          `${fixture.id}/${target}: order ${orderIndex} emission mutated ComponentIR`
        );
        const key = `${fixture.id}/${target}`;
        if (!baselines.has(key)) {
          baselines.set(key, { bytes: output, digest: sha256(output) });
        } else {
          const baseline = baselines.get(key);
          assert.equal(sha256(output), baseline.digest, `${key} artifact digest`);
          assert.equal(output, baseline.bytes, `${key} artifact bytes`);
          assertSameGeneratedArtifact(output, baseline.bytes, `${key} order ${orderIndex}`);
        }
      }
    }
  }
  assert.equal(baselines.size, fixtures.length * targets.length);
});

test('fresh isolated compiler processes match in-process digests and artifacts', (t) => {
  const workspace = createWorkspace(t);
  const roots = workspace.roots;
  const orders = [roots, [...roots].reverse(), [roots[1], roots[2], roots[0]]];
  const baselineProduction = produceComponentIR(
    createProtoProgram({
      rootNames: roots,
      currentDirectory: workspace.directory,
      project: workspace.projectFile,
    }),
    {
      fileName: path.join(workspace.directory, fixtures[0].file),
      exportName: 'default',
      publicName: fixtures[0].publicName,
    }
  );
  assert.equal(
    baselineProduction.status,
    'produced',
    JSON.stringify(baselineProduction.diagnostics)
  );
  const inProcessClosure = baselineProduction.sourceClosure;

  for (const order of orders) {
    const report = freshLintReport(workspace, order);
    assert.equal(report.sourceClosure.complete, true, JSON.stringify(report.sourceClosure.missing));
    assert.equal(report.sourceClosure.digest, inProcessClosure.digest);
    assert.equal(report.sourceClosure.configurationHash, inProcessClosure.configurationHash);
    assert.deepEqual(report.sourceClosure.rootNames, [...roots].sort());
  }

  const baselineArtifacts = new Map();
  for (const fixture of fixtures) {
    for (const target of targets) {
      baselineArtifacts.set(
        `${fixture.id}/${target}`,
        compileInProcess(workspace, roots, fixture, target).output
      );
    }
  }

  const spawnOrder = [fixtures[2], fixtures[0], fixtures[1]];
  const targetOrder = ['web-components', 'vue2', 'vue3', 'react'];
  for (const fixture of spawnOrder) {
    for (const target of targetOrder) {
      const output = freshCompile(workspace, fixture, target);
      assertSameGeneratedArtifact(
        output,
        baselineArtifacts.get(`${fixture.id}/${target}`),
        `${fixture.id}/${target} fresh process`
      );
    }
  }
});

test('interleaved and failed compilations leak no state across fixtures or targets', (t) => {
  const workspace = createWorkspace(t);
  const isolated = new Map();
  for (const fixture of fixtures) {
    for (const target of targets) {
      isolated.set(
        `${fixture.id}/${target}`,
        compileInProcess(workspace, [path.join(workspace.directory, fixture.file)], fixture, target)
          .output
      );
    }
  }

  const brokenFile = path.join(workspace.directory, 'broken.proto.ts');
  writeFileSync(brokenFile, 'export const broken: number = "not a number";\n');
  let brokenChecked = false;
  const sequence = [fixtures[0], fixtures[1], fixtures[2], fixtures[1], fixtures[0], fixtures[2]];
  for (const [index, fixture] of sequence.entries()) {
    if (!brokenChecked) {
      const brokenProgram = createProtoProgram({
        rootNames: [brokenFile],
        currentDirectory: workspace.directory,
        project: workspace.projectFile,
      });
      const broken = produceComponentIR(brokenProgram, {
        fileName: brokenFile,
        publicName: 'OrderProbe',
      });
      assert.equal(broken.status, 'unavailable');
      assert.ok(
        broken.diagnostics.some((diagnostic) => diagnostic.category === 'source-invalid'),
        JSON.stringify(broken.diagnostics)
      );
      assert.equal(
        broken.sourceClosure.complete,
        true,
        JSON.stringify(broken.sourceClosure.missing)
      );
      brokenChecked = true;
    }
    for (const target of targets) {
      const { output } = compileInProcess(workspace, workspace.roots, fixture, target);
      assertSameGeneratedArtifact(
        output,
        isolated.get(`${fixture.id}/${target}`),
        `${fixture.id}/${target} sequence ${index}`
      );
    }
  }
  assert.equal(brokenChecked, true);

  const sharedName = 'SharedOrderProbe';
  const badgeFirst = compileInProcess(
    workspace,
    workspace.roots,
    fixtures[0],
    'react',
    sharedName
  ).output;
  const toggleShared = compileInProcess(
    workspace,
    workspace.roots,
    fixtures[1],
    'react',
    sharedName
  ).output;
  const badgeAgain = compileInProcess(
    workspace,
    workspace.roots,
    fixtures[0],
    'react',
    sharedName
  ).output;
  assertSameGeneratedArtifact(badgeAgain, badgeFirst, 'shared public name badge rerun');
  assert.notEqual(badgeFirst, toggleShared);
});

test('negative controls reject mutated artifacts and order-sensitive cache keys', (t) => {
  const workspace = createWorkspace(t);
  const roots = workspace.roots;
  const forwardRoots = [...roots];
  const reverseRoots = [...roots].reverse();
  const forward = compileInProcess(workspace, forwardRoots, fixtures[0], 'react');
  const reverse = compileInProcess(workspace, reverseRoots, fixtures[0], 'react');
  assertSameGeneratedArtifact(reverse.output, forward.output, 'order control baseline');
  assert.equal(reverse.closure.digest, forward.closure.digest);

  const mutated = `${forward.output}\n// mutated generated output\n`;
  assert.notEqual(mutated, forward.output);
  assert.notEqual(sha256(mutated), sha256(forward.output));
  assert.throws(
    () => assertSameGeneratedArtifact(mutated, forward.output, 'mutated control'),
    /generated artifact bytes differ/
  );

  const relativeForward = forwardRoots.map((root) => path.relative(workspace.directory, root));
  const relativeReverse = reverseRoots.map((root) => path.relative(workspace.directory, root));
  const orderSensitiveKey = (rootOrder, target) => sha256(JSON.stringify([rootOrder, target]));
  const canonicalKey = (closureDigest, target) => sha256(JSON.stringify([closureDigest, target]));
  assert.notEqual(
    orderSensitiveKey(relativeForward, 'react'),
    orderSensitiveKey(relativeReverse, 'react')
  );
  const orderedCache = new Map([[orderSensitiveKey(relativeForward, 'react'), forward.output]]);
  assert.equal(orderedCache.has(orderSensitiveKey(relativeReverse, 'react')), false);
  const canonicalCache = new Map([[canonicalKey(forward.closure.digest, 'react'), forward.output]]);
  assert.equal(canonicalCache.get(canonicalKey(reverse.closure.digest, 'react')), reverse.output);
});
