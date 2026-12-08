import { defineHook, delay, type DelayTask, type RunHandle } from '@proto.ui/core';
import type { PropsBaseType } from '@proto.ui/types';

export type TypeaheadNavigationOptions<P extends PropsBaseType, Entry> = {
  resetAfter?: number;
  isEnabled(run: RunHandle<P>): boolean;
  getEntries(run: RunHandle<P>): readonly Entry[];
  getCurrentIndex(run: RunHandle<P>, entries: readonly Entry[]): number;
  getText(entry: Entry): string;
  onMatch(run: RunHandle<P>, entry: Entry): void;
};

/**
 * Host-neutral printable-key typeahead for ordered interaction collections.
 * Collection membership, labels, current-item policy, and focus remain owned by
 * the consuming prototype or module.
 */
export const useTypeaheadNavigation = defineHook<any, {}, {}, TypeaheadNavigationOptions<any, any>>(
  {
    name: 'useTypeaheadNavigation',
    setup(def, options) {
      let buffer = '';
      let resetTask: DelayTask | null = null;

      const clear = () => {
        resetTask?.cancel();
        resetTask = null;
        buffer = '';
      };

      def.event.onGlobal('key.down', (run, ev) => {
        if (!options.isEnabled(run)) return;
        const detail = ev;
        const key = detail?.key;
        if (typeof key !== 'string' || key.length !== 1) return;
        if (detail?.ctrlKey || detail?.metaKey || detail?.altKey) return;
        if (!buffer && key.trim().length === 0) return;

        const entries = options.getEntries(run);
        if (entries.length === 0) return;
        const currentIndex = Math.max(-1, options.getCurrentIndex(run, entries));
        const lowerKey = key.toLowerCase();
        const nextBuffer = `${buffer ?? ''}${lowerKey}`;
        buffer = nextBuffer;
        resetTask?.cancel();
        resetTask = delay(options.resetAfter ?? 400, () => {
          buffer = '';
          resetTask = null;
        });

        const findMatch = (query: string, includeCurrent: boolean) => {
          const startStep = includeCurrent && currentIndex >= 0 ? 0 : 1;
          for (let step = startStep; step < startStep + entries.length; step++) {
            const entry = entries[(currentIndex + step) % entries.length]!;
            if (options.getText(entry).toLowerCase().startsWith(query)) return entry;
          }
          return null;
        };
        let match = findMatch(nextBuffer, nextBuffer.length > 1);
        if (!match && nextBuffer.length > 1) {
          const single = findMatch(lowerKey, false);
          if (single) {
            buffer = lowerKey;
            match = single;
          }
        }
        if (match) options.onMatch(run, match);
      });

      def.lifecycle.onUnmounted(clear);
      def.lifecycle.onBeforeDispose(clear);
    },
  }
);
