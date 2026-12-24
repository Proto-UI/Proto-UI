// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { renderShadowStyleDelivery } from '../src/services/shadow-style-delivery';
import {
  PROTO_SHADOW_STYLE_ARTIFACT_KIND,
  PROTO_SHADOW_STYLE_ARTIFACT_VERSION,
  PROTO_SHADOW_STYLE_ENVIRONMENT,
  renderProtoShadowSplitStyleArtifact,
  renderProtoStyleTokenCss,
} from '../src/services/proto-style-css';
import { SHADCN_STYLE_TOKENS } from '../src/generated/shadcn-style-tokens';
import { BRUTALIST_STYLE_TOKENS } from '../src/generated/brutalist-style-tokens';
import { run } from '../src/index';

const require = createRequire(import.meta.url);
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(
  tokens = ['inline-flex', 'p-2', 'w-full', 'dark:p-4', 'bg-primary'],
  raw = false
) {
  const dir = await mkdtemp(path.join(tmpdir(), 'pui-shadow-delivery-'));
  directories.push(dir);
  await Promise.all([
    writeFile(path.join(dir, 'package.json'), '{"type":"module"}'),
    writeFile(
      path.join(dir, 'source.ts'),
      `const styles = tw(${tokens.map((token) => JSON.stringify(token)).join(',')});`
    ),
  ]);
  if (raw) {
    // Raw serialization must retain even whitespace-bearing data. The source scanner
    // intentionally splits that whitespace, so it cannot prove this lower-layer guarantee.
    const output = renderShadowStyleDelivery(tokens, 'protoShadowStyleArtifact');
    await Promise.all([
      writeFile(path.join(dir, 'shadow.js'), output.shadowModule),
      writeFile(path.join(dir, 'shadow.d.ts'), output.shadowDeclaration),
      writeFile(path.join(dir, 'tokens.css'), output.documentCss),
    ]);
  } else {
    await run([
      'tokens',
      '--input',
      dir,
      '--out',
      path.join(dir, 'tokens.css'),
      '--shadow-out',
      path.join(dir, 'shadow.js'),
    ]);
  }
  const delivery = {
    documentCss: await readFile(path.join(dir, 'tokens.css'), 'utf8'),
    shadowModule: await readFile(path.join(dir, 'shadow.js'), 'utf8'),
    shadowDeclaration: await readFile(path.join(dir, 'shadow.d.ts'), 'utf8'),
  };
  return { dir, delivery };
}

describe('same-closure Shadow ESM serialization and command-generated consumers', () => {
  it.each([
    ['shadcn', SHADCN_STYLE_TOKENS],
    ['brutalist', BRUTALIST_STYLE_TOKENS],
  ] as const)(
    'generates deterministic document/Shadow companions for the complete %s preset closure',
    (_name, tokens) => {
      const output = renderShadowStyleDelivery(tokens, 'pilotArtifact');
      expect(output).toEqual(renderShadowStyleDelivery([...tokens], 'pilotArtifact'));
      expect(output.documentCss).toBe(renderProtoStyleTokenCss(tokens));
      expect(output.shadowModule).not.toContain('import ');
      expect(Object.isFrozen(output)).toBe(true);
    }
  );

  it('imports in plain Node JS without DOM and preserves hostile string contents as inert data', async () => {
    const tokens = ['p-2', 'extension-</script>\u2028\u2029"`\\${globalThis.injected=true}'];
    const { dir, delivery } = await fixture(tokens, true);
    const entry = path.join(dir, 'consumer.mjs');
    await writeFile(
      entry,
      `import { protoShadowStyleArtifact as pilotArtifact } from './shadow.js';
      if (typeof document !== 'undefined' || globalThis.injected) throw new Error('side effect');
      if (!Object.isFrozen(pilotArtifact)) throw new Error('not frozen');
      console.log(JSON.stringify(pilotArtifact));`
    );
    const result = JSON.parse(execFileSync(process.execPath, [entry], { encoding: 'utf8' }));
    expect(result).toEqual(renderProtoShadowSplitStyleArtifact(tokens));
    expect(delivery.shadowModule).not.toContain('</script>');
    expect(delivery.shadowModule).not.toContain('\u2028');
  });

  it('resolves JS companion declarations under both NodeNext and Bundler without a CLI dependency', async () => {
    const { dir } = await fixture();
    const entry = path.join(dir, 'consumer.ts');
    await writeFile(
      entry,
      `import { protoShadowStyleArtifact as pilotArtifact } from './shadow.js';
      const version: 1 = pilotArtifact.version;
      const kind: 'proto-ui.shadow-style' = pilotArtifact.kind;
      const environment: 'host-color-scheme-v1' = pilotArtifact.environment;
      const css: string = pilotArtifact.cssText;
      // @ts-expect-error immutable artifact
      pilotArtifact.cssText = 'changed';
      // @ts-expect-error unknown artifact field
      pilotArtifact.nonce;`
    );
    const tsc = require.resolve('typescript/bin/tsc');
    for (const [module, resolution] of [
      ['NodeNext', 'NodeNext'],
      ['ESNext', 'Bundler'],
    ]) {
      execFileSync(
        process.execPath,
        [
          tsc,
          '--noEmit',
          '--strict',
          '--skipLibCheck',
          '--target',
          'ES2022',
          '--module',
          module,
          '--moduleResolution',
          resolution,
          entry,
        ],
        { encoding: 'utf8' }
      );
    }
  });

  it('builds browser and SSR Vite consumers, retaining one shared immutable module', async () => {
    const { dir } = await fixture();
    const entry = path.join(dir, 'consumer.js');
    await writeFile(
      path.join(dir, 'second.js'),
      `export { protoShadowStyleArtifact as pilotArtifact } from './shadow.js';`
    );
    await writeFile(
      entry,
      `import { protoShadowStyleArtifact as pilotArtifact } from './shadow.js';
      import { pilotArtifact as second } from './second.js';
      if (pilotArtifact !== second || !Object.isFrozen(pilotArtifact)) throw new Error('identity');
      export const artifact = pilotArtifact;`
    );
    // Reuse the Vite already installed for Vitest; this adds no dependency.
    const vitePackage = createRequire(require.resolve('vitest/package.json')).resolve(
      'vite/package.json'
    );
    const vitePath = path.resolve(
      path.dirname(vitePackage),
      require(vitePackage).exports['.'].import.default
    );
    const { build } = await import(pathToFileURL(vitePath).href);
    for (const ssr of [false, true]) {
      const outDir = path.join(dir, ssr ? 'ssr' : 'browser');
      await build({
        configFile: false,
        root: dir,
        logLevel: 'silent',
        build: {
          outDir,
          minify: false,
          ssr: ssr ? entry : false,
          lib: ssr ? undefined : { entry, formats: ['es'], fileName: () => 'consumer.js' },
        },
      });
      const output = path.join(outDir, 'consumer.js');
      const text = await readFile(output, 'utf8');
      expect(text).not.toMatch(/\bfrom\s+['"]@proto\.ui\/cli/);
      expect(text).not.toContain('renderProtoShadow');
      expect(text.match(/Object\.freeze\(/g)).toHaveLength(1);
      const probe = `import {artifact} from ${JSON.stringify(pathToFileURL(output).href)}; console.log(JSON.stringify(artifact));`;
      const value = JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8' })
      );
      expect(value.version).toBe(1);
      expect(value.cssText).toContain('data-pui-split-root-style');
    }
  });

  it('rejects invalid output names and unsupported recipes before producing a delivery', () => {
    expect(() => renderShadowStyleDelivery([], 'default')).toThrow(/identifier/);
    expect(() => renderShadowStyleDelivery([], 'x;alert(1)')).toThrow(/identifier/);
    expect(() => renderShadowStyleDelivery([], '')).toThrow(/identifier/);
    expect(() => renderShadowStyleDelivery([], '1invalid')).toThrow(/identifier/);
    expect(() => renderShadowStyleDelivery(['p-[10%]'], 'pilotArtifact')).toThrow(
      /verified length recipe/
    );
  });

  it('emits AST-structured companions that execute frozen and type-check with skipLibCheck false', async () => {
    const exportName = 'customShadowArtifact_$1';
    const tokens = ['p-2', 'flex', 'extension-</script>\u2028\u2029${globalThis.injected=true}'];
    const usage = { rootTokens: ['p-2', 'flex'], templateTokens: ['flex'] };
    const expectedArtifact = renderProtoShadowSplitStyleArtifact(tokens, usage);
    const delivery = renderShadowStyleDelivery(tokens, exportName, usage);

    const moduleAst = ts.createSourceFile(
      'shadow.js',
      delivery.shadowModule,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.JS
    );
    expect(
      (moduleAst as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? []
    ).toEqual([]);
    expect(
      delivery.shadowModule.startsWith(
        '// Generated by Proto UI. Do not edit; no DOM or runtime renderer dependency.\n'
      )
    ).toBe(true);
    expect(moduleAst.statements).toHaveLength(2);

    const moduleStatement = moduleAst.statements[0]!;
    if (!ts.isVariableStatement(moduleStatement)) {
      throw new Error('expected const artifact statement in shadowModule');
    }
    expect(moduleStatement.modifiers).toBeUndefined();
    expect(moduleStatement.declarationList.flags & ts.NodeFlags.Const).not.toBe(0);
    expect(moduleStatement.declarationList.declarations).toHaveLength(1);
    const declaration = moduleStatement.declarationList.declarations[0]!;
    expect(ts.isIdentifier(declaration.name) && declaration.name.text).toBe('artifact');
    const initializer = declaration.initializer!;
    if (!ts.isCallExpression(initializer)) {
      throw new Error('expected Object.freeze call');
    }
    expect(initializer.arguments).toHaveLength(1);
    expect(initializer.expression.getText(moduleAst)).toBe('Object.freeze');
    const objectLiteral = initializer.arguments[0]!;
    if (!ts.isObjectLiteralExpression(objectLiteral)) {
      throw new Error('expected object literal artifact argument');
    }
    const properties = new Map<string, ts.Expression>();
    for (const property of objectLiteral.properties) {
      if (!ts.isPropertyAssignment(property)) {
        throw new Error('expected data property assignment');
      }
      const name = property.name;
      if (!ts.isStringLiteral(name) && !ts.isIdentifier(name)) {
        throw new Error('unexpected property key');
      }
      properties.set(name.text, property.initializer);
    }
    expect([...properties.keys()]).toEqual(['kind', 'version', 'environment', 'cssText']);
    const stringValue = (node: ts.Expression | undefined) => {
      if (!node || !ts.isStringLiteral(node)) throw new Error('expected string literal');
      return node.text;
    };
    expect(stringValue(properties.get('kind'))).toBe(PROTO_SHADOW_STYLE_ARTIFACT_KIND);
    expect(stringValue(properties.get('environment'))).toBe(PROTO_SHADOW_STYLE_ENVIRONMENT);
    expect(stringValue(properties.get('cssText'))).toBe(expectedArtifact.cssText);
    const versionNode = properties.get('version');
    expect(versionNode && ts.isNumericLiteral(versionNode) && Number(versionNode.text)).toBe(
      PROTO_SHADOW_STYLE_ARTIFACT_VERSION
    );
    expect(delivery.shadowModule).not.toContain('<');
    expect(delivery.shadowModule).not.toContain('\u2028');
    expect(delivery.shadowModule).not.toContain('\u2029');

    const expectNamedArtifactExport = (
      statement: ts.Statement | undefined,
      source: ts.SourceFile
    ) => {
      if (!statement || !ts.isExportDeclaration(statement)) {
        throw new Error('expected named export declaration');
      }
      expect(statement.moduleSpecifier).toBeUndefined();
      expect(statement.isTypeOnly).toBe(false);
      const clause = statement.exportClause;
      if (!clause || !ts.isNamedExports(clause)) {
        throw new Error('expected named export bindings');
      }
      expect(clause.elements).toHaveLength(1);
      const specifier = clause.elements[0]!;
      expect(specifier.propertyName?.getText(source)).toBe('artifact');
      expect(specifier.name.text).toBe(exportName);
    };
    expectNamedArtifactExport(moduleAst.statements[1], moduleAst);

    const declarationAst = ts.createSourceFile(
      'shadow.d.ts',
      delivery.shadowDeclaration,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS
    );
    expect(
      (declarationAst as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? []
    ).toEqual([]);
    expect(
      delivery.shadowDeclaration.startsWith(
        '// Generated by Proto UI. Regenerate with the JavaScript companion.\n'
      )
    ).toBe(true);
    expect(declarationAst.statements).toHaveLength(2);
    const declarationStatement = declarationAst.statements[0]!;
    if (!ts.isVariableStatement(declarationStatement)) {
      throw new Error('expected declare const artifact statement in shadowDeclaration');
    }
    expect(
      declarationStatement.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
    ).toBe(true);
    const typeDeclaration = declarationStatement.declarationList.declarations[0]!;
    const declaredType = typeDeclaration.type!;
    if (
      !ts.isTypeReferenceNode(declaredType) ||
      declaredType.typeName.getText(declarationAst) !== 'Readonly'
    ) {
      throw new Error('expected Readonly<...> type reference');
    }
    const typeArgument = declaredType.typeArguments?.[0];
    if (!typeArgument || !ts.isTypeLiteralNode(typeArgument)) {
      throw new Error('expected Readonly type literal argument');
    }
    expect(typeArgument.members).toHaveLength(4);
    const memberTypes = new Map<string, ts.TypeNode>();
    for (const member of typeArgument.members) {
      if (!ts.isPropertySignature(member) || !ts.isIdentifier(member.name) || !member.type) {
        throw new Error('expected named property signature');
      }
      memberTypes.set(member.name.text, member.type);
    }
    expect([...memberTypes.keys()]).toEqual(['kind', 'version', 'environment', 'cssText']);
    expect(memberTypes.get('kind')?.getText(declarationAst)).toBe(
      JSON.stringify(PROTO_SHADOW_STYLE_ARTIFACT_KIND)
    );
    expect(memberTypes.get('version')?.getText(declarationAst)).toBe(
      String(PROTO_SHADOW_STYLE_ARTIFACT_VERSION)
    );
    expect(memberTypes.get('environment')?.getText(declarationAst)).toBe(
      JSON.stringify(PROTO_SHADOW_STYLE_ENVIRONMENT)
    );
    expect(memberTypes.get('cssText')?.kind).toBe(ts.SyntaxKind.StringKeyword);
    expectNamedArtifactExport(declarationAst.statements[1], declarationAst);

    const dir = await mkdtemp(path.join(tmpdir(), 'pui-shadow-ast-'));
    directories.push(dir);
    await writeFile(path.join(dir, 'package.json'), '{"type":"module"}');
    await Promise.all([
      writeFile(path.join(dir, 'shadow.js'), delivery.shadowModule),
      writeFile(path.join(dir, 'shadow.d.ts'), delivery.shadowDeclaration),
    ]);
    const consumerMjs = path.join(dir, 'consumer.mjs');
    await writeFile(
      consumerMjs,
      `import { ${exportName} as artifact } from './shadow.js';
        if (typeof document !== 'undefined' || globalThis.injected) throw new Error('side effect');
        if (!Object.isFrozen(artifact)) throw new Error('not frozen');
        process.stdout.write(JSON.stringify(artifact));`
    );
    const executed = JSON.parse(
      execFileSync(process.execPath, [consumerMjs], { encoding: 'utf8' })
    );
    expect(executed).toEqual(expectedArtifact);

    const consumerTs = path.join(dir, 'consumer.ts');
    await writeFile(
      consumerTs,
      `import { ${exportName} as artifact } from './shadow.js';
        const version: ${PROTO_SHADOW_STYLE_ARTIFACT_VERSION} = artifact.version;
        const kind: ${JSON.stringify(PROTO_SHADOW_STYLE_ARTIFACT_KIND)} = artifact.kind;
        const environment: ${JSON.stringify(PROTO_SHADOW_STYLE_ENVIRONMENT)} = artifact.environment;
        const cssText: string = artifact.cssText;
        // @ts-expect-error immutable artifact
        artifact.cssText = 'changed';
        // @ts-expect-error unknown artifact field
        artifact.extra;
        export { version, kind, environment, cssText };`
    );
    const compilerOptions: ts.CompilerOptions = {
      noEmit: true,
      strict: true,
      skipLibCheck: false,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    };
    const program = ts.createProgram({
      rootNames: [consumerTs, path.join(dir, 'shadow.d.ts')],
      options: compilerOptions,
    });
    expect(
      ts
        .getPreEmitDiagnostics(program)
        .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
    ).toEqual([]);

    const invalidTs = path.join(dir, 'invalid-consumer.ts');
    await writeFile(
      invalidTs,
      `import { ${exportName} as artifact } from './shadow.js';\nconst bad: 2 = artifact.version;\nexport { bad };\n`
    );
    const invalidProgram = ts.createProgram({
      rootNames: [invalidTs],
      options: compilerOptions,
    });
    expect(ts.getPreEmitDiagnostics(invalidProgram).length).toBeGreaterThan(0);
  }, 30_000);
});
