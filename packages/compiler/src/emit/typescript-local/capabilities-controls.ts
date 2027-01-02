/** Shared capability state, public controllers (focus, scroll, window, preferences), native controls, and view lifecycle. */
import ts from 'typescript';
import { isNativeControl } from '../../capabilities.ts';
import { capabilityOf, viewNodes, type CapabilityUse } from '../../ir.ts';
import { reject } from '../../targets/validate.ts';
import { call, factory as f, identifier as id, member, property } from '../typescript-ast.ts';
import { tsBlock as block, tsParam as param, tsVariable as variable } from '../typescript-flow.ts';
import { readBehavior } from './expressions.ts';
import {
  arrow,
  capInputFn,
  exprStmt,
  functionArrow,
  type Environment,
  type LowerBodyContext,
} from './types.ts';

export interface PublicControllerState {
  readonly preferences: CapabilityUse<'preferences'> | undefined;
  readonly preferenceItems: readonly string[];
  readonly preferenceObserver: ts.Identifier | undefined;
}

export interface NativeControlState {
  readonly nativeControlVar: ts.Identifier | undefined;
  readonly updateNativeControl: ts.Identifier | undefined;
  readonly syncNativeControl: (keys: readonly string[]) => readonly ts.Statement[];
}

export function initSharedCapabilityState(ctx: LowerBodyContext): void {
  const { ir, unit, host, names, imports, childBodies, hasTrigger, body } = ctx;
  const triggerRoute = hasTrigger ? id(names.take('$triggerRoute')) : undefined;
  const triggerChild = [...viewNodes(ir.view)].some(
    (node) =>
      node.kind === 'child' &&
      childBodies.get(node.component)?.capabilities.some((cap) => cap.kind === 'trigger')
  );
  const triggerLeaf = !triggerChild;
  const hasTriggerChild = hasTrigger && triggerChild;
  if (triggerRoute)
    body.push(
      host.stable(
        triggerRoute.text,
        f.createNewExpression(
          id(imports.add('@proto.ui/compiler/support/traits', 'TriggerRoute')),
          undefined,
          []
        )
      )
    );
  const nativeCap = ir.capabilities.find(isNativeControl);
  const resetCmd = capabilityOf(ir.capabilities, 'file-picker')?.meta?.reset;
  const textResetCmd = capabilityOf(ir.capabilities, 'text-control')?.meta?.reset;
  const nativeRealization = nativeCap ? unit.description.realizations[nativeCap.kind] : undefined;
  const nativeControlTag =
    nativeCap && nativeRealization && nativeRealization.role !== 'unsupported'
      ? nativeCap.mode === 'multiline' && nativeRealization.multiline
        ? nativeRealization.multiline
        : nativeRealization.tag
      : undefined;
  const nativeInputType =
    nativeCap && nativeRealization && nativeRealization.role !== 'unsupported'
      ? nativeRealization.inputType
      : undefined;
  const signal = names.take('$signal');
  const root = names.take('_root');
  const overlay = capabilityOf(ir.capabilities, 'overlay');
  const accessible = capabilityOf(ir.capabilities, 'accessible');
  const label = capabilityOf(ir.capabilities, 'control-label');
  const partRelationsName =
    accessible &&
    (accessible.meta?.parts?.length ||
      accessible.meta?.relations?.length ||
      accessible.meta?.relationGroups?.length)
      ? names.take('$partRelations')
      : undefined;
  // Root eligibility joins the element and its accessible state, as one press guard.
  const rootDisabled = [
    ir.view.kind === 'element' ? ir.view.disabled : undefined,
    capInputFn(accessible, 'disabled'),
  ].filter((fn): fn is string => fn !== undefined);

  ctx.triggerRoute = triggerRoute;
  ctx.triggerChild = triggerChild;
  ctx.triggerLeaf = triggerLeaf;
  ctx.hasTriggerChild = hasTriggerChild;
  ctx.nativeCap = nativeCap;
  ctx.resetCmd = resetCmd;
  ctx.textResetCmd = textResetCmd;
  ctx.textSelectCmd = capabilityOf(ir.capabilities, 'text-control')?.meta?.select;
  ctx.nativeRealization = nativeRealization;
  ctx.nativeControlTag = nativeControlTag;
  ctx.nativeInputType = nativeInputType;
  ctx.signal = signal;
  ctx.root = root;
  ctx.overlay = overlay;
  ctx.accessible = accessible;
  ctx.label = label;
  ctx.partRelationsName = partRelationsName;
  ctx.rootDisabled = rootDisabled;
}

export function initPublicCapabilityControllers(ctx: LowerBodyContext): PublicControllerState {
  const {
    ir,
    unit,
    host,
    names,
    imports,
    focus,
    focusRovingCap,
    scroll,
    scrollGeometryName,
    windowCap,
    windowName,
    reservedProps,
    current,
    body,
    accepted,
  } = ctx;

  if (scroll && scrollGeometryName) {
    if (!host.geometryEffects)
      reject(
        'host-lowering',
        scroll.source,
        `${unit.description.name} host binding has no geometry view effects for scroll.`,
        [ir.id]
      );
    body.push(
      host.stable(
        scrollGeometryName,
        f.createNewExpression(
          id(imports.add('@proto.ui/compiler/support/view-geometry', 'ViewGeometry')),
          undefined,
          []
        )
      )
    );
  }
  if (windowCap && windowName) {
    if (!host.viewCommit?.refresh)
      reject(
        'host-lowering',
        windowCap.source,
        `${unit.description.name} host binding has no view refresh for window.`,
        [ir.id]
      );
    const refresh = host.viewCommit.refresh();
    body.push(
      host.stable(
        windowName,
        f.createNewExpression(
          id(imports.add('@proto.ui/compiler/support/viewport', 'WindowCoordinator')),
          undefined,
          []
        )
      ),
      ...refresh.setup
    );
    ctx.windowRefresh = refresh;
  }
  if (focus) {
    ctx.focusTarget = id(names.take('$focusTarget'));
    body.push(
      host.stable(
        ctx.focusTarget.text,
        call(id(imports.add('@proto.ui/compiler/support/traits', 'createFocusTarget')))
      )
    );
  }
  if (focusRovingCap) {
    ctx.focusRovingProvider = id(names.take('$focusRoving'));
    body.push(
      host.stable(
        ctx.focusRovingProvider.text,
        call(
          id(
            imports.add(
              '@proto.ui/compiler/support/focus-roving',
              'createRegisteredFocusRovingProvider'
            )
          )
        )
      )
    );
  }
  if (focus?.inputs.some((input) => input.name === 'selected' || input.name === 'active')) {
    ctx.focusRovingMember = id(names.take('$focusRovingMember'));
    body.push(
      host.stable(
        ctx.focusRovingMember.text,
        call(id(imports.add('@proto.ui/compiler/support/focus-roving', 'createFocusRovingMember')))
      )
    );
  }
  const preferences = capabilityOf(ir.capabilities, 'preferences');
  const preferenceItems = preferences?.meta?.items?.map((item) => item.key) ?? [];
  const preferenceObserver = preferences?.meta?.publish
    ? id(names.take('$preferences'))
    : undefined;
  if (preferences?.meta?.publish && preferenceObserver && preferenceItems.length) {
    body.push(
      host.stable(
        preferenceObserver.text,
        preferenceItems.length === 1 && preferenceItems[0] === 'preference.colorScheme'
          ? call(id(imports.add('@proto.ui/compiler/support/preferences', 'colorSchemeObserver')))
          : f.createNewExpression(
              id(imports.add('@proto.ui/compiler/support/preferences', 'PreferenceObserver')),
              undefined,
              [
                f.createArrayLiteralExpression(
                  preferenceItems.map((key) => f.createStringLiteral(key))
                ),
              ]
            )
      )
    );
    const source = reservedProps.get('preferenceSource');
    if (source)
      body.push(
        ...host.sync([source], arrow(call(member(preferenceObserver, 'update'), [source])))
      );
  }
  for (const input of ir.props) accepted.set(input.id, member(id(current), input.name));

  return { preferences, preferenceItems, preferenceObserver };
}

export function setupNativeControl(ctx: LowerBodyContext): NativeControlState {
  const {
    ir,
    unit,
    info,
    host,
    names,
    imports,
    current,
    rendered,
    accepted,
    body,
    nativeCap,
    nativeRealization,
  } = ctx;
  const owner = ctx.publicOwner!.expression;
  const snapshot = accepted;

  let nativeControlVar: ts.Identifier | undefined;
  let updateNativeControl: ts.Identifier | undefined;
  const nativeInputFields = new Set<string>();
  const nativeInputsObject = (environment: Environment) =>
    f.createObjectLiteralExpression(
      nativeCap!.inputs.map((input) =>
        property(input.name, readBehavior(ctx, input.fn, environment))
      )
    );
  if (nativeCap) {
    const sync = host.sync;
    if (!sync)
      reject(
        'host-lowering',
        nativeCap.source,
        `${unit.description.name} host binding has no sync realization for ${nativeCap.kind}.`,
        [ir.id]
      );
    if (
      !nativeRealization ||
      nativeRealization.role === 'unsupported' ||
      !nativeRealization.factory ||
      !nativeRealization.tag ||
      (nativeCap.mode === 'multiline' && !nativeRealization.multiline)
    )
      reject(
        'host-lowering',
        nativeCap.source,
        `${unit.description.name} has no native control realization for ${nativeCap.kind}.`,
        [ir.id]
      );
    nativeControlVar = id(names.take('$nativeControl'));
    const nativeFactory = id(
      imports.add('@proto.ui/compiler/support/native-controls', nativeRealization.factory)
    );
    const dynamicSync = host.reactiveInputSync === true;
    const readsInputs = nativeCap.inputs.some((input) => info.behaviors.get(input.fn)!.readsInputs);
    const dependencies = dynamicSync
      ? readsInputs
        ? [
            call(member(owner, 'read')),
            ...ir.consumes
              .filter((ctxItem) =>
                nativeCap.inputs.some((input) =>
                  info.behaviors.get(input.fn)!.reads.has(ctxItem.binding.id)
                )
              )
              .map((ctxItem) => rendered.get(ctxItem.binding.id)!),
          ]
        : []
      : nativeCap.inputs
          .filter((input) => info.behaviors.get(input.fn)!.readsInputs)
          .map((input) => readBehavior(ctx, input.fn, rendered));
    const syncBody = dynamicSync
      ? [
          ...(readsInputs ? [variable(current, call(member(owner, 'read')))] : []),
          exprStmt(call(member(nativeControlVar, 'update'), [nativeInputsObject(snapshot)])),
        ]
      : [exprStmt(call(member(nativeControlVar, 'update'), [nativeInputsObject(rendered)]))];
    body.push(
      host.stable(
        nativeControlVar.text,
        call(nativeFactory, nativeRealization.containEvents ? [f.createTrue()] : [])
      ),
      ...sync(dependencies, arrow(block(syncBody)))
    );
    for (const input of nativeCap.inputs)
      for (const dep of info.behaviors.get(input.fn)!.reads)
        if (info.writtenFields.has(dep)) nativeInputFields.add(dep);
    if (nativeInputFields.size) {
      const updateName = names.take('$updateNativeControl');
      updateNativeControl = id(updateName);
      body.push(
        f.createFunctionDeclaration(
          undefined,
          undefined,
          updateName,
          undefined,
          [],
          f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword),
          block([
            ...(readsInputs ? [variable(current, call(member(owner, 'read')))] : []),
            exprStmt(call(member(nativeControlVar, 'update'), [nativeInputsObject(snapshot)])),
          ])
        )
      );
    }
  }
  const syncNativeControl = (keys: readonly string[]): readonly ts.Statement[] =>
    updateNativeControl && keys.some((key) => nativeInputFields.has(key))
      ? [exprStmt(call(updateNativeControl))]
      : [];

  return { nativeControlVar, updateNativeControl, syncNativeControl };
}

export function buildViewLifecycle(ctx: LowerBodyContext): void {
  const {
    ir,
    host,
    names,
    imports,
    focus,
    scroll,
    windowCap,
    actions,
    fnNames,
    material,
    viewGroups,
    retire,
    root,
    signal,
    overlay,
  } = ctx;
  // Only an instance owner has creation or unmount behaviors.
  const created = ir.created.map((key) =>
    exprStmt(call(actions('observeNativeAction'), [call(id(fnNames.get(key)!))]))
  );
  const mounted = ir.mounted?.map((key) => call(id(fnNames.get(key)!))) ?? [];
  const updated =
    ir.updated?.map((key) =>
      exprStmt(call(actions('observeNativeAction'), [call(id(fnNames.get(key)!))]))
    ) ?? [];
  const cleanup =
    ir.unmounted?.map((key) => call(id(fnNames.get(key)!), [actions('dispatchViewCleanup')])) ?? [];
  const beforeDispose =
    ir.beforeDispose?.map((key) =>
      exprStmt(call(actions('observeNativeAction'), [call(id(fnNames.get(key)!))]))
    ) ?? [];
  const deferDetach = Boolean(
    cleanup.length ||
    mounted.length ||
    focus ||
    scroll ||
    material ||
    overlay ||
    windowCap ||
    ir.capabilities.some(
      (cap) =>
        cap.kind === 'preferences' ||
        cap.kind === 'geometry' ||
        cap.kind === 'hitParticipation' ||
        cap.kind === 'motion' ||
        cap.kind === 'focusEntry' ||
        cap.kind === 'presence' ||
        cap.kind === 'positioning' ||
        cap.kind === 'focusScope' ||
        (cap.kind === 'boundary' && cap.meta?.observation === 'focus.move') ||
        cap.kind === 'focusRoving' ||
        cap.kind === 'contextMenuInput' ||
        cap.kind === 'axis'
    )
  );
  const epochFactory = () => {
    const reattachable = (cleanup.length || mounted.length) && host.reattachableRoot;
    const factory = id(
      imports.add(
        '@proto.ui/compiler/support/elements',
        ir.view.kind === 'slot' && !ctx.unit.description.hostRoot
          ? reattachable
            ? 'bindReattachableOwnerEpoch'
            : 'bindOwnerEpoch'
          : reattachable
            ? 'bindReattachableViewEpoch'
            : 'bindViewEpoch'
      )
    );
    return mounted.length
      ? call(id(imports.add('@proto.ui/compiler/support/elements', 'withMountConfirmation')), [
          factory,
        ])
      : factory;
  };
  const bind =
    viewGroups.length || cleanup.length || mounted.length
      ? {
          name: names.take('$bindView'),
          cleanup: cleanup.length > 0,
          mounted: mounted.length > 0,
          ...(deferDetach ? { deferDetach: true } : {}),
          initializer: call(epochFactory(), [
            viewGroups.length
              ? functionArrow([param(root), param(signal)], block(viewGroups))
              : id('undefined'),
            ...(cleanup.length
              ? [
                  arrow(
                    call(
                      actions(cleanup.length === 1 ? 'observeCallback' : 'observeNativeActions'),
                      cleanup
                    )
                  ),
                ]
              : mounted.length
                ? [id('undefined')]
                : []),
            ...(mounted.length
              ? [
                  f.createArrayLiteralExpression(
                    mounted.map((invoke) => arrow(call(actions('observeCallback'), [invoke])))
                  ),
                  ...(created.length && host.reattachableRoot ? [f.createTrue()] : []),
                ]
              : []),
          ]),
        }
      : undefined;
  if (bind && mounted.length && created.length && host.reattachableRoot)
    created.push(exprStmt(call(member(id(bind.name), 'created'))));
  if (bind || created.length || updated.length || beforeDispose.length || retire.length)
    ctx.lifecycle = {
      bind,
      created,
      ...(updated.length ? { updated } : {}),
      ...(beforeDispose.length ? { beforeDispose } : {}),
      retire,
    };
}
