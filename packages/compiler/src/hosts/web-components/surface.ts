/** Web Components public surface validation, admission blocker, event types, and shared declarations. */
import ts from 'typescript';
import { capabilityTag, isNativeControl } from '../../capabilities.ts';
import { viewNodes, type ComponentBody } from '../../ir.ts';
import type { LoweredUnit } from '../../middle.ts';
import { ownsPublicInstance } from '../../targets/typescript-admission.ts';
import { reject, unsupportedHostName } from '../../targets/validate.ts';
import { checkViewChildParents } from '../../targets/host-props.ts';
import { htmlElementMembers } from '../../support/typescript-lib-members.ts';
import { ACCESSIBLE_ROOT_INPUTS, NATIVE_CONTROL_INPUTS } from './state.ts';
import type {
  DeclarationBinding,
  LocalHostContext,
  NativeSignal,
} from '../../emit/typescript-local.ts';
import { factory as f, identifier as id, propertyName } from '../../emit/typescript-ast.ts';
import { tsParam as param, tsVariable as variable } from '../../emit/typescript-flow.ts';
import { global, readonly, typeRef } from './ast.ts';

function checkWebComponentsName(
  name: string,
  reserved: readonly string[],
  source: ComponentBody['source'],
  binding: string,
  conflict = false,
  platformSafe = false
): void {
  if (
    conflict ||
    (htmlElementMembers().has(name) && !platformSafe) ||
    name === 'setProps' ||
    reserved.includes(name)
  )
    unsupportedHostName(
      'web-components',
      name,
      source,
      'HTMLElement member, lifecycle callback, or reserved property already uses this name.',
      [binding]
    );
}

/** Inputs without a platform collision, projections and actions become element members. */
export function validateWebComponentsSurface(body: ComponentBody, reserved: readonly string[]) {
  checkViewChildParents(
    body.view,
    (_, child) =>
      reject(
        'host-lowering',
        body.source,
        `Web Components cannot compose ${JSON.stringify(child.component)} under two host elements.`,
        [body.id]
      ),
    true
  );
  for (const node of viewNodes(body.view)) {
    if (node.kind !== 'view-choice') continue;
    const unsupported = [...node.whenTrue, ...node.whenFalse]
      .flatMap((branch) => [...viewNodes(branch)])
      .find(
        (inner) =>
          !['svg', 'geometry-choice', 'view-choice', 'slot', 'text'].includes(inner.kind) &&
          !(
            inner.kind === 'element' &&
            ['span', 'div', 'i', 'section'].includes(inner.tag) &&
            !inner.disabled &&
            inner.tabIndex === undefined &&
            !inner.activate
          )
      );
    if (unsupported)
      reject(
        'host-lowering',
        unsupported.source ?? node.source,
        `Web Components cannot lower a conditional ${unsupported.kind} child.`,
        [body.id]
      );
  }
  const sourceOf = (fn: string) =>
    body.behaviors.find((b) => b.binding.id === fn)?.binding.source ?? body.source;
  const hostReserved = body.projections.length > 0 ? [...reserved, 'styleProjection'] : reserved;
  const inputs = new Set(body.props.map((p) => p.name)),
    projected = new Set(body.projections.map((p) => p.name));
  // These roots route selected inputs through setProps without declaring IDL accessors.
  const declaredTag =
    body.rootSurface?.resolution.kind === 'declared' ? body.rootSurface.resolution.tag : undefined;
  const nativeControlRoot = body.rootSurface
    ? declaredTag !== undefined &&
      body.capabilities.some((cap) => isNativeControl(cap) && capabilityTag(cap) === declaredTag)
    : body.view.kind === 'element' && body.view.tag === 'native-control';
  const accessibleRoot = body.capabilities.some((capability) => capability.kind === 'accessible');
  for (const p of body.props)
    checkWebComponentsName(
      p.name,
      hostReserved,
      p.source,
      p.id,
      false,
      (nativeControlRoot && NATIVE_CONTROL_INPUTS.has(p.name)) ||
        (accessibleRoot && ACCESSIBLE_ROOT_INPUTS.has(p.name))
    );
  for (const p of body.projections)
    checkWebComponentsName(
      p.name,
      hostReserved,
      sourceOf(p.fn),
      p.fn,
      false,
      accessibleRoot &&
        p.name === 'hidden' &&
        body.behaviors.find((b) => b.binding.id === p.fn)?.binding.type === 'bool'
    );
  for (const a of body.actions)
    checkWebComponentsName(
      a.name,
      hostReserved,
      sourceOf(a.fn),
      a.fn,
      inputs.has(a.name) && !projected.has(a.name)
    );
  const picker = body.capabilities.find((c) => c.kind === 'file-picker');
  const resetCmd = picker?.meta?.reset;
  if (picker && resetCmd !== undefined)
    checkWebComponentsName(resetCmd, hostReserved, picker.source, body.id, inputs.has(resetCmd));
  const textCtrl = body.capabilities.find((c) => c.kind === 'text-control');
  const textResetCmd = textCtrl?.meta?.reset;
  if (textCtrl && textResetCmd !== undefined)
    checkWebComponentsName(
      textResetCmd,
      hostReserved,
      textCtrl.source,
      body.id,
      inputs.has(textResetCmd)
    );
  const focus = body.capabilities.find((c) => c.kind === 'focus');
  const focusCmd = focus?.meta?.command;
  if (focus && focusCmd !== undefined)
    checkWebComponentsName(focusCmd, hostReserved, focus.source, body.id, inputs.has(focusCmd));
  const blurCmd = focus?.meta?.blurCommand;
  if (focus && blurCmd !== undefined)
    checkWebComponentsName(blurCmd, hostReserved, focus.source, body.id, inputs.has(blurCmd));
}

/** Inputs are element properties and handle members are element members. A view without an
 * owner lives in its connection; an owner opens one view that outlives moves and serves the
 * handle before the first connection. These are the two shapes that split does not carry. */
export function webComponentsBlocker(unit: LoweredUnit): string | undefined {
  const { ir } = unit;
  for (const body of [ir, ...ir.components]) {
    if (ownsPublicInstance(unit, body)) {
      // Only the root's slot is mounted through the element owner. A nested slot binds its
      // element's children between markers.
      if (body.view.kind === 'slot' && body !== ir)
        return `a composed child that owns its slot root (${body.name})`;
      continue;
    }
    const inputs = new Set([
      ...body.props.map((input) => input.id),
      ...body.consumes.map((item) => item.binding.id),
    ]);
    const { behaviors } = unit.bodies.get(body.id)!;
    if (body.provides.some(({ fn }) => [...behaviors.get(fn)!.reads].some((id) => !inputs.has(id))))
      return `a provided value that reads local state without an owner (${body.name})`;
  }
}

/** Typed CustomEvent members merged into the element's listener methods. */
export function eventDeclarations(
  element: string,
  map: string,
  key: string,
  signals: readonly NativeSignal[]
): ts.Statement[] {
  const indexed = (on: ts.TypeNode, k: ts.TypeNode) => f.createIndexedAccessTypeNode(on, k);
  const K = typeRef('K'),
    keyOf = (type: ts.TypeNode) => f.createTypeOperatorNode(ts.SyntaxKind.KeyOfKeyword, type),
    dom = global('HTMLElementEventMap'),
    pick = (on: ts.TypeNode) =>
      f.createConditionalTypeNode(
        K,
        keyOf(on),
        indexed(on, K),
        f.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword)
      ),
    event = f.createUnionTypeNode([pick(typeRef(map)), pick(dom)]),
    voidType = f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
    handler = (type: ts.TypeNode) =>
      f.createTypeLiteralNode([
        f.createPropertySignature(
          readonly,
          'handleEvent',
          undefined,
          f.createFunctionTypeNode(undefined, [param('event', type)], voidType)
        ),
      ]),
    nullable = (...types: ts.TypeNode[]) =>
      f.createUnionTypeNode([...types, f.createLiteralTypeNode(f.createNull())]),
    typeParam = (constraint: ts.TypeNode) => [
      f.createTypeParameterDeclaration(undefined, 'K', constraint),
    ];
  const members = (['add', 'remove'] as const).flatMap((verb) => {
    const name = `${verb}EventListener`,
      options = f.createParameterDeclaration(
        undefined,
        undefined,
        'options',
        f.createToken(ts.SyntaxKind.QuestionToken),
        f.createUnionTypeNode([
          f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword),
          global(verb === 'add' ? 'AddEventListenerOptions' : 'EventListenerOptions'),
        ])
      ),
      signature = (
        types: ts.TypeParameterDeclaration[] | undefined,
        type: ts.TypeNode,
        listener: ts.TypeNode
      ) =>
        f.createMethodSignature(
          undefined,
          name,
          undefined,
          types,
          [param('type', type), param('listener', listener), options],
          voidType
        );
    return [
      signature(
        typeParam(typeRef(key)),
        K,
        nullable(
          f.createParenthesizedType(
            f.createFunctionTypeNode(
              undefined,
              [param('this', typeRef(element)), param('event', event)],
              voidType
            )
          ),
          handler(event)
        )
      ),
      signature(
        typeParam(f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword)),
        f.createConditionalTypeNode(
          K,
          typeRef(key),
          f.createKeywordTypeNode(ts.SyntaxKind.NeverKeyword),
          K
        ),
        nullable(global('EventListenerOrEventListenerObject'))
      ),
      signature(
        undefined,
        f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
        nullable(global('EventListener'), handler(global('Event')))
      ),
    ];
  });
  return [
    f.createInterfaceDeclaration(
      undefined,
      map,
      undefined,
      undefined,
      signals.map(({ name, type, unit }) =>
        f.createPropertySignature(
          readonly,
          propertyName(name),
          undefined,
          global('CustomEvent', [unit ? f.createLiteralTypeNode(f.createNull()) : type])
        )
      )
    ),
    f.createTypeAliasDeclaration(
      undefined,
      key,
      undefined,
      f.createUnionTypeNode([keyOf(typeRef(map)), keyOf(dom)])
    ),
    f.createInterfaceDeclaration(undefined, element, undefined, undefined, members),
  ];
}

export const partDomain = (imports: LocalHostContext['imports'], table: string) =>
  f.createTypeReferenceNode(
    id(imports.add('@proto.ui/compiler/support/anatomy', 'PartDomain', 'PartDomain', true)),
    [typeRef(table)]
  );

export const webComponentsDeclarations: DeclarationBinding = ({ names, imports, declarations }) => {
  const declare = (local: string, type: ts.TypeNode, debugName: string) =>
    declarations.push(
      variable(
        local,
        f.createCallExpression(
          id(imports.add('@proto.ui/compiler/support/elements', 'createElementContext')),
          [type],
          [f.createStringLiteral(debugName)]
        )
      )
    );
  return {
    contextKey(key, value, imported) {
      const local = imported ?? names.take(key.exportName ?? key.binding.name);
      if (!imported) declare(local, value.type(), key.debugName);
      if (key.exportName)
        declarations.push(
          f.createExportDeclaration(
            undefined,
            false,
            f.createNamedExports([
              f.createExportSpecifier(
                false,
                local === key.exportName ? undefined : id(local),
                id(key.exportName)
              ),
            ])
          )
        );
      return id(local);
    },
    family(table, channel, imported) {
      if (!imported) declare(channel, partDomain(imports, table), channel);
      return id(channel);
    },
  };
};
