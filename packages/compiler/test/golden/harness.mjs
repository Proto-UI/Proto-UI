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
 * Storage lives in `archive.mjs`: one plain text file per logical entry plus a
 * sorted index, so a changed snapshot is an ordinary text diff and unrelated
 * snapshots cannot conflict. The legacy single archive and directories of
 * plain or individually compressed v1 files remain readable.
 */
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitFlutter } from '@proto.ui/compiler/targets/flutter';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { ComponentIRDiagnostic } from '@proto.ui/compiler/targets/validate';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { baselineDir, readBaseline } from './archive.mjs';
import { formatDiff } from './diff.mjs';
import { MANIFEST } from './manifest.mjs';

export {
  ARCHIVE_FILE,
  HASH_GATE_FILE,
  HASH_GATE_FORMAT,
  INDEX_FILE,
  MAX_BASELINE_BYTES,
  SNAPSHOTS_DIR,
  baselineDir,
  baselineBytes,
  canonicalBytes,
  decodeBaseline,
  encodeBaseline,
  goldenDir,
  MAX_BASELINE_STORAGE_BYTES,
  readBaseline,
  writeBaseline,
} from './archive.mjs';
export {
  compareHashGate,
  computeHashGate,
  hashGateBytes,
  hashGateCanonicalBytes,
  programDigest,
  readHashGate,
  readHashGateText,
  serializeHashGate,
} from './hash-gate.mjs';
export { isScoped, SCOPED_IDS } from './scope.mjs';

export const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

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
export async function loadProgram(entry, programCache) {
  // Inventory replay is read-only. An opt-in bounded cache avoids rebuilding
  // the same complete batch project for every selected export. Ordinary test
  // calls stay uncached so disk edits always create a fresh Program.
  const createProgram = (input) => {
    if (!programCache) return createProtoProgram(input);
    const key = JSON.stringify(input);
    let program = programCache.get(key);
    programCache.delete(key);
    if (!program) program = createProtoProgram(input);
    programCache.set(key, program);
    if (programCache.size > 8) programCache.delete(programCache.keys().next().value);
    return program;
  };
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
    if (typeof value === 'string')
      return value
        .split('<repo>')
        .join(repoRoot.split(path.sep).join('/'))
        .split('<project>')
        .join(
          path
            .join(repoRoot, entry.dir ?? '')
            .split(path.sep)
            .join('/')
        );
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
    const program = createProgram({
      rootNames: entry.rootNames.map(inProject),
      currentDirectory: entry.cwd ? expand(entry.cwd) : dir,
      ...(entry.project ? { project: inProject(entry.project) } : {}),
      ...(compilerOptions ? { compilerOptions } : {}),
      sourceOverrides: Object.fromEntries(
        Object.entries(files).map(([name, text]) => [inProject(name), expand(text)])
      ),
    });
    return produceComponentIR(program, {
      fileName: inProject(entry.fileName ?? entry.rootNames[0]),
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
  const program = createProgram({
    rootNames: (entry.rootNames ?? [entry.entry]).map((name) => path.join(repoRoot, name)),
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
export async function renderProgram(entry, programCache) {
  const produced = await loadProgram(entry, programCache);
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
      const warnings = [];
      const options = {
        ...(Object.keys(bindings).length > 0 ? { bindings } : {}),
        onWarning: ({ code, category, message }) => warnings.push({ code, category, message }),
      };
      files.set(target.file, normalize(target.emit(produced.component, options)));
      if (warnings.length)
        files.set(`${target.id}.warnings.json.golden`, normalize(json(warnings)));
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
  // Capture is read-only: batch exports share one immutable Program, just as
  // inventory replay does, while every entry still runs all target emitters.
  const programCache = new Map();
  for (const entry of manifest) out.set(entry.id, await renderProgram(entry, programCache));
  return out;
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
