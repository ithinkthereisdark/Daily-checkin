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
