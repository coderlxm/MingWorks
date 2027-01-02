import { createHash, timingSafeEqual } from 'node:crypto';
import type { Telegraf } from 'telegraf';
import { z } from 'zod';
import { config } from '../../config/index.js';
import { escapeHtml } from '../../utils/html.js';
import { bjFormat } from '../../utils/time.js';

const MAX_CONTENT_LENGTH = 3500;
const OTP_HINT_PATTERN = /验证码|校验码|动态码|确认码|安全码|登录码|口令|\b(?:otp|code|pin|passcode|verification)\b/i;
const OTP_CODE_PATTERN = /(?<![A-Za-z0-9])(\d{4,8})(?![A-Za-z0-9])/g;

export const smsWebhookSchema = z.object({
  from: z.string().trim().max(200).optional().default(''),
  content: z.string().trim().min(1, '短信内容不能为空。').max(8000),
  timestamp: z.string().trim().max(100).optional().default(''),
  card_slot: z.string().trim().max(100).optional().default(''),
  device: z.string().trim().max(100).optional().default(''),
  type: z.string().trim().max(50).optional().default('sms'),
});

export type SmsWebhookInput = z.infer<typeof smsWebhookSchema>;

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function verifySmsWebhookToken(supplied: string | undefined, expected: string | undefined): boolean {
  if (!supplied || !expected) return false;
  return timingSafeEqual(sha256(supplied), sha256(expected));
}

export function extractVerificationCode(content: string): string | null {
  if (!OTP_HINT_PATTERN.test(content)) return null;
  const matches = [...content.matchAll(OTP_CODE_PATTERN)]
    .map(match => match[1])
    .filter((code): code is string => Boolean(code));
  if (matches.length === 0) return null;
  return matches.find(code => code.length === 6) ?? matches[0] ?? null;
}

function formatTimestamp(raw: string): string {
  if (!raw) return '';
  if (/^\d{10,13}$/.test(raw)) {
    const ms = raw.length === 10 ? Number(raw) * 1000 : Number(raw);
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      return bjFormat(date, 'MM-DD HH:mm:ss');
    }
  }
  return raw;
}

function resolveHeader(type: string, hasCode: boolean): string {
  const normalized = type.toLowerCase();
  if (normalized.includes('call') || normalized.includes('通话')) return '📞 <b>来电提醒</b>';
  if (normalized.includes('battery') || normalized.includes('电量')) return '🔋 <b>备用机状态</b>';
  if (normalized.includes('app') || normalized.includes('通知')) return '🔔 <b>备用机通知</b>';
  return hasCode ? '📩 <b>验证码短信</b>' : '📩 <b>新短信</b>';
}

export function formatSmsTelegramHtml(input: SmsWebhookInput): string {
  const code = extractVerificationCode(input.content);
  const header = input.from
    ? `${resolveHeader(input.type, Boolean(code))} · <code>${escapeHtml(input.from)}</code>`
    : resolveHeader(input.type, Boolean(code));

  const lines: string[] = [header];
  if (code) {
    lines.push(`验证码：<code>${escapeHtml(code)}</code>`);
  }

  const body = input.content.length > MAX_CONTENT_LENGTH
    ? `${input.content.slice(0, MAX_CONTENT_LENGTH)}\n…（内容过长已截断）`
    : input.content;
  lines.push('', `<blockquote>${escapeHtml(body)}</blockquote>`);

  const footer: string[] = [];
  if (input.device) footer.push(escapeHtml(input.device));
  const formattedTime = formatTimestamp(input.timestamp);
  if (formattedTime) footer.push(escapeHtml(formattedTime));
  if (footer.length > 0) {
    lines.push(`<i>${footer.join(' · ')}</i>`);
  }

  return lines.join('\n');
}

export async function sendSmsToTelegram(bot: Telegraf, input: SmsWebhookInput): Promise<void> {
  const html = formatSmsTelegramHtml(input);
  await bot.telegram.sendMessage(config.tgChatId, html, {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
}
