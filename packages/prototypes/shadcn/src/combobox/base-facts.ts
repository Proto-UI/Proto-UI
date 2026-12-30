import type { Definition } from "@proto.ui/core/authoring";
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { SHADCN_STYLE_SCOPE } from '../style-scope/context';

export { baseFact } from "../select/visual-authoring";

// 与 StyleScope 一样，保留给 Field 等尚未迁移的后代读取的字段。
export function setupBaseStyleScope(def: Definition) {
  const scope = setupShadcnStyleScope04(def);
  def.context.provide(SHADCN_STYLE_SCOPE as never, (read) => {
    const style = read.get(scope);
    return { style: style === "inherit" ? null : style };
  });
  return scope;
}
