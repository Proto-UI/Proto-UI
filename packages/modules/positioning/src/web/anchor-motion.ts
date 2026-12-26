export function composedParent(node: Node): Node | null {
  if (node.nodeType === 1 && (node as Element).assignedSlot) return (node as Element).assignedSlot;
  return node.parentNode ?? (node.nodeType === 11 ? ((node as ShadowRoot).host ?? null) : null);
}

const SETTLE_FRAMES = 8;
const activity = [
  'pointerdown',
  'pointermove',
  'transitionrun',
  'transitionstart',
  'animationstart',
];

// 循环动画的一轮内可以先静止多帧再移动。排除关键帧元数据和纯绘制属性，
// 保留变形、布局以及可能参与几何计算的自定义属性。
const paintOrMetadata =
  /^(?:offset|computedOffset|easing|composite|opacity|color|.*Color|background.*|boxShadow|textShadow|filter|backdropFilter|clipPath|fill|stroke)$/;
function mayMoveAnchor(animation: Animation): boolean {
  if (animation.playState !== 'running' || animation.playbackRate === 0) return false;
  const effect = animation.effect as KeyframeEffect | null;
  return (
    effect
      ?.getKeyframes?.()
      .some((frame) => Object.keys(frame).some((key) => !paintOrMetadata.test(key))) ?? false
  );
}

/** 只在运动期间采样。宿主继续负责同步求解或取消过期的异步结果。 */
export function observeAnchorMotion(
  anchor: HTMLElement,
  floating: HTMLElement,
  position: () => void
) {
  const view = anchor.ownerDocument.defaultView;
  let frame: number | null = null;
  let remaining = 0;
  let disposed = false;
  let previous: number[] | undefined;
  const chain = new Set<Element>();
  const roots = new Set<Node>();

  const schedule = () => {
    if (!disposed && frame === null && typeof view?.requestAnimationFrame === 'function')
      frame = view.requestAnimationFrame(tick);
  };
  const wake = () => {
    remaining = SETTLE_FRAMES;
    schedule();
  };
  const sample = (force: boolean, update = position) => {
    if (disposed) return;
    let a: DOMRect, f: DOMRect;
    try {
      a = anchor.getBoundingClientRect();
      f = floating.getBoundingClientRect();
    } catch {
      // 显式更新仍由宿主处理测量失败和临时样式回滚。
      if (force) update();
      return;
    }
    // 浮层的 left/top 是求解输出，换侧滑动自身不能触发下一轮求解。
    const next = [a.left, a.top, a.width, a.height, f.width, f.height];
    const last = previous;
    if (!force && last && next.every((value, i) => Object.is(value, last[i]))) return;
    previous = next;
    wake();
    update();
  };
  const animating = () => {
    for (const element of chain) {
      if (element.getAnimations?.().some(mayMoveAnchor)) return true;
    }
    return false;
  };
  function tick() {
    frame = null;
    if (disposed) return;
    remaining--;
    sample(false);
    if (remaining > 0) schedule();
    else if (animating()) wake();
  }
  const onActivity = (event: Event) => {
    const path = event.composedPath();
    if (
      !chain.has(path[0] as Element) &&
      !(event.type.startsWith('pointer') && path.includes(anchor))
    )
      return;
    if (event.type === 'pointermove') {
      // 部分宿主无法提供 buttons。跳过这次提示，仍可由实际的几何变化唤醒。
      try {
        if (!(event as PointerEvent).buttons) return;
      } catch {
        return;
      }
    }
    wake();
  };
  // RootMotion 可能在本帧的采样回调之后才写入 scale/translate。
  // 在样式变更的微任务中重读几何，避免再等一帧，也无需反馈模块感知定位租约。
  const mutation =
    typeof view?.MutationObserver === 'function'
      ? new view.MutationObserver(() => sample(false))
      : null;
  const clear = () => {
    mutation?.disconnect();
    for (const root of roots)
      for (const type of activity) root.removeEventListener(type, onActivity, true);
    roots.clear();
    chain.clear();
  };
  const refresh = () => {
    if (disposed) return;
    const nodes: Element[] = [];
    for (let node: Node | null = anchor; node; node = composedParent(node)) {
      if (node.nodeType === 1) nodes.push(node as Element);
    }
    if (nodes.length === chain.size && nodes.every((node) => chain.has(node))) return;
    clear();
    for (const node of nodes) {
      chain.add(node);
      roots.add(node.getRootNode());
      if (node !== floating)
        mutation?.observe(node, { attributes: true, attributeFilter: ['style', 'class'] });
    }
    for (const root of roots)
      for (const type of activity)
        root.addEventListener(type, onActivity, { capture: true, passive: true });
    if (animating()) wake();
  };
  refresh();
  return {
    refresh,
    wake,
    check() {
      sample(false);
    },
    invalidate(update = position) {
      sample(true, update);
    },
    dispose() {
      disposed = true;
      if (frame !== null) view?.cancelAnimationFrame(frame);
      clear();
    },
  };
}
