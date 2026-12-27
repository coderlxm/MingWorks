import { createHmac, randomBytes } from 'node:crypto';
import { Markup, TelegramError, type Telegraf } from 'telegraf';
import { z } from 'zod';
import { config } from '../config/index.js';
import { getDb } from '../reminders/db.js';
import { escapeHtml } from '../utils/html.js';
import { bjFormat } from '../utils/time.js';

const summary = z.object({ id: z.int().positive(), revision: z.string().regex(/^[a-f0-9]{64}$/) });
const listing = z.object({ orders: z.array(summary).max(100) });
const detail = z.object({
  order: summary.extend({
    number: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), amount: z.int(), created: z.int(), paid: z.int(),
    email: z.string(), plan: z.string(), type: z.string(), period: z.string(), method: z.string(),
    status: z.int(), eligible: z.boolean(), deadline: z.int().positive(),
  }).nullable(),
  result: z.enum(['missing', 'view', 'stale', 'failed', 'accepted']),
  challenge: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  expires: z.int().positive().optional(),
});
type Detail = z.infer<typeof detail>;
type Order = NonNullable<Detail['order']>;
type Card = { id: number; message: number; revision: string; token: string; expires: number; closed: number };
const now = () => Math.floor(Date.now() / 1000);
const stamp = (unix: number) => bjFormat(new Date(unix * 1000), 'MM-DD HH:mm');
const amount = (o: Order) => '¥' + (o.amount / 100).toFixed(2);
const closed = (o: Order) => o.status !== 0 && o.status !== 1;

function render(o: Order, confirming: boolean, error: string) {
  const isTrafficReset = o.type === '流量重置';
  const planDetails = isTrafficReset ? [o.plan, o.type] : [o.plan, o.period, o.type];
  const method = o.method === 'none' ? '尚未选择' : o.method === 'WechatManual' ? '微信支付' : '其他通道';
  const status: Record<number, string> = {
    0: o.eligible ? '🟠 待支付 · 请先核对微信到账' : o.deadline <= now() ? '⚪ 已超时 · 等待系统取消'
      : o.method === 'none' ? '🟠 等待选择支付方式' : '⚪ 当前不能人工确认',
    1: '⏳ 已收款 · 开通中', 2: '⚪ 已取消',
    3: isTrafficReset ? '✅ 已完成 · 流量已重置' : '✅ 已完成 · 订阅已开通',
    4: '⚪ 已折抵',
  };
  return [
    '<b>☁️ 小明云加速 · ' + (confirming ? '确认收款' : o.status === 0 ? '新订单' : '订单进度') + '</b>',
    '',
    (o.paid ? '实付' : '应付') + '金额　<b>' + amount(o) + '</b>',
    '用户邮箱　' + escapeHtml(o.email),
    '订阅套餐　' + planDetails.map(escapeHtml).join(' · '),
    '支付方式　' + method,
    '下单时间　' + stamp(o.created),
    ...(o.status === 0 ? ['收款截止　' + bjFormat(new Date(o.deadline * 1000), 'MM-DD HH:mm:ss') + '（北京时间）'] : []),
    ...(o.paid ? ['收款时间　' + stamp(o.paid)] : []),
    '订单号　<code>' + escapeHtml(o.number) + '</code>',
    '',
    confirming ? '<b>确认微信已收到 ' + amount(o) + '？</b>\n确认后会立即处理这笔订单。' : status[o.status] ?? '请在后台核对状态',
    ...(error ? [error] : []),
  ].join('\n');
}

function report(error: unknown) {
  // Never log a callback payload, message text, signed headers or a Telegram URL.
  const reason = error instanceof TelegramError ? 'Telegram ' + error.code :
    error instanceof Error && error.message.startsWith('Xboard HTTP ') ? error.message :
    error instanceof Error ? error.name : 'unknown';
  console.error('[xboard] order sync failed:', reason);
}

export function registerXboardOrders(bot: Telegraf, shutdown: AbortSignal) {
  const key = process.env.XMY_ORDER_KEY;
  if (!key) return;
  const owner = config.tgChatId;
  if (!/^[1-9]\d+$/.test(owner) || !/^[a-f0-9]{64}$/.test(key)) {
    throw new Error('Invalid Xboard owner configuration');
  }
  const db = getDb();
  // No customer information in the local message index.
  db.exec(`CREATE TABLE IF NOT EXISTS xboard_order_cards (
    id INTEGER PRIMARY KEY, message INTEGER NOT NULL, revision TEXT NOT NULL,
    token TEXT NOT NULL, expires INTEGER NOT NULL, closed INTEGER NOT NULL
  )`);
  const lookup = db.prepare<[number], Card>('SELECT * FROM xboard_order_cards WHERE id=?');
  const active = db.prepare<[], Card>('SELECT * FROM xboard_order_cards WHERE closed=0');
  const persist = db.prepare(`INSERT OR REPLACE INTO xboard_order_cards
    (id, message, revision, token, expires, closed) VALUES (?, ?, ?, ?, ?, ?)`);
  const busy = new Set<number>();

  async function request(body: Record<string, string | number>): Promise<unknown> {
    const raw = JSON.stringify({ owner, ...body });
    const time = String(now());
    const nonce = randomBytes(16).toString('hex');
    const signature = createHmac('sha256', key!).update(['xmy-owner-orders-v1', time, nonce, raw].join('\n')).digest('hex');
    const response = await fetch('https://pro.xmcloud.buzz/api/wechat-manual/owner-orders', {
      method: 'POST', body: raw, redirect: 'error',
      signal: AbortSignal.any([shutdown, AbortSignal.timeout(9000)]),
      headers: { 'content-type': 'application/json', 'x-xmy-time': time, 'x-xmy-nonce': nonce, 'x-xmy-signature': signature },
    });
    if (!response.ok) throw new Error('Xboard HTTP ' + response.status);
    return response.json();
  }

  async function refresh(id: number, op: 'view' | 'prepare' | 'confirm', card?: Card, background = false) {
    const result = detail.parse(await request({
      op, id, message: card?.message ?? 0, revision: card?.revision ?? '',
      challenge: op === 'confirm' ? card!.token : '',
    }));
    const o = result.order;
    if (!o) {
      if (card) {
        await bot.telegram.editMessageText(owner, card.message, undefined, '☁️ 小明云加速 · 订单已失效');
        persist.run(id, card.message, '', '', 0, 1);
      }
      return;
    }
    if (o.id !== id) throw new Error('Unexpected order');
    if (!card && (closed(o) || o.amount <= 0)) return;
    if (background && o.revision === card?.revision && (!card.expires || card.expires > now())) return;
    const confirming = op === 'prepare' && o.eligible && !!result.challenge && (result.expires ?? 0) > now();
    const token = confirming ? result.challenge! : randomBytes(12).toString('hex');
    const button = (label: string, action: string) => Markup.button.callback(label, 'xbo:' + action + ':' + id + ':' + token);
    const buttons = confirming
      ? [button('确认到账并开通', 'pay'), button('返回', 'view')]
      : [...(o.eligible ? [button('标记已支付', 'ask')] : []), button('刷新状态', 'view')];
    const warning = result.result === 'failed' ? '操作失败，请到后台核对。' :
      (result.result === 'stale' || (op === 'prepare' && !confirming)) && !closed(o) ? '确认已失效，请重新核对。' : '';
    const text = render(o, confirming, warning);
    const options = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true }, ...Markup.inlineKeyboard(closed(o) ? [] : [buttons]) };
    let message = card?.message;
    if (message) {
      try {
        await bot.telegram.editMessageText(owner, message, undefined, text, options);
      } catch (err) {
        if (!(err instanceof TelegramError && err.code === 400)) throw err;
        if (closed(o) && err.description.includes('message is not modified')) {
          persist.run(id, message, o.revision, '', 0, 1);
          return;
        }
        if (!err.description.includes('message to edit not found')) throw err;
        // Respect a manually deleted notification.
        persist.run(id, message, '', '', 0, 1);
        return;
      }
    } else {
      const sent = await bot.telegram.sendMessage(owner, text, { ...options, protect_content: true });
      message = sent.message_id;
    }
    persist.run(id, message, o.revision, token, confirming ? result.expires! : 0, Number(closed(o)));
  }

  bot.action(/^xbo:(ask|pay|view):(\d{1,16}):([a-f0-9]{24})$/, async ctx => {
    const id = Number(ctx.match[2]);
    const action = ctx.match[1];
    if (ctx.chat?.type !== 'private' || String(ctx.chat.id) !== owner || String(ctx.from.id) !== owner) {
      await ctx.answerCbQuery('无权操作').catch(report);
      return;
    }
    const card = lookup.get(id);
    if (!card || card.closed || card.message !== ctx.callbackQuery.message?.message_id ||
      card.token !== ctx.match[3] || (action === 'pay' && !card.expires) || (action === 'ask' && card.expires)) {
      await ctx.answerCbQuery('按钮已失效，请查看最新消息。').catch(report);
      return;
    }
    if (busy.has(id)) {
      await ctx.answerCbQuery('正在更新，请稍候。').catch(report);
      return;
    }
    busy.add(id);
    try {
      const expired = action === 'pay' && card.expires <= now();
      await ctx.answerCbQuery(expired ? '确认已过期，请重新核对。' : undefined).catch(report);
      const op = action === 'ask' ? 'prepare' : action === 'pay' && !expired ? 'confirm' : 'view';
      // Consume the button locally before sending. Never retry a payment on a network error.
      if (op === 'confirm') persist.run(id, card.message, '', '', 0, 0);
      await refresh(id, op, card);
    } catch (err) {
      report(err);
      await ctx.reply('订单状态暂时无法核实，请先在后台核对，勿重复确认。', { reply_parameters: { message_id: card.message } }).catch(report);
    } finally {
      busy.delete(id);
    }
  });

  async function sync() {
    const seen = new Map<number, string>();
    let after = 0;
    for (;;) {
      const { orders } = listing.parse(await request({ op: 'list', after }));
      for (const order of orders) {
        if (order.id <= after) throw new Error('Invalid order sequence');
        seen.set(order.id, order.revision);
        after = order.id;
      }
      if (orders.length < 100) break;
    }
    // A missing active order may have been cancelled or opened by the admin panel.
    for (const card of active.all()) if (!seen.has(card.id)) seen.set(card.id, '');
    for (const [id, revision] of seen) {
      if (busy.has(id) || shutdown.aborted) continue;
      const card = lookup.get(id);
      if (card?.closed || (revision && card?.revision === revision && (!card.expires || card.expires > now()))) continue;
      busy.add(id);
      try {
        await refresh(id, 'view', card, true);
      } catch (err) {
        report(err);
      } finally {
        busy.delete(id);
      }
    }
  }

  return function start() {
    let running = false;
    let connected = false;
    async function tick() {
      if (running || shutdown.aborted) return;
      running = true;
      try {
        await sync();
        if (!connected) console.log('[xboard] order sync connected');
        connected = true;
      } catch (err) {
        connected = false;
        if (!shutdown.aborted) report(err);
      } finally {
        running = false;
      }
    }
    const timer = setInterval(() => void tick(), 10_000);
    shutdown.addEventListener('abort', () => clearInterval(timer), { once: true });
    void tick();
  };
}
