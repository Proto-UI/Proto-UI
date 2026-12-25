/**
 * Flutter admission: Dart surface, extern-binding, topology, capability-operation, and
 * view-node decisions taken over the analyzed unit before the Dart printer runs.
 */
import {
  capabilityOf,
  componentBodies,
  lookupDataType,
  viewNodes,
  walkStmts,
  type ComponentBody,
  type SourceSpan,
  type SvgView,
  type ViewNode,
} from '../ir.ts';
import type { LoweredUnit } from '../middle.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { isOwnStyleVariable, refuseStyleVariables } from '../style-variables.ts';
import { planSvg, type SvgDrawing } from '../svg-drawing.ts';
import {
  FLUTTER_GLOBAL_EVENTS,
  supportsDartEffect,
  supportsDartOperation,
} from '../emit/dart-local.ts';
import { IDENT_RE } from '../emit/names.ts';
import { eventPropName } from './host-props.ts';
import {
  checkDartName,
  CLASS_RESERVED,
  DATA_MEMBERS,
  OBJECT_MEMBERS,
  dartMemberName,
  KEYWORDS,
  WIDGET_MEMBERS,
} from '../emit/dart-names.ts';
import {
  requireExternBinding,
  type FlutterBinding,
  type FlutterExternBindings,
} from './extern-bindings.ts';
import { admitNativeControlLabel } from './native-control-label.ts';
import { textChoices } from '../semantic/text-choices.ts';
import { reject, unsupportedHostName } from './validate.ts';

export interface FlutterAdmission {
  readonly claimed: ReadonlySet<string>;
  readonly externBindings: ReadonlyMap<string, FlutterBinding>;
  /** The drawing planned for each SVG root the host prints. */
  readonly drawings: ReadonlyMap<SvgView, SvgDrawing>;
}

export function checkFlutterTopology(body: ComponentBody): void {
  const seenParents = new Map<string, readonly [parent: number, key: string]>();
  let nextParent = 0;
  const walkChildren = (children: readonly ViewNode[], parentId: number): void => {
    for (const child of children) {
      if (child.kind === 'element') {
        walk(child);
      } else if (child.kind === 'child') {
        const prev = seenParents.get(child.component);
        if (prev && prev[0] !== parentId) {
          reject(
            'child-parent-topology',
            child.source,
            `Keyed child "${child.component}" spans distinct parent elements.`,
            [body.id, child.component, prev[1], child.key]
          );
        }
        seenParents.set(child.component, [parentId, child.key]);
      } else if (child.kind === 'view-choice') {
        walkChildren(child.whenTrue, parentId);
        walkChildren(child.whenFalse, parentId);
      }
    }
  };
  function walk(node: ViewNode): void {
    if (node.kind !== 'element') return;
    const parentId = nextParent++;
    walkChildren(node.children, parentId);
  }
  walk(body.view);
}

export function admitFlutter(
  unit: LoweredUnit,
  bindings?: FlutterExternBindings,
  shared: SharedModules = new Map()
): FlutterAdmission {
  const { ir } = unit;
  const allBodies = componentBodies(ir);

  // 1. Validate all top-level Dart declarations independent of component order.
  const claimed = new Map<string, string>();
  const claimTop = (name: string, owner: string, source: SourceSpan, ids: string[]) => {
    checkDartName(name, CLASS_RESERVED, 'Reserved Dart name.', source, ids);
    if (claimed.has(name)) {
      unsupportedHostName(
        'Flutter',
        name,
        source,
        `${claimed.get(name)!} already uses this top-level Dart name.`,
        ids
      );
    }
    claimed.set(name, owner);
  };
  for (const body of allBodies) {
    claimTop(body.name, 'Component', body.source, [body.id]);
    claimTop(`${body.name}State`, `State of ${body.name}`, body.source, [body.id]);
    claimTop(`${body.name}Handle`, `Handle of ${body.name}`, body.source, [body.id]);
  }
  for (const key of ir.keys) {
    if (key.exportName && !shared.has(key.binding.id))
      claimTop(key.exportName, 'Context key', key.binding.source, [key.binding.id]);
  }

  refuseStyleVariables('Flutter', unit.styleVariables, isOwnStyleVariable);

  // 2. Keep missing/invalid extern bindings distinct from unsupported probe semantics.
  const externBindings = new Map<string, FlutterBinding>();
  for (const reached of unit.reachedExterns) {
    if (reached.extern.intrinsic === 'delay') continue;
    const binding = requireExternBinding(
      reached.extern,
      'flutter',
      bindings,
      reached.source,
      reached.callPath
    );
    if (!IDENT_RE.test(binding.name) || KEYWORDS.has(binding.name)) {
      reject(
        'extern-unbound',
        reached.source,
        `Invalid Dart extern "${binding.name}".`,
        reached.callPath
      );
    }
    externBindings.set(reached.extern.binding.id, binding);
  }

  // 3. Validate Dart data-type shapes and member spellings.
  ir.types.forEach((dt, index) => {
    const type = `data:${index}`;
    if (dt.kind === 'presence') {
      if (lookupDataType(ir.types, dt.value)?.kind === 'presence') {
        reject('host-lowering', dt.source, 'Nested presence types are not supported on Flutter.', [
          type,
        ]);
      }
    } else if (dt.kind === 'record') {
      for (const field of dt.fields) {
        checkDartName(field.name, DATA_MEMBERS, 'Reserved data member.', field.source, [
          type,
          field.name,
        ]);
      }
    } else if (dt.kind === 'tagged') {
      checkDartName(dt.discriminant, DATA_MEMBERS, 'Reserved sealed member.', dt.source, [
        type,
        dt.discriminant,
      ]);
    }
  });

  const drawings = new Map<SvgView, SvgDrawing>();

  // 4. Validate each body's connections, topology, widget/handle surface, capOps, and views.
  for (const body of allBodies) {
    const analysis = unit.bodies.get(body.id)!;
    for (const connection of body.connections ?? []) {
      if (connection.scope && !FLUTTER_GLOBAL_EVENTS.has(connection.event)) {
        reject(
          'host-lowering',
          connection.source,
          'Flutter supports global pointer down/move/up/cancel and key down/up; this global event has no native lowering.',
          [body.id, connection.fn]
        );
      }
      if (connection.response && !connection.event.startsWith('key.')) {
        reject(
          'host-lowering',
          connection.source,
          'Flutter prevents the default of a key event only.',
          [body.id, connection.fn]
        );
      }
    }
    checkFlutterTopology(body);
    admitNativeControlLabel('Flutter', body, analysis.controlLabel, true);

    const widgetFields = new Set<string>();
    for (const prop of body.props) {
      if (analysis.reservedProps.some((reserved) => reserved === prop.name))
        unsupportedHostName(
          'Flutter',
          prop.name,
          prop.source,
          'A capability of this component already uses this Widget parameter.',
          [prop.id]
        );
      checkDartName(prop.name, WIDGET_MEMBERS, 'Reserved Widget member.', prop.source, [prop.id]);
      widgetFields.add(prop.name);
    }
    for (const sig of body.signals) {
      const cbName = eventPropName(sig.name);
      checkDartName(cbName, WIDGET_MEMBERS, 'Reserved Widget member.', sig.source, [sig.id]);
      if (widgetFields.has(cbName)) {
        unsupportedHostName(
          'Flutter',
          sig.name,
          sig.source,
          `Listener ${cbName} conflicts with Widget member.`,
          [sig.id]
        );
      }
      widgetFields.add(cbName);
    }

    for (const fn of body.behaviors) {
      if (!analysis.reachedBehaviors.has(fn.binding.id)) continue;
      for (const site of analysis.behaviors.get(fn.binding.id)?.capOpSites ?? []) {
        if (supportsDartOperation(site.cap, site.op)) continue;
        reject(
          'host-lowering',
          site.cap === 'text' && site.op === 'fold' ? body.source : (site.source ?? body.source),
          site.cap === 'text' && site.op === 'fold'
            ? 'Flutter does not yet bind Unicode NFKD folding and Mark removal.'
            : `Unsupported Flutter capability operation ${site.cap}.${site.op}.`,
          [body.id]
        );
      }
      walkStmts(fn.body, (stmt) => {
        if (stmt.kind !== 'commit') return;
        for (const effect of stmt.effects) {
          if (
            effect.kind === 'call' &&
            effect.effect === 'cap' &&
            !supportsDartEffect(effect.cap, effect.op)
          ) {
            reject(
              'host-lowering',
              effect.source,
              `Flutter does not implement ${effect.cap}.${effect.op}.`,
              [body.id]
            );
          }
        }
      });
    }

    for (const { key, target } of capabilityOf(body.capabilities, 'accessible')?.meta?.relations ??
      [])
      if (key !== 'controls' || typeof target !== 'object' || !('kind' in target))
        reject(
          'host-lowering',
          capabilityOf(body.capabilities, 'accessible')!.source,
          key === 'labelledBy'
            ? 'Flutter Semantics has no labelledBy relation.'
            : `Flutter Semantics relates a part only to the parts it controls; it has no ${key} relation here.`,
          [body.id]
        );

    const entry = capabilityOf(body.capabilities, 'focusEntry');
    if (entry && capabilityOf(body.capabilities, 'focus'))
      reject(
        'host-lowering',
        entry.source,
        'Flutter does not implement focusEntry on a root that is already a tab stop.',
        [body.id]
      );
    const accessible = capabilityOf(body.capabilities, 'accessible');
    const liveInput = accessible?.inputs.find((input) => input.name === 'live');
    if (liveInput) {
      const choices = textChoices(ir.types, body)(liveInput.fn);
      if (!choices || [...choices].some((value) => value !== 'off' && value !== 'polite'))
        reject(
          'host-lowering',
          liveInput.source,
          'Flutter Semantics liveRegion is polite only and cannot express accessible live assertive.',
          [body.id, liveInput.fn]
        );
    }
    if (accessible?.meta?.role === 'switch') {
      const checked = accessible.inputs.find((input) => input.name === 'checked');
      const checkedType = checked
        ? body.behaviors.find((fn) => fn.binding.id === checked.fn)?.binding.type
        : undefined;
      if (checkedType !== 'bool')
        reject(
          'host-lowering',
          accessible.source,
          'A Flutter switch needs a boolean checked state.',
          [body.id]
        );
    }
    if (accessible?.meta?.role === 'progressbar') {
      const missingRange = ['valueNow', 'valueMin', 'valueMax'].filter(
        (name) => !accessible.inputs.some((input) => input.name === name)
      );
      if (missingRange.length)
        reject(
          'host-lowering',
          accessible.source,
          `A Flutter progressbar needs ${missingRange.join(', ')}.`,
          [body.id]
        );
    }
    // `SemanticsRole.tab` asserts both.
    if (accessible?.meta?.role === 'tab') {
      const missing = !accessible.inputs.some((input) => input.name === 'selected')
        ? 'a selected state'
        : !accessible.callback &&
            !body.connections?.some((connection) => connection.event === 'press.commit')
          ? 'an activation'
          : undefined;
      if (missing)
        reject('host-lowering', accessible.source, `A Flutter tab needs ${missing}.`, [body.id]);
    }
    if (accessible?.meta?.parts && accessible.meta.parts.length > 1)
      reject(
        'host-lowering',
        accessible.source,
        'Flutter Semantics has one identifier, so a component is the accessible part of one family.',
        [body.id]
      );
    for (const { target } of accessible?.meta?.relations ?? []) {
      if (typeof target !== 'object' || !('kind' in target)) continue;
      const claims = body.capabilities.some(
        (cap) => cap.kind === 'anatomy' && cap.meta?.role && cap.meta.family === target.family
      );
      if (!claims)
        reject(
          'host-lowering',
          accessible!.source,
          'Flutter finds a related part through the family that this component claims a role in, and it claims none here.',
          [body.id, target.family]
        );
    }
    // The tree is locked while Flutter unmounts, and a part that leaves with its root has nobody to
    // call once the frame is over.
    for (const id of body.unmounted ?? [])
      if (analysis.partActions.get(id) === 'calls')
        reject(
          'host-lowering',
          body.behaviors.find((fn) => fn.binding.id === id)!.binding.source,
          'Flutter cannot call another part from onUnmounted.',
          [body.id, id]
        );

    const hasTextControl = Boolean(capabilityOf(body.capabilities, 'text-control'));
    const hasImageView = Boolean(capabilityOf(body.capabilities, 'image-view'));
    const material = capabilityOf(body.capabilities, 'material');
    if (material) {
      const source = material.meta?.material?.source?.kind ?? 'in-app-backdrop';
      if (source !== 'in-app-backdrop') {
        reject(
          'host-lowering',
          material.source,
          source === 'behind-window'
            ? 'Flutter: glass cannot show what is behind the window.'
            : 'Flutter: glass reads only the live in-app backdrop, not a named owned scene.',
          [body.id]
        );
      }
      if (material.meta?.material?.content === 'follows-glass')
        reject(
          'host-lowering',
          material.source,
          'Flutter: glass keeps the scheme of the theme and does not turn its content with its appearance.',
          [body.id]
        );
      for (const cap of body.capabilities) {
        if (cap.kind !== 'material-rule') continue;
        const candidate = cap.meta?.candidate;
        const reason =
          candidate?.intent === 'adaptive-blur'
            ? 'Flutter: adaptive blur is not drawn by the Liquid Glass model.'
            : candidate?.fade
              ? 'Flutter: glass and the fill of the style do not fade into each other.'
              : candidate?.minify
                ? 'Flutter: glass does not shrink what it shows of its backdrop.'
                : candidate?.variant === 'lens'
                  ? 'Flutter: the lens of a held control is not drawn by the glass material binding.'
                  : candidate?.tint === 'style-fill' &&
                      candidate?.variant !== undefined &&
                      candidate?.variant !== 'regular'
                    ? 'Flutter: style-fill tint requires the regular glass variant.'
                    : undefined;
        if (reason) reject('host-lowering', cap.source, reason, [body.id]);
      }
    }
    const planGeometry = (node: ViewNode): void => {
      const fail = (source: SourceSpan, message: string) =>
        reject('host-lowering', source, `Flutter: ${message}`, [body.id]);
      if (node.kind === 'svg' && node.tag === 'svg') drawings.set(node, planSvg(body, node, fail));
      else if (node.kind === 'svg' || node.kind === 'geometry-choice')
        fail(node.source, 'SVG geometry outside view.svg.root has no viewport to draw in.');
      else if (node.kind === 'element') node.children.forEach(planGeometry);
      else if (node.kind === 'view-choice') {
        node.whenTrue.forEach(planGeometry);
        node.whenFalse.forEach(planGeometry);
      }
    };
    planGeometry(body.view);
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'element' && node.tabIndex !== undefined) {
        reject('host-lowering', node.source, 'Focus tabIndex is not supported on Flutter.', [
          body.id,
        ]);
      }
      if (
        node.kind === 'element' &&
        node.tag === 'native-control' &&
        !hasTextControl &&
        !hasImageView
      ) {
        reject('host-lowering', node.source, 'Flutter has no widget for this native control.', [
          body.id,
        ]);
      }
    }

    const focusCap = capabilityOf(body.capabilities, 'focus');
    const focusCommand =
      typeof focusCap?.meta?.command === 'string' ? focusCap.meta.command : undefined;
    const blurCommand =
      typeof focusCap?.meta?.blurCommand === 'string' ? focusCap.meta.blurCommand : undefined;
    if (
      body.projections.length + body.actions.length > 0 ||
      Boolean(focusCommand) ||
      Boolean(blurCommand)
    ) {
      const behaviorsById = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
      const seenHandle = new Set<string>();
      const checkHandle = (exposed: string, fnId: string) => {
        const name = dartMemberName(exposed);
        const source = behaviorsById.get(fnId)?.binding.source ?? body.source;
        checkDartName(name, OBJECT_MEMBERS, 'Reserved Object member.', source, [fnId]);
        if (seenHandle.has(name))
          unsupportedHostName('Flutter', name, source, 'Duplicate Handle member.', [fnId]);
        seenHandle.add(name);
      };
      for (const proj of body.projections) checkHandle(proj.name, proj.fn);
      for (const act of body.actions) checkHandle(act.name, act.fn);
      if (focusCommand) checkHandle(focusCommand, body.id);
      if (blurCommand) checkHandle(blurCommand, body.id);
    }
  }

  return { claimed: new Set(claimed.keys()), externBindings, drawings };
}
