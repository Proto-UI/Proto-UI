// 只记录当前视图实际写入的等比缩放。布局不从类名、组件名或近似数值推断所有权。
const scales = new WeakMap<Element, { owner: object; value: string }>();

export function publishPresentationScale(element: Element, owner: object, value: string) {
  scales.set(element, { owner, value });
}

export function releasePresentationScale(element: Element, owner: object) {
  if (scales.get(element)?.owner === owner) scales.delete(element);
}

export function isPresentationScale(element: HTMLElement, computed: string): boolean {
  const value = scales.get(element)?.value;
  return (
    value !== undefined &&
    value === computed &&
    Number.isFinite(Number(value)) &&
    Number(value) > 0 &&
    element.style.getPropertyValue('scale') === value
  );
}
