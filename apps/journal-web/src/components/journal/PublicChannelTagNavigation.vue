<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, onUpdated, useTemplateRef } from 'vue';
import { MAX_VISIBLE_PUBLIC_CHANNEL_TAGS } from '../../journalChannels';
import type { PublicChannelTag } from '../../types';

const props = defineProps<{
  tags: readonly PublicChannelTag[];
  activeTag: string;
  compact?: boolean;
  align?: 'center' | 'start';
}>();

const emit = defineEmits<{
  select: [tag: string];
}>();

const navigation = useTemplateRef<HTMLElement>('navigation');
const visible = computed(() => props.tags.length > 0 || props.activeTag.length > 0);
const navigationTags = computed<string[]>(() => {
  const tags = props.tags.slice(0, MAX_VISIBLE_PUBLIC_CHANNEL_TAGS).map(item => item.tag);
  if (props.activeTag && !tags.includes(props.activeTag)) {
    tags.push(props.activeTag);
  }
  return tags;
});

function selectTag(tag: string): void {
  if (tag === props.activeTag) return;
  emit('select', tag);
}

let active = false;
let observed: HTMLElement | null = null;
let resizeObserver: ResizeObserver | null = null;

function updateFades(): void {
  if (!observed) return;
  const { scrollLeft, scrollWidth, clientWidth } = observed;
  const extent = scrollWidth - clientWidth;
  observed.classList.toggle('more-start', extent > 0 && scrollLeft > 0.5);
  observed.classList.toggle('more-end', extent > 0 && scrollLeft < extent - 0.5);
}

function stopObserving(): void {
  observed?.removeEventListener('scroll', updateFades);
  observed?.classList.remove('more-start', 'more-end');
  observed = null;
  resizeObserver?.disconnect();
  resizeObserver = null;
}

function revealButton(container: HTMLElement, button: HTMLButtonElement): void {
  const containerRect = container.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  const padding = props.compact ? parseFloat(getComputedStyle(container).scrollPaddingLeft) : 0;
  const left = containerRect.left + padding;
  const right = containerRect.right - padding;
  if (buttonRect.left < left) {
    container.scrollTo({ left: container.scrollLeft + buttonRect.left - left, behavior: 'auto' });
  }
  else if (buttonRect.right > right) {
    container.scrollTo({ left: container.scrollLeft + buttonRect.right - right, behavior: 'auto' });
  }
}

function handleFocus(event: FocusEvent): void {
  if (props.compact && event.target instanceof HTMLButtonElement) {
    revealButton(navigation.value!, event.target);
  }
}

function syncNavigation(): void {
  if (!active) return;
  const container = navigation.value;
  if (observed && (observed !== container || !props.compact)) stopObserving();
  if (!container) return;

  const button = container.querySelector<HTMLButtonElement>('[aria-current="page"]');
  if (button) revealButton(container, button);

  if (!props.compact || CSS.supports('animation-timeline: scroll()')) return;
  if (!observed) {
    observed = container;
    observed.addEventListener('scroll', updateFades, { passive: true });
    resizeObserver = new ResizeObserver(updateFades);
    resizeObserver.observe(container);
  }
  updateFades();
}

function activateNavigation(): void {
  active = true;
  syncNavigation();
}

onMounted(activateNavigation);
onUpdated(syncNavigation);
onActivated(activateNavigation);
onDeactivated(() => {
  active = false;
  stopObserving();
});
onBeforeUnmount(stopObserving);
</script>

<template>
  <nav
    v-if="visible"
    ref="navigation"
    class="public-tag-navigation"
    :class="{
      'public-tag-navigation--start': align === 'start',
      'public-tag-navigation--compact': compact,
    }"
    @focusin="handleFocus"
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

.public-tag-navigation--compact {
  --tag-fade-size: 1.5rem;

  scroll-padding-inline: var(--tag-fade-size);
  mask:
    linear-gradient(black, black) no-clip subtract,
    linear-gradient(to right, black, transparent) 0 0 / var(--tag-fade-start) 100% no-repeat no-clip,
    linear-gradient(to right, transparent, black) 100% 0 / var(--tag-fade-end) 100% no-repeat no-clip;
}

@supports (animation-timeline: scroll()) {
  .public-tag-navigation--compact {
    animation: reveal-tag-start linear both, hide-tag-end linear both;
    animation-timeline: scroll(self inline);
    animation-range: 0px var(--tag-fade-size), calc(100% - var(--tag-fade-size)) 100%;
  }

  @keyframes reveal-tag-start {
    to {
      --tag-fade-start: var(--tag-fade-size);
    }
  }

  @keyframes hide-tag-end {
    from {
      --tag-fade-end: var(--tag-fade-size);
    }
  }
}

@supports not (animation-timeline: scroll()) {
  .public-tag-navigation--compact {
    transition: --tag-fade-start 150ms ease, --tag-fade-end 150ms ease;
  }

  .public-tag-navigation--compact.more-start {
    --tag-fade-start: var(--tag-fade-size);
  }

  .public-tag-navigation--compact.more-end {
    --tag-fade-end: var(--tag-fade-size);
  }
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
