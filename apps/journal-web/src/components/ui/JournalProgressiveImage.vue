<script setup lang="ts">
import { shallowRef, watch } from 'vue';

const props = withDefaults(defineProps<{
  src: string;
  previewSrc: string;
  alt: string;
  fit: 'cover' | 'contain';
  loading?: 'eager' | 'lazy';
}>(), {
  loading: 'lazy',
});

const state = shallowRef<'loading' | 'loaded' | 'error'>('loading');
const previewReady = shallowRef(false);
const previewVisible = shallowRef(true);

watch([() => props.src, () => props.previewSrc], () => {
  state.value = 'loading';
  previewReady.value = false;
  previewVisible.value = true;
});

function markPreviewReady(): void {
  previewReady.value = true;
}

function markOriginalReady(): void {
  state.value = 'loaded';
  if (!previewReady.value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    previewVisible.value = false;
  }
}

function exposeImageError(): void {
  state.value = 'error';
  previewVisible.value = false;
}
</script>

<template>
  <span
    class="progressive-image"
    :class="[`progressive-image--${fit}`, `progressive-image--${state}`]"
    :aria-busy="state === 'loading'"
  >
    <img
      v-if="previewVisible"
      class="progressive-image__preview"
      :src="previewSrc"
      alt=""
      aria-hidden="true"
      :loading="loading"
      draggable="false"
      @load="markPreviewReady"
      @animationend="previewVisible = false"
    >
    <img
      class="progressive-image__original"
      :src="src"
      :alt="alt"
      :loading="loading"
      @load="markOriginalReady"
      @error="exposeImageError"
    >
  </span>
</template>

<style scoped>
.progressive-image {
  position: relative;
  display: block;
  overflow: hidden;
}

.progressive-image__preview,
.progressive-image__original {
  position: absolute;
  display: block;
  width: 100%;
  height: 100%;
  inset: 0;
}

.progressive-image--cover .progressive-image__preview,
.progressive-image--cover .progressive-image__original {
  object-fit: cover;
}

.progressive-image--contain .progressive-image__preview,
.progressive-image--contain .progressive-image__original {
  object-fit: contain;
}

.progressive-image__preview {
  filter: blur(14px);
  opacity: 1;
  transform: scale(1.06);
}

.progressive-image__original {
  opacity: 0;
}

.progressive-image--loaded .progressive-image__preview {
  opacity: 0;
  animation: progressive-preview-hide 420ms var(--ease-card) both;
}

.progressive-image--loaded .progressive-image__original {
  opacity: 1;
  animation: progressive-original-reveal 420ms var(--ease-card) both;
}

.progressive-image--error .progressive-image__preview {
  opacity: 0;
}

.progressive-image--error .progressive-image__original {
  opacity: 1;
}

@keyframes progressive-preview-hide {
  from { opacity: 1; }
  to { opacity: 0; }
}

@keyframes progressive-original-reveal {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .progressive-image__preview,
  .progressive-image__original {
    animation: none;
  }
}
</style>
