import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  analyzeProto,
  createProtoProgram,
  getAuthoringExports,
  resolveConstExpr,
  unalias,
} from '../../packages/compiler/src/frontend.ts';
import { componentBodies, PROTO_TARGETS, walkStmts } from '../../packages/compiler/src/ir.ts';
import { analyzeComponent } from '../../packages/compiler/src/middle.ts';
import { produceComponentIR } from '../../packages/compiler/src/producer.ts';
import { emitFlutter } from '../../packages/compiler/src/targets/flutter.ts';
import { emitGpui } from '../../packages/compiler/src/targets/gpui.ts';
import { emitReact } from '../../packages/compiler/src/targets/react.ts';
import { ComponentIRDiagnostic } from '../../packages/compiler/src/targets/validate.ts';
import { emitVue2 } from '../../packages/compiler/src/targets/vue2.ts';
import { emitVue3 } from '../../packages/compiler/src/targets/vue3.ts';
import { emitWebComponents } from '../../packages/compiler/src/targets/web-components.ts';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT_PATH), '../..');
const CONFIG_PATH = path.join(ROOT, 'scripts/coverage/tsconfig.coverage.json');
const BASELINE_DIR = path.join(ROOT, 'internal/compiler/coverage');
const BASELINE_INDEX = path.join(BASELINE_DIR, 'baseline.json');
const CACHE_DIR = path.join(ROOT, 'node_modules/.cache/prototype-compiler-coverage');
const MAX_JSON_BYTES = 200 * 1024;
const RECORDED_D2 = 3078;
const EMITTERS = {
  react: emitReact,
  gpui: emitGpui,
  vue2: emitVue2,
  vue3: emitVue3,
  'web-components': emitWebComponents,
  flutter: emitFlutter,
};

const args = process.argv.slice(2);
const options = {
  write: args.includes('--write-baseline'),
  check: args.includes('--check'),
  noCache: args.includes('--no-cache'),
  family: [],
};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--family') {
    const value = args[++i];
    if (!value) throw new Error('--family requires a value');
    options.family.push(...value.split(',').filter(Boolean));
  }
}
if (options.write && options.check) throw new Error('Use either --write-baseline or --check.');
if (options.family.length && (options.write || options.check)) {
  throw new Error(
    '--family is for bounded runs; omit it when writing or checking the complete baseline.'
  );
}

const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const sortObject = (value) =>
  Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
const countBy = (values) => {
  const out = {};
  for (const value of values) out[value] = (out[value] ?? 0) + 1;
  return sortObject(out);
};
const git = (...command) => execFileSync('git', command, { cwd: ROOT, encoding: 'utf8' }).trim();
const currentRef = git('rev-parse', 'HEAD');

function sourceTreeHash() {
  const tracked = git('ls-tree', '-r', 'HEAD', '--', 'packages/compiler', 'packages/prototypes');
  const script = readFileSync(SCRIPT_PATH);
  const config = readFileSync(CONFIG_PATH);
  return sha256(
    `${tracked}\n${sha256(script)}:${rel(SCRIPT_PATH)}\n${sha256(config)}:${rel(CONFIG_PATH)}`
  );
}

function readCompilerOptions() {
  const loaded = ts.readConfigFile(CONFIG_PATH, ts.sys.readFile);
  if (loaded.error)
    throw new Error(ts.flattenDiagnosticMessageText(loaded.error.messageText, '\n'));
  const parsed = ts.parseJsonConfigFileContent(
    loaded.config,
    ts.sys,
    path.dirname(CONFIG_PATH),
    {},
    CONFIG_PATH
  );
  const errors = parsed.errors.filter(
    (diagnostic) => ![18003, 5023, 5025].includes(diagnostic.code)
  );
  if (errors.length)
    throw new Error(
      errors
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
        .join('\n')
    );
  return { ...parsed.options, pathsBasePath: ROOT };
}

function listSourceFiles() {
  const out = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile() && file.endsWith('.ts')) out.push(file);
    }
  };
  visit(path.join(ROOT, 'packages/prototypes'));
  return out.sort();
}

const familyOf = (file) => rel(file).split('/')[2];
const isProtoFile = (file) => file.endsWith('.proto.ts');
const makeProgram = (roots, compilerOptions) =>
  createProtoProgram({
    rootNames: roots,
    currentDirectory: ROOT,
    project: CONFIG_PATH,
    compilerOptions,
  });

function walk(node, visit) {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

function unwrapExpression(expression) {
  let current = expression;
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

function methodCall(node) {
  if (!ts.isCallExpression(node)) return undefined;
  const names = [];
  let expression = node.expression;
  while (ts.isPropertyAccessExpression(expression)) {
    names.unshift(expression.name.text);
    expression = expression.expression;
  }
  if (!names.length) return undefined;
  return { call: node, receiver: expression, method: names.join('.') };
}

function isDefReceiver(node) {
  const inner = unwrapExpression(node);
  return inner && ts.isIdentifier(inner) && inner.text === 'def';
}

function isCallbackArgument(argument, checker) {
  if (!argument) return false;
  const inner = unwrapExpression(argument);
  if (ts.isFunctionExpression(inner) || ts.isArrowFunction(inner)) return true;
  if (ts.isIdentifier(inner)) {
    const symbol = unalias(checker, checker.getSymbolAtLocation(inner));
    const declaration = symbol?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration)) {
      const initializer = declaration.initializer && unwrapExpression(declaration.initializer);
      return Boolean(
        initializer && (ts.isFunctionExpression(initializer) || ts.isArrowFunction(initializer))
      );
    }
  }
  return false;
}

function scanSilentSites(program, files) {
  const checker = program.getTypeChecker();
  const records = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    walk(source, (node) => {
      if (!ts.isCallExpression(node)) return;
      const location = source.getLineAndCharacterOfPosition(node.getStart());
      const base = {
        file: rel(file),
        line: location.line + 1,
        start: node.getStart(),
        end: node.getEnd(),
      };
      if (isNamedCallee(checker, node.expression, 'tw')) {
        const first = node.arguments[0] && unwrapExpression(node.arguments[0]);
        if (
          !first ||
          (!ts.isStringLiteralLike(first) && !ts.isNoSubstitutionTemplateLiteral(first))
        ) {
          records.push({ ...base, kind: 'tw-non-literal' });
        }
      }
      const method = methodCall(node);
      if (!method || !isDefReceiver(method.receiver)) return;
      if (method.method.startsWith('feedback.')) {
        records.push({ ...base, kind: 'def-feedback', method: method.method });
      } else if (
        method.method.startsWith('lifecycle.') &&
        isCallbackArgument(node.arguments[0], checker)
      ) {
        records.push({ ...base, kind: 'def-lifecycle-callback', method: method.method });
      } else if (
        method.method.startsWith('anatomy.') &&
        !['anatomy.claim', 'anatomy.subscribeParts'].includes(method.method)
      ) {
        records.push({ ...base, kind: 'def-anatomy-unknown', method: method.method });
      }
    });
  }
  return records.sort(
    (a, b) => a.file.localeCompare(b.file) || a.start - b.start || a.kind.localeCompare(b.kind)
  );
}

function summarizeSites(records) {
  const kinds = ['tw-non-literal', 'def-feedback', 'def-lifecycle-callback', 'def-anatomy-unknown'];
  const counts = Object.fromEntries(
    kinds.map((kind) => [kind, records.filter((record) => record.kind === kind).length])
  );
  return {
    counts,
    total: records.length,
    files: new Set(records.map((record) => record.file)).size,
    byFamily: sortObject(countBy(records.map((record) => record.file.split('/')[2]))),
  };
}

function emptyTokenSpans(ir) {
  const spans = [];
  const visitExpr = (expr, source) => {
    if (!expr || typeof expr !== 'object') return;
    if (
      expr.kind === 'lit' &&
      expr.value?.kind === 'tokens' &&
      expr.value.values.length === 0 &&
      source
    ) {
      spans.push(`${source.file}:${source.start}:${source.end}`);
    }
    for (const value of Object.values(expr)) {
      if (Array.isArray(value)) for (const item of value) visitExpr(item, source);
      else if (value && typeof value === 'object') visitExpr(value, source);
    }
  };
  const visitStmt = (stmt) => {
    for (const [key, value] of Object.entries(stmt)) {
      if (key === 'source') continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item?.kind && item.source) visitStmt(item);
          else visitExpr(item, stmt.source);
        }
      } else if (value && typeof value === 'object') {
        visitExpr(value, stmt.source);
      }
    }
  };
  for (const body of componentBodies(ir)) {
    for (const behavior of body.behaviors) walkStmts(behavior.body, visitStmt);
  }
  return new Set(spans);
}

function diagnosticBucket(diagnostic) {
  if (diagnostic.code?.startsWith('PUI_TYPESCRIPT_')) {
    return `frontend/typescript-${diagnostic.code.slice('PUI_TYPESCRIPT_'.length)}`;
  }
  return diagnostic.capabilityKey ?? diagnostic.ruleId ?? diagnostic.code ?? 'unknown';
}

function frontendCounts(diagnostics) {
  return countBy(
    diagnostics
      .filter(
        (diagnostic) =>
          diagnostic.capabilityKey?.startsWith('frontend/') ||
          diagnostic.code?.startsWith('PUI_TYPESCRIPT_')
      )
      .map(diagnosticBucket)
  );
}

function vocabulary() {
  const frontend = readFileSync(path.join(ROOT, 'packages/compiler/src/frontend.ts'), 'utf8');
  const producer = readFileSync(path.join(ROOT, 'packages/compiler/src/producer.ts'), 'utf8');
  const literals = (text) =>
    new Set([...text.matchAll(/['"]([^'"\n]+)['"]/g)].map((match) => match[1]));
  const frontendLiterals = literals(frontend);
  const producerLiterals = literals(producer);
  const bare = new Set(
    [...producer.matchAll(/rejectSource\(\s*['"][^'"]+['"]\s*,\s*['"]([^'"]+)['"]/g)].map(
      (match) => match[1]
    )
  );
  const protoRules = new Set(
    [...frontend.matchAll(/['"](proto\/[^'"]+)['"]\s*:/g)].map((match) => match[1])
  );
  for (const value of [...frontendLiterals, ...producerLiterals])
    if (value.startsWith('proto/')) protoRules.add(value);
  return {
    note: 'Vocabulary cardinalities only; no value on this page is a coverage denominator. One blocker can have both a capabilityKey and a proto/* ruleId.',
    frontendCapabilityKeys: [...frontendLiterals]
      .filter((value) => value.startsWith('frontend/'))
      .sort(),
    producerCapabilityKeys: [...producerLiterals]
      .filter((value) => value.startsWith('producer/'))
      .sort(),
    bareKebabKeys: [...bare].sort(),
    protoRuleIdLiterals: [...protoRules].sort(),
    typescriptCodePattern: 'PUI_TYPESCRIPT_<n> (bucketed as frontend/typescript-<n>)',
    compilerMissingCode: 'PUI_COMPILER_MISSING',
    counts: {
      frontendCapabilityKeys: [...frontendLiterals].filter((value) => value.startsWith('frontend/'))
        .length,
      producerCapabilityKeys: [...producerLiterals].filter((value) => value.startsWith('producer/'))
        .length,
      bareKebabKeys: bare.size,
      protoRuleIdLiterals: protoRules.size,
    },
  };
}

function classifyResolved(file) {
  const value = rel(file);
  if (value.startsWith('packages/prototypes/')) return 'prototypes';
  if (value.startsWith('packages/compiler/prelude/')) return 'compiler-prelude';
  if (/^packages\/(?:hooks|modules|adapters|runtime)\//.test(value)) return 'host-implementation';
  if (value.startsWith('packages/core/')) return 'core-implementation';
  return 'other';
}

function resolutionRecord(resolution, declarationFiles) {
  const resolvedPath = resolution.resolvedPath ? rel(resolution.resolvedPath) : null;
  return {
    from: rel(resolution.from),
    specifier: resolution.specifier,
    resolvedPath,
    isDeclarationFile: resolvedPath
      ? resolvedPath.endsWith('.d.ts') || declarationFiles.has(resolution.resolvedPath)
      : null,
    inDist: resolvedPath ? resolvedPath.includes('/dist/') : null,
    scope: resolvedPath ? classifyResolved(resolution.resolvedPath) : 'unresolved',
  };
}

function isNamedCallee(checker, expression, name) {
  const inner = unwrapExpression(expression);
  const symbol = unalias(
    checker,
    checker.getSymbolAtLocation(ts.isPropertyAccessExpression(inner) ? inner.name : inner)
  );
  return (
    symbol?.name === name ||
    (symbol?.declarations?.some(
      (declaration) =>
        (ts.isFunctionDeclaration(declaration) || ts.isVariableDeclaration(declaration)) &&
        declaration.name?.getText() === name
    ) ??
      false)
  );
}

function isDefinePrototypeCall(checker, expression, authoringExports) {
  const inner = unwrapExpression(expression);
  const symbol = unalias(
    checker,
    checker.getSymbolAtLocation(ts.isPropertyAccessExpression(inner) ? inner.name : inner)
  );
  return Boolean(symbol && authoringExports.get(symbol) === 'definePrototype');
}

function discoverEntries(program, protoFiles, authoringExports) {
  const checker = program.getTypeChecker();
  const entries = [];
  for (const file of protoFiles) {
    const source = program.getSourceFile(file);
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    if (!moduleSymbol) continue;
    for (const exported of checker
      .getExportsOfModule(moduleSymbol)
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const symbol = unalias(checker, exported);
      const declaration = symbol?.valueDeclaration;
      let expression;
      if (declaration && ts.isExportAssignment(declaration) && !declaration.isExportEquals)
        expression = declaration.expression;
      if (declaration && ts.isVariableDeclaration(declaration))
        expression = declaration.initializer;
      if (!expression) continue;
      const resolved = resolveConstExpr(checker, expression);
      if (
        !ts.isCallExpression(resolved) ||
        !isDefinePrototypeCall(checker, resolved.expression, authoringExports)
      )
        continue;
      entries.push({ file, exportName: exported.name === 'default' ? 'default' : exported.name });
    }
  }
  return entries.sort(
    (a, b) => rel(a.file).localeCompare(rel(b.file)) || a.exportName.localeCompare(b.exportName)
  );
}

function sourceLanguageSummary(analysis, files) {
  const allowed = new Set(files.map((file) => path.resolve(file)));
  const diagnostics = analysis.diagnostics.filter(
    (diagnostic) => diagnostic.location?.file && allowed.has(path.resolve(diagnostic.location.file))
  );
  const byFile = new Map();
  for (const diagnostic of diagnostics) {
    const file = diagnostic.location?.file;
    if (!file) continue;
    const current = byFile.get(file) ?? { sourceValid: true, analysisComplete: true };
    if (diagnostic.category === 'source-invalid') current.sourceValid = false;
    if (diagnostic.category === 'compiler-missing') current.analysisComplete = false;
    byFile.set(file, current);
  }
  const counts = {
    sourceValid: { valid: 0, invalid: 0 },
    analysisComplete: { complete: 0, missing: 0 },
  };
  for (const file of files) {
    const state = byFile.get(file);
    counts.sourceValid[state?.sourceValid === false ? 'invalid' : 'valid']++;
    counts.analysisComplete[state?.analysisComplete === false ? 'missing' : 'complete']++;
  }
  return {
    files: files.length,
    perFile: counts,
    analysisComplete: analysis.analysisComplete,
    sourceValid: analysis.sourceValid,
    diagnostics: diagnostics.length,
    frontendPerOccurrence: frontendCounts(diagnostics),
  };
}

function targetResult(ir, target) {
  try {
    EMITTERS[target](ir);
  } catch (error) {
    if (error instanceof ComponentIRDiagnostic) {
      return { state: 'component-ir-diagnostic', code: error.code, category: error.category };
    }
    return { state: 'emit-threw', error: error instanceof Error ? error.name : String(error) };
  }
  try {
    const lowered = analyzeComponent(ir, target);
    const ordering = [...lowered.bodies.values()].flatMap((body) => body.orderingDiagnostics);
    return ordering.length
      ? {
          state: 'ordering-diagnostic',
          codes: countBy(ordering.map((diagnostic) => diagnostic.code)),
        }
      : { state: 'emit-ok' };
  } catch (error) {
    if (error instanceof ComponentIRDiagnostic) {
      return { state: 'component-ir-diagnostic', code: error.code, category: error.category };
    }
    return { state: 'middle-threw', error: error instanceof Error ? error.name : String(error) };
  }
}

function analyzeFamily(family, allFiles, compilerOptions, sourceTree) {
  const started = performance.now();
  const familyFiles = allFiles.filter((file) => familyOf(file) === family);
  const protoFiles = familyFiles.filter(isProtoFile);
  const sourceProgram = makeProgram(familyFiles, compilerOptions);
  const sourceAnalysis = analyzeProto(sourceProgram);
  const protoTsLanguage = sourceLanguageSummary(sourceAnalysis, protoFiles);
  const allTsLanguage = sourceLanguageSummary(sourceAnalysis, familyFiles);
  const silentRecords = scanSilentSites(sourceProgram, familyFiles);
  const silentByFile = {};
  for (const record of silentRecords) (silentByFile[record.file] ??= []).push(record);
  const authExports = getAuthoringExports(sourceProgram);
  const discovered = discoverEntries(sourceProgram, protoFiles, authExports);
  const declarationFiles = new Set(
    sourceProgram
      .getSourceFiles()
      .filter((file) => file.isDeclarationFile)
      .map((file) => file.fileName)
  );
  const resolutions = new Map();
  const hostClosureFiles = new Set();
  const registerClosure = (closure) => {
    for (const file of closure.files) {
      const scope = classifyResolved(file.path);
      if (scope === 'host-implementation' || scope === 'core-implementation')
        hostClosureFiles.add(rel(file.path));
    }
    for (const resolution of closure.resolutions) {
      if (!resolution.specifier.startsWith('@proto.ui/')) continue;
      const record = resolutionRecord(resolution, declarationFiles);
      resolutions.set(JSON.stringify(record), record);
    }
  };
  registerClosure(sourceAnalysis.sourceClosure);

  const authoringIdentities = [...authExports.values()].sort().map((name) => {
    const symbol = [...authExports.entries()].find(([, value]) => value === name)?.[0];
    const declarations = symbol?.declarations ?? [];
    return {
      name,
      files: [
        ...new Set(declarations.map((declaration) => rel(declaration.getSourceFile().fileName))),
      ].sort(),
      allDeclarationFiles:
        declarations.length > 0 &&
        declarations.every((declaration) => declaration.getSourceFile().isDeclarationFile),
    };
  });
  const authoringResolutions = sourceAnalysis.sourceClosure.resolutions
    .filter((resolution) =>
      ['@proto.ui/core', '@proto.ui/core/authoring'].includes(resolution.specifier)
    )
    .map((resolution) => resolutionRecord(resolution, declarationFiles));

  const entries = [];
  for (const discoveredEntry of discovered) {
    const program = makeProgram([discoveredEntry.file], compilerOptions);
    for (const file of program.getSourceFiles())
      if (file.isDeclarationFile) declarationFiles.add(file.fileName);
    let production;
    let producerError;
    try {
      production = produceComponentIR(program, discoveredEntry);
    } catch (error) {
      producerError = error instanceof Error ? error.name : String(error);
    }
    const closure = production?.sourceClosure ?? sourceAnalysis.sourceClosure;
    registerClosure(closure);
    const prototypeClosureFiles = closure.files.filter(
      (file) => classifyResolved(file.path) === 'prototypes'
    );
    const authoredEntryFiles = new Set(
      prototypeClosureFiles.map((file) => path.resolve(file.path))
    );
    const entryFrontendDiagnostics = sourceAnalysis.diagnostics.filter(
      (diagnostic) =>
        diagnostic.location?.file && authoredEntryFiles.has(path.resolve(diagnostic.location.file))
    );
    const entrySourceValid = entryFrontendDiagnostics.some(
      (diagnostic) => diagnostic.category === 'source-invalid'
    )
      ? false
      : !closure.complete ||
          entryFrontendDiagnostics.some((diagnostic) => diagnostic.category === 'compiler-missing')
        ? null
        : true;
    const entryAnalysisComplete =
      closure.complete &&
      !entryFrontendDiagnostics.some((diagnostic) => diagnostic.category === 'compiler-missing');
    const packagePrototypeFiles = new Set(
      closure.resolutions
        .filter(
          (resolution) =>
            resolution.specifier.startsWith('@proto.ui/prototypes-') && resolution.resolvedPath
        )
        .map((resolution) => resolution.resolvedPath)
    );
    const relativePrototypeFiles = new Set(
      closure.resolutions
        .filter((resolution) => /^\.{1,2}\//.test(resolution.specifier) && resolution.resolvedPath)
        .map((resolution) => resolution.resolvedPath)
    );
    const extraPrototypeFiles = prototypeClosureFiles
      .map((file) => rel(file.path))
      .filter((file) => file !== rel(discoveredEntry.file))
      .sort();
    const explainedPrototypePaths = new Set(
      [...packagePrototypeFiles, ...relativePrototypeFiles].map(rel)
    );
    const unexplainedExtraPrototypeFiles = extraPrototypeFiles.filter(
      (file) => !explainedPrototypePaths.has(file)
    );
    const producerDiagnostics = production?.diagnostics ?? [];
    const firstBlocker = producerDiagnostics[0]
      ? {
          key: diagnosticBucket(producerDiagnostics[0]),
          code: producerDiagnostics[0].code,
          category: producerDiagnostics[0].category,
          ruleId: producerDiagnostics[0].ruleId,
        }
      : producerError
        ? { key: 'producer/threw', code: producerError, category: 'internal' }
        : entrySourceValid === false
          ? { key: 'producer/not-reached', category: 'source-invalid' }
          : null;
    const targets = Object.fromEntries(
      PROTO_TARGETS.map((target) => [target, { state: 'not-produced' }])
    );
    if (production?.status === 'produced') {
      for (const target of PROTO_TARGETS)
        targets[target] = targetResult(production.component, target);
    }
    const siteKey = (site) => `${site.file}:${site.start}:${site.end}`;
    const fileSites = prototypeClosureFiles.flatMap((file) => silentByFile[rel(file.path)] ?? []);
    const emptySpans =
      production?.status === 'produced' ? emptyTokenSpans(production.component) : new Set();
    const confirmedTw = fileSites.filter(
      (site) => site.kind === 'tw-non-literal' && emptySpans.has(siteKey(site))
    ).length;
    entries.push({
      file: rel(discoveredEntry.file),
      exportName: discoveredEntry.exportName,
      l1: {
        sourceValid: entrySourceValid,
        analysisComplete: entryAnalysisComplete,
      },
      l2a: frontendCounts(entryFrontendDiagnostics),
      l2b: firstBlocker,
      producerStatus: production?.status ?? 'threw',
      targets: sortObject(targets),
      closure: {
        prototypeFiles: prototypeClosureFiles.length,
        packagePrototypeFiles: packagePrototypeFiles.size,
        extraPrototypeFiles,
        unexplainedExtraPrototypeFiles,
        hostFiles: closure.files.filter((file) =>
          ['host-implementation', 'core-implementation'].includes(classifyResolved(file.path))
        ).length,
        complete: closure.complete,
      },
      silentSites: countBy(fileSites.map((site) => site.kind)),
      confirmedEmptyTwLowerings: confirmedTw,
    });
  }

  const resolutionList = [...resolutions.values()].sort((a, b) =>
    `${a.from}\0${a.specifier}\0${a.resolvedPath}`.localeCompare(
      `${b.from}\0${b.specifier}\0${b.resolvedPath}`
    )
  );
  const targetStates = Object.fromEntries(
    PROTO_TARGETS.map((target) => [
      target,
      countBy(entries.map((entry) => entry.targets[target]?.state ?? 'not-produced')),
    ])
  );
  const componentIRDiagnostics = {};
  const orderingDiagnostics = {};
  for (const entry of entries) {
    for (const result of Object.values(entry.targets)) {
      if (result.state === 'component-ir-diagnostic')
        componentIRDiagnostics[result.code] = (componentIRDiagnostics[result.code] ?? 0) + 1;
      if (result.state === 'ordering-diagnostic') {
        for (const [code, count] of Object.entries(result.codes))
          orderingDiagnostics[code] = (orderingDiagnostics[code] ?? 0) + count;
      }
    }
  }
  const protoRecords = silentRecords.filter((record) => record.file.endsWith('.proto.ts'));
  const result = {
    schemaVersion: 1,
    sourceTree,
    family,
    sourceFiles: {
      protoTs: protoFiles.length,
      allTs: familyFiles.length,
    },
    language: {
      protoTs: protoTsLanguage,
      allTs: allTsLanguage,
    },
    d2: {
      recorded: RECORDED_D2,
      measuredStaticExportedDefinePrototypeEntries: entries.length,
      definition:
        'Direct exported call sites in *.proto.ts whose resolved callee is the definePrototype symbol from the compiler authoring prelude; factory-created runtime exports are not expanded.',
    },
    d4: {
      targetProfiles: [...PROTO_TARGETS],
      targetStates,
      note: 'ProtoAnalysis.targets is target-blind; these states come from per-target middle/emitter execution.',
    },
    layers: {
      l1: {
        entries: countBy(
          entries.map((entry) => `${entry.l1.sourceValid}/${entry.l1.analysisComplete}`)
        ),
      },
      l2a: {
        entries: countBy(
          entries.flatMap((entry) =>
            Object.keys(entry.l2a).flatMap((key) => Array(entry.l2a[key]).fill(key))
          )
        ),
        sourceFiles: allTsLanguage.frontendPerOccurrence,
        sourceFilesProtoTs: protoTsLanguage.frontendPerOccurrence,
      },
      l2b: {
        firstBlocker: countBy(entries.map((entry) => entry.l2b?.key ?? 'none')),
        note: 'Fail-fast ordering artifact, not an effort estimate. Frontend source-invalid lists and producer single-issue catches are different exits.',
      },
      l2c: {
        componentIRDiagnostic: sortObject(componentIRDiagnostics),
        orderingDiagnostic: sortObject(orderingDiagnostics),
      },
    },
    silentMisLowering: {
      protoTs: summarizeSites(protoRecords),
      allTs: summarizeSites(silentRecords),
      confirmedEmptyTwLowerings: entries.reduce(
        (sum, entry) => sum + entry.confirmedEmptyTwLowerings,
        0
      ),
      excludedFromCoveredNumerator: entries.filter(
        (entry) => Object.keys(entry.silentSites).length > 0
      ).length,
    },
    assertions: {
      authoringIdentities,
      authoringResolutions,
      closure: {
        registeredHostFiles: [...hostClosureFiles].sort(),
        entriesBelowOnePrototypeFile: entries.filter((entry) => entry.closure.prototypeFiles < 1)
          .length,
        entriesWithUnexplainedExtraPrototypeFiles: entries.filter(
          (entry) => entry.closure.unexplainedExtraPrototypeFiles.length > 0
        ).length,
      },
      silentMisLowering: {
        pass:
          summarizeSites(protoRecords).total === protoRecords.length &&
          summarizeSites(silentRecords).total === silentRecords.length &&
          entries.filter((entry) => Object.keys(entry.silentSites).length > 0).length ===
            entries.filter(
              (entry) => Object.values(entry.silentSites).reduce((sum, count) => sum + count, 0) > 0
            ).length,
        protoTsSites: protoRecords.length,
        allTsSites: silentRecords.length,
        excludedEntries: entries.filter((entry) => Object.keys(entry.silentSites).length > 0)
          .length,
      },
    },
    resolutions: resolutionList,
    entries,
  };
  console.error(
    `${family}: measured ${entries.length} entries in ${Math.round(performance.now() - started)} ms`
  );
  return result;
}

function combineResults(results, ref) {
  const sumCounts = (maps) => {
    const out = {};
    for (const map of maps)
      for (const [key, value] of Object.entries(map)) out[key] = (out[key] ?? 0) + value;
    return sortObject(out);
  };
  const entries = results.flatMap((result) => result.entries);
  const allResolutions = new Map();
  for (const result of results)
    for (const record of result.resolutions) allResolutions.set(JSON.stringify(record), record);
  const resolutions = [...allResolutions.values()];
  const assertions = {
    authoring: {
      pass: results.every(
        (result) =>
          result.assertions.authoringIdentities.length > 0 &&
          result.assertions.authoringIdentities.every((identity) => identity.allDeclarationFiles)
      ),
      identities: results.reduce(
        (sum, result) => sum + result.assertions.authoringIdentities.length,
        0
      ),
      resolutionCount: results.reduce(
        (sum, result) => sum + result.assertions.authoringResolutions.length,
        0
      ),
    },
    authoredScope: {
      pass: results.every(
        (result) =>
          result.assertions.closure.entriesBelowOnePrototypeFile === 0 &&
          result.assertions.closure.entriesWithUnexplainedExtraPrototypeFiles === 0
      ),
      registeredHostFiles: [
        ...new Set(results.flatMap((result) => result.assertions.closure.registeredHostFiles)),
      ].sort(),
      entriesWithExtraPrototypeFiles: results.reduce(
        (sum, result) => sum + result.assertions.closure.entriesWithUnexplainedExtraPrototypeFiles,
        0
      ),
    },
    prototypeImplementations: {
      pass: resolutions
        .filter((record) => record.specifier.startsWith('@proto.ui/prototypes-'))
        .every(
          (record) =>
            record.resolvedPath?.endsWith('.ts') && !record.isDeclarationFile && !record.inDist
        ),
      resolutionCount: resolutions.filter((record) =>
        record.specifier.startsWith('@proto.ui/prototypes-')
      ).length,
    },
    silentMisLowering: {
      pass: results.every((result) => result.assertions.silentMisLowering.pass),
      excludedEntries: results.reduce(
        (sum, result) => sum + result.silentMisLowering.excludedFromCoveredNumerator,
        0
      ),
    },
  };
  assertions.authoring.pass &&=
    assertions.authoring.resolutionCount > 0 &&
    results.every((result) =>
      result.assertions.authoringResolutions.every(
        (record) =>
          record.resolvedPath === 'packages/compiler/prelude/authoring.d.ts' &&
          record.isDeclarationFile &&
          !record.inDist
      )
    );
  const silentEntries = entries.filter((entry) => Object.keys(entry.silentSites).length > 0).length;
  const fullyEmittedEntries = entries.filter((entry) =>
    PROTO_TARGETS.every((target) => entry.targets[target]?.state === 'emit-ok')
  ).length;
  return {
    schemaVersion: 1,
    ref,
    sourceTree: results[0]?.sourceTree,
    generator: 'scripts/coverage/prototype-compiler-coverage.mjs',
    definitions: {
      d1: '*.proto.ts and all *.ts are separate scopes; all *.ts includes *.proto.ts and the two counts are never added.',
      d2: `The gap-map value ${RECORDED_D2} is recorded, not validated. The measured value counts direct exported calls whose resolved callee is the definePrototype symbol from the compiler authoring prelude.`,
      d3: 'Diagnostic vocabulary cardinalities are not denominators.',
      d4: 'One result per discovered entry and target; ProtoAnalysis.targets is target-blind and is not authoritative.',
      l2a: 'frontend/* capabilityKey occurrences plus PUI_TYPESCRIPT_<n>, bucketed as frontend/typescript-<n>; these are retained because prelude under-declaration lands here.',
      l2b: 'First producer/frontend blocker is a fail-fast ordering artifact, not workload.',
      l2c: 'ComponentIRDiagnostic.code and OrderingDiagnostic.code are separate sources.',
    },
    d1: {
      protoTs: results.reduce((sum, result) => sum + result.sourceFiles.protoTs, 0),
      allTs: results.reduce((sum, result) => sum + result.sourceFiles.allTs, 0),
      byFamily: sortObject(
        Object.fromEntries(results.map((result) => [result.family, result.sourceFiles]))
      ),
    },
    d2: {
      recorded: RECORDED_D2,
      measuredStaticExportedDefinePrototypeEntries: entries.length,
      byFamily: sortObject(
        Object.fromEntries(results.map((result) => [result.family, result.entries.length]))
      ),
    },
    d3: vocabulary(),
    d4: {
      targets: [...PROTO_TARGETS],
      entries: entries.length,
      byTarget: sortObject(
        Object.fromEntries(
          PROTO_TARGETS.map((target) => [
            target,
            countBy(entries.map((entry) => entry.targets[target]?.state ?? 'not-produced')),
          ])
        )
      ),
    },
    layers: {
      l1: {
        entries: countBy(
          entries.map((entry) => `${entry.l1.sourceValid}/${entry.l1.analysisComplete}`)
        ),
      },
      l2a: {
        entries: sumCounts(results.map((result) => result.layers.l2a.entries)),
        sourceFiles: sumCounts(results.map((result) => result.layers.l2a.sourceFiles)),
        sourceFilesProtoTs: sumCounts(
          results.map((result) => result.layers.l2a.sourceFilesProtoTs)
        ),
      },
      l2b: { firstBlocker: sumCounts(results.map((result) => result.layers.l2b.firstBlocker)) },
      l2c: {
        componentIRDiagnostic: sumCounts(
          results.map((result) => result.layers.l2c.componentIRDiagnostic)
        ),
        orderingDiagnostic: sumCounts(
          results.map((result) => result.layers.l2c.orderingDiagnostic)
        ),
      },
    },
    silentMisLowering: {
      protoTs: {
        counts: sumCounts(results.map((result) => result.silentMisLowering.protoTs.counts)),
        total: results.reduce((sum, result) => sum + result.silentMisLowering.protoTs.total, 0),
        files: results.reduce((sum, result) => sum + result.silentMisLowering.protoTs.files, 0),
      },
      allTs: {
        counts: sumCounts(results.map((result) => result.silentMisLowering.allTs.counts)),
        total: results.reduce((sum, result) => sum + result.silentMisLowering.allTs.total, 0),
        files: results.reduce((sum, result) => sum + result.silentMisLowering.allTs.files, 0),
      },
      confirmedEmptyTwLowerings: results.reduce(
        (sum, result) => sum + result.silentMisLowering.confirmedEmptyTwLowerings,
        0
      ),
      excludedEntries: silentEntries,
    },
    coverageNumerator: {
      eligibleEntries: entries.length,
      fullyEmittedEntries,
      silentExcludedEntries: silentEntries,
      coveredEntries:
        fullyEmittedEntries -
        entries.filter(
          (entry) =>
            Object.keys(entry.silentSites).length > 0 &&
            PROTO_TARGETS.every((target) => entry.targets[target]?.state === 'emit-ok')
        ).length,
      rule: 'An entry with any detected silent-mislowering site is excluded from the covered numerator.',
    },
    assertions,
    families: results.map((result) => ({
      family: result.family,
      sourceFiles: result.sourceFiles,
      entries: result.entries.length,
    })),
  };
}

function stableJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function familyParts(result, ref) {
  const { entries, resolutions, assertions, ...metadata } = result;
  const authoringResolutions = assertions.authoringResolutions;
  const registeredHostFiles = assertions.closure.registeredHostFiles;
  const partMetadata = {
    ...metadata,
    assertions: {
      ...assertions,
      authoring: {
        ...assertions.authoring,
        resolutionCount: authoringResolutions.length,
        resolutionsRecordedInParts: true,
      },
      closure: {
        ...assertions.closure,
        registeredHostFileCount: registeredHostFiles.length,
        hostFilesRecordedInParts: true,
      },
    },
  };
  delete partMetadata.assertions.authoringResolutions;
  delete partMetadata.assertions.closure.registeredHostFiles;

  const emptyPart = () => ({
    ...partMetadata,
    ref,
    part: 1,
    parts: 1,
    entries: [],
    resolutions: [],
    authoringResolutions: [],
    registeredHostFiles: [],
  });
  const values = [emptyPart()];
  const append = (key, item) => {
    let current = values[values.length - 1];
    current[key].push(item);
    if (Buffer.byteLength(stableJson(current)) <= MAX_JSON_BYTES) return;
    current[key].pop();
    if (!current[key].length) {
      current = emptyPart();
      values.push(current);
      current[key].push(item);
    }
    if (Buffer.byteLength(stableJson(current)) > MAX_JSON_BYTES)
      throw new Error(`A single ${key} item exceeds ${MAX_JSON_BYTES} bytes`);
  };
  for (const item of entries) append('entries', item);
  for (const item of resolutions) append('resolutions', item);
  for (const item of authoringResolutions) append('authoringResolutions', item);
  for (const item of registeredHostFiles) append('registeredHostFiles', item);

  return values.map((value, index) => {
    value.part = index + 1;
    value.parts = values.length;
    const file =
      index === 0
        ? `baseline-${result.family}.json`
        : `baseline-${result.family}-part-${String(index + 1).padStart(2, '0')}.json`;
    const text = stableJson(value);
    if (Buffer.byteLength(text) > MAX_JSON_BYTES)
      throw new Error(`${file} exceeds ${MAX_JSON_BYTES} bytes`);
    return {
      file,
      text,
      entries: value.entries.length,
      resolutions: value.resolutions.length,
      authoringResolutions: value.authoringResolutions.length,
      registeredHostFiles: value.registeredHostFiles.length,
    };
  });
}

function baselineFiles(results, ref) {
  const index = combineResults(results, ref);
  const files = new Map();
  const families = [];
  for (const result of [...results].sort((a, b) => a.family.localeCompare(b.family))) {
    const parts = familyParts(result, ref);
    const records = [];
    for (const part of parts) {
      files.set(part.file, part.text);
      records.push({
        file: part.file,
        sha256: sha256(part.text),
        bytes: Buffer.byteLength(part.text),
        entries: part.entries,
        resolutions: part.resolutions,
        authoringResolutions: part.authoringResolutions,
        registeredHostFiles: part.registeredHostFiles,
      });
    }
    families.push({ family: result.family, parts: records });
  }
  const indexValue = { ...index, families };
  const indexText = stableJson(indexValue);
  if (Buffer.byteLength(indexText) > MAX_JSON_BYTES)
    throw new Error('baseline.json exceeds 200 KiB');
  files.set('baseline.json', indexText);
  return { index: indexValue, files };
}

function loadCache(family, sourceTree) {
  if (options.noCache) return undefined;
  const file = path.join(CACHE_DIR, `${family}.json`);
  if (!existsSync(file)) return undefined;
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    return value.sourceTree === sourceTree ? value : undefined;
  } catch {
    return undefined;
  }
}

function saveCache(result) {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(path.join(CACHE_DIR, `${result.family}.json`), JSON.stringify(result));
}

function printSummary(index) {
  console.log(
    JSON.stringify(
      {
        ref: index.ref,
        sourceTree: index.sourceTree,
        d1: index.d1,
        d2: index.d2,
        d4: index.d4,
        layers: index.layers,
        silentMisLowering: index.silentMisLowering,
        coverageNumerator: index.coverageNumerator,
        assertions: baseline.index.assertions,
        measuredElapsedMs: Math.round(performance.now() - runStarted),
      },
      null,
      2
    )
  );
}

const runStarted = performance.now();
const sourceTree = sourceTreeHash();
const compilerOptions = readCompilerOptions();
const allFiles = listSourceFiles();
const families = [...new Set(allFiles.map(familyOf))].sort();
const selectedFamilies = options.family.length ? [...new Set(options.family)].sort() : families;
for (const family of selectedFamilies)
  if (!families.includes(family))
    throw new Error(`Unknown family ${family}; expected one of ${families.join(', ')}`);

let existingIndex;
if (options.check) {
  if (!existsSync(BASELINE_INDEX))
    throw new Error('baseline.json is missing; run --write-baseline first.');
  existingIndex = JSON.parse(readFileSync(BASELINE_INDEX, 'utf8'));
  if (existingIndex.sourceTree !== sourceTree) {
    console.error(
      'Baseline source tree does not match the current compiler/prototypes/script/config tree.'
    );
    process.exit(1);
  }
}

const results = [];
for (const family of selectedFamilies) {
  const familyStarted = performance.now();
  const cached = options.check ? undefined : loadCache(family, sourceTree);
  const result = cached ?? analyzeFamily(family, allFiles, compilerOptions, sourceTree);
  if (!cached) saveCache(result);
  results.push(result);
  console.error(
    `${family}: ${result.sourceFiles.protoTs} *.proto.ts, ${result.sourceFiles.allTs} *.ts, ${result.entries.length} entries, ${Math.round(performance.now() - familyStarted)} ms${cached ? ' (cache)' : ''}`
  );
}

const outputRef = options.check ? existingIndex.ref : currentRef;
const baseline = options.family.length
  ? { index: combineResults(results, currentRef) }
  : baselineFiles(results, outputRef);
const assertionsPass = Object.values(baseline.index.assertions).every(
  (assertion) => assertion.pass
);
if (options.write) {
  mkdirSync(BASELINE_DIR, { recursive: true });
  for (const result of results) {
    for (const file of readdirSync(BASELINE_DIR)) {
      if (
        file.startsWith(`baseline-${result.family}.json`) ||
        file.startsWith(`baseline-${result.family}-part-`)
      )
        rmSync(path.join(BASELINE_DIR, file));
    }
  }
  for (const [file, text] of baseline.files) writeFileSync(path.join(BASELINE_DIR, file), text);
  console.error(`Wrote ${baseline.files.size} baseline files.`);
} else if (options.check) {
  let identical = true;
  for (const [file, text] of baseline.files) {
    const target = path.join(BASELINE_DIR, file);
    if (!existsSync(target) || readFileSync(target, 'utf8') !== text) {
      console.error(`Baseline mismatch: ${file}`);
      identical = false;
    }
  }
  if (currentRef !== existingIndex.ref) {
    console.error(
      `Ref differs (${existingIndex.ref.slice(0, 12)} -> ${currentRef.slice(0, 12)}), but the measured source tree is unchanged.`
    );
  }
  if (!identical) process.exitCode = 1;
  else console.error('Baseline is byte-identical.');
}

printSummary(baseline.index);
for (const [name, assertion] of Object.entries(baseline.index.assertions)) {
  console.error(`Assertion ${name}: ${assertion.pass ? 'PASS' : 'FAIL'}`);
}
if (!assertionsPass) {
  console.error('One or more anti-false-positive assertions failed.');
  process.exitCode = 1;
}
