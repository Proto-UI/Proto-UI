/**
 * Golden snapshot harness for the compiler.
 *
 * For every program in `manifest.mjs` it records two byte-level baselines:
 *   (a) the ComponentIR the producer (or a fixture IR module) yields, and
 *   (b) output from the five required targets and the experimental Flutter probe.
 *
 * The emitters are pure string generators, so no Flutter / cargo toolchain is
 * needed: a target that legitimately refuses a program is recorded as an
 * explicit rejection file instead of being skipped.
 *
 * Storage: the complete logical file map is sorted and compressed together
 * within the 2 MiB budget. Each byte is preserved; `capture.mjs --export`
 * writes individual text files and `--plain` captures that same layout.
 * Existing directories of plain or individually compressed v1 files remain
 * readable. Archive and individual-file storage cannot be mixed.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { ComponentIRDiagnostic } from '@proto.ui/compiler/targets/validate';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { formatDiff } from './diff.mjs';
import { MANIFEST } from './manifest.mjs';

export const goldenDir = fileURLToPath(new URL('.', import.meta.url));
export const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
export const baselineDir = path.join(goldenDir, 'baseline');

// Baseline files carry a `.golden` suffix so that neither the workspace
// type-check (`packages/**/*.ts`) nor the commit formatter touches the
// recorded bytes.
export const TARGETS = [
  { id: 'react', file: 'react.tsx.golden', emit: emitReact },
  { id: 'vue3', file: 'vue3.ts.golden', emit: emitVue3 },
  { id: 'vue2', file: 'vue2.ts.golden', emit: emitVue2 },
  { id: 'web-components', file: 'web-components.ts.golden', emit: emitWebComponents },
  { id: 'gpui', file: 'gpui.rs.golden', emit: emitGpui },
  { id: 'flutter', file: 'flutter.dart.golden', emit: emitFlutter },
];

const roots = new Set([repoRoot, realpathSync(repoRoot)]);

/**
 * Make generated text machine- and run-independent: only the checkout
 * location can leak in (as an absolute path), so it is replaced by a
 * placeholder and line endings are pinned to LF.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalize(text) {
  let out = text.replace(/\r\n/g, '\n');
  for (const root of roots) out = out.split(root).join('<repo>');
  return out;
}

const words = (name) => name.split(/[^A-Za-z0-9]+/).filter(Boolean);
const camel = (name) =>
  words(name)
    .map((word, index) => (index ? word[0].toUpperCase() + word.slice(1) : word))
    .join('');
const snake = (name) =>
  words(name)
    .map((word) => word.toLowerCase())
    .join('_');

/**
 * Synthetic extern bindings so every declared extern reaches the emitter's
 * import generation instead of stopping at `extern-unbound`. The values are
 * derived from the extern name only, so they are stable across runs.
 *
 * @param {object} ir
 * @param {string} target
 * @returns {Record<string, object>}
 */
export function externBindings(ir, target) {
  const table = {};
  for (const extern of ir.externs ?? []) {
    if (target === 'gpui') table[extern.name] = { path: `proto_externs::${snake(extern.name)}` };
    else if (target === 'flutter') {
      table[extern.name] = { import: 'proto_externs.dart', name: camel(extern.name) };
    } else table[extern.name] = { module: './externs', export: camel(extern.name) };
  }
  return table;
}

/**
 * Resolve one manifest entry to its produced component.
 *
 * @param {object} entry
 * @returns {Promise<{ status: string, component?: object, diagnostics?: object[] }>}
 */
export async function loadProgram(entry) {
  if (entry.kind === 'ir') {
    const module = await import(new URL(`../fixtures/${entry.module}`, import.meta.url));
    const value = module[entry.export]();
    return value && value.status === 'produced' && value.component
      ? value
      : { status: 'produced', component: value, diagnostics: [] };
  }
  const absolute = (name) =>
    name.startsWith('<repo>/') ? path.join(repoRoot, name.slice('<repo>/'.length)) : name;
  // Manifest text is portable: `<repo>` stands for this checkout.
  const expand = (value) => {
    if (typeof value === 'string') return value.split('<repo>').join(repoRoot);
    if (Array.isArray(value)) return value.map(expand);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(item)]));
    }
    return value;
  };
  const compilerOptions = entry.compilerOptions ? expand(entry.compilerOptions) : undefined;
  if (entry.kind === 'virtual') {
    const dir = path.join(repoRoot, entry.dir);
    // `<repo>/...` names point at checkout files, everything else at the
    // virtual project directory.
    const inProject = (name) =>
      name.startsWith('<repo>/') ? absolute(name) : path.join(dir, name);
    // The temporary project lived outside the checkout and often had no
    // project file at all; replayed inside the checkout an empty one keeps the
    // repository's own tsconfig from being discovered for it.
    const files = entry.project ? entry.files : { ...entry.files, 'tsconfig.json': '{}' };
    const program = createProtoProgram({
      rootNames: entry.rootNames.map(inProject),
      currentDirectory: dir,
      ...(entry.project ? { project: inProject(entry.project) } : {}),
      ...(compilerOptions ? { compilerOptions } : {}),
      sourceOverrides: Object.fromEntries(
        Object.entries(files).map(([name, text]) => [inProject(name), expand(text)])
      ),
    });
    return produceComponentIR(program, {
      fileName: inProject(entry.rootNames[0]),
      publicName: entry.publicName,
      exportName: entry.exportName ?? 'default',
    });
  }
  const fileName = path.join(repoRoot, entry.entry);
  const sourceOverrides = Object.fromEntries(
    Object.entries(entry.sourceOverrides ?? {}).map(([name, text]) => [
      absolute(name),
      expand(text),
    ])
  );
  if (entry.source !== undefined) sourceOverrides[fileName] = expand(entry.source);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: entry.cwd ? path.join(repoRoot, entry.cwd) : repoRoot,
    ...(entry.project ? { project: path.join(repoRoot, entry.project) } : {}),
    ...(compilerOptions ? { compilerOptions } : {}),
    ...(Object.keys(sourceOverrides).length ? { sourceOverrides } : {}),
  });
  return produceComponentIR(program, {
    fileName,
    publicName: entry.publicName,
    exportName: entry.exportName ?? 'default',
  });
}

const HEADER = 'proto-ui-golden v1';
export const ARCHIVE_FILE = 'snapshots.archive.golden';
export const MAX_BASELINE_BYTES = 2 * 1024 * 1024;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Lossless on-disk form of one baseline text: a header line carrying the
 * sha256 and byte length of the text, then the raw-deflated text.
 *
 * @param {string} text
 * @returns {Buffer}
 */
export function encodeBaseline(text) {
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
  const decodeText = (value) => {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(value);
    } catch (cause) {
      throw new Error(`${name}: golden baseline is corrupt (invalid UTF-8)`, { cause });
    }
  };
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
function addBaselineFile(files, name, content) {
  if (
    typeof name !== 'string' ||
    !name.isWellFormed() ||
    !name.endsWith('.golden') ||
    !name.includes('/') ||
    /[\\:\u0000-\u001f\u007f]/u.test(name) ||
    name.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error(`golden baseline has an invalid logical file name: ${JSON.stringify(name)}`);
  if (typeof content !== 'string')
    throw new Error(`${name}: golden baseline content must be a string`);
  if (files.has(name)) throw new Error(`${name}: duplicate golden baseline logical file`);
  files.set(name, content);
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const diagnosticOf = (item) => ({
  code: item.code,
  ruleId: item.ruleId,
  category: item.category,
  severity: item.severity,
  message: item.message,
  ...(item.location ? { location: item.location } : {}),
});

/**
 * Render every baseline file of one program.
 *
 * @param {object} entry manifest entry
 * @returns {Promise<Map<string, string>>} relative file name -> content
 */
export async function renderProgram(entry) {
  const produced = await loadProgram(entry);
  const files = new Map();
  if (produced.status !== 'produced' || !produced.component) {
    throw new Error(
      `${entry.id}: recorded program did not produce ComponentIR during replay (${produced.status}).\n${normalize(json((produced.diagnostics ?? []).map(diagnosticOf)))}`
    );
  }
  files.set('ir.json.golden', normalize(json(produced.component)));
  for (const target of TARGETS) {
    try {
      const bindings = externBindings(produced.component, target.id);
      const options = Object.keys(bindings).length > 0 ? { bindings } : {};
      files.set(target.file, normalize(target.emit(produced.component, options)));
    } catch (error) {
      // A diagnostic is a declared, deterministic outcome of the target and is
      // baselined. Anything else is a real defect and must fail loudly.
      if (!(error instanceof ComponentIRDiagnostic)) throw error;
      files.set(
        `${target.id}.rejected.json.golden`,
        normalize(json({ code: error.code, category: error.category, message: error.message }))
      );
    }
  }
  return files;
}

/** @returns {Promise<Map<string, Map<string, string>>>} program id -> files */
export async function renderAll(manifest = MANIFEST) {
  const out = new Map();
  for (const entry of manifest) out.set(entry.id, await renderProgram(entry));
  return out;
}

const walk = (dir, prefix = '') => {
  /** @type {string[]} */
  const found = [];
  for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    const rel = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) found.push(...walk(path.join(dir, item.name), rel));
    else if (item.isFile()) found.push(rel);
    else throw new Error(`${rel}: golden storage must contain regular files and directories`);
  }
  return found;
};

/** @returns {Map<string, string>} relative file name -> baseline text */
export function readBaseline(dir = baselineDir) {
  const files = new Map();
  const stored = walk(dir);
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
 *
 * @param {Map<string, Map<string, string>>} rendered
 * @param {string} [dir]
 * @param {{ plain?: boolean }} [options] `plain` writes the text itself
 * @returns {{ written: number, removed: string[], bytes: number }}
 */
export function writeBaseline(rendered, dir = baselineDir, { plain = false } = {}) {
  const logical = new Map();
  for (const [id, files] of rendered)
    for (const [name, content] of files) addBaselineFile(logical, `${id}/${name}`, content);
  const entries = [...logical].sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0
  );
  const stored = plain
    ? new Map(entries.map(([name, text]) => [name, Buffer.from(text, 'utf8')]))
    : new Map([[ARCHIVE_FILE, encodeBaseline(JSON.stringify(entries))]]);
  mkdirSync(dir, { recursive: true });
  let written = 0;
  let bytes = 0;
  for (const [rel, payload] of stored) {
    const file = path.join(dir, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    bytes += payload.length;
    let current = null;
    try {
      current = readFileSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!current?.equals(payload)) {
      writeFileSync(file, payload);
      written++;
    }
  }
  /** @type {string[]} */
  const removed = [];
  for (const rel of walk(dir)) {
    if (stored.has(rel)) continue;
    rmSync(path.join(dir, rel));
    removed.push(rel);
  }
  return { written, removed, bytes };
}

/** @returns {number} stored size of the baseline directory in bytes */
export function baselineBytes(dir = baselineDir) {
  let bytes = 0;
  for (const rel of walk(dir)) bytes += readFileSync(path.join(dir, rel)).length;
  return bytes;
}

/**
 * Compare the files of one program with their stored baselines.
 *
 * @param {string} id program id
 * @param {Map<string, string>} files rendered file name -> content
 * @param {Map<string, string>} baseline relative file name -> stored content
 * @returns {string[]} human-readable mismatch reports; empty when identical
 */
export function compareProgram(id, files, baseline) {
  /** @type {string[]} */
  const problems = [];
  for (const [name, content] of files) {
    const rel = `${id}/${name}`;
    const stored = baseline.get(rel);
    if (stored === undefined) {
      problems.push(
        `${rel}: no baseline; run \`node packages/compiler/test/golden/capture.mjs --update\``
      );
    } else if (stored !== content) {
      problems.push(formatDiff(rel, stored, content));
    }
  }
  for (const rel of baseline.keys()) {
    const split = rel.lastIndexOf('/');
    if (rel.slice(0, split) === id && !files.has(rel.slice(split + 1)))
      problems.push(`${rel}: stale baseline file not produced by the program`);
  }
  return problems;
}

/**
 * Compare rendered output with a baseline directory, including stale files.
 *
 * @param {Map<string, Map<string, string>>} rendered
 * @param {string} [dir]
 * @returns {string[]} human-readable mismatch reports; empty when identical
 */
export function compareBaseline(rendered, dir = baselineDir) {
  const baseline = readBaseline(dir);
  /** @type {string[]} */
  const problems = [];
  const expected = new Set();
  for (const [id, files] of rendered) {
    problems.push(...compareProgram(id, files, baseline));
    for (const name of files.keys()) expected.add(`${id}/${name}`);
  }
  for (const rel of baseline.keys()) {
    if (!expected.has(rel) && !rendered.has(rel.slice(0, rel.lastIndexOf('/'))))
      problems.push(`${rel}: stale baseline file not produced by the manifest`);
  }
  return problems;
}
