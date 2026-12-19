import dotenv from 'dotenv';
dotenv.config();

const javbusBaseUrl = (process.env.JAVBUS_BASE_URL ?? 'https://www.javbus.com').trim().replace(/\/+$/, '');
let parsedJavbusUrl: URL;
try {
  parsedJavbusUrl = new URL(javbusBaseUrl);
} catch {
  throw new Error('JAVBUS_BASE_URL must be a valid HTTP or HTTPS URL.');
}
if (!['http:', 'https:'].includes(parsedJavbusUrl.protocol) || !/^https?:\/\//i.test(javbusBaseUrl)) {
  throw new Error('JAVBUS_BASE_URL must start with http:// or https://.');
}
if (/[?#]/.test(parsedJavbusUrl.href)) {
  throw new Error('JAVBUS_BASE_URL must not contain a query or fragment.');
}

export const config = {
  javbusBaseUrl,
  tgToken: process.env.TG_TOKEN || '',
  tgChatId: process.env.TG_CHAT_ID || '',
  qweatherApiKey: process.env.QWEATHER_API_KEY || '',
  qweatherCityId: process.env.QWEATHER_CITY_ID || '', // 默认为北京: 101010100
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  startggApiToken: process.env.STARTGG_API_TOKEN || '',
  journalApiBaseUrl: process.env.JOURNAL_API_BASE_URL || '',
  journalIngestToken: process.env.JOURNAL_INGEST_TOKEN || '',
  journalPublicBaseUrl: process.env.JOURNAL_PUBLIC_BASE_URL || '',
  videoDownloadMacSshHost: process.env.VIDEO_DOWNLOAD_MAC_SSH_HOST || '',
  videoDownloadMacSshPort: Number(process.env.VIDEO_DOWNLOAD_MAC_SSH_PORT || '22'),
  videoDownloadMacSshUser: process.env.VIDEO_DOWNLOAD_MAC_SSH_USER || '',
  videoDownloadMacSshKeyPath: process.env.VIDEO_DOWNLOAD_MAC_SSH_KEY_PATH || '',
};
