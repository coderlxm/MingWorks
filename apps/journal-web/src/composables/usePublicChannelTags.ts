import { computed, shallowRef } from 'vue';
import { fetchPublicChannelTags } from '../api/entries';
import type { JournalChannel, PublicChannelTag } from '../types';
import { showMessage } from '../utils/message';

const tagsByChannel = shallowRef<Partial<Record<JournalChannel, readonly PublicChannelTag[]>>>({});
const pendingByChannel: Partial<Record<JournalChannel, Promise<void>>> = {};
const latestRequestByChannel: Partial<Record<JournalChannel, number>> = {};

async function loadChannelTags(channel: JournalChannel): Promise<void> {
  const request = (latestRequestByChannel[channel] ?? 0) + 1;
  latestRequestByChannel[channel] = request;
  try {
    const response = await fetchPublicChannelTags(channel);
    if (latestRequestByChannel[channel] !== request) return;
    tagsByChannel.value = {
      ...tagsByChannel.value,
      [channel]: response.tags,
    };
  } catch (error) {
    if (latestRequestByChannel[channel] !== request) return;
    showMessage({
      message: `加载频道标签失败：${error instanceof Error ? error.message : String(error)}`,
      type: 'error',
    });
  }
}

export function usePublicChannelTags(channel: () => JournalChannel) {
  const tags = computed<readonly PublicChannelTag[]>(() => tagsByChannel.value[channel()] ?? []);

  async function refresh(targetChannel = channel()): Promise<void> {
    const pending = loadChannelTags(targetChannel);
    pendingByChannel[targetChannel] = pending;
    try {
      await pending;
    } finally {
      if (pendingByChannel[targetChannel] === pending) {
        delete pendingByChannel[targetChannel];
      }
    }
  }

  async function ensureLoaded(targetChannel = channel()): Promise<void> {
    if (tagsByChannel.value[targetChannel] !== undefined) return;
    if (pendingByChannel[targetChannel] !== undefined) {
      await pendingByChannel[targetChannel];
      return;
    }
    await refresh(targetChannel);
  }

  return {
    tags,
    ensureLoaded,
    refresh,
  };
}
