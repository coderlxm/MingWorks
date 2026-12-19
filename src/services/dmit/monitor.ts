import { getDb } from '../../reminders/db.js';
import {
  feeds, readDing, readNews, readQixi, relatedRoutes,
  type Feed, type Plan, type Post, type Quote, type Route, type StockFeed,
} from './sources.js';

const minute = 60_000;
const ttl = { qixi: 10 * minute, ding: 15 * minute };
type Observation = Pick<Quote, 'time' | 'available'>;
export interface Item extends Plan {
  sources: Partial<Record<StockFeed, Observation>>;
  available?: boolean;
  pending?: 'new' | 'stock';
}
interface State {
  paused: boolean;
  disabled: Route[];
  muted: string[];
  items: Record<string, Item>;
  checked: Partial<Record<Feed, number>>;
  failed: Partial<Record<Feed, boolean>>;
  cursor?: number;
  downSince?: number;
  warned?: boolean;
  history: { time: number; text: string; route?: Route }[];
}

export type Notice =
  | { kind: 'stock' | 'new'; items: Item[] }
  | { kind: 'news'; post: Post }
  | { kind: 'down' };

function fresh(source: StockFeed, time: number) {
  const age = Date.now() - time;
  return age >= -minute && age <= ttl[source];
}

export function observations(item: Item) {
  return (['qixi', 'ding'] as const).flatMap(source => {
    const value = item.sources[source];
    return value && fresh(source, value.time) ? [{ source, ...value }] : [];
  });
}

export function current(item: Item) {
  const values = observations(item);
  return values.length ? values.some(v => v.available) : undefined;
}

export function createMonitor(send: (notice: Notice) => Promise<void>) {
  const db = getDb();
  db.exec('CREATE TABLE IF NOT EXISTS dmit_monitor (id INTEGER PRIMARY KEY, state TEXT NOT NULL)');
  const stored = db.prepare('SELECT state FROM dmit_monitor WHERE id = 1').get() as { state: string } | undefined;
  const state: State = stored ? JSON.parse(stored.state) : {
    paused: false, disabled: [], muted: [], items: {}, checked: {}, failed: {}, history: [],
  };
  const write = db.prepare('INSERT OR REPLACE INTO dmit_monitor (id, state) VALUES (1, ?)');
  const save = () => write.run(JSON.stringify(state));
  const enabled = (item: Item) => !state.paused && !state.disabled.includes(item.route) && !state.muted.includes(item.id);

  function stock(source: StockFeed, rows: Quote[]) {
    if (!rows.some(row => fresh(source, row.time))) throw new Error('没有有效期内的库存数据');
    const baseline = !state.checked[source];
    for (const { available, time, ...plan } of rows) {
      const newlyListed = !state.items[plan.id];
      const item: Item = state.items[plan.id] ??= { ...plan, sources: {} };
      if (!fresh(source, time) || (item.sources[source]?.time ?? 0) > time) continue;
      if (source === 'qixi' || !item.sources.qixi || !fresh('qixi', item.sources.qixi.time)) Object.assign(item, plan);
      item.sources[source] = { available, time };
      if (!baseline && newlyListed && !available && enabled(item)) item.pending = 'new';
    }
  }

  function record(text: string, route?: Route) {
    state.history.unshift({ time: Date.now(), text, ...(route ? { route } : {}) });
    state.history.length = Math.min(40, state.history.length);
  }

  async function notifyStock() {
    // Keep the last confirmed state across gaps. A stale or missing quote cannot re-arm an alert.
    for (const item of Object.values(state.items)) {
      const value = current(item);
      if (value === undefined) continue;
      if (value && !item.available) {
        item.pending = 'stock';
        record(`${item.name} · ${item.price}`, item.route);
      }
      if ((!value && item.pending === 'stock') || !enabled(item)) delete item.pending;
      item.available = value;
    }
    save();
    for (const kind of ['stock', 'new'] as const) {
      const pending = Object.values(state.items).filter(i => i.pending === kind && current(i) !== undefined);
      while (pending.length) {
        const items = pending.splice(0, 6).filter(enabled);
        if (!items.length) continue;
        await send({ kind, items });
        for (const item of items) delete item.pending;
        save();
      }
    }
  }

  async function news(posts: Post[]) {
    // Establish the cursor without replaying earlier channel messages on first launch.
    state.cursor ??= posts.at(-1)!.id;
    for (const post of posts) {
      if (post.id <= state.cursor) continue;
      const routes = relatedRoutes(post.text).filter(route => !state.disabled.includes(route));
      const alreadyReported = state.history.some(h => h.route && routes.includes(h.route) && Date.now() - h.time < 15 * minute);
      if (routes.length && !alreadyReported && !state.paused && Date.now() - post.time < 30 * minute) {
        await send({ kind: 'news', post });
        record(`公告 · ${post.text.slice(0, 65)}`);
      }
      state.cursor = post.id;
      save();
    }
  }

  async function poll(all: boolean) {
    async function receive<T>(key: Feed, read: () => Promise<T>, apply: (data: T) => void) {
      try {
        apply(await read());
        if (!state.checked[key] || state.failed[key]) console.log(`[DMIT] ${feeds[key]} 已接入`);
        state.checked[key] = Date.now();
        state.failed[key] = false;
      } catch (error) {
        if (!state.failed[key]) console.warn(`[DMIT] ${feeds[key]} 读取失败`, error instanceof Error ? error.message : error);
        state.failed[key] = true;
      }
    }
    let posts: Post[] = [];
    const initial = !state.checked.qixi && !state.checked.ding;
    await Promise.all([
      receive('qixi', readQixi, rows => stock('qixi', rows)),
      all && receive('ding', readDing, rows => stock('ding', rows)),
      all && receive('news', readNews, rows => { posts = rows; }),
    ]);
    if (initial) console.log('[DMIT] 有效库存套餐数', Object.values(state.items).filter(i => current(i) !== undefined).length);
    if (state.failed.qixi && state.failed.ding) {
      state.downSince ??= Date.now();
      if (!state.warned && !state.paused && Date.now() - state.downSince >= 10 * minute) {
        await send({ kind: 'down' });
        state.warned = true;
      }
    } else {
      delete state.downSince;
      delete state.warned;
    }
    await notifyStock();
    if (posts.length) await news(posts);
    save();
  }

  let running: Promise<void> | undefined;
  function refresh(all = true) {
    running ??= poll(all).finally(() => { running = undefined; });
    return running;
  }
  return { state, save, refresh };
}

export type Monitor = ReturnType<typeof createMonitor>;
