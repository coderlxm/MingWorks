<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, onUpdated, shallowRef, useTemplateRef } from 'vue';
import type { PublicChannelTag } from '../../types';
import PublicChannelTagsDialog from './PublicChannelTagsDialog.vue';

const MAX_VISIBLE_TAGS = 8;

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
const hasMoreTags = computed(() => props.tags.length > MAX_VISIBLE_TAGS);
const navigationTags = computed<string[]>(() => {
  const tags = props.tags.slice(0, MAX_VISIBLE_TAGS).map(item => item.tag);
  if (props.activeTag && !tags.includes(props.activeTag)) {
    tags.push(props.activeTag);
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
  <div v-if="visible" class="public-tag-bar">
    <nav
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
        :key="tag"
        class="public-tag-navigation__item"
        :class="{ 'public-tag-navigation__item--active': tag === activeTag }"
        type="button"
        :aria-current="tag === activeTag ? 'page' : undefined"
        @click="selectTag(tag)"
      >
        {{ tag }}
      </button>
    </nav>
    <button
      v-if="hasMoreTags"
      class="public-tag-navigation__item public-tag-navigation__more"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="dialogOpen"
      @click="dialogOpen = true"
    >
      全部标签
    </button>
    <PublicChannelTagsDialog
      v-if="dialogOpen"
      :tags="tags"
      :active-tag="activeTag"
      @select="selectTag"
      @close="closeDialog"
    />
  </div>
</template>

<style scoped>
.public-tag-bar {
  display: flex;
  width: 100%;
  min-width: 0;
  align-items: center;
  gap: 0.35rem;
}

.public-tag-navigation {
  display: flex;
  flex: 1 1 auto;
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

.public-tag-navigation__more {
  white-space: nowrap;
}

.public-tag-navigation__item:hover,
.public-tag-navigation__item:focus-visible {
  background: var(--surface-muted);
  color: var(--text-primary);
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
  .public-tag-bar,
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
