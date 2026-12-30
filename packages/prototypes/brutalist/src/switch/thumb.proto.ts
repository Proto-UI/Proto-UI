import {
  definePrototype,
  tw,
  type ActionContext,
  type OrderedParts,
  type Prototype,
} from '@proto.ui/core/authoring';
import { asSwitchThumb } from '@proto.ui/prototypes-base/switch/thumb/proto';
import { SWITCH_FAMILY } from '@proto.ui/prototypes-base/switch';
import { useBaseVisual } from '../field/base-projection';
import type {
  BrutalistSwitchThumbExposes,
  BrutalistSwitchThumbProps,
  BrutalistSwitchSize,
} from './types';
import { BRUTALIST_SWITCH_VISUAL } from './visual';

type ReadVisualSize = () => BrutalistSwitchSize | { status: 'queued' };

// Paper-cut square-ish thumb: rounded-base white paper tab with its own 2px hard
// shadow. Physical placement keeps identical 6px end insets even in an RTL
// parent; only Thumb transform moves, and the Root never shifts padding.
const THUMB_TOKENS =
  'pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 block rounded-base border-2 border-black bg-white shadow-[2px_2px_0_0_#000] translate-x-0';

// 常驻 translate 曲线需要 Core 的反馈接口，尺寸和选中位置由 Authoring 决定。
function useThumbMotion() {
  useBaseVisual((def) => {
    def.feedback.style.transition({
      properties: ['translate'],
      durationMs: 150,
      easing: [0.4, 0, 0.2, 1],
    });
  });
}

const switchThumb = definePrototype({
  name: 'brutalist-switch-thumb',
  setup(def) {
    const { checked } = asSwitchThumb();
    const visual = def.context.consumeOptional(BRUTALIST_SWITCH_VISUAL);
    const size = def.state.define<BrutalistSwitchSize>('switchVisualSize', {
      initialize: () => 'default',
    });
    // 嵌套其他库的 Switch 时，尺寸只取实际所属 Root 的公开值。
    const attached = def.state.define<boolean>('visualRootAttached', { initialize: () => false });
    const syncParts = (run: ActionContext, roots: OrderedParts<{}>) => {
      run.set(attached, roots.length === 1);
      if (roots.length !== 1) {
        run.set(size, 'default');
        return;
      }
      const readSize = roots.at(0).getExpose<ReadVisualSize>('getVisualSize');
      if (typeof readSize !== 'function') {
        run.set(size, 'default');
        return;
      }
      const current = readSize();
      // Root 正在发布 Context 时，重入的 action 排队，尺寸已随 Context 提交。
      const next = run.get(visual);
      if (typeof current === 'string') run.set(size, current === 'sm' ? 'sm' : 'default');
      else run.set(size, next.kind === 'some' ? next.value.size : 'default');
    };
    const sync = def.action('syncVisualSize', (run) => {
      if (run.get(attached)) syncParts(run, run.anatomy.order.partsOf(SWITCH_FAMILY, 'root'));
    });
    def.anatomy.subscribeParts(SWITCH_FAMILY, 'root', syncParts);
    def.observe(visual, sync);
    def.lifecycle.onMounted(
      def.action('attachVisualRoot', (run) => {
        syncParts(run, run.anatomy.order.partsOf(SWITCH_FAMILY, 'root'));
      })
    );
    def.lifecycle.onUpdated(sync);
    def.lifecycle.onUnmounted(
      def.action('resetVisualSize', (run) => {
        run.set(attached, false);
        run.set(size, 'default');
      })
    );
    useThumbMotion();
    def.rule({ when: () => true, style: tw(THUMB_TOKENS) });
    // 小尺寸覆盖默认选中位移，保留相同的两端间距。
    const declareSize = (variant: BrutalistSwitchSize, dimensions: string, travel: string) => {
      def.rule({ when: (read) => read.get(size) === variant, style: tw(dimensions) });
      if (variant === 'default') {
        def.rule({ when: (read) => read.get(checked), style: tw(travel) });
      } else {
        def.rule({
          when: (read) => read.get(checked) && read.get(size) === variant,
          style: tw(travel),
        });
      }
    };
    declareSize('default', 'size-4', 'translate-x-5');
    declareSize('sm', 'size-3', 'translate-x-3');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchThumb as Prototype<BrutalistSwitchThumbProps, BrutalistSwitchThumbExposes>;
