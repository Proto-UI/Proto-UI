/** Flutter target emit options (the legacy Dart string emitter has been retired). */
import type { FlutterExternBindings } from '../targets/extern-bindings.ts';

export type { FlutterExternBindings };
export interface EmitFlutterOptions {
  readonly support?: string;
  readonly bindings?: FlutterExternBindings;
}
