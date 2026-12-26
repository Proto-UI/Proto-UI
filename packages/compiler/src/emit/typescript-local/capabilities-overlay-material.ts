/** Standalone overlay, composite overlay portal, and material surface lowering. */
import ts from 'typescript';
import { CAPABILITY_REGISTRY, portableMaterialSlot } from '../../capabilities.ts';
import type { CapabilityUse } from '../../ir.ts';
import { reject } from '../../targets/validate.ts';
import {
  call,
  factory as f,
  identifier as id,
  member,
  plainNode,
  property,
} from '../typescript-ast.ts';
import { tsBlock as block, tsVariable as variable } from '../typescript-flow.ts';
import { lowerReadValue } from '../typescript-input.ts';
import type { FollowerHelpers, GeometryFollowersResult } from './capabilities-geometry.ts';
import { lowerStyleRuleClassName } from './a11y-and-style.ts';
import { readBehavior } from './expressions.ts';
import {
  arrow,
  capInputFn,
  exprStmt,
  unknownList,
  type Environment,
  type LowerBodyContext,
  type NativePortalView,
} from './types.ts';

export function setupOverlayAndComposite(
  ctx: LowerBodyContext,
  result: GeometryFollowersResult
): void {
  const {
    ir,
    unit,
    host,
    names,
    body,
    viewGroups,
    current,
    rendered,
    accepted,
    bodyParts,
    surfacesOf,
    overlay,
    root,
    signal,
  } = ctx;
  const {
    helpers,
    compositeOverlay,
    presenceCap,
    presenceEnd,
    positioningCap,
    focusScopeCap,
    boundaryCap,
  } = result;
  const { controller, viewGeometry, reporter, followGeometry } = helpers;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;

  const overlaySurface = (portal: NativePortalView) => {
    const geometry = viewGeometry();
    const surface = controller('$overlay', 'overlay', 'OverlaySurface');
    const overlayOwner = portal.owner
      ? portal.owner(surface)
      : f.createAsExpression(member(surface, 'owner'), f.createTypeReferenceNode('HTMLElement'));
    return { geometry, surface, owner: overlayOwner };
  };

  if (overlay && !compositeOverlay) {
    const portalHost = host.portal,
      viewCommit = host.viewCommit;
    if (!portalHost || !viewCommit)
      reject(
        'host-lowering',
        overlay.source,
        `${unit.description.name} host binding has no portal realization for overlay.`,
        [ir.id]
      );
    const portal = portalHost();
    const { geometry, surface, owner: overlayOwner } = overlaySurface(portal);
    body.push(...portal.setup);
    const followed = followGeometry(geometry, overlay.inputs);
    const findInput = (name: string) => overlay.inputs.find((input) => input.name === name);
    const openInput = findInput('open')!,
      portalInput = findInput('portal'),
      containerInput = findInput('container'),
      readScope = names.scope(),
      readOpen = readScope.take('$open'),
      readPortal = portalInput ? readScope.take('$portal') : undefined,
      readContainer = containerInput ? readScope.take('$container') : undefined;
    const readInputs = [
      variable(current, readOwner()),
      variable(readOpen, readBehavior(ctx, openInput.fn, snapshot)),
      ...(readPortal ? [variable(readPortal, readBehavior(ctx, portalInput!.fn, snapshot))] : []),
      ...(readContainer
        ? [variable(readContainer, readBehavior(ctx, containerInput!.fn, snapshot))]
        : []),
      f.createReturnStatement(
        f.createObjectLiteralExpression(
          [
            property('open', id(readOpen)),
            property('shown', id(readOpen)),
            ...(readPortal ? [property('portal', id(readPortal))] : []),
            ...(readContainer ? [property('container', id(readContainer))] : []),
          ],
          true
        )
      ),
    ];
    viewGroups.push(
      exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
      ...(portal.beforeAttach ? portal.beforeAttach(id(root), overlayOwner, id(signal)) : []),
      exprStmt(
        call(member(surface, 'attach'), [
          geometry,
          id(root),
          overlayOwner,
          id(signal),
          arrow(block(readInputs)),
          f.createObjectLiteralExpression([], true),
        ])
      )
    );
    // Initial host setup runs before the render closure on Vue, so the commit reads the
    // admitted live values. The owner-backed callback above supplies current props on
    // every later projection.
    body.push(...followed.commit(viewCommit, [exprStmt(call(member(surface, 'project'), []))]));
    ctx.overlayOpen = () => readBehavior(ctx, openInput.fn);
    ctx.overlayWrap = (view) => portal.wrap(view, surface);
  }

  if (compositeOverlay && overlay) {
    const portalHost = host.portal,
      viewCommit = host.viewCommit;
    if (!portalHost || !viewCommit || (presenceCap && !viewCommit.refresh))
      reject(
        'host-lowering',
        overlay.source,
        `${unit.description.name} host binding has no composite overlay realization.`,
        [ir.id]
      );
    const portal = portalHost();
    const refresh = presenceCap ? viewCommit.refresh!() : undefined;
    const { geometry, surface, owner: overlayOwner } = overlaySurface(portal);
    const presence =
      presenceCap && controller('$presence', 'structural-presence', 'StructuralPresence');
    body.push(...portal.setup, ...(refresh?.setup ?? []));
    const presentationCaps = ir.capabilities.filter(
      (cap) =>
        cap.kind === 'overlay' ||
        cap.kind === 'presence' ||
        cap.kind === 'positioning' ||
        cap.kind === 'focusScope' ||
        cap.kind === 'boundary'
    );
    const followed = followGeometry(
      geometry,
      presentationCaps.flatMap((cap): CapabilityUse['inputs'][number][] => [...cap.inputs])
    );
    followed.publisher('$publishView');
    const findOverlayInput = (name: string) => overlay.inputs.find((input) => input.name === name);
    const openInput = findOverlayInput('open')!;
    const presentInput = presenceCap?.inputs.find((input) => input.name === 'present');
    const keepsExpr = (environment: Environment): ts.Expression =>
      presence && presentInput
        ? f.createLogicalOr(
            readBehavior(ctx, openInput.fn, environment),
            call(member(presence, 'keepsContent'), [
              readBehavior(ctx, presentInput.fn, environment),
            ])
          )
        : readBehavior(ctx, openInput.fn, environment);
    const capabilityObject = (cap: CapabilityUse, environment: Environment) =>
      f.createObjectLiteralExpression(
        [
          ...cap.inputs.map((input) => {
            const value = readBehavior(ctx, input.fn, environment);
            // Context-backed focus reasons reach the IR as text. Check the policy
            // domain before passing the snapshot to the native focus scope.
            const options =
              cap.kind === 'focusScope' && CAPABILITY_REGISTRY.focusScope.policies?.[input.name];
            return property(
              input.name,
              options
                ? lowerReadValue(
                    unit.ir,
                    ctx.support,
                    'text',
                    value,
                    f.createStringLiteral(`${ir.name}.${cap.kind}.${input.name}`),
                    options
                  )
                : value
            );
          }),
          ...Object.entries(cap.policies ?? {}).map(([key, value]) =>
            property(key, f.createStringLiteral(String(value)))
          ),
        ],
        true
      );
    const readOverlayInputs = arrow(
      block([
        ...followed.fresh(),
        f.createReturnStatement(
          f.createObjectLiteralExpression(
            [
              ...overlay.inputs.map((input) =>
                property(input.name, readBehavior(ctx, input.fn, snapshot))
              ),
              property('shown', keepsExpr(snapshot)),
              ...(positioningCap
                ? [property('position', capabilityObject(positioningCap, snapshot))]
                : []),
              ...(focusScopeCap
                ? [property('scope', capabilityObject(focusScopeCap, snapshot))]
                : []),
              ...(boundaryCap
                ? [property('boundary', capabilityObject(boundaryCap, snapshot))]
                : []),
            ],
            true
          )
        ),
      ])
    );
    const regionParts: ts.PropertyAssignment[] = [];
    const regions = overlay.meta?.regions;
    if (regions && bodyParts.has(regions.family))
      for (const key of ['trigger', 'anchor'] as const)
        if (regions[key]) regionParts.push(property(key, surfacesOf(regions.family, regions[key])));
    viewGroups.push(
      exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
      ...(portal.beforeAttach ? portal.beforeAttach(id(root), overlayOwner, id(signal)) : []),
      exprStmt(
        call(member(surface, 'attach'), [
          geometry,
          id(root),
          overlayOwner,
          id(signal),
          readOverlayInputs,
          f.createObjectLiteralExpression(regionParts, true),
          reporter(boundaryCap?.callback),
          reporter(positioningCap?.callback),
        ])
      ),
      ...(presence && presenceCap && refresh
        ? [
            exprStmt(
              call(member(presence, 'attach'), [
                geometry,
                id(signal),
                f.createStringLiteral(presenceCap.mode ?? ''),
                arrow(
                  block([
                    ...followed.fresh(),
                    f.createReturnStatement(
                      f.createObjectLiteralExpression(
                        presenceCap.inputs.map((input) =>
                          property(input.name, readBehavior(ctx, input.fn, snapshot))
                        ),
                        true
                      )
                    ),
                  ])
                ),
                refresh.trigger,
                reporter(presenceCap.callback),
                ...presenceEnd,
              ])
            ),
          ]
        : [])
    );
    body.push(...followed.commit(viewCommit, [exprStmt(call(member(surface, 'project'), []))]));
    if (presence && presentInput) ctx.presenceGate = keepsExpr(rendered);
    else ctx.overlayOpen = () => readBehavior(ctx, openInput.fn);
    ctx.overlayWrap = (view) => portal.wrap(view, surface);
  }
}

export function setupMaterialSurface(ctx: LowerBodyContext, helpers: FollowerHelpers): void {
  const {
    ir,
    info,
    host,
    names,
    imports,
    published,
    material,
    materialRules,
    preferenceSourceRaw,
    materialProviderRaw,
    current,
    rendered,
    accepted,
    body,
    viewGroups,
    root,
    signal,
  } = ctx;
  if (!material) return;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;

  const geometry = id(names.take('$geometry'));
  const materialSurface = id(names.take('$material'));
  body.push(
    host.stable(
      geometry.text,
      f.createNewExpression(
        id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
        undefined,
        []
      )
    ),
    host.stable(
      materialSurface.text,
      f.createNewExpression(
        id(imports.add('@proto.ui/compiler/support/material', 'MaterialSurface')),
        undefined,
        []
      )
    )
  );
  const readSyncPref = () =>
    published ? member(published, 'preferenceSource') : preferenceSourceRaw!;
  const readSyncProvider = () =>
    published ? member(published, 'materialProvider') : materialProviderRaw!;
  body.push(
    ...host.sync(
      [readSyncPref(), readSyncProvider()],
      arrow(
        block([
          exprStmt(call(member(materialSurface, 'update'), [readSyncPref(), readSyncProvider()])),
        ])
      )
    )
  );
  const style = ir.view.kind === 'element' ? ir.view.style : undefined;
  const rules = ir.capabilities.filter((cap) => cap.kind === 'style-rule');
  // 同一份作者样式用于渲染和材质校验，调用方追加的 class 不参与所有权判定。
  const authored =
    style || rules.length ? lowerStyleRuleClassName(ctx, style, rules) : f.createStringLiteral('');
  if (!host.render) body.push(...ctx.renderPreamble.splice(0));
  const materialVals = (
    environment: Environment,
    pref: () => ts.Expression,
    provider: () => ts.Expression
  ): ts.Expression[] => {
    const vals: ts.Expression[] = [];
    for (const rule of materialRules) {
      const when = capInputFn(rule, 'when');
      if (when) vals.push(readBehavior(ctx, when, environment));
    }
    vals.push(pref(), provider());
    return vals;
  };
  const readLivePref = () => member(id(current), 'preferenceSource');
  const readLiveProvider = () => member(id(current), 'materialProvider');
  const candidateType = f.createArrayTypeNode(
    f.createTypeReferenceNode(
      imports.add(
        '@proto.ui/compiler/support/material',
        'MaterialCandidate',
        'MaterialCandidate',
        true
      )
    )
  );
  const candidateScope = names.scope();
  const candidates = id(candidateScope.take('$candidates'));
  const ruleReadsInputs = materialRules.some((rule) => {
    const when = capInputFn(rule, 'when');
    return Boolean(when && info.behaviors.get(when)!.readsInputs);
  });
  const readCandidates = arrow(
    block([
      ...(ruleReadsInputs ? [variable(current, readOwner())] : []),
      variable(candidates.text, f.createArrayLiteralExpression(), candidateType),
      ...materialRules.map((rule) =>
        f.createIfStatement(
          readBehavior(ctx, capInputFn(rule, 'when')!, snapshot),
          block([exprStmt(call(member(candidates, 'push'), [plainNode(rule.meta!.candidate)]))])
        )
      ),
      f.createReturnStatement(candidates),
    ])
  );
  const render = id(names.take('$rendered'));
  const renderedStyle = f.createElementAccessExpression(render, 0);
  if (style || rules.length) ctx.materialClassName = renderedStyle;
  body.push(
    ...host.viewCommit!.commit(
      [exprStmt(call(member(geometry, 'land')))],
      [
        exprStmt(call(member(materialSurface, 'commitStyle'), [renderedStyle])),
        exprStmt(call(member(geometry, 'commitRender'), [render])),
      ],
      {
        name: render.text,
        type: f.createTupleTypeNode([
          f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
          f.createRestTypeNode(unknownList()),
        ]),
        render: () =>
          f.createArrayLiteralExpression([
            authored,
            ...materialVals(rendered, readSyncPref, readSyncProvider),
          ]),
      }
    )
  );
  const materialReport = helpers.reporter(material.callback);
  viewGroups.push(
    exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
    variable(current, readOwner()),
    exprStmt(
      call(
        member(geometry, 'publishInputs'),
        materialVals(snapshot, readLivePref, readLiveProvider)
      )
    ),
    exprStmt(
      call(member(materialSurface, 'attach'), [
        geometry,
        id(root),
        id(signal),
        plainNode(portableMaterialSlot(material.meta?.material)),
        readCandidates,
        materialReport,
        readLivePref(),
        readLiveProvider(),
      ])
    )
  );
}
