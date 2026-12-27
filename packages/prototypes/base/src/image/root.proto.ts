import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type DerivedHandle,
  type EventHandle,
  type ImageStatus,
  type PropHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';

export interface ImageRootStatusChangePayload {
  readonly source: string;
  readonly previousStatus: ImageStatus;
  readonly status: ImageStatus;
}

export interface ImageRootHookResult {
  readonly source: DerivedHandle<string>;
  readonly loadingStatus: StateHandle<ImageStatus>;
  readonly fit: PropHandle<'contain' | 'cover' | 'fill'>;
  readonly loadingStatusChange: EventHandle<ImageRootStatusChangePayload>;
}

export const asImageRoot: AsHook<ImageRootHookResult> = defineAsHook<ImageRootHookResult>({
  name: 'as-image-root',
  setup(def) {
    const props = def.props.define({
      source: { type: 'string', default: '', empty: 'fallback' },
      a11yMode: {
        type: 'enum',
        options: ['informative', 'decorative'],
        default: 'informative',
        empty: 'fallback',
      },
      alternativeText: { type: 'string', default: '', empty: 'fallback' },
      fit: {
        type: 'enum',
        options: ['contain', 'cover', 'fill'],
        default: 'contain',
        empty: 'fallback',
      },
    });

    const decorative = def.derive(
      'decorative',
      (read) => read.get(props.a11yMode) === 'decorative'
    );
    const source = def.derive('source', (read) => {
      const requested = read.get(props.source);
      const isDecorative = read.get(decorative);
      const hasAlt = read.get(props.alternativeText) !== '';
      const valid = isDecorative ? !hasAlt : hasAlt;
      return requested !== '' && valid ? requested : '';
    });
    const loadingStatus = def.state.define<ImageStatus>('loadingStatus', {
      initialize: () => 'idle',
    });
    const loadingStatusChange =
      def.expose.event<ImageRootStatusChangePayload>('loadingStatusChange');

    const handleStatus = def.action<[ImageStatus], void>('handleStatus', (run, status) => {
      const previousStatus = run.get(loadingStatus);
      if (previousStatus === status) return;
      run.set(loadingStatus, status);
      run.emit(loadingStatusChange, {
        source: run.get(source),
        previousStatus,
        status,
      });
    });

    def.native.imageView({
      src: props.source,
      alt: props.alternativeText,
      decorative,
      fit: props.fit,
      onStatus: handleStatus,
    });

    def.expose.state('source', source);
    def.expose.state('loadingStatus', loadingStatus);
    def.expose.state('fit', props.fit);

    return { source, loadingStatus, fit: props.fit, loadingStatusChange };
  },
  projectHandle(_captured, setupResult) {
    return { ...setupResult, render: () => null } as ImageRootHookResult;
  },
});

export const imageRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'img' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-image-root',
  setup() {
    asImageRoot();
    return () => null;
  },
});

export default imageRoot;
