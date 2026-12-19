import axios from 'axios';
import { config } from '../../config/index.js';
import { buildAvTargetUrl, type AvTargetType } from './avTargets.js';
import {
  JavbusSourceError,
  parseJavbusDetailPage,
  parseJavbusListPage,
  parseJavbusMagnetsHtml,
  type JavbusAjaxParams,
  type JavbusListPage,
  type JavbusMovieDetail,
  type Magnet,
} from './avContentParser.js';

export { JavbusSourceError };

async function fetchHtml(url: string, referer = `${config.javbusBaseUrl}/`, params?: JavbusAjaxParams): Promise<string> {
  try {
    const response = await axios.get<string>(url, {
      timeout: 15000,
      maxRedirects: 0,
      responseType: 'text',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'zh-CN',
        Referer: referer,
        ...(params && { 'X-Requested-With': 'XMLHttpRequest' }),
      },
      params: params && { ...params, lang: 'zh' },
    });
    return response.data;
  } catch (error) {
    if (!axios.isAxiosError(error)) throw error;
    const status = error.response?.status;
    let type: string;
    if (status && status >= 300 && status < 400) {
      type = /driver-verify/i.test(String(error.response?.headers.location)) ? 'AgeVerify' : 'HTTP_3xx';
    } else if (status) {
      type = `HTTP_${status}`;
    } else {
      type = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' ? 'Timeout' : 'NetworkError';
    }
    throw new JavbusSourceError(type, `${url}: ${error.message}`);
  }
}

export async function fetchJavbusList(targetType: AvTargetType, targetId: string): Promise<JavbusListPage> {
  const html = await fetchHtml(buildAvTargetUrl(targetType, targetId));
  return parseJavbusListPage(html, `${config.javbusBaseUrl}/`, targetType);
}

export async function fetchJavbusDetail(movieUrl: string): Promise<JavbusMovieDetail> {
  return parseJavbusDetailPage(await fetchHtml(movieUrl), movieUrl);
}

export async function fetchJavbusMagnets(movieUrl: string, ajaxParams: JavbusAjaxParams): Promise<Magnet[]> {
  const url = `${config.javbusBaseUrl}/ajax/uncledatoolsbyajax.php`;
  return parseJavbusMagnetsHtml(await fetchHtml(url, movieUrl, ajaxParams));
}
