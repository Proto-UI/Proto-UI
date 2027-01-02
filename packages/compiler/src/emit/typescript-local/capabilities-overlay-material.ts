/** Standalone overlay, composite overlay portal, and material surface lowering. */
import { OVERLAY_LAYOUT_INPUTS } from '../../ir/overlay-layout.ts';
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
    imports,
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
    presenceProvider: presence,
    presenceEnd,
    positioningCap,
    focusScopeCap,
    boundaryCap: boundary,
  } = result;
  const { controller, viewGeometry, reporter, followGeometry } = helpers;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;
  const capabilityObject = (cap: CapabilityUse, environment: Environment) =>
    f.createObjectLiteralExpression(
      [
        ...cap.inputs.map((input) => {
          const value = readBehavior(ctx, input.fn, environment);
          // Context-backed focus reasons reach the IR as text. Check the policy
          // domain before passing the snapshot to the native focus scope.
          const { policies } = CAPABILITY_REGISTRY[cap.kind];
          const options =
            (cap.kind === 'focusScope' || cap.kind === 'overlay') && policies?.[input.name];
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

  const regionParts: ts.PropertyAssignment[] = [];
  const regions = overlay?.meta?.regions;
  if (regions && bodyParts.has(regions.family))
    for (const key of ['trigger', 'anchor'] as const)
      if (regions[key]) regionParts.push(property(key, surfacesOf(regions.family, regions[key])));
  let overlayRegions: ts.Expression = f.createObjectLiteralExpression(regionParts, true);
  const observing = boundary?.meta?.observation === 'focus.move';
  const boundaryCap = observing ? undefined : boundary;
  if (observing) {
    const observe = ctx.imports.add('@proto.ui/compiler/support/overlay', 'observeFocusOutside');
    const args = [id(root), id(signal), reporter(boundary.callback)];
    if (regionParts.length) {
      const shared = names.take('$regions');
      viewGroups.push(variable(shared, overlayRegions));
      overlayRegions = id(shared);
      args.push(overlayRegions);
    }
    viewGroups.push(exprStmt(call(id(observe), args)));
  }

  const createSurface = () => {
    const name = ctx.overlaySurface ?? id(names.take('$overlay'));
    ctx.overlaySurface = id(name.text);
    const constructor = id(imports.add('@proto.ui/compiler/support/overlay', 'OverlaySurface'));
    body.push(host.stable(name.text, f.createNewExpression(constructor, undefined, [])));
    return id(name.text);
  };
  const overlaySurface = (portal: NativePortalView) => {
    const geometry = viewGeometry();
    const surface = createSurface();
    const overlayOwner = portal.owner
      ? portal.owner(surface)
      : f.createAsExpression(member(surface, 'owner'), f.createTypeReferenceNode('HTMLElement'));
    return { geometry, surface, owner: overlayOwner };
  };

  const layerOptions = (['modal', 'boundaryStack', 'layerRole', 'availableSpace'] as const).flatMap(
    (key) =>
      overlay?.meta?.[key] === undefined ? [] : [property(key, plainNode(overlay.meta[key]))]
  );
  const layoutPaths: Readonly<Record<string, readonly [string, string?]>> = OVERLAY_LAYOUT_INPUTS;
  /** The authored layout record again, from the inputs that it was lowered to. */
  const layoutOption = (use: CapabilityUse<'overlay'>): ts.PropertyAssignment[] => {
    const record: ts.PropertyAssignment[] = [];
    const inner = new Map<string, ts.PropertyAssignment[]>();
    const { inputs, policies } = use;
    const layout = capabilityObject(
      { ...use, inputs: inputs.filter(({ name }) => Object.hasOwn(layoutPaths, name)), policies },
      snapshot
    );
    for (const entry of layout.properties as ts.NodeArray<ts.PropertyAssignment>) {
      const [key, leaf] = layoutPaths[(entry.name as ts.Identifier).text]!;
      if (leaf === undefined) record.push(property(key, entry.initializer));
      else inner.set(key, [...(inner.get(key) ?? []), property(leaf, entry.initializer)]);
    }
    for (const [key, entries] of inner)
      record.push(property(key, f.createObjectLiteralExpression(entries, true)));
    return record.length
      ? [property('availableLayout', f.createObjectLiteralExpression(record, true))]
      : [];
  };
  if (overlay && !compositeOverlay) {
    const portalHost = host.portal,
      viewCommit = host.viewCommit;
    if (!portalHost || !viewCommit || !viewCommit.refresh)
      reject(
        'host-lowering',
        overlay.source,
        `${unit.description.name} host binding has no portal realization for overlay.`,
        [ir.id]
      );
    const portal = portalHost();
    const { geometry, surface, owner: overlayOwner } = overlaySurface(portal);
    body.push(...portal.setup, ...(ctx.overlayRefreshSetup ?? []));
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
            ...layerOptions,
            ...layoutOption(overlay),
            ...(readPortal ? [property('portal', id(readPortal))] : []),
            ...(readContainer ? [property('container', id(readContainer))] : []),
          ],
          true
        )
      ),
    ];
    viewGroups.push(
      exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
      ...(portal.beforeAttach
        ? portal.beforeAttach(id(root), overlayOwner, id(signal), surface)
        : []),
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
    ctx.overlayOpen = () => call(member(surface, 'isOpen'), [readBehavior(ctx, openInput.fn)]);
    ctx.overlayWrap = (view) => portal.wrap(view, surface);
  }

  if (!overlay && focusScopeCap) {
    const geometry = result.viewInputsGeometry;
    if (!geometry)
      reject(
        'host-lowering',
        focusScopeCap.source,
        `${unit.description.name} host binding has no standalone focusScope realization.`,
        [ir.id]
      );
    const surface = createSurface();
    const readScopeInputs = arrow(
      block([
        ...(focusScopeCap.inputs.length ? [variable(current, readOwner())] : []),
        f.createReturnStatement(
          f.createObjectLiteralExpression(
            [
              property('open', f.createTrue()),
              property('shown', f.createTrue()),
              property('portal', f.createFalse()),
              property('scope', capabilityObject(focusScopeCap, snapshot)),
              property('scopeActive', call(member(surface, 'isScopeActive'))),
              property('scopeOnly', f.createTrue()),
            ],
            true
          )
        ),
      ])
    );
    viewGroups.push(
      exprStmt(
        call(member(surface, 'attachStandalone'), [geometry, id(root), id(signal), readScopeInputs])
      )
    );
  }

  if (compositeOverlay && overlay) {
    const portalHost = host.portal,
      viewCommit = host.viewCommit;
    if (!portalHost || !viewCommit || !viewCommit.refresh)
      reject(
        'host-lowering',
        overlay.source,
        `${unit.description.name} host binding has no composite overlay realization.`,
        [ir.id]
      );
    const retainClosedContent = presenceCap?.policies?.content === 'retain';
    const portal = portalHost(retainClosedContent);
    const refresh =
      ctx.overlayRefresh && ctx.overlayRefreshSetup
        ? { setup: ctx.overlayRefreshSetup, trigger: ctx.overlayRefresh }
        : presenceCap
          ? viewCommit.refresh!()
          : undefined;
    if (refresh) {
      ctx.overlayRefresh = refresh.trigger;
      ctx.overlayRefreshSetup = refresh.setup;
    }
    const { geometry, surface, owner: overlayOwner } = overlaySurface(portal);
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
    const effectiveOpen = (environment: Environment): ts.Expression =>
      call(member(surface, 'isOpen'), [readBehavior(ctx, openInput.fn, environment)]);
    const keepsExpr = (environment: Environment, open?: ts.Expression): ts.Expression =>
      presence && presentInput
        ? call(member(presence, 'keepsContent'), [
            readBehavior(ctx, presentInput.fn, environment),
            open ?? readBehavior(ctx, openInput.fn, environment),
          ])
        : (open ?? readBehavior(ctx, openInput.fn, environment));
    const readOverlayInputs = arrow(
      block([
        ...followed.fresh(),
        f.createReturnStatement(
          f.createObjectLiteralExpression(
            [
              ...overlay.inputs
                .filter(({ name }) => !Object.hasOwn(layoutPaths, name))
                .map((input) => property(input.name, readBehavior(ctx, input.fn, snapshot))),
              property('shown', keepsExpr(snapshot)),
              ...(retainClosedContent ? [property('retainClosedContent', f.createTrue())] : []),
              ...layerOptions,
              ...layoutOption(overlay),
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
    viewGroups.push(
      exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
      ...(portal.beforeAttach
        ? portal.beforeAttach(id(root), overlayOwner, id(signal), surface)
        : []),
      exprStmt(
        call(member(surface, 'attach'), [
          geometry,
          id(root),
          overlayOwner,
          id(signal),
          readOverlayInputs,
          overlayRegions,
          reporter(boundaryCap?.callback),
          reporter(positioningCap?.callback),
          ...(ctx.targetAlignment
            ? [
                ctx.targetAlignment,
                bodyParts.get(regions!.family)!,
                reporter(positioningCap?.meta?.targetAlignment),
                ...(host.anatomy?.connectionEpoch ? [arrow(host.anatomy.connectionEpoch)] : []),
              ]
            : []),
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
                        [
                          ...presenceCap.inputs.map((input) =>
                            property(input.name, readBehavior(ctx, input.fn, snapshot))
                          ),
                          ...Object.entries(presenceCap.policies ?? {})
                            .filter(([name]) => name !== 'until' && name !== 'content')
                            .map(([name, value]) => property(name, f.createStringLiteral(value))),
                        ],
                        true
                      )
                    ),
                  ])
                ),
                refresh.trigger,
                reporter(presenceCap.callback),
                ...presenceEnd(root),
              ])
            ),
          ]
        : [])
    );
    body.push(...followed.commit(viewCommit, [exprStmt(call(member(surface, 'project'), []))]));
    if (presence && presentInput) {
      if (!retainClosedContent) ctx.presenceGate = keepsExpr(rendered, effectiveOpen(rendered));
    } else ctx.overlayOpen = () => effectiveOpen(rendered);
    ctx.overlayWrap = (view) => portal.wrap(view, surface);
  }
}

export function setupMaterialSurface(ctx: LowerBodyContext, helpers: FollowerHelpers): void {
  const {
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
    body,
    viewGroups,
    root,
    signal,
  } = ctx;
  if (!material) return;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));

  const viewCommit = helpers.viewCommitFor(material);
  const geometry = helpers.viewGeometry();
  const materialSurface = helpers.controller('$material', 'material', 'MaterialSurface');
  const committed = id(names.take('$materialInputs'));
  const inputs = member(committed, 'current');
  body.push(
    host.stable(
      committed.text,
      f.createObjectLiteralExpression([
        property('current', f.createAsExpression(f.createArrayLiteralExpression(), unknownList())),
      ])
    )
  );
  const sources = (record?: ts.Expression) =>
    record
      ? [member(record, 'preferenceSource'), member(record, 'materialProvider')]
      : [preferenceSourceRaw!, materialProviderRaw!];
  const liveSources = sources(published);
  const renderedSources = sources(
    published ?? (ctx.liveHostInputs ? id(ctx.renderInputs) : undefined)
  );
  const guards = materialRules.map((_, index) =>
    f.createElementAccessExpression(inputs, index + 1)
  );
  const sourceIndex = guards.length + 1;
  // A source change may reach a watcher before the host draws the new rules. Mark the
  // previous geometry stale now and switch subscriptions only when its replacement lands.
  body.push(
    ...host.sync(
      liveSources,
      arrow(
        call(member(geometry, 'publishInputs'), [
          f.createElementAccessExpression(inputs, 0),
          ...guards,
          ...liveSources,
        ])
      )
    )
  );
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
  // Provider notifications can arrive between renders. Read only the guards that landed
  // with the current style, even if an input or field has already changed again.
  const readCandidates = arrow(
    block([
      variable(candidates.text, f.createArrayLiteralExpression(), candidateType),
      ...materialRules.map((rule, index) =>
        f.createIfStatement(
          guards[index]!,
          block([exprStmt(call(member(candidates, 'push'), [plainNode(rule.meta!.candidate)]))])
        )
      ),
      f.createReturnStatement(candidates),
    ])
  );
  ctx.materialClassName = (authored) => {
    const render = id(names.take('$rendered'));
    const style = f.createElementAccessExpression(render, 0);
    // The merged expression can depend on locals declared by the style plan. Hosts with a
    // separate render scope already capture revisions after that scope's preamble.
    const setup = host.render ? body : ctx.renderPreamble;
    setup.push(
      ...viewCommit.commit(
        [exprStmt(call(member(geometry, 'land')))],
        [
          exprStmt(f.createAssignment(inputs, render)),
          exprStmt(
            call(member(materialSurface, 'update'), [
              f.createElementAccessExpression(render, sourceIndex),
              f.createElementAccessExpression(render, sourceIndex + 1),
            ])
          ),
          exprStmt(call(member(materialSurface, 'commitStyle'), [style])),
          exprStmt(call(member(geometry, 'commitRender'), [render])),
        ],
        {
          name: render.text,
          type: f.createTypeOperatorNode(
            ts.SyntaxKind.ReadonlyKeyword,
            f.createTupleTypeNode([
              f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword),
              ...materialRules.map(() => f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword)),
              f.createRestTypeNode(
                f.createTypeReferenceNode('Parameters', [
                  f.createTypeQueryNode(f.createQualifiedName(materialSurface, 'update')),
                ])
              ),
            ])
          ),
          render: () =>
            f.createArrayLiteralExpression([
              authored ?? f.createStringLiteral(''),
              ...materialRules.map((rule) =>
                readBehavior(ctx, capInputFn(rule, 'when')!, rendered)
              ),
              ...renderedSources,
            ]),
        }
      )
    );
    return authored && style;
  };
  const materialReport = helpers.reporter(material.callback);
  const attach = [
    variable(current, readOwner()),
    exprStmt(call(member(geometry, 'publishInputs'), [f.createSpreadElement(inputs)])),
    exprStmt(
      call(member(materialSurface, 'attach'), [
        geometry,
        id(root),
        id(signal),
        plainNode(portableMaterialSlot(material.meta?.material)),
        readCandidates,
        materialReport,
        ...sources(id(current)),
      ])
    ),
  ];
  // An axis of the same view may have read the inputs at this level already.
  const readBefore = viewGroups.some(
    (statement) =>
      ts.isVariableStatement(statement) &&
      statement.declarationList.declarations.some(
        ({ name }) => ts.isIdentifier(name) && name.text === current
      )
  );
  viewGroups.push(
    exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
    ...(readBefore ? [block(attach)] : attach)
  );
}
