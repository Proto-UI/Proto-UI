/** Vue native storage, VNode construction and lifecycle. No Proto IR or behavior traversal. */
import ts from 'typescript';
import type { LocalHostBinding } from '../emit/typescript-local.ts';
import { call, factory as f, member } from '../emit/typescript-ast.ts';
import { tsVariable as variable } from '../emit/typescript-flow.ts';
import { createVueHostState, prepareVueModule, registerInput, slotExpr, stmt } from './vue/ast.ts';
import { createVueDeclarationBinding } from './vue/declarations.ts';
import {
  bindContextInputs,
  bindContextKey,
  bindContextProvide,
  bindContextRead,
  bindPortal,
  createAnatomyHost,
} from './vue/context-and-parts.ts';
import {
  bindGeometryEffects,
  bindRender,
  bindSignal,
  bindStorage,
  bindStyleProjection,
  bindSync,
  bindWindowItem,
  bindWindowRenderItem,
  childVNodeExpr,
  createPublicOwner,
  createViewCommit,
  elementVNodeExpr,
  hasFallbackInput,
} from './vue/bindings.ts';
import { assembleVue3Module, vueInputFrame } from './vue/vue3-component.ts';
import { assembleVue2Module } from './vue/vue2-component.ts';

export type VueApi = typeof vue2LocalBinding | typeof vue3LocalBinding;

/** The two versions use the same language compiler; this binding chooses only SDK operations. */
function vueLocalBinding<const T extends { target: string; composition: boolean }>(api: T) {
  const legacy = !api.composition;
  const declarationBinding = createVueDeclarationBinding(legacy);
  const bind: LocalHostBinding = (context) => {
    const declare = declarationBinding({
      names: context.names,
      imports: context.imports,
      declarations: context.declarations,
    });
    const state = createVueHostState(context, legacy, declare, legacy ? undefined : vueInputFrame);
    return {
      inputAbsence: 'defined-value',
      dynamicGeometryRevision: true,
      reactiveInputSync: true,
      hasFallbackInput: (name) => hasFallbackInput(state, name),
      input: (spec) => registerInput(state, spec),
      signal: (spec) => bindSignal(state, spec),
      contextKey: (key, value, imported) => bindContextKey(state, key, value, imported),
      contextRead: (key, type, debugName, origin, optional) =>
        bindContextRead(state, key, type, debugName, origin, optional),
      contextProvide: (key, rendered, read) => bindContextProvide(state, key, rendered, read),
      contextInputs: () => bindContextInputs(state),
      styleProjection: (type, origin) => bindStyleProjection(state, type, origin),
      storage: (name, type, writable, hint) => bindStorage(state, name, type, writable, hint),
      slot: () => slotExpr(state),
      flattenSlots: true,
      windowRenderItem: () => bindWindowRenderItem(state),
      windowItem: (renderer, key) => bindWindowItem(renderer, key),
      anatomy: createAnatomyHost(state),
      // Vue 2 indexes keyed VNodes on a plain object; prefix keys to avoid prototype collisions.
      keyedChild: (component, key, entries = []) => childVNodeExpr(state, component, key, entries),
      child: (component, key, entries = []) => childVNodeExpr(state, component, key, entries),
      publicOwner: createPublicOwner(state),
      stable: (name, initializer) => variable(name, initializer),
      geometryEffects: (spec) => bindGeometryEffects(state, spec),
      sync: (dependencies, effect) => bindSync(state, dependencies, effect),
      render: (renderSetup, view, inputs) => bindRender(state, renderSetup, view, inputs),
      portal: (retainClosedContent) => bindPortal(state, retainClosedContent),
      viewCommit: createViewCommit(state),
      ...(state.hasEvents
        ? { inactive: f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, state.active) }
        : {}),
      ...(legacy ? { notify: () => stmt(call(member(state.vm, '$forceUpdate'))) } : {}),
      element: (tag, svg, attributes, kids) => elementVNodeExpr(state, tag, svg, attributes, kids),
      module(body, view, rootSlot, handle, lifetime) {
        const prepared = prepareVueModule(state, body, rootSlot, lifetime);
        return legacy
          ? assembleVue2Module(state, prepared, view, rootSlot, handle)
          : assembleVue3Module(state, prepared, view, handle);
      },
    };
  };
  return Object.freeze(Object.assign(bind, api, { declarations: declarationBinding }));
}

export const vue2LocalBinding = vueLocalBinding({ target: 'vue2', composition: false });
export const vue3LocalBinding = vueLocalBinding({ target: 'vue3', composition: true });
