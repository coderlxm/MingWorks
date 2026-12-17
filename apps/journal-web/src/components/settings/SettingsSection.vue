<script setup lang="ts">
import { useId } from 'vue';

defineProps<{
  title: string;
  description: string;
}>();

const titleId = useId();
</script>

<template>
  <section class="settings-section" :aria-labelledby="titleId">
    <header class="settings-section__header">
      <h2 :id="titleId">{{ title }}</h2>
      <p>{{ description }}</p>
    </header>
    <slot />
  </section>
</template>

<style scoped>
.settings-section {
  display: grid;
  grid-template-columns: var(--settings-columns, minmax(0, 1fr));
  min-width: 0;
  gap: 1rem;
}

.settings-section__header {
  display: grid;
  grid-column: 1 / -1;
  gap: 0.3rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--border-subtle);
}

.settings-section__header h2 {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.2rem;
}

.settings-section__header p {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.78rem;
  line-height: 1.6;
}

@media (min-width: 800px) {
  .settings-section__header {
    align-content: center;
    min-height: 4.75rem;
  }
}
</style>
