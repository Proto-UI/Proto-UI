// Standalone orthogonal AST function/view harness for compiler unit tests.
import ts from 'typescript';
import { lookupDataType } from '@proto.ui/compiler/ir';
import { ImportBag, NameAllocator } from '../../src/emit/names.ts';
import {
  call,
  factory as f,
  identifier,
  lowerExpression,
  printFile,
  sourceFile,
} from '../../src/emit/typescript-ast.ts';
import {
  allocDataUsage,
  lowerCheckedEquality,
  lowerDataDeclarations,
  tsTypeNode,
} from '../../src/emit/typescript-data.ts';
import { lowerTsStatements, tsBlock, tsParam } from '../../src/emit/typescript-flow.ts';

export function createTestTsContext(unit, body, hooks = {}) {
  const names = new NameAllocator();
  const imports = new ImportBag(names);
  const dataUsage = allocDataUsage(unit.ir, names);
  const fnNames = new Map();
  for (const fn of body.behaviors) fnNames.set(fn.binding.id, names.take(fn.binding.name));
  const propsById = new Map(body.props.map((p) => [p.id, p]));
  const fieldsById = new Map(body.fields.map((field) => [field.binding.id, field]));
  const contextsById = new Map(body.consumes.map((c) => [c.binding.id, c]));
  const data = { ir: unit.ir, names, imports, dataUsage, needSameTokens: false };
  return {
    unit,
    ir: unit.ir,
    body,
    hooks,
    names,
    imports,
    data,
    fnNames,
    localNames: new Map(),
    propsById,
    fieldsById,
    contextsById,
  };
}

export function emitBehavior(ctx, fn) {
  const scope = ctx.names.scope();
  const params = fn.params.map((param) => {
    const localName = scope.take(param.name);
    ctx.localNames.set(param.id, localName);
    return tsParam(localName, tsTypeNode(ctx.data, param.type));
  });
  const lowerExpr = (expr) =>
    lowerExpression(expr, {
      reference: (e) => {
        if (e.kind === 'ref') return identifier(ctx.localNames.get(e.id) ?? e.id);
        if (e.kind === 'prop') return ctx.hooks.readProp(ctx.propsById.get(e.id));
        if (e.kind === 'state') return ctx.hooks.readState(ctx.fieldsById.get(e.id));
        if (e.kind === 'capture') return ctx.hooks.readCapture(ctx.fieldsById.get(e.id));
        if (e.kind === 'context') return ctx.hooks.readContext(ctx.contextsById.get(e.id));
        if (e.kind === 'derived') return call(identifier(ctx.fnNames.get(e.id) ?? e.id));
        throw new Error(`Unsupported reference kind ${e.kind}`);
      },
      invoke: (id, args) => call(identifier(ctx.fnNames.get(id) ?? id), args),
      equal: (e, left, right) => lowerCheckedEquality(ctx.data, ctx.unit, e, left, right),
      tagged: (e) => {
        const dt = lookupDataType(ctx.ir.types, e.type);
        return {
          discriminant: dt?.kind === 'tagged' ? dt.discriminant : 'kind',
          presence: dt?.kind === 'presence',
        };
      },
    });
  const { nodes } = lowerTsStatements(fn.body, scope, {
    ir: ctx.ir,
    expression: lowerExpr,
    typeOf: (type) => tsTypeNode(ctx.data, type),
    bind: (binding, name) => ctx.localNames.set(binding.id, name),
    locals: ctx.localNames,
    leaf: (stmt) => {
      if (stmt.kind === 'set') {
        return [
          f.createExpressionStatement(
            f.createBinaryExpression(
              ctx.hooks.writePlace(stmt.target),
              ts.SyntaxKind.EqualsToken,
              lowerExpr(stmt.value)
            )
          ),
        ];
      }
      if (stmt.kind === 'call') {
        return [
          f.createExpressionStatement(
            call(identifier(ctx.fnNames.get(stmt.fn) ?? stmt.fn), stmt.args.map(lowerExpr))
          ),
        ];
      }
      return [];
    },
  });
  const retType = tsTypeNode(ctx.data, fn.binding.type);
  const fnName = ctx.fnNames.get(fn.binding.id) ?? fn.binding.name;
  return f.createFunctionDeclaration(
    fn.phase === 'task' ? [f.createModifier(ts.SyntaxKind.AsyncKeyword)] : undefined,
    undefined,
    fnName,
    undefined,
    params,
    fn.phase === 'task' ? f.createTypeReferenceNode('Promise', [retType]) : retType,
    tsBlock(nodes)
  );
}

export function emitDataDecls(ctx) {
  return lowerDataDeclarations(ctx.data);
}

export function emitView(node, bindings) {
  switch (node.kind) {
    case 'empty':
      return '""';
    case 'fragment':
      return `[${node.children.map((child) => emitView(child, bindings)).join(', ')}].join("")`;
    case 'view-choice':
      return `(${bindings.read(node.selector)} ? [${node.whenTrue.map((child) => emitView(child, bindings)).join(', ')}] : [${node.whenFalse.map((child) => emitView(child, bindings)).join(', ')}]).join("")`;
    case 'text':
      return bindings.renderText(bindings.read(node.value));
    case 'slot':
      return bindings.renderSlot(node);
    case 'svg':
      return bindings.renderSvg(node);
    case 'child':
      return bindings.renderChild(
        node,
        bindings.read(node.key),
        node.props.map((prop) => ({ name: prop.name, value: bindings.read(prop.fn) }))
      );
    case 'element': {
      const attrs = () => ({
        ...(node.style ? { style: bindings.read(node.style) } : {}),
        ...(node.disabled ? { disabled: bindings.read(node.disabled) } : {}),
        ...(node.tabIndex ? { tabIndex: bindings.read(node.tabIndex) } : {}),
      });
      const children = () => node.children.map((c) => emitView(c, bindings));
      return bindings.renderElement(node, attrs, children);
    }
  }
}

export function printStmts(stmts) {
  return printFile(sourceFile(stmts, 'test.ts'));
}
