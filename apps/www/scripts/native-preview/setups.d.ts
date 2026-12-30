declare module 'virtual:setups' {
  export const setups: Readonly<
    Record<
      string,
      {
        readonly texts: Readonly<Record<string, string>>;
        readonly load: () => Promise<{ default: { setup(context: unknown): void } }>;
      }
    >
  >;
}
