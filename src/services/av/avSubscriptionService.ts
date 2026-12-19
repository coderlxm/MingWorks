import { config } from '../../config/index.js';
import { fetchJavbusList } from './javbusClient.js';
import {
  buildAvTargetRoute,
  buildAvTargetUrl,
  type AvTargetType,
} from './avTargets.js';

interface ParsedAvSubscriptionUrl {
  targetType: AvTargetType;
  targetId: string;
  url: string;
}

export interface ResolvedAvSubscription {
  name: string;
  targetType: AvTargetType;
  targetId: string;
  url: string;
}

function isSupportedJavBusHost(hostname: string): boolean {
  return hostname === 'javbus.com' || hostname === 'www.javbus.com' || hostname === new URL(config.javbusBaseUrl).hostname;
}

function normalizeTargetId(rawTargetId: string): string {
  const targetId = rawTargetId.trim();
  if (!targetId) {
    throw new Error('JavBus 订阅链接缺少目标 ID。');
  }
  return targetId;
}

export function parseAvSubscriptionUrl(rawUrl: string): ParsedAvSubscriptionUrl {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error('请提供完整的 JavBus 链接。');
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol) || !isSupportedJavBusHost(parsedUrl.hostname)) {
    throw new Error('只支持 JavBus 链接。');
  }

  const parts = parsedUrl.pathname.split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error('只支持 /star/<id>、/series/<id>、/studio/<id>、/label/<id> 这类 JavBus 链接。');
  }

  const [rawTargetType, rawTargetId] = parts;
  if (
    rawTargetType !== 'star' &&
    rawTargetType !== 'series' &&
    rawTargetType !== 'studio' &&
    rawTargetType !== 'label'
  ) {
    throw new Error('当前只支持 star、series、studio、label 四类 JavBus 订阅链接。');
  }

  const targetType: AvTargetType = rawTargetType;
  const targetId = normalizeTargetId(rawTargetId ?? '');

  return {
    targetType,
    targetId,
    url: buildAvTargetUrl(targetType, targetId),
  };
}

export async function resolveAvSubscription(rawUrl: string): Promise<ResolvedAvSubscription> {
  const parsed = parseAvSubscriptionUrl(rawUrl);
  const route = buildAvTargetRoute(parsed.targetType, parsed.targetId);
  const { targetName, items } = await fetchJavbusList(parsed.targetType, parsed.targetId);
  if (!items.length) {
    throw new Error(`AV 订阅探测失败：${route} 没有返回作品数据。`);
  }

  const name = targetName.trim();
  if (!name) {
    throw new Error(`AV 订阅探测失败：无法从 ${route} 提取订阅名称。`);
  }

  return {
    name,
    targetType: parsed.targetType,
    targetId: parsed.targetId,
    url: parsed.url,
  };
}
