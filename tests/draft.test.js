const test = require('node:test');
const assert = require('node:assert/strict');
const { draftStore } = require('../miniprogram/utils/mealDraft');

test('关闭后能恢复餐前图及修改结果，替换与放弃只清理当前草稿的文件', () => {
  const storage = new Map(), saved = new Set();
  const wx = {
    env: { USER_DATA_PATH: 'wxfile://user' },
    getStorageSync: k => storage.get(k),
    setStorageSync: (k, v) => storage.set(k, JSON.parse(JSON.stringify(v))),
    removeStorageSync: k => storage.delete(k),
    getFileSystemManager: () => ({
      copyFileSync: (from, path) => saved.add(path),
      accessSync(path) { if (!saved.has(path)) throw Error(); },
      unlinkSync: path => saved.delete(path)
    })
  };
  const a = draftStore(wx, 'alice');
  const beforeImage = a.keep('photo');
  a.write({ beforeImage, items: [{ name: '鸡蛋' }] });
  assert.equal(draftStore(wx, 'alice').read().items[0].name, '鸡蛋');
  assert.equal(draftStore(wx, 'bob').read(), null);
  const next = a.keep('next');
  a.write({ beforeImage: next });
  assert.deepEqual([...saved], [next]);
  a.clear();
  assert.equal(saved.size, 0);
  assert.equal(a.read(), null);
});
