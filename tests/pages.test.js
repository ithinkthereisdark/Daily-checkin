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
