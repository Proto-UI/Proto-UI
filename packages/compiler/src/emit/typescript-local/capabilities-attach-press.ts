import { rootSurfaceIsComponentElement } from '../../root-surface.ts';
import { capabilityOf } from '../../ir.ts';
import { call, factory as f, identifier as id, member, property } from '../typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../typescript-flow.ts';
import { lowerDomConnection, responseSnapshot } from '../typescript-input.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import { arrow, exprStmt } from './types.ts';
import ts from 'typescript';
import type { LowerBodyContext } from './types.ts';

export function emitPressAttachBindings(ctx: LowerBodyContext): void {
  const presses = buildPressProperties(ctx);
  const {
    info,
    imports,
    publicOwner,
    current,
    accepted,
    viewGroups,
    triggerRoute,
    root,
    signal,
    rootDisabled,
  } = ctx;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const elements = (name: string) => id(imports.add('@proto.ui/compiler/support/elements', name));
  if (presses.length || (triggerRoute && publicOwner)) {
    const enabled = rootDisabled.length
      ? [
          arrow(
            block([
              ...(rootDisabled.some((fn) => info.behaviors.get(fn)!.readsInputs)
                ? [variable(current, readOwner())]
                : []),
              f.createReturnStatement(
                f.createLogicalNot(
                  rootDisabled
                    .map((fn) => readBehavior(ctx, fn, snapshot))
                    .reduce((left, right) => f.createLogicalOr(left, right))
                )
              ),
            ])
          ),
        ]
      : [];
    viewGroups.push(
      exprStmt(
        triggerRoute
          ? call(member(triggerRoute, 'attach'), [
              id(root),
              id(signal),
              member(readOwner(), 'puiTriggerParent'),
              info.triggerChild ? f.createFalse() : f.createTrue(),
              f.createObjectLiteralExpression(presses),
              ...enabled,
            ])
          : call(elements('bindPress'), [
              id(root),
              id(signal),
              f.createObjectLiteralExpression(presses),
              ...enabled,
            ])
      )
    );
  }
}

function buildPressProperties(ctx: LowerBodyContext): ts.PropertyAssignment[] {
  const {
    ir,
    info,
    inputGroups,
    names,
    imports,
    publicOwner,
    actions,
    functions,
    current,
    accepted,
    viewGroups,
    root,
    signal,
    accessible,
  } = ctx;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const axisCap = capabilityOf(ir.capabilities, 'axis');
  const elements = (name: string) => id(imports.add('@proto.ui/compiler/support/elements', name));
  const presses: ts.PropertyAssignment[] = [];
  /** A contact the axis took as a movement ends without committing the press. */
  const press = (phase: string, handler: ts.Expression) =>
    property(
      phase,
      f.createArrayLiteralExpression([
        phase === 'commit' && axisCap?.policies?.activation === 'directional'
          ? call(id(imports.add('@proto.ui/compiler/support/axis-gesture', 'unlessDragged')), [
              handler,
            ])
          : handler,
      ])
    );
  if (inputGroups) {
    for (const group of inputGroups.values()) {
      const scope = names.scope();
      const binding = lowerDomConnection(
        group,
        scope,
        id(root),
        id(signal),
        elements,
        functions,
        (fn, args) =>
          call(actions('observeNativeAction'), [invokeBehavior(ctx, fn, args, snapshot)]),
        (predicates, args, before) => {
          const entry = responseSnapshot(
            scope,
            before,
            predicates,
            info,
            (dep) => snapshot.get(dep)!,
            () => variable(current, readOwner())
          );
          return predicates.map((pred) => invokeBehavior(ctx, pred.binding.id, args(pred), entry));
        },
        // The component's own events are dispatched on a root that is its element.
        ctx.unit.description.componentElement?.events === 'native-and-public' &&
          rootSurfaceIsComponentElement(info.resolvedRootSurface, ctx.unit.description) &&
          !group[0]!.scope &&
          !group[0]!.event.startsWith('press.')
          ? (event) => call(elements('isDomEvent'), [event])
          : undefined
      );
      if (binding.listen) viewGroups.push(binding.listen);
      else presses.push(press(binding.phase, binding.handler));
    }
  }
  if (
    accessible?.callback &&
    !ir.connections?.some((connection) => connection.event === 'press.commit')
  )
    presses.push(
      press(
        'commit',
        arrow(
          block([
            exprStmt(
              call(actions('observeNativeAction'), [
                invokeBehavior(ctx, accessible.callback, [], snapshot),
              ])
            ),
          ])
        )
      )
    );
  return presses;
}
