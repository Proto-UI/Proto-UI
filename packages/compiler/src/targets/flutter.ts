/** Flutter / Dart target entry point over Structured HIR v6. */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printLibrary } from '../emit/dart-ast.ts';
import { supportsDartModule } from '../emit/dart-local.ts';
import { emitFlutterModule, type EmitFlutterOptions } from '../emit/flutter.ts';
import { lowerFlutterLibrary } from '../hosts/flutter.ts';
import { admitFlutter } from './flutter-admission.ts';

export type { EmitFlutterOptions, FlutterExternBindings } from '../emit/flutter.ts';

export function emitFlutter(authored: ComponentIR, options: EmitFlutterOptions = {}): string {
  const unit = analyzeComponent(authored, 'flutter');
  if (supportsDartModule(unit)) {
    return printLibrary(lowerFlutterLibrary(unit, options.support));
  }
  const admitted = admitFlutter(unit, options.bindings);
  return emitFlutterModule(unit, admitted, options);
}
