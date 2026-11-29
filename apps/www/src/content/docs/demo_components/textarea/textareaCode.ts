import { formatCode } from '../../../../utils/conversionUtils';
import type { RuntimeId } from '@/components/PrototypePreviewer/runtimes/ids';

export const codeMap: Record<RuntimeId, Record<string, string>> = {
  wc: {
    'demo-shadcn-textarea': formatCode(`
<wc-shadcn-textarea-root
  style-profile="rhea"
  placeholder="Type your message here."
  aria-label="Message"
  rows="4"
></wc-shadcn-textarea-root>
    `),
    'demo-shadcn-textarea-field': formatCode(`
<wc-shadcn-field-root style-profile="rhea">
  <wc-shadcn-field-label style-profile="rhea">Message</wc-shadcn-field-label>
  <wc-shadcn-field-description style-profile="rhea">Enter your message below.</wc-shadcn-field-description>
  <wc-shadcn-field-textarea
    style-profile="rhea"
    placeholder="Type your message here."
    rows="4"
  ></wc-shadcn-field-textarea>
</wc-shadcn-field-root>
    `),
    'demo-shadcn-textarea-disabled': formatCode(`
<wc-shadcn-field-root style-profile="rhea" disabled>
  <wc-shadcn-field-label style-profile="rhea">Message</wc-shadcn-field-label>
  <wc-shadcn-field-textarea
    style-profile="rhea"
    placeholder="Type your message here."
    rows="3"
  ></wc-shadcn-field-textarea>
</wc-shadcn-field-root>
    `),
    'demo-shadcn-textarea-invalid': formatCode(`
<wc-shadcn-field-root style-profile="rhea" invalid>
  <wc-shadcn-field-label style-profile="rhea">Message</wc-shadcn-field-label>
  <wc-shadcn-field-textarea
    style-profile="rhea"
    placeholder="Type your message here."
    rows="3"
  ></wc-shadcn-field-textarea>
  <wc-shadcn-field-error style-profile="rhea"></wc-shadcn-field-error>
</wc-shadcn-field-root>
    `),
    'demo-shadcn-textarea-button': formatCode(`
<div class="grid w-full max-w-md gap-2">
  <wc-shadcn-textarea-root
    style-profile="rhea"
    placeholder="Type your message here."
    aria-label="Message"
    rows="3"
  ></wc-shadcn-textarea-root>
  <wc-shadcn-button style-profile="rhea">Send message</wc-shadcn-button>
</div>
    `),
    'demo-shadcn-textarea-rtl': formatCode(`
<div dir="rtl" class="w-full max-w-xs">
  <wc-shadcn-field-root style-profile="rhea">
    <wc-shadcn-field-label style-profile="rhea">التعليقات</wc-shadcn-field-label>
    <wc-shadcn-field-textarea
      style-profile="rhea"
      placeholder="تعليقاتك تساعدنا على التحسين..."
      rows="4"
    ></wc-shadcn-field-textarea>
    <wc-shadcn-field-description style-profile="rhea">شاركنا أفكارك حول خدمتنا.</wc-shadcn-field-description>
  </wc-shadcn-field-root>
</div>
    `),
    'demo-brutalist-textarea': formatCode(`
<wc-brutalist-textarea-root
  placeholder="Type your message here."
  aria-label="Message"
  rows="4"
></wc-brutalist-textarea-root>
    `),
    'demo-brutalist-textarea-field': formatCode(`
<wc-brutalist-field-root>
  <wc-brutalist-field-label>Message</wc-brutalist-field-label>
  <wc-brutalist-field-description>Enter your message below.</wc-brutalist-field-description>
  <wc-brutalist-field-textarea
    placeholder="Type your message here."
    rows="4"
  ></wc-brutalist-field-textarea>
</wc-brutalist-field-root>
    `),
    'demo-brutalist-textarea-disabled': formatCode(`
<wc-brutalist-field-root disabled>
  <wc-brutalist-field-label>Message</wc-brutalist-field-label>
  <wc-brutalist-field-textarea
    placeholder="Type your message here."
    rows="3"
  ></wc-brutalist-field-textarea>
</wc-brutalist-field-root>
    `),
    'demo-brutalist-textarea-invalid': formatCode(`
<wc-brutalist-field-root invalid>
  <wc-brutalist-field-label>Message</wc-brutalist-field-label>
  <wc-brutalist-field-textarea
    placeholder="Type your message here."
    rows="3"
  ></wc-brutalist-field-textarea>
  <wc-brutalist-field-error></wc-brutalist-field-error>
</wc-brutalist-field-root>
    `),
    'demo-brutalist-textarea-button': formatCode(`
<div class="grid w-full max-w-md gap-3">
  <wc-brutalist-textarea-root
    placeholder="Type your message here."
    aria-label="Message"
    rows="3"
  ></wc-brutalist-textarea-root>
  <wc-brutalist-button>Send message</wc-brutalist-button>
</div>
    `),
    'demo-duostrap-textarea': formatCode(`
<wc-duostrap-textarea-root
  placeholder="Type your message here."
  aria-label="Message"
  rows="4"
></wc-duostrap-textarea-root>
    `),
    'demo-duostrap-textarea-field': formatCode(`
<wc-duostrap-field-root>
  <wc-duostrap-field-label>Message</wc-duostrap-field-label>
  <wc-duostrap-field-textarea
    placeholder="Type your message here."
    rows="4"
  ></wc-duostrap-field-textarea>
  <wc-duostrap-field-description>Enter your message below.</wc-duostrap-field-description>
</wc-duostrap-field-root>
    `),
    'demo-duostrap-textarea-disabled': formatCode(`
<wc-duostrap-field-root disabled>
  <wc-duostrap-field-label>Message</wc-duostrap-field-label>
  <wc-duostrap-field-textarea
    placeholder="Type your message here."
    rows="3"
  ></wc-duostrap-field-textarea>
</wc-duostrap-field-root>
    `),
    'demo-duostrap-textarea-invalid': formatCode(`
<wc-duostrap-field-root invalid>
  <wc-duostrap-field-label>Message</wc-duostrap-field-label>
  <wc-duostrap-field-textarea
    placeholder="Type your message here."
    rows="3"
  ></wc-duostrap-field-textarea>
  <wc-duostrap-field-error></wc-duostrap-field-error>
</wc-duostrap-field-root>
    `),
    'demo-duostrap-textarea-button': formatCode(`
<div class="flex flex-col items-start gap-2">
  <wc-duostrap-textarea-root
    placeholder="Type your message here."
    aria-label="Message"
    rows="3"
  ></wc-duostrap-textarea-root>
  <wc-duostrap-button>Send message</wc-duostrap-button>
</div>
    `),
    'demo-liquid-glass-textarea': formatCode(`
<div class="grid gap-3 rounded-3xl p-6">
  <wc-liquid-glass-label-root>Message</wc-liquid-glass-label-root>
  <wc-liquid-glass-textarea-root
    placeholder="Type your message here."
    rows="4"
  ></wc-liquid-glass-textarea-root>
</div>
    `),
    'demo-liquid-glass-textarea-field': formatCode(`
<wc-liquid-glass-field-root>
  <wc-liquid-glass-field-label>Message</wc-liquid-glass-field-label>
  <wc-liquid-glass-field-description>Enter your message below.</wc-liquid-glass-field-description>
  <wc-liquid-glass-field-textarea
    placeholder="Type your message here."
    rows="4"
  ></wc-liquid-glass-field-textarea>
</wc-liquid-glass-field-root>
    `),
    'demo-liquid-glass-textarea-disabled': formatCode(`
<wc-liquid-glass-field-root disabled>
  <wc-liquid-glass-field-label>Message</wc-liquid-glass-field-label>
  <wc-liquid-glass-field-textarea
    default-value="This message is archived and cannot be edited."
    rows="3"
  ></wc-liquid-glass-field-textarea>
</wc-liquid-glass-field-root>
    `),
    'demo-liquid-glass-textarea-invalid': formatCode(`
<wc-liquid-glass-field-root invalid>
  <wc-liquid-glass-field-label>Message</wc-liquid-glass-field-label>
  <wc-liquid-glass-field-textarea
    placeholder="Type your message here."
    rows="3"
  ></wc-liquid-glass-field-textarea>
  <wc-liquid-glass-field-error></wc-liquid-glass-field-error>
</wc-liquid-glass-field-root>
    `),
    'demo-liquid-glass-textarea-button': formatCode(`
<div class="grid gap-4 rounded-3xl p-6">
  <wc-liquid-glass-textarea-root
    placeholder="Type your message here."
    aria-label="Message"
    rows="3"
  ></wc-liquid-glass-textarea-root>
  <div class="flex justify-end gap-3">
    <wc-liquid-glass-button variant="regular">Cancel</wc-liquid-glass-button>
    <wc-liquid-glass-button variant="prominent">Send message</wc-liquid-glass-button>
  </div>
</div>
    `),
  },
  react: {
    'demo-shadcn-textarea': formatCode(`
import { ShadcnTextareaRoot } from '../proto-ui/components/react';

export function TextareaDemo() {
  return (
    <ShadcnTextareaRoot
      styleProfile="rhea"
      placeholder="Type your message here."
      ariaLabel="Message"
      rows={4}
    />
  );
}
    `),
    'demo-shadcn-textarea-field': formatCode(`
import {
  ShadcnFieldDescription,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/react';

export function TextareaFieldDemo() {
  return (
    <ShadcnFieldRoot styleProfile="rhea">
      <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
      <ShadcnFieldDescription styleProfile="rhea">Enter your message below.</ShadcnFieldDescription>
      <ShadcnFieldTextarea
        styleProfile="rhea"
        placeholder="Type your message here."
        rows={4}
      />
    </ShadcnFieldRoot>
  );
}
    `),
    'demo-shadcn-textarea-disabled': formatCode(`
import {
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/react';

export function TextareaDisabledDemo() {
  return (
    <ShadcnFieldRoot styleProfile="rhea" disabled>
      <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
      <ShadcnFieldTextarea
        styleProfile="rhea"
        placeholder="Type your message here."
        rows={3}
      />
    </ShadcnFieldRoot>
  );
}
    `),
    'demo-shadcn-textarea-invalid': formatCode(`
import {
  ShadcnFieldError,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/react';

export function TextareaInvalidDemo() {
  return (
    <ShadcnFieldRoot
      styleProfile="rhea"
      invalid
      errors={['Please enter a valid message.']}
    >
      <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
      <ShadcnFieldTextarea
        styleProfile="rhea"
        placeholder="Type your message here."
        rows={3}
      />
      <ShadcnFieldError styleProfile="rhea" />
    </ShadcnFieldRoot>
  );
}
    `),
    'demo-shadcn-textarea-button': formatCode(`
import { ShadcnButton, ShadcnTextareaRoot } from '../proto-ui/components/react';

export function TextareaButtonDemo() {
  return (
    <div className="grid w-full max-w-md gap-2">
      <ShadcnTextareaRoot
        styleProfile="rhea"
        placeholder="Type your message here."
        ariaLabel="Message"
        rows={3}
      />
      <ShadcnButton styleProfile="rhea">Send message</ShadcnButton>
    </div>
  );
}
    `),
    'demo-shadcn-textarea-rtl': formatCode(`
import {
  ShadcnFieldDescription,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/react';

export function TextareaRtlDemo() {
  return (
    <div dir="rtl" className="w-full max-w-xs">
      <ShadcnFieldRoot styleProfile="rhea">
        <ShadcnFieldLabel styleProfile="rhea">التعليقات</ShadcnFieldLabel>
        <ShadcnFieldTextarea
          styleProfile="rhea"
          placeholder="تعليقاتك تساعدنا على التحسين..."
          rows={4}
        />
        <ShadcnFieldDescription styleProfile="rhea">
          شاركنا أفكارك حول خدمتنا.
        </ShadcnFieldDescription>
      </ShadcnFieldRoot>
    </div>
  );
}
    `),
    'demo-brutalist-textarea': formatCode(`
import { BrutalistTextareaRoot } from '../proto-ui/components/react';

export function BrutalistTextareaDemo() {
  return (
    <BrutalistTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      rows={4}
    />
  );
}
    `),
    'demo-brutalist-textarea-field': formatCode(`
import {
  BrutalistFieldDescription,
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/react';

export function BrutalistTextareaFieldDemo() {
  return (
    <BrutalistFieldRoot>
      <BrutalistFieldLabel>Message</BrutalistFieldLabel>
      <BrutalistFieldDescription>Enter your message below.</BrutalistFieldDescription>
      <BrutalistFieldTextarea placeholder="Type your message here." rows={4} />
    </BrutalistFieldRoot>
  );
}
    `),
    'demo-brutalist-textarea-disabled': formatCode(`
import {
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/react';

export function BrutalistTextareaDisabledDemo() {
  return (
    <BrutalistFieldRoot disabled>
      <BrutalistFieldLabel>Message</BrutalistFieldLabel>
      <BrutalistFieldTextarea placeholder="Type your message here." rows={3} />
    </BrutalistFieldRoot>
  );
}
    `),
    'demo-brutalist-textarea-invalid': formatCode(`
import {
  BrutalistFieldError,
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/react';

export function BrutalistTextareaInvalidDemo() {
  return (
    <BrutalistFieldRoot invalid errors={['Please enter a valid message.']}>
      <BrutalistFieldLabel>Message</BrutalistFieldLabel>
      <BrutalistFieldTextarea placeholder="Type your message here." rows={3} />
      <BrutalistFieldError />
    </BrutalistFieldRoot>
  );
}
    `),
    'demo-brutalist-textarea-button': formatCode(`
import { BrutalistButton, BrutalistTextareaRoot } from '../proto-ui/components/react';

export function BrutalistTextareaButtonDemo() {
  return (
    <div className="grid w-full max-w-md gap-3">
      <BrutalistTextareaRoot
        placeholder="Type your message here."
        ariaLabel="Message"
        rows={3}
      />
      <BrutalistButton>Send message</BrutalistButton>
    </div>
  );
}
    `),
    'demo-duostrap-textarea': formatCode(`
import { DuostrapTextareaRoot } from '../proto-ui/components/react';

export function BootstrapTextareaDemo() {
  return (
    <DuostrapTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      rows={4}
    />
  );
}
    `),
    'demo-duostrap-textarea-field': formatCode(`
import {
  DuostrapFieldDescription,
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/react';

export function BootstrapTextareaFieldDemo() {
  return (
    <DuostrapFieldRoot>
      <DuostrapFieldLabel>Message</DuostrapFieldLabel>
      <DuostrapFieldTextarea placeholder="Type your message here." rows={4} />
      <DuostrapFieldDescription>Enter your message below.</DuostrapFieldDescription>
    </DuostrapFieldRoot>
  );
}
    `),
    'demo-duostrap-textarea-disabled': formatCode(`
import {
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/react';

export function BootstrapTextareaDisabledDemo() {
  return (
    <DuostrapFieldRoot disabled>
      <DuostrapFieldLabel>Message</DuostrapFieldLabel>
      <DuostrapFieldTextarea placeholder="Type your message here." rows={3} />
    </DuostrapFieldRoot>
  );
}
    `),
    'demo-duostrap-textarea-invalid': formatCode(`
import {
  DuostrapFieldError,
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/react';

export function BootstrapTextareaInvalidDemo() {
  return (
    <DuostrapFieldRoot invalid errors={['Please enter a valid message.']}>
      <DuostrapFieldLabel>Message</DuostrapFieldLabel>
      <DuostrapFieldTextarea placeholder="Type your message here." rows={3} />
      <DuostrapFieldError />
    </DuostrapFieldRoot>
  );
}
    `),
    'demo-duostrap-textarea-button': formatCode(`
import { DuostrapButton, DuostrapTextareaRoot } from '../proto-ui/components/react';

export function BootstrapTextareaButtonDemo() {
  return (
    <div className="flex flex-col items-start gap-2">
      <DuostrapTextareaRoot
        placeholder="Type your message here."
        ariaLabel="Message"
        rows={3}
      />
      <DuostrapButton>Send message</DuostrapButton>
    </div>
  );
}
    `),
    'demo-liquid-glass-textarea': formatCode(`
import { LiquidGlassLabelRoot, LiquidGlassTextareaRoot } from '../proto-ui/components/react';

export function LiquidGlassTextareaDemo() {
  return (
    <div className="grid gap-3 rounded-3xl p-6">
      <LiquidGlassLabelRoot>Message</LiquidGlassLabelRoot>
      <LiquidGlassTextareaRoot placeholder="Type your message here." rows={4} />
    </div>
  );
}
    `),
    'demo-liquid-glass-textarea-field': formatCode(`
import {
  LiquidGlassFieldDescription,
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/react';

export function LiquidGlassTextareaFieldDemo() {
  return (
    <LiquidGlassFieldRoot>
      <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
      <LiquidGlassFieldDescription>Enter your message below.</LiquidGlassFieldDescription>
      <LiquidGlassFieldTextarea placeholder="Type your message here." rows={4} />
    </LiquidGlassFieldRoot>
  );
}
    `),
    'demo-liquid-glass-textarea-disabled': formatCode(`
import {
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/react';

export function LiquidGlassTextareaDisabledDemo() {
  return (
    <LiquidGlassFieldRoot disabled>
      <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
      <LiquidGlassFieldTextarea
        defaultValue="This message is archived and cannot be edited."
        rows={3}
      />
    </LiquidGlassFieldRoot>
  );
}
    `),
    'demo-liquid-glass-textarea-invalid': formatCode(`
import {
  LiquidGlassFieldError,
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/react';

export function LiquidGlassTextareaInvalidDemo() {
  return (
    <LiquidGlassFieldRoot invalid errors={['Please enter a valid message.']}>
      <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
      <LiquidGlassFieldTextarea placeholder="Type your message here." rows={3} />
      <LiquidGlassFieldError />
    </LiquidGlassFieldRoot>
  );
}
    `),
    'demo-liquid-glass-textarea-button': formatCode(`
import { LiquidGlassButton, LiquidGlassTextareaRoot } from '../proto-ui/components/react';

export function LiquidGlassTextareaButtonDemo() {
  return (
    <div className="grid gap-4 rounded-3xl p-6">
      <LiquidGlassTextareaRoot
        placeholder="Type your message here."
        ariaLabel="Message"
        rows={3}
      />
      <div className="flex justify-end gap-3">
        <LiquidGlassButton variant="regular">Cancel</LiquidGlassButton>
        <LiquidGlassButton variant="prominent">Send message</LiquidGlassButton>
      </div>
    </div>
  );
}
    `),
  },
  vue: {
    'demo-shadcn-textarea': formatCode(`
<script setup lang="ts">
import { ShadcnTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <ShadcnTextareaRoot
    styleProfile="rhea"
    placeholder="Type your message here."
    ariaLabel="Message"
    :rows="4"
  />
</template>
    `),
    'demo-shadcn-textarea-field': formatCode(`
<script setup lang="ts">
import {
  ShadcnFieldDescription,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <ShadcnFieldRoot styleProfile="rhea">
    <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
    <ShadcnFieldDescription styleProfile="rhea">Enter your message below.</ShadcnFieldDescription>
    <ShadcnFieldTextarea
      styleProfile="rhea"
      placeholder="Type your message here."
      :rows="4"
    />
  </ShadcnFieldRoot>
</template>
    `),
    'demo-shadcn-textarea-disabled': formatCode(`
<script setup lang="ts">
import {
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <ShadcnFieldRoot styleProfile="rhea" disabled>
    <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
    <ShadcnFieldTextarea
      styleProfile="rhea"
      placeholder="Type your message here."
      :rows="3"
    />
  </ShadcnFieldRoot>
</template>
    `),
    'demo-shadcn-textarea-invalid': formatCode(`
<script setup lang="ts">
import {
  ShadcnFieldError,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <ShadcnFieldRoot
    styleProfile="rhea"
    invalid
    :errors="['Please enter a valid message.']"
  >
    <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
    <ShadcnFieldTextarea
      styleProfile="rhea"
      placeholder="Type your message here."
      :rows="3"
    />
    <ShadcnFieldError styleProfile="rhea" />
  </ShadcnFieldRoot>
</template>
    `),
    'demo-shadcn-textarea-button': formatCode(`
<script setup lang="ts">
import { ShadcnButton, ShadcnTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <div class="grid w-full max-w-md gap-2">
    <ShadcnTextareaRoot
      styleProfile="rhea"
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <ShadcnButton styleProfile="rhea">Send message</ShadcnButton>
  </div>
</template>
    `),
    'demo-shadcn-textarea-rtl': formatCode(`
<script setup lang="ts">
import {
  ShadcnFieldDescription,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <div dir="rtl" class="w-full max-w-xs">
    <ShadcnFieldRoot styleProfile="rhea">
      <ShadcnFieldLabel styleProfile="rhea">التعليقات</ShadcnFieldLabel>
      <ShadcnFieldTextarea
        styleProfile="rhea"
        placeholder="تعليقاتك تساعدنا على التحسين..."
        :rows="4"
      />
      <ShadcnFieldDescription styleProfile="rhea">شاركنا أفكارك حول خدمتنا.</ShadcnFieldDescription>
    </ShadcnFieldRoot>
  </div>
</template>
    `),
    'demo-brutalist-textarea': formatCode(`
<script setup lang="ts">
import { BrutalistTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <BrutalistTextareaRoot
    placeholder="Type your message here."
    ariaLabel="Message"
    :rows="4"
  />
</template>
    `),
    'demo-brutalist-textarea-field': formatCode(`
<script setup lang="ts">
import {
  BrutalistFieldDescription,
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <BrutalistFieldRoot>
    <BrutalistFieldLabel>Message</BrutalistFieldLabel>
    <BrutalistFieldDescription>Enter your message below.</BrutalistFieldDescription>
    <BrutalistFieldTextarea placeholder="Type your message here." :rows="4" />
  </BrutalistFieldRoot>
</template>
    `),
    'demo-brutalist-textarea-disabled': formatCode(`
<script setup lang="ts">
import {
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <BrutalistFieldRoot disabled>
    <BrutalistFieldLabel>Message</BrutalistFieldLabel>
    <BrutalistFieldTextarea placeholder="Type your message here." :rows="3" />
  </BrutalistFieldRoot>
</template>
    `),
    'demo-brutalist-textarea-invalid': formatCode(`
<script setup lang="ts">
import {
  BrutalistFieldError,
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <BrutalistFieldRoot invalid :errors="['Please enter a valid message.']">
    <BrutalistFieldLabel>Message</BrutalistFieldLabel>
    <BrutalistFieldTextarea placeholder="Type your message here." :rows="3" />
    <BrutalistFieldError />
  </BrutalistFieldRoot>
</template>
    `),
    'demo-brutalist-textarea-button': formatCode(`
<script setup lang="ts">
import { BrutalistButton, BrutalistTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <div class="grid w-full max-w-md gap-3">
    <BrutalistTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <BrutalistButton>Send message</BrutalistButton>
  </div>
</template>
    `),
    'demo-duostrap-textarea': formatCode(`
<script setup lang="ts">
import { DuostrapTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <DuostrapTextareaRoot
    placeholder="Type your message here."
    ariaLabel="Message"
    :rows="4"
  />
</template>
    `),
    'demo-duostrap-textarea-field': formatCode(`
<script setup lang="ts">
import {
  DuostrapFieldDescription,
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <DuostrapFieldRoot>
    <DuostrapFieldLabel>Message</DuostrapFieldLabel>
    <DuostrapFieldTextarea placeholder="Type your message here." :rows="4" />
    <DuostrapFieldDescription>Enter your message below.</DuostrapFieldDescription>
  </DuostrapFieldRoot>
</template>
    `),
    'demo-duostrap-textarea-disabled': formatCode(`
<script setup lang="ts">
import {
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <DuostrapFieldRoot disabled>
    <DuostrapFieldLabel>Message</DuostrapFieldLabel>
    <DuostrapFieldTextarea placeholder="Type your message here." :rows="3" />
  </DuostrapFieldRoot>
</template>
    `),
    'demo-duostrap-textarea-invalid': formatCode(`
<script setup lang="ts">
import {
  DuostrapFieldError,
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <DuostrapFieldRoot invalid :errors="['Please enter a valid message.']">
    <DuostrapFieldLabel>Message</DuostrapFieldLabel>
    <DuostrapFieldTextarea placeholder="Type your message here." :rows="3" />
    <DuostrapFieldError />
  </DuostrapFieldRoot>
</template>
    `),
    'demo-duostrap-textarea-button': formatCode(`
<script setup lang="ts">
import { DuostrapButton, DuostrapTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <div class="flex flex-col items-start gap-2">
    <DuostrapTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <DuostrapButton>Send message</DuostrapButton>
  </div>
</template>
    `),
    'demo-liquid-glass-textarea': formatCode(`
<script setup lang="ts">
import { LiquidGlassLabelRoot, LiquidGlassTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <div class="grid gap-3 rounded-3xl p-6">
    <LiquidGlassLabelRoot>Message</LiquidGlassLabelRoot>
    <LiquidGlassTextareaRoot placeholder="Type your message here." :rows="4" />
  </div>
</template>
    `),
    'demo-liquid-glass-textarea-field': formatCode(`
<script setup lang="ts">
import {
  LiquidGlassFieldDescription,
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <LiquidGlassFieldRoot>
    <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
    <LiquidGlassFieldDescription>Enter your message below.</LiquidGlassFieldDescription>
    <LiquidGlassFieldTextarea placeholder="Type your message here." :rows="4" />
  </LiquidGlassFieldRoot>
</template>
    `),
    'demo-liquid-glass-textarea-disabled': formatCode(`
<script setup lang="ts">
import {
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <LiquidGlassFieldRoot disabled>
    <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
    <LiquidGlassFieldTextarea
      defaultValue="This message is archived and cannot be edited."
      :rows="3"
    />
  </LiquidGlassFieldRoot>
</template>
    `),
    'demo-liquid-glass-textarea-invalid': formatCode(`
<script setup lang="ts">
import {
  LiquidGlassFieldError,
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/vue';
</script>

<template>
  <LiquidGlassFieldRoot invalid :errors="['Please enter a valid message.']">
    <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
    <LiquidGlassFieldTextarea placeholder="Type your message here." :rows="3" />
    <LiquidGlassFieldError />
  </LiquidGlassFieldRoot>
</template>
    `),
    'demo-liquid-glass-textarea-button': formatCode(`
<script setup lang="ts">
import { LiquidGlassButton, LiquidGlassTextareaRoot } from '../proto-ui/components/vue';
</script>

<template>
  <div class="grid gap-4 rounded-3xl p-6">
    <LiquidGlassTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <div class="flex justify-end gap-3">
      <LiquidGlassButton variant="regular">Cancel</LiquidGlassButton>
      <LiquidGlassButton variant="prominent">Send message</LiquidGlassButton>
    </div>
  </div>
</template>
    `),
  },
  vue2: {
    'demo-shadcn-textarea': formatCode(`
<template>
  <ShadcnTextareaRoot
    styleProfile="rhea"
    placeholder="Type your message here."
    ariaLabel="Message"
    :rows="4"
  />
</template>

<script>
import { ShadcnTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { ShadcnTextareaRoot },
};
</script>
    `),
    'demo-shadcn-textarea-field': formatCode(`
<template>
  <ShadcnFieldRoot styleProfile="rhea">
    <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
    <ShadcnFieldDescription styleProfile="rhea">Enter your message below.</ShadcnFieldDescription>
    <ShadcnFieldTextarea
      styleProfile="rhea"
      placeholder="Type your message here."
      :rows="4"
    />
  </ShadcnFieldRoot>
</template>

<script>
import {
  ShadcnFieldDescription,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnFieldDescription,
    ShadcnFieldLabel,
    ShadcnFieldRoot,
    ShadcnFieldTextarea,
  },
};
</script>
    `),
    'demo-shadcn-textarea-disabled': formatCode(`
<template>
  <ShadcnFieldRoot styleProfile="rhea" disabled>
    <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
    <ShadcnFieldTextarea
      styleProfile="rhea"
      placeholder="Type your message here."
      :rows="3"
    />
  </ShadcnFieldRoot>
</template>

<script>
import {
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnFieldLabel,
    ShadcnFieldRoot,
    ShadcnFieldTextarea,
  },
};
</script>
    `),
    'demo-shadcn-textarea-invalid': formatCode(`
<template>
  <ShadcnFieldRoot
    styleProfile="rhea"
    invalid
    :errors="['Please enter a valid message.']"
  >
    <ShadcnFieldLabel styleProfile="rhea">Message</ShadcnFieldLabel>
    <ShadcnFieldTextarea
      styleProfile="rhea"
      placeholder="Type your message here."
      :rows="3"
    />
    <ShadcnFieldError styleProfile="rhea" />
  </ShadcnFieldRoot>
</template>

<script>
import {
  ShadcnFieldError,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnFieldError,
    ShadcnFieldLabel,
    ShadcnFieldRoot,
    ShadcnFieldTextarea,
  },
};
</script>
    `),
    'demo-shadcn-textarea-button': formatCode(`
<template>
  <div class="grid w-full max-w-md gap-2">
    <ShadcnTextareaRoot
      styleProfile="rhea"
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <ShadcnButton styleProfile="rhea">Send message</ShadcnButton>
  </div>
</template>

<script>
import { ShadcnButton, ShadcnTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { ShadcnButton, ShadcnTextareaRoot },
};
</script>
    `),
    'demo-shadcn-textarea-rtl': formatCode(`
<template>
  <div dir="rtl" class="w-full max-w-xs">
    <ShadcnFieldRoot styleProfile="rhea">
      <ShadcnFieldLabel styleProfile="rhea">التعليقات</ShadcnFieldLabel>
      <ShadcnFieldTextarea
        styleProfile="rhea"
        placeholder="تعليقاتك تساعدنا على التحسين..."
        :rows="4"
      />
      <ShadcnFieldDescription styleProfile="rhea">شاركنا أفكارك حول خدمتنا.</ShadcnFieldDescription>
    </ShadcnFieldRoot>
  </div>
</template>

<script>
import {
  ShadcnFieldDescription,
  ShadcnFieldLabel,
  ShadcnFieldRoot,
  ShadcnFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    ShadcnFieldDescription,
    ShadcnFieldLabel,
    ShadcnFieldRoot,
    ShadcnFieldTextarea,
  },
};
</script>
    `),
    'demo-brutalist-textarea': formatCode(`
<template>
  <BrutalistTextareaRoot
    placeholder="Type your message here."
    ariaLabel="Message"
    :rows="4"
  />
</template>

<script>
import { BrutalistTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { BrutalistTextareaRoot },
};
</script>
    `),
    'demo-brutalist-textarea-field': formatCode(`
<template>
  <BrutalistFieldRoot>
    <BrutalistFieldLabel>Message</BrutalistFieldLabel>
    <BrutalistFieldDescription>Enter your message below.</BrutalistFieldDescription>
    <BrutalistFieldTextarea placeholder="Type your message here." :rows="4" />
  </BrutalistFieldRoot>
</template>

<script>
import {
  BrutalistFieldDescription,
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    BrutalistFieldDescription,
    BrutalistFieldLabel,
    BrutalistFieldRoot,
    BrutalistFieldTextarea,
  },
};
</script>
    `),
    'demo-brutalist-textarea-disabled': formatCode(`
<template>
  <BrutalistFieldRoot disabled>
    <BrutalistFieldLabel>Message</BrutalistFieldLabel>
    <BrutalistFieldTextarea placeholder="Type your message here." :rows="3" />
  </BrutalistFieldRoot>
</template>

<script>
import {
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    BrutalistFieldLabel,
    BrutalistFieldRoot,
    BrutalistFieldTextarea,
  },
};
</script>
    `),
    'demo-brutalist-textarea-invalid': formatCode(`
<template>
  <BrutalistFieldRoot invalid :errors="['Please enter a valid message.']">
    <BrutalistFieldLabel>Message</BrutalistFieldLabel>
    <BrutalistFieldTextarea placeholder="Type your message here." :rows="3" />
    <BrutalistFieldError />
  </BrutalistFieldRoot>
</template>

<script>
import {
  BrutalistFieldError,
  BrutalistFieldLabel,
  BrutalistFieldRoot,
  BrutalistFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    BrutalistFieldError,
    BrutalistFieldLabel,
    BrutalistFieldRoot,
    BrutalistFieldTextarea,
  },
};
</script>
    `),
    'demo-brutalist-textarea-button': formatCode(`
<template>
  <div class="grid w-full max-w-md gap-3">
    <BrutalistTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <BrutalistButton>Send message</BrutalistButton>
  </div>
</template>

<script>
import { BrutalistButton, BrutalistTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { BrutalistButton, BrutalistTextareaRoot },
};
</script>
    `),
    'demo-duostrap-textarea': formatCode(`
<template>
  <DuostrapTextareaRoot
    placeholder="Type your message here."
    ariaLabel="Message"
    :rows="4"
  />
</template>

<script>
import { DuostrapTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { DuostrapTextareaRoot },
};
</script>
    `),
    'demo-duostrap-textarea-field': formatCode(`
<template>
  <DuostrapFieldRoot>
    <DuostrapFieldLabel>Message</DuostrapFieldLabel>
    <DuostrapFieldTextarea placeholder="Type your message here." :rows="4" />
    <DuostrapFieldDescription>Enter your message below.</DuostrapFieldDescription>
  </DuostrapFieldRoot>
</template>

<script>
import {
  DuostrapFieldDescription,
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    DuostrapFieldDescription,
    DuostrapFieldLabel,
    DuostrapFieldRoot,
    DuostrapFieldTextarea,
  },
};
</script>
    `),
    'demo-duostrap-textarea-disabled': formatCode(`
<template>
  <DuostrapFieldRoot disabled>
    <DuostrapFieldLabel>Message</DuostrapFieldLabel>
    <DuostrapFieldTextarea placeholder="Type your message here." :rows="3" />
  </DuostrapFieldRoot>
</template>

<script>
import {
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    DuostrapFieldLabel,
    DuostrapFieldRoot,
    DuostrapFieldTextarea,
  },
};
</script>
    `),
    'demo-duostrap-textarea-invalid': formatCode(`
<template>
  <DuostrapFieldRoot invalid :errors="['Please enter a valid message.']">
    <DuostrapFieldLabel>Message</DuostrapFieldLabel>
    <DuostrapFieldTextarea placeholder="Type your message here." :rows="3" />
    <DuostrapFieldError />
  </DuostrapFieldRoot>
</template>

<script>
import {
  DuostrapFieldError,
  DuostrapFieldLabel,
  DuostrapFieldRoot,
  DuostrapFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    DuostrapFieldError,
    DuostrapFieldLabel,
    DuostrapFieldRoot,
    DuostrapFieldTextarea,
  },
};
</script>
    `),
    'demo-duostrap-textarea-button': formatCode(`
<template>
  <div class="flex flex-col items-start gap-2">
    <DuostrapTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <DuostrapButton>Send message</DuostrapButton>
  </div>
</template>

<script>
import { DuostrapButton, DuostrapTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { DuostrapButton, DuostrapTextareaRoot },
};
</script>
    `),
    'demo-liquid-glass-textarea': formatCode(`
<template>
  <div class="grid gap-3 rounded-3xl p-6">
    <LiquidGlassLabelRoot>Message</LiquidGlassLabelRoot>
    <LiquidGlassTextareaRoot placeholder="Type your message here." :rows="4" />
  </div>
</template>

<script>
import { LiquidGlassLabelRoot, LiquidGlassTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { LiquidGlassLabelRoot, LiquidGlassTextareaRoot },
};
</script>
    `),
    'demo-liquid-glass-textarea-field': formatCode(`
<template>
  <LiquidGlassFieldRoot>
    <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
    <LiquidGlassFieldDescription>Enter your message below.</LiquidGlassFieldDescription>
    <LiquidGlassFieldTextarea placeholder="Type your message here." :rows="4" />
  </LiquidGlassFieldRoot>
</template>

<script>
import {
  LiquidGlassFieldDescription,
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    LiquidGlassFieldDescription,
    LiquidGlassFieldLabel,
    LiquidGlassFieldRoot,
    LiquidGlassFieldTextarea,
  },
};
</script>
    `),
    'demo-liquid-glass-textarea-disabled': formatCode(`
<template>
  <LiquidGlassFieldRoot disabled>
    <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
    <LiquidGlassFieldTextarea
      defaultValue="This message is archived and cannot be edited."
      :rows="3"
    />
  </LiquidGlassFieldRoot>
</template>

<script>
import {
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    LiquidGlassFieldLabel,
    LiquidGlassFieldRoot,
    LiquidGlassFieldTextarea,
  },
};
</script>
    `),
    'demo-liquid-glass-textarea-invalid': formatCode(`
<template>
  <LiquidGlassFieldRoot invalid :errors="['Please enter a valid message.']">
    <LiquidGlassFieldLabel>Message</LiquidGlassFieldLabel>
    <LiquidGlassFieldTextarea placeholder="Type your message here." :rows="3" />
    <LiquidGlassFieldError />
  </LiquidGlassFieldRoot>
</template>

<script>
import {
  LiquidGlassFieldError,
  LiquidGlassFieldLabel,
  LiquidGlassFieldRoot,
  LiquidGlassFieldTextarea,
} from '../proto-ui/components/vue2';

export default {
  components: {
    LiquidGlassFieldError,
    LiquidGlassFieldLabel,
    LiquidGlassFieldRoot,
    LiquidGlassFieldTextarea,
  },
};
</script>
    `),
    'demo-liquid-glass-textarea-button': formatCode(`
<template>
  <div class="grid gap-4 rounded-3xl p-6">
    <LiquidGlassTextareaRoot
      placeholder="Type your message here."
      ariaLabel="Message"
      :rows="3"
    />
    <div class="flex justify-end gap-3">
      <LiquidGlassButton variant="regular">Cancel</LiquidGlassButton>
      <LiquidGlassButton variant="prominent">Send message</LiquidGlassButton>
    </div>
  </div>
</template>

<script>
import { LiquidGlassButton, LiquidGlassTextareaRoot } from '../proto-ui/components/vue2';

export default {
  components: { LiquidGlassButton, LiquidGlassTextareaRoot },
};
</script>
    `),
  },
};
