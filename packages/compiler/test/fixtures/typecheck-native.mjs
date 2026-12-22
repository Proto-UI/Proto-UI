import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const toTsPath = (file) => file.replaceAll('\\', '/');
// Installed declaration files do not change while a test process runs: parse each once,
// and check a program's set of them once.
const installedSources = new Map();
const checkedInstallations = new Set();

/** Global code can change what an installed declaration file means. */
const reachesInstallation = (file) =>
  !ts.isExternalModule(file) ||
  file.statements.some(
    (statement) =>
      ts.isModuleDeclaration(statement) &&
      (ts.isStringLiteral(statement.name) || statement.flags & ts.NodeFlags.GlobalAugmentation)
  );

/** `ts.getPreEmitDiagnostics`, without checking an unchanged installation again. */
function preEmitDiagnostics(program, target, isGenerated) {
  const sources = program.getSourceFiles();
  const installed = new Set(
    sources.filter((file) => file.isDeclarationFile && !isGenerated(toTsPath(file.fileName)))
  );
  const installation = sources.some((file) => !installed.has(file) && reachesInstallation(file))
    ? undefined
    : [target, ...[...installed].map((file) => file.fileName)].join('\n');
  const checked = checkedInstallations.has(installation);
  const diagnostics = [
    ...program.getConfigFileParsingDiagnostics(),
    ...program.getOptionsDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...sources
      .filter((file) => !checked || !installed.has(file))
      .flatMap((file) => program.getSemanticDiagnostics(file)),
  ];
  if (installation && !diagnostics.some((d) => !d.file || installed.has(d.file)))
    checkedInstallations.add(installation);
  return ts.sortAndDeduplicateDiagnostics(diagnostics);
}

/** Check the generated modules and consumer expressions against the installed SDK. */
export function typecheckNativeModule(generated, target, declarations = {}) {
  const files = new Map(
    [generated]
      .flat()
      .map((source, i) => [
        toTsPath(fileURLToPath(new URL(`../native-${target}-${i}.generated.ts`, import.meta.url))),
        source,
      ])
  );
  for (const [module, source] of Object.entries(declarations))
    files.set(toTsPath(fileURLToPath(new URL(`../${module}.d.ts`, import.meta.url))), source);
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    ...(target === 'vue2' && {
      paths: { vue: [toTsPath(require.resolve('vue2/types/index.d.ts'))] },
    }),
  };
  const host = ts.createCompilerHost(options),
    getSourceFile = host.getSourceFile,
    fileExists = host.fileExists;
  host.fileExists = (name) => files.has(toTsPath(name)) || fileExists(name);
  host.getSourceFile = (name, ...args) => {
    const key = toTsPath(name);
    if (files.has(key)) return ts.createSourceFile(name, files.get(key), args[0], true);
    if (!ts.isDeclarationFileName(name)) return getSourceFile(name, ...args);
    const installed = `${target}\n${key}\n${JSON.stringify(args[0])}`;
    if (!installedSources.has(installed))
      installedSources.set(installed, getSourceFile(name, ...args));
    return installedSources.get(installed);
  };
  const diagnostics = preEmitDiagnostics(
    ts.createProgram([...files.keys()], options, host),
    target,
    (name) => files.has(name)
  );
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
    `${target} native modules typecheck against the installed framework`
  );
}
