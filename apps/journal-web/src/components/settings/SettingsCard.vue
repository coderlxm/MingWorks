<script setup lang="ts">
defineProps<{
  title?: string;
  description?: string;
}>();
</script>

<template>
  <div class="settings-card">
    <header v-if="title || $slots.aside" class="settings-card__header">
      <div class="settings-card__copy">
        <h3 v-if="title">{{ title }}</h3>
        <p v-if="description">{{ description }}</p>
      </div>
      <div v-if="$slots.aside" class="settings-card__aside">
        <slot name="aside" />
      </div>
    </header>
    <div v-if="$slots.default" class="settings-card__body">
      <slot />
    </div>
    <footer v-if="$slots.footer" class="settings-card__footer">
      <slot name="footer" />
    </footer>
  </div>
</template>

<style scoped>
.settings-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  min-width: 0;
  gap: 1rem;
}

.settings-card__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.settings-card__copy {
  display: grid;
  min-width: 0;
  gap: 0.22rem;
}

.settings-card__copy h3 {
  margin: 0;
  font-size: 0.94rem;
}

.settings-card__copy p {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.78rem;
  line-height: 1.55;
}

.settings-card__aside {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.5rem;
}

.settings-card__body {
  display: grid;
  min-width: 0;
  gap: 1rem;
}

.settings-card__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.75rem;
}
</style>
