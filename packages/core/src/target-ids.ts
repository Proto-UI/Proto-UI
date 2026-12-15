// The compiler's noLib authoring declarations import this tuple's type.
export const targetIds = ['react', 'gpui', 'vue2', 'vue3', 'web-components', 'flutter'] as const;
export type ProtoTarget = (typeof targetIds)[number];
