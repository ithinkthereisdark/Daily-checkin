const test = require('node:test');
const assert = require('node:assert/strict');
const { dateOf } = require('../miniprogram/utils/meals');

const today = dateOf();
const nickName = 'test';
const tasks = Array.from({ length: 28 }, (_, i) => ({
  _id: String(28 - i).padStart(2, '0'), nickName,
  name: '任务' + i, emoji: '🌱', createTime: new Date(2026, 0, 28 - i),
  startDate: '2020-01-01', endDate: '2099-12-31', targetCount: 10
}));
const checkins = tasks.map((task, i) => ({
  _id: 'c' + task._id, taskId: task._id, nickName, date: today,
  createTime: new Date(), description: '记录' + i
}));

// 模拟客户端对单次查询的限制，即使指定 limit(100) 也只返回 20 条。
const db = {
  command: { lt: value => ({ lt: value }) },
  collection(name) {
    const filters = {};
    return {
      where(fields) { Object.assign(filters, fields); return this; },
      orderBy() { return this; },
      limit(n) { this.size = Math.min(20, n); return this; },
      async get() {
        assert.equal(filters.nickName, nickName);
        const rows = name === 'tasks' ? tasks : checkins;
        return { data: rows.filter(r => !filters._id || r._id < filters._id.lt).slice(0, this.size) };
      }
    };
  }
};
let page;
global.getApp = () => ({ globalData: { nickName } });
global.Page = options => {
  page = options;
  page.setData = patch => Object.assign(page.data, patch);
};
global.wx = {
  cloud: {
    database: () => db,
    async callFunction() {
      const rows = [{ _id: 'meal', date: today, mealTime: '12:00', mealType: 'lunch', totalCalories: 520 }];
      return { result: { ok: true, data: { rows } } };
    }
  }
};

test('任务超过 20 个时，饮食混排和月历都能关联第二页的打卡', async () => {
  require('../miniprogram/pages/history/history');
  await page.onShow();
  const group = page.data.groups[0];
  assert.equal(group.total, 520);
  const last = group.checkins.find(c => c.taskId === tasks[27]._id);
  assert.equal(last.taskName, tasks[27].name);
  assert.equal(last.taskEmoji, tasks[27].emoji);
  assert.equal(last.description, '记录27');
  await page._selectDate(today);
  assert.equal(page.data.checkedCount, 28);
  assert.equal(page.data.dayTotal, 520);
});

test('首页完整显示所有任务，保持创建顺序且正确标出第二页的今日打卡', async () => {
  require('../miniprogram/pages/checkin/checkin');
  await page.loadData();
  assert.deepEqual(page.data.tasks.map(t => t._id), tasks.map(t => t._id).reverse());
  assert.equal(page.data.tasks[0].todayDoc._id, checkins[27]._id);
  assert.equal(page.data.tasks[0].checkinCount, 1);
});
