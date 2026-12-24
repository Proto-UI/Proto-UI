import { createDefaultWebPreferenceSource } from '@proto.ui/module-rule-meta/web';
import {
  MaterialSurface as BaseMaterialSurface,
  transparencyUnreportable,
} from '@proto.ui/module-feedback/web';
export * from '@proto.ui/module-feedback/web';

export class MaterialSurface extends BaseMaterialSurface {
  constructor() {
    super((doc) => {
      const source = createDefaultWebPreferenceSource(undefined, doc);
      return (
        source && {
          ...source,
          transparencyUnreportable: transparencyUnreportable(doc?.defaultView),
        }
      );
    });
  }
}
