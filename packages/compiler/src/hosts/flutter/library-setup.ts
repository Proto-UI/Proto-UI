/**
 * Flutter library setup: top-level name claims, Context key allocation, shared lowering context,
 * and final Dart library imports and declarations.
 */
import { componentBodies, type ComponentBody, type SourceSpan, type ValueType } from '../../ir.ts';
import type { LoweredUnit } from '../../middle.ts';
import { NameAllocator } from '../../emit/names.ts';
import type { Decl, Expr, Library } from '../../emit/dart-ast.ts';
import { createDartData } from '../../emit/dart-local.ts';
import { checkDartName, CLASS_RESERVED } from '../../emit/dart-names.ts';
import { checkFlutterTopology, type FlutterAdmission } from '../../targets/flutter-admission.ts';
import { unsupportedHostName } from '../../targets/validate.ts';
import type { SharedModules } from '../../shared-declarations.ts';
import { contextKeyDecls, flutterDeclarations } from '../flutter-parts.ts';
import { FLUTTER_SVG_NAMES } from '../flutter-svg.ts';
import {
  call,
  member,
  name,
  UNRESERVED,
  type FlutterImportFlags,
  type FlutterLibraryContext,
} from './ast.ts';

function claimLibraryTopNames(
  unit: LoweredUnit,
  allBodies: readonly ComponentBody[],
  shared: SharedModules
): Map<string, string> {
  const ir = unit.ir;
  const claimed = new Map<string, string>();
  const claimTop = (n: string, owner: string, source: SourceSpan, ids: string[]) => {
    checkDartName(n, CLASS_RESERVED, 'Reserved Dart name.', source, ids);
    if (claimed.has(n))
      unsupportedHostName(
        'Flutter',
        n,
        source,
        `${claimed.get(n)!} already uses this top-level Dart name.`,
        ids
      );
    claimed.set(n, owner);
  };
  for (const body of allBodies) {
    claimTop(body.name, 'Component', body.source, [body.id]);
    claimTop(`${body.name}State`, `State of ${body.name}`, body.source, [body.id]);
    claimTop(`${body.name}Handle`, `Handle of ${body.name}`, body.source, [body.id]);
    checkFlutterTopology(body);
  }
  for (const key of ir.keys)
    if (key.exportName && !shared.has(key.binding.id))
      claimTop(key.exportName, 'Context key', key.binding.source, [key.binding.id]);
  return claimed;
}

function allocateContextKeys(
  ir: LoweredUnit['ir'],
  topNames: NameAllocator,
  allBodies: readonly ComponentBody[],
  shared: SharedModules
) {
  const referencedKeys = new Set(
    allBodies.flatMap((body) => [
      ...body.consumes.map((c) => c.key),
      ...body.provides.map((p) => p.key),
    ])
  );
  const contextKeys: {
    id: string;
    marker: string;
    constName: string;
    debugName: string;
    type: ValueType;
  }[] = [];
  const contextKeyName = new Map<string, string>();
  ir.keys.forEach((key, idx) => {
    if (shared.has(key.binding.id)) return;
    if (!key.exportName && !referencedKeys.has(key.binding.id)) return;
    const marker = key.exportName
      ? topNames.take(`${ir.name}Context${idx}`)
      : `_${topNames.take(`ContextMarker${idx}`)}`;
    const constName = key.exportName ?? `_${topNames.take(`contextKey${idx}`)}`;
    contextKeyName.set(key.binding.id, constName);
    contextKeys.push({
      id: key.binding.id,
      marker,
      constName,
      debugName: key.debugName,
      type: key.binding.type,
    });
  });
  return { contextKeys, contextKeyName };
}

export interface FlutterLibrarySetup {
  readonly allBodies: readonly ComponentBody[];
  readonly contextKeys: ReturnType<typeof allocateContextKeys>['contextKeys'];
  readonly omittedSentinelType: string;
  readonly externNames: Map<string, Expr>;
  readonly externImports: Map<string, string>;
  readonly useSupport: (n: string) => string;
  readonly lib: FlutterLibraryContext;
}

export function setupFlutterLibrary(
  unit: LoweredUnit,
  admitted: FlutterAdmission,
  shared: SharedModules
): FlutterLibrarySetup {
  const ir = unit.ir;
  const allBodies = componentBodies(ir);
  const bodiesById = new Map(allBodies.map((body) => [body.id, body]));
  const claimed = claimLibraryTopNames(unit, allBodies, shared);
  const topNames = new NameAllocator([...CLASS_RESERVED, ...claimed.keys()]);
  const { contextKeys, contextKeyName } = allocateContextKeys(ir, topNames, allBodies, shared);
  // A component or exported key named like a widget the tree uses reaches Flutter through a prefix.
  const spelled = new Set([...UNRESERVED, ...(admitted.drawings.size ? FLUTTER_SVG_NAMES : [])]);
  const prefix = [...claimed.keys()].some((n) => spelled.has(n)) ? topNames.take('widgets') : '';
  const fw = (n: string) => (prefix ? `${prefix}.${n}` : n);
  const shrink: Expr = {
    kind: 'call',
    const: true,
    fn: member(name(fw('SizedBox')), 'shrink'),
    args: [],
  };

  // Allocate extern import prefixes on topNames so locals and data classes cannot shadow them.
  const externNames = new Map<string, Expr>();
  const externImports = new Map<string, string>();
  for (const [id, binding] of admitted.externBindings) {
    let extPrefix = externImports.get(binding.import);
    if (!extPrefix) {
      extPrefix = topNames.take(`extern${externImports.size}`);
      externImports.set(binding.import, extPrefix);
    }
    externNames.set(id, member(name(extPrefix), binding.name));
  }

  const hasAnyFallback = allBodies.some((body) => body.props.some((p) => p.empty));
  const omittedSentinelType = hasAnyFallback ? topNames.take('PuiOmitted') : '';
  const omittedSentinel = hasAnyFallback ? `_${topNames.take('puiOmitted')}` : '';
  const flags: FlutterImportFlags = {
    usesSupport: false,
    usesGlass: false,
    usesText: false,
    usesNumber: false,
    usesOverlay: false,
    usesScroll: false,
    usesMaterial: false,
    usesServices: false,
    usesGestures: false,
    usesSemantics: false,
    emitsCasts: false,
  };
  const useSupport = (n: string) => {
    if (TEXT_SUPPORT.has(n)) flags.usesText = true;
    else if (NUMBER_SUPPORT.has(n)) flags.usesNumber = true;
    else if (SCROLL_SUPPORT.has(n)) flags.usesScroll = true;
    else if (OVERLAY_SUPPORT.has(n)) flags.usesOverlay = true;
    else flags.usesSupport = true;
    return n;
  };
  const declarations = flutterDeclarations(unit, shared, topNames, useSupport);
  const contextKey = (id: string) => declarations.key(id) ?? contextKeyName.get(id)!;
  const topReserved = [
    ...claimed.keys(),
    ...(prefix ? [prefix] : []),
    ...(omittedSentinelType ? [omittedSentinelType] : []),
    ...(omittedSentinel ? [omittedSentinel] : []),
    ...contextKeys.flatMap((k) => [k.marker, k.constName]),
    ...externImports.values(),
    ...declarations.names,
  ];
  const sharedData = createDartData(ir, topReserved, useSupport, declarations.types);
  const lib: FlutterLibraryContext = {
    unit,
    admitted,
    bodiesById,
    topNames,
    prefix,
    fw,
    shrink,
    omittedSentinel,
    flags,
    declarations,
    contextKey,
    topReserved,
    sharedData,
  };
  return {
    allBodies,
    contextKeys,
    omittedSentinelType,
    externNames,
    externImports,
    useSupport,
    lib,
  };
}

/** What `proto_text.dart` declares. */
const TEXT_SUPPORT = new Set([
  'ProtoDateOptions',
  'protoFoldText',
  'protoFormatDate',
  'protoPartsMatchPrefix',
]);

/** What `proto_number.dart` declares. */
const NUMBER_SUPPORT = new Set([
  'ProtoNumberOptions',
  'protoCanFormat',
  'protoNumberFrom',
  'protoNumberText',
]);

/** What `proto_scroll.dart` declares. */
const SCROLL_SUPPORT = new Set([
  'ProtoScroll',
  'ProtoScrollLine',
  'ProtoScrollMoves',
  'ProtoScrollThumb',
  'ProtoScrollbar',
  'ProtoScrollbars',
]);

/** What `proto_overlay.dart` declares. An application adds that file only when a part needs it. */
const OVERLAY_SUPPORT = new Set([
  'ProtoTargetAlignment',
  'ProtoContextMenuInput',
  'ProtoEdgePanel',
  'ProtoFocusOutside',
  'ProtoLayer',
  'ProtoLayerFocus',
  'ProtoLimit',
  'ProtoOverlay',
  'ProtoPathChannel',
  'ProtoPathLength',
  'ProtoPathShift',
  'ProtoPosition',
  'ProtoPresence',
  'ProtoPresenceControls',
  'ProtoPresenceMove',
  'ProtoPresencePath',
  'ProtoPresenceSample',
]);

export function buildFlutterLibrary(
  setup: FlutterLibrarySetup,
  bodyDecls: Decl[],
  support: string
): Library {
  const { lib, contextKeys, omittedSentinelType, externImports, useSupport } = setup;
  const { flags, prefix, omittedSentinel, declarations, sharedData } = lib;
  // Nominal Context keys: marker classes and top-level ProtoContextKey constants.
  const contextDecls: Decl[] = [];
  for (const key of contextKeys)
    contextDecls.push(...contextKeyDecls({ ...key, name: key.constName }, sharedData, useSupport));
  const beside = (file: string) =>
    support.endsWith('proto_support.dart')
      ? `${support.slice(0, -'proto_support.dart'.length)}${file}`
      : file;
  const partDecls = declarations.decls((t) => sharedData.type(t));

  return {
    ...(flags.emitsCasts
      ? {
          header: [
            'Preserve explicit union casts; Dart can narrow some branches more than the IR.',
            'ignore_for_file: unnecessary_cast',
          ],
        }
      : {}),
    imports: [
      ...(flags.usesGestures ? [{ uri: 'package:flutter/gestures.dart' }] : []),
      ...(flags.usesMaterial
        ? [{ uri: 'package:flutter/material.dart', ...(prefix ? { as: prefix } : {}) }]
        : []),
      ...(flags.usesSemantics ? [{ uri: 'package:flutter/semantics.dart' }] : []),
      ...(flags.usesServices ? [{ uri: 'package:flutter/services.dart' }] : []),
      ...(!flags.usesMaterial
        ? [{ uri: 'package:flutter/widgets.dart', ...(prefix ? { as: prefix } : {}) }]
        : []),
      ...(flags.usesSupport ? [{ uri: support }] : []),
      ...(flags.usesScroll ? [{ uri: beside('proto_scroll.dart') }] : []),
      ...(flags.usesOverlay ? [{ uri: beside('proto_overlay.dart') }] : []),
      ...(flags.usesText ? [{ uri: beside('proto_text.dart') }] : []),
      ...(flags.usesNumber ? [{ uri: beside('proto_number.dart') }] : []),
      ...(flags.usesGlass ? [{ uri: beside('proto_glass.dart') }] : []),
      ...declarations.imports(),
      ...[...externImports].map(([uri, as]) => ({ uri, as })),
    ],
    decls: [
      ...(omittedSentinel
        ? [
            {
              kind: 'class' as const,
              modifier: 'final' as const,
              name: omittedSentinelType,
              members: [
                {
                  kind: 'ctor' as const,
                  const: true,
                  selector: '_',
                  params: [],
                },
              ],
            },
            {
              kind: 'const' as const,
              name: omittedSentinel,
              type: { name: omittedSentinelType },
              init: call(name(`${omittedSentinelType}._`), []),
            },
          ]
        : []),
      ...sharedData.decls(),
      ...contextDecls,
      ...partDecls,
      ...bodyDecls,
    ],
  };
}
