const { calculate } = require('./calories');
const prompt = require('./prompt');
const https = require('https');

const modes = { before_after: '对照餐前餐后', all_eaten: '全部吃完', described: '按备注判断摄入' };

class Notice extends Error {}

// The WeChat Node.js 16.13 runtime lacks fetch and AbortSignal.timeout.
function post(url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method, headers }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('error', reject);
      res.on('end', () => resolve({ status: res.statusCode, json: () => JSON.parse(data) }));
    });
    const timer = setTimeout(() => req.destroy(Error('DeepSeek timeout')), 22000);
    req.on('error', reject);
    req.on('close', () => clearTimeout(timer));
    req.end(body);
  });
}

async function recognize(input, key, send = post) {
  const content = [
    { type: 'text', text: JSON.stringify({ meal: input.mealType, mode: modes[input.mode], note: input.description }) }
  ];
  for (const [label, url] of [['餐前', input.beforeImage], ['餐后', input.afterImage]]) {
    if (url) content.push({ type: 'text', text: label }, { type: 'image_url', image_url: { url, detail: 'high' } });
  }
  const body = JSON.stringify({
    model: 'deepseek-flash', thinking: { type: 'enabled' }, reasoning_effort: 'high',
    response_format: { type: 'json_object' }, max_tokens: 4096,
    messages: [{ role: 'system', content: prompt }, { role: 'user', content }]
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    let error = '识别超时或服务繁忙，请稍后重试';
    try {
      const response = await send('https://api.deepseek.com/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body
      });
      if (response.status === 402) throw new Notice('DeepSeek 余额不足，请充值后重试');
      if (response.status === 429) throw new Notice('识别请求过于频繁，请稍后重试');
      if (response.status >= 500) continue;
      if (response.status !== 200) throw new Notice('识别请求被拒绝，请检查模型配置与照片');
      error = '识别结果异常，请重试或手动填写';
      const data = await response.json();
      const result = JSON.parse(data.choices[0].message.content);
      const warning = typeof result.warning === 'string' ? result.warning.slice(0, 160) : '';
      if (Array.isArray(result.items) && !result.items.length) {
        throw new Notice(warning || '没有识别到食物，请重新拍照');
      }
      return { ...calculate(result.items), warning };
    } catch (e) {
      if (e instanceof Notice) throw e;
      if (attempt) throw new Notice(error);
    }
  }
  throw new Notice('识别服务繁忙，请稍后重试');
}
module.exports = { recognize, Notice };
