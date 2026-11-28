<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useId, useTemplateRef } from 'vue';
import type { PublicChannelTag } from '../../types';

const props = defineProps<{
  tags: readonly PublicChannelTag[];
  activeTag: string;
}>();

const emit = defineEmits<{
  select: [tag: string];
  close: [];
}>();

const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const titleId = useId();
const keyword = shallowRef('');
const filteredTags = computed(() => {
  const query = keyword.value.trim().toLocaleLowerCase();
  return props.tags.filter(item => item.tag.toLocaleLowerCase().includes(query));
});

function selectTag(tag: string): void {
  emit('select', tag);
  emit('close');
}

function handleBackdropMousedown(event: MouseEvent): void {
  if (event.target === dialog.value) emit('close');
}

onMounted(() => dialog.value!.showModal());
onBeforeUnmount(() => {
  if (dialog.value!.open) dialog.value!.close();
});
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="public-tags-dialog"
      :aria-labelledby="titleId"
      aria-modal="true"
      @cancel.prevent="emit('close')"
      @mousedown="handleBackdropMousedown"
    >
      <div class="public-tags-dialog__panel">
        <header class="public-tags-dialog__header">
          <div>
            <h2 :id="titleId" class="public-tags-dialog__title">全部标签</h2>
            <p class="public-tags-dialog__summary">当前频道共 {{ tags.length }} 个标签，点击筛选内容。</p>
          </div>
          <button
            class="public-tags-dialog__close"
            type="button"
            aria-label="关闭全部标签"
            @click="emit('close')"
          >
            ×
          </button>
        </header>

        <label v-if="tags.length > 12" class="public-tags-dialog__search">
          <span>搜索标签</span>
          <input v-model="keyword" type="search" placeholder="输入标签关键字" autofocus>
        </label>

        <button
          v-if="activeTag"
          class="public-tags-dialog__tag public-tags-dialog__clear"
          type="button"
          @click="selectTag('')"
        >
          全部内容
        </button>

        <ul v-if="filteredTags.length" class="public-tags-dialog__tags">
          <li v-for="item in filteredTags" :key="item.tag" class="public-tags-dialog__item">
            <button
              class="public-tags-dialog__tag"
              :class="{ 'public-tags-dialog__tag--active': item.tag === activeTag }"
              type="button"
              :aria-pressed="item.tag === activeTag"
              @click="selectTag(item.tag)"
            >
              <span class="public-tags-dialog__name">{{ item.tag }}</span>
              <span class="public-tags-dialog__count">{{ item.count }} 篇</span>
            </button>
          </li>
        </ul>
        <p v-else class="public-tags-dialog__empty" role="status">没有匹配的标签。</p>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.public-tags-dialog {
  width: min(36rem, calc(100vw - 2rem));
  max-width: none;
  max-height: min(80dvh, 42rem);
  margin: auto;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 1rem;
  background: transparent;
  color: var(--text-primary);
}

.public-tags-dialog::backdrop {
  background: rgb(22 22 20 / 60%);
}

.public-tags-dialog__panel {
  box-sizing: border-box;
  display: flex;
  max-height: inherit;
  flex-direction: column;
  gap: 1.25rem;
  padding: 1.4rem;
  border: 1px solid var(--border-strong);
  border-radius: 1rem;
  background: var(--surface-card);
  box-shadow: 0 24px 64px rgb(17 17 15 / 32%);
}

.public-tags-dialog__header {
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.public-tags-dialog__title {
  margin: 0;
  font-family: var(--font-serif);
  font-size: 1.3rem;
}

.public-tags-dialog__summary,
.public-tags-dialog__empty {
  margin: 0.35rem 0 0;
  color: var(--text-muted);
  font-size: 0.78rem;
  line-height: 1.55;
}

.public-tags-dialog__close {
  width: 2.5rem;
  height: 2.5rem;
  flex: none;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  font: inherit;
  font-size: 1.5rem;
}

.public-tags-dialog__close:hover {
  background: var(--surface-muted);
  color: var(--text-primary);
}

.public-tags-dialog__search {
  display: grid;
  flex: none;
  gap: 0.4rem;
  color: var(--text-muted);
  font-size: 0.78rem;
  font-weight: 650;
}

.public-tags-dialog__search input {
  box-sizing: border-box;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--border-strong);
  border-radius: 0.65rem;
  background: var(--surface-card);
  color: var(--text-primary);
  font: inherit;
}

.public-tags-dialog__tags {
  display: flex;
  min-height: 0;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 0.65rem;
  margin: 0;
  padding: 0.2rem;
  overflow-y: auto;
  list-style: none;
}

.public-tags-dialog__item {
  max-width: 100%;
}

.public-tags-dialog__tag {
  display: inline-flex;
  max-width: 100%;
  min-height: 2.5rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.85rem;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--surface-page);
  color: var(--text-primary);
  cursor: pointer;
  font: inherit;
  font-size: 0.85rem;
}

.public-tags-dialog__tag:hover {
  background: var(--surface-muted);
}

.public-tags-dialog__tag--active,
.public-tags-dialog__tag--active:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.public-tags-dialog__clear {
  flex: none;
  align-self: flex-start;
}

.public-tags-dialog__name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.public-tags-dialog__count {
  flex: none;
  color: var(--text-muted);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.public-tags-dialog__tag--active .public-tags-dialog__count {
  color: inherit;
}

.public-tags-dialog__close:focus-visible,
.public-tags-dialog__search input:focus-visible,
.public-tags-dialog__tag:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
