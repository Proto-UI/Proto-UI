/** Flutter / Dart target entry point over Structured HIR (IR_VERSION). */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printLibrary } from '../emit/dart-ast.ts';
import { supportsDartModule } from '../emit/dart-local.ts';
import { lowerFlutterLibrary } from '../hosts/flutter.ts';
import { lowerFlutterDeclaration } from '../hosts/flutter-parts.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { admitFlutter } from './flutter-admission.ts';
import type { FlutterExternBindings } from './extern-bindings.ts';
import { reject, type EmitWarningOptions } from './validate.ts';

export type { FlutterExternBindings };
export interface EmitFlutterOptions extends EmitWarningOptions {
  readonly support?: string;
  readonly bindings?: FlutterExternBindings;
  /** Libraries that declare a Context key or anatomy family of this component, by its id. */
  readonly shared?: SharedModules;
}

export function emitFlutter(authored: ComponentIR, options: EmitFlutterOptions = {}): string {
  const unit = analyzeComponent(authored, 'flutter', options.onWarning);
  const admitted = admitFlutter(unit, options.bindings, options.shared);
  if (!supportsDartModule(unit)) {
    reject(
      'host-lowering',
      authored.source,
      'The flutter target does not lower this component yet.'
    );
  }
  return printLibrary(lowerFlutterLibrary(unit, admitted, options.support, options.shared));
}

/** Emit the library that declares one Context key or anatomy family of `authored`. */
export function emitFlutterDeclaration(
  authored: ComponentIR,
  declaration: string,
  options: Pick<EmitFlutterOptions, 'support'> = {}
): string {
  return printLibrary(lowerFlutterDeclaration(authored, declaration, options.support));
}
