const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate } = require('../miniprogram/utils/calories');

test('调整克数和单位热量后，合计等于各项显示热量之和', () => {
  const rice = { name: '米饭', consumedWeight: 170, kcalPer100g: 116 };
  const pork = { name: '青椒肉丝', consumedWeight: 180, kcalPer100g: 180 };
  const result = calculate([rice, pork]);
  assert.equal(result.totalWeight, 350);
  assert.equal(result.totalCalories, 521);
  assert.equal(result.items[0].calories, 197);
  assert.equal(calculate([{ ...rice, consumedWeight: 100 }, { ...pork, kcalPer100g: 200 }]).totalCalories, 476);
  assert.equal(calculate([rice, rice, rice]).totalCalories, 591);
  for (const bad of [null, '', -1, Infinity, NaN, 0, '22g']) {
    assert.throws(() => calculate([{ ...rice, consumedWeight: bad }]));
  }
});

test('三种输入均可识别，缺少摄入信息时保持草稿', () => {
  const { modeFor } = require('../miniprogram/utils/meals');
  const draft = { beforeImage: 'before', description: '' };
  assert.equal(modeFor(draft), '');
  assert.equal(modeFor({ afterImage: 'after' }), '');
  assert.equal(modeFor({ ...draft, afterImage: 'after' }), 'before_after');
  assert.equal(modeFor({ ...draft, allEaten: true }), 'all_eaten');
  assert.equal(modeFor({ ...draft, description: '米饭一半' }), 'described');
  assert.equal(modeFor({ ...draft, description: '  ' }), '');
});

test('首页汇总多次加餐，时间线按用餐时间与打卡时间混排，不改变打卡数', () => {
  const { summary, timeline } = require('../miniprogram/utils/meals');
  const date = '2026-12-23';
  const checkins = [{ date, _id: 'walk', createTime: new Date(2026, 11, 23, 10, 20) }];
  const meals = ['08:02', '14:01'].map((mealTime, i) => ({
    date, mealTime, _id: 'm' + i, mealType: 'snack', totalCalories: 45
  }));
  assert.equal(summary(meals).slots[3].kcal, 90);
  const groups = timeline(checkins, [...meals, { ...meals[0], date: '2026-12-22' }]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].total, 90);
  assert.deepEqual(groups[0].checkins.map(r => r._id), ['m1', 'walk', 'm0']);
  assert.equal(checkins.length, 1);
});

test('客户端与独立部署的云函数使用同一份热量计算规则', () => {
  const source = path => require('node:fs').readFileSync(require.resolve(path), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(source('../miniprogram/utils/calories'), source('../cloudfunctions/photoCalorie/calories'));
});
