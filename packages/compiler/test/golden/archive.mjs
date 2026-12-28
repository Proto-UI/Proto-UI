/**
 * Golden baseline storage.
 *
 * The default layout is one plain UTF-8 text file per logical baseline entry
 * under `baseline/snapshots/`, plus a sorted `baseline/snapshots.index.json`
 * that records the logical names. A change to one snapshot is therefore a
 * normal text diff in that file, and two branches that change different
 * snapshots touch different files.
 *
 * The index deliberately carries no aggregate counters or whole-baseline
 * digest: every such field would conflict whenever any snapshot changes. The
 * `verify-archive.mjs` script recomputes the canonical digest and can compare
 * the layout against a legacy archive.
 *
 * Legacy layouts stay readable:
 *   - a single raw-deflated v1 `snapshots.archive.golden` file,
 *   - individual files, either plain text or encoded with `encodeBaseline`.
 *
 * The layouts cannot be mixed.
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmdirSync,
  statSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export const goldenDir = fileURLToPath(new URL('.', import.meta.url));
export const baselineDir = path.join(goldenDir, 'baseline');

const HEADER = 'proto-ui-golden v1';
export const ARCHIVE_FILE = 'snapshots.archive.golden';
export const SNAPSHOTS_DIR = 'snapshots';
export const INDEX_FILE = 'snapshots.index.json';
/** Compact full-manifest digest lock written beside the scoped snapshots. */
export const HASH_GATE_FILE = 'hash-gate.golden';
export const HASH_GATE_FORMAT = 'proto-ui-golden-hash-gate v1';
const INDEX_FORMAT = 'proto-ui-golden-index v2';

/**
 * Budget for the canonical payload re-encoded as the legacy archive (header
 * plus raw DEFLATE at level 9). This is the metric the single-file layout was
 * checked against, so content growth is still caught; the reviewable plain
 * text files are naturally larger on disk.
 */
export const MAX_BASELINE_BYTES = 2 * 1024 * 1024;
/** Maximum committed size of the reviewable per-entry storage layout. */
export const MAX_BASELINE_STORAGE_BYTES = 16 * 1024 * 1024;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function decodeUtf8(bytes, name) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (cause) {
    throw new Error(`${name}: golden baseline is corrupt (invalid UTF-8)`, { cause });
  }
}

function checkBaselineContent(name, content) {
  if (typeof content !== 'string')
    throw new Error(`${name}: golden baseline content must be a string`);
  if (!content.isWellFormed())
    throw new Error(`${name}: golden baseline content must be well-formed Unicode text`);
}

/**
 * Lossless on-disk form of one baseline text: a header line carrying the
 * sha256 and byte length of the text, then the raw-deflated text.
 *
 * @param {string} text
 * @returns {Buffer}
 */
export function encodeBaseline(text) {
  checkBaselineContent('baseline', text);
  const bytes = Buffer.from(text, 'utf8');
  const header = `${HEADER} sha256=${sha256(bytes)} bytes=${bytes.length}\n`;
  return Buffer.concat([Buffer.from(header, 'utf8'), deflateRawSync(bytes, { level: 9 })]);
}

/**
 * Inverse of `encodeBaseline`. Plain text (no header) is returned as is, so a
 * directory written with `--plain` or `--export` can be compared directly.
 *
 * @param {Buffer} bytes
 * @param {string} [name] file name used in error messages
 * @returns {string}
 */
export function decodeBaseline(bytes, name = 'baseline') {
  const decodeText = (value) => decodeUtf8(value, name);
  if (!bytes.subarray(0, 'proto-ui-golden'.length).equals(Buffer.from('proto-ui-golden')))
    return decodeText(bytes);
  const end = bytes.indexOf(0x0a);
  const fields =
    end < 0
      ? null
      : /^proto-ui-golden v1 sha256=([a-f0-9]{64}) bytes=(0|[1-9][0-9]*)$/.exec(
          bytes.subarray(0, end).toString('latin1')
        );
  if (!fields || !Number.isSafeInteger(Number(fields[2])))
    throw new Error(`${name}: golden baseline is corrupt (invalid v1 header)`);
  const payload = bytes.subarray(end + 1);
  let inflated;
  try {
    inflated = inflateRawSync(payload, {
      info: true,
      maxOutputLength: Math.max(1, Number(fields[2])),
    });
  } catch (cause) {
    throw new Error(`${name}: golden baseline is corrupt (invalid compressed payload)`, { cause });
  }
  if (inflated.engine.bytesWritten !== payload.length)
    throw new Error(`${name}: golden baseline is corrupt (trailing compressed bytes)`);
  const actual = inflated.buffer;
  if (actual.length !== Number(fields[2]) || sha256(actual) !== fields[1]) {
    throw new Error(`${name}: golden baseline is corrupt (sha256 or length mismatch)`);
  }
  return decodeText(actual);
}

/** Logical names are portable relative paths, never filesystem instructions. */
function checkBaselineName(name) {
  if (
    typeof name !== 'string' ||
    !name.isWellFormed() ||
    !name.endsWith('.golden') ||
    !name.includes('/') ||
    /[\\:\u0000-\u001f\u007f]/u.test(name) ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error(`golden baseline has an invalid logical file name: ${JSON.stringify(name)}`);
}

function addBaselineFile(files, name, content) {
  checkBaselineName(name);
  checkBaselineContent(name, content);
  if (files.has(name)) throw new Error(`${name}: duplicate golden baseline logical file`);
  files.set(name, content);
}

const byName = ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0);

const walk = (dir, prefix = '') => {
  /** @type {string[]} */
  const found = [];
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  )) {
    const rel = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) found.push(...walk(path.join(dir, item.name), rel));
    else if (item.isFile()) found.push(rel);
    else throw new Error(`${rel}: golden storage must contain regular files and directories`);
  }
  return found;
};

const storagePath = (dir, name) => path.join(dir, SNAPSHOTS_DIR, ...name.split('/'));

function recoverBaselineTransaction(dir) {
  const transaction = `${dir}.golden-swap`;
  const backup = path.join(transaction, 'previous');
  if (!existsSync(dir) && existsSync(backup)) {
    renameSync(backup, dir);
    rmdirSync(transaction);
  }
}

function readIndexedBaseline(dir, stored, files) {
  if (stored.includes(ARCHIVE_FILE))
    throw new Error(`${dir}: mixed golden archive and snapshot index storage`);
  const fail = (message) => {
    throw new Error(`${INDEX_FILE}: ${message}`);
  };
  let indexBytes;
  try {
    indexBytes = readFileSync(path.join(dir, INDEX_FILE));
  } catch (cause) {
    throw new Error(`${INDEX_FILE}: cannot read golden snapshot index: ${cause.message}`, {
      cause,
    });
  }
  const indexText = decodeUtf8(indexBytes, INDEX_FILE);
  let index;
  try {
    index = JSON.parse(indexText);
  } catch (cause) {
    throw new Error(`${INDEX_FILE}: cannot read golden snapshot index: ${cause.message}`, {
      cause,
    });
  }
  if (!index || typeof index !== 'object' || Array.isArray(index)) fail('index must be an object');
  if (index.format !== INDEX_FORMAT)
    fail(`unsupported index format ${JSON.stringify(index.format)}`);
  if (index.directory !== SNAPSHOTS_DIR) fail(`index must point at the ${SNAPSHOTS_DIR} directory`);
  if (!Array.isArray(index.entries)) fail('index must contain an entry array');
  const listed = new Set([INDEX_FILE, HASH_GATE_FILE]);
  let previous;
  for (const name of index.entries) {
    if (typeof name !== 'string') fail('entry must be a logical file name');
    // Validate before the name is used as a path; it may not escape the tree.
    checkBaselineName(name);
    const rel = `${SNAPSHOTS_DIR}/${name}`;
    if (listed.has(rel)) fail(`${rel}: duplicate snapshot entry`);
    if (previous !== undefined && name < previous)
      fail('snapshot entries must be sorted by logical name');
    previous = name;
    listed.add(rel);
    let raw;
    try {
      raw = readFileSync(storagePath(dir, name));
    } catch (cause) {
      if (cause.code === 'ENOENT') fail(`${rel}: listed snapshot file is missing`);
      throw cause;
    }
    const text = decodeUtf8(raw, rel);
    addBaselineFile(files, name, text);
  }
  for (const rel of stored) {
    if (listed.has(rel)) continue;
    fail(`unlisted file in golden snapshot storage: ${rel}`);
  }
  return files;
}

/** @returns {Map<string, string>} relative file name -> baseline text */
export function readBaseline(dir = baselineDir) {
  recoverBaselineTransaction(dir);
  const files = new Map();
  const stored = walk(dir);
  if (stored.includes(INDEX_FILE)) return readIndexedBaseline(dir, stored, files);
  if (stored.includes(ARCHIVE_FILE)) {
    if (stored.length !== 1)
      throw new Error(`${dir}: mixed golden archive and individual-file storage`);
    const bytes = readFileSync(path.join(dir, ARCHIVE_FILE));
    if (!bytes.subarray(0, HEADER.length).equals(Buffer.from(HEADER)))
      throw new Error(`${ARCHIVE_FILE}: golden archive requires a compressed v1 header`);
    let entries;
    try {
      entries = JSON.parse(decodeBaseline(bytes, ARCHIVE_FILE));
    } catch (cause) {
      throw new Error(`${ARCHIVE_FILE}: cannot read golden archive: ${cause.message}`, { cause });
    }
    if (!Array.isArray(entries))
      throw new Error(`${ARCHIVE_FILE}: golden archive must contain an entry array`);
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2)
        throw new Error(`${ARCHIVE_FILE}: golden archive entry must be a [name, text] pair`);
      addBaselineFile(files, entry[0], entry[1]);
    }
    return files;
  }
  for (const rel of stored)
    addBaselineFile(files, rel, decodeBaseline(readFileSync(path.join(dir, rel)), rel));
  return files;
}

/**
 * Write rendered files into `dir`, removing files that are no longer produced.
 * The complete tree is written beside the existing tree and installed with a
 * directory swap, so an interrupted write leaves the previous tree readable.
 *
 * @param {Map<string, Map<string, string>>} rendered
 * @param {string} [dir]
 * @param {{ plain?: boolean, hashGate?: string }} [options] `plain` writes
 *   individual text files without the index (the `--export` / legacy layout);
 *   `hashGate` (indexed layout only) commits the compact full-manifest digest
 *   lock beside the snapshots and counts it against both budgets
 * @returns {{ written: number, removed: string[], bytes: number, canonicalBytes: number }}
 */
export function writeBaseline(rendered, dir = baselineDir, { plain = false, hashGate } = {}) {
  const logical = new Map();
  for (const [id, files] of rendered)
    for (const [name, content] of files) addBaselineFile(logical, `${id}/${name}`, content);
  const entries = [...logical].sort(byName);
  let canonicalBytes = encodeBaseline(JSON.stringify(entries)).length;
  /** @type {Map<string, Buffer>} */
  let stored;
  if (plain) {
    stored = new Map(entries.map(([name, text]) => [name, Buffer.from(text, 'utf8')]));
  } else {
    const index = {
      format: INDEX_FORMAT,
      directory: SNAPSHOTS_DIR,
      entries: entries.map(([name]) => name),
    };
    stored = new Map([[INDEX_FILE, Buffer.from(`${JSON.stringify(index, null, 2)}\n`, 'utf8')]]);
    for (const [name, text] of entries)
      stored.set(`${SNAPSHOTS_DIR}/${name}`, Buffer.from(text, 'utf8'));
    if (hashGate !== undefined) {
      if (typeof hashGate !== 'string' || !hashGate.isWellFormed())
        throw new Error(`${HASH_GATE_FILE}: hash gate content must be well-formed Unicode text`);
      stored.set(HASH_GATE_FILE, Buffer.from(hashGate, 'utf8'));
      canonicalBytes += encodeBaseline(hashGate).length;
    }
  }
  let bytes = 0;
  for (const payload of stored.values()) bytes += payload.length;
  if (!plain && canonicalBytes > MAX_BASELINE_BYTES)
    throw new Error(
      `golden: canonical baseline is ${canonicalBytes} bytes, over the ${MAX_BASELINE_BYTES} byte budget`
    );
  if (!plain && bytes > MAX_BASELINE_STORAGE_BYTES)
    throw new Error(
      `golden: stored baseline is ${bytes} bytes, over the ${MAX_BASELINE_STORAGE_BYTES} byte budget`
    );

  const transaction = `${dir}.golden-swap`;
  const backup = path.join(transaction, 'previous');
  recoverBaselineTransaction(dir);
  if (existsSync(transaction)) throw new Error(`${backup}: unresolved previous backup`);
  const existing = existsSync(dir) ? walk(dir) : [];
  let written = 0;
  for (const [rel, payload] of stored) {
    let current = null;
    try {
      current = readFileSync(path.join(dir, rel));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!current?.equals(payload)) written++;
  }
  /** @type {string[]} */
  const removed = existing.filter((rel) => !stored.has(rel));
  if (existsSync(dir) && !written && !removed.length)
    return { written: 0, removed, bytes, canonicalBytes };

  mkdirSync(path.dirname(dir), { recursive: true });
  const stage = mkdtempSync(path.join(path.dirname(dir), `${path.basename(dir)}.staging-`));
  let installed = false;
  let claimed = false;
  let moved = false;
  try {
    for (const [rel, payload] of stored) {
      const file = path.join(stage, rel);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, payload);
    }
    mkdirSync(transaction);
    claimed = true;
    if (existsSync(dir)) {
      renameSync(dir, backup);
      moved = true;
    }
    renameSync(stage, dir);
    installed = true;
    if (moved) rmSync(backup, { recursive: true, force: true });
  } catch (error) {
    if (moved && !installed && !existsSync(dir) && existsSync(backup)) renameSync(backup, dir);
    throw error;
  } finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true, force: true });
    if (claimed && !existsSync(backup) && existsSync(transaction)) rmdirSync(transaction);
  }
  return { written, removed, bytes, canonicalBytes };
}

/** @returns {number} stored size of the baseline directory in bytes */
export function baselineBytes(dir = baselineDir) {
  recoverBaselineTransaction(dir);
  let bytes = 0;
  for (const rel of walk(dir)) bytes += statSync(path.join(dir, rel)).size;
  return bytes;
}

/**
 * Size the baseline would have as the legacy single archive: its canonical
 * JSON payload, header and raw DEFLATE at level 9. Independent of the storage
 * layout, so it remains the content-growth budget.
 *
 * @returns {number}
 */
export function canonicalBytes(dir = baselineDir) {
  recoverBaselineTransaction(dir);
  let bytes = encodeBaseline(JSON.stringify([...readBaseline(dir)])).length;
  const gate = path.join(dir, HASH_GATE_FILE);
  if (existsSync(gate))
    bytes += encodeBaseline(decodeUtf8(readFileSync(gate), HASH_GATE_FILE)).length;
  return bytes;
}
