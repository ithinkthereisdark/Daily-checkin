const test = require('node:test');
const assert = require('node:assert/strict');
const { dateOf } = require('../miniprogram/utils/meals');
const today = dateOf();
let screen;
const app = { globalData: { nickName: 'test' } };
global.Page = options => {
  screen = options;
  screen.setData = patch => Object.assign(screen.data, patch);
};
global.getApp = () => app;
const query = {
  where() { return this; }, limit() { return this; }, orderBy() { return this; },
  async get() { return { data: [] }; }
};
global.wx = {
  env: { USER_DATA_PATH: 'wxfile://user' },
  getStorageSync() {}, getFileSystemManager() { return {}; },
  cloud: {
    database: () => ({ collection: () => query }),
    async callFunction({ data }) {
      const rows = [{ date: today, mealTime: '14:30', mealType: 'snack', totalCalories: 90, _id: 'abc' }];
      return { result: { ok: true, data: data.action === 'identity' ? { owner: 'self', allowed: true } : { rows } } };
    }
  }
};

test('首页单独汇总当日餐食，不增加打卡进度', async () => {
  require('../miniprogram/pages/checkin/checkin');
  await screen.loadMeals();
  assert.equal(screen.data.diet.total, 90);
  assert.equal(screen.data.tasks.length, 0);
});

test('没有打卡的日期仍显示饮食记录，月历任务数保持为零', async () => {
  require('../miniprogram/pages/history/history');
  await screen.onShow();
  assert.equal(screen.data.groups[0].hasMeals, true);
  assert.equal(screen.data.groups[0].checkins[0].title, '🍪 加餐');
  await screen.tapDate({ currentTarget: { dataset: { date: today } } });
  assert.equal(screen.data.checkedCount, 0);
  assert.equal(screen.data.dayMeals.length, 1);
  assert.equal(screen.data.dayTotal, 90);
});

test('第 30 条落在同一天中间时，首页与下一页不拆分、不重复当天热量', async t => {
  const original = wx.cloud.callFunction;
  t.after(() => { wx.cloud.callFunction = original; });
  const rows = Array.from({ length: 32 }, (_, i) => ({
    date: i < 31 ? today : '2025-01-01', mealTime: '08:00',
    mealType: 'snack', _id: String(i), totalCalories: 10
  }));
  wx.cloud.callFunction = async ({ data }) => {
    const from = data.offset || 0;
    const page = rows.filter(r => data.start <= r.date && r.date <= data.end).slice(from, from + 30);
    return { result: { ok: true, data: { rows: page, more: page.length === 30 } } };
  };
  delete require.cache[require.resolve('../miniprogram/pages/history/history')];
  require('../miniprogram/pages/history/history');
  await screen.onShow();
  assert.equal(screen.data.groups[0].total, 310);
  await screen.loadOlder();
  assert.deepEqual(screen.data.groups.map(g => g.total), [310, 10]);
  await screen.onShow();
  assert.deepEqual(screen.data.groups.map(g => g.total), [310, 10]);
});
