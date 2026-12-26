type CompiledIcon = HTMLElement & { size?: number };
type IconModule = Record<string, new () => CompiledIcon>;
const icons = import.meta.glob<IconModule>('../generated/compiled/wc/lucide-*-icon.ts');

export async function createCompiledLucideIcon(
  doc: Document,
  name: string,
  componentName: string,
  size?: number
): Promise<HTMLElement> {
  const registry = doc.defaultView!.customElements;
  const tag = `pui-docs-lucide-${name}-icon`;
  if (!registry.get(tag)) {
    const load = icons[`../generated/compiled/wc/lucide-${name}-icon.ts`];
    if (!load) throw new Error(`Missing compiled icon module for ${name}`);
    const Icon = (await load())[componentName];
    if (!Icon) throw new Error(`Missing compiled icon export ${componentName}`);
    // Another page owner may have registered this tag during the import. The
    // tree and previewer can also register the same product under their own tags.
    if (!registry.get(tag)) registry.define(tag, class extends Icon {});
  }
  const icon = doc.createElement(tag) as CompiledIcon;
  if (size !== undefined) icon.size = size;
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}
