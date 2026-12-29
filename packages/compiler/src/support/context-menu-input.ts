import { createWebContextMenuInputHost } from '@proto.ui/module-positioning';
import type { ContextMenuInputIntent, DelayTask } from '@proto.ui/core';
import { observeNativeAction, rethrowAsync, type ActionDispatch } from './actions.ts';

/** Whether a component action accepted the context-menu intent synchronously. */
export function contextMenuInputAccepted(outcome: ActionDispatch<boolean>): boolean {
  if (outcome.status === 'queued') {
    void outcome.completion.then(observeNativeAction).catch(rethrowAsync);
    return false;
  }
  if (outcome.status === 'disposed') return false;
  observeNativeAction(outcome);
  return outcome.status === 'committed' && outcome.value === true;
}

function schedule(durationMs: number, callback: () => void): DelayTask {
  const timer = setTimeout(callback, durationMs);
  return { cancel: () => clearTimeout(timer) };
}

/** Web binding for `def.view.contextMenuInput`, scoped to one component root. */
export class ContextMenuInputTarget {
  readonly #host = createWebContextMenuInputHost();
  #lease?: { update(config: { disabled: boolean }): void; dispose(): void };
  #disabled = false;
  #onIntent?: (intent: ContextMenuInputIntent) => boolean;

  attach(
    root: Element,
    signal: AbortSignal,
    onIntent: (intent: ContextMenuInputIntent) => boolean
  ): void {
    if (signal.aborted) return;
    this.#onIntent = onIntent;
    this.#lease = this.#host.attach({
      target: root,
      disabled: this.#disabled,
      onIntent: (intent) => this.#onIntent?.(intent) ?? false,
      scheduleDelay: schedule,
    });
    signal.addEventListener(
      'abort',
      () => {
        this.#lease?.dispose();
        this.#lease = undefined;
      },
      { once: true }
    );
  }

  sync(disabled: boolean): void {
    this.#disabled = disabled;
    this.#lease?.update({ disabled });
  }
}
