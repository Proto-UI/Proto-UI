/** Flutter / Dart target entry point over Structured HIR (IR_VERSION). */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printLibrary } from '../emit/dart-ast.ts';
import { supportsDartModule } from '../emit/dart-local.ts';
import { lowerFlutterLibrary } from '../hosts/flutter.ts';
import { admitFlutter } from './flutter-admission.ts';
import type { FlutterExternBindings } from './extern-bindings.ts';
import { reject } from './validate.ts';

export type { FlutterExternBindings };
export interface EmitFlutterOptions {
  readonly support?: string;
  readonly bindings?: FlutterExternBindings;
}

export function emitFlutter(authored: ComponentIR, options: EmitFlutterOptions = {}): string {
  const unit = analyzeComponent(authored, 'flutter');
  const admitted = admitFlutter(unit, options.bindings);
  if (!supportsDartModule(unit)) {
    reject(
      'host-lowering',
      authored.source,
      'The flutter target has no legacy fallback for this component.'
    );
  }
  return printLibrary(lowerFlutterLibrary(unit, admitted, options.support));
}
