import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import {
  ARCHIVE_FILE,
  HASH_GATE_FILE,
  INDEX_FILE,
  MAX_BASELINE_BYTES,
  MAX_BASELINE_STORAGE_BYTES,
  SNAPSHOTS_DIR,
  baselineBytes,
  canonicalBytes,
  compareBaseline,
  compareHashGate,
  compareProgram,
  computeHashGate,
  decodeBaseline,
  encodeBaseline,
  hashGateBytes,
  hashGateCanonicalBytes,
  readBaseline,
  readHashGate,
  readHashGateText,
  renderProgram,
  serializeHashGate,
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
function tree(dir, prefix = '') {
  const out = new Map();
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1
  )) {
    const rel = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory())
      for (const [name, bytes] of tree(path.join(dir, item.name), rel)) out.set(name, bytes);
    else out.set(rel, readFileSync(path.join(dir, item.name)).toString('base64'));
  }
  return out;
}

test('per-snapshot files and a sorted index preserve the complete logical map and per-file diffs', (t) => {
  const dir = directory(t),
    rendered = sample();
  const logical = flatten(rendered);
  const result = writeBaseline(rendered, dir);
  assert.equal(result.written, logical.size + 1);
  assert.deepEqual(readdirSync(dir).sort(), [INDEX_FILE, SNAPSHOTS_DIR].sort());
  assert.deepEqual(readBaseline(dir), logical);
  assert.deepEqual(compareBaseline(rendered, dir), []);
  for (const [name, text] of logical)
    assert.equal(readFileSync(path.join(dir, SNAPSHOTS_DIR, name), 'utf8'), text);
  assert.equal(baselineBytes(dir), result.bytes);
  assert.equal(canonicalBytes(dir), result.canonicalBytes);
  assert.equal(MAX_BASELINE_BYTES, 2 * 1024 * 1024);
  assert.equal(MAX_BASELINE_STORAGE_BYTES, 16 * 1024 * 1024);
  assert.ok(result.bytes < MAX_BASELINE_STORAGE_BYTES);
  const reversed = new Map(
    [...rendered].reverse().map(([id, files]) => [id, new Map([...files].reverse())])
  );
  const before = tree(dir);
  assert.equal(writeBaseline(reversed, dir).written, 0);
  assert.deepEqual(tree(dir), before);
  rendered.get('source/second').set('react.tsx.golden', 'replacement\n');
  const problems = compareBaseline(rendered, dir);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /source\/second\/react\.tsx\.golden/);
  assert.match(problems[0], /replacement/);
  assert.equal(writeBaseline(rendered, dir).written, 1);
  assert.deepEqual(
    [...tree(dir)]
      .filter(([rel, bytes]) => before.get(rel) !== bytes)
      .map(([rel]) => rel)
      .sort(),
    [`${SNAPSHOTS_DIR}/source/second/react.tsx.golden`]
  );
  rendered.get('ir/first').delete('empty.golden');
  assert.ok(
    compareBaseline(rendered, dir).some((problem) =>
      problem.includes('ir/first/empty.golden: stale')
    )
  );
});

test('an over-budget direct write leaves the previous snapshot tree intact', (t) => {
  const dir = directory(t);
  writeBaseline(sample(), dir);
  const before = tree(dir);
  const oversized = new Map([
    ['program', new Map([['large.golden', 'x'.repeat(MAX_BASELINE_STORAGE_BYTES + 1)]])],
  ]);
  assert.throws(
    () => writeBaseline(oversized, dir),
    /stored baseline is .*over the .* byte budget/
  );
  assert.deepEqual(tree(dir), before);
  assert.deepEqual(readBaseline(dir), flatten(sample()));
});

test('readback restores the previous tree after an interrupted directory swap', (t) => {
  const dir = directory(t);
  const logical = flatten(sample());
  writeBaseline(sample(), dir);
  const before = tree(dir);
  mkdirSync(`${dir}.golden-swap`);
  renameSync(dir, `${dir}.golden-swap/previous`);
  assert.deepEqual(readBaseline(dir), logical);
  assert.deepEqual(tree(dir), before);
  assert.equal(existsSync(`${dir}.golden-swap`), false);
});

test('a write recovers a pending swap and preserves an ambiguous sibling backup', (t) => {
  const dir = directory(t),
    original = sample(),
    transaction = `${dir}.golden-swap`,
    backup = path.join(transaction, 'previous');
  writeBaseline(original, dir);
  mkdirSync(transaction);
  renameSync(dir, backup);
  assert.equal(writeBaseline(original, dir).written, 0);
  assert.deepEqual(readBaseline(dir), flatten(original));
  put(backup, 'unrelated', 'retain');
  t.after(() => rmSync(transaction, { recursive: true, force: true }));
  assert.deepEqual(readBaseline(dir), flatten(original));
  assert.throws(() => writeBaseline(original, dir), /unresolved previous backup/);
  assert.equal(readFileSync(path.join(backup, 'unrelated'), 'utf8'), 'retain');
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
  assert.deepEqual(
    new Set(plain.removed),
    new Set([INDEX_FILE, ...[...logical.keys()].map((name) => `${SNAPSHOTS_DIR}/${name}`)])
  );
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

test('mixed storage layouts and unlisted files are rejected before either can shadow a file', (t) => {
  const dir = directory(t);
  writeBaseline(sample(), dir);
  put(dir, 'source/second/ir.json.golden', encodeBaseline('different'));
  assert.throws(() => readBaseline(dir), /unlisted file in golden snapshot storage/);
  rmSync(path.join(dir, 'source'), { recursive: true });
  put(dir, ARCHIVE_FILE, encodeBaseline(JSON.stringify([])));
  assert.throws(() => readBaseline(dir), /mixed golden archive and snapshot index/);
});

test('snapshot index entries are validated against the files without coercion', (t) => {
  const dir = directory(t);
  writeBaseline(sample(), dir);
  const indexFile = path.join(dir, INDEX_FILE);
  const original = JSON.parse(readFileSync(indexFile, 'utf8'));
  const writeIndex = (value) => writeFileSync(indexFile, `${JSON.stringify(value, null, 2)}\n`);
  const first = original.entries[0];
  assert.equal(typeof first, 'string');
  const firstWith = (entry) => [entry, ...original.entries.slice(1)];
  const cases = [
    [{ ...original, format: 'proto-ui-golden-index v1' }, /unsupported index format/],
    [{ ...original, directory: 'elsewhere' }, /must point at the/],
    [{ ...original, entries: {} }, /entry array/],
    [{ ...original, entries: original.entries.toReversed() }, /sorted/],
    [{ ...original, entries: [...original.entries, first] }, /duplicate/],
    [{ ...original, entries: firstWith(123) }, /logical file name/],
    [{ ...original, entries: firstWith({ name: first }) }, /logical file name/],
    [{ ...original, entries: firstWith('../escape.golden') }, /invalid logical file name/],
  ];
  for (const [value, pattern] of cases) {
    writeIndex(value);
    assert.throws(() => readBaseline(dir), pattern);
  }
  writeIndex(original);
  assert.deepEqual(readBaseline(dir), flatten(sample()));

  const validIndex = Buffer.from(`${JSON.stringify({ ...original, metadata: 'x' })}\n`);
  const marker = Buffer.from('"x"');
  const markerOffset = validIndex.indexOf(marker);
  assert.notEqual(markerOffset, -1);
  writeFileSync(
    indexFile,
    Buffer.concat([
      validIndex.subarray(0, markerOffset + 1),
      Buffer.from([0xc3, 0x28]),
      validIndex.subarray(markerOffset + 1),
    ])
  );
  assert.throws(() => readBaseline(dir), /invalid UTF-8/);
  writeIndex(original);

  const missing = directory(t);
  writeBaseline(sample(), missing);
  rmSync(path.join(missing, SNAPSHOTS_DIR, 'ir/first/empty.golden'));
  assert.throws(() => readBaseline(missing), /listed snapshot file is missing/);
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
  assert.throws(
    () => writeBaseline(new Map([['program', new Map([['ir.json.golden', '\ud800']])]]), dir),
    /content must be well-formed Unicode text/
  );
  assert.throws(() => encodeBaseline('\ud800'), /content must be well-formed Unicode text/);
  put(dir, ARCHIVE_FILE, encodeBaseline(JSON.stringify([[name, '\ud800']])));
  assert.throws(() => readBaseline(dir), /content must be well-formed Unicode text/);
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

test('the full-manifest hash gate is written atomically beside the snapshots and read back', (t) => {
  const dir = directory(t),
    rendered = sample();
  const gate = computeHashGate(rendered);
  const text = serializeHashGate(gate);
  const result = writeBaseline(rendered, dir, { hashGate: text });
  assert.deepEqual(readdirSync(dir).sort(), [HASH_GATE_FILE, INDEX_FILE, SNAPSHOTS_DIR].sort());
  assert.deepEqual(readBaseline(dir), flatten(rendered));
  assert.deepEqual(readHashGate(dir), gate);
  assert.equal(readHashGateText(dir), text);
  assert.equal(hashGateBytes(dir), Buffer.byteLength(text));
  assert.equal(hashGateCanonicalBytes(dir), encodeBaseline(text).length);
  assert.equal(result.bytes, baselineBytes(dir));
  assert.equal(result.canonicalBytes, canonicalBytes(dir));
  assert.equal(
    result.bytes,
    [...flatten(rendered).values()].reduce((sum, value) => sum + Buffer.byteLength(value), 0) +
      readFileSync(path.join(dir, INDEX_FILE)).length +
      Buffer.byteLength(text)
  );
  assert.deepEqual(compareHashGate(rendered, dir), []);
});

test('an over-budget hash gate leaves the previous tree intact', (t) => {
  const dir = directory(t);
  writeBaseline(sample(), dir, { hashGate: serializeHashGate(computeHashGate(sample())) });
  const before = tree(dir);
  const oversized = new Map([
    ['program', new Map([['large.golden', 'x'.repeat(MAX_BASELINE_STORAGE_BYTES + 1)]])],
  ]);
  assert.throws(
    () =>
      writeBaseline(oversized, dir, { hashGate: serializeHashGate(computeHashGate(oversized)) }),
    /stored baseline is .*over the .* byte budget/
  );
  assert.deepEqual(tree(dir), before);
  assert.deepEqual(readBaseline(dir), flatten(sample()));
});

test('a malformed hash gate is rejected by readHashGate but tolerated by readBaseline', (t) => {
  const dir = directory(t);
  writeBaseline(sample(), dir, { hashGate: serializeHashGate(computeHashGate(sample())) });
  const gateFile = path.join(dir, HASH_GATE_FILE);
  const before = readFileSync(gateFile, 'utf8');
  for (const bad of [
    'not json',
    '{"format":"wrong"}',
    '{"format":"proto-ui-golden-hash-gate v1","algorithm":"md5","programs":{}}',
  ]) {
    writeFileSync(gateFile, bad);
    assert.throws(() => readHashGate(dir), /hash-gate\.golden/);
    assert.deepEqual(readBaseline(dir), flatten(sample()), bad);
  }
  writeFileSync(gateFile, before);
  assert.deepEqual(readHashGate(dir), computeHashGate(sample()));
});
