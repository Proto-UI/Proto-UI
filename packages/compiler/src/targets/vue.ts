import type { VueApi } from '../hosts/vue.ts';
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitVueModule, type EmitVueOptions } from '../emit/vue.ts';
import { validateVueProps } from './host-props.ts';

const VUE_RESERVED_GLOBALS = ['Error', 'RangeError', 'Boolean', 'globalThis'];

export function emitVue(authored: ComponentIR, host: VueApi, options: EmitVueOptions): string {
  const unit = analyzeComponent(authored, host.target);
  const native = lowerLocalModule(unit, host, {
    validate: (body, analysis) => validateVueProps(body, analysis, host),
    localName: options.componentName,
    bindings: options.bindings,
    capabilities: [
      'scroll',
      'overlay',
      'positioning',
      'focusScope',
      'axis',
      'file-picker',
      'image-view',
      'text-control',
      'accessible',
      'control-label',
      'geometry',
      'presence',
      'boundary',
      'window',
      'preferences',
      'material',
      'material-rule',
    ],
    trustedHostTypes: options.trustedHostTypes,
    keyedChildren: true,
    slotRoot: true,
    anatomy: true,
    reservedGlobals: VUE_RESERVED_GLOBALS,
  });
  return native ? printFile(native) : emitVueModule(unit, host, options);
}
