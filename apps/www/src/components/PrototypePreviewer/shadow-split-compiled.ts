import { setElementProps } from '@proto.ui/adapter-web-component';

type CompiledHost = HTMLElement & {
  connectedCallback(): void;
  disconnectedCallback(): void;
  setProps(props: Record<string, unknown>): void;
};
export type LightConstructor = new () => CompiledHost;
const compiled = new WeakMap<HTMLElement, CompiledHost>();

// A constructor can only be registered once. Give every fixture its own tag and
// observe the generated WC's connection lifetime, including same-turn moves.
export function lightElement(
  tag: string,
  Base: LightConstructor,
  onMount: () => void,
  onDispose?: () => void
): HTMLElement {
  class LightElement extends Base {
    private mounted = false;
    connectedCallback() {
      super.connectedCallback();
      if (this.mounted || !this.isConnected) return;
      this.mounted = true;
      onMount();
    }
    disconnectedCallback() {
      super.disconnectedCallback();
      queueMicrotask(() => {
        if (this.isConnected || !this.mounted) return;
        this.mounted = false;
        onDispose?.();
      });
    }
  }
  customElements.define(tag, LightElement);
  const element = new LightElement();
  compiled.set(element, element);
  return element;
}

// The adapter's raw prop store cannot seed compiled WCs, and the adapter's
// own setProps is only available after connection. Use the corresponding API.
export function setShadowProps(element: HTMLElement, props: Record<string, unknown>) {
  const light = compiled.get(element);
  if (light) return light.setProps(props);
  setElementProps(element, props);
  (element as HTMLElement & { update?(): void }).update?.();
}
