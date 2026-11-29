<script setup lang="ts">
import { useEventListener, useMediaQuery, useResizeObserver } from '@vueuse/core';
import {
  computed,
  onMounted,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { JournalRichDocument } from '../../types';
import { extractArticleHeadings } from '../../utils/articleHeadings';
import ArticleTableOfContents from './ArticleTableOfContents.vue';
import RichArticleRenderer from './RichArticleRenderer.vue';

const props = defineProps<{
  document: JournalRichDocument | null;
  title: string | null;
}>();

const route = useRoute();
const router = useRouter();
const root = useTemplateRef<HTMLElement>('root');
const scrollContainer = shallowRef<HTMLElement | null>(null);
const activeId = shallowRef('');
const desktopToc = shallowRef(false);
const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
const outline = computed(() => extractArticleHeadings(props.document, props.title));
const hasToc = computed(() => outline.value.headings.length >= 2);
let targets = new Map<string, HTMLElement>();
let scrollingToAnchor = false;
let scrollTargetTop: number | null = null;
let pendingSelection: { hash: string } | undefined;

function findScrollContainer(element: HTMLElement): HTMLElement {
  let parent = element.parentElement;
  while (parent) {
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return parent;
    parent = parent.parentElement;
  }
  throw new Error('Article rich body requires a scroll container.');
}

function clearAnchorScroll(): void {
  scrollingToAnchor = false;
  scrollTargetTop = null;
}

function updateActiveId(): void {
  const container = scrollContainer.value;
  if (!container || !hasToc.value) return;

  const { scrollTop, clientHeight, scrollHeight } = container;
  if (scrollingToAnchor) {
    if (scrollTargetTop === null || Math.abs(scrollTop - scrollTargetTop) > 2) return;
    clearAnchorScroll();
  }

  const { headings } = outline.value;
  if (scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 24) {
    activeId.value = headings[headings.length - 1].id;
    return;
  }

  const threshold = container.getBoundingClientRect().top + 32;
  const passed = headings.findLast((heading) => {
    const target = targets.get(heading.id);
    return target && target.getBoundingClientRect().top <= threshold;
  });
  activeId.value = (passed ?? headings[0]).id;
}

function scrollToAnchor(id: string, smooth: boolean): boolean {
  const target = targets.get(id);
  if (!target) return false;

  const container = scrollContainer.value!;
  const bounds = container.getBoundingClientRect();
  // The overlay scales while opening. Scroll offsets use unscaled CSS pixels.
  const scale = bounds.height / container.offsetHeight;
  const offset = (target.getBoundingClientRect().top - bounds.top) / scale - container.clientTop;
  const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop);
  const maximum = container.scrollHeight - container.clientHeight;
  const top = Math.max(0, Math.min(maximum, container.scrollTop + offset - margin));

  // A jump already at its destination produces no scroll events.
  scrollingToAnchor = smooth && Math.abs(top - container.scrollTop) >= 1;
  scrollTargetTop = scrollingToAnchor ? top : null;
  activeId.value = id;
  container.scrollTo({ top, behavior: scrollingToAnchor ? 'smooth' : 'instant' });
  return true;
}

async function selectAnchor(id: string): Promise<void> {
  scrollToAnchor(id, !reducedMotion.value);
  const hash = `#${id}`;
  if (route.hash === hash && !pendingSelection) return;

  const selection = { hash };
  pendingSelection = selection;
  try {
    await router.replace({
      path: route.path,
      query: route.query,
      hash,
      state: route.state,
    });
  } finally {
    if (pendingSelection === selection) pendingSelection = undefined;
  }
}

function syncRouteAnchor(): void {
  clearAnchorScroll();
  if (!scrollToAnchor(route.hash.slice(1), false)) updateActiveId();
}

function syncArticle(): void {
  targets = new Map(Array.from(
    root.value!.querySelectorAll<HTMLElement>('[data-anchorid]'),
    element => [element.dataset.anchorid!, element] as const,
  ));
  syncRouteAnchor();
}

function updateReadingLayout(): void {
  const container = scrollContainer.value;
  if (!container) return;

  const bottomGap = Math.max(0, window.innerHeight - container.getBoundingClientRect().bottom);
  root.value!.style.setProperty('--article-scroll-height', `${container.clientHeight}px`);
  root.value!.style.setProperty('--article-scroll-bottom', `${bottomGap}px`);
  updateActiveId();
}

function updateDesktopToc(): void {
  desktopToc.value = root.value!.clientWidth >= 900;
}

useEventListener(scrollContainer, 'scroll', updateActiveId, { passive: true });
useEventListener(scrollContainer, ['wheel', 'touchstart'], clearAnchorScroll, { passive: true });
useEventListener(scrollContainer, 'scrollend', () => {
  if (!scrollingToAnchor) return;
  clearAnchorScroll();
  updateActiveId();
});
useResizeObserver(root, () => {
  updateDesktopToc();
  updateActiveId();
});
useResizeObserver(scrollContainer, updateReadingLayout);

// A replaced document or a history hash needs the rendered heading positions.
watch([() => props.document, () => props.title], ([document], [previousDocument]) => {
  if (document !== previousDocument) syncArticle();
  else updateActiveId();
}, { flush: 'post' });
watch(() => route.hash, (hash) => {
  if (hash !== pendingSelection?.hash) syncRouteAnchor();
}, { flush: 'post' });

onMounted(() => {
  updateDesktopToc();
  scrollContainer.value = findScrollContainer(root.value!);
  updateReadingLayout();
  syncArticle();
});
</script>

<template>
  <section ref="root" class="article-rich-body">
    <div class="article-rich-body__layout" :class="{ 'article-rich-body__layout--desktop': hasToc && desktopToc }">
      <RichArticleRenderer :document="document" class="article-rich-body__content" />
      <ArticleTableOfContents
        v-if="hasToc"
        :headings="outline.headings"
        :sections="outline.sections"
        :active-id="activeId"
        :desktop="desktopToc"
        @select="selectAnchor"
      />
    </div>
  </section>
</template>

<style scoped>
.article-rich-body {
  min-width: 0;
}

.article-rich-body__content {
  min-width: 0;
  max-width: 740px;
  margin-inline: auto;
}

.article-rich-body :deep([data-anchorid]) {
  scroll-margin-top: 1rem;
}

.article-rich-body__layout--desktop {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 15.5rem;
  gap: clamp(1.75rem, 3vw, 2.75rem);
  align-items: start;
}

.article-rich-body__layout--desktop .article-rich-body__content {
  max-width: none;
  margin-inline: 0;
}
</style>
