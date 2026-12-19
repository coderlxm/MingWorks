import OpenAI from 'openai';
import type { Telegraf } from 'telegraf';
import { DEEPSEEK_TASK_MODELS } from '../../ai/models.js';
import { createBot } from '../../bot/createBot.js';
import { config } from '../../config/index.js';
import { formatAvLabelSummaryMessage, formatAvUpdateMessage } from '../../formatters/avFormatter.js';
import { sendAvUpdate } from '../../publishers/avTelegram.js';
import { sendTelegramMessage } from '../../publishers/telegram.js';
import {
  buildAvTargetRoute,
  buildAvTargetUrl,
  isAvBatchTarget,
} from './avTargets.js';
import {
  findAvSourceHealth,
  createPushBatchHistory,
  createPushHistory,
  findPushBatchHistory,
  findPushHistory,
  findTrackedTargets,
  hasPushHistory,
  markAvSourceRecovered,
  markCoverSent,
  updateAvSourceLastAlertAt,
  upsertAvSourceDown,
  type TrackedTarget
} from './avRepository.js';
import { pickBestMagnet, type JavbusListItem } from './avContentParser.js';
import { fetchJavbusList, fetchJavbusDetail, fetchJavbusMagnets, JavbusSourceError } from './javbusClient.js';

export interface AvFetchSummary {
  pushed: number;
  skipped: number;
  checkedTargets: number;
  failedTargets: number;
}

interface RunAvFetchOptions {
  forceResend?: boolean;
  healthNotify?: boolean;
  avSendMode?: 'cover' | 'gallery';
  targets?: TrackedTarget[];
  skipBatchTargetDelay?: boolean;
}

const AV_LABEL_FETCH_LIMIT = 30;
const AV_LABEL_SUMMARY_TOPK = 10;
const AV_SOURCE_ALERT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const LABEL_DELAY_MIN_MS = 5000;
const LABEL_DELAY_MAX_MS = 10000;

const activeTargets = new Set<number>();

function cleanTitle({ title, code }: JavbusListItem): string {
  const subtitle = /^(?:\[|【|（|\()(?:中字|中文字幕|中文|字幕|中字幕|含中字)(?:\]|】|）|\))\s*/;
  let value = title.trim().replace(subtitle, '');
  if (value.startsWith(code)) {
    const rest = value.slice(code.length);
    if (!rest || /^[\s:：\[【（(]/.test(rest)) {
      value = rest.replace(/^[\s:：]+/, '').replace(subtitle, '');
    }
  }
  return value || '未知标题';
}

function latestDate(items: JavbusListItem[]): string {
  return items.reduce((latest, item) =>
    item.releaseDate && item.releaseDate > latest ? item.releaseDate : latest, '');
}

function starCandidates(target: TrackedTarget, items: JavbusListItem[], forceResend: boolean): JavbusListItem[] {
  if (!items.length || forceResend || !hasPushHistory(target.id)) return items.slice(0, 1);

  const history = items.map(item => findPushHistory(target.id, item.code));
  const boundary = history.findIndex(Boolean);
  if (boundary < 0) {
    console.warn(`[av_update] [${buildAvTargetRoute(target.target_type, target.target_id)}] 首页与推送历史无交集，仅取首条`);
    return items.slice(0, 1);
  }
  if (boundary === 0) return history[0]?.cover_sent === 0 ? items.slice(0, 1) : [];

  // 日期基准取整页历史，扫描边界只取首次命中。先发靠近边界的作品，下一轮才能继续。
  const maxPushedDate = latestDate(items.filter((_, index) => history[index]));
  return items.slice(0, boundary)
    .filter(item => !item.releaseDate || item.releaseDate >= maxPushedDate)
    .reverse()
    .slice(0, 5);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface TargetFailure {
  target: TrackedTarget;
  route: string;
  errorType: string;
  errorMessage: string;
}

async function translateAvTitle(title: string): Promise<string | null> {
  if (!config.deepseekApiKey) return null;

  const openai = new OpenAI({
    baseURL: 'https://api.deepseek.com',
    maxRetries: 0,
    apiKey: config.deepseekApiKey
  });

  const prompt = [
    '请把下面这个 AV 作品标题翻译成简体中文。',
    '只输出翻译后的标题本身，不要解释，不要加引号。',
    '',
    title
  ].join('\n');

  const completion = await openai.chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: DEEPSEEK_TASK_MODELS.writing,
  });
  const output = completion.choices[0]?.message?.content?.trim();
  if (!output) throw new Error('DeepSeek returned an empty AV title.');
  return output;
}

async function translateLabelTitlesBatch(titles: string[]): Promise<string[]> {
  if (titles.length === 0) return [];
  if (!config.deepseekApiKey) {
    throw new Error('DEEPSEEK_API_KEY is not set.');
  }

  const openai = new OpenAI({
    baseURL: 'https://api.deepseek.com',
    maxRetries: 0,
    apiKey: config.deepseekApiKey
  });

  const numbered = titles.map((title, index) => `${index + 1}. ${title}`).join('\n');
  const prompt = [
    '请把下面这些 AV 作品标题翻译成简体中文。',
    '要求：',
    '1) 只返回 json 对象',
    '2) json 对象格式为 {"titles":["..."]}',
    '3) titles 数组长度必须和输入数量一致',
    '4) 每个元素是对应序号标题的中文翻译',
    '5) 不要输出任何解释',
    '',
    numbered,
  ].join('\n');

  const completion = await openai.chat.completions.create({
    messages: [{ role: 'user', content: prompt }],
    model: DEEPSEEK_TASK_MODELS.writing,
    response_format: { type: 'json_object' },
  });
  const output = completion.choices[0]?.message?.content?.trim();
  if (!output) {
    throw new Error('DeepSeek returned empty translation result for label titles.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error(`Invalid JSON from DeepSeek label batch translation: ${output}`);
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as { titles?: unknown }).titles) ||
    (parsed as { titles: unknown[] }).titles.length !== titles.length ||
    (parsed as { titles: unknown[] }).titles.some((item) => typeof item !== 'string')
  ) {
    throw new Error(`Unexpected translation array shape from DeepSeek: ${output}`);
  }
  return (parsed as { titles: string[] }).titles;
}

export async function runAvFetchOnce(
  bot?: Telegraf,
  options: RunAvFetchOptions = {}
): Promise<AvFetchSummary> {
  const targets = options.targets ?? findTrackedTargets();
  const forceResend = options.forceResend === true;
  const healthNotify = options.healthNotify === true && options.targets === undefined;
  const avSendMode = options.avSendMode ?? 'gallery';
  const skipBatchTargetDelay = options.skipBatchTargetDelay === true;
  let senderInstance = bot ?? null;

  function getSender(): Telegraf {
    if (senderInstance) {
      return senderInstance;
    }
    senderInstance = createBot();
    return senderInstance;
  }

  const summary: AvFetchSummary = { pushed: 0, skipped: 0, checkedTargets: targets.length, failedTargets: 0 };
  const sourceFailures: TargetFailure[] = [];
  let sourceSuccesses = 0;
  let skippedByLock = 0;

  async function processStarTarget(target: TrackedTarget, items: JavbusListItem[]): Promise<void> {
    const candidates = starCandidates(target, items, forceResend);
    if (!candidates.length && items.length) summary.skipped++;
    for (const item of candidates) {
      const detail = await fetchJavbusDetail(item.link);
      if (detail.metadata.code && detail.metadata.code !== item.code) {
        throw new JavbusSourceError('ParseError', `列表番号 ${item.code} 与详情番号 ${detail.metadata.code} 不一致`);
      }
      const magnets = detail.ajaxParams ? await fetchJavbusMagnets(item.link, detail.ajaxParams) : [];
      const title = cleanTitle(item);
      const message = formatAvUpdateMessage({
        targetName: target.name,
        targetType: target.target_type,
        title,
        translatedTitle: await translateAvTitle(title),
        pubDate: item.releaseDate,
        link: item.link,
        code: item.code,
        maker: detail.metadata.maker,
        genres: detail.metadata.genres,
        bestMagnet: pickBestMagnet(magnets),
      });

      const history = findPushHistory(target.id, item.code);
      const coverSent = await sendAvUpdate({
        message,
        coverUrl: detail.coverUrl,
        sampleUrls: detail.sampleImages,
        mode: avSendMode,
      }, getSender());
      const complete = coverSent || !detail.coverUrl;
      if (!history && !forceResend) createPushHistory(target.id, item.code, complete);
      else if (history?.cover_sent === 0 && complete) markCoverSent(history.id);
      summary.pushed++;
    }
  }

  async function processLabelTarget(target: TrackedTarget, items: JavbusListItem[]): Promise<void> {
    const recent = items.slice(0, AV_LABEL_FETCH_LIMIT);
    const latestBatchDate = latestDate(recent);
    if (!latestBatchDate) {
      summary.skipped += recent.length;
      return;
    }
    const dedupeKey = `javbus:${target.target_type}:${target.target_id}:${latestBatchDate}`;
    const latest = recent.filter(item => item.releaseDate === latestBatchDate);
    if (!forceResend && findPushBatchHistory(dedupeKey)) {
      summary.skipped += latest.length;
      return;
    }
    const batch = latest.filter(item => forceResend || !findPushHistory(target.id, item.code));
    summary.skipped += latest.length - batch.length;
    if (!batch.length) return;

    const visible = batch.slice(0, AV_LABEL_SUMMARY_TOPK);
    const titles = await translateLabelTitlesBatch(visible.map(cleanTitle));
    const message = formatAvLabelSummaryMessage({
      targetName: target.name,
      targetType: target.target_type,
      latestDate: latestBatchDate,
      totalNewCount: batch.length,
      items: visible.map((item, index) => ({
        title: `${item.code} ${titles[index] || '未知标题'}`,
        link: item.link,
      })),
      remainingCount: batch.length - visible.length,
      targetLink: buildAvTargetUrl(target.target_type, target.target_id),
    });
    await sendTelegramMessage(message, getSender());
    for (const item of batch) {
      const history = findPushHistory(target.id, item.code);
      if (history) markCoverSent(history.id);
      else createPushHistory(target.id, item.code, true);
    }
    createPushBatchHistory(dedupeKey);
    summary.pushed += batch.length;
  }

  function markSourceUp(sourceKey: string): void {
    markAvSourceRecovered(sourceKey);
  }

  function markSourceDown(target: TrackedTarget, errorType: string, errorMessage: string): void {
    const sourceKey = `javbus:${target.target_type}:${target.target_id}`;
    upsertAvSourceDown(sourceKey, errorType, errorMessage);
  }

  async function maybeSendGlobalFailureAlert(failures: TargetFailure[]): Promise<void> {
    if (!healthNotify || failures.length < 2) return;
    const sourceKey = 'javbus:global';
    const health = findAvSourceHealth(sourceKey);
    const now = Date.now();
    const lastAlertAt = health?.last_alert_at ? new Date(health.last_alert_at).getTime() : 0;
    const shouldAlert = !health || !health.last_alert_at || (now - lastAlertAt) >= AV_SOURCE_ALERT_INTERVAL_MS;
    upsertAvSourceDown(
      sourceKey,
      'ALL_TARGETS_FAILED',
      failures.map((item) => `${item.route}:${item.errorType}`).join(' | ')
    );
    if (!shouldAlert) return;

    const alert = [
      'AV 源站异常（双路失败）',
      ...failures.map((item) => `目标：${item.route} | 类型：${item.errorType} | 错误：${item.errorMessage}`),
    ].join('\n');
    await sendTelegramMessage(alert, getSender());
    updateAvSourceLastAlertAt(sourceKey);
  }

  async function processTargetWithHealth(target: TrackedTarget): Promise<void> {
    const route = buildAvTargetRoute(target.target_type, target.target_id);
    const sourceKey = `javbus:${target.target_type}:${target.target_id}`;
    if (activeTargets.has(target.id)) {
      skippedByLock++;
      console.log(`[av_update] [${route}] already running, skipped`);
      summary.skipped++;
      return;
    }
    activeTargets.add(target.id);
    let sourceOk = false;
    let failed = false;
    try {
      try {
        const { items } = await fetchJavbusList(target.target_type, target.target_id);
        sourceOk = true;
        if (isAvBatchTarget(target.target_type)) await processLabelTarget(target, items);
        else await processStarTarget(target, items);
      } catch (error) {
        failed = true;
        console.error(`[av_update] [${route}] failed:`, error);
        if (error instanceof JavbusSourceError) {
          sourceOk = false;
          sourceFailures.push({ target, route, errorType: error.errorType, errorMessage: error.message });
          markSourceDown(target, error.errorType, error.message);
        }
      }
      if (sourceOk) {
        sourceSuccesses++;
        markSourceUp(sourceKey);
      }
    } catch (error) {
      failed = true;
      console.error(`[av_update] [${route}] health update failed:`, error);
    } finally {
      if (failed) summary.failedTargets++;
      activeTargets.delete(target.id);
    }
  }

  const starTargets = targets.filter((target) => !isAvBatchTarget(target.target_type));
  const labelTargets = targets.filter((target) => isAvBatchTarget(target.target_type));

  for (const target of starTargets) {
    await processTargetWithHealth(target);
  }
  if (labelTargets.length > 0) {
    if (!skipBatchTargetDelay) {
      const delay = LABEL_DELAY_MIN_MS + Math.floor(Math.random() * (LABEL_DELAY_MAX_MS - LABEL_DELAY_MIN_MS + 1));
      console.log(`[av_update] delay before label targets: ${delay}ms`);
      await sleep(delay);
    }
    for (const target of labelTargets) {
      await processTargetWithHealth(target);
    }
  }

  if (healthNotify) {
    if (sourceFailures.length >= 2) {
      await maybeSendGlobalFailureAlert(sourceFailures);
    } else if (skippedByLock === 0 && sourceSuccesses > 0 && findAvSourceHealth('javbus:global')?.status === 'down') {
      markAvSourceRecovered('javbus:global');
    }
  }
  return summary;
}
