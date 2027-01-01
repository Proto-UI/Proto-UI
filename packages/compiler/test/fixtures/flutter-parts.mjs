/** Official and test parts compiled into Dart libraries of their own, and the SDK run over them. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';
import { emitFlutter, emitFlutterDeclaration } from '../../src/targets/flutter.ts';
import { flutter, sdk } from './flutter-sdk.mjs';

const root = path.resolve(import.meta.dirname, '../../../..');
export const official = (id) =>
  path.join(root, 'packages/prototypes', `${id.replace('/', '/src/')}.proto.ts`);

/** Libraries of `[name, file, exportName]` parts and of the declarations they share. */
export function compile(parts, { sources = {}, share = true, onWarning } = {}) {
  const program = createProtoProgram({
    rootNames: [...new Set(parts.map(([, file]) => file))],
    project: path.join(root, 'tsconfig.json'),
    sourceOverrides: sources,
  });
  const files = {};
  for (const [publicName, fileName, exportName] of parts) {
    const result = produceComponentIR(program, { fileName, exportName, publicName });
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const shared = new Map();
    for (const [id, site] of share ? result.declarations : []) {
      const file = `${site.name.toLowerCase()}.dart`;
      const text = emitFlutterDeclaration(result.component, id);
      // Every part has to print the same library for one declaration.
      assert.equal(files[file] ?? text, text);
      files[file] = text;
      shared.set(id, file);
    }
    files[`${publicName.toLowerCase()}.dart`] = emitFlutter(result.component, {
      shared,
      onWarning,
    });
  }
  return files;
}

/** `data` are files beside the test, `more` further imports of it. */
export function project(t, name, compiled, source, data = {}, more = []) {
  const env = sdk(t);
  if (!env) return undefined;
  const write = (files) => {
    for (const [file, text] of Object.entries(files))
      writeFileSync(path.join(env.dir, 'lib', file), text);
  };
  write(compiled);
  const libraries = Object.keys(compiled).map((file) => `lib/${file}`);
  env.ok(env.dart, [
    'format',
    '--language-version=latest',
    '--output=none',
    '--set-exit-if-changed',
    ...libraries,
  ]);
  env.ok(env.dart, [
    'analyze',
    '--fatal-infos',
    ...libraries,
    'lib/proto_support.dart',
    'lib/proto_overlay.dart',
    'lib/proto_scroll.dart',
  ]);
  for (const [file, text] of Object.entries(data))
    writeFileSync(path.join(env.dir, 'test', file), text);
  const imports = libraries
    .map((file) => `import 'package:ledger_probe/${file.slice('lib/'.length)}';`)
    .join('\n');
  writeFileSync(
    path.join(env.dir, `test/${name}_test.dart`),
    `${more.map((line) => `${line}\n`).join('')}import 'package:flutter/semantics.dart';\nimport 'package:flutter/services.dart';\nimport 'package:flutter/widgets.dart';\nimport 'package:flutter_test/flutter_test.dart';\n${imports}\n${source}`
  );
  const run = () =>
    env.run(flutter, ['--suppress-analytics', 'test', '-r', 'expanded', `test/${name}_test.dart`]);
  const passed = run();
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  t.diagnostic(passed.stdout.trim().split('\n').at(-1));
  /** The names of the cases that fail with some libraries replaced. */
  const failing = (files) => {
    write(files);
    const failed = run();
    write(compiled);
    return [...new Set([...failed.stdout.matchAll(/: ([^:\n]+) \[E\]/g)].map((match) => match[1]))];
  };
  const mutant = (from, to, file = 'proto_support.dart') => {
    const support = readFileSync(path.join(env.dir, 'lib', file), 'utf8');
    const text = support.replace(from, to);
    assert.notEqual(text, support, `${from} mutant applies`);
    const names = failing({ [file]: text });
    write({ [file]: support });
    return names;
  };
  return { failing, mutant };
}
