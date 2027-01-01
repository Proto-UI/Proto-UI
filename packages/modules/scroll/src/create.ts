import type { ScrollSurfaceHandle } from '@proto.ui/core';
import type { AuthoringScroll } from '@proto.ui/core/internal';
import { createModule, defineModule, type ModuleFactoryArgs } from '@proto.ui/module-base';
import type { StateFacade, StatePort } from '@proto.ui/module-state';
import type { AnatomyPort } from '@proto.ui/module-anatomy';
import type { ContextPort } from '@proto.ui/module-context';
import { ScrollModuleImpl } from './impl';
import type { ScrollModule, ScrollPort } from './types';

export function createScrollModule(ctx: ModuleFactoryArgs): ScrollModule {
  const { init, caps, deps } = ctx;
  return createModule<'scroll', 'instance', AuthoringScroll, ScrollPort>({
    name: 'scroll',
    scope: 'instance',
    init,
    caps,
    deps,
    build: ({ deps }) => {
      const statePort = deps.requirePort<StatePort>('state');
      const stateFacade = deps.requireFacade<StateFacade>('state');
      const impl = new ScrollModuleImpl(
        caps,
        init.prototypeName,
        statePort,
        stateFacade,
        deps.requirePort<AnatomyPort>('anatomy'),
        deps.requirePort<ContextPort>('context')
      );
      return {
        facade: {
          getSurface: () => impl.getSurface(),
          declare(options, fact, scrollbarsOf) {
            const surface = impl.getSurface();
            const both = options?.mode === 'both';
            const allowed = both
              ? ['mode', 'chrome', 'projection']
              : ['mode', 'preserveAnchor', 'follow', 'projection'];
            if (!options?.mode || Object.keys(options).some((name) => !allowed.includes(name)))
              throw new TypeError('[Authoring] invalid scroll options');
            const { follow } = options;
            if (
              follow !== undefined &&
              (follow !== 'end' || (options.mode !== 'horizontal' && options.mode !== 'vertical'))
            )
              throw new TypeError('[Authoring] scroll follow is end and needs a mode that stays');
            const { chrome, projection = 'auto' } = options;
            if (projection !== 'auto' && projection !== 'system' && projection !== 'composed')
              throw new TypeError('[Authoring] invalid scroll projection');
            const bars = chrome && scrollbarsOf(chrome.anatomy, chrome.scope);
            if (chrome && !bars) throw new TypeError('[Authoring] invalid scroll chrome');
            if (both) surface.configure({ axes: 'both', projection });
            else
              impl.declareAxis(
                options.mode,
                options.preserveAnchor === true,
                follow === 'end',
                options.projection
              );
            if (bars)
              surface.bindComposedChrome({
                ...chrome,
                scrollbarRole: bars.scrollbar,
                thumbRole: bars.thumb,
                orientationExpose: bars.orientation,
              });
            const axis = (source: ScrollSurfaceHandle['horizontal']) => ({
              position: fact(source.position),
              visibleRatio: fact(source.visibleRatio),
              canScrollBefore: fact(source.canScrollBefore),
              canScrollAfter: fact(source.canScrollAfter),
            });
            return Object.freeze({
              axes: fact(surface.axes),
              projection: fact(surface.projection),
              scrolling: fact(surface.scrolling),
              horizontal: axis(surface.horizontal),
              vertical: axis(surface.vertical),
            });
          },
          follow: (axis, preserveAnchor) => impl.followAxis(axis, preserveAnchor),
          moveTo: (axis, position, smooth) => impl.moveTo(axis, position, smooth),
          toEnd: () => impl.toEnd(),
          pauseFollowing: () => impl.pauseLater(),
        },
        port: {
          configureSurface: (patch) => impl.configure(patch),
          bindComposedChrome: (binding) => impl.bindComposedChrome(binding),
          request: (request) => impl.request(request),
          getConfig: () => impl.getConfig(),
          getSnapshot: () => impl.getSnapshot(),
        },
        hooks: {
          onMountPhase: (phase, epoch) => impl.onMountPhase(phase, epoch),
          onProtoPhase: (phase) => impl.onProtoPhase(phase),
          dispose: () => impl.dispose(),
        },
      };
    },
  }) as ScrollModule;
}

export const ScrollModuleDef = defineModule({
  name: 'scroll',
  resourceOwnership: 'mixed',
  deps: ['state', 'anatomy', 'context'],
  create: createScrollModule,
});
