/** View-geometry followers (presence, geometry, hit/focusEntry, axis, scroll/window) and scroll effects. */
import { scrollFactsListener } from './capabilities-attach-parts.ts';
import { isOverlaySurface } from '../../capabilities.ts';
import ts from 'typescript';
import { AUTHORING_MOTION_INPUTS } from '@proto.ui/core/internal';
import { capabilityOf, type CapabilityUse } from '../../ir.ts';
import { reject } from '../../targets/validate.ts';
import {
  call,
  dataNode,
  factory as f,
  identifier as id,
  member,
  property,
} from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import { invokeBehavior, readBehavior } from './expressions.ts';
import {
  arrow,
  capInputFn,
  exprStmt,
  functionArrow,
  unknownList,
  type Environment,
  type LowerBodyContext,
  type NativeViewCommit,
  type ViewFollower,
} from './types.ts';

export interface GeometryFollowerHandle {
  values(environment: Environment): ts.Expression[];
  sent(environment: Environment): ts.Statement[];
  fresh(): ts.Statement[];
  latest(): ts.Statement[];
  published(): ts.Identifier | undefined;
  publisher(hint: string): ts.Identifier | undefined;
  attach(rootName: string, signalName: string, report?: ts.Expression): ts.Statement[];
  commit(viewCommit: NativeViewCommit, before?: readonly ts.Statement[]): readonly ts.Statement[];
}

export interface FollowerHelpers {
  viewCommitFor(cap: CapabilityUse): NativeViewCommit;
  controller(
    hint: string,
    module: string,
    type: string,
    args?: readonly ts.Expression[]
  ): ts.Identifier;
  viewGeometry(mode?: string): ts.Identifier;
  reporter(callback: string | undefined): ts.Expression;
  follow(
    inputs: readonly CapabilityUse['inputs'][number][],
    send: (values: ts.Expression[]) => ts.Statement
  ): {
    values(environment: Environment): ts.Expression[];
    sent(environment: Environment): ts.Statement[];
    fresh(): ts.Statement[];
    latest(): ts.Statement[];
    published(): ts.Identifier | undefined;
    publisher(hint: string): ts.Identifier | undefined;
  };
  followGeometry(
    geometry: ts.Identifier,
    inputs: readonly CapabilityUse['inputs'][number][],
    numbered?: boolean
  ): GeometryFollowerHandle;
  reportFacts(callback: string | undefined): ts.Expression;
}

export interface GeometryFollowersResult {
  readonly helpers: FollowerHelpers;
  readonly followers: readonly ViewFollower[];
  readonly publishRoot: () => ts.Statement[];
  readonly viewPublisher: ts.Identifier | undefined;
  readonly compositeOverlay: boolean;
  readonly presenceCap: CapabilityUse<'presence'> | undefined;
  readonly presenceProvider: ts.Identifier | undefined;
  /** What ends a presence phase instead of its duration, as the last argument of `attach`. */
  readonly presenceEnd: (root: string) => ts.Expression[];
  readonly positioningCap: CapabilityUse<'positioning'> | undefined;
  readonly focusScopeCap: CapabilityUse<'focusScope'> | undefined;
  readonly boundaryCap: CapabilityUse<'boundary'> | undefined;
  /** The geometry attached by the standalone view-input follower, if any. */
  readonly viewInputsGeometry: ts.Identifier | undefined;
}

export function createFollowerHelpers(ctx: LowerBodyContext): FollowerHelpers {
  const {
    ir,
    unit,
    info,
    host,
    names,
    imports,
    actions,
    functions,
    fnNames,
    body,
    current,
    live,
    rendered,
    accepted,
  } = ctx;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;

  const viewCommitFor = (cap: CapabilityUse): NativeViewCommit =>
    host.viewCommit ??
    reject(
      'host-lowering',
      cap.source,
      `${unit.description.name} host binding has no view-commit realization for ${cap.kind}.`,
      [ir.id]
    );

  /** A controller of `support/<module>` the component keeps for its whole life. */
  const controller = (
    hint: string,
    module: string,
    type: string,
    args: readonly ts.Expression[] = []
  ): ts.Identifier => {
    const name = names.take(hint);
    const constructor = id(imports.add(`@proto.ui/compiler/support/${module}`, type));
    body.push(host.stable(name, f.createNewExpression(constructor, undefined, args)));
    return id(name);
  };

  const viewGeometry = (mode?: string) =>
    controller(
      '$geometry',
      'view-geometry',
      'ViewGeometry',
      mode ? [f.createStringLiteral(mode)] : []
    );

  /** The listener that hands a native sample to an authored callback. */
  const reporter = (callback: string | undefined): ts.Expression => {
    if (!callback) return id('undefined');
    const run = (args: ts.Expression[]) =>
      block([
        exprStmt(call(actions('observeNativeAction'), [call(id(fnNames.get(callback)!), args)])),
      ]);
    if (functions.get(callback)!.params.length === 0) return arrow(run([]));
    const sample = names.scope().take('$sample');
    return functionArrow([param(sample)], run([id(sample)]));
  };

  /**
   * Capability inputs a controller follows. `send` passes it their values. They are read from
   * the committed state when a view attaches and after a field write, and from the render at
   * each commit.
   */
  const follow = (
    inputs: readonly CapabilityUse['inputs'][number][],
    send: (values: ts.Expression[]) => ts.Statement
  ) => {
    const values = (environment: Environment) =>
      inputs.map((input) => readBehavior(ctx, input.fn, environment));
    const sent = (environment: Environment) => [send(values(environment))];
    const fresh = (): ts.Statement[] =>
      inputs.some((input) => info.behaviors.get(input.fn)!.readsInputs)
        ? [variable(current, readOwner())]
        : [];
    const latest = () => [...fresh(), ...sent(snapshot)];
    let published: ts.Identifier | undefined;
    return {
      values,
      sent,
      fresh,
      latest,
      published: () => published,
      /** Declares the function a field write calls. */
      publisher(hint: string): ts.Identifier | undefined {
        if (!info.writtenFields.size) return undefined;
        const name = (published = id(names.take(hint)));
        body.push(
          f.createFunctionDeclaration(
            undefined,
            undefined,
            name,
            undefined,
            [],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
            block(latest())
          )
        );
        return name;
      },
    };
  };

  /** The author numbers the revisions of a view that asks for its geometry. Any other view waits
   * for the render that draws its inputs. */
  const followGeometry = (
    geometry: ts.Identifier,
    inputs: readonly CapabilityUse['inputs'][number][],
    numbered = false
  ): GeometryFollowerHandle => {
    const followed = follow(inputs, (values) =>
      exprStmt(call(member(geometry, numbered ? 'publish' : 'publishInputs'), values))
    );
    return {
      ...followed,
      attach: (rootName: string, signalName: string, report: ts.Expression = id('undefined')) => [
        exprStmt(call(member(geometry, 'attach'), [id(rootName), id(signalName), report])),
        ...followed.latest(),
      ],
      commit(viewCommit: NativeViewCommit, before: readonly ts.Statement[] = []) {
        const name = names.take(numbered ? '$revision' : '$rendered');
        const values = () => followed.values(rendered);
        const step = (method: string, ...args: ts.Expression[]) =>
          exprStmt(call(member(geometry, method), [id(name), ...args]));
        const publish = followed.published();
        return viewCommit.commit(
          numbered ? followed.sent(rendered) : [exprStmt(call(member(geometry, 'land')))],
          [
            ...before,
            numbered ? step('commit') : step('commitRender', ...(publish ? [publish] : [])),
          ],
          {
            name,
            type: numbered ? f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword) : unknownList(),
            render: () => (numbered ? values()[0]! : f.createArrayLiteralExpression(values())),
          },
          followed.sent(live)
        );
      },
    };
  };

  /** As `reporter`, always declaring the facts and reading through `snapshot`. */
  const reportFacts = (callback: string | undefined): ts.Expression => {
    if (!callback) return id('undefined');
    const facts = names.scope().take('$facts');
    const args = functions.get(callback)?.params.length === 1 ? [facts] : [];
    return functionArrow(
      args.map((name) => param(name)),
      block([
        exprStmt(
          call(actions('observeNativeAction'), [
            invokeBehavior(
              ctx,
              callback,
              args.map((name) => id(name)),
              snapshot
            ),
          ])
        ),
      ])
    );
  };

  return {
    viewCommitFor,
    controller,
    viewGeometry,
    reporter,
    follow,
    followGeometry,
    reportFacts,
  };
}

export function setupGeometryAndFollowers(ctx: LowerBodyContext): GeometryFollowersResult {
  const {
    ir,
    info,
    unit,
    host,
    imports,
    body,
    viewGroups,
    current,
    live,
    rendered,
    accepted,
    surfacesOf,
    fnNames,
    scroll,
    scrollGeometryName,
    windowCap,
    windowName,
    windowRequestName,
    windowRefresh,
    windowRenderItem,
    overlay,
    root,
    signal,
  } = ctx;
  const owner = ctx.publicOwner!.expression;
  const readOwner = () => call(member(owner, 'read'));
  const snapshot = accepted;

  const presenceCap = capabilityOf(ir.capabilities, 'presence');
  const geometryCap = capabilityOf(ir.capabilities, 'geometry');
  const positioningCap = capabilityOf(ir.capabilities, 'positioning');
  const focusScopeCap = capabilityOf(ir.capabilities, 'focusScope');
  const boundaryCap = capabilityOf(ir.capabilities, 'boundary');
  const viewInputsCap = positioningCap ?? focusScopeCap;
  const compositeOverlay = isOverlaySurface(ir.capabilities);
  const axisCap = capabilityOf(ir.capabilities, 'axis');
  let publishView: ts.Identifier | undefined;
  const rootSyncs: ViewFollower[] = [];
  let presenceFollower: ViewFollower | undefined;
  let geometryFollower: ViewFollower | undefined;
  let viewInputsFollower: ViewFollower | undefined;
  let viewInputsGeometry: ts.Identifier | undefined;
  let axisFollower: ViewFollower | undefined;
  let presenceGeometry: ts.Identifier | undefined;

  const helpers = createFollowerHelpers(ctx);
  const { viewCommitFor, controller, viewGeometry, reporter, follow, followGeometry, reportFacts } =
    helpers;

  // The end of a presence phase asks the motion of the same part, so that one has to exist first.
  const presenceMotion =
    presenceCap?.policies?.until === 'motion'
      ? controller('$motion', 'root-motion', 'RootMotion')
      : undefined;
  const settled = presenceMotion
    ? functionArrow([param('done')], call(member(presenceMotion, 'settled'), [id('done')]))
    : undefined;
  const path = presenceCap?.meta?.path;
  const PathType =
    path && id(imports.add('@proto.ui/compiler/support/presence-path', 'PresencePath'));
  const presenceEnd = (root: string): ts.Expression[] =>
    PathType
      ? [
          settled ?? id('undefined'),
          f.createNewExpression(PathType, undefined, [id(root), dataNode(path)]),
        ]
      : settled
        ? [settled]
        : [];
  let presenceProvider: ts.Identifier | undefined;
  if (presenceCap && compositeOverlay) {
    presenceProvider = controller('$presence', 'structural-presence', 'StructuralPresence');
    ctx.presenceProvider = presenceProvider;
  }
  if (presenceCap && !compositeOverlay) {
    const viewCommit = host.viewCommit;
    if (!viewCommit?.refresh)
      reject(
        'host-lowering',
        presenceCap.source,
        `${unit.description.name} host binding has no view-commit refresh realization for presence.`,
        [ir.id]
      );
    const refresh = viewCommit.refresh();
    const combinedGeometry = geometryCap !== undefined;
    const geometry = (presenceGeometry = viewGeometry(geometryCap?.mode));
    const presence = controller('$presence', 'structural-presence', 'StructuralPresence');
    presenceProvider = presence;
    ctx.presenceProvider = presence;
    body.push(...refresh.setup);
    const followed = followGeometry(geometry, presenceCap.inputs);
    if (!combinedGeometry) publishView = followed.publisher('$publishView');
    presenceFollower = {
      attach: (rootName, signalName) => {
        const attach = exprStmt(
          call(member(presence, 'attach'), [
            geometry,
            id(signalName),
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
                        .filter(([name]) => name !== 'until')
                        .map(([name, value]) => property(name, f.createStringLiteral(value))),
                    ],
                    true
                  )
                ),
              ])
            ),
            refresh.trigger,
            reporter(presenceCap.callback),
            ...presenceEnd(rootName),
          ])
        );
        return combinedGeometry ? [attach] : [...followed.attach(rootName, signalName), attach];
      },
      commit: () => (combinedGeometry ? [] : followed.commit(viewCommit)),
    };
    const presentInput = presenceCap.inputs.find((input) => input.name === 'present')!;
    ctx.presenceGate = call(member(presence, 'keepsContent'), [
      readBehavior(ctx, presentInput.fn, rendered),
    ]);
  }

  if (geometryCap) {
    const viewCommit = viewCommitFor(geometryCap);
    const geometry = presenceGeometry ?? viewGeometry(geometryCap.mode);
    const followed = followGeometry(
      geometry,
      ['revision', 'request'].flatMap(
        (name) => geometryCap.inputs.find((input) => input.name === name) ?? []
      ),
      true
    );
    publishView = followed.publisher('$publishView');
    geometryFollower = {
      attach: (rootName, signalName) =>
        followed.attach(rootName, signalName, reporter(geometryCap.callback)),
      commit: () => followed.commit(viewCommit),
    };
  }

  if (viewInputsCap && !compositeOverlay) {
    const viewCommit = viewCommitFor(viewInputsCap);
    viewInputsGeometry = viewGeometry();
    const followed = followGeometry(viewInputsGeometry, viewInputsCap.inputs);
    publishView = followed.publisher('$publishView');
    viewInputsFollower = { attach: followed.attach, commit: () => followed.commit(viewCommit) };
  }

  const hitParticipation = capabilityOf(ir.capabilities, 'hitParticipation');
  const focusEntry = capabilityOf(ir.capabilities, 'focusEntry');
  const motion = capabilityOf(ir.capabilities, 'motion');
  const contextMenuInput = capabilityOf(ir.capabilities, 'contextMenuInput');
  for (const { cap, inputs: names, name, publisher, module, type, args } of [
    {
      cap: hitParticipation,
      inputs: ['mode', 'role'],
      name: '$hit',
      publisher: '$publishHit',
      module: 'hit-participation',
      type: 'HitParticipationTarget',
      args: hitParticipation?.meta
        ? [
            id('undefined'),
            hitParticipation.meta.meta !== undefined
              ? f.createStringLiteral(JSON.stringify(hitParticipation.meta.meta))
              : id('undefined'),
            hitParticipation.meta.staticHitInset !== undefined
              ? f.createStringLiteral(JSON.stringify(hitParticipation.meta.staticHitInset))
              : id('undefined'),
            hitParticipation.meta.debugLabel !== undefined
              ? f.createStringLiteral(hitParticipation.meta.debugLabel)
              : id('undefined'),
          ]
        : undefined,
    },
    {
      cap: focusEntry,
      inputs: ['disabled'],
      name: '$focusEntry',
      publisher: '$publishFocusEntry',
      module: 'focus-entry',
      type: 'FocusEntryTarget',
      args: ['strategy', 'fallback'].map((policy) => {
        const value = focusEntry?.policies?.[policy];
        return value ? f.createStringLiteral(value) : id('undefined');
      }),
    },
    {
      cap: motion,
      inputs: Array.from<string>(AUTHORING_MOTION_INPUTS),
      name: '$motion',
      publisher: '$publishMotion',
      module: 'root-motion',
      type: 'RootMotion',
      args: undefined,
    },
    {
      cap: contextMenuInput,
      inputs: ['disabled'],
      name: '$contextMenuInput',
      publisher: '$publishContextMenuInput',
      module: 'context-menu-input',
      type: 'ContextMenuInputTarget',
      args: undefined,
    },
  ]) {
    if (!cap) continue;
    const viewCommit = viewCommitFor(cap);
    const target =
      cap === motion && presenceMotion ? presenceMotion : controller(name, module, type, args);
    const inputs = names.flatMap((input) => cap.inputs.filter((item) => item.name === input));
    const followed = inputs.length
      ? follow(inputs, (values) =>
          exprStmt(
            call(
              member(target, 'sync'),
              // Positional: an input that the part leaves out keeps the host's default.
              names.slice(0, names.indexOf(inputs.at(-1)!.name) + 1).map((input) => {
                const at = inputs.findIndex((item) => item.name === input);
                return at < 0 ? id('undefined') : values[at]!;
              })
            )
          )
        )
      : undefined;
    const publish = followed?.publisher(publisher);
    rootSyncs.push({
      ...(publish ? { publish } : {}),
      attach: (rootName, signalName) => [
        exprStmt(
          call(
            member(target, 'attach'),
            cap === contextMenuInput && cap.callback
              ? [
                  id(rootName),
                  id(signalName),
                  functionArrow(
                    [param('intent')],
                    call(
                      id(
                        imports.add(
                          '@proto.ui/compiler/support/context-menu-input',
                          'contextMenuInputAccepted'
                        )
                      ),
                      [call(id(fnNames.get(cap.callback)!), [id('intent')])]
                    )
                  ),
                ]
              : [id(rootName), id(signalName)]
          )
        ),
        // In its own scope: other parts of the view read the inputs here under the same name.
        ...(followed?.fresh().length ? [block(followed.latest())] : (followed?.latest() ?? [])),
      ],
      commit: () =>
        followed
          ? viewCommit.commit([], followed.sent(rendered), undefined, followed.sent(live))
          : [],
    });
  }

  if (scroll && ctx.scrollSurface) {
    const viewCommit = viewCommitFor(scroll);
    const surface = ctx.scrollSurface;
    const { inputs } = scroll;
    const followed = follow(inputs, (values) => {
      const value = (name: string) => values[inputs.findIndex((input) => input.name === name)];
      return f.createReturnStatement(
        f.createArrayLiteralExpression([
          value('mode') ?? f.createStringLiteral(scroll.mode!),
          // The rows of a window keep their place themselves.
          (windowCap ? undefined : value('preserveAnchor')) ?? f.createFalse(),
        ])
      );
    });
    body.push(
      host.stable(
        surface.text,
        f.createNewExpression(
          id(imports.add('@proto.ui/compiler/support/viewport', 'ScrollSurface')),
          undefined,
          [
            functionArrow([], block(followed.latest())),
            ...(scroll.policies?.projection
              ? [
                  scroll.meta?.follow ? f.createTrue() : f.createFalse(),
                  f.createStringLiteral(scroll.policies.projection),
                ]
              : scroll.meta?.follow
                ? [f.createTrue()]
                : []),
          ]
        )
      )
    );
    const sync = [exprStmt(call(member(surface, 'sync')))];
    const changes = inputs.some(({ fn }) => {
      const facts = info.behaviors.get(fn)!;
      return facts.readsInputs || facts.reads.size > 0;
    });
    const written = inputs.some(({ fn }) =>
      [...info.behaviors.get(fn)!.reads].some((field) => info.writtenFields.has(field))
    );
    const publish = written ? id(ctx.names.take('$publishScroll')) : undefined;
    if (publish) body.push(variable(publish.text, functionArrow([], block(sync))));
    rootSyncs.push({
      ...(publish ? { publish } : {}),
      attach: (rootName, signalName) => [
        exprStmt(
          call(member(surface, 'attach'), [
            id(rootName),
            id(signalName),
            ...(scroll.meta?.publish ? [scrollFactsListener(ctx, scroll)] : []),
          ])
        ),
      ],
      commit: () => (changes ? viewCommit.commit([], sync, undefined, sync) : []),
    });
  }

  const publishRoot = (): ts.Statement[] =>
    rootSyncs.flatMap(({ publish }) => (publish ? [exprStmt(call(publish))] : []));

  if (axisCap) {
    const viewCommit = viewCommitFor(axisCap);
    const geometry = viewGeometry();
    const followed = followGeometry(geometry, axisCap.inputs);
    publishView = followed.publisher('$publishView');
    axisFollower = {
      attach: (rootName, signalName) => {
        const policy = Object.entries(axisCap.policies ?? {}).map(([name, value]) =>
          property(name, f.createStringLiteral(value))
        );
        const regions = axisCap.meta?.regions;
        if (regions?.geometryRole && regions.geometryRole !== regions.inputRole)
          policy.push(property('region', surfacesOf(regions.family, regions.geometryRole)));
        if (regions?.travelRole)
          policy.push(property('travel', surfacesOf(regions.family, regions.travelRole)));
        if (regions?.originRole)
          policy.push(property('origin', surfacesOf(regions.family, regions.originRole)));
        if (regions?.deltaBasisRole)
          policy.push(property('deltaBasis', surfacesOf(regions.family, regions.deltaBasisRole)));
        return [
          ...followed.attach(rootName, signalName),
          exprStmt(
            call(id(imports.add('@proto.ui/compiler/support/axis-gesture', 'bindAxis')), [
              geometry,
              id(rootName),
              id(signalName),
              f.createStringLiteral(axisCap.mode ?? ''),
              arrow(
                block([
                  ...followed.fresh(),
                  f.createReturnStatement(
                    f.createObjectLiteralExpression(
                      axisCap.inputs.map((input) =>
                        property(input.name, readBehavior(ctx, input.fn, snapshot))
                      )
                    )
                  ),
                ])
              ),
              reporter(axisCap.callback),
              ...(policy.length ? [f.createObjectLiteralExpression(policy)] : []),
            ])
          ),
        ];
      },
      commit: () => followed.commit(viewCommit),
    };
  }

  if (scroll && scrollGeometryName) {
    const geometry = id(scrollGeometryName);
    const freshInputs = scroll.inputs.some(({ fn }) => info.behaviors.get(fn)!.readsInputs)
      ? () => [variable(id(current), readOwner())]
      : () => [];
    const readScrollInputs = functionArrow(
      [],
      block([
        ...freshInputs(),
        f.createReturnStatement(
          f.createObjectLiteralExpression(
            scroll.inputs.map((input) =>
              property(input.name, invokeBehavior(ctx, input.fn, [], snapshot))
            ),
            true
          )
        ),
      ])
    );
    viewGroups.push(
      exprStmt(call(member(geometry, 'attach'), [id(root), id(signal), id('undefined')])),
      ...freshInputs(),
      exprStmt(
        call(
          member(geometry, 'publishInputs'),
          scroll.inputs.map((input) => invokeBehavior(ctx, input.fn, [], snapshot))
        )
      ),
      ...(ctx.scrollSurface
        ? []
        : [
            exprStmt(
              call(id(imports.add('@proto.ui/compiler/support/viewport', 'bindScroll')), [
                geometry,
                id(root),
                id(signal),
                f.createStringLiteral(scroll.mode ?? ''),
                readScrollInputs,
                ...(windowCap ? [f.createTrue()] : []),
              ])
            ),
          ])
    );
    if (windowCap && windowName && windowRequestName && windowRefresh && windowRenderItem) {
      const windowId = id(windowName);
      const reportWindow = reportFacts(windowCap.callback);
      const readEnv = new Map(live);
      for (const input of ir.props) readEnv.set(input.id, member(id(current), input.name));
      const preserveAnchor = capInputFn(scroll, 'preserveAnchor');
      const readWindowInputs = functionArrow(
        [],
        block([
          variable(id(current), readOwner()),
          f.createReturnStatement(
            f.createObjectLiteralExpression(
              [
                ...windowCap.inputs.map((input) =>
                  property(input.name, invokeBehavior(ctx, input.fn, [], readEnv))
                ),
                ...(preserveAnchor
                  ? [property('preserveAnchor', invokeBehavior(ctx, preserveAnchor, [], readEnv))]
                  : []),
              ],
              true
            )
          ),
        ])
      );
      viewGroups.push(
        exprStmt(
          call(member(windowId, 'attach'), [
            geometry,
            id(root),
            id(signal),
            f.createStringLiteral(scroll.mode ?? 'vertical'),
            readWindowInputs,
            windowRefresh.trigger,
            reportWindow,
          ])
        )
      );
    }
  }

  const followers = [
    geometryFollower,
    ...rootSyncs,
    viewInputsFollower,
    axisFollower,
    presenceFollower,
  ].filter((follower): follower is ViewFollower => follower !== undefined);

  return {
    helpers,
    followers,
    publishRoot,
    viewPublisher: publishView,
    compositeOverlay,
    presenceCap,
    presenceProvider,
    presenceEnd,
    positioningCap,
    focusScopeCap,
    boundaryCap,
    viewInputsGeometry,
  };
}

export function emitScrollGeometryEffects(ctx: LowerBodyContext): void {
  const {
    ir,
    unit,
    host,
    publicOwner,
    scroll,
    scrollGeometryName,
    scrollRenderName,
    windowCap,
    windowName,
    windowRequestName,
    windowRenderItem,
    admitsInputs,
    inputReads,
    rendered,
    body,
  } = ctx;
  if (!(scroll && scrollGeometryName && scrollRenderName)) return;
  const geometry = id(scrollGeometryName),
    revision = id(scrollRenderName),
    effects = host.geometryEffects,
    dynamicRevision = host.dynamicGeometryRevision === true;
  if (!effects)
    reject(
      'host-lowering',
      scroll.source,
      `${unit.description.name} host binding has no geometry view effects for scroll.`,
      [ir.id]
    );
  const effectRendered = dynamicRevision ? new Map(rendered) : rendered;
  if (dynamicRevision && publicOwner)
    for (const input of ir.props) {
      const value = admitsInputs
        ? member(call(member(publicOwner.expression, 'read')), input.name)
        : inputReads.get(input.id);
      if (value) effectRendered.set(input.id, value);
    }
  const renderedValues = () =>
    scroll.inputs.map((input) => invokeBehavior(ctx, input.fn, [], effectRendered));
  const revisionValue = () => f.createArrayLiteralExpression(renderedValues());
  body.push(
    variable(scrollRenderName, revisionValue(), unknownList(), dynamicRevision),
    ...effects({
      beforePaint: [
        ...(dynamicRevision ? [exprStmt(f.createAssignment(revision, revisionValue()))] : []),
        exprStmt(call(member(geometry, 'land'))),
      ],
      afterLayout: [
        exprStmt(call(member(geometry, 'commitRender'), [revision])),
        ...(windowCap && windowName && windowRequestName && windowRenderItem
          ? [
              exprStmt(
                call(member(id(windowName), 'commitDOM'), [
                  id(windowRequestName),
                  call(id('Boolean'), [windowRenderItem]),
                ])
              ),
            ]
          : []),
      ],
    })
  );
}
