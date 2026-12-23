const { createHash } = require('crypto');
const { calculate } = require('./calories');
const { recognize, Notice } = require('./deepseek');

const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 32);
const pictures = row => [row.beforeImage, row.afterImage].filter(Boolean);

function check(ok, message = '请检查用餐信息') {
  if (!ok) throw new Notice(message);
}
function dateOK(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function metadata(event) {
  const { mode, mealType } = event;
  const description = String(event.description || '').trim().slice(0, 300);
  check(['breakfast', 'lunch', 'dinner', 'snack'].includes(mealType));
  check(['all_eaten', 'before_after', 'described'].includes(mode));
  check(mode !== 'described' || description, '请补充实际摄入情况');
  return { mealType, mode, description };
}
function decode(str) {
  check(typeof str === 'string' && str.length <= 480000 && str.startsWith('/9j/'), '照片无效或过大，请重新选择');
  return Buffer.from(str, 'base64');
}
function fields(event) {
  let result;
  try { result = calculate(event.items); } catch (_) { throw new Notice('请检查食物、重量和单位热量'); }
  return { ...result, warning: String(event.warning || '').slice(0, 160), updateTime: new Date() };
}

async function visible(store, rows, detail = false) {
  const ids = detail ? pictures(rows[0]) : rows.map(r => r.beforeImage);
  const urls = ids.length ? await store.urls(ids) : new Map();
  return rows.map(row => {
    const { _openid, ...rest } = row;
    return { ...rest, beforeImage: urls.get(row.beforeImage) || '',
      afterImage: detail && row.afterImage ? urls.get(row.afterImage) || '' : '' };
  });
}

// Only server-produced file IDs from an owned document can be read or removed.
async function cleanup(store, owner, row) {
  await store.purge(pictures(row));
  await store.remove(owner, row._id);
}

async function createMeal(store, owner, event) {
  check(/^[a-z0-9]{12,60}$/.test(event.id));
  const id = hash(owner + ':' + event.id);
  const previous = await store.find(owner, id);
  if (previous) {
    check(previous.status === 'saved', '照片仍在处理中，请稍后再试');
    return { id };
  }
  check(dateOK(event.date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(event.mealTime));
  const row = {
    _id: id, _openid: owner, status: 'uploading', date: event.date, mealTime: event.mealTime,
    ...metadata(event), ...fields(event), createTime: new Date(), model: event.manual ? 'manual' : 'deepseek-flash'
  };
  const photos = { beforeImage: decode(event.beforeImage) };
  if (row.mode === 'before_after') photos.afterImage = decode(event.afterImage);
  await store.create(row);
  try {
    for (const [field, bytes] of Object.entries(photos)) {
      row[field] = await store.upload('meals/' + id + '/' + field + '.jpg', bytes);
      await store.change(owner, id, 'uploading', { [field]: row[field] });
    }
  } catch (e) {
    await cleanup(store, owner, row).catch(() => {});
    throw new Notice('照片保存失败，请保留草稿重试');
  }
  // Do not remove photos on an ambiguous final write. A retry checks this same id.
  await store.change(owner, id, 'uploading', { status: 'saved' });
  return { id };
}

function service(store, env, send) {
  return async function call(owner, event) {
    // Only index.js supplies the WeChat identity. Ignore identity fields in the request.
    check(typeof owner === 'string' && owner.trim(), '请在微信小程序中使用');
    const { action, id } = event;
    // Preserve the existing draft key and support clients that still read "allowed".
    if (action === 'identity') return { owner, allowed: true };
    if (action === 'cleanup') {
      const stale = await store.expired(owner);
      for (const entry of stale) await cleanup(store, owner, entry);
      return { removed: stale.length };
    }
    if (action === 'list') {
      const { start, end, offset = 0 } = event;
      check(dateOK(start) && dateOK(end) && start <= end && Number.isSafeInteger(offset) && offset >= 0);
      const rows = await store.list(owner, start, end, offset);
      return { rows: await visible(store, rows), more: rows.length === 30 };
    }
    if (action === 'create') return createMeal(store, owner, event);
    let row;
    if (action !== 'analyze') {
      check(typeof id === 'string' && /^[0-9a-f]{32}$/.test(id), '记录不存在');
      row = await store.find(owner, id);
      check(row && row.status === 'saved', '记录不存在或已删除');
    }
    if (action === 'get') return (await visible(store, [row], true))[0];
    if (action === 'update') {
      await store.change(owner, id, 'saved', fields(event));
      return { id };
    }
    if (action === 'delete') {
      await store.change(owner, id, 'saved', { status: 'deleting', updateTime: new Date() });
      try { await cleanup(store, owner, row); } catch (_) { return { pending: true }; }
      return { pending: false };
    }
    check(action === 'analyze' || action === 'reanalyze');
    check(env.DEEPSEEK_API_KEY, '请先配置 DeepSeek API Key');
    const input = metadata(row || event);
    for (const field of input.mode === 'before_after' ? ['beforeImage', 'afterImage'] : ['beforeImage']) {
      const bytes = row ? await store.download(row[field]) : decode(event[field]);
      input[field] = 'data:image/jpeg;base64,' + bytes.toString('base64');
    }
    const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const ok = await store.reserve(hash(owner + ':quota:' + day), owner, day, 30);
    check(ok, '今日识别次数已用完，仍可手动记录');
    const shared = await store.reserve(hash('meal-app:' + day), null, day, 60);
    check(shared, '今日共享识别额度已用完，仍可手动记录');
    return recognize(input, env.DEEPSEEK_API_KEY, send);
  };
}
module.exports = { service, cleanup };
