import { createAnatomyQueries } from './anatomy';
import { PropsBaseType } from '@proto.ui/types';
import type { ModuleOrchestratorFacadeView } from '../../orchestrator/module-orchestrator/types';
import { RunHandle, capUnavailable } from '@proto.ui/core';
import { PropsFacade } from '@proto.ui/module-props';
import { ContextFacade } from '@proto.ui/module-context';
import { ExposeEventFacade } from '@proto.ui/module-expose-event';
import { AnatomyFacade } from '@proto.ui/module-anatomy';
import { FeedbackFacade } from '@proto.ui/module-feedback';
import type { RuleMetaFacade } from '@proto.ui/module-rule-meta';

export const createRunHandle = <P extends PropsBaseType>(
  update: RunHandle<P>['update'],
  moduleHub: ModuleOrchestratorFacadeView,
  setPresent: RunHandle<P>['lifecycle']['setPresent'],
  captureViewOperation: RunHandle<P>['lifecycle']['captureViewOperation'] = () => {
    throw capUnavailable('lifecycle.view-operation');
  }
): RunHandle<P> => {
  const facades = moduleHub.getFacades();
  const props = facades['props'] as PropsFacade<P>;
  const context = facades['context'] as ContextFacade;
  const exposeEvent = facades['expose-event'] as ExposeEventFacade;
  const anatomy = facades['anatomy'] as AnatomyFacade | undefined;
  const feedback = facades['feedback'] as FeedbackFacade;
  const meta = facades['rule-meta'] as RuleMetaFacade | undefined;

  return {
    update,
    lifecycle: {
      setPresent,
      captureViewOperation,
    },
    meta: meta
      ? {
          get: (key) => meta.get(key),
          subscribe: meta.subscribe
            ? (keys, onInvalidate) => meta.subscribe!(keys as any, onInvalidate)
            : undefined,
        }
      : undefined,
    props: {
      get: () => props.get(),
      getRaw: () => props.getRaw(),
      isProvided: (k: string) => props.isProvided(k),
    },
    context: {
      read: (key) => context.read(key),
      tryRead: (key) => context.tryRead(key),
      tryReadAncestor: (key) => context.tryReadAncestor(key),
      readProvider: (key) => context.readProvider(key),
      tryReadProvider: (key) => context.tryReadProvider(key),
      update: (key, next) => context.update(key, next),
      tryUpdate: (key, next) => context.tryUpdate(key, next),
      updateProvider: (key, next) => context.updateProvider(key, next),
      tryUpdateProvider: (key, next) => context.tryUpdateProvider(key, next),
    },
    expose: {
      emit: (key, payload, options) => exposeEvent.emit(key, payload, options),
    },
    feedback: {
      presence: {
        publish: (writer, frame) => feedback.presence.publish(writer, frame),
        isCurrent: (writer, receipt) => feedback.presence.isCurrent(writer, receipt),
        settle: (writer, outcome) => feedback.presence.settle(writer, outcome),
      },
      style: {
        patch: (...handles) => feedback.style.patch(...handles),
        suppress: (...handles) => feedback.style.suppress(...handles),
        clearPatch: () => feedback.style.clearPatch(),
      },
    },
    anatomy: createAnatomyQueries(anatomy),
  };
};
