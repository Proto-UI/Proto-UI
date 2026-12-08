import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runInternalDocsCheck } from '../check-internal-docs.mjs';
import { checkApiPropsTables, checkPublicDiagrams } from '../check-public-docs.mjs';
import { computeCounts } from '../../coverage-matrices/render-consumer-matrices.mjs';

test('runInternalDocsCheck normalizes ./ and .. segments and deduplicates partial file lists', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pui-wave10-internal-docs-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  await fs.mkdir(path.join(root, 'internal/governance'), { recursive: true });
  await fs.mkdir(path.join(root, 'internal/compiler'), { recursive: true });
  await fs.mkdir(path.join(root, 'internal/baselines'), { recursive: true });

  const relFile = 'internal/compiler/sample.md';
  const absFile = path.join(root, relFile);
  await fs.writeFile(
    absFile,
    '# Sample\n\nSee `/Users/alice/local-project/foo.ts` for details.\n',
    'utf8'
  );

  const noBaseline = await runInternalDocsCheck({
    root,
    files: [`./${relFile}`],
    useBaseline: false,
  });
  assert.equal(noBaseline.checkedCount, 1);
  assert.equal(noBaseline.ok, false);
  assert.ok(noBaseline.diagnostics.length >= 1);

  // Write a matching baseline entry for relFile, then verify `..` and duplicate paths match baseline cleanly.
  const baselinePath = 'internal/baselines/internal-docs-debt.json';
  const countsByRule = {};
  for (const diag of noBaseline.diagnostics) {
    countsByRule[diag.rule] = (countsByRule[diag.rule] ?? 0) + 1;
  }
  await fs.writeFile(
    path.join(root, baselinePath),
    JSON.stringify({ schemaVersion: 1, files: { [relFile]: countsByRule } }, null, 2),
    'utf8'
  );

  const dotdot = await runInternalDocsCheck({
    root,
    files: ['internal/governance/../compiler/sample.md'],
    useBaseline: true,
    baselinePath,
  });
  assert.equal(dotdot.checkedCount, 1);
  assert.equal(dotdot.ok, true, JSON.stringify(dotdot.failures));

  const duplicated = await runInternalDocsCheck({
    root,
    files: [relFile, `./${relFile}`, absFile],
    useBaseline: true,
    baselinePath,
  });
  assert.equal(duplicated.checkedCount, 1);
  assert.equal(duplicated.ok, true, JSON.stringify(duplicated.failures));
});

test('checkApiPropsTables handles /> inside JSX strings and reversed rows/headers attribute order', () => {
  const docWithTagInString = {
    file: 'apps/www/src/content/docs/example.mdx',
    text: `<ApiPropsTable
  headers={{ name: 'Prop', type: 'Type', default: 'Default' }}
  rows={[
    { name: 'icon', type: '<Icon />', default: 'null' },
    { name: 'mode', type: 'string', default: 'This is a long prose sentence. Second sentence here.' },
  ]}
/>`,
  };
  const errors1 = checkApiPropsTables({ documents: [docWithTagInString] });
  assert.equal(errors1.length, 1, JSON.stringify(errors1));
  assert.match(errors1[0], /prose or overly long text into "default"/);

  // When rows appears BEFORE headers, headers.default must not be mistakenly scanned as a row default.
  const docRowsBeforeHeaders = {
    file: 'apps/www/src/content/docs/reversed.mdx',
    text: `<ApiPropsTable
  rows={[
    { name: 'open', type: 'boolean', default: 'false' },
  ]}
  headers={{ name: 'Prop', type: 'Type', default: 'Default' }}
/>`,
  };
  const errors2 = checkApiPropsTables({ documents: [docRowsBeforeHeaders] });
  assert.deepEqual(errors2, []);
});

test('checkPublicDiagrams flags SVG <marker> shapes that omit fill (defaulting to solid black)', () => {
  const baseSvg = (marker) => `<svg xmlns="http://www.w3.org/2000/svg">
  <style>
    @media (prefers-color-scheme: dark) { :root { --ink: #fff; } }
    text { font-family: Excalifont, sans-serif; }
  </style>
  <defs>${marker}</defs>
</svg>`;

  const implicitBlackErrors = checkPublicDiagrams({
    diagrams: [
      {
        file: 'apps/www/public/diagrams/implicit-black.svg',
        text: baseSvg('<marker id="a"><polygon points="0,0 10,5 0,10" /></marker>'),
      },
    ],
  });
  assert.equal(implicitBlackErrors.length, 1, JSON.stringify(implicitBlackErrors));
  assert.match(implicitBlackErrors[0], /solid-filled <marker>/);

  const openShapeErrors = checkPublicDiagrams({
    diagrams: [
      {
        file: 'apps/www/public/diagrams/open-shape.svg',
        text: baseSvg(
          '<marker id="a"><path d="M0 0 L8 4 L0 8" fill="none" stroke="currentColor" /></marker>'
        ),
      },
    ],
  });
  assert.deepEqual(openShapeErrors, []);

  const inheritedNoneErrors = checkPublicDiagrams({
    diagrams: [
      {
        file: 'apps/www/public/diagrams/inherited-none.svg',
        text: baseSvg(
          '<marker id="a" fill="none"><path d="M0 0 L8 4 L0 8" stroke="currentColor" /></marker>'
        ),
      },
    ],
  });
  assert.deepEqual(inheritedNoneErrors, []);
});

test('computeCounts rejects Object.prototype property names such as toString and constructor', () => {
  for (const bad of ['toString', 'constructor', 'valueOf', '__proto__']) {
    assert.throws(
      () => computeCounts([{ id: 'r1', state: bad }], 'state', ['ready', 'blocked']),
      /unexpected state/
    );
  }
  assert.deepEqual(
    computeCounts(
      [
        { id: 'r1', state: 'ready' },
        { id: 'r2', state: 'ready' },
        { id: 'r3', state: 'blocked' },
      ],
      'state',
      ['ready', 'blocked']
    ),
    { ready: 2, blocked: 1 }
  );
});
