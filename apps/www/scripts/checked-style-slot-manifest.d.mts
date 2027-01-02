import type { MultiPartInput } from '@proto.ui/compiler/browser';
import type { CheckedStyleField } from '../src/components/PrototypePreviewer/checked-style-editor';
import type { CheckedStyleSlotManifest } from '../src/components/PrototypePreviewer/checked-style-manifest';

export type WebsiteCheckedStyleSlotEntry = {
  readonly prototypeId: string;
  readonly parts: readonly string[];
  readonly field: CheckedStyleField;
};

export function createWebsiteCheckedStylePlanner<Entry extends { readonly id: string }>(
  configs: readonly WebsiteCheckedStyleSlotEntry[],
  entries: readonly Entry[],
  produce: (entry: Entry) => MultiPartInput,
  root: string
): {
  get(id: string):
    | (MultiPartInput & {
        readonly manifest: CheckedStyleSlotManifest;
        readonly registration: string;
        readonly file: string;
        readonly output: string;
      })
    | undefined;
};
