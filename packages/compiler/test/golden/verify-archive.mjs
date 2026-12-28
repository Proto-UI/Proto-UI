/**
 * Verify the committed golden snapshot layout without the compiler toolchain.
 *
 *   node packages/compiler/test/golden/verify-archive.mjs
 *   node packages/compiler/test/golden/verify-archive.mjs --archive <v1 archive>
 *
 * With `--archive`, the per-snapshot layout must reproduce the legacy archive
 * entry for entry, in the same order, with the same bytes. Without it, the
 * script validates the index (through `readBaseline`), validates the
 * full-manifest hash gate, and prints the canonical payload digest that the
 * legacy envelope recorded. Both strict budgets include the hash gate.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  INDEX_FILE,
  MAX_BASELINE_STORAGE_BYTES,
  MAX_BASELINE_BYTES,
  encodeBaseline,
  baselineBytes,
  baselineDir,
  canonicalBytes,
  decodeBaseline,
  readBaseline,
} from './archive.mjs';
import { hashGateBytes, readHashGate } from './hash-gate.mjs';
import { MANIFEST } from './manifest.mjs';

const args = process.argv.slice(2);
let archive = null;
if (args.length > 0) {
  const at = args.indexOf('--archive');
  if (at !== 0 || args.length !== 2) {
    console.error(
      'usage: node packages/compiler/test/golden/verify-archive.mjs [--archive <file>]'
    );
    process.exit(2);
  }
  archive = path.resolve(args[1]);
}

const fail = (message) => {
  console.error(`golden: ${message}`);
  process.exit(1);
};

const files = readBaseline();
const pairs = [...files];
const payload = JSON.stringify(pairs);
const digest = createHash('sha256').update(Buffer.from(payload, 'utf8')).digest('hex');
const textBytes = pairs.reduce((sum, [, text]) => sum + Buffer.byteLength(text), 0);

const index = JSON.parse(readFileSync(path.join(baselineDir, INDEX_FILE), 'utf8'));
if (index.entries.length !== pairs.length)
  fail(`index has ${index.entries.length} entries but the files hold ${pairs.length}`);
for (let i = 0; i < pairs.length; i++) {
  const [name] = pairs[i];
  const entry = index.entries[i];
  if (entry !== name) fail(`index entry ${i} is ${JSON.stringify(entry)}, not ${name}`);
}

const gate = readHashGate();
const gateIds = Object.keys(gate.programs).sort();
const manifestIds = MANIFEST.map(({ id }) => id).sort();
if (gateIds.length !== manifestIds.length || gateIds.some((id, i) => id !== manifestIds[i]))
  fail(
    `hash gate lists ${gateIds.length} programs but the manifest lists ${manifestIds.length}; ` +
      'regenerate with `node packages/compiler/test/golden/capture.mjs --update`'
  );

const snapshotCanonical = encodeBaseline(payload).length;
const totalCanonical = canonicalBytes();
if (snapshotCanonical > MAX_BASELINE_BYTES)
  fail(
    `canonical baseline is ${snapshotCanonical} bytes, over the ${MAX_BASELINE_BYTES} byte budget`
  );
if (totalCanonical > MAX_BASELINE_BYTES)
  fail(
    `canonical baseline plus hash gate is ${totalCanonical} bytes, over the ${MAX_BASELINE_BYTES} byte budget`
  );
const storedBytes = baselineBytes();
if (storedBytes > MAX_BASELINE_STORAGE_BYTES)
  fail(
    `stored baseline is ${storedBytes} bytes, over the ${MAX_BASELINE_STORAGE_BYTES} byte budget`
  );

if (archive) {
  const bytes = readFileSync(archive);
  if (!bytes.subarray(0, 'proto-ui-golden'.length).equals(Buffer.from('proto-ui-golden')))
    fail(`${archive} is not a v1 golden archive`);
  const legacy = JSON.parse(decodeBaseline(bytes, path.basename(archive)));
  if (!Array.isArray(legacy)) fail(`${archive} does not contain an entry array`);
  if (legacy.length !== pairs.length)
    fail(`${archive} has ${legacy.length} entries, the layout has ${pairs.length}`);
  for (let i = 0; i < pairs.length; i++) {
    const [name, text] = pairs[i];
    const entry = legacy[i];
    if (!Array.isArray(entry) || entry.length !== 2 || entry[0] !== name || entry[1] !== text)
      fail(`${archive} entry ${i} differs from the layout (${name})`);
  }
  console.log(`golden: ${pairs.length} snapshots identical to ${archive}`);
}

console.log(
  `golden: ${pairs.length} snapshots, ${textBytes} text bytes, ${storedBytes} stored bytes, ` +
    `canonical archive ${snapshotCanonical} bytes (${totalCanonical} with hash gate), ` +
    `${gateIds.length} hash-gated programs, hash gate ${hashGateBytes()} bytes, ` +
    `payload ${Buffer.byteLength(payload)} bytes sha256=${digest}`
);
