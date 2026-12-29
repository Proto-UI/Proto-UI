import react from '../src/generated/compiled/react/index.mjs';
import { compilerHosts as extendReact } from '../src/generated/compiled/react/compiler.mjs';
import vue from '../src/generated/compiled/vue/index.mjs';
import { compilerHosts as extendVue } from '../src/generated/compiled/vue/compiler.mjs';
import vue2 from '../src/generated/compiled/vue2/index.mjs';
import { compilerHosts as extendVue2 } from '../src/generated/compiled/vue2/compiler.mjs';

export const mixed = { react, vue, vue2 };
export const hosts = {
  react: extendReact(react),
  vue: extendVue(vue),
  vue2: extendVue2(vue2),
};
