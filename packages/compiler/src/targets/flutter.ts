/** Flutter / Dart target entry point over Structured HIR v6. */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printLibrary } from '../emit/dart-ast.ts';
import { supportsDartModule } from '../emit/dart-local.ts';
import type { EmitFlutterOptions } from '../emit/flutter.ts';
import { lowerFlutterLibrary } from '../hosts/flutter.ts';
import { admitFlutter } from './flutter-admission.ts';
import { reject } from './validate.ts';

export type { EmitFlutterOptions, FlutterExternBindings } from '../emit/flutter.ts';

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
