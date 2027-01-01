/** Canonical, lossless identities for golden producer observations. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const checkout = fileURLToPath(new URL('../../../../../', import.meta.url)).replace(
  /[\\/]$/,
  ''
);
export const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    );
  return value;
};
export const hash = (value) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
// Resolve surviving ancestors too: a temporary tree may already be deleted
// when the recording is checked. This reconciles /var and /private/var using
// filesystem identity, not a macOS-specific path rewrite.
const aliases = new Map();
const pathAliases = new Map();
const diskTexts = new Map();
const diskText = (name) => {
  if (!diskTexts.has(name)) {
    try {
      diskTexts.set(name, readFileSync(name, 'utf8'));
    } catch {
      diskTexts.set(name, null);
    }
  }
  return diskTexts.get(name);
};
export const physical = (name) => {
  if (aliases.has(name)) return aliases.get(name);
  let ancestor = path.resolve(name);
  while (!existsSync(ancestor) && path.dirname(ancestor) !== ancestor)
    ancestor = path.dirname(ancestor);
  let result;
  try {
    result = path.join(realpathSync(ancestor), path.relative(ancestor, name));
  } catch {
    result = path.resolve(name);
  }
  if (result !== path.resolve(name)) {
    // Retain only the symlink boundary, rather than every descendant filename.
    let alias = ancestor;
    while (path.dirname(alias) !== alias) {
      const parent = path.dirname(alias);
      try {
        if (realpathSync(parent) === parent) break;
      } catch {
        break;
      }
      alias = parent;
    }
    try {
      pathAliases.set(alias, realpathSync(alias));
    } catch {
      /* removed */
    }
  }
  aliases.set(name, result);
  return result;
};
const toPosix = (name) => name.split(path.sep).join('/');
const within = (file, dir) => {
  const relative = path.relative(dir, file);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
};
const replaceRoot = (value, root, token) => {
  const variants = new Set([root, toPosix(root), JSON.stringify(root).slice(1, -1)]);
  let text = value;
  for (const prefix of [...variants].sort((a, b) => b.length - a.length))
    text = text.split(prefix).join(token);
  return text;
};
const portable = (value, base) => {
  if (typeof value === 'string') {
    let text = replaceRoot(value, checkout, '<repo>');
    for (const [alias, real] of pathAliases)
      if (alias !== real && value.includes(alias))
        text = text
          .split(real)
          .join('\0physical\0')
          .split(alias)
          .join(real)
          .split('\0physical\0')
          .join(real);
    if (base && !within(base, checkout)) text = replaceRoot(text, base, '<project>');
    if (text.startsWith('<repo>') || text.startsWith('<project>')) text = toPosix(text);
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => portable(item, base));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [portable(key, base), portable(item, base)])
    );
  return value;
};
const nearestProject = (file, files) => {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (files[candidate] || existsSync(candidate)) return candidate;
    if (dir === path.dirname(dir)) return null;
  }
};
const commonDirectory = (files) => {
  let dir = path.dirname(files[0]);
  while (!files.every((file) => within(file, dir))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('external roots have no common directory');
    dir = parent;
  }
  return dir;
};

export function signature(entry) {
  const { id, origin, dir, ...input } = entry;
  if (entry.kind === 'ir')
    return JSON.stringify({ kind: 'ir', module: entry.module, export: entry.export });
  // Absent defaults and explicit defaults are the same replay request.
  input.publicName ??= null;
  input.exportName ??= 'default';
  if (entry.kind === 'source') {
    input.cwd ??= '';
    input.rootNames ??= [entry.entry];
  } else {
    input.fileName ??= entry.rootNames[0];
  }
  input.project ??= null;
  input.compilerOptions ??= null;
  if (entry.kind === 'source') {
    input.source ??= null;
    input.sourceOverrides ??= {};
  }
  input.rootNames = [...new Set(input.rootNames)].sort();
  return JSON.stringify(canonical(input));
}

/** Normalize paths in IR, not its semantic fields or declaration/statement order. */
export function irDigest(
  component,
  { cwd, base = cwd, files = [], virtual = false, projectFiles = [] }
) {
  cwd = physical(cwd);
  base = physical(base);
  const owned = new Set(projectFiles.map(physical));
  const tokenOf = (file) =>
    virtual && (within(file, base) || owned.has(file))
      ? `<project>/${toPosix(path.relative(base, file))}`
      : within(file, checkout)
        ? `<repo>/${toPosix(path.relative(checkout, file))}`
        : `<project>/${toPosix(path.relative(base, file))}`;
  files = [...new Set(files.map(physical))];
  const byBasename = new Map();
  for (const file of files) {
    const name = path.basename(file);
    byBasename.set(name, byBasename.has(name) ? null : file);
  }
  const replacements = new Map();
  for (const file of files) {
    const token = tokenOf(file);
    replacements.set(file, token);
    const relative = path.relative(cwd, file);
    if (relative) replacements.set(relative, token);
  }
  const replace = (value) => {
    if (typeof value === 'string')
      return (
        replacements.get(value) ??
        portable(virtual ? value.split(base).join('<project>') : value, base)
          .split(cwd)
          .join('<cwd>')
      );
    if (Array.isArray(value)) return value.map(replace);
    if (value && typeof value === 'object') {
      const result = Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, replace(item)])
      );
      if (
        typeof value.file === 'string' &&
        Number.isInteger(value.start) &&
        Number.isInteger(value.end)
      ) {
        let file = physical(path.resolve(cwd, value.file));
        if (!files.includes(file) && value.file === path.basename(value.file))
          file = byBasename.get(value.file) ?? file;
        result.file = tokenOf(file);
      }
      return result;
    }
    return value;
  };
  return hash(replace(component));
}

/** Bind escaping imports to the same canonical declaration without shifting spans. */
function bindRepositoryImports(inputs, resolutions, base, compilerOptions) {
  const edits = new Map();
  for (const { from, specifier, resolvedPath } of resolutions ?? []) {
    if (!from || !resolvedPath || !specifier.startsWith('.')) continue;
    const source = physical(from),
      target = physical(resolvedPath);
    if (within(source, checkout) || !within(target, checkout)) continue;
    if (!edits.has(source)) edits.set(source, new Map());
    const previous = edits.get(source).get(specifier);
    if (previous && previous !== target) throw new Error(`ambiguous replay import ${specifier}`);
    edits.get(source).set(specifier, target);
  }
  for (const [source, bindings] of edits) {
    const original = inputs[source]?.text;
    if (typeof original !== 'string') throw new Error(`importer text missing: ${source}`);
    const parsed = ts.createSourceFile(source, original, ts.ScriptTarget.Latest, true);
    const replacements = [];
    const visit = (node) => {
      const literal =
        ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
          ? node.moduleSpecifier
          : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
              ? node.arguments[0]
              : null;
      if (literal && ts.isStringLiteral(literal) && bindings.has(literal.text)) {
        const target = portable(bindings.get(literal.text), base);
        const start = literal.getStart(parsed) + 1,
          end = literal.end - 1;
        const alias = ('@' + hash(target)).slice(0, end - start).padEnd(end - start, '_');
        compilerOptions.paths ??= {};
        const existing = compilerOptions.paths[alias];
        if (existing && JSON.stringify(existing) !== JSON.stringify([target]))
          throw new Error(`replay import alias collision: ${alias}`);
        compilerOptions.paths[alias] = [target];
        replacements.push({ start, end, alias });
      }
      ts.forEachChild(node, visit);
    };
    visit(parsed);
    let text = original;
    for (const { start, end, alias } of replacements.sort((a, b) => b.start - a.start))
      text = text.slice(0, start) + alias + text.slice(end);
    inputs[source] = { ...inputs[source], text };
  }
}

export function normalizeObservation(program, record) {
  const cwd = physical(program.currentDirectory);
  if (record.replayEntry) {
    // The harness relocates virtual files beneath the checkout. Retain its
    // declared portable input instead of inventing another source program at
    // that replay location on every inventory generation.
    const entry = canonical(record.replayEntry);
    const base = entry.kind === 'virtual' ? path.join(checkout, entry.dir) : cwd;
    const files = [
      ...new Set([
        ...program.rootNames.map((name) => physical(path.resolve(cwd, name))),
        ...Object.keys(program.files).map(physical),
        ...(program.closure?.files?.map((file) => physical(file.path)) ?? []),
      ]),
    ];
    return {
      entry,
      context: {
        cwd,
        base,
        virtual: entry.kind === 'virtual',
        files,
        projectFiles: Object.keys(entry.files ?? {})
          .filter((name) => !name.startsWith('<repo>/'))
          .map((name) => path.resolve(base, name)),
      },
    };
  }
  const roots = [
    ...new Set(program.rootNames.map((name) => physical(path.resolve(cwd, name)))),
  ].sort();
  const selected = physical(path.resolve(cwd, record.entry.fileName ?? roots[0]));
  program = {
    ...program,
    files: Object.fromEntries(
      Object.entries(program.files).map(([name, file]) => [physical(name), file])
    ),
  };
  const read = Object.fromEntries(
    Object.entries({ ...program.read, ...record.read }).map(([name, text]) => [
      physical(name),
      text,
    ])
  );
  const inputs = {
    ...Object.fromEntries(Object.entries(read).map(([name, text]) => [name, { text }])),
    ...program.files,
  };
  const project = program.project
    ? physical(path.resolve(cwd, program.project))
    : nearestProject(roots[0], inputs);
  const external = [...roots, selected, ...(project ? [project] : [])].filter(
    (file) => !within(file, checkout)
  );
  const base = external.length
    ? external.every((file) => within(file, cwd)) && !within(cwd, checkout)
      ? cwd
      : commonDirectory(external)
    : cwd;
  const nameOf = (name) =>
    within(name, checkout)
      ? `<repo>/${toPosix(path.relative(checkout, name))}`
      : toPosix(path.relative(base, name));
  const recordedOptions = program.replayCompilerOptions ?? program.compilerOptions;
  const compilerOptions = recordedOptions ? portable(recordedOptions, base) : {};
  bindRepositoryImports(inputs, program.closure?.resolutions, base, compilerOptions);
  const publicName = record.entry.publicName ?? null;
  const exportName = record.entry.exportName ?? 'default';
  let entry;
  if (within(cwd, checkout) && !external.length) {
    const overrides = Object.fromEntries(
      Object.entries(program.files)
        .filter(([, file]) => file.override)
        .map(([name, file]) => [name, file.text])
    );
    // A test may rewrite/delete a real file after creating the immutable Program.
    // Keep that earlier source revision, not whatever happens to be on disk now.
    for (const [name, file] of Object.entries(program.files)) {
      if (typeof file.text === 'string' && diskText(name) !== file.text)
        overrides[name] = file.text;
    }
    const source = overrides[selected];
    delete overrides[selected];
    entry = {
      kind: 'source',
      entry: toPosix(path.relative(checkout, selected)),
      ...(roots.length !== 1 || roots[0] !== selected
        ? { rootNames: roots.map((name) => toPosix(path.relative(checkout, name))) }
        : {}),
      ...(cwd !== checkout ? { cwd: toPosix(path.relative(checkout, cwd)) } : {}),
      ...(project ? { project: toPosix(path.relative(checkout, project)) } : {}),
      ...(compilerOptions ? { compilerOptions } : {}),
      ...(source !== undefined ? { source: portable(source, base) } : {}),
      ...(Object.keys(overrides).length ? { sourceOverrides: portable(overrides, base) } : {}),
      publicName,
      exportName,
    };
  } else {
    const files = {};
    for (const [name, file] of Object.entries(inputs)) {
      if (typeof file.text !== 'string') continue;
      if (!within(name, checkout) || file.override) files[nameOf(name)] = portable(file.text, base);
    }
    if (project && !within(project, checkout) && !(nameOf(project) in files))
      throw new Error(`project text missing: ${record.test} ${project}`);
    entry = {
      kind: 'virtual',
      ...(within(cwd, checkout) ? { cwd: portable(cwd, base) } : {}),
      rootNames: roots.map(nameOf),
      fileName: nameOf(selected),
      ...(project ? { project: nameOf(project) } : {}),
      ...(compilerOptions ? { compilerOptions } : {}),
      files: canonical(files),
      publicName,
      exportName,
    };
  }
  const context = {
    cwd,
    base,
    virtual: entry.kind === 'virtual',
    files: [
      ...new Set([
        ...roots,
        selected,
        ...Object.keys(inputs),
        ...(program.closure?.files?.map((file) => physical(file.path)) ?? []),
      ]),
    ],
  };
  return { entry: canonical(entry), context };
}

export function observe(records) {
  const programs = new Map(records.filter((r) => r.t === 'program').map((r) => [r.id, r]));
  for (const closure of records.filter((r) => r.t === 'closure')) {
    const program = programs.get(closure.program);
    if (program) program.closure = closure;
  }
  const replayInputs = new Map(
    records.filter((r) => r.t === 'replay-input').map((r) => [r.id, r.input])
  );
  const observed = new Map(),
    anomalies = [],
    replays = [];
  for (const record of records.filter((r) => r.t === 'produce' && r.status === 'produced')) {
    const program = programs.get(record.program);
    if (record.replay) replays.push({ test: record.test, program: record.program });
    if (!program) {
      anomalies.push(`${record.test}: produced IR has no recorded program input`);
      continue;
    }
    try {
      if (!record.component)
        throw new Error('recording has no ComponentIR; re-record with current hooks');
      const replayEntry = record.replayInput
        ? { ...replayInputs.get(record.replayInput), ...record.replaySelection }
        : undefined;
      if (record.replayInput && !replayInputs.has(record.replayInput))
        throw new Error(`missing replay input ${record.replayInput}`);
      const { entry, context } = normalizeObservation(program, { ...record, replayEntry });
      const key = signature(entry),
        digest = irDigest(record.component, context);
      if (!observed.has(key))
        observed.set(key, { entry, tests: new Set(), digests: new Set(), records: [] });
      const item = observed.get(key);
      item.tests.add(record.test);
      item.digests.add(digest);
      item.records.push({ program: record.program, component: record.component });
    } catch (error) {
      anomalies.push(error.message);
    }
  }
  // Content/configuration, including the selected file and all sorted roots,
  // owns identity. Neither test filename nor observation order enters the ID.
  const ids = new Set();
  for (const [key, item] of observed) {
    const entry = item.entry;
    // IR fixtures keep the `ir/<module>/<export>` id assigned by irEntries();
    // they are never re-labelled from publicName/exportName/selected.
    if (entry.kind === 'ir') continue;
    const selected = entry.entry ?? entry.fileName;
    const label = (entry.publicName ?? entry.exportName ?? entry.export).replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );
    entry.id = `${entry.kind}/${selected.replace(/^<repo>\//, '').replace(/\.[^/.]+$/, '')}/${label}-${hash(JSON.parse(key)).slice(0, 16)}`;
    if (ids.has(entry.id)) anomalies.push(`canonical id collision: ${entry.id}`);
    ids.add(entry.id);
    if (entry.kind === 'virtual')
      entry.dir = `packages/compiler/test/golden/virtual/${hash(JSON.parse(key)).slice(0, 16)}`;
    if (item.digests.size > 1)
      anomalies.push(
        `${entry.id}: ${item.digests.size} distinct IR digests for identical source/configuration`
      );
  }
  return { observed, anomalies: [...new Set(anomalies)], replays };
}

/** Generation cannot silently delete a historical program when tests move. */
export function preservationErrors(previous, observed, mapping = {}) {
  const byId = new Map([...observed.values()].map(({ entry }) => [entry.id, entry]));
  const errors = [];
  for (const entry of previous) {
    if (entry.kind === 'ir' || observed.has(signature(entry))) continue;
    const targets = mapping[entry.id];
    if (!Array.isArray(targets) || !targets.length || targets.some((id) => !byId.has(id)))
      errors.push(
        `${entry.id}: missing a nonempty, explicit preservation mapping to recorded canonical entries`
      );
  }
  return errors;
}

/** IDs are stable labels; the full replay signature, not a label's spelling, owns identity. */
export function preserveManifestIds(previous, observed, mapping = {}) {
  const byId = new Map([...observed.values()].map((item) => [item.entry.id, item]));
  const assigned = new Set();
  const old = previous
    .filter((entry) => entry.kind !== 'ir')
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const entry of old) {
    const item = observed.get(signature(entry));
    if (item && !assigned.has(item)) {
      item.entry.id = entry.id;
      assigned.add(item);
    }
  }
  for (const entry of old) {
    const item = (mapping[entry.id] ?? [])
      .map((id) => byId.get(id))
      .find((item) => item && !assigned.has(item));
    if (item) {
      item.entry.id = entry.id;
      assigned.add(item);
    }
  }
  const ids = [...observed.values()].map(({ entry }) => entry.id);
  if (new Set(ids).size !== ids.length) throw new Error('preserved manifest IDs collide');
}
