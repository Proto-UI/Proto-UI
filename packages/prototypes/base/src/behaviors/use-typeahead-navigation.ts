import { defineAsHook, delay, type ActionContext, type KeyFacts } from '@proto.ui/core/authoring';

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
  const start = query.length > 1 && current >= 0 ? 0 : 1;
  for (let step = start; step < start + entries.length; step++) {
    const entry = entries[(current + step) % entries.length]!;
    if (getText(entry).toLowerCase().startsWith(query)) return entry;
  }
  return undefined;
}

const asTypeaheadNavigation = defineAsHook({
  name: 'useTypeaheadNavigation',
  setup(def) {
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
    let navigate: ((run: ActionContext, event: KeyFacts) => void) | undefined;
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('typeahead', (run, event) => navigate?.(run, event))
    );
    return {
      configure<Entry>(options: TypeaheadNavigationOptions<ActionContext, Entry>) {
        navigate ??= (run, event) => {
          if (!options.isEnabled(run)) return;
          const { key, ctrlKey, metaKey, altKey } = event;
          if (key.length !== 1 || ctrlKey || metaKey || altKey) return;
          const prefix = run.get(buffer);
          if (!prefix && !key.trim()) return;
          const entries = options.getEntries(run);
          if (!entries.length) return;
          const index = options.getCurrentIndex(run, entries);
          const current = index < -1 ? -1 : index;
          const letter = key.toLowerCase();
          let query = prefix + letter;
          let match = matchPrefix(entries, current, query, options.getText);
          if (match === undefined && prefix) {
            match = matchPrefix(entries, current, letter, options.getText);
            if (match !== undefined) query = letter;
          }
          run.set(buffer, query);
          run.start(reset, options.resetAfter ?? 400);
          if (match !== undefined) options.onMatch(run, match);
        };
      },
    };
  },
});

export function useTypeaheadNavigation<Entry>(
  options: TypeaheadNavigationOptions<ActionContext, Entry>
) {
  const handle = asTypeaheadNavigation();
  handle.configure(options);
  return handle;
}
