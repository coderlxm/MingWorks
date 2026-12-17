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
  gap: 1.5rem;
}

.settings-section__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  grid-column: 1 / -1;
  gap: 0.4rem 1rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--border-subtle);
}

.settings-section__header h2 {
  flex: none;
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
  .settings-section {
    gap: 2rem clamp(1.5rem, 3vw, 3rem);
  }

  .settings-section__header {
    min-height: 3.25rem;
  }

  .settings-section__header h2 {
    font-size: 1.45rem;
    line-height: 1.5;
  }
}
</style>

<style>
.settings-section :is(input:not([type='radio'], [type='checkbox']), textarea) {
  border-color: color-mix(in srgb, var(--border-strong) 50%, transparent);
  border-radius: 5px;
  background: var(--surface-card);
}

.settings-section :is(input, textarea):hover {
  border-color: var(--border-strong);
}

.settings-section :is(input, textarea):focus {
  border-color: var(--accent);
}

.settings-section :is(input, textarea)[aria-invalid='true'] {
  border-color: var(--danger);
}

.settings-section .button--quiet {
  border-color: transparent;
  background: transparent;
}

.settings-section .button--quiet:hover:not(:disabled) {
  background: var(--surface-muted);
}
</style>
