<script setup lang="ts">
import { Calendar, PriceTag, Refresh } from '@element-plus/icons-vue';
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, shallowRef, useTemplateRef } from 'vue';
import { MAX_VISIBLE_PUBLIC_CHANNEL_TAGS } from '../../../journalChannels';
import type { PublicChannelTag } from '../../../types';
import PublicChannelTagNavigation from '../PublicChannelTagNavigation.vue';
import PublicChannelTagsDialog from '../PublicChannelTagsDialog.vue';

const props = defineProps<{
  layout: 'article' | 'waterfall';
  tags: readonly PublicChannelTag[];
  activeTag: string;
  refreshing: boolean;
  refreshDisabled: boolean;
}>();

const emit = defineEmits<{
  select: [tag: string];
  openArchive: [];
  refresh: [];
}>();

const sentinel = useTemplateRef<HTMLElement>('sentinel');
const stuck = shallowRef(false);
const tagsDialogOpen = shallowRef(false);
const hasMoreTags = computed(() => props.tags.length > MAX_VISIBLE_PUBLIC_CHANNEL_TAGS);
let observer: IntersectionObserver | null = null;

function closeTagsDialog(): void {
  tagsDialogOpen.value = false;
}

function selectTagFromDialog(tag: string): void {
  if (tag !== props.activeTag) emit('select', tag);
}

function disconnectObserver(): void {
  observer?.disconnect();
  observer = null;
}

function observeStickyHeader(): void {
  disconnectObserver();
  if (props.layout !== 'article') return;

  const target = sentinel.value!;
  observer = new IntersectionObserver(([entry]) => {
    stuck.value = entry!.boundingClientRect.top < entry!.rootBounds!.top;
  }, { root: target.closest<HTMLElement>('.app-scroll')! });
  observer.observe(target);
}

onMounted(observeStickyHeader);
onActivated(observeStickyHeader);
onDeactivated(() => {
  disconnectObserver();
  closeTagsDialog();
});
onBeforeUnmount(disconnectObserver);
</script>

<template>
  <div
    v-if="layout === 'article'"
    ref="sentinel"
    class="feed__public-sentinel"
    aria-hidden="true"
  ></div>
  <div
    class="feed__public-intro"
    :class="{
      'feed__public-intro--article': layout === 'article',
      'feed__public-intro--stuck': layout === 'article' && stuck,
    }"
  >
    <div
      class="feed__public-heading"
      :class="{ 'feed__public-heading--with-all-tags': hasMoreTags }"
    >
      <PublicChannelTagNavigation
        class="feed__public-tags"
        :tags="tags"
        :active-tag="activeTag"
        :align="layout === 'article' ? 'start' : 'center'"
        @select="emit('select', $event)"
      />
      <div class="feed__public-actions">
        <button
          v-if="hasMoreTags"
          class="feed__public-action"
          type="button"
          aria-label="查看全部标签"
          title="全部标签"
          aria-haspopup="dialog"
          :aria-expanded="tagsDialogOpen"
          @click="tagsDialogOpen = true"
        >
          <PriceTag aria-hidden="true" />
        </button>
        <button
          class="feed__public-action"
          type="button"
          aria-label="查看时间归档"
          title="时间归档"
          @click="emit('openArchive')"
        >
          <Calendar aria-hidden="true" />
        </button>
        <button
          class="feed__public-action feed__public-refresh"
          type="button"
          :disabled="refreshDisabled || refreshing"
          :aria-busy="refreshing"
          aria-label="刷新信息流"
          title="刷新信息流"
          @click="emit('refresh')"
        >
          <Refresh :class="{ 'feed__public-refresh-icon--active': refreshing }" aria-hidden="true" />
        </button>
      </div>
    </div>
    <PublicChannelTagsDialog
      v-if="tagsDialogOpen"
      :tags="tags"
      :active-tag="activeTag"
      @select="selectTagFromDialog"
      @close="closeTagsDialog"
    />
  </div>
</template>

<style scoped>
.feed__public-sentinel {
  grid-area: 1 / 1;
  align-self: start;
  height: 0;
  pointer-events: none;
}

.feed__public-intro {
  position: sticky;
  z-index: 4;
  top: 0;
  display: grid;
  min-width: 0;
  gap: 0.55rem;
  padding: 0.35rem 0;
  background: var(--surface-page);
}

.feed__public-intro--article {
  grid-area: 1 / 1;
  border-bottom: 1px solid transparent;
  transition: border-color 180ms ease, background-color 180ms ease, backdrop-filter 180ms ease;
}

.feed__public-intro--stuck {
  border-bottom-color: var(--border-subtle);
  background: color-mix(in srgb, var(--surface-page) 92%, transparent);
  backdrop-filter: blur(10px);
}

.feed__public-heading {
  --public-actions-space: 5.2rem;

  display: grid;
  grid-template-columns: var(--public-actions-space) minmax(0, 1fr) var(--public-actions-space);
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  min-height: 2rem;
  padding: 0 0.15rem;
}

.feed__public-heading--with-all-tags {
  --public-actions-space: 7.4rem;
}

.feed__public-tags {
  grid-column: 2;
  width: 100%;
  min-width: 0;
}

.feed__public-intro--article .feed__public-heading {
  box-sizing: border-box;
  width: 100%;
  max-width: 82rem;
  margin-inline: auto;
  padding-inline: 0;
  grid-template-columns: minmax(0, 1fr) auto;
}

.feed__public-intro--article .feed__public-tags {
  grid-column: 1;
}

.feed__public-actions {
  grid-column: 3;
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.feed__public-intro--article .feed__public-actions {
  grid-column: 2;
}

.feed__public-action {
  display: grid;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  place-items: center;
  transition: color 160ms ease;
}

.feed__public-action:hover:not(:disabled) {
  color: var(--accent-strong);
}

.feed__public-action:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.feed__public-action:disabled {
  cursor: wait;
  opacity: 0.55;
}

.feed__public-action svg {
  width: 1.05rem;
  height: 1.05rem;
}

.feed__public-refresh-icon--active {
  animation: feed-public-refresh-spin 760ms linear infinite;
}

@keyframes feed-public-refresh-spin {
  to {
    transform: rotate(1turn);
  }
}

@media (max-width: 599px) {
  .feed__public-intro {
    padding: 0;
  }

  .feed__public-heading,
  .feed__public-intro--article .feed__public-heading {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.35rem;
  }

  .feed__public-tags,
  .feed__public-intro--article .feed__public-tags {
    grid-column: 1;
  }

  .feed__public-actions,
  .feed__public-intro--article .feed__public-actions {
    grid-column: 2;
  }

  .feed__public-refresh {
    display: none;
  }
}
</style>
