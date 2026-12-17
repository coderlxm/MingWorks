<script setup lang="ts">
import { computed } from 'vue';
import SettingsSection from './SettingsSection.vue';

const props = defineProps<{
  avatarUrl: string | null;
  disabled: boolean;
  maxBioLength: number;
  maxAboutIntroLength: number;
}>();

const emit = defineEmits<{
  chooseAvatar: [];
}>();

const bio = defineModel<string>('bio', { required: true });
const aboutIntro = defineModel<string>('aboutIntro', { required: true });

const normalizedBio = computed(() => bio.value.trim());
const bioLength = computed(() => normalizedBio.value.length);
const aboutIntroLength = computed(() => aboutIntro.value.trim().length);
</script>

<template>
  <SettingsSection class="profile-panel" title="公开资料" description="保存后，所有访客都能看到更新后的资料。">
    <div class="profile-identity">
      <img v-if="props.avatarUrl" class="profile-identity__avatar" :src="props.avatarUrl" alt="头像预览">
      <div class="profile-identity__copy">
        <strong>小明同学</strong>
        <p>{{ normalizedBio || '尚未填写 Bio' }}</p>
      </div>
      <div class="profile-identity__upload">
        <button
          class="text-button"
          type="button"
          :disabled="props.disabled"
          @click="emit('chooseAvatar')"
        >
          更换头像
        </button>
        <small>JPEG、PNG 或 WebP，最大 5 MB</small>
      </div>
    </div>

    <div class="profile-fields">
      <label class="field">
        <span class="profile-field__heading">
          <strong>Bio</strong>
          <span>显示在站点顶部</span>
          <span
            class="profile-field__counter"
            :class="{ 'profile-field__counter--invalid': bioLength > props.maxBioLength }"
          >
            {{ bioLength }} / {{ props.maxBioLength }}
          </span>
        </span>
        <textarea
          v-model="bio"
          class="profile-field__bio"
          rows="3"
          :disabled="props.disabled"
          :aria-invalid="bioLength > props.maxBioLength"
          placeholder="用一句话介绍自己"
        />
      </label>

      <label class="field">
        <span class="profile-field__heading">
          <strong>自我介绍</strong>
          <span>显示在「关于我」页面</span>
          <span
            class="profile-field__counter"
            :class="{ 'profile-field__counter--invalid': aboutIntroLength > props.maxAboutIntroLength }"
          >
            {{ aboutIntroLength }} / {{ props.maxAboutIntroLength }}
          </span>
        </span>
        <textarea
          v-model="aboutIntro"
          rows="8"
          :maxlength="props.maxAboutIntroLength"
          :disabled="props.disabled"
          :aria-invalid="aboutIntroLength > props.maxAboutIntroLength"
          placeholder="写一段关于自己的介绍"
        />
      </label>
    </div>
  </SettingsSection>
</template>

<style scoped>
.profile-identity {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-self: start;
  align-items: center;
  gap: 1rem;
}

.profile-identity__avatar {
  display: block;
  width: 4rem;
  height: 4rem;
  border-radius: 50%;
  object-fit: cover;
}

.profile-identity__copy {
  grid-column: 2;
  display: grid;
  min-width: 0;
  gap: 0.2rem;
  font-family: var(--font-serif);
}

.profile-identity__copy strong {
  font-size: 1.05rem;
  letter-spacing: 0.02em;
}

.profile-identity__copy p {
  margin: 0;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 0.76rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-identity__upload {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem 0.75rem;
  align-items: center;
  color: var(--text-muted);
}

.profile-identity__upload small {
  font-size: 0.72rem;
}

.profile-identity__upload .text-button {
  min-height: 2.25rem;
  font-size: 0.84rem;
  font-weight: 600;
}

.profile-identity__upload .text-button:hover {
  text-decoration: underline;
  text-underline-offset: 0.25em;
}

.profile-fields {
  display: grid;
  min-width: 0;
  align-content: start;
  gap: 1.75rem;
}

.profile-fields .field {
  gap: 0.65rem;
}

.profile-field__heading {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.profile-field__heading strong {
  color: var(--text-primary);
  font-size: 0.92rem;
}

.profile-field__counter {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.profile-field__counter--invalid {
  color: var(--danger);
}

.field textarea {
  width: 100%;
  padding: 0.85rem 1rem;
  resize: vertical;
  line-height: 1.7;
}

@container (min-width: 48rem) {
  .profile-panel {
    --settings-columns: minmax(16rem, 1fr) minmax(0, 2.2fr);
  }

  .profile-identity {
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    padding-block: 1.25rem;
    gap: 1.25rem;
    text-align: center;
  }

  .profile-identity__avatar {
    width: 8rem;
    height: 8rem;
  }

  .profile-identity__copy {
    grid-column: 1;
    gap: 0.5rem;
  }

  .profile-identity__copy strong {
    font-size: 1.25rem;
  }

  .profile-identity__copy p {
    font-size: 0.86rem;
    overflow-wrap: anywhere;
    white-space: normal;
    line-height: 1.65;
  }

  .profile-identity__upload {
    flex-direction: column;
    gap: 0.1rem;
  }

  .profile-field__bio {
    height: 5.25rem;
  }
}
</style>
