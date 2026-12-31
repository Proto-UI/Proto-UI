import path from 'node:path';
import ts from 'typescript';

// 仅跟踪直接转发给 Core 声明的参数。条件分支、改写名称与嵌套函数均不推断。
export function protocolFactories(source, kindOf) {
  const factories = new Map();
  for (const fn of source.statements) {
    if (!ts.isFunctionDeclaration(fn) || !fn.name || !fn.body || fn.asteriskToken) continue;
    if (!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (fn.parameters.some((p) => !ts.isIdentifier(p.name) || p.dotDotDotToken)) continue;
    const entries = [];
    for (const statement of fn.body.statements) {
      if (
        !ts.isVariableStatement(statement) ||
        !(statement.declarationList.flags & ts.NodeFlags.Const)
      )
        break;
      const declarations = statement.declarationList.declarations;
      if (declarations.length !== 1) break;
      const call = declarations[0].initializer;
      if (!call || !ts.isCallExpression(call)) break;
      const callee = call.expression;
      const owner = ts.isPropertyAccessExpression(callee) ? callee.expression : callee;
      if (!ts.isIdentifier(owner) || fn.parameters.some((p) => p.name.text === owner.text)) break;
      const kind = kindOf(callee);
      const options = call.arguments[0];
      if (!kind || !options || !ts.isObjectLiteralExpression(options)) break;
      if (
        options.properties.some(
          (p) => ts.isSpreadAssignment(p) || ts.isComputedPropertyName(p.name)
        )
      )
        break;
      const names = options.properties.filter((p) => p.name.text === 'name');
      if (names.length !== 1 || !ts.isPropertyAssignment(names[0])) break;
      const value = names[0].initializer;
      if (!ts.isIdentifier(value)) break;
      const index = fn.parameters.findIndex((p) => p.name.text === value.text);
      if (index < 0) break;
      entries.push({ index, kind });
    }
    if (entries.length) factories.set(fn.name.text, entries);
  }
  return factories;
}

// 只保留顶层调用的字面量和具名导入来源，避免为第二遍解析保留整个源码树。
export function factoryCalls(source) {
  const imports = new Map();
  const calls = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const specifier = statement.moduleSpecifier.text;
    if (!specifier?.startsWith('.')) continue;
    const file = path.resolve(path.dirname(source.fileName), specifier);
    for (const item of bindings.elements) {
      if (!item.isTypeOnly)
        imports.set(item.name.text, { file, name: (item.propertyName ?? item.name).text });
    }
  }
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { initializer: call } of statement.declarationList.declarations) {
      if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) continue;
      const target = imports.get(call.expression.text);
      if (!target) continue;
      const args = call.arguments.map((arg) =>
        ts.isStringLiteralLike(arg) ? arg.text : undefined
      );
      calls.push({ ...target, args });
    }
  }
  return calls;
}

export function resolveFactoryDeclarations(inspections) {
  const sources = new Map(inspections.map((item) => [item.source, item.factories]));
  for (const item of inspections) {
    for (const { file, name, args } of item.calls) {
      const entries = (sources.get(file) ?? sources.get(`${file}.ts`))?.get(name);
      if (!entries) continue;
      for (const entry of entries) {
        const literal = args[entry.index];
        if (literal) item.concrete.push({ kind: entry.kind, name: literal });
        else item.topLevelDynamicDeclarations++;
      }
    }
  }
}
