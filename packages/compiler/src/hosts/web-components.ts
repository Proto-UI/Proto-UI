/** Custom-element binding for an already compiled local TypeScript module. */
import type { LocalHost, LocalHostContext } from '../emit/typescript-local.ts';
import { call, member } from '../emit/typescript-ast.ts';
import { tsVariable as variable } from '../emit/typescript-flow.ts';
import { priv } from './web-components/ast.ts';
import { eventDeclarations, webComponentsDeclarations } from './web-components/surface.ts';
import {
  capturedHost,
  createWcHostState,
  notifyHost,
  publishProvider,
  registerInput,
} from './web-components/state.ts';
import {
  bindContextKey,
  bindContextProvide,
  bindContextRead,
  createAnatomyHost,
} from './web-components/context-and-anatomy.ts';
import {
  bindChild,
  bindElement,
  bindGeometryEffects,
  bindKeyedChild,
  bindPortal,
  bindRender,
  bindSignal,
  bindSlot,
  bindStorage,
  bindStyleProjection,
  bindSurfaceClass,
  bindSync,
  bindViewChoice,
  bindWindowRenderItem,
  bindWindowTrack,
  createPublicOwner,
  createViewCommit,
} from './web-components/bindings.ts';
import { assembleWebComponentModule } from './web-components/class-assembly.ts';

export { WEB_COMPONENT_GLOBALS } from './web-components/ast.ts';
export {
  validateWebComponentsSurface,
  webComponentsBlocker,
  webComponentsDeclarations,
} from './web-components/surface.ts';
export { nativeButtonLocalBinding } from './web-components/native-button.ts';

export function webComponentsLocalBinding(context: LocalHostContext): LocalHost {
  const declare = webComponentsDeclarations({
    names: context.names,
    imports: context.imports,
    declarations: context.declarations,
  });
  const state = createWcHostState(context, declare);
  return {
    inputAbsence: 'defined-value',
    dynamicGeometryRevision: true,
    hasFallbackInput: (name) => priv(state.fallbackSetFields.get(name)!),
    input: (spec) => registerInput(state, spec),
    signal: (spec, _component) => bindSignal(state, spec),
    render: (setup, view, inputs) => bindRender(state, setup, view, inputs),
    declarations: () => [
      ...(state.signals.length
        ? eventDeclarations(
            state.localName,
            state.names.take(`${state.localName}Events`),
            state.names.take(`${state.localName}Key`),
            state.signals
          )
        : []),
    ],
    contextKey: (key, value, imported) => bindContextKey(state, key, value, imported),
    contextRead: (key, type, debugName, origin, optional) =>
      bindContextRead(state, key, type, debugName, origin, optional),
    contextInputs: () => call(state.ownerReader!),
    contextProvide: (key, _rendered, read, meta) => bindContextProvide(state, key, read, meta),
    styleProjection: (type, origin) => bindStyleProjection(state, type, origin),
    slot: (attributes) => bindSlot(state, attributes),
    ...(context.callerClass ? { rootClassName: () => bindSurfaceClass(state) } : {}),
    viewChoice: (condition, whenTrue, whenFalse) =>
      bindViewChoice(state, condition, whenTrue, whenFalse),
    windowRenderItem: () => bindWindowRenderItem(state),
    windowTrack: (window, renderer) => bindWindowTrack(state, window, renderer),
    anatomy: createAnatomyHost(state),
    stable: (name, initializer) => variable(name, initializer),
    geometryEffects: (effects) => bindGeometryEffects(state, effects),
    viewCommit: createViewCommit(state),
    portal: (retainClosedContent) => bindPortal(state, retainClosedContent),
    sync: (dependencies, effect, onRender) => bindSync(state, dependencies, effect, onRender),
    publicOwner: createPublicOwner(state, context.providesInputs),
    publishProvider: (index) => publishProvider(state, index, capturedHost(state)),
    storage: (name, type, writable, _hint, select) =>
      bindStorage(state, name, type, writable, select),
    inactive: state.detached,
    methodConnected: () => member(capturedHost(state), 'isConnected'),
    notify: () => notifyHost(state),
    element: (tag, svg, attributes, children) => bindElement(state, tag, svg, attributes, children),
    keyedChild: (component, key, props = []) => bindKeyedChild(state, component, key, props),
    child: (component, key, props = []) => bindChild(state, component, key, props),
    module: (body, view, rootSlot, handle, lifecycle, passThrough) =>
      assembleWebComponentModule(state, body, view, rootSlot, handle, lifecycle, passThrough),
  };
}
