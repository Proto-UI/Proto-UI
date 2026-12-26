import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import LiquidGlassSurface from '@proto.ui/prototypes-liquid-glass/surface';
import { initLibraryCards } from './library-card-client';
import { withNativeContentLease } from './PrototypePreviewer/native-content-lease';
import { withLibraryStyleSeed } from './library-style-seed';
import {
  initLibraryLiquidScenes,
  createLibraryLiquidMaterialSink,
  LIQUID_CARD_CANDIDATE_TAG,
} from './library-liquid-scene';

/** Only the explicit candidate route imports this material-bearing entry. */
export function initLibraryLiquidCardCandidate(scope: ParentNode = document) {
  if (!scope.querySelector(LIQUID_CARD_CANDIDATE_TAG)) return () => {};
  const doc = scope.ownerDocument ?? (scope as Document);
  const registry = doc.defaultView!.customElements;
  if (!registry.get(LIQUID_CARD_CANDIDATE_TAG))
    withNativeContentLease(doc.documentElement, () => {
      registry.define(
        LIQUID_CARD_CANDIDATE_TAG,
        withLibraryStyleSeed(
          AdaptToWebComponent(LiquidGlassSurface, {
            register: false,
            registerAs: LIQUID_CARD_CANDIDATE_TAG,
            getProps: (element) => JSON.parse(element.dataset.libraryProps ?? '{}'),
            createVisualSink: createLibraryLiquidMaterialSink,
          })
        )
      );
    });
  const releaseCards = initLibraryCards(scope);
  const releaseScene = initLibraryLiquidScenes(scope);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    releaseCards();
    releaseScene();
  };
}
