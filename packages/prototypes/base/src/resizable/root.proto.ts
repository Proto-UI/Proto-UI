import {
  defineAsHook,
  definePrototype,
  list,
  tw,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import { isFiniteNumber } from '../progress/range';
import { RESIZABLE_CONTEXT, RESIZABLE_FAMILY } from './authoring';
import { filledLike, fitSizes, moveEdge, sameSizes } from './layout';
import { projectChildren } from './part';
import type { ResizableRootHookResult } from './types';
export type { ResizableRootProps } from './types';

export const asResizableRoot: AsHook<ResizableRootHookResult> =
  defineAsHook<ResizableRootHookResult>({
    name: 'as-resizable-root',
    setup(def) {
      def.anatomy.claim(RESIZABLE_FAMILY, { role: 'root' });
      const props = def.props.define({
        sizes: { type: 'number-list', optional: true },
        defaultSizes: { type: 'number-list', default: [50, 50], empty: 'fallback' },
        step: { type: 'number', default: 1, empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        orientation: {
          type: 'enum',
          options: ['horizontal', 'vertical'],
          default: 'horizontal',
          empty: 'fallback',
        },
        direction: { type: 'enum', options: ['ltr', 'rtl'], default: 'ltr', empty: 'fallback' },
      });

      /** What the owner or the last request asked for. The limits may not allow it. */
      const wanted = def.state.define<number[]>('wantedSizes', {
        initialize: (read) => {
          const given = read.get(props.sizes);
          return list.copy(given.kind === 'present' ? given.value : read.get(props.defaultSizes));
        },
      });
      const count = def.derive<number>('panelCount', (read) => list.length(read.get(wanted)));
      const min = def.state.define<number[]>('panelMin', { initialize: () => [] });
      const max = def.state.define<number[]>('panelMax', { initialize: () => [] });
      const stop = def.state.define<number[]>('panelStop', { initialize: () => [] });
      /** Empty when nothing fits. */
      const fit = def.derive<number[]>('fittingSizes', (read) =>
        list.copy(
          fitSizes(read.get(wanted), {
            min: read.get(min),
            max: read.get(max),
            stop: read.get(stop),
          })
        )
      );
      const valid = def.derive<boolean>('valid', (read) => list.length(read.get(fit)) > 0);
      // The last sizes that made sense stay when new ones do not.
      const sizes = def.state.define<number[]>('sizes', {
        initialize: (read) => (read.get(valid) ? list.copy(read.get(fit)) : [50, 50]),
        constraints: { minLength: 0 },
      });

      const mounted = def.state.define<boolean>('groupMounted', { initialize: () => false });
      const round = def.state.define<number>('round', { initialize: () => 0 });
      const epoch = def.state.define<number>('epoch', { initialize: () => 0 });
      // The last sizes this group asked for while the gesture goes on. Asking again is no change.
      const proposal = def.state.define<number[]>('proposal', { initialize: () => [] });
      const commitSizes = def.state.define<number[]>('commitSizes', { initialize: () => [] });
      const tellChange = def.state.define<boolean>('tellChange', { initialize: () => false });
      const tellCommit = def.state.define<boolean>('tellCommit', { initialize: () => false });
      const views = def.state.define<number>('groupViews', { initialize: () => 0 });
      const askedView = def.state.define<number>('askedView', { initialize: () => 0 });
      const requests = def.state.define<number>('sizeRequests', { initialize: () => 0 });
      const commits = def.state.define<number>('sizeCommits', { initialize: () => 0 });

      const endGesture = (run: ActionContext) => {
        run.set(proposal, []);
        run.set(tellChange, false);
        run.set(tellCommit, false);
      };

      // Each Panel tells its limits. When Panels go or the list gets another length, all tell again.
      const known = def.state.define<number>('knownPanels', { initialize: () => 0 });
      const askPanels = (run: ActionContext) => {
        const places = run.get(wanted);
        run.set(min, list.copy(filledLike(places, 0, 0)));
        run.set(max, list.copy(filledLike(places, 100, 0)));
        run.set(stop, list.copy(filledLike(places, -1, 0)));
        run.set(round, run.get(round) + 1);
      };
      def.observe(
        count,
        def.action('syncCount', (run) => {
          askPanels(run);
        })
      );
      def.lifecycle.onCreated(
        def.action('createGroup', (run) => {
          askPanels(run);
        })
      );
      def.anatomy.subscribeParts(RESIZABLE_FAMILY, 'panel', (run, parts) => {
        if (parts.length < run.get(known)) askPanels(run);
        run.set(known, parts.length);
      });
      def.expose.action(
        '__limitPanel',
        def.action<[number, number, number, number], void>(
          'limitPanel',
          (run, index, least, most, closed) => {
            run.set(min, list.with(run.get(min), index, least));
            run.set(max, list.with(run.get(max), index, most));
            run.set(stop, list.with(run.get(stop), index, closed));
          }
        )
      );

      def.observe(
        props.sizes,
        def.action('takeSizes', (run) => {
          const given = run.get(props.sizes);
          if (given.kind === 'present') run.set(wanted, list.copy(given.value));
        })
      );
      def.observe(
        fit,
        def.action('takeFit', (run) => {
          if (run.get(valid)) run.set(sizes, list.copy(run.get(fit)));
        })
      );
      // The owner's answer ends a gesture, unless it is what the gesture asked for.
      def.observe(
        sizes,
        def.action('checkProposal', (run) => {
          const asked = run.get(proposal);
          if (list.length(asked) > 0 && !sameSizes(asked, run.get(sizes))) endGesture(run);
        })
      );
      def.observe(
        [valid, count, min, max, stop, props.disabled, props.readOnly],
        def.action('changeRules', (run) => {
          endGesture(run);
          run.set(epoch, run.get(epoch) + 1);
        })
      );

      // A skin and a Web host read these as States; see the parts' own facts.
      const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
        initialize: (read) => read.get(props.orientation),
      });
      const direction = def.state.define<'ltr' | 'rtl'>('direction', {
        initialize: (read) => read.get(props.direction),
      });
      def.observe(
        [props.orientation, props.direction],
        def.action('syncLayout', (run) => {
          run.set(orientation, run.get(props.orientation));
          run.set(direction, run.get(props.direction));
        })
      );
      def.context.provide(RESIZABLE_CONTEXT, (read) => {
        const step = read.get(props.step);
        return {
          sizes: list.copy(read.get(sizes)),
          min: list.copy(read.get(min)),
          max: list.copy(read.get(max)),
          stop: list.copy(read.get(stop)),
          step: !isFiniteNumber(step) ? 1 : step < 0.01 ? 0.01 : step,
          valid: read.get(valid),
          disabled: read.get(props.disabled),
          readOnly: read.get(props.readOnly),
          orientation: read.get(props.orientation),
          direction: read.get(props.direction),
          round: read.get(round),
          epoch: read.get(epoch),
        };
      });

      const sizesChange = def.expose.event<{ sizes: number[] }>('sizesChange');
      const sizesCommit = def.expose.event<{ sizes: number[] }>('sizesCommit');
      // The owner hears of a request after the group has followed it, unless its view is gone.
      const heard = (run: ActionContext) =>
        run.get(mounted) && run.get(askedView) === run.get(views);
      def.observe(
        requests,
        def.action('tellSizes', (run) => {
          const change = run.get(tellChange);
          run.set(tellChange, false);
          if (!heard(run)) {
            run.set(tellCommit, false);
            return;
          }
          if (change) run.emit(sizesChange, { sizes: list.copy(run.get(proposal)) });
          // The commit follows in a turn of its own, so an owner that cancels now is not told of it.
          if (run.get(tellCommit)) run.set(commits, run.get(commits) + 1);
        })
      );
      def.observe(
        commits,
        def.action('tellCommitted', (run) => {
          if (!run.get(tellCommit)) return;
          run.set(tellCommit, false);
          if (!heard(run)) return;
          const committed = run.get(commitSizes);
          // An owner that asked for other sizes meanwhile goes on with those.
          if (sameSizes(run.get(proposal), committed)) run.set(proposal, []);
          run.emit(sizesCommit, { sizes: list.copy(committed) });
        })
      );

      const refuses = (run: ActionContext) =>
        !run.get(mounted) || !run.get(valid) || run.get(props.disabled) || run.get(props.readOnly);
      const request = (run: ActionContext, next: readonly number[], commit: boolean) => {
        const asked = run.get(proposal);
        if (!sameSizes(next, list.length(asked) > 0 ? asked : run.get(sizes)))
          run.set(tellChange, true);
        run.set(proposal, list.copy(next));
        if (run.get(props.sizes).kind === 'omitted') {
          run.set(wanted, list.copy(next));
          run.set(sizes, list.copy(next));
        }
        if (commit) {
          run.set(tellCommit, true);
          run.set(commitSizes, list.copy(next));
        }
        run.set(askedView, run.get(views));
        run.set(requests, run.get(requests) + 1);
      };
      const limits = (run: ActionContext) => ({
        min: run.get(min),
        max: run.get(max),
        stop: run.get(stop),
      });
      def.expose.action(
        'requestResize',
        def.action<[number, number, commit?: boolean], boolean>(
          'requestResize',
          (run, index, next, commit = false) => {
            if (refuses(run)) return false;
            const moved = moveEdge(run.get(sizes), limits(run), index, next);
            if (list.length(moved) === 0) return false;
            request(run, moved, commit);
            return true;
          }
        )
      );
      def.expose.action(
        'requestSizes',
        def.action<[readonly number[], commit?: boolean], boolean>(
          'requestSizes',
          (run, next, commit = false) => {
            if (refuses(run) || list.length(next) !== run.get(count)) return false;
            const fitting = fitSizes(next, limits(run));
            if (list.length(fitting) === 0) return false;
            request(run, fitting, commit);
            return true;
          }
        )
      );
      def.expose.action(
        'cancelResize',
        def.action<[], boolean>('cancelResize', (run) => {
          if (!run.get(mounted)) return false;
          endGesture(run);
          return true;
        })
      );
      // A Handle that is gone cannot finish its gesture.
      const handles = def.state.define<number>('knownHandles', { initialize: () => 0 });
      def.anatomy.subscribeParts(RESIZABLE_FAMILY, 'handle', (run, parts) => {
        if (parts.length < run.get(handles)) endGesture(run);
        run.set(handles, parts.length);
      });
      def.lifecycle.onMounted(
        def.action('mountGroup', (run) => {
          run.set(views, run.get(views) + 1);
          run.set(mounted, true);
        })
      );
      def.lifecycle.onUnmounted(
        def.action('unmountGroup', (run) => {
          run.set(mounted, false);
          endGesture(run);
        })
      );

      def.rule({ when: () => true, style: tw('flex min-w-0 min-h-0') });
      def.rule({ when: (read) => read.get(orientation) === 'vertical', style: tw('flex-col') });
      def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
      def.rule({ when: (read) => read.get(direction) === 'ltr', style: tw('direction-ltr') });
      def.expose.state('sizes', sizes);
      return { sizes, orientation, direction };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const resizableRoot = definePrototype({
  name: 'base-resizable-root',
  setup() {
    asResizableRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default resizableRoot;
