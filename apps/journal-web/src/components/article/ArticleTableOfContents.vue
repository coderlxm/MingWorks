<script setup lang="ts">
import { ArrowDown, Close, List } from '@element-plus/icons-vue';
import { useMediaQuery, useResizeObserver } from '@vueuse/core';
import { computed, nextTick, shallowReactive, shallowRef, useId, useTemplateRef, watch } from 'vue';
import type { ArticleHeading, ArticleTocSection } from '../../utils/articleHeadings';

const props = defineProps<{
  headings: readonly ArticleHeading[];
  sections: readonly ArticleTocSection[];
  activeId: string;
  desktop: boolean;
}>();

const emit = defineEmits<{
  select: [id: string];
}>();

const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const drawerPanel = useTemplateRef<HTMLDivElement>('drawerPanel');
const trigger = useTemplateRef<HTMLButtonElement>('trigger');
const list = useTemplateRef<HTMLElement>('list');
const sectionList = useTemplateRef<HTMLUListElement>('sectionList');
const tocId = useId();
const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');

const drawerOpen = shallowRef(false);
const showAll = shallowRef(false);
const sectionOverrides = shallowReactive(new Map<string, boolean>());
const canScrollUp = shallowRef(false);
const canScrollDown = shallowRef(false);

const activeIndex = computed(() => props.headings.findIndex(heading => heading.id === props.activeId));
const activeHeading = computed(() => props.headings[activeIndex.value]);
const activeSectionId = computed(() => activeHeading.value?.sectionId ?? props.sections[0].heading.id);
const position = computed(() => Math.max(1, activeIndex.value + 1));
const progress = computed(() => position.value / props.headings.length * 100);
const collapsible = computed(() => props.headings.length >= 15
  && props.sections.some(section => section.children.length > 0));

function isExpanded(id: string): boolean {
  return !collapsible.value || (sectionOverrides.get(id) ?? (showAll.value || id === activeSectionId.value));
}

function toggleSection(id: string): void {
  sectionOverrides.set(id, !isExpanded(id));
}

async function toggleAll(): Promise<void> {
  showAll.value = !showAll.value;
  sectionOverrides.clear();
  await nextTick();
  followActiveHeading(reducedMotion.value ? 'instant' : 'smooth');
}

function headingLabel(text: string): string {
  // Join a leading section number to the following word, including long identifiers.
  return text.replace(/^((?:\d+(?:\.\d+)*[.、:：)）]?|[（(]\d+[）)]|[一二三四五六七八九十]+[、.]))\s+(?=\S)/u, '$1\u00a0');
}

function updateScrollEdges(): void {
  const { scrollTop, clientHeight, scrollHeight } = list.value!;
  canScrollUp.value = scrollTop > 1;
  canScrollDown.value = clientHeight > 0 && scrollTop + clientHeight < scrollHeight - 1;
}

function followActiveHeading(behavior: ScrollBehavior): void {
  const scrollList = list.value;
  if (!scrollList || !scrollList.clientHeight) return;

  updateScrollEdges();
  const activeLink = scrollList.querySelector<HTMLAnchorElement>('[aria-current="location"]');
  if (!activeLink?.getClientRects().length) return;

  const viewport = scrollList.getBoundingClientRect();
  const heading = activeLink.getBoundingClientRect();
  const inset = 16;
  if (heading.top < viewport.top + inset || heading.bottom > viewport.bottom - inset) {
    scrollList.scrollTo({
      top: scrollList.scrollTop + heading.top - viewport.top - scrollList.clientHeight * 0.24,
      behavior,
    });
    if (behavior === 'instant') updateScrollEdges();
  }
}

async function openDrawer(): Promise<void> {
  if (!isExpanded(activeSectionId.value)) sectionOverrides.delete(activeSectionId.value);
  drawerOpen.value = true;
  await nextTick();
  dialog.value!.showModal();
  followActiveHeading('instant');
}

function closeDrawer(): void {
  dialog.value!.close();
}

async function handleDrawerClose(): Promise<void> {
  if (dialog.value!.open) return;
  drawerOpen.value = false;
  trigger.value?.focus({ preventScroll: true });
  await nextTick();
  followActiveHeading('instant');
}

function select(event: MouseEvent, id: string): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (dialog.value!.open) closeDrawer();
  emit('select', id);
}

useResizeObserver([list, sectionList], updateScrollEdges);
watch(() => props.desktop, async (desktop) => {
  if (!desktop) return;
  if (dialog.value!.open) {
    closeDrawer();
    return;
  }
  await nextTick();
  followActiveHeading('instant');
});

watch(activeSectionId, () => {
  if (!showAll.value) sectionOverrides.clear();
});
watch(() => props.activeId, () => {
  followActiveHeading(reducedMotion.value ? 'instant' : 'smooth');
}, { flush: 'post' });
</script>

<template>
  <aside v-show="desktop" class="article-toc" aria-label="文章目录">
    <Teleport v-if="drawerPanel" :to="drawerPanel" :disabled="!drawerOpen">
      <div class="article-toc__panel" :class="{ 'article-toc__panel--collapsible': collapsible }">
        <header class="article-toc__header">
          <h2 :id="`${tocId}-title`" class="article-toc__title">目录</h2>
          <span class="article-toc__position">{{ position }} / {{ headings.length }}</span>
          <button v-if="collapsible" class="article-toc__mode" type="button" @click="toggleAll">
            {{ showAll ? '仅看当前' : '全部展开' }}
          </button>
          <button
            v-if="drawerOpen"
            class="article-toc__close"
            type="button"
            aria-label="关闭目录"
            autofocus
            @click="closeDrawer"
          >
            <Close aria-hidden="true" />
          </button>
        </header>
        <div class="article-toc__progress" aria-hidden="true">
          <span :style="{ width: `${progress}%` }"></span>
        </div>
        <nav
          ref="list"
          class="article-toc__links"
          :class="{
            'article-toc__links--fade-top': canScrollUp,
            'article-toc__links--fade-bottom': canScrollDown,
          }"
          aria-label="章节"
          @scroll.passive="updateScrollEdges"
        >
          <ul ref="sectionList" class="article-toc__sections" role="list">
            <li v-for="(section, index) in sections" :key="section.heading.id" class="article-toc__section">
              <div class="article-toc__section-row">
                <a
                  class="article-toc__link article-toc__link--main"
                  :class="{ 'article-toc__link--current-section': section.heading.id === activeHeading?.sectionId }"
                  :href="`#${section.heading.id}`"
                  :aria-current="section.heading.id === activeId ? 'location' : undefined"
                  @click="select($event, section.heading.id)"
                >{{ headingLabel(section.heading.text) }}</a>
                <button
                  v-if="collapsible && section.children.length"
                  class="article-toc__toggle"
                  type="button"
                  :aria-label="`${isExpanded(section.heading.id) ? '收起' : '展开'}「${section.heading.text}」子目录`"
                  :aria-expanded="isExpanded(section.heading.id)"
                  :aria-controls="`${tocId}-section-${index}`"
                  @click="toggleSection(section.heading.id)"
                >
                  <ArrowDown aria-hidden="true" />
                </button>
              </div>
              <ul
                v-if="section.children.length"
                v-show="isExpanded(section.heading.id)"
                :id="`${tocId}-section-${index}`"
                class="article-toc__children"
                role="list"
              >
                <li v-for="heading in section.children" :key="heading.id">
                  <a
                    class="article-toc__link article-toc__link--child"
                    :class="{ 'article-toc__link--detail': heading.depth === 2 }"
                    :href="`#${heading.id}`"
                    :aria-current="heading.id === activeId ? 'location' : undefined"
                    @click="select($event, heading.id)"
                  >{{ headingLabel(heading.text) }}</a>
                </li>
              </ul>
            </li>
          </ul>
        </nav>
      </div>
    </Teleport>
  </aside>

  <button
    v-if="!desktop"
    ref="trigger"
    class="article-toc__trigger"
    type="button"
    aria-haspopup="dialog"
    :aria-controls="tocId"
    :aria-expanded="drawerOpen"
    @click="openDrawer"
  >
    <List aria-hidden="true" />
    <span class="article-toc__trigger-title">{{ activeHeading?.text ?? '目录' }}</span>
    <span class="article-toc__position">{{ position }}/{{ headings.length }}</span>
  </button>

  <dialog
    :id="tocId"
    ref="dialog"
    class="article-toc__drawer"
    :aria-labelledby="`${tocId}-title`"
    @click.self="closeDrawer"
    @close="handleDrawerClose"
  >
    <div ref="drawerPanel" class="article-toc__drawer-panel"></div>
  </dialog>
</template>

<style scoped>
.article-toc {
  position: sticky;
  top: var(--article-toc-top);
  min-width: 0;
}

.article-toc__panel {
  --toc-gutter: 0.75rem;

  display: flex;
  max-height: min(var(--article-toc-max-height), calc(var(--article-scroll-height) - var(--article-toc-top) - 1rem));
  flex-direction: column;
}

.article-toc__panel--collapsible {
  --toc-gutter: 1.75rem;
}

.article-toc__header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.55rem;
  padding: 0.1rem 0.1rem 0.4rem;
}

.article-toc__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.3;
}

.article-toc__position {
  color: var(--text-muted);
  font-size: 0.7rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.article-toc__mode,
.article-toc__toggle,
.article-toc__close {
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}

.article-toc__mode {
  min-height: 24px;
  margin-inline-start: auto;
  padding-inline: 0.2rem;
  color: var(--accent-strong);
  font-size: 0.72rem;
}

.article-toc__mode:hover {
  text-decoration: underline;
  text-underline-offset: 0.2em;
}

.article-toc__progress {
  height: 1px;
  flex: none;
  background: var(--border-subtle);
}

.article-toc__progress span {
  display: block;
  height: 100%;
  background: var(--accent);
}

.article-toc__links {
  --toc-fade-top: 0px;
  --toc-fade-bottom: 0px;

  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}

.article-toc__links::-webkit-scrollbar {
  display: none;
}

.article-toc__links--fade-top {
  --toc-fade-top: 14px;
}

.article-toc__links--fade-bottom {
  --toc-fade-bottom: 14px;
}

.article-toc__links--fade-top,
.article-toc__links--fade-bottom {
  mask-image: linear-gradient(
    to bottom,
    transparent,
    black var(--toc-fade-top),
    black calc(100% - var(--toc-fade-bottom)),
    transparent
  );
}

.article-toc__sections,
.article-toc__children {
  margin: 0;
  padding: 0;
  list-style: none;
}

.article-toc__sections {
  position: relative;
  padding-block: 0.5rem;
}

.article-toc__sections::before {
  position: absolute;
  inset-block: 0.5rem;
  inset-inline-start: 1.5px;
  width: 1px;
  background: var(--border-subtle);
  content: '';
  pointer-events: none;
}

.article-toc__section + .article-toc__section {
  margin-top: 0.3rem;
}

.article-toc__section-row {
  position: relative;
}

.article-toc__link {
  position: relative;
  display: block;
  min-width: 0;
  padding: 0.35rem 0.4rem 0.35rem var(--toc-gutter);
  border-radius: 6px;
  color: var(--text-muted);
  text-decoration: none;
  overflow-wrap: anywhere;
}

.article-toc__link--main {
  color: color-mix(in srgb, var(--text-primary) 78%, var(--text-muted));
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.45;
}

.article-toc__link--child {
  padding-inline-start: calc(var(--toc-gutter) + 0.85rem);
  font-size: 0.75rem;
  font-weight: 400;
  line-height: 1.42;
}

.article-toc__link--detail {
  padding-inline-start: calc(var(--toc-gutter) + 1.45rem);
  color: color-mix(in srgb, var(--text-muted) 97%, var(--surface-card));
  font-size: 0.72rem;
}

.article-toc__link--current-section {
  color: var(--text-primary);
}

.article-toc__link:hover,
.article-toc__toggle:hover,
.article-toc__close:hover {
  color: var(--accent-strong);
}

.article-toc__link[aria-current="location"] {
  background: color-mix(in srgb, var(--accent-soft) 55%, transparent);
  color: var(--accent-strong);
  font-weight: 600;
}

.article-toc__link[aria-current="location"]::before {
  position: absolute;
  inset-block: 0.3rem;
  inset-inline-start: 1px;
  width: 2px;
  border-radius: 999px;
  background: var(--accent);
  content: '';
}

.article-toc__toggle,
.article-toc__close {
  display: grid;
  place-items: center;
}

.article-toc__toggle {
  position: absolute;
  inset-block-start: 0.15rem;
  inset-inline-start: 3px;
  width: 24px;
  height: 24px;
}

.article-toc__toggle svg {
  width: 0.65rem;
  height: 0.65rem;
  transform: rotate(-90deg);
}

.article-toc__toggle[aria-expanded="true"] svg {
  transform: none;
}

.article-toc__link:focus-visible,
.article-toc__mode:focus-visible,
.article-toc__toggle:focus-visible,
.article-toc__trigger:focus-visible,
.article-toc__close:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: -2px;
}

.article-toc__trigger {
  position: fixed;
  z-index: 12;
  inset-inline-end: max(16px, env(safe-area-inset-right));
  bottom: var(--article-toc-pill-bottom);
  display: inline-flex;
  min-width: 0;
  min-height: 2.5rem;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0.75rem;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: var(--surface-card);
  color: var(--text-primary);
  box-shadow: 0 4px 16px rgb(20 20 18 / 15%);
  cursor: pointer;
  font-size: 0.8rem;
}

.article-toc__trigger svg {
  width: 0.9rem;
  height: 0.9rem;
  flex: none;
  color: var(--accent-strong);
}

.article-toc__trigger-title {
  max-width: min(56vw, 14rem);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.article-toc__drawer {
  position: fixed;
  inset: auto 0 0;
  width: 100%;
  max-width: none;
  max-height: 72dvh;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 16px 16px 0 0;
  background: var(--surface-card);
  color: var(--text-primary);
}

.article-toc__drawer::backdrop {
  background: rgb(22 22 20 / 56%);
}

.article-toc__drawer-panel {
  padding: 0 max(1.1rem, env(safe-area-inset-right)) env(safe-area-inset-bottom)
    max(1.1rem, env(safe-area-inset-left));
}

.article-toc__drawer .article-toc__panel {
  --toc-gutter: 1rem;

  max-height: calc(72dvh - env(safe-area-inset-bottom));
}

.article-toc__drawer .article-toc__panel--collapsible {
  --toc-gutter: 2.85rem;
}

.article-toc__drawer .article-toc__header {
  padding: 0.3rem 0;
}

.article-toc__drawer .article-toc__title {
  font-family: var(--font-serif);
  font-size: 1.05rem;
}

.article-toc__drawer .article-toc__mode {
  min-height: 44px;
  padding-inline: 0.5rem;
}

.article-toc__close {
  width: 44px;
  height: 44px;
  margin-inline-start: auto;
}

.article-toc__mode + .article-toc__close {
  margin-inline-start: 0;
}

.article-toc__close svg {
  width: 1rem;
  height: 1rem;
}

.article-toc__drawer .article-toc__sections {
  padding-bottom: 1rem;
}

.article-toc__drawer .article-toc__link {
  min-height: 44px;
  padding-block: 0.7rem;
}

.article-toc__drawer .article-toc__link--main {
  font-size: 0.9rem;
}

.article-toc__drawer .article-toc__link--child {
  font-size: 0.84rem;
}

.article-toc__drawer .article-toc__link--detail {
  font-size: 0.8rem;
}

.article-toc__drawer .article-toc__toggle {
  inset-block-start: 0;
  width: 42px;
  height: 44px;
}
</style>
