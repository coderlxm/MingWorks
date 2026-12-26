import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import schedule from 'node-schedule';
import { TelegramError } from 'telegraf';
import type { Opts, Telegram } from 'telegraf/types';
import { startStartggDashboardApi } from './services/startgg/dashboardApi.js';
import { startReminderDashboardApi } from './reminders/dashboardApi.js';
import { registerXboardOrders } from './bot/xboardOrders.js';
import { createBot } from './bot/createBot.js';
import { registerInteractiveHandlers } from './bot/interactive.js';
import { config } from './config/index.js';
import { registerJournalBotHandlers } from './journal-bot/index.js';
import { getDb } from './reminders/db.js';
import { schedulePendingReminders, schedulePendingRecurringRules } from './reminders/scheduler.js';
import { registerFixedJobs, restoreStartggPolling, updateStartggFastWatch } from './scheduled/jobs.js';
import { closeExpiredWorkCheckin } from './services/life/workCheckinReminder.js';

const transientCodes = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH',
]);

function isTransient(error: unknown): boolean {
  if (error instanceof TelegramError) {
    return error.code === 429 || (Number.isInteger(error.code) && error.code >= 500 && error.code < 600);
  }
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    && transientCodes.has(error.code);
}

function validateStartupResult(method: string, result: unknown) {
  if (method === 'deleteWebhook') {
    if (result !== true) throw new Error('Invalid deleteWebhook response');
    return;
  }
  if (!result || typeof result !== 'object'
    || !('is_bot' in result) || result.is_bot !== true
    || !('id' in result) || typeof result.id !== 'number' || !Number.isSafeInteger(result.id) || result.id <= 0
    || !('username' in result) || typeof result.username !== 'string' || !result.username.trim()) {
    throw new Error('Invalid getMe response');
  }
}

async function startupRequest<T>(
  method: string,
  request: (signal: AbortSignal) => Promise<T>,
  startup: AbortSignal,
  deadline: number,
): Promise<T> {
  const delays = [2000, 5000];
  for (let attempt = 0; ; attempt++) {
    startup.throwIfAborted();
    const timeout = AbortSignal.timeout(10_000);
    try {
      const result = await request(AbortSignal.any([startup, timeout]));
      validateStartupResult(method, result);
      return result;
    } catch (error) {
      startup.throwIfAborted();
      if (error instanceof Error && error.name === 'FetchError' && 'type' in error && error.type === 'invalid-json') {
        throw new Error(`Invalid ${method} JSON`, { cause: error });
      }
      const interval = delays[attempt];
      const timedOut = timeout.aborted && error instanceof Error && error.name === 'AbortError';
      if (interval === undefined || (!timedOut && !isTransient(error))) throw error;
      let wait = interval;
      if (error instanceof TelegramError && error.code === 429) {
        const seconds = error.parameters?.retry_after;
        if (seconds !== undefined) {
          if (!Number.isSafeInteger(seconds) || seconds < 0) throw error;
          wait = Math.max(interval, seconds * 1000);
        }
      }
      if (Date.now() + wait >= deadline) throw error;
      console.warn(`${method} failed, retrying in ${wait}ms`, error);
      await delay(wait, undefined, { signal: startup });
    }
  }
}

async function main() {
  if (!config.tgChatId.trim()) throw new Error('TG_CHAT_ID is not set.');
  if (!config.journalApiBaseUrl || !config.journalIngestToken || !config.journalPublicBaseUrl) {
    throw new Error('Journal bot configuration is incomplete.');
  }
  const bot = createBot();
  const shutdown = new AbortController();
  const startOrders = registerXboardOrders(bot, shutdown.signal);
  registerJournalBotHandlers(bot, {
    apiBaseUrl: config.journalApiBaseUrl,
    ingestToken: config.journalIngestToken,
    publicBaseUrl: config.journalPublicBaseUrl,
    allowedChatId: config.tgChatId,
    database: getDb(),
  });
  const startDmit = registerInteractiveHandlers(bot);
  schedulePendingReminders(bot);
  schedulePendingRecurringRules(bot);
  registerFixedJobs(bot);
  restoreStartggPolling(bot);
  const interrupted = Promise.withResolvers<never>();
  let polling = false;
  let ready = false;
  let jobsStopped: Promise<void> | undefined;
  function stop(signal: NodeJS.Signals) {
    if (shutdown.signal.aborted) return;
    shutdown.abort();
    if (polling) bot.stop(signal);
    // Bound polling backoff and the final syncUpdateOffset after READY.
    if (ready) setTimeout(() => interrupted.reject(shutdown.signal.reason), 5000);
    else interrupted.reject(shutdown.signal.reason);
    updateStartggFastWatch(bot, []);
    jobsStopped = schedule.gracefulShutdown();
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  // Leave time for systemd to receive READY before TimeoutStartSec=90.
  const budget = Math.max(0, 85_000 - Math.floor(process.uptime() * 1000));
  const deadline = Date.now() + budget;
  const startupTimeout = AbortSignal.timeout(budget);
  const startup = AbortSignal.any([shutdown.signal, startupTimeout]);
  const interrupt = () => interrupted.reject(startupTimeout.reason);
  startupTimeout.addEventListener('abort', interrupt, { once: true });
  const callApi = bot.telegram.callApi.bind(bot.telegram);
  type CallOptions = Parameters<typeof callApi>[2];
  const launch = async () => {
    await startStartggDashboardApi(bot);
    startup.throwIfAborted();
    await closeExpiredWorkCheckin(bot);
    startup.throwIfAborted();
    await startReminderDashboardApi(bot);
    startup.throwIfAborted();

    bot.telegram.callApi = async <M extends keyof Telegram>(
      method: M, payload: Opts<M>, options?: CallOptions,
    ): Promise<ReturnType<Telegram[M]>> => {
      if (!polling && (method === 'getMe' || method === 'deleteWebhook')) {
        // Telegraf types its signal against the abort-controller shim.
        return startupRequest(method, signal => callApi(method, payload, { signal } as CallOptions), startup, deadline);
      }
      // Telegraf also calls getUpdates with limit: 1 to sync the offset on exit.
      if (method !== 'getUpdates' || ('limit' in payload && payload.limit === 1)) {
        return callApi(method, payload, options);
      }
      polling = true;
      const firstPoll = { ...payload, timeout: 1 };
      const updates = await callApi(method, firstPoll, options).catch(error => {
        // Polling retries every FetchError, including malformed JSON.
        if (error.name === 'FetchError' && error.type === 'invalid-json') {
          throw new Error('Invalid getUpdates JSON');
        }
        throw error;
      });
      const response: unknown = updates;
      if (!Array.isArray(response) || response.some(item => !Number.isSafeInteger(item?.update_id))) {
        throw new Error('Invalid getUpdates response');
      }
      startup.throwIfAborted();
      if (process.env.NOTIFY_SOCKET) {
        execFileSync('/usr/bin/systemd-notify', ['--ready'], { stdio: 'inherit', timeout: 5000 });
      }
      startupTimeout.removeEventListener('abort', interrupt);
      ready = true;
      bot.telegram.callApi = callApi;
      startDmit();
      startOrders?.();
      console.log('Bot started. Long polling for updates...');
      return updates;
    };
    await bot.launch({
      allowedUpdates: ['message', 'callback_query'],
      dropPendingUpdates: false,
    });
  };

  try {
    // Telegraf's internal polling backoff cannot be cancelled by bot.stop().
    await Promise.race([launch(), interrupted.promise]);
    if (!shutdown.signal.aborted) throw new Error('Bot polling ended unexpectedly');
  } catch (error) {
    if (error !== shutdown.signal.reason || !shutdown.signal.aborted) throw error;
  }
  await jobsStopped;
  process.exit(0);
}

main().catch(error => {
  console.error('Resident bot encountered an error:', error);
  process.exit(1);
});
