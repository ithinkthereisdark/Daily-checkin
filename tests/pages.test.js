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
