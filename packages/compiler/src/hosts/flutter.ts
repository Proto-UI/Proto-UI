/**
 * Flutter host for the native Dart lowering: a StatefulWidget whose constructor carries the
 * inputs and listeners, a State that owns the fields and behaviors, and a Handle exposing
 * projections and actions while the State is mounted. A body with fixed-instance inputs reads
 * every input from the last widget whose update it accepted.
 */

import type { Library } from '../emit/dart-ast.ts';
import type { LoweredUnit } from '../middle.ts';
import type { FlutterAdmission } from '../targets/flutter-admission.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { buildFlutterLibrary, setupFlutterLibrary } from './flutter/library-setup.ts';
import { lowerFlutterBody } from './flutter/library-body.ts';

const EMPTY_ADMISSION: FlutterAdmission = {
  claimed: new Set(),
  externBindings: new Map(),
  drawings: new Map(),
};

/** The unit as one Dart library; `support` is the import path of the Flutter support library. */
export function lowerFlutterLibrary(
  unit: LoweredUnit,
  admitted: FlutterAdmission = EMPTY_ADMISSION,
  support = 'proto_support.dart',
  shared: SharedModules = new Map()
): Library {
  const setup = setupFlutterLibrary(unit, admitted, shared);
  const bodyDecls = setup.allBodies.flatMap((body) => lowerFlutterBody(setup, body));
  return buildFlutterLibrary(setup, bodyDecls, support);
}
