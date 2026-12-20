import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const toTsPath = (file) => file.replaceAll('\\', '/');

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
    return files.has(key)
      ? ts.createSourceFile(name, files.get(key), args[0], true)
      : getSourceFile(name, ...args);
  };
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([...files.keys()], options, host));
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
    `${target} native modules typecheck against the installed framework`
  );
}
