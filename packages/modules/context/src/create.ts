import { createModule, defineModule } from '@proto.ui/module-base';
import type { ModuleFactoryArgs } from '@proto.ui/module-base';

import type { ContextFacade, ContextModule, ContextPort } from './types';
import { ContextModuleImpl } from './impl';

export function createContextModule(ctx: ModuleFactoryArgs): ContextModule {
  const { init, caps, deps } = ctx;

  return createModule<'context', 'singleton', ContextFacade, ContextPort>({
    name: 'context',
    scope: 'singleton',
    init,
    caps,
    deps,
    build: ({ init, caps }) => {
      const impl = new ContextModuleImpl(caps, init.prototypeName);

      return {
        facade: {
          provide: (key, value) => impl.provide(key, value),
          subscribe: (key, cb) => impl.subscribe(key, cb),
          trySubscribe: (key, cb) => impl.trySubscribe(key, cb),
          trySubscribeAncestor: (key, cb) => impl.trySubscribeAncestor(key, cb),

          read: (key) => impl.read(key),
          tryRead: (key) => impl.tryRead(key),
          tryReadAncestor: (key) => impl.tryReadAncestor(key),
          readProvider: (key) => impl.readProvider(key),
          tryReadProvider: (key) => impl.tryReadProvider(key),
          update: (key, next) => impl.update(key, next),
          tryUpdate: (key, next) => impl.tryUpdate(key, next),
          updateProvider: (key, next) => impl.updateProvider(key, next),
          tryUpdateProvider: (key, next) => impl.tryUpdateProvider(key, next),
        },
        hooks: {
          onProtoPhase: (p) => impl.onProtoPhase(p),
          dispose: () => impl.dispose(),
        },
        port: {
          setCallbackDispatcher: (dispatch) => impl.setCallbackDispatcher(dispatch),
          resolveScope: (...args) => impl.resolveScope(...args),
          dumpProviders: () => impl.portDumpProviders(),
          dumpSubscriptions: () => impl.portDumpSubscriptions(),
          dumpCallbackQueue: () => impl.portDumpCallbackQueue(),
        },
      };
    },
  });
}

export const ContextModuleDef = defineModule({
  name: 'context',
  resourceOwnership: 'instance',
  deps: [],
  create: createContextModule,
});
