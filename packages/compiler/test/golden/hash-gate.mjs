/**
 * Full-manifest hash gate.
 *
 * Every manifest program (currently 4,283) is rendered and covered by a
 * compact, deterministic SHA-256 digest over its IR plus every target outcome
 * (native code, declared rejections and warnings) exactly as `renderAll`
 * records them. Committing the digest instead of the full text detects any
 * byte change in any program while staying far inside the strict storage
 * budgets; only the scoped corpus keeps readable full text.
 *
 * The gate is a sorted JSON object `{ format, algorithm, programs }` mapping
 * each manifest program id to its aggregate hex digest. It lives in
 * `baseline/hash-gate.golden` and is written atomically by the same directory
 * swap that installs the scoped snapshots, so the two can never drift.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { baselineDir, encodeBaseline, HASH_GATE_FILE, HASH_GATE_FORMAT } from './archive.mjs';

export { HASH_GATE_FILE, HASH_GATE_FORMAT };

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

const byName = ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Deterministic aggregate digest of one program's rendered files: every
 * logical file name (sorted) and its bytes feed the digest, so any byte
 * change in the IR, a target's output, a declared rejection or a warning is
 * detected.
 *
 * @param {Map<string, string>} files rendered file name -> content
 * @returns {string} 64-character hex digest
 */
export function programDigest(files) {
  const digest = createHash('sha256');
  for (const [name, content] of [...files].sort(byName)) {
    digest.update(name).update('\u0000').update(content).update('\u0000');
  }
  return digest.digest('hex');
}

/**
 * @param {Map<string, Map<string, string>>} rendered program id -> files
 * @returns {{ format: string, algorithm: string, programs: Record<string, string> }}
 */
export function computeHashGate(rendered) {
  const programs = {};
  for (const [id, files] of [...rendered].sort(byName)) {
    programs[id] = programDigest(files);
  }
  return { format: HASH_GATE_FORMAT, algorithm: 'sha256', programs };
}

/** @param {object} gate @returns {string} canonical stored text */
export function serializeHashGate(gate) {
  return `${JSON.stringify(gate, null, 2)}\n`;
}

/**
 * Read the committed hash gate as raw text, or null when the layout has none
 * (a legacy or plain layout). Malformed UTF-8 is rejected.
 *
 * @param {string} [dir]
 * @returns {string | null}
 */
export function readHashGateText(dir = baselineDir) {
  const file = path.join(dir, HASH_GATE_FILE);
  if (!existsSync(file)) return null;
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(file));
}

/**
 * Read and validate the committed hash gate.
 *
 * @param {string} [dir]
 * @returns {{ format: string, algorithm: string, programs: Record<string, string> }}
 */
export function readHashGate(dir = baselineDir) {
  const fail = (message) => {
    throw new Error(`${HASH_GATE_FILE}: ${message}`);
  };
  const text = readHashGateText(dir);
  if (text === null)
    fail('missing hash gate; run `node packages/compiler/test/golden/capture.mjs --update`');
  let gate;
  try {
    gate = JSON.parse(text);
  } catch (cause) {
    fail(`cannot read hash gate: ${cause.message}`);
  }
  if (!gate || typeof gate !== 'object' || Array.isArray(gate)) fail('hash gate must be an object');
  if (gate.format !== HASH_GATE_FORMAT) fail(`unsupported format ${JSON.stringify(gate.format)}`);
  if (gate.algorithm !== 'sha256') fail(`unsupported algorithm ${JSON.stringify(gate.algorithm)}`);
  if (!gate.programs || typeof gate.programs !== 'object' || Array.isArray(gate.programs))
    fail('hash gate must carry a programs object');
  const names = Object.keys(gate.programs).sort();
  if (names.some((name, index) => index > 0 && names[index - 1] >= name))
    fail('hash gate program ids must be sorted');
  for (const [id, digest] of Object.entries(gate.programs)) {
    if (!id || !id.includes('/'))
      fail(`hash gate program id must be a logical program path: ${JSON.stringify(id)}`);
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))
      fail(`hash gate digest for ${id} must be a 64-character sha256 hex string`);
  }
  return gate;
}

/**
 * Compare freshly rendered output with the committed hash gate.
 *
 * @param {Map<string, Map<string, string>>} rendered program id -> files
 * @param {string} [dir]
 * @returns {string[]} human-readable mismatch reports; empty when identical
 */
export function compareHashGate(rendered, dir = baselineDir) {
  const gate = readHashGate(dir);
  const problems = [];
  for (const [id, files] of rendered) {
    const expected = gate.programs[id];
    if (expected === undefined) {
      problems.push(
        `${HASH_GATE_FILE}: ${id}: no digest; run \`node packages/compiler/test/golden/capture.mjs --update\``
      );
      continue;
    }
    const actual = programDigest(files);
    if (actual !== expected)
      problems.push(`${HASH_GATE_FILE}: ${id}: IR or a target outcome changed (${actual})`);
  }
  for (const id of Object.keys(gate.programs)) {
    if (!rendered.has(id))
      problems.push(`${HASH_GATE_FILE}: ${id}: stale digest not produced by the manifest`);
  }
  return problems;
}

/**
 * @param {string} [dir]
 * @returns {number} stored size of the hash gate file in bytes, or 0 when absent
 */
export function hashGateBytes(dir = baselineDir) {
  const text = readHashGateText(dir);
  return text === null ? 0 : Buffer.byteLength(text, 'utf8');
}

/**
 * Canonical (deflate) size of the hash gate, matching the legacy archive
 * metric used for the snapshot corpus.
 *
 * @param {string} [dir]
 * @returns {number}
 */
export function hashGateCanonicalBytes(dir = baselineDir) {
  const text = readHashGateText(dir);
  return text === null ? 0 : encodeBaseline(text).length;
}
