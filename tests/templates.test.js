const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const vm = require('node:vm');
const path = require('node:path');
const { types, summary, timeline } = require('../miniprogram/utils/meals');

test('微信编译器渲染记餐、详情、今日摘要和日历中的同一餐', { skip: !process.env.WCC_BIN }, () => {
  const add = './pages/meal/add/add.wxml';
  const detail = './pages/meal/detail/detail.wxml';
  const history = './pages/history/history.wxml';
  const home = './pages/checkin/checkin.wxml';
  const code = execFileSync(process.env.WCC_BIN, [add, detail, history, home, './pages/meal/editor.wxml'], {
    cwd: path.join(__dirname, '../miniprogram'), encoding: 'utf8', maxBuffer: 4 * 1024 * 1024
  });
  const runtime = { window: {}, console };
  vm.runInNewContext(code, runtime);
  const render = (file, state) => JSON.stringify(runtime.$gwx(file)(state));
  const meal = {
    _id: 'meal-one', date: '2026-12-23', mealTime: '12:12', mealType: 'lunch',
    beforeImage: 'wxfile://test.jpg', totalCalories: 116, totalWeight: 100,
    items: [{ name: '米饭', consumedWeight: 100, kcalPer100g: 116, calories: 116 }]
  };
  const editor = {
    ready: true, types, type: types[1], form: meal, mode: 'all_eaten',
    totalCalories: 116, totalWeight: 100, photos: [{ key: 'beforeImage', label: '餐前' }]
  };
  const preview = render(add, { ...editor, editing: true });
  assert.match(preview, /wxfile:\/\/test.jpg/);
  assert.match(preview, /100 g · 116 kcal\/100g/);
  assert.match(preview, /确认保存/);
  const saved = render(detail, { ...editor, detail: true });
  assert.match(saved, /编辑记录/);
  assert.doesNotMatch(saved, /确认保存/);
  const groups = timeline([], [meal]);
  const day = render(history, { groups, viewMode: 'day' });
  assert.match(day, /米饭/);
  assert.match(day, /openMeal/);
  assert.doesNotMatch(day, /deleteRecord/);
  const month = render(history, {
    viewMode: 'month', selectedDate: meal.date, displayTasks: [], dayMeals: groups[0].checkins, dayTotal: 116
  });
  assert.match(month, /116 kcal/);
  assert.match(month, /meal-one/);
  const summaryCard = render(home, { diet: summary([meal]), activeTasks: [], taskGroups: [] });
  assert.match(summaryCard, /拍照记一餐/);
  assert.match(summaryCard, /116/);
});
