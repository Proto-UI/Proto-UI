<script setup lang="ts">
import { ref } from 'vue';
import { Toggle } from './generated/Toggle.ts';

// The second Toggle is controlled: it asks for a change and the application decides.
const notify = ref(true);
</script>

<template>
  <main>
    <h1>Proto UI</h1>
    <Toggle label="Uncontrolled" :default-active="false" />
    <Toggle label="Controlled" :active="notify" @active-change="notify = $event.active" />
    <p>
      Edit <code>src/prototypes/toggle.proto.ts</code> and save. <code>pui dev</code> regenerates
      <code>src/generated/Toggle.ts</code> and the page updates.
    </p>
  </main>
</template>
