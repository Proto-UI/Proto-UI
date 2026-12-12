import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import {
  ARCHIVE_FILE,
  MAX_BASELINE_BYTES,
  baselineBytes,
  compareBaseline,
  compareProgram,
  decodeBaseline,
  encodeBaseline,
  readBaseline,
  renderProgram,
  writeBaseline,
} from './golden/harness.mjs';

const sample = () =>
  new Map([
    [
      'source/second',
      new Map([
        ['ir.json.golden', '{"text":"界🙂"}\n'],
        ['react.tsx.golden', '\ufeffexport const text = "界🙂";\n'],
      ]),
    ],
    [
      'ir/first',
      new Map([
        ['empty.golden', ''],
        ['vue3.ts.golden', 'line one\r\nline two\n'],
      ]),
    ],
  ]);
const flatten = (rendered) =>
  new Map(
    [...rendered].flatMap(([id, files]) =>
      [...files].map(([name, text]) => [`${id}/${name}`, text])
    )
  );
function directory(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'proto-golden-storage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function put(dir, name, bytes) {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

test('one deterministic archive preserves the complete logical map and per-file diffs', (t) => {
  const dir = directory(t),
    rendered = sample();
  const result = writeBaseline(rendered, dir);
  assert.equal(result.written, 1);
  assert.deepEqual(readdirSync(dir), [ARCHIVE_FILE]);
  assert.deepEqual(readBaseline(dir), flatten(rendered));
  assert.deepEqual(compareBaseline(rendered, dir), []);
  const bytes = readFileSync(path.join(dir, ARCHIVE_FILE));
  assert.equal(baselineBytes(dir), bytes.length);
  assert.equal(result.bytes, bytes.length);
  assert.equal(MAX_BASELINE_BYTES, 2 * 1024 * 1024);
  const reversed = new Map(
    [...rendered].reverse().map(([id, files]) => [id, new Map([...files].reverse())])
  );
  assert.equal(writeBaseline(reversed, dir).written, 0);
  assert.deepEqual(readFileSync(path.join(dir, ARCHIVE_FILE)), bytes);
  rendered.get('source/second').set('react.tsx.golden', 'replacement\n');
  const problems = compareBaseline(rendered, dir);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /source\/second\/react\.tsx\.golden/);
  assert.match(problems[0], /replacement/);
  rendered.get('ir/first').delete('empty.golden');
  assert.ok(
    compareBaseline(rendered, dir).some((problem) =>
      problem.includes('ir/first/empty.golden: stale')
    )
  );
});

test('legacy v1 and plain files remain readable and migrate in both directions', (t) => {
  const dir = directory(t),
    rendered = sample(),
    logical = flatten(rendered);
  let count = 0;
  for (const [name, text] of logical) put(dir, name, count++ % 2 ? text : encodeBaseline(text));
  assert.deepEqual(readBaseline(dir), logical);
  assert.deepEqual(compareBaseline(rendered, dir), []);
  const archived = writeBaseline(rendered, dir);
  assert.deepEqual(new Set(archived.removed), new Set(logical.keys()));
  assert.deepEqual(readBaseline(dir), logical);
  const plain = writeBaseline(rendered, dir, { plain: true });
  assert.deepEqual(plain.removed, [ARCHIVE_FILE]);
  assert.equal(plain.written, logical.size);
  for (const [name, text] of logical)
    assert.equal(readFileSync(path.join(dir, name), 'utf8'), text);
  assert.deepEqual(readBaseline(dir), logical);
  assert.equal(
    baselineBytes(dir),
    [...logical.values()].reduce((sum, text) => sum + Buffer.byteLength(text), 0)
  );
  assert.equal(writeBaseline(rendered, dir, { plain: true }).written, 0);
});

test('CLI export unfolds the archive to individual files, including in-place conversion', (t) => {
  const dir = directory(t),
    exported = directory(t),
    rendered = sample();
  writeBaseline(rendered, dir);
  const cli = fileURLToPath(new URL('./golden/capture.mjs', import.meta.url));
  for (const target of [exported, dir]) {
    const run = spawnSync(process.execPath, [cli, '--out', dir, '--export', target], {
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(readBaseline(target), flatten(rendered));
    for (const [name, text] of flatten(rendered))
      assert.equal(readFileSync(path.join(target, name), 'utf8'), text);
  }
});

test('mixed archive and individual storage is rejected before either can shadow a file', (t) => {
  const dir = directory(t);
  writeBaseline(sample(), dir);
  put(dir, 'source/second/ir.json.golden', encodeBaseline('different'));
  assert.throws(() => readBaseline(dir), /mixed golden archive and individual-file storage/);
});

test('a target cannot retain old code alongside its new rejection, including in the snapshot guard', (t) => {
  const dir = directory(t),
    rendered = sample(),
    baseline = flatten(rendered);
  const files = rendered.get('source/second');
  files.delete('react.tsx.golden');
  files.set('react.rejected.json.golden', '{"code":"host-lowering"}\n');
  baseline.set('source/second/react.rejected.json.golden', files.get('react.rejected.json.golden'));
  rendered.set('source/second/nested', new Map([['ir.json.golden', '{}\n']]));
  baseline.set('source/second/nested/ir.json.golden', '{}\n');
  put(dir, ARCHIVE_FILE, encodeBaseline(JSON.stringify([...baseline])));
  const expected = [
    'source/second/react.tsx.golden: stale baseline file not produced by the program',
  ];
  assert.deepEqual(compareProgram('source/second', files, baseline), expected);
  assert.deepEqual(compareBaseline(rendered, dir), expected);
});

test('a recorded program that no longer produces IR fails instead of capturing a rejection', async () => {
  await assert.rejects(
    renderProgram({
      id: 'virtual/recorded-produced',
      kind: 'virtual',
      dir: 'packages/compiler/test/golden/virtual/recorded-produced',
      rootNames: ['entry.ts'],
      files: { 'entry.ts': 'export default 1;' },
      publicName: 'RecordedProduced',
    }),
    /recorded-produced: recorded program did not produce ComponentIR during replay \(unavailable\)/
  );
});

test('archive keys, duplicate entries and value types are validated without coercion', (t) => {
  const dir = directory(t),
    name = 'program/ir.json.golden';
  const invalid = [
    {},
    null,
    'text',
    [null],
    [[name]],
    [[name, 'text', 'extra']],
    [[name, 3]],
    [[name, null]],
    [[name, {}]],
    [[name, ['text']]],
    [[3, 'text']],
    [
      [name, 'first'],
      [name, 'second'],
    ],
    ...[
      '../escape.golden',
      '/absolute/file.golden',
      'program/../file.golden',
      'program/./file.golden',
      'program//file.golden',
      'program\\file.golden',
      'C:/file.golden',
      'program/file\u0000.golden',
      'program/file\n.golden',
      'program/\ud800.golden',
      'program/file.txt',
      'file.golden',
    ].map((key) => [[key, 'text']]),
  ];
  for (const value of invalid) {
    put(dir, ARCHIVE_FILE, encodeBaseline(JSON.stringify(value)));
    assert.throws(() => readBaseline(dir), /golden/, JSON.stringify(value));
  }
  put(dir, ARCHIVE_FILE, encodeBaseline('not JSON'));
  assert.throws(() => readBaseline(dir), /cannot read golden archive/);
  put(
    dir,
    ARCHIVE_FILE,
    encodeBaseline(JSON.stringify([['__proto__/ir.json.golden', 'safe map key']]))
  );
  assert.deepEqual(readBaseline(dir), new Map([['__proto__/ir.json.golden', 'safe map key']]));
  assert.throws(
    () => writeBaseline(new Map([['../outside', new Map([['ir.json.golden', 'text']])]]), dir),
    /invalid logical file name/
  );
  assert.throws(
    () => writeBaseline(new Map([['program', new Map([['ir.json.golden', null]])]]), dir),
    /content must be a string/
  );
});

test('damaged compression, headers, digests and lengths cannot fall back to plain text', (t) => {
  const dir = directory(t),
    encoded = encodeBaseline(JSON.stringify([['program/ir.json.golden', 'value']]));
  const end = encoded.indexOf(0x0a),
    header = encoded.subarray(0, end).toString('utf8');
  const changedHeader = (text) =>
    Buffer.concat([Buffer.from(`${text}\n`), encoded.subarray(end + 1)]);
  const invalid = [
    encoded.subarray(0, encoded.length - 2),
    Buffer.concat([encoded, Buffer.from([0])]),
    changedHeader(
      header.replace(
        /sha256=./,
        (match) => `${match.slice(0, -1)}${match.endsWith('0') ? '1' : '0'}`
      )
    ),
    changedHeader(header.replace(/bytes=(\d+)/, (_match, length) => `bytes=${Number(length) + 1}`)),
    changedHeader(header.replace(/bytes=(\d+)/, (_match, length) => `bytes=${Number(length) - 1}`)),
    changedHeader(header.replace('v1', 'v2')),
    Buffer.from(header),
    Buffer.from('[["program/ir.json.golden","plain archive"]]'),
  ];
  for (const bytes of invalid) {
    put(dir, ARCHIVE_FILE, bytes);
    assert.throws(() => readBaseline(dir), /corrupt|requires a compressed v1 header/);
  }
  const invalidText = Buffer.from([0xc3, 0x28]);
  const digest = createHash('sha256').update(invalidText).digest('hex');
  const invalidUtf8 = Buffer.concat([
    Buffer.from(`proto-ui-golden v1 sha256=${digest} bytes=${invalidText.length}\n`),
    deflateRawSync(invalidText),
  ]);
  assert.throws(() => decodeBaseline(invalidUtf8), /invalid UTF-8/);
  assert.throws(() => decodeBaseline(invalidText), /invalid UTF-8/);
});
