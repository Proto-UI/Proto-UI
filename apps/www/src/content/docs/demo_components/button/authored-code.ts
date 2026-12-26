// Author-authored host snippets for the public Button examples.
// The existing generate-code CLI emits buttonCode.ts from this explicit source.
// These literal examples do not claim automatic lowering of DemoSpec.setup.
import { formatCode } from '../../../../utils/conversionUtils';
import type { RuntimeId } from '@/components/PrototypePreviewer/runtimes/ids';

const iconDependency = '// Add @proto.ui/prototypes-lucide and load ./styles/proto-ui-style.css.';
const iconStyles =
  '// Provide layout and .sr-only styles in your app stylesheet (./button-demo.css).';
const buttonIconSetup = {
  wc: `// In src/main.ts, import '../proto-ui/components/wc';
  ${iconDependency}
  ${iconStyles}
  import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
  import { lucideArrowRightIcon } from '@proto.ui/prototypes-lucide/icons/arrow-right';`,
  react: `${iconDependency}
${iconStyles}
import * as React from 'react';
import { createReactAdapter } from '@proto.ui/adapter-react';
import { lucideArrowRightIcon } from '@proto.ui/prototypes-lucide/icons/arrow-right';
import { ShadcnButton } from '../proto-ui/components/react';

const LucideArrowRightIcon = createReactAdapter(React)(lucideArrowRightIcon);`,
  vue: `${iconDependency}
${iconStyles}
import * as Vue from 'vue';
import { createVueAdapter } from '@proto.ui/adapter-vue';
import { lucideArrowRightIcon } from '@proto.ui/prototypes-lucide/icons/arrow-right';
import { ShadcnButton } from '../proto-ui/components/vue';

const LucideArrowRightIcon = createVueAdapter(Vue)(lucideArrowRightIcon);`,
  vue2: `${iconDependency}
${iconStyles}
import Vue from 'vue';
import { createVue2Adapter } from '@proto.ui/adapter-vue2';
import { lucideArrowRightIcon } from '@proto.ui/prototypes-lucide/icons/arrow-right';
import { ShadcnButton } from '../proto-ui/components/vue2';

const adapt = createVue2Adapter({
  extend: Vue.extend.bind(Vue),
  nextTick: Vue.nextTick.bind(Vue),
  set: Vue.set.bind(Vue),
  delete: Vue.delete.bind(Vue),
});
const LucideArrowRightIcon = adapt(lucideArrowRightIcon);`,
} satisfies Record<RuntimeId, string>;

export const codeMap: Record<RuntimeId, Record<string, string>> = {
  wc: {
    'demo-button-default': formatCode(`
<div class="flex flex-wrap items-center gap-3">
  <proto-ui-shadcn-button id="default-button">Default</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const button = document.querySelector('#default-button');
  if (!(button instanceof HTMLElement)) throw new Error('Missing #default-button');
  setElementProps(button, { styleProfile: 'rhea' });
</script>
    `),
    'demo-button-destructive': formatCode(`
<div class="flex flex-wrap items-center gap-3">
  <proto-ui-shadcn-button id="destructive-button">Destructive</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const button = document.querySelector('#destructive-button');
  if (!(button instanceof HTMLElement)) throw new Error('Missing #destructive-button');
  setElementProps(button, { styleProfile: 'rhea', variant: 'destructive' });
</script>
    `),
    'demo-button-disabled': formatCode(`
<div class="flex flex-wrap items-center gap-3">
  <proto-ui-shadcn-button id="disabled-button">Disabled</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const button = document.querySelector('#disabled-button');
  if (!(button instanceof HTMLElement)) throw new Error('Missing #disabled-button');
  setElementProps(button, { styleProfile: 'rhea', disabled: true });
</script>
    `),
    'demo-button-ghost': formatCode(`
<div id="ghost-demo" class="flex flex-wrap items-center gap-3">
  <proto-ui-shadcn-button>Ghost</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Disabled ghost</proto-ui-shadcn-button>
  <div role="status" aria-live="polite">Enabled activations: 0; disabled activations: 0</div>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const demo = document.querySelector('#ghost-demo');
  if (!(demo instanceof HTMLElement)) throw new Error('Missing #ghost-demo');
  const buttons = demo.querySelectorAll('proto-ui-shadcn-button');
  const counts = [0, 0];
  buttons.forEach((button, index) => {
    if (!(button instanceof HTMLElement)) throw new Error('Missing Ghost Button');
    setElementProps(button, { styleProfile: 'rhea', variant: 'ghost', disabled: index === 1 });
    button.addEventListener('click', (event) => {
      if (!(event instanceof CustomEvent) || event.target !== button) return;
      counts[index]++;
      demo.querySelector('[role="status"]').textContent =
        'Enabled activations: ' + counts[0] + '; disabled activations: ' + counts[1];
    });
  });
</script>
    `),
    'demo-button-outline': formatCode(`
<div class="flex flex-wrap items-center gap-3">
  <proto-ui-shadcn-button id="outline-button">Outline</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const button = document.querySelector('#outline-button');
  if (!(button instanceof HTMLElement)) throw new Error('Missing #outline-button');
  setElementProps(button, { styleProfile: 'rhea', variant: 'outline' });
</script>
    `),
    'demo-button-secondary': formatCode(`
<div class="flex flex-wrap items-center gap-3">
  <proto-ui-shadcn-button id="secondary-button">Secondary</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const button = document.querySelector('#secondary-button');
  if (!(button instanceof HTMLElement)) throw new Error('Missing #secondary-button');
  setElementProps(button, { styleProfile: 'rhea', variant: 'secondary' });
</script>
    `),
    'demo-button-sizes': formatCode(`
<div id="button-sizes-demo" class="flex flex-wrap items-center justify-center gap-4">
  <div class="flex items-center gap-2">
    <proto-ui-shadcn-button>Extra Small</proto-ui-shadcn-button>
    <proto-ui-shadcn-button><app-arrow-right-icon data-size="12"></app-arrow-right-icon><span class="sr-only">Extra small icon</span></proto-ui-shadcn-button>
  </div>
  <div class="flex items-center gap-2">
    <proto-ui-shadcn-button>Small</proto-ui-shadcn-button>
    <proto-ui-shadcn-button><app-arrow-right-icon data-size="14"></app-arrow-right-icon><span class="sr-only">Small icon</span></proto-ui-shadcn-button>
  </div>
  <div class="flex items-center gap-2">
    <proto-ui-shadcn-button>Default</proto-ui-shadcn-button>
    <proto-ui-shadcn-button><app-arrow-right-icon data-size="16"></app-arrow-right-icon><span class="sr-only">Default icon</span></proto-ui-shadcn-button>
  </div>
  <div class="flex items-center gap-2">
    <proto-ui-shadcn-button>Large</proto-ui-shadcn-button>
    <proto-ui-shadcn-button><app-arrow-right-icon data-size="18"></app-arrow-right-icon><span class="sr-only">Large icon</span></proto-ui-shadcn-button>
  </div>
  <proto-ui-shadcn-button><app-arrow-right-icon data-size="14"></app-arrow-right-icon><span class="sr-only">Compact icon</span></proto-ui-shadcn-button>
</div>
<script type="module">
  ${buttonIconSetup.wc}
  const props = [
    { styleProfile: 'rhea', size: 'xs', variant: 'outline' },
    { styleProfile: 'rhea', size: 'icon-xs', variant: 'outline' },
    { styleProfile: 'rhea', size: 'sm', variant: 'outline' },
    { styleProfile: 'rhea', size: 'icon-sm', variant: 'outline' },
    { styleProfile: 'rhea', size: 'default', variant: 'outline' },
    { styleProfile: 'rhea', size: 'icon', variant: 'outline' },
    { styleProfile: 'rhea', size: 'lg', variant: 'outline' },
    { styleProfile: 'rhea', size: 'icon-lg', variant: 'outline' },
    { styleProfile: 'rhea', size: 'icon-compact', variant: 'outline' },
  ];
  document.querySelectorAll('#button-sizes-demo proto-ui-shadcn-button').forEach((button, index) => {
    if (!(button instanceof HTMLElement)) throw new Error('Missing size Button');
    setElementProps(button, props[index]);
  });
  document.querySelectorAll('#button-sizes-demo app-arrow-right-icon').forEach((icon) => {
    if (!(icon instanceof HTMLElement)) throw new Error('Missing size icon');
    setElementProps(icon, { size: Number(icon.dataset.size) });
  });
  AdaptToWebComponent(lucideArrowRightIcon, { registerAs: 'app-arrow-right-icon' });
</script>
    `),
    'demo-button-states': formatCode(`
<div id="button-states-demo" class="flex flex-wrap items-center justify-center gap-3">
  <proto-ui-shadcn-button>Default</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Disabled</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Disabled outline</proto-ui-shadcn-button>
  <proto-ui-shadcn-button><span aria-hidden="true">+</span><span class="sr-only">Add</span></proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const props = [
    { styleProfile: 'rhea' },
    { styleProfile: 'rhea', disabled: true },
    { styleProfile: 'rhea', variant: 'outline', disabled: true },
    { styleProfile: 'rhea', variant: 'ghost', size: 'icon' },
  ];
  document.querySelectorAll('#button-states-demo proto-ui-shadcn-button').forEach((button, index) => {
    if (!(button instanceof HTMLElement)) throw new Error('Missing state Button');
    setElementProps(button, props[index]);
  });
</script>
    `),
    'demo-button-variants': formatCode(`
<div id="button-variants-demo" class="flex flex-wrap items-center justify-center gap-3">
  <proto-ui-shadcn-button>Default</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Secondary</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Outline</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Ghost</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Destructive</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Link</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const props = [
    { styleProfile: 'rhea', variant: 'default' },
    { styleProfile: 'rhea', variant: 'secondary' },
    { styleProfile: 'rhea', variant: 'outline' },
    { styleProfile: 'rhea', variant: 'ghost' },
    { styleProfile: 'rhea', variant: 'destructive' },
    { styleProfile: 'rhea', variant: 'link' },
  ];
  document.querySelectorAll('#button-variants-demo proto-ui-shadcn-button').forEach((button, index) => {
    if (!(button instanceof HTMLElement)) throw new Error('Missing variant Button');
    setElementProps(button, props[index]);
  });
</script>
    `),
    'demo-button': formatCode(`
<div id="button-demo" class="flex flex-wrap items-center justify-center gap-3">
  <proto-ui-shadcn-button>Button</proto-ui-shadcn-button>
  <proto-ui-shadcn-button><app-arrow-right-icon></app-arrow-right-icon><span class="sr-only">Submit</span></proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Primary</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Destructive</proto-ui-shadcn-button>
</div>
<script type="module">
  ${buttonIconSetup.wc}
  const props = [
    { styleProfile: 'rhea', variant: 'outline' },
    { styleProfile: 'rhea', variant: 'outline', size: 'icon' },
    { styleProfile: 'rhea' },
    { styleProfile: 'rhea', variant: 'destructive' },
  ];
  document.querySelectorAll('#button-demo proto-ui-shadcn-button').forEach((button, index) => {
    if (!(button instanceof HTMLElement)) throw new Error('Missing example Button');
    setElementProps(button, props[index]);
  });
  const icon = document.querySelector('#button-demo app-arrow-right-icon');
  if (!(icon instanceof HTMLElement)) throw new Error('Missing Submit icon');
  setElementProps(icon, { size: 16 });
  AdaptToWebComponent(lucideArrowRightIcon, { registerAs: 'app-arrow-right-icon' });
</script>
    `),
    'demo-button-secondary-example': formatCode(`
<div id="button-secondary-demo" class="flex flex-wrap items-center justify-center gap-3">
  <proto-ui-shadcn-button>Default</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Secondary</proto-ui-shadcn-button>
  <proto-ui-shadcn-button>Outline</proto-ui-shadcn-button>
</div>
<script type="module">
  import { setElementProps } from '@proto.ui/adapter-web-component';
  const props = [
    { styleProfile: 'rhea' },
    { styleProfile: 'rhea', variant: 'secondary' },
    { styleProfile: 'rhea', variant: 'outline' },
  ];
  document.querySelectorAll('#button-secondary-demo proto-ui-shadcn-button').forEach((button, index) => {
    if (!(button instanceof HTMLElement)) throw new Error('Missing secondary example Button');
    setElementProps(button, props[index]);
  });
</script>
    `),
  },
  react: {
    'demo-button-default': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonDefaultDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-destructive': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonDestructiveDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-disabled': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonDisabledDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShadcnButton styleProfile="rhea" disabled>Disabled</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-ghost': formatCode(`
import { useState } from 'react';
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonGhostDemo() {
  const [enabled, setEnabled] = useState(0);
  const [disabled, setDisabled] = useState(0);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShadcnButton styleProfile="rhea" variant="ghost" onClick={() => setEnabled((n) => n + 1)}>Ghost</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="ghost" disabled onClick={() => setDisabled((n) => n + 1)}>Disabled ghost</ShadcnButton>
      <div role="status" aria-live="polite">Enabled activations: {enabled}; disabled activations: {disabled}</div>
    </div>
  );
}
    `),
    'demo-button-outline': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonOutlineDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-secondary': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonSecondaryDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-sizes': formatCode(`
${buttonIconSetup.react}

export function DemoButtonSizesDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-4">
      <div className="flex items-center gap-2">
        <ShadcnButton styleProfile="rhea" size="xs" variant="outline">Extra Small</ShadcnButton>
        <ShadcnButton styleProfile="rhea" size="icon-xs" variant="outline">
          <LucideArrowRightIcon size={12} />
          <span className="sr-only">Extra small icon</span>
        </ShadcnButton>
      </div>
      <div className="flex items-center gap-2">
        <ShadcnButton styleProfile="rhea" size="sm" variant="outline">Small</ShadcnButton>
        <ShadcnButton styleProfile="rhea" size="icon-sm" variant="outline">
          <LucideArrowRightIcon size={14} />
          <span className="sr-only">Small icon</span>
        </ShadcnButton>
      </div>
      <div className="flex items-center gap-2">
        <ShadcnButton styleProfile="rhea" variant="outline">Default</ShadcnButton>
        <ShadcnButton styleProfile="rhea" size="icon" variant="outline">
          <LucideArrowRightIcon size={16} />
          <span className="sr-only">Default icon</span>
        </ShadcnButton>
      </div>
      <div className="flex items-center gap-2">
        <ShadcnButton styleProfile="rhea" size="lg" variant="outline">Large</ShadcnButton>
        <ShadcnButton styleProfile="rhea" size="icon-lg" variant="outline">
          <LucideArrowRightIcon size={18} />
          <span className="sr-only">Large icon</span>
        </ShadcnButton>
      </div>
      <ShadcnButton styleProfile="rhea" size="icon-compact" variant="outline">
        <LucideArrowRightIcon size={14} />
        <span className="sr-only">Compact icon</span>
      </ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-states': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonStatesDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
      <ShadcnButton styleProfile="rhea" disabled>Disabled</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="outline" disabled>
        Disabled outline
      </ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="ghost" size="icon">
        <span aria-hidden="true">+</span><span className="sr-only">Add</span>
      </ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-variants': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonVariantsDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="ghost">Ghost</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="link">Link</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button': formatCode(`
${buttonIconSetup.react}

export function DemoButtonDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <ShadcnButton styleProfile="rhea" variant="outline">Button</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="outline" size="icon">
        <LucideArrowRightIcon size={16} />
        <span className="sr-only">Submit</span>
      </ShadcnButton>
      <ShadcnButton styleProfile="rhea">Primary</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
    </div>
  );
}
    `),
    'demo-button-secondary-example': formatCode(`
import { ShadcnButton } from '../proto-ui/components/react';

export function DemoButtonSecondaryExampleDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
      <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
    </div>
  );
}
    `),
  },
  vue: {
    'demo-button-default': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
  </div>
</template>
    `),
    'demo-button-destructive': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
  </div>
</template>
    `),
    'demo-button-disabled': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" :disabled="true">Disabled</ShadcnButton>
  </div>
</template>
    `),
    'demo-button-ghost': formatCode(`
<script setup lang="ts">
import { ref } from 'vue';
import { ShadcnButton } from '../proto-ui/components/vue';
const enabled = ref(0);
const disabled = ref(0);
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="ghost" @click="enabled++">Ghost</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="ghost" :disabled="true" @click="disabled++">Disabled ghost</ShadcnButton>
    <div role="status" aria-live="polite">Enabled activations: {{ enabled }}; disabled activations: {{ disabled }}</div>
  </div>
</template>
    `),
    'demo-button-outline': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
  </div>
</template>
    `),
    'demo-button-secondary': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
  </div>
</template>
    `),
    'demo-button-sizes': formatCode(`
<script setup lang="ts">
${buttonIconSetup.vue}
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-4">
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" size="xs" variant="outline">Extra Small</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon-xs" variant="outline"><LucideArrowRightIcon :size="12" /><span class="sr-only">Extra small icon</span></ShadcnButton>
    </div>
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" size="sm" variant="outline">Small</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon-sm" variant="outline"><LucideArrowRightIcon :size="14" /><span class="sr-only">Small icon</span></ShadcnButton>
    </div>
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" variant="outline">Default</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon" variant="outline"><LucideArrowRightIcon :size="16" /><span class="sr-only">Default icon</span></ShadcnButton>
    </div>
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" size="lg" variant="outline">Large</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon-lg" variant="outline"><LucideArrowRightIcon :size="18" /><span class="sr-only">Large icon</span></ShadcnButton>
    </div>
    <ShadcnButton styleProfile="rhea" size="icon-compact" variant="outline"><LucideArrowRightIcon :size="14" /><span class="sr-only">Compact icon</span></ShadcnButton>
  </div>
</template>
    `),
    'demo-button-states': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    <ShadcnButton styleProfile="rhea" :disabled="true">Disabled</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline" :disabled="true">Disabled outline</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="ghost" size="icon"><span aria-hidden="true">+</span><span class="sr-only">Add</span></ShadcnButton>
  </div>
</template>
    `),
    'demo-button-variants': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="ghost">Ghost</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="link">Link</ShadcnButton>
  </div>
</template>
    `),
    'demo-button': formatCode(`
<script setup lang="ts">
${buttonIconSetup.vue}
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="outline">Button</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline" size="icon"><LucideArrowRightIcon :size="16" /><span class="sr-only">Submit</span></ShadcnButton>
    <ShadcnButton styleProfile="rhea">Primary</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
  </div>
</template>
    `),
    'demo-button-secondary-example': formatCode(`
<script setup lang="ts">
import { ShadcnButton } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
  </div>
</template>
    `),
  },
  vue2: {
    'demo-button-default': formatCode(`
<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button-destructive': formatCode(`
<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button-disabled': formatCode(`
<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" :disabled="true">Disabled</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button-ghost': formatCode(`
<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="ghost" @click="enabled++">Ghost</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="ghost" :disabled="true" @click="disabled++">Disabled ghost</ShadcnButton>
    <div role="status" aria-live="polite">Enabled activations: {{ enabled }}; disabled activations: {{ disabled }}</div>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';
export default {
  components: { ShadcnButton },
  data() { return { enabled: 0, disabled: 0 }; },
};
</script>
    `),
    'demo-button-outline': formatCode(`
<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button-secondary': formatCode(`
<template>
  <div class="flex flex-wrap items-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button-sizes': formatCode(`
<template>
  <div class="flex flex-wrap items-center justify-center gap-4">
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" size="xs" variant="outline">Extra Small</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon-xs" variant="outline"><LucideArrowRightIcon :size="12" /><span class="sr-only">Extra small icon</span></ShadcnButton>
    </div>
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" size="sm" variant="outline">Small</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon-sm" variant="outline"><LucideArrowRightIcon :size="14" /><span class="sr-only">Small icon</span></ShadcnButton>
    </div>
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" variant="outline">Default</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon" variant="outline"><LucideArrowRightIcon :size="16" /><span class="sr-only">Default icon</span></ShadcnButton>
    </div>
    <div class="flex items-center gap-2">
      <ShadcnButton styleProfile="rhea" size="lg" variant="outline">Large</ShadcnButton>
      <ShadcnButton styleProfile="rhea" size="icon-lg" variant="outline"><LucideArrowRightIcon :size="18" /><span class="sr-only">Large icon</span></ShadcnButton>
    </div>
    <ShadcnButton styleProfile="rhea" size="icon-compact" variant="outline"><LucideArrowRightIcon :size="14" /><span class="sr-only">Compact icon</span></ShadcnButton>
  </div>
</template>

<script>
${buttonIconSetup.vue2}

export default {
  components: {
    ShadcnButton,
    LucideArrowRightIcon,
  },
};
</script>
    `),
    'demo-button-states': formatCode(`
<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    <ShadcnButton styleProfile="rhea" :disabled="true">Disabled</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline" :disabled="true">Disabled outline</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="ghost" size="icon"><span aria-hidden="true">+</span><span class="sr-only">Add</span></ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button-variants': formatCode(`
<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="ghost">Ghost</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="link">Link</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
    'demo-button': formatCode(`
<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea" variant="outline">Button</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline" size="icon"><LucideArrowRightIcon :size="16" /><span class="sr-only">Submit</span></ShadcnButton>
    <ShadcnButton styleProfile="rhea">Primary</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="destructive">Destructive</ShadcnButton>
  </div>
</template>

<script>
${buttonIconSetup.vue2}

export default {
  components: {
    ShadcnButton,
    LucideArrowRightIcon,
  },
};
</script>
    `),
    'demo-button-secondary-example': formatCode(`
<template>
  <div class="flex flex-wrap items-center justify-center gap-3">
    <ShadcnButton styleProfile="rhea">Default</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="secondary">Secondary</ShadcnButton>
    <ShadcnButton styleProfile="rhea" variant="outline">Outline</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton } from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnButton,
  },
};
</script>
    `),
  },
};
