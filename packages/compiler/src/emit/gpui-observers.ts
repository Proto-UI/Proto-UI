import type { ValueType } from '../ir.ts';
import type { ObserverPlan } from '../middle.ts';
import type { CodeWriter } from './code-writer.ts';

interface ObserverEmission {
  component: string;
  plan: ObserverPlan;
  typeOf: (behavior: string) => ValueType;
  rustType: (type: ValueType) => string;
  read: (behavior: string, owner: string) => string;
  differs: (type: ValueType, before: string, after: string) => string;
  behaviorIndex: (behavior: string) => number;
}

/** Typed committed baselines and statically selected, registration-ordered callbacks. */
export function gpuiObservers(options: ObserverEmission) {
  const { component, plan, typeOf, rustType, read, differs, behaviorIndex } = options;
  const watched = [...new Set(plan.observers.flatMap((observer) => observer.watched))];
  const index = new Map(watched.map((behavior, position) => [behavior, position]));
  const field = (position: number) => `observer_value_${position}`;

  return {
    fields: watched.map(
      (behavior, position) => `${field(position)}: ${rustType(typeOf(behavior))}`
    ),
    initializers: watched.map(
      (behavior, position) => `let ${field(position)} = ${read(behavior, '')};`
    ),
    members: watched.map((_, position) => field(position)),
    prepare(published: readonly string[], writer: CodeWriter) {
      const affected = watched.filter((behavior) =>
        published.some((binding) => plan.reads.get(behavior)?.has(binding))
      );
      for (const behavior of affected) {
        const position = index.get(behavior)!;
        writer.block(
          `let observer_changed_${position} = {`,
          () => {
            writer.line(`let next = ${read(behavior, 'self')};`);
            writer.line(
              `let changed = ${differs(typeOf(behavior), `self.${field(position)}`, 'next')};`
            );
            writer.line(`self.${field(position)} = next;`);
            writer.line('changed');
          },
          '};'
        );
      }
      const affectedSet = new Set(affected);
      const callbacks = plan.observers.flatMap((observer) => {
        const changes = observer.watched
          .filter((behavior) => affectedSet.has(behavior))
          .map((behavior) => `observer_changed_${index.get(behavior)!}`);
        return changes.length ? [{ condition: changes.join(' || '), fn: observer.fn }] : [];
      });
      const changed = affected
        .map((behavior) => `observer_changed_${index.get(behavior)!}`)
        .join(' || ');
      return {
        changed,
        schedule() {
          if (!callbacks.length) return;
          // Reserve registration order during publication. GPUI still delivers
          // every current effect before PublicationQueue resumes these entries.
          for (const callback of callbacks)
            writer.line(
              `if ${callback.condition} { self.publication.q.push_back(${component}Command::Action${behaviorIndex(callback.fn)}()); }`
            );
        },
      };
    },
  };
}
