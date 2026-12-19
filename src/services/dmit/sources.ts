import { load } from 'cheerio';
import { bj } from '../../utils/time.js';

export const routes = {
  'HKG.Pro': '🇭🇰 香港 Pro',
  'TYO.Pro': '🇯🇵 东京 Pro',
  'LAX.Pro': '🇺🇸 洛杉矶 Pro',
  'LAX.EB': '🇺🇸 洛杉矶 EB',
};
export type Route = keyof typeof routes;
export const routeKeys = Object.keys(routes) as Route[];
export const feeds = { qixi: 'DMIT 中文网', ding: 'VPS叮', news: '活动公告' };
export type Feed = keyof typeof feeds;
export type StockFeed = Exclude<Feed, 'news'>;

export interface Plan {
  id: string;
  name: string;
  route: Route;
  price: string;
  spec: string;
}
export interface Quote extends Plan {
  time: number;
  available: boolean;
}
export interface Post {
  id: number;
  time: number;
  text: string;
}

async function read(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

function label(value: unknown, limit = 48) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
}

// Only extract the product number. Outgoing URLs are always built on www.dmit.io.
function product(name: string, link: string) {
  const url = URL.parse(link, 'https://www.dmit.io');
  const id = url?.searchParams.get('pid');
  if (!url || !['www.dmit.io', 'dmit.io'].includes(url.hostname) || !id || !/^\d{1,8}$/.test(id)) return;
  const match = /^(LAX|HKG|TYO)(?:[. -][A-Z]+\d+)?[. -](PRO|EB)[. -]/i.exec(name);
  if (!match) return;
  const route = routeKeys.find(key => key.toUpperCase() === `${match[1]}.${match[2]}`.toUpperCase());
  if (route) return { id, name, route };
}

function timestamp(value: string) {
  const now = bj();
  const partial = /^\d{2}-\d{2} /.test(value);
  const date = partial ? `${now.year()}-${value}` : value;
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(date)) return NaN;
  const time = Date.parse(date.replace(' ', 'T') + '+08:00');
  if (partial && time > now.valueOf() + 86400_000) {
    return Date.parse(`${now.year() - 1}-${value.replace(' ', 'T')}+08:00`);
  }
  return time;
}

export async function readQixi(): Promise<Quote[]> {
  const data = JSON.parse(await read('https://stock.qixi.me/api/state'));
  if (!data?.ok || !data.items) throw new Error('缺少库存列表');
  const rows: Quote[] = [];
  for (const item of Object.values<Record<string, unknown>>(data.items)) {
    const plan = product(label(item?.name), label(item?.buy_link, 512));
    if (!plan || typeof item.in_stock !== 'boolean') continue;
    const spec = [item.cpu, item.memory, item.disk, item.bandwidth].map(x => label(x, 32)).filter(Boolean).join(' / ');
    rows.push({ ...plan, price: label(item.price), spec, time: timestamp(label(item.last_checked)), available: item.in_stock });
  }
  return rows;
}

export async function readDing(): Promise<Quote[]> {
  const $ = load(await read('https://vpsding.com/dmit/'));
  const time = timestamp(/数据更新于\s*(\d{4}-\d\d-\d\d \d\d:\d\d)/.exec($('body').text())?.[1] ?? '');
  const rows: Quote[] = [];
  $('tr[data-st]').each((_, tr) => {
    const row = $(tr);
    const link = row.find('a.buy[data-m="dmit"]');
    const plan = product(label(link.attr('data-pn')), link.attr('href') ?? '');
    const status = row.attr('data-st');
    if (!plan || (status !== 'in' && status !== 'out')) return;
    rows.push({ ...plan, time, available: status === 'in', price: label(link.attr('data-pt')), spec: label(row.find('.spec').text(), 110) });
  });
  return rows;
}

export async function readNews(): Promise<Post[]> {
  const $ = load(await read('https://t.me/s/dmitnews'));
  const posts: Post[] = [];
  $('.tgme_widget_message[data-post]').each((_, el) => {
    const row = $(el);
    const id = Number(/^dmitnews\/(\d+)$/i.exec(row.attr('data-post') ?? '')?.[1]);
    const time = Date.parse(row.find('.tgme_widget_message_date time').attr('datetime') ?? '');
    const body = row.find('.js-message_text').first();
    body.find('br').replaceWith(' ');
    const text = label(body.text().replace(/https?:\/\/\S+/g, ''), 320);
    if (id && Number.isFinite(time)) posts.push({ id, time, text });
  });
  if (!posts.length) throw new Error('未识别到频道公告');
  return posts.sort((a, b) => a.id - b.id);
}

export function relatedRoutes(text: string): Route[] {
  if (!/补货|放货|上架|开售|促销|预售|特价|restock/i.test(text)
    || /售罄|卖完|不补货|暂停|取消|无货|售完|已结束|sold out/i.test(text)) return [];
  const locations = { LAX: /LAX|洛杉矶|美西/i, HKG: /HKG?|香港/i, TYO: /TYO|东京|日本/i };
  const hasLocation = Object.values(locations).some(pattern => pattern.test(text));
  const pro = /PRO\b|Premium|GIA/i.test(text);
  const eb = /\bEB\b|Eyeball/i.test(text);
  if (!pro && !eb && /Tier\s*1|\bT1\b|普通线路/i.test(text)) return [];
  return routeKeys.filter(route => {
    const region = route.slice(0, 3) as keyof typeof locations;
    return (!hasLocation || locations[region].test(text)) && (!pro && !eb || (route.endsWith('.EB') ? eb : pro));
  });
}
