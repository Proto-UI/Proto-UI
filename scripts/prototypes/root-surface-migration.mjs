/** Offline, AST-based inventory and reviewed migration executor. No runtime inference. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isDeepStrictEqual } from 'node:util';
import { normalizeRootSurfaceContract } from '../../packages/core/src/root-surface.ts';

const API = new Map([
  ['@proto.ui/core/authoring', 'authoring'],
  ['@proto.ui/core', 'legacy'],
]);
const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const walk = (node, visit) => {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
};
const property = (node, name) => node?.properties?.find((p) => p.name?.getText() === name);
const literal = (node) => (node && ts.isStringLiteral(node) ? node.text : undefined);
const method = (node) =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    ? node.expression.name.text
    : undefined;

function bindings(source) {
  const result = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const api = API.get(literal(statement.moduleSpecifier));
    if (!api) continue;
    for (const entry of statement.importClause?.namedBindings?.elements ?? []) {
      const imported = entry.propertyName?.text ?? entry.name.text;
      if (['definePrototype', 'defineAsHook'].includes(imported))
        result.set(entry.name.text, { api, kind: imported });
    }
  }
  return result;
}
function declarations(source) {
  const imports = bindings(source),
    result = [];
  walk(source, (node) => {
    if (!ts.isCallExpression(node)) return;
    const binding = imports.get(node.expression.getText(source));
    if (!binding) return;
    const object = node.arguments[0];
    result.push({ node, object, ...binding, name: literal(property(object, 'name')?.initializer) });
  });
  return result;
}
function filesUnder(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
      const file = path.join(dir, entry.name);
      return entry.isDirectory() ? filesUnder(file) : file.endsWith('.proto.ts') ? [file] : [];
    });
}

function rootCandidates(source, object) {
  let setup = property(object, 'setup');
  if (ts.isPropertyAssignment(setup ?? source)) {
    const expression = setup.initializer;
    setup = ts.isIdentifier(expression)
      ? source.statements.find(
          (s) => ts.isFunctionDeclaration(s) && s.name?.text === expression.text
        )
      : expression;
  }
  if (!setup?.body)
    return [
      { kind: 'unresolved-setup', source: property(object, 'setup')?.getText(source) ?? null },
    ];
  const returns = ts.isBlock(setup.body)
    ? setupReturns(setup).map((s) => s.expression)
    : [setup.body];
  if (!returns.length) return [{ kind: 'no-render', source: null }];
  return returns.map((value) => {
    if (!value || (!ts.isArrowFunction(value) && !ts.isFunctionExpression(value)))
      return { kind: 'helper-or-non-render-return', source: value?.getText(source) ?? null };
    const root = value.body;
    const name = method(root);
    return {
      kind:
        name === 'el'
          ? 'element-candidate'
          : (name ?? (root.kind === ts.SyntaxKind.NullKeyword ? 'empty' : 'manual')),
      tag: name === 'el' ? (literal(root.arguments[0]) ?? null) : null,
      attributes: name === 'el' ? (root.arguments[1]?.getText(source) ?? null) : null,
      children: name === 'el' ? (root.arguments[2]?.getText(source) ?? null) : null,
      source: root.getText(source),
    };
  });
}

/** Evidence is intentionally lexical, not an interprocedural effect analysis. Imported
 * hooks/helpers are surfaced as dependencies requiring review, never assumed neutral. */
export function inspectSource(file, text) {
  const source = parse(file, text);
  const decls = declarations(source);
  const evidence = {
    template: [],
    styles: [],
    semantics: [],
    focus: [],
    interaction: [],
    nativeControl: [],
    layout: [],
    composition: [],
  };
  const add = (bucket, node) =>
    evidence[bucket].push({
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      source: node.getText(source),
    });
  walk(source, (node) => {
    if (!ts.isCallExpression(node)) return;
    const name = node.expression.getText(source),
      member = method(node);
    if (['el', 'slot', 'nativeControl', 'fragment'].includes(member)) add('template', node);
    if (/\b(tw|style|rule|feedback|material)\b/.test(name)) add('styles', node);
    if (/accessible|\.role$|\.aria|\.nameFromContent$|\.state$/.test(name)) add('semantics', node);
    if (/focus|Focus|tabIndex/.test(name)) add('focus', node);
    if (/\.event\.|Trigger|\.on$|\.onGlobal$/.test(name)) add('interaction', node);
    if (
      /nativeControl|\.native\.|declare(TextControl|Image|FilePicker)|as(Input|Textarea|Native)/.test(
        name
      )
    )
      add('nativeControl', node);
    if (/\.view\.|\.layout|\.portal|\.positioning|\.overlay|\.presence/.test(name))
      add('layout', node);
    if (/^as[A-Z]|^setup[A-Z]/.test(name)) add('composition', node);
  });
  const imports = source.statements
    .filter(ts.isImportDeclaration)
    .map((node) => node.getText(source));
  return {
    file: file.replaceAll(path.sep, '/'),
    apis: [...new Set([...bindings(source).values()].map((entry) => entry.api))].sort(),
    declarations: decls.map(({ name, kind, api, object }) => ({
      name: name ?? null,
      kind: kind === 'defineAsHook' ? 'hook' : 'prototype',
      api,
      rootSurface: property(object, 'rootSurface')?.initializer?.getText(source) ?? null,
      setup: property(object, 'setup')?.getText(source) ?? null,
      rootCandidates: rootCandidates(source, object),
      disposition:
        kind === 'defineAsHook'
          ? 'zero-node'
          : property(object, 'rootSurface')
            ? 'explicit'
            : 'review-required',
    })),
    imports,
    evidence,
    review: [
      'Trace imported/local hook effects before choosing neutral versus explicit layout.',
      'Distinguish returned root from nested elements; legacy templates are already children.',
      'Keep root capabilities in setup; move only approved root style/attributes, never child ownership.',
      'Review content-model parents, target mappings, native defaults and WC portal/profile compatibility.',
    ],
  };
}
export function inventory(root = process.cwd()) {
  const files = filesUnder(path.join(root, 'packages/prototypes')).map((file) =>
    inspectSource(path.relative(root, file), fs.readFileSync(file, 'utf8'))
  );
  const families = {};
  for (const file of files) {
    const family = file.file.split('/')[2];
    const count = (families[family] ??= {
      files: 0,
      authoring: 0,
      legacy: 0,
      mixed: 0,
      other: 0,
      prototypes: 0,
      explicit: 0,
      remaining: 0,
      hooks: 0,
      remainingFiles: 0,
    });
    count.files++;
    count[file.apis.length === 0 ? 'other' : file.apis.length > 1 ? 'mixed' : file.apis[0]]++;
    let pending = false;
    for (const decl of file.declarations) {
      if (decl.kind === 'hook') count.hooks++;
      else {
        count.prototypes++;
        if (decl.rootSurface) count.explicit++;
        else {
          count.remaining++;
          pending = true;
        }
      }
    }
    if (pending) count.remainingFiles++;
  }
  return { version: 1, totalFiles: files.length, families, files };
}

function setupReturns(setup) {
  const returns = [];
  if (!setup?.body) return returns;
  const visit = (node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node)) returns.push(node);
    else ts.forEachChild(node, visit);
  };
  ts.forEachChild(setup.body, visit);
  return returns;
}

/** A manifest is an explicit reviewed source decision, not inferred semantics. The
 * executor refuses ambiguous roots, attrs, multi-child authoring trees and helpers. */
export function migrateSource(file, text, entries) {
  const source = parse(file, text),
    decls = declarations(source),
    edits = [];
  const edit = (node, value) => edits.push({ start: node.getStart(source), end: node.end, value });
  if (new Set(entries.map((entry) => entry.name)).size !== entries.length)
    throw new Error(`${file}: duplicate plan entry`);
  for (const entry of entries) {
    const found = decls.filter((d) => d.kind === 'definePrototype' && d.name === entry.name);
    if (found.length !== 1) throw new Error(`${file}: expected one standalone ${entry.name}`);
    const { object, api } = found[0];
    if (!entry.reason || !entry.rootSurface)
      throw new Error(`${entry.name}: reviewed reason and rootSurface required`);
    normalizeRootSurfaceContract(entry.rootSurface);
    const current = property(object, 'rootSurface');
    if (current) {
      // Read only literal contract objects; never execute prototype source.
      const read = (node) => {
        if (ts.isStringLiteral(node)) return node.text;
        if (ts.isObjectLiteralExpression(node))
          return Object.fromEntries(
            node.properties.map((p) => {
              if (!ts.isPropertyAssignment(p)) throw new Error('nonliteral contract');
              return [p.name.text, read(p.initializer)];
            })
          );
        throw new Error('nonliteral contract');
      };
      if (!isDeepStrictEqual(read(current.initializer), entry.rootSurface))
        throw new Error(`${entry.name}: existing contract differs`);
      if (entry.template !== 'preserve-children') {
        const setup = property(object, 'setup');
        const returns = setupReturns(setup);
        const render = returns[0]?.expression;
        if (returns.length !== 1 || !render || !ts.isArrowFunction(render))
          throw new Error(`${entry.name}: cannot verify migrated TemplateChildren`);
        if (entry.template === 'native-empty' && render.body.kind !== ts.SyntaxKind.NullKeyword)
          throw new Error(`${entry.name}: explicit native carrier still has template output`);
        if (
          entry.template === 'unwrap-authoring-root' &&
          method(render.body) === 'el' &&
          literal(render.body.arguments[0]) === entry.oldTag
        )
          throw new Error(
            `${entry.name}: explicit metadata still has the old root wrapper; review the interrupted migration`
          );
      }
      continue;
    }
    edits.push({
      start: object.getStart(source) + 1,
      end: object.getStart(source) + 1,
      value: `\n  rootSurface: ${JSON.stringify(entry.rootSurface).replace(/"([A-Za-z][A-Za-z0-9]*)":/g, '$1:')},`,
    });
    if (entry.template === 'preserve-children') continue;
    const setup = property(object, 'setup');
    if (!setup || !ts.isMethodDeclaration(setup) || !setup.body)
      throw new Error(`${entry.name}: rewrite requires local setup method`);
    const returns = setupReturns(setup);
    if (
      returns.length !== 1 ||
      returns[0].parent !== setup.body ||
      !ts.isArrowFunction(returns[0].expression)
    )
      throw new Error(`${entry.name}: expected one returned renderer`);
    const render = returns[0].expression;
    if (entry.template === 'native-empty') {
      if (method(render.body) !== 'nativeControl' || render.body.arguments.length)
        throw new Error(`${entry.name}: expected nativeControl() sentinel`);
      if (
        entry.rootSurface.resolution.kind !== 'declared' ||
        !['input', 'textarea', 'img'].includes(entry.rootSurface.resolution.tag)
      )
        throw new Error(`${entry.name}: native carrier must declare its tag`);
      edit(render, '() => null');
    } else if (entry.template === 'unwrap-authoring-root') {
      if (
        api !== 'authoring' ||
        method(render.body) !== 'el' ||
        literal(render.body.arguments[0]) !== entry.oldTag
      )
        throw new Error(`${entry.name}: unexpected root/API`);
      const attrs = render.body.arguments[1],
        children = render.body.arguments[2];
      if (
        !ts.isObjectLiteralExpression(attrs) ||
        attrs.properties.some((p) => p.name?.getText() !== 'style')
      )
        throw new Error(`${entry.name}: root attributes require an explicit semantic migration`);
      if (!children || !ts.isArrayLiteralExpression(children) || children.elements.length !== 1)
        throw new Error(`${entry.name}: ambiguous/multiple TemplateChildren need manual authoring`);
      const style = property(attrs, 'style');
      if (style) {
        if (entry.rootSurface.layout.kind === 'neutral')
          throw new Error(`${entry.name}: painted surface cannot be neutral`);
        if (!entry.moveStyleToRule || !ts.isPropertyAssignment(style))
          throw new Error(`${entry.name}: style transfer requires review`);
        let renderDependent = false;
        walk(style.initializer, (node) => {
          if (ts.isIdentifier(node) && node.text === render.parameters[0]?.name.getText(source))
            renderDependent = true;
        });
        if (renderDependent)
          throw new Error(`${entry.name}: render-dependent style needs a setup rule rewrite`);
        const value = style.initializer;
        if (
          !ts.isCallExpression(value) ||
          value.expression.getText(source) !== 'tw' ||
          value.arguments.length !== 1 ||
          !ts.isStringLiteral(value.arguments[0])
        )
          throw new Error(`${entry.name}: only literal tw root paint can be moved automatically`);
        const param = setup.parameters[0];
        if (param && !ts.isIdentifier(param.name))
          throw new Error(`${entry.name}: unsupported setup parameter`);
        const def = param?.name.text ?? 'def';
        if (!param)
          edits.push({ start: setup.parameters.pos, end: setup.parameters.pos, value: def });
        // Before hook rules: base paint must not override conditional hidden/variant paint.
        edits.push({
          start: setup.body.getStart(source) + 1,
          end: setup.body.getStart(source) + 1,
          value: `\n    ${def}.rule({ when: () => true, style: ${style.initializer.getText(source)} });`,
        });
      }
      edit(render.body, children.elements[0].getText(source));
    } else throw new Error(`${entry.name}: unknown migration template policy`);
  }
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((text, e) => text.slice(0, e.start) + e.value + text.slice(e.end), text);
}

export function applyPlan(root, plan, write = false) {
  const grouped = new Map();
  for (const entry of plan.entries) {
    if (
      !entry.file.startsWith('packages/prototypes/') ||
      entry.file.includes('..') ||
      !entry.file.endsWith('.proto.ts')
    )
      throw new Error('Expected a corpus source path');
    const entries = grouped.get(entry.file) ?? [];
    entries.push(entry);
    grouped.set(entry.file, entries);
  }
  // Validate every edit before writing any source.
  const changes = [...grouped]
    .map(([file, entries]) => {
      const before = fs.readFileSync(path.join(root, file), 'utf8');
      return { file, before, after: migrateSource(file, before, entries) };
    })
    .filter((change) => change.before !== change.after);
  if (write)
    for (const change of changes) fs.writeFileSync(path.join(root, change.file), change.after);
  return changes.map((change) => change.file);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [command, argument, flag] = process.argv.slice(2);
  if (command === 'inventory') {
    const result = inventory();
    const output = JSON.stringify(result, null, 2) + '\n';
    if (argument) fs.writeFileSync(argument, output);
    else process.stdout.write(output);
  } else if (command === 'plan') {
    const result = inventory();
    process.stdout.write(
      JSON.stringify(
        {
          version: result.version,
          totalFiles: result.totalFiles,
          families: result.families,
          queue: result.files.flatMap((file) =>
            file.declarations
              .filter((d) => d.disposition === 'review-required')
              .map((d) => ({
                file: file.file,
                name: d.name,
                api: d.api,
                status: 'review-required',
                rootCandidates: d.rootCandidates,
                ownershipEvidence: file.evidence,
                imports: file.imports,
                review: file.review,
              }))
          ),
        },
        null,
        2
      ) + '\n'
    );
  } else if (command === 'apply' && argument) {
    console.log(
      JSON.stringify(
        {
          write: flag === '--write',
          changed: applyPlan(
            process.cwd(),
            JSON.parse(fs.readFileSync(argument, 'utf8')),
            flag === '--write'
          ),
        },
        null,
        2
      )
    );
  } else
    throw new Error(
      'Usage: root-surface-migration.mjs inventory [output.json] | plan | apply <reviewed-plan.json> [--write]'
    );
}
