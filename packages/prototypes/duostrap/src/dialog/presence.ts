import { defineHook, type PresencePresentationDeclaration } from '@proto.ui/core';

// Base 已经持有 Transition。将端点绑定到同一个 owner，避免 view.presence 再创建一条时间线。
export const useModalPresence = defineHook<{}, {}, {}, PresencePresentationDeclaration>({
  name: 'useDuostrapModalPresence',
  setup(def, presentation) {
    def.feedback.style.presence(presentation);
  },
});
