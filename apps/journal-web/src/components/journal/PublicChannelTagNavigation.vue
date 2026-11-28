<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUpdated, shallowRef, useTemplateRef } from 'vue';
import type { PublicChannelTag } from '../../types';
import PublicChannelTagsDialog from './PublicChannelTagsDialog.vue';

const props = defineProps<{
  tags: readonly PublicChannelTag[];
  activeTag: string;
  align?: 'center' | 'start';
}>();

const emit = defineEmits<{
  select: [tag: string];
}>();

const navigation = useTemplateRef<HTMLElement>('navigation');
const dialogOpen = shallowRef(false);
const visible = computed(() => props.tags.length > 0 || props.activeTag.length > 0);
const navigationTags = computed<Array<{ tag: string; count?: number }>>(() => {
  const tags: Array<{ tag: string; count?: number }> = props.tags.slice(0, 10);
  if (props.activeTag && !tags.some(item => item.tag === props.activeTag)) {
    const activeTag = props.tags.find(item => item.tag === props.activeTag);
    tags.push(activeTag ?? { tag: props.activeTag });
  }
  return tags;
});

function closeDialog(): void {
  dialogOpen.value = false;
}

function selectTag(tag: string): void {
  if (tag === props.activeTag) return;
  emit('select', tag);
}

function keepActiveTagVisible(): void {
  const container = navigation.value;
  if (!container) return;
  const button = container.querySelector<HTMLButtonElement>('[aria-current="page"]');
  if (!button) return;

  const containerRect = container.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  if (buttonRect.left < containerRect.left) {
    container.scrollTo({
      left: container.scrollLeft - (containerRect.left - buttonRect.left),
      behavior: 'auto',
    });
  }
  else if (buttonRect.right > containerRect.right) {
    container.scrollTo({
      left: container.scrollLeft + buttonRect.right - containerRect.right,
      behavior: 'auto',
    });
  }
}

onMounted(keepActiveTagVisible);
onUpdated(keepActiveTagVisible);
onActivated(keepActiveTagVisible);
onDeactivated(closeDialog);
</script>

<template>
  <nav
    v-if="visible"
    ref="navigation"
    class="public-tag-navigation"
    :class="{ 'public-tag-navigation--start': align === 'start' }"
    aria-label="当前频道标签"
  >
    <button
      class="public-tag-navigation__item"
      :class="{ 'public-tag-navigation__item--active': activeTag === '' }"
      type="button"
      :aria-current="activeTag === '' ? 'page' : undefined"
      @click="selectTag('')"
    >
      全部
    </button>
    <button
      v-for="tag in navigationTags"
      :key="tag.tag"
      class="public-tag-navigation__item"
      :class="{ 'public-tag-navigation__item--active': tag.tag === activeTag }"
      type="button"
      :aria-current="tag.tag === activeTag ? 'page' : undefined"
      @click="selectTag(tag.tag)"
    >
      {{ tag.tag }}
      <span v-if="tag.count !== undefined" class="public-tag-navigation__count">{{ tag.count }}</span>
    </button>
    <button
      v-if="tags.length > 10"
      class="public-tag-navigation__item"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="dialogOpen"
      @click="dialogOpen = true"
    >
      全部标签 ({{ tags.length }})
    </button>
    <PublicChannelTagsDialog
      v-if="dialogOpen"
      :tags="tags"
      :active-tag="activeTag"
      @select="selectTag"
      @close="closeDialog"
    />
  </nav>
</template>

<style scoped>
.public-tag-navigation {
  display: flex;
  width: 100%;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  gap: 0.35rem;
  justify-content: safe center;
  white-space: nowrap;
}

.public-tag-navigation::-webkit-scrollbar {
  display: none;
}

.public-tag-navigation--start {
  justify-content: flex-start;
}

.public-tag-navigation__item {
  flex: 0 0 auto;
  min-height: 2rem;
  padding: 0.38rem 0.75rem;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font: inherit;
  font-size: 0.82rem;
  font-weight: 650;
}

.public-tag-navigation__item:hover,
.public-tag-navigation__item:focus-visible {
  background: var(--surface-muted);
  color: var(--text-primary);
}

.public-tag-navigation__count {
  margin-inline-start: 0.3rem;
  font-size: 0.75em;
  font-variant-numeric: tabular-nums;
  opacity: 0.75;
}

.public-tag-navigation__item--active,
.public-tag-navigation__item--active:hover,
.public-tag-navigation__item--active:focus-visible {
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.public-tag-navigation__item:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

@media (min-width: 800px) {
  .public-tag-navigation {
    gap: 0.45rem;
  }

  .public-tag-navigation__item {
    min-height: 2.5rem;
    padding: 0.5rem 1rem;
    font-size: 1rem;
  }
}
</style>
