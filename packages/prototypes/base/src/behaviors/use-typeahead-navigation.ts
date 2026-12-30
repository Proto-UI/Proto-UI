import { delay, text, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';
import { createBehaviorInstaller } from './behavior-installer';

export type TypeaheadNavigationOptions<Context, Entry> = {
  resetAfter?: number;
  isEnabled(run: Context): boolean;
  getEntries(run: Context): readonly Entry[];
  getCurrentIndex(run: Context, entries: readonly Entry[]): number;
  getText(entry: Entry): string;
  onMatch(run: Context, entry: Entry): void;
};

function matchPrefix<Entry>(
  entries: readonly Entry[],
  current: number,
  query: string,
  getText: (entry: Entry) => string
) {
  const length = text.utf16Length(query);
  const start = length > 1 && current >= 0 ? 0 : 1;
  for (let step = start; step < start + entries.length; step++) {
    const index = (current + step) % entries.length;
    const label = text.lowercase(getText(entries[index]!));
    if (text.sliceUtf16(label, 0, length) === query) return index;
  }
  return -1;
}

const installTypeahead = createBehaviorInstaller<void>('useTypeaheadNavigation');

export function useTypeaheadNavigation<Entry>(
  options: TypeaheadNavigationOptions<ActionContext, Entry>
) {
  return installTypeahead((def) => {
    const buffer = def.state.define<string>('typeaheadBuffer', { initialize: () => '' });
    const reset = def.task<[number], void>(
      'resetTypeahead',
      { policy: 'latest', lifetime: 'view' },
      async (task, ms) => {
        const result = await task.await(delay, ms);
        if (result.kind === 'ok') task.set(buffer, '');
      }
    );
    def.lifecycle.onUnmounted(def.action('clearTypeahead', (run) => run.set(buffer, '')));
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('typeahead', (run, event) => {
          if (!options.isEnabled(run)) return;
          const { key, ctrlKey, metaKey, altKey } = event;
          if (
            typeof key !== 'string' ||
            text.utf16Length(key) !== 1 ||
            ctrlKey ||
            metaKey ||
            altKey
          )
            return;
          const prefix = run.get(buffer);
          if (prefix === '' && text.trim(key) === '') return;
          const entries = options.getEntries(run);
          if (entries.length === 0) return;
          const index = options.getCurrentIndex(run, entries);
          const current = index < -1 ? -1 : index;
          const letter = text.lowercase(key);
          let query = prefix + letter;
          let match = matchPrefix(entries, current, query, options.getText);
          if (match < 0 && prefix !== '') {
            match = matchPrefix(entries, current, letter, options.getText);
            if (match >= 0) query = letter;
          }
          run.set(buffer, query);
          run.start(reset, options.resetAfter ?? 400);
          if (match >= 0) options.onMatch(run, entries[match]!);
      })
    );
  });
}
