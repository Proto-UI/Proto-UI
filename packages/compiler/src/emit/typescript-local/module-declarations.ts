/** Module-level names, data helpers, context/anatomy declarations, and shared module emission. */
import ts from 'typescript';
import type { AnatomyFamilyIR, ComponentIR, ContextKeyIR, ValueType } from '../../ir.ts';
import { sharedDeclaration } from '../../shared-declarations.ts';
import { ImportBag, NameAllocator } from '../names.ts';
import {
  factory as f,
  identifier as id,
  readonlyArray,
  readonlyField,
  sourceFile,
  textType,
} from '../typescript-ast.ts';
import {
  allocDataUsage,
  lowerDataDeclarations,
  lowerEquality,
  moduleValueReader,
  tsTypeNode,
  type DataContext,
} from '../typescript-data.ts';
import { tsParam as param } from '../typescript-flow.ts';
import type { ContextValue, DeclarationBinding, ModuleAnatomyFamily } from './types.ts';

export function moduleNames(reserved: readonly string[] = []): NameAllocator {
  const names = new NameAllocator();
  for (const name of [
    'Object',
    'Symbol',
    'Number',
    'String',
    'Boolean',
    'Array',
    'Map',
    'BigUint64Array',
    'Float64Array',
    'undefined',
    'ReturnType',
    'AbortSignal',
    'performance',
    'HTMLElement',
    ...reserved,
  ])
    names.take(name);
  return names;
}

export function moduleData(
  ir: Pick<ComponentIR, 'types'>,
  names: NameAllocator,
  imports: ImportBag
) {
  const data: DataContext = {
    ir,
    dataUsage: allocDataUsage(ir, names),
    needSameTokens: false,
    sameTokensName: names.take('sameTokens'),
    dynamicSupport: (name, typeOnly) =>
      imports.add('@proto.ui/compiler/support/values', name, name, typeOnly),
  };
  const support = (name: string) =>
    id(imports.add('@proto.ui/compiler/support/values', name, name));
  return {
    data,
    typeOf: (type: ValueType) => tsTypeNode(data, type),
    readValue: moduleValueReader(data, support),
  };
}

export function contextValue(
  key: ContextKeyIR,
  { data, typeOf, readValue }: ReturnType<typeof moduleData>
): ContextValue {
  const closure = (parameters: readonly string[], body: ts.Expression) =>
    f.createArrowFunction(
      undefined,
      undefined,
      parameters.map((name) => param(name)),
      undefined,
      undefined,
      body
    );
  const origin = `Context ${JSON.stringify(key.debugName)}`;
  return {
    type: () => typeOf(key.binding.type),
    check: () =>
      closure(
        ['$contextValue'],
        readValue(key.binding.type, id('$contextValue'), f.createStringLiteral(origin))
      ),
    same: () =>
      closure(
        ['$contextLeft', '$contextRight'],
        lowerEquality(data, key.binding.type, id('$contextLeft'), id('$contextRight'), true)
      ),
  };
}

export function familyNames(family: AnatomyFamilyIR): { parts: string; domain: string } {
  const base = family.debugName.replace(/[^a-zA-Z0-9_$]+/g, '_');
  const title = base ? `${base[0]!.toUpperCase()}${base.slice(1)}` : 'Family';
  return { parts: `${title}Parts`, domain: `${title}Domain` };
}

export function partsInterface(
  family: AnatomyFamilyIR,
  table: string,
  typeOf: (type: ValueType) => ts.TypeNode,
  imports: ImportBag
): ts.Statement {
  return f.createInterfaceDeclaration(
    undefined,
    table,
    undefined,
    undefined,
    family.roles.map((role) =>
      readonlyField(
        role.name,
        f.createTypeLiteralNode([
          ...role.states.map((state) =>
            readonlyField(state.name, f.createFunctionTypeNode(undefined, [], typeOf(state.type)))
          ),
          ...role.actions.map((action) =>
            readonlyField(
              action.name,
              f.createFunctionTypeNode(
                undefined,
                action.params.map((type, index) => param(`a${index}`, typeOf(type))),
                action.result
                  ? f.createTypeReferenceNode(
                      imports.add(
                        '@proto.ui/compiler/support/actions',
                        'ActionDispatch',
                        'ActionDispatch',
                        true
                      ),
                      [typeOf(action.result)]
                    )
                  : f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
              )
            )
          ),
          ...(role.focusSelf
            ? [
                readonlyField(
                  'focusSelf',
                  f.createFunctionTypeNode(
                    undefined,
                    [
                      f.createParameterDeclaration(
                        undefined,
                        undefined,
                        'options',
                        f.createToken(ts.SyntaxKind.QuestionToken),
                        f.createTypeReferenceNode(
                          imports.add(
                            '@proto.ui/compiler/support/traits',
                            'FocusRequestOptions',
                            'FocusRequestOptions',
                            true
                          )
                        )
                      ),
                    ],
                    f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
                  )
                ),
              ]
            : []),
        ])
      )
    )
  );
}

/** Print the module that declares one Context key or anatomy family for its users. */
export function emitSharedModule(
  ir: ComponentIR,
  declaration: string,
  bindHost: DeclarationBinding,
  fileExtension: string,
  reservedGlobals?: readonly string[]
): ts.SourceFile {
  const { types, key, family } = sharedDeclaration(ir, declaration);
  const names = moduleNames(reservedGlobals);
  const imports = new ImportBag(names);
  const declarations: ts.Statement[] = [];
  const host = bindHost({ names, imports, declarations });
  const module = moduleData({ types }, names, imports);
  if (key) host.contextKey(key, contextValue(key, module));
  else {
    const { parts, domain } = familyNames(family);
    const table = names.take(parts);
    const channel = names.take(domain);
    declarations.push(partsInterface(family, table, module.typeOf, imports));
    host.family(table, channel);
    const exported = (local: string, name: string, typeOnly: boolean) =>
      f.createExportSpecifier(typeOnly, local === name ? undefined : id(local), id(name));
    declarations.push(
      f.createExportDeclaration(
        undefined,
        false,
        f.createNamedExports([exported(channel, domain, false), exported(table, parts, true)])
      )
    );
  }
  const dataDeclarations = lowerDataDeclarations(module.data);
  return sourceFile(
    [...imports.declarations(), ...declarations, ...dataDeclarations],
    `${key?.binding.name ?? family!.debugName}${fileExtension}`
  );
}

export function emitPartAliases(
  ir: ComponentIR,
  data: DataContext,
  anatomyFamilies: ReadonlyMap<string, ModuleAnatomyFamily>,
  imports: ImportBag
): ts.Statement[] {
  const partAliases: ts.Statement[] = [];
  ir.types.forEach((dt, index) => {
    if (dt.kind !== 'part' && dt.kind !== 'parts') return;
    const usage = data.dataUsage.get(`data:${index}`)!;
    if (!usage.used) return;
    const family = anatomyFamilies.get(dt.family)!;
    const lease = f.createTypeReferenceNode(
      imports.add('@proto.ui/compiler/support/anatomy', 'Lease', 'Lease', true),
      [f.createIndexedAccessTypeNode(f.createTypeReferenceNode(family.table), textType(dt.role))]
    );
    partAliases.push(
      f.createTypeAliasDeclaration(
        undefined,
        usage.alias,
        undefined,
        dt.kind === 'part' ? lease : readonlyArray(lease)
      )
    );
  });
  return partAliases;
}
