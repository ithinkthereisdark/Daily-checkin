const test = require('node:test');
const assert = require('node:assert/strict');

test('从草稿恢复并识别、编辑，只有确认时保存，连点不重复提交', async () => {
  let screen;
  global.Page = options => { screen = options; };
  const storage = new Map();
  const calls = [];
  global.wx = {
    env: { USER_DATA_PATH: 'wxfile://user' },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, v) => storage.set(key, v),
    removeStorageSync: key => storage.delete(key),
    getFileSystemManager: () => ({ readFileSync: () => '/9j/AA==', accessSync() {}, unlinkSync() {} }),
    showModal: opts => opts.success({ confirm: true }),
    showToast() {}, navigateBack() {},
    cloud: { callFunction: async ({ data }) => {
      calls.push(data);
      const result = data.action === 'identity' ? { owner: 'alice', allowed: true } :
        { items: [{ name: '鸡蛋', consumedWeight: 50, kcalPer100g: 150 }] };
      return { result: { ok: true, data: result } };
    } }
  };
  const key = 'meal:draft:alice';
  storage.set(key, { mealType: 'breakfast', beforeImage: 'photo', allEaten: true, id: 'exampleId', items: [] });
  require('../miniprogram/pages/meal/add/add');
  screen.setData = function (changes) { Object.assign(this.data, changes); };
  await screen.onLoad({});
  assert.equal(screen.data.form.beforeImage, 'photo');
  await screen.analyze();
  assert.equal(screen.data.totalCalories, 75);
  screen.editItem({ currentTarget: { dataset: { index: 0 } } });
  screen.editField({ currentTarget: { dataset: { key: 'consumedWeight' } }, detail: { value: '100' } });
  screen.applyItem();
  assert.equal(screen.data.totalCalories, 150);
  assert.equal(calls.some(c => c.action === 'create'), false);
  await Promise.all([screen.save(), screen.save()]);
  const saves = calls.filter(c => c.action === 'create');
  assert.equal(saves.length, 1);
  assert.equal(saves[0].mode, 'all_eaten');
  assert.equal(saves[0].items[0].consumedWeight, 100);
  assert.equal(storage.has(key), false);
});

test('重新识别仅预览，取消恢复原餐，确认才发出修改，备注可保留', async () => {
  let page;
  global.Page = options => { page = options; };
  const calls = [];
  const original = {
    mealType: 'lunch', mode: 'all_eaten', description: '少油', beforeImage: 'https://example.org/pic',
    items: [{ name: '米饭', consumedWeight: 100, kcalPer100g: 116 }]
  };
  wx.cloud.callFunction = async ({ data }) => {
    calls.push(data.action);
    return { result: { ok: true, data: data.action === 'get' ? original :
      { items: [{ name: '米饭', consumedWeight: 200, kcalPer100g: 116 }] } } };
  };
  require('../miniprogram/pages/meal/detail/detail');
  page.setData = function (patch) { Object.assign(this.data, patch); };
  await page.onLoad({ id: 'meal' });
  await page.analyze();
  assert.equal(page.data.totalCalories, 232);
  page.cancelEdit();
  assert.equal(page.data.totalCalories, 116);
  assert.equal(page.data.form.description, '少油');
  assert.deepEqual(calls, ['get', 'reanalyze']);
  await page.analyze();
  await page.save();
  assert.equal(calls.at(-1), 'update');
});

test('识别后修改摄入描述，旧数字需要重新核对，不允许无提示保存', async () => {
  let page;
  global.Page = options => { page = options; };
  wx.getStorageSync = () => ({
    mealType: 'lunch', beforeImage: 'photo', description: '一碗',
    items: [{ name: '米饭', consumedWeight: 200, kcalPer100g: 116 }]
  });
  delete require.cache[require.resolve('../miniprogram/pages/meal/add/add')];
  require('../miniprogram/pages/meal/add/add');
  page.setData = function (patch) { Object.assign(this.data, patch); };
  await page.onLoad({});
  page.description({ detail: { value: '实际只有半碗' } });
  assert.match(page.data.form.warning, /重新识别/);
});
