import type { Prototype, PrototypeRef } from '@proto.ui/core';
import { withWebComponentCallerDomMove, withWebComponentOwnedRelocation } from './owned-relocation';
import { setElementProps } from './props';

type Child = { proto: Prototype; element: HTMLElement };
export type ChildCommit = ReturnType<ReturnType<typeof createChildReconciler>['begin']>;

/** One keyed child set per owner. Validate the whole template before moving live nodes. */
export function createChildReconciler(create: (prototype: Prototype) => HTMLElement) {
  let current = new Map<string | number, Child>();
  return {
    clear() {
      current.clear();
    },
    begin() {
      const next = new Map<string | number, Child>();
      const retained: HTMLElement[] = [];
      const publish: (() => void)[] = [];
      return {
        retained,
        stage(type: PrototypeRef, parent: Node) {
          const { ref } = type;
          if (
            !ref ||
            typeof ref !== 'object' ||
            !('setup' in ref) ||
            typeof ref.setup !== 'function' ||
            !('invocation' in type)
          )
            return;
          const call = type.invocation;
          if (
            !call ||
            typeof call !== 'object' ||
            !('props' in call) ||
            !call.props ||
            typeof call.props !== 'object' ||
            !('key' in call)
          )
            return;
          const { key, props } = call;
          if (typeof key !== 'number' && typeof key !== 'string')
            throw new TypeError('[WC Adapter] child key must be a string or number.');
          if (next.has(key)) throw new TypeError('[WC Adapter] duplicate child key');
          const proto = ref as Prototype;
          const previous = current.get(key);
          const element = previous?.proto === proto ? previous.element : create(proto);
          next.set(key, { proto, element });
          if (element === previous?.element) retained.push(element);
          const marker = parent.ownerDocument!.createComment('');
          parent.appendChild(marker);
          publish.push(() => {
            setElementProps(element, props);
            withWebComponentOwnedRelocation([element], parent, () =>
              withWebComponentCallerDomMove([element], () => parent.replaceChild(element, marker))
            );
          });
          return element;
        },
        publish() {
          for (const apply of publish) apply();
          current = next;
        },
      };
    },
  };
}
