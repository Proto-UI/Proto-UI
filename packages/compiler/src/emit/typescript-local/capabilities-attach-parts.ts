import { call, factory as f, identifier as id, member, property } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import { scrollFacts, type CapabilityUse } from '../../ir.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import { arrow, exprStmt, functionArrow } from './types.ts';
import ts from 'typescript';
import type { LowerBodyContext } from './types.ts';

/** Hands the facts of a surface to its publisher. */
export function scrollFactsListener(
  ctx: LowerBodyContext,
  scroll: CapabilityUse<'scroll'>
): ts.Expression {
  const facts = ctx.names.scope().take('$facts');
  const at = (path: string) =>
    path.split('.').reduce<ts.Expression>((base, field) => member(base, field), id(facts));
  const values = scrollFacts(scroll).map(([key]) =>
    key === 'atEnd'
      ? at(`${scroll.mode}.atEnd`)
      : key === 'following'
        ? f.createStrictInequality(at('endFollow.state'), f.createStringLiteral('paused'))
        : at(key)
  );
  return functionArrow(
    [param(facts)],
    call(ctx.actions('observeNativeAction'), [
      invokeBehavior(ctx, scroll.meta!.publish!, values, ctx.accepted),
    ])
  );
}

export function emitPartClaimAttachBindings(ctx: LowerBodyContext): void {
  const {
    ir,
    info,
    names,
    imports,
    publicOwner,
    typeOf,
    actions,
    functions,
    fnNames,
    current,
    accepted,
    claims,
    viewGroups,
    triggerRoute,
    focusTarget,
    root,
    signal,
    partRelationsName,
  } = ctx;
  const owner = publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const surface = ctx.scroll?.mode === 'both' ? ctx.scroll : undefined;
  const chrome = surface?.meta?.chrome;
  const connect = chrome ? names.take('$connectChrome') : undefined;
  if (surface) {
    const bind = call(id(imports.add('@proto.ui/compiler/support/viewport', 'bindScrollSurface')), [
      id(root),
      id(signal),
      f.createStringLiteral(surface.policies?.projection ?? 'auto'),
      call(id(imports.add('@proto.ui/compiler/support/viewport', 'createWebMoveGestureHost')), []),
      scrollFactsListener(ctx, surface),
    ]);
    viewGroups.push(connect ? variable(connect, bind) : exprStmt(bind));
  }
  for (const claim of claims) {
    const focusOptions =
      claim.roleSpec.focusSelf && focusTarget ? names.scope().take('$options') : undefined;
    const surfaceMembers: ts.ObjectLiteralElementLike[] = [
      ...(focusOptions && focusTarget
        ? [
            property(
              'focusSelf',
              functionArrow(
                [
                  f.createParameterDeclaration(
                    undefined,
                    undefined,
                    focusOptions,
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
                call(member(focusTarget, 'focusSelf'), [id(focusOptions)])
              )
            ),
          ]
        : []),
      ...claim.roleSpec.states.map((state) => {
        const projFn = ir.projections.find((item) => item.name === state.name)!.fn;
        const value = readBehavior(ctx, projFn, accepted);
        return property(
          state.name,
          info.behaviors.get(projFn)!.readsInputs
            ? arrow(block([variable(current, readOwner()), f.createReturnStatement(value)]))
            : arrow(value)
        );
      }),
      ...claim.roleSpec.actions.map((action) => {
        const exposed = ir.actions.find((item) => item.name === action.name)!;
        const actionFn = exposed.fn;
        if (exposed.convention === 'synchronous')
          return property(action.name, id(ctx.synchronousNames.get(exposed.name)!));
        if (action.result) return property(action.name, id(fnNames.get(actionFn)!));
        const scope = names.scope();
        const argNames = action.params.map((_, index) => scope.take(`a${index}`));
        return property(
          action.name,
          functionArrow(
            action.params.map((type, index) => param(argNames[index]!, typeOf(type))),
            call(actions('observeNativeAction'), [
              call(
                id(fnNames.get(actionFn)!),
                argNames.map((arg) => id(arg))
              ),
            ])
          )
        );
      }),
    ];
    const attachArgs: ts.Expression[] = [
      id(root),
      id(signal),
      f.createObjectLiteralExpression(surfaceMembers),
    ];
    const label =
      ctx.label?.meta?.pair?.family === claim.family.family.id
        ? (ctx.anatomyLabelName = names.take('$labelParticipant'))
        : undefined;
    const binding = chrome && claim.family.family.id === chrome.family ? chrome : undefined;
    if (claim.subs.length || partRelationsName || label || binding) {
      const subScope = names.scope();
      const domainParam = subScope.take('$d');
      const connections: ts.Expression[] = [];
      if (connect && binding) {
        connections.push(
          call(id(connect), [
            id(domainParam),
            ctx.contextKeys.get(binding.scope)!,
            f.createStringLiteral(binding.scrollbarRole),
            f.createStringLiteral(binding.thumbRole),
            f.createStringLiteral(binding.orientationExpose),
          ])
        );
      }
      attachArgs.push(
        functionArrow(
          [param(domainParam)],
          f.createArrayLiteralExpression([
            ...(label ? [call(member(id(label), 'join'), [id(domainParam)])] : []),
            ...connections,
            ...(partRelationsName
              ? [
                  call(member(id(partRelationsName), 'join'), [
                    f.createStringLiteral(claim.family.family.id),
                    id(domainParam),
                  ]),
                ]
              : []),
            ...claim.subs.map((sub) => {
              const hasParam = functions.get(sub.fn)!.params.length > 0;
              const partsParam = hasParam ? subScope.scope().take('$p') : undefined;
              return call(member(id(domainParam), 'subscribe'), [
                f.createStringLiteral(sub.role),
                functionArrow(
                  partsParam ? [param(partsParam)] : [],
                  call(actions('observeNativeAction'), [
                    call(id(fnNames.get(sub.fn)!), partsParam ? [id(partsParam)] : []),
                  ])
                ),
              ]);
            }),
          ])
        )
      );
    } else if (triggerRoute) {
      attachArgs.push(id('undefined'));
    }
    if (triggerRoute) attachArgs.push(arrow(member(triggerRoute, 'surface')));
    viewGroups.push(exprStmt(call(member(id(claim.partName), 'attach'), attachArgs)));
  }
}

export function emitPartRelationsAttach(ctx: LowerBodyContext): void {
  const { claims, viewGroups, root, signal, accessible, partRelationsName } = ctx;
  const accessiblePartsMeta = accessible?.meta?.parts ?? [];
  const accessibleRelationsMeta = accessible?.meta?.relations ?? [];
  if (
    partRelationsName &&
    (accessiblePartsMeta.length ||
      accessibleRelationsMeta.length ||
      accessible?.meta?.relationGroups?.length)
  ) {
    const ownPartEntry = accessiblePartsMeta[0];
    const ownClaim = ownPartEntry
      ? claims.find((claim) => claim.family.family.id === ownPartEntry.family)
      : undefined;
    viewGroups.push(
      exprStmt(
        call(member(id(partRelationsName), 'attach'), [
          ownClaim
            ? f.createObjectLiteralExpression([
                property('family', f.createStringLiteral(ownClaim.family.family.id)),
                property('role', f.createStringLiteral(ownClaim.role)),
              ])
            : id('undefined'),
          id(root),
          id(signal),
        ])
      )
    );
  }
}
