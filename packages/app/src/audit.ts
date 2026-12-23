import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { OUTPUT_EXTENSIONS, type SharedModule } from './compile.ts';
import type { Project, Unit } from './project.ts';

const compilerRequire = createRequire(import.meta.resolve('@proto.ui/compiler/frontend'));
const ts: typeof import('typescript') = compilerRequire('typescript');

export interface UnitAudit {
  generatedBytes: number;
  minifiedBundleBytes: number | null;
  supportImports: Record<string, string[]>;
  dispatchAction: 'retained' | 'eliminated' | null;
  boundExterns: Record<string, NonNullable<Project['bindings'][Unit['target']]>[string]>;
  bundleError?: string;
}

function supportImports(source: string): Record<string, string[]> {
  const file = ts.createSourceFile('component.ts', source, ts.ScriptTarget.Latest);
  const imports: Record<string, string[]> = {};
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    const module = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    if (
      !module.startsWith('@proto.ui/compiler/support/') ||
      clause?.isTypeOnly ||
      !bindings ||
      !ts.isNamedImports(bindings)
    )
      continue;
    const names = bindings.elements
      .filter((item) => !item.isTypeOnly)
      .map((item) => (item.propertyName ?? item.name).text);
    if (names.length) (imports[module] ??= []).push(...names);
  }
  return imports;
}

export async function auditUnit(
  project: Project,
  unit: Unit,
  text: string,
  reached: string[],
  shared: readonly SharedModule[] = []
): Promise<UnitAudit> {
  const bindings = project.bindings[unit.target];
  const audit: UnitAudit = {
    generatedBytes: Buffer.byteLength(text),
    minifiedBundleBytes: null,
    supportImports: {},
    dispatchAction: null,
    boundExterns: Object.fromEntries(
      reached.flatMap((name) =>
        bindings && Object.hasOwn(bindings, name) ? [[name, bindings[name]!]] : []
      )
    ),
  };
  if (OUTPUT_EXTENSIONS[unit.target] !== 'ts') return audit;
  audit.supportImports = supportImports(text);
  audit.dispatchAction = Object.values(audit.supportImports).some((names) =>
    names.includes('dispatchAction')
  )
    ? 'retained'
    : 'eliminated';
  const modules = Object.values(audit.boundExterns).flatMap((binding) =>
    binding && 'module' in binding ? [binding.module] : []
  );
  try {
    const { build }: typeof import('esbuild') = compilerRequire('esbuild');
    let resolveDir = project.outDir;
    while (resolveDir !== project.root && !existsSync(resolveDir))
      resolveDir = path.dirname(resolveDir);
    const bundle = await build({
      stdin: { contents: text, loader: 'ts', sourcefile: 'component.ts', resolveDir },
      absWorkingDir: resolveDir,
      bundle: true,
      minify: true,
      format: 'esm',
      target: 'es2022',
      write: false,
      logLevel: 'silent',
      external: ['react', 'react-dom', 'vue', ...modules],
      // The files on disk may be missing or older than what this unit imports.
      plugins: [
        {
          name: 'shared-declarations',
          setup({ onResolve, onLoad }) {
            const texts = new Map(shared.map(({ specifier, text }) => [specifier, text]));
            onResolve({ filter: /^\.\// }, ({ path: specifier }) =>
              texts.has(specifier) ? { path: specifier, namespace: 'shared' } : undefined
            );
            onLoad({ filter: /./, namespace: 'shared' }, ({ path: specifier }) => ({
              contents: texts.get(specifier)!,
              loader: 'ts',
              resolveDir,
            }));
          },
        },
      ],
    });
    audit.minifiedBundleBytes = bundle.outputFiles[0]!.contents.byteLength;
  } catch (error) {
    audit.bundleError = error instanceof Error ? error.message : String(error);
  }
  return audit;
}
