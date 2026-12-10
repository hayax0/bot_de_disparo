import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyAiCrawler, isBotUserAgent, parseDevice } from './userAgent';

const CHROME_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID_TABLET = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const INSTAGRAM = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0';

test('Crawlers de IA: identifica bot, empresa e tipo', () => {
  assert.deepEqual(classifyAiCrawler('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot'), { bot: 'GPTBot', vendor: 'OpenAI', kind: 'TRAINING' });
  assert.deepEqual(classifyAiCrawler('Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)'), { bot: 'OAI-SearchBot', vendor: 'OpenAI', kind: 'SEARCH' });
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)')?.kind, 'USER');
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)')?.bot, 'ClaudeBot');
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; Claude-SearchBot/1.0)')?.bot, 'Claude-SearchBot');
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; Claude-User/1.0)')?.kind, 'USER');
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)')?.vendor, 'Perplexity');
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; Perplexity-User/1.0)')?.bot, 'Perplexity-User');
  assert.equal(classifyAiCrawler('meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)')?.vendor, 'Meta');
  assert.equal(classifyAiCrawler(CHROME_WINDOWS), null);
  assert.equal(classifyAiCrawler('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), null);
  assert.equal(classifyAiCrawler(undefined), null);
});

test('Bots: crawlers e clientes automatizados ficam fora das métricas de humanos', () => {
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
  assert.equal(isBotUserAgent('Mozilla/5.0 (compatible; GPTBot/1.2)'), true);
  assert.equal(isBotUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'), true);
  assert.equal(isBotUserAgent('curl/8.7.1'), true);
  assert.equal(isBotUserAgent(''), true);
  assert.equal(isBotUserAgent(CHROME_WINDOWS), false);
  assert.equal(isBotUserAgent(SAFARI_IPHONE), false);
  assert.equal(isBotUserAgent('Mozilla/5.0 (Linux; Android 12; CUBOT X30) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36'), false);
});

test('Dispositivo: tipo, navegador e sistema', () => {
  assert.deepEqual(parseDevice(CHROME_WINDOWS), { deviceType: 'desktop', browser: 'Chrome', os: 'Windows' });
  assert.deepEqual(parseDevice(SAFARI_IPHONE), { deviceType: 'mobile', browser: 'Safari', os: 'iOS' });
  assert.deepEqual(parseDevice(ANDROID_TABLET), { deviceType: 'tablet', browser: 'Chrome', os: 'Android' });
  assert.equal(parseDevice(INSTAGRAM).browser, 'Instagram (in-app)');
  assert.equal(parseDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0').browser, 'Edge');
});
