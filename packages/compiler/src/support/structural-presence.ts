import type { PresenceSample } from '../../prelude/authoring.d.ts';
import { committed } from './actions.ts';
import { OwnedTaskGroup, ownedDelay } from './owned-tasks.ts';
import type { ViewGeometry } from './view-geometry.ts';

export class StructuralPresence {
  #phase: PresenceSample['phase'] = 'absent';
  keepsContent(intent: boolean) {
    return intent || this.#phase !== 'absent';
  }
  attach(
    geometry: ViewGeometry,
    signal: AbortSignal,
    mode: string,
    read: () => { present: boolean; duration?: number },
    refresh: () => void,
    report?: (sample: PresenceSample) => void
  ) {
    let lastIntent: boolean | undefined,
      attempt = 0;
    const tasks = new OwnedTaskGroup<void, void>(
      'latest',
      (enter) =>
        enter((body) => {
          body();
          return committed;
        }) ?? committed,
      true
    );
    tasks.bindView(signal);
    const publish = (phase: PresenceSample['phase']) => {
      const frame = geometry.current();
      if (!frame || signal.aborted) return;
      this.#phase = phase;
      refresh();
      report?.({ generation: frame.generation, revision: frame.revision, phase });
    };
    geometry.listen(signal, (frame) => {
      const { present, duration = 0 } = read();
      if (present === lastIntent) return;
      const initial = lastIntent === undefined;
      lastIntent = present;
      const token = ++attempt;
      tasks.cancel((issue) => issue());
      if (
        (initial && !present) ||
        mode === 'immediate' ||
        !Number.isFinite(duration) ||
        duration < 0
      ) {
        publish(present ? 'present' : 'absent');
        return;
      }
      publish(present ? 'mounting' : 'unmounting');
      if (signal.aborted || token !== attempt) return;
      tasks.start(
        (issue) => issue(),
        (_, task) =>
          task.await(
            (s) => ownedDelay(duration, s),
            (_, task) => {
              if (
                token === attempt &&
                !signal.aborted &&
                geometry.current()?.generation === frame.generation &&
                read().present === present
              )
                publish(present ? 'present' : 'absent');
              return task.complete(undefined);
            }
          )
      );
    });
    signal.addEventListener(
      'abort',
      () => {
        ++attempt;
        this.#phase = 'absent';
        tasks.dispose();
      },
      { once: true }
    );
  }
}
