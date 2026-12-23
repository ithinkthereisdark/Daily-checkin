const { draftStore } = require('./mealDraft');

async function call(action, body = {}) {
  let result;
  try {
    const response = await wx.cloud.callFunction({
      name: 'photoCalorie', data: { ...body, action }, config: { timeout: 60000 }
    });
    result = response.result;
  } catch (_) {
    throw Error('连接超时或云函数未部署，请检查网络后重试');
  }
  if (!result || !result.ok) throw Error((result && result.message) || '饮食服务暂不可用');
  return result.data;
}

let session;
async function user() {
  if (!session) {
    session = call('identity').then(({ owner, allowed }) => {
      if (allowed === false) throw Error('请重新部署新版 photoCalorie 云函数');
      if (!owner) throw Error('无法识别当前微信账号，请重新进入小程序');
      return { owner, draft: draftStore(wx, owner) };
    }).catch(e => { session = null; throw e; });
  }
  return session;
}

async function list(start, end = start) {
  const rows = [];
  let page;
  do {
    page = await call('list', { start, end, offset: rows.length });
    rows.push(...page.rows);
  } while (page.more);
  return rows;
}

function withImages(form) {
  const fs = wx.getFileSystemManager();
  try {
    return {
      ...form, beforeImage: fs.readFileSync(form.beforeImage, 'base64'),
      afterImage: form.afterImage ? fs.readFileSync(form.afterImage, 'base64') : ''
    };
  } catch (_) { throw Error('照片读取失败，请重新选择'); }
}

module.exports = { call, user, list, withImages };
