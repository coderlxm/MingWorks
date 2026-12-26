import schedule from 'node-schedule';
import { Markup, TelegramError, type Telegraf } from 'telegraf';
import { isAuthorized } from '../../bot/auth.js';
import { config } from '../../config/index.js';
import { bjFormat } from '../../utils/time.js';
import { escapeHtml } from '../../utils/html.js';
import { feeds, routeKeys, routes, type Feed } from './sources.js';
import { createMonitor, current, observations, type Item, type Monitor, type Notice } from './monitor.js';

const time = (at: number) => bjFormat(new Date(at), 'MM-DD HH:mm');
const button = (text: string, data: string) => Markup.button.callback(text, 'dmit:' + data);
const buy = (item: Item) => Markup.button.url(`购买 · ${item.name}`, `https://www.dmit.io/cart.php?a=add&pid=${item.id}`);
const home = button('返回监控', 'home');
type Row = Array<ReturnType<typeof button> | ReturnType<typeof buy>>;

function card(lines: string[], rows: Row[]) {
  return {
    text: lines.join('\n'),
    options: { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true }, ...Markup.inlineKeyboard(rows) },
  };
}

function detail(item: Item) {
  const quotes = observations(item);
  const positive = quotes.filter(x => x.available);
  const sources = positive.map(x => feeds[x.source]).join('、');
  const updated = Math.max(...positive.map(x => x.time));
  return [
    `<b>${escapeHtml(item.name)}</b>  ${escapeHtml(item.price)}`,
    escapeHtml(item.spec),
    positive.length ? `${sources} 显示有货 · ${time(updated)}${quotes.length > positive.length ? ' · 来源有分歧' : ''}` : '',
  ].filter(Boolean).join('\n');
}

function noticeCard(notice: Notice) {
  if (notice.kind === 'down') return card([
    '⚠️ <b>DMIT 库存暂时不可用</b>', '两个库存源连续 10 分钟没有有效数据。监控仍在运行，数据恢复后自动继续提醒。',
  ], [[home]]);
  if (notice.kind === 'news') return card([
    '📢 <b>DMIT 活动公告</b> · 库存待确认', '', escapeHtml(notice.post.text),
  ], [[Markup.button.url('查看频道原文', `https://t.me/dmitnews/${notice.post.id}`), home]]);
  const hot = notice.items.some(i => /年/.test(i.price));
  const title = notice.kind === 'new' ? '🆕 新收录套餐 · 暂无库存' : hot ? '🔥 年付套餐有货' : '🔔 发现可购套餐';
  const rows: Row[] = notice.items.map(i => [
    ...(notice.kind === 'stock' ? [buy(i)] : []), button(`忽略${notice.kind === 'new' ? ' ' + i.name : ''}`, 'mute:' + i.id),
  ]);
  rows.push([home]);
  return card([`<b>DMIT · ${title}</b>`, '', notice.items.map(detail).join('\n\n'), '', '北京时间 · 库存与价格以官网结算页为准'], rows);
}

function panel({ state }: Monitor, page: string) {
  const items = Object.values(state.items);
  const header = '<b>DMIT 补货监控</b>';
  if (page === 'settings') {
    const rows: Row[] = routeKeys.map(key => [
      button(`${state.disabled.includes(key) ? '关闭' : '开启'} · ${routes[key]}`, 'route:' + key),
    ]);
    rows.push([button(`已忽略 ${state.muted.length} 款`, 'muted:0'), home]);
    return card([header, '', '点击线路切换提醒。关闭后仍会记录库存。'], rows);
  }
  if (page === 'history') {
    const recent = state.history.slice(0, 12).map(entry => `${time(entry.time)}  ${escapeHtml(entry.text)}`);
    return card(['<b>DMIT · 近期有货记录与公告</b>', '', ...(recent.length ? recent : ['监控开始后还没有记录。'])], [[home]]);
  }
  const index = Number(page.split(':')[1]) || 0;
  const muted = page.startsWith('muted:');
  const list = items.filter(item => muted ? state.muted.includes(item.id) : current(item) && !state.disabled.includes(item.route) && !state.muted.includes(item.id));
  const offset = Math.max(0, Math.min(index, Math.ceil(list.length / 5) - 1)) * 5;
  const visible = list.slice(offset, offset + 5);
  const rows: Row[] = visible.map(i => muted
    ? [button('恢复 · ' + i.name, 'restore:' + i.id)]
    : [buy(i), button('忽略', 'mute:' + i.id)]);
  const section = muted ? 'muted' : 'stock';
  const nav = [
    ...(offset ? [button('上一页', section + ':' + (offset / 5 - 1))] : []),
    ...(offset + 5 < list.length ? [button('下一页', section + ':' + (offset / 5 + 1))] : []),
  ];
  if (nav.length) rows.push(nav);
  if (muted) {
    rows.push([button('返回设置', 'settings')]);
    return card([header, '', list.length ? '点击套餐恢复提醒。' : '没有忽略的套餐。'], rows);
  }
  const lines = [header + (state.paused ? ' · 已暂停提醒' : ' · 运行中'), ''];
  for (const key of routeKeys) {
    const plans = items.filter(i => i.route === key && !state.muted.includes(i.id));
    const known = plans.filter(i => current(i) !== undefined);
    const count = known.filter(current).length;
    const summary = known.length ? `${count} 款有货 / ${known.length} 款已更新` : '暂无有效数据';
    lines.push(`${routes[key]}\u3000${state.disabled.includes(key) ? '已关闭提醒' : summary}`);
  }
  if (visible.length) lines.push('', ...visible.map(detail));
  lines.push('', '最近成功读取 · 北京时间');
  for (const source of Object.keys(feeds) as Feed[]) {
    const at = state.checked[source];
    lines.push(`${feeds[source]}\u3000${at ? time(at) : '暂无'}${state.failed[source] ? ' · 读取异常' : ''}`);
  }
  rows.push([button('刷新库存', 'refresh'), button('补货历史', 'history')],
    [button('监控设置', 'settings'), state.paused ? button('恢复提醒', 'resume') : button('暂停提醒', 'pause')]);
  return card(lines, rows);
}

function toggle<T>(list: T[], value: T) {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value];
}

export function registerDmit(bot: Telegraf) {
  const monitor = createMonitor(async notice => {
    const { text, options } = noticeCard(notice);
    await bot.telegram.sendMessage(config.tgChatId, text, options);
  });
  const { state } = monitor;
  bot.command('dmit', async ctx => {
    if (!isAuthorized(ctx)) return;
    const { text, options } = panel(monitor, 'home');
    try {
      await ctx.reply(text, options);
    } catch (error) {
      console.error('[DMIT] 发送面板失败', error instanceof Error ? error.message : error);
    }
  });
  bot.action(/^dmit:(.+)$/, async ctx => {
    if (!isAuthorized(ctx)) return;
    const action = ctx.match[1]!;
    const [op, arg = ''] = action.split(':');
    let page = action;
    let feedback = '';
    if (op === 'route') {
      const route = routeKeys.find(key => key === arg);
      if (route) state.disabled = toggle(state.disabled, route);
      page = 'settings';
    } else if ((op === 'mute' || op === 'restore') && /^\d+$/.test(arg) && state.items[arg]) {
      state.muted = state.muted.filter(id => id !== arg);
      if (op === 'mute') state.muted.push(arg);
      feedback = op === 'mute' ? '已忽略，可在监控设置恢复' : '已恢复提醒';
      page = op === 'mute' ? 'home' : 'muted:0';
    } else if (op === 'pause' || op === 'resume') {
      state.paused = op === 'pause';
    }
    monitor.save();
    try {
      await ctx.answerCbQuery(op === 'refresh' ? '正在更新库存' : feedback || undefined);
      if (op === 'refresh') await monitor.refresh();
      const { text, options } = panel(monitor, page);
      await ctx.editMessageText(text, options);
    } catch (error) {
      if (error instanceof TelegramError && error.description.includes('message is not modified')) return;
      console.error('[DMIT] 面板操作失败', error instanceof Error ? error.message : error);
    }
  });

  return () => {
    const run = (all: boolean) => monitor.refresh(all).catch(error => {
      console.error('[DMIT] 监控任务失败', error instanceof Error ? error.message : error);
    });
    void run(true);
    schedule.scheduleJob('17 * * * * *', date => run(date.getMinutes() % 2 === 0));
  };
}
