// Opt-in storage experiment; run with node --test on this file alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { encodeBaseline, readBaseline } from './archive.mjs';

const fixtures = ['contextProvider', 'controlledSelection', 'directPair'];
const baseline = readBaseline();
const fixtureName = (id) => 'ir/backend-programs/' + id + '/ir.json.golden';

function decode(text) {
  if (/^\t* /m.test(text)) throw new Error('noncanonical packed IR indentation');
  const unpacked = text.replace(/^\t+/gm, (tabs) => '  '.repeat(tabs.length));
  // Validate JSON, but never use JSON.stringify as the comparison oracle.
  JSON.parse(unpacked);
  return unpacked;
}

function encode(text) {
  if (/^ *\t/m.test(text) || /^(?: {2})* (?=\S|$)/m.test(text))
    throw new Error('noncanonical logical IR indentation');
  JSON.parse(text);
  return text.replace(/^(?: {2})+/gm, (spaces) => '\t'.repeat(spaces.length / 2));
}

const byteLength = (text) => Buffer.byteLength(text, 'utf8');
const packedBytes = (text) => deflateRawSync(text, { level: 9 }).length;

for (const id of fixtures) {
  test('IR tabs preserve bytes and line diffs: ' + id, (t) => {
    const name = fixtureName(id);
    const logical = baseline.get(name);
    assert.equal(typeof logical, 'string', name);
    const stored = encode(logical);
    const decoded = decode(stored);
    assert.deepEqual(Buffer.from(decoded), Buffer.from(logical));
    assert.deepEqual(
      encodeBaseline(JSON.stringify([[name, decoded]])),
      encodeBaseline(JSON.stringify([[name, logical]]))
    );
    assert.equal(logical.split('\n').length, stored.split('\n').length);
    assert.ok(byteLength(stored) < byteLength(logical));
    const changed = stored.replace(/": "/, '": "changed-');
    assert.notEqual(changed, stored);
    assert.notDeepEqual(Buffer.from(decode(changed)), Buffer.from(logical));
    const damaged = stored.replace(/^\t/m, ' ');
    assert.notEqual(damaged, stored);
    assert.throws(() => decode(damaged), /noncanonical packed IR indentation/);
    t.diagnostic(
      JSON.stringify({
        logical: byteLength(logical),
        stored: byteLength(stored),
        originalDeflate: packedBytes(logical),
        compactDeflate: packedBytes(stored),
      })
    );
  });
}

test('IR tabs reject malformed JSON and preserve whitespace inside values', () => {
  const logical = '{\n  "literal": "  \\tvalue   "\n}\n';
  assert.equal(decode(encode(logical)), logical);
  assert.throws(() => encode('{\n\t"k": true\n}\n'), /noncanonical logical IR indentation/);
  assert.throws(() => encode('{\n   "k": true\n}\n'), /noncanonical logical IR indentation/);
  assert.throws(() => decode('{\n\t"k":\n}\n'), SyntaxError);
});
