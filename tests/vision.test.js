const test = require('node:test');
const assert = require('node:assert/strict');
const { recognize } = require('../cloudfunctions/photoCalorie/deepseek');

const request = {
  mealType: 'lunch', mode: 'before_after', description: '剩一半',
  beforeImage: 'data:image/jpeg;base64,AAAA', afterImage: 'data:image/jpeg;base64,BBBB'
};
function reply(obj) {
  return { status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(obj) } }] }) };
}
const food = { name: '米饭', beforeWeight: 200, remainingWeight: 100, consumedWeight: 100, kcalPer100g: 116 };

test('微信 Node 16 环境无 fetch 和 AbortSignal.timeout 时仍能识别图片', async t => {
  const https = require('node:https');
  const { PassThrough } = require('node:stream');
  const oldFetch = global.fetch;
  const timeout = AbortSignal.timeout;
  global.fetch = undefined;
  AbortSignal.timeout = undefined;
  t.after(() => { global.fetch = oldFetch; AbortSignal.timeout = timeout; });
  let sent;
  t.mock.method(https, 'request', (url, options, onResponse) => {
    const req = new PassThrough();
    req.on('data', body => { sent = JSON.parse(body); });
    req.on('end', () => {
      const res = new PassThrough();
      res.statusCode = 200;
      onResponse(res);
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [food] }) } }] }));
    });
    return req;
  });
  const result = await recognize(request, 'test');
  assert.equal(sent.model, 'deepseek-flash');
  assert.equal(result.totalCalories, 116);
});

test('同一次提交餐前和餐后照片，服务端重新计算模型给出的错误总额', async () => {
  const result = await recognize(request, 'test', async (url, opts) => {
    const body = JSON.parse(opts.body);
    assert.equal(body.model, 'deepseek-flash');
    const blocks = body.messages[1].content;
    assert.deepEqual(blocks.filter(x => x.type === 'image_url').map(x => x.image_url.url),
      [request.beforeImage, request.afterImage]);
    return reply({ items: [food], totalCalories: 999 });
  });
  assert.equal(result.totalCalories, 116);
});

test('空输出和格式错误仅重试一次，余额不足和非食物直接提示', async () => {
  let tries = 0;
  await assert.rejects(recognize(request, 'test', async () => {
    tries++;
    return reply({ items: [{ ...food, consumedWeight: -1 }] });
  }), /结果异常/);
  assert.equal(tries, 2);
  await assert.rejects(recognize(request, 'test', async () => ({ status: 402 })), /余额/);
  await assert.rejects(recognize(request, 'test', async () =>
    reply({ items: [], warning: '不是食物' })), /不是食物/);
});
