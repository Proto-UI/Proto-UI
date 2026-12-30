import { defineHook } from '@proto.ui/core';

/**
 * 0.4 authoring 没有 `props.setDefaults`，而 Base 的默认值栈优先于属性声明。
 * 通过同一 hook 会话在 Base 之后覆盖定位偏移，保留 .typeahead 的 2px 分离。
 */
export const useSearchContentOffset = defineHook<
  Record<string, unknown>,
  Record<string, unknown>,
  {},
  void
>({
  name: 'use-duostrap-search-content-offset',
  setup(def) {
    def.props.setDefaults({ sideOffset: 2 });
  },
});
