function nonce() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

function draftStore(platform, owner) {
  const key = 'meal:draft:' + owner;
  const prefix = platform.env.USER_DATA_PATH + '/meal-' + owner + '-';
  const fs = platform.getFileSystemManager();
  function write(next) {
    const old = platform.getStorageSync(key);
    if (next) platform.setStorageSync(key, next);
    else platform.removeStorageSync(key);
    if (!old) return;
    for (const path of [old.beforeImage, old.afterImage]) {
      if (!path || !path.startsWith(prefix)) continue;
      if (next && (path === next.beforeImage || path === next.afterImage)) continue;
      try { fs.unlinkSync(path); } catch (_) { /* Already evicted */ }
    }
  }
  return {
    keep(tempPath) {
      const path = prefix + nonce() + '.jpg';
      fs.copyFileSync(tempPath, path);
      return path;
    },
    read() {
      const draft = platform.getStorageSync(key);
      if (!draft) return null;
      for (const field of ['beforeImage', 'afterImage']) {
        if (!draft[field]) continue;
        try { fs.accessSync(draft[field]); } catch (_) {
          draft[field] = '';
          draft.items = [];
          draft.warning = '草稿照片已失效，请重新选择';
        }
      }
      return draft;
    },
    write,
    clear: () => write(null)
  };
}
module.exports = { draftStore, nonce };
