import { runAllSteps } from '@proto.ui/core/internal';
import type { StatePort } from '@proto.ui/module-state';
import type { AnatomyPort } from '@proto.ui/module-anatomy';
import { ContextMenuInputModuleImpl } from './context-menu-input';
import { GeometryAuthoringModuleImpl } from './geometry-authoring';
import { createModule, defineModule, type ModuleFactoryArgs } from '@proto.ui/module-base';
import { PositioningModuleImpl } from './impl';
import type { PositioningFacade, PositioningModule, PositioningPort } from './types';

export function createPositioningModule(ctx: ModuleFactoryArgs): PositioningModule {
  const { init, caps, deps } = ctx;
  const impl = new PositioningModuleImpl(caps, deps.requirePort<StatePort>('state'));
  const input = new ContextMenuInputModuleImpl(caps, deps.requirePort<AnatomyPort>('anatomy'));
  const geometry = new GeometryAuthoringModuleImpl(caps);

  return createModule<'positioning', 'instance', PositioningFacade, PositioningPort>({
    name: 'positioning',
    scope: 'instance',
    init,
    caps,
    deps,
    build: () => ({
      facade: {
        declareContextMenuInput: () => input.declare(),
        declareGeometry: (options) => geometry.declare(options),
        getAnchoredPosition: () => impl.handle,
        getAvailableSpace: () => impl.availableHandle,
      },
      port: {
        setCallbackDispatcher: (dispatch) => {
          impl.setCallbackDispatcher(dispatch);
          geometry.setCallbackDispatcher(dispatch);
        },
        getAnchoredPosition: () => impl.handle,
        getAvailableSpace: () => impl.availableHandle,
      },
      hooks: {
        onProtoPhase: (phase) => {
          impl.onProtoPhase(phase);
          geometry.onProtoPhase(phase);
        },
        onMountPhase: (phase, epoch) => {
          input.onMountPhase(phase, epoch);
          geometry.onMountPhase(phase, epoch);
        },
        afterRenderCommit: () => geometry.afterRenderCommit(),
        dispose: () =>
          runAllSteps([() => input.dispose(), () => geometry.dispose(), () => impl.dispose()]),
      },
    }),
  }) as PositioningModule;
}

export const PositioningModuleDef = defineModule({
  name: 'positioning',
  resourceOwnership: 'mixed',
  deps: ['anatomy', 'state'],
  create: createPositioningModule,
});
