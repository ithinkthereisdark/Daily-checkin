const test = require('node:test');
const assert = require('node:assert/strict');
const { service } = require('../cloudfunctions/photoCalorie/service');

// Simulate only the storage boundary. All identity and action handling stays real.
function memory() {
  const rows = new Map(), images = new Map();
  return {
    async find(owner, id) {
      const row = rows.get(id);
      return row && row._openid === owner ? row : null;
    },
    async create(row) {
      if (rows.has(row._id)) throw Error('duplicate');
      rows.set(row._id, { ...row });
    },
    async change(owner, id, status, data) {
      const row = await this.find(owner, id);
      if (!row || row.status !== status) throw Error('conflict');
      Object.assign(row, data);
    },
    async remove(owner, id) { if (await this.find(owner, id)) rows.delete(id); },
    async upload(path, bytes) { images.set(path, bytes); return path; },
    async urls(ids) { return new Map(ids.map(x => [x, 'https://example.com/' + x])); },
    async purge(ids) { ids.forEach(id => images.delete(id)); },
    async expired() { return []; },
    async list(owner, start, end) {
      return [...rows.values()].filter(m => m._openid === owner && m.status === 'saved' && m.date >= start && m.date <= end);
    }
  };
}
const create = {
  action: 'create', id: 'abc1234567890def', date: '2026-12-23', mealTime: '08:12', mealType: 'breakfast',
  mode: 'all_eaten', beforeImage: '/9j/AA==', items: [{ name: '鸡蛋', consumedWeight: 50, kcalPer100g: 150 }]
};
test('仅配置模型密钥即可自动识别微信用户，兼容已安装的小程序', async () => {
  const call = service(memory(), { DEEPSEEK_API_KEY: 'test' });
  assert.deepEqual(await call('alice', { action: 'identity', owner: 'bob' }),
    { owner: 'alice', allowed: true });
  for (const owner of [undefined, null, '', ' ', 1, {}]) {
    await assert.rejects(call(owner, { ...create, owner: 'alice', _openid: 'alice' }), /微信小程序/);
  }
});

test('重复确认只记一餐，其他用户无法查看、删除、修改或重识别', async () => {
  const call = service(memory(), {});
  const { id } = await call('alice', create);
  assert.ok(id);
  await call('alice', create);
  const list = { action: 'list', start: create.date, end: create.date };
  assert.equal((await call('alice', list)).rows.length, 1);
  assert.equal((await call('bob', list)).rows.length, 0);
  for (const action of ['get', 'delete', 'update', 'reanalyze']) {
    await assert.rejects(call('bob', { ...create, action, id }), /不存在/);
  }
  const third = { ...create, owner: 'alice', _openid: 'alice', nickName: 'alice' };
  const saved = await call('carol', third);
  assert.notEqual(saved.id, id);
  const own = await call('carol', { ...list, _openid: 'alice' });
  assert.deepEqual(own.rows.map(row => row._id), [saved.id]);
  assert.equal((await call('alice', list)).rows.length, 1);
  const detail = await call('alice', { action: 'get', id });
  assert.equal(detail.totalCalories, 75);
  await call('alice', { action: 'update', id, items: [{...create.items[0], consumedWeight: 100}] });
  assert.equal((await call('alice', { action: 'get', id })).totalCalories, 150);
  await call('alice', { action: 'delete', id });
  assert.equal((await call('alice', list)).rows.length, 0);
});

test('第二张图片上传失败可原草稿重试，清理中断的删除操作后不再遗留文件', async () => {
  const db = memory();
  const upload = db.upload, purge = db.purge;
  const call = service(db, {});
  const meal = { ...create, afterImage: '/9j/AA==', mode: 'before_after' };
  db.upload = (path, bytes) => {
    if (path.endsWith('afterImage.jpg')) throw Error();
    return upload(path, bytes);
  };
  await assert.rejects(call('alice', meal), /保存失败/);
  db.upload = upload;
  const { id } = await call('alice', meal);
  db.purge = async () => { throw Error(); };
  assert.equal((await call('alice', { action: 'delete', id })).pending, true);
  db.purge = purge;
  db.expired = async () => [await db.find('alice', id)];
  await call('alice', { action: 'cleanup' });
  assert.ok((await call('alice', meal)).id);
});
test('未配置密钥可手动记录，配额用尽不调用模型，缺少餐后图拒绝双图识别', async () => {
  const db = memory();
  assert.ok((await service(db, {})('alice', { ...create, manual: true })).id);
  await assert.rejects(service(db, {})('alice', { ...create, action: 'analyze' }), /API Key/);
  db.reserve = async () => false;
  const call = service(db, { DEEPSEEK_API_KEY: 'test' });
  await assert.rejects(call('alice', { ...create, action: 'analyze' }), /次数/);
  await assert.rejects(call('alice', { ...create, action: 'analyze', mode: 'before_after' }), /照片/);
});

test('新账号可自动记餐，每人限 30 次，全小程序共享每日 60 次识别预算', async t => {
  const db = memory();
  const counts = new Map();
  db.reserve = async (id, owner, day, limit = 30) => {
    const used = counts.get(id) || 0;
    if (used >= limit) return false;
    counts.set(id, used + 1);
    return true;
  };
  const call = service(db, { DEEPSEEK_API_KEY: 'test' });
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  let requests = 0;
  global.fetch = async () => {
    requests++;
    const message = { content: JSON.stringify({ items: create.items }) };
    return { status: 200, json: async () => ({ choices: [{ message }] }) };
  };
  const analyze = { ...create, action: 'analyze' };
  for (const owner of ['alice', 'bob']) {
    for (let i = 0; i < 30; i++) assert.equal((await call(owner, analyze)).totalCalories, 75);
    await assert.rejects(call(owner, analyze), /今日识别次数/);
  }
  await assert.rejects(call('carol', analyze), /共享/);
  assert.equal(requests, 60);
  assert.ok((await call('carol', { ...create, manual: true })).id);
});
