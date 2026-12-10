import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySource } from './sourceClassifier';

const site = ['abordai.cmpx.tec.br'];

test('Origem: referrers de IA são classificados pelo assistente', () => {
  const cases: Array<[string, string]> = [
    ['https://chatgpt.com/', 'ChatGPT'],
    ['https://chat.openai.com/c/123', 'ChatGPT'],
    ['https://www.perplexity.ai/search/abc', 'Perplexity'],
    ['https://claude.ai/chat/xyz', 'Claude'],
    ['https://gemini.google.com/app', 'Gemini'],
    ['https://notebooklm.google.com/', 'Gemini'],
    ['https://copilot.microsoft.com/chats/1', 'Copilot'],
    ['https://www.bing.com/chat?q=abordai', 'Copilot'],
    ['https://grok.com/', 'Grok'],
    ['https://x.com/i/grok?conversation=1', 'Grok'],
    ['https://chat.deepseek.com/a/chat/s/1', 'DeepSeek'],
    ['https://www.meta.ai/', 'Meta AI'],
    ['https://chat.mistral.ai/chat', 'Mistral'],
    ['https://kagi.com/assistant/123', 'Kagi Assistant'],
    ['android-app://com.openai.chatgpt/', 'ChatGPT'],
    ['android-app://com.anthropic.claude/', 'Claude'],
  ];
  for (const [referrer, ai] of cases) {
    const result = classifySource({ referrer, siteHosts: site });
    assert.equal(result.channel, 'AI', referrer);
    assert.equal(result.aiSource, ai, referrer);
    assert.equal(result.source, ai, referrer);
  }
});

test('Origem: utm_source de IA vale mesmo sem referrer (ex.: utm_source=chatgpt.com)', () => {
  assert.deepEqual(classifySource({ utmSource: 'chatgpt.com' }), { channel: 'AI', source: 'ChatGPT', aiSource: 'ChatGPT', referrerHost: null });
  assert.equal(classifySource({ utmSource: 'Perplexity' }).aiSource, 'Perplexity');
  assert.equal(classifySource({ utmSource: 'copilot.com', referrer: 'https://www.google.com/' }).aiSource, 'Copilot');
  // UTM de IA tem prioridade até sobre mídia paga
  assert.equal(classifySource({ utmSource: 'chatgpt.com', utmMedium: 'cpc' }).channel, 'AI');
});

test('Origem: busca, social, e-mail, pago, referência e direto', () => {
  assert.equal(classifySource({ referrer: 'https://www.google.com.br/' }).channel, 'SEARCH');
  assert.equal(classifySource({ referrer: 'https://www.bing.com/search?q=abordai' }).channel, 'SEARCH');
  assert.equal(classifySource({ referrer: 'https://duckduckgo.com/' }).channel, 'SEARCH');
  assert.equal(classifySource({ referrer: 'android-app://com.google.android.googlequicksearchbox/' }).channel, 'SEARCH');
  assert.equal(classifySource({ referrer: 'https://kagi.com/search?q=x' }).channel, 'SEARCH');
  assert.equal(classifySource({ referrer: 'https://l.instagram.com/' }).channel, 'SOCIAL');
  assert.equal(classifySource({ referrer: 'https://x.com/abordai/status/1' }).channel, 'SOCIAL');
  assert.equal(classifySource({ utmSource: 'instagram' }).channel, 'SOCIAL');
  assert.equal(classifySource({ utmSource: 'meta', utmMedium: 'paid_social' }).channel, 'PAID');
  assert.equal(classifySource({ referrer: 'https://www.google.com/', paidClickId: true }).channel, 'PAID');
  assert.equal(classifySource({ utmSource: 'resend', utmMedium: 'email' }).channel, 'EMAIL');
  assert.equal(classifySource({ referrer: 'https://mail.google.com/' }).channel, 'EMAIL');

  const referral = classifySource({ referrer: 'https://www.blogdevendas.com.br/post?x=1' });
  assert.equal(referral.channel, 'REFERRAL');
  assert.equal(referral.referrerHost, 'blogdevendas.com.br');
  assert.equal(referral.source, 'blogdevendas.com.br');

  assert.deepEqual(classifySource({}), { channel: 'DIRECT', source: null, aiSource: null, referrerHost: null });
});

test('Origem: referrer do próprio site e valores inválidos contam como direto', () => {
  assert.equal(classifySource({ referrer: 'https://abordai.cmpx.tec.br/precos', siteHosts: site }).channel, 'DIRECT');
  assert.equal(classifySource({ referrer: 'https://www.abordai.cmpx.tec.br/', siteHosts: site }).channel, 'DIRECT');
  assert.equal(classifySource({ referrer: 'javascript:alert(1)' }).channel, 'DIRECT');
  assert.equal(classifySource({ referrer: 'não é url' }).channel, 'DIRECT');
  // Domínio parecido não é confundido com IA
  assert.equal(classifySource({ referrer: 'https://notchatgpt.com/' }).channel, 'REFERRAL');
});
