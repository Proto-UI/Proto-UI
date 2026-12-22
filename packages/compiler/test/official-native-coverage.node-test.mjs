// Every official part either compiles to a native target or gets a source-bound diagnostic. The
// lists are the parts that compile. A new capability adds to them here and nowhere else.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const prototypes = path.join(root, 'packages/prototypes');
const both = [
  'base/surface/root',
  'base/text/root',
  'brutalist/badge/root',
  'brutalist/card/content',
  'brutalist/card/footer',
  'brutalist/card/header',
  'brutalist/card/root',
  'brutalist/text/root',
  'shadcn/style-scope/scope04',
];
const targets = {
  gpui: {
    emit: emitGpui,
    compiles: [
      ...both,
      'base/async-region/root',
      'base/checkbox/indicator',
      'base/scroll-area/root',
      'base/scroll-area/scrollbar',
      'base/scroll-area/thumb',
      'base/switch/thumb',
      'base/tabs/indicator',
      'brutalist/scroll-area/root',
      'brutalist/scroll-area/scrollbar',
      'duostrap/scroll-area/root',
      'duostrap/scroll-area/scrollbar',
      'duostrap/tabs/indicator',
      'liquid-glass/scroll-area/root',
      'liquid-glass/tabs/indicator',
      'shadcn/scroll-area/root',
      'shadcn/tabs/indicator',
    ],
  },
  flutter: {
    emit: emitFlutter,
    compiles: [
      ...both,
      ...['base', 'brutalist', 'duostrap', 'shadcn'].flatMap((library) => [
        `${library}/button/button`,
        `${library}/toggle/toggle`,
      ]),
    ],
  },
};
/** Sources that are not a part: a helper's default export, and a root the IR itself rejects. */
const withoutIR = ['base/button/focus-retained-visibility', 'liquid-glass/surface/root'];

test('official parts compile to GPUI and Flutter or carry a source-bound diagnostic', (t) => {
  const files = ['base', 'brutalist', 'duostrap', 'liquid-glass', 'shadcn'].flatMap((library) =>
    readdirSync(path.join(prototypes, library, 'src'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.proto.ts'))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => readFileSync(file, 'utf8').includes('@proto.ui/core/authoring'))
  );
  const program = createProtoProgram({
    rootNames: files,
    project: path.join(root, 'tsconfig.json'),
  });
  const compiled = { gpui: [], flutter: [] };
  const rejected = [];
  for (const fileName of files) {
    const id = path
      .relative(prototypes, fileName)
      .replaceAll(path.sep, '/')
      .replace('/src/', '/')
      .replace('.proto.ts', '');
    const produced = produceComponentIR(program, { fileName, publicName: 'Part' });
    if (produced.status !== 'produced') {
      rejected.push(id);
      continue;
    }
    for (const [target, { emit }] of Object.entries(targets)) {
      try {
        assert.ok(emit(produced.component).length > 0);
        compiled[target].push(id);
      } catch (error) {
        assert.ok(error instanceof ComponentIRDiagnostic, `${id}/${target}: ${error}`);
        assert.equal(error.category, 'backend-missing', `${id}/${target}`);
        assert.ok(error.source?.file, `${id}/${target} names its source`);
      }
    }
  }
  assert.deepEqual(rejected.sort(), withoutIR);
  for (const [target, { compiles }] of Object.entries(targets)) {
    assert.deepEqual(compiled[target].sort(), compiles.toSorted(), target);
    t.diagnostic(`${target}: ${compiles.length} of ${files.length - rejected.length} parts`);
  }
});
