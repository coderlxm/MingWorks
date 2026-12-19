import { load } from 'cheerio';
import type { AvTargetType } from './avTargets.js';

// Shared by the parser and HTTP client without importing the client into the parser.
export class JavbusSourceError extends Error {
  constructor(readonly errorType: string, message: string) {
    super(message);
    this.name = 'JavbusSourceError';
  }
}

export interface Magnet {
  name: string;
  link: string;
  size: string;
  shareDate: string;
  isHd: boolean;
  hasSubtitle: boolean;
}

export interface AvMetadata {
  code: string | null;
  releaseDate: string | null;
  length: string | null;
  director: string | null;
  maker: string | null;
  publisher: string | null;
  series: string | null;
  genres: string[];
}

export interface JavbusListItem {
  code: string;
  title: string;
  releaseDate: string | null;
  link: string;
}

export interface JavbusListPage {
  targetName: string;
  items: JavbusListItem[];
}

export interface JavbusAjaxParams {
  gid: string;
  uc: string;
  img: string;
}

export interface JavbusMovieDetail {
  coverUrl: string | null;
  metadata: AvMetadata;
  sampleImages: string[];
  ajaxParams: JavbusAjaxParams | null;
}

function httpUrl(raw: string | undefined, base: string): string | null {
  const value = raw?.trim();
  if (!value || value.startsWith('#') || !URL.canParse(value, base)) return null;
  const url = new URL(value, base);
  return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
}

const targetSuffix: Record<AvTargetType, RegExp> = {
  star: /\s*-\s*女[優优]\s*-\s*影片$/u,
  series: /\s*-\s*系列\s*-\s*影片$/u,
  label: /\s*-\s*[發发]行商\s*-\s*影片$/u,
  studio: /\s*-\s*[製制]作商\s*-\s*影片$/u,
};

function parseReleaseDate(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8));
  const utc = new Date(Date.UTC(year, month - 1, day));
  return utc.toISOString().slice(0, 10) === date ? date : null;
}

export function parseJavbusListPage(html: string, baseUrl: string, targetType: AvTargetType): JavbusListPage {
  const $ = load(html);
  const title = $('title').first().text().trim().replace(/\s*-\s*JavBus$/i, '').trim();
  const suffix = targetSuffix[targetType];
  const targetName = title.replace(suffix, '').trim();
  if (!suffix.test(title) || !targetName) {
    throw new JavbusSourceError('ParseError', '无法识别 JavBus 目标标题');
  }

  const items: JavbusListItem[] = [];
  const seen = new Set<string>();
  const boxes = $('.movie-box');
  boxes.each((_, element) => {
    const box = $(element);
    const dates = box.find('date');
    const code = dates.first().text().trim();
    const link = httpUrl(box.attr('href'), baseUrl);
    if (!code || !link || seen.has(code)) return;
    seen.add(code);
    const date = dates.eq(1).text().trim();
    items.push({
      code,
      title: box.find('img[title]').first().attr('title')?.trim() ?? '',
      releaseDate: parseReleaseDate(date),
      link,
    });
  });
  if (!items.length && (boxes.length || !$('#waterfall').length)) {
    throw new JavbusSourceError('ParseError', '无法识别 JavBus 作品列表');
  }
  return { targetName, items };
}

function parseAjaxParams(script: string): JavbusAjaxParams | null {
  if (!/\bvar\s+(?:gid|uc|img)\b/.test(script)) return null;
  const values: Partial<JavbusAjaxParams> = {};
  const assignment = /\bvar\s+(gid|uc|img)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\d+)\b)/g;
  for (const match of script.matchAll(assignment)) {
    const key = match[1] as keyof JavbusAjaxParams;
    values[key] = (match[2] ?? match[3] ?? match[4] ?? '').trim();
  }
  const { gid, uc, img } = values;
  if (!gid || !uc || !img) {
    throw new JavbusSourceError('ParseError', 'JavBus 磁力参数不完整');
  }
  return { gid, uc, img };
}

export function parseJavbusDetailPage(html: string, movieUrl: string): JavbusMovieDetail {
  const $ = load(html);
  const coverUrl = httpUrl($('a.bigImage[href]').attr('href'), movieUrl)
    ?? httpUrl($('a.bigImage img[src]').attr('src'), movieUrl);
  const info = $('.info');
  const script = $('script').map((_, node) => $(node).text()).get().join('\n');
  const ajaxParams = parseAjaxParams(script);
  if (!info.length && !coverUrl && !ajaxParams && !$('a.sample-box').length) {
    throw new JavbusSourceError('ParseError', '无法识别 JavBus 详情页');
  }

  const fields = new Map<string, string>();
  info.find('p').each((_, node) => {
    const [, key, value] = $(node).text().trim().match(/^([^:：]+)[:：]\s*([\s\S]+)$/) ?? [];
    if (key && value?.trim()) fields.set(key.trim(), value.trim());
  });
  const metadata: AvMetadata = {
    code: fields.get('識別碼') ?? null,
    releaseDate: fields.get('發行日期') ?? null,
    length: fields.get('長度') ?? null,
    director: fields.get('導演') ?? null,
    maker: fields.get('製作商') ?? null,
    publisher: fields.get('發行商') ?? null,
    series: fields.get('系列') ?? null,
    genres: info.find('a[href*="/genre/"]').map((_, node) => $(node).text().trim()).get().filter(Boolean),
  };

  if (!metadata.code) {
    throw new JavbusSourceError('ParseError', '无法识别 JavBus 详情页');
  }

  const samples = new Set<string>();
  const sampleBoxes = $('#sample-waterfall a.sample-box');
  (sampleBoxes.length ? sampleBoxes : $('a.sample-box')).each((_, node) => {
    const box = $(node);
    const image = httpUrl(box.attr('href'), movieUrl)
      ?? httpUrl(box.find('img[src]').attr('src'), movieUrl);
    if (image) samples.add(image);
  });
  return { coverUrl, metadata, sampleImages: [...samples], ajaxParams };
}

export function parseJavbusMagnetsHtml(html: string): Magnet[] {
  if (/<!doctype|<html\b|<title\b/i.test(html)) {
    throw new JavbusSourceError('ParseError', '无法识别 JavBus 磁力响应');
  }
  const $ = load('<table>' + html + '</table>');
  const magnets: Magnet[] = [];
  $('tr').each((_, row) => {
    const main = $(row).find('a[href^="magnet:?"]').first();
    const link = main.attr('href')?.trim();
    if (!link) return;
    const cell = main.closest('td');
    const title = main.clone();
    const nestedBadges = title.find('.btn, .badge, .label, button').remove().text();
    const name = title.text().trim();
    const siblings = cell.clone();
    siblings.find('a[href^="magnet:?"]').first().remove();
    const badges = `${nestedBadges} ${siblings.text()}`;
    const subtitleBadge = /字幕|中字/.test(badges);
    const subtitleName = !/[无無]字幕/.test(name) && /字幕|中字|-C\b|\bCN\b|\bSUB\b/i.test(name);
    const columns = cell.nextAll('td');
    magnets.push({
      name,
      link,
      size: columns.eq(0).text().trim(),
      shareDate: columns.eq(1).text().trim(),
      isHd: /高清/.test(badges) || /HD|1080P|4K/i.test(name),
      hasSubtitle: !/[无無]字幕/.test(badges) && (subtitleBadge || subtitleName),
    });
  });
  return magnets;
}

function parseSizeToGB(size: string): number {
  const match = size.trim().match(/^([\d.]+)\s*(GB|MB|TB)/i);
  if (!match || !match[1] || !match[2]) return 0;
  const value = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  if (unit === 'TB') return value * 1024;
  if (unit === 'GB') return value;
  if (unit === 'MB') return value / 1024;
  return 0;
}

export function pickBestMagnet(magnets: Magnet[]): Magnet | null {
  const ranked = magnets.map((magnet) => {
    const size = parseSizeToGB(magnet.size);
    return { magnet, size, preferred: size >= 4 && size <= 10 };
  });
  ranked.sort((a, b) =>
    Number(b.magnet.hasSubtitle) - Number(a.magnet.hasSubtitle)
    || Number(b.preferred) - Number(a.preferred)
    || b.size - a.size
  );
  return ranked[0]?.magnet ?? null;
}
