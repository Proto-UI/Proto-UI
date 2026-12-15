import type { ValueType } from '../ir.ts';
import { affectedObservers, type ObserverPlan } from '../middle.ts';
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
      const matched = affectedObservers(plan, published);
      const affected = new Set(matched.flatMap(({ watched }) => watched));
      const change = (behavior: string) => `observer_changed_${index.get(behavior)!}`;
      for (const behavior of affected) {
        const position = index.get(behavior)!;
        writer.block(
          `let ${change(behavior)} = {`,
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
      return {
        changed: [...affected].map(change).join(' || '),
        schedule() {
          // Reserve registration order during publication. GPUI still delivers
          // every current effect before PublicationQueue resumes these entries.
          for (const callback of matched)
            writer.line(
              `if ${callback.watched.map(change).join(' || ')} { self.publication.q.push_back(${component}Command::Action${behaviorIndex(callback.fn)}()); }`
            );
        },
      };
    },
  };
}
