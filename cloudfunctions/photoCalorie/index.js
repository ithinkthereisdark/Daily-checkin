const cloud = require('wx-server-sdk');
const { service } = require('./service');
const { Notice } = require('./deepseek');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const cmd = db.command;
const meals = db.collection('meals');
const store = {
  async find(owner, id) {
    const result = await meals.where({ _openid: owner, _id: id }).limit(1).get();
    return result.data[0];
  },
  async list(owner, start, end, offset) {
    const result = await meals.where({
      _openid: owner, status: 'saved', date: cmd.gte(start).and(cmd.lte(end))
    }).orderBy('date', 'desc').orderBy('_id', 'desc').skip(offset).limit(30).get();
    return result.data;
  },
  create: data => meals.add({ data }),
  async change(owner, id, status, data) {
    const result = await meals.where({ _openid: owner, _id: id, status }).update({ data });
    if (!result.stats.updated) throw new Notice('记录发生变化，请刷新重试');
  },
  remove: (owner, id) => meals.where({
    _openid: owner, _id: id, status: cmd.in(['deleting', 'uploading'])
  }).remove(),
  async expired(owner) {
    const result = await meals.where({
      _openid: owner, status: cmd.in(['uploading', 'deleting']),
      updateTime: cmd.lt(new Date(Date.now() - 10 * 60000))
    }).limit(10).get();
    return result.data;
  },
  // Atomic compare-and-increment. On first use the unique document ID arbitrates concurrent inserts.
  async reserve(id, owner, day, limit) {
    // Shared quota rows contain only the date and counter, never meal data.
    const scope = owner ? { _openid: owner } : { scope: 'app' };
    const query = { _id: id, status: 'quota', ...scope };
    const increment = async () => {
      const result = await meals.where({ ...query, count: cmd.lt(limit) })
        .update({ data: { count: cmd.inc(1) } });
      return result.stats.updated === 1;
    };
    if (await increment()) return true;
    if ((await meals.where(query).limit(1).get()).data.length) return false;
    try {
      await this.create({ ...query, date: day, count: 1 });
      return true;
    } catch (_) { return increment(); }
  },
  async upload(cloudPath, fileContent) {
    const { fileID } = await cloud.uploadFile({ cloudPath, fileContent });
    return fileID;
  },
  async download(fileID) {
    return (await cloud.downloadFile({ fileID })).fileContent;
  },
  async urls(ids) {
    const { fileList } = await cloud.getTempFileURL({ fileList: ids.map(fileID => ({ fileID, maxAge: 3600 })) });
    return new Map(fileList.map(f => [f.fileID, f.tempFileURL]));
  },
  async purge(fileList) {
    if (!fileList.length) return;
    const result = await cloud.deleteFile({ fileList });
    if (result.fileList.some(f => f.status !== 0 && !/not exist|not found/i.test(f.errMsg || ''))) {
      throw Error('delete failed');
    }
  }
};
const run = service(store, process.env);
exports.main = async event => {
  try {
    const data = await run(cloud.getWXContext().OPENID, event);
    return { ok: true, data };
  } catch (err) {
    if (err instanceof Notice) return { ok: false, message: err.message };
    // Never log a request, signed image URLs, user notes, or API responses.
    console.error('photoCalorie', err.code || err.errCode || 'service-error');
    return { ok: false, message: '饮食服务暂不可用，请稍后重试' };
  }
};
