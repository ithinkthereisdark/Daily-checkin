const { types, clock, dateOf, modeFor } = require('../../utils/meals');
const { calculate } = require('../../utils/calories');
const { nonce } = require('../../utils/mealDraft');
const api = require('../../utils/mealApi');
const { choosePhoto } = require('./photo');

function confirm(title, content, confirmText = '确定') {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, confirmColor: '#C76534',
    success: r => resolve(r.confirm), fail: () => resolve(false)
  }));
}
function toast(title) { wx.showToast({ title, icon: 'none' }); }

module.exports = detail => ({
  data: {
    detail, editing: !detail, ready: false, types, busy: '', error: '',
    form: { items: [] }, totalCalories: 0, totalWeight: 0,
    photos: [{ key: 'beforeImage', label: '餐前' }, { key: 'afterImage', label: '餐后' }],
    editor: null
  },
  async onLoad(options) {
    this.id = options.id;
    await this.reload();
  },
  onUnload() { this.closed = true; },

  async reload() {
    this.setData({ error: '' });
    try {
      this.session = await api.user();
      const now = new Date();
      const hour = now.getHours();
      const mealType = hour < 10 ? 'breakfast' : hour < 14 ? 'lunch' : hour < 17 || hour >= 21 ? 'snack' : 'dinner';
      const form = detail ? await api.call('get', { id: this.id }) : this.session.draft.read() || {
        id: nonce(), mealType, date: dateOf(now), mealTime: clock(now),
        beforeImage: '', afterImage: '', description: '', allEaten: false, items: []
      };
      this.original = form;
      this.render(form);
      this.setData({ ready: true });
    } catch (e) { this.setData({ error: e.message }); }
  },

  render(form) {
    const totals = form.items.length ? calculate(form.items) : { items: [], totalCalories: 0, totalWeight: 0 };
    this.setData({
      form: { ...form, ...totals }, totalCalories: totals.totalCalories, totalWeight: totals.totalWeight,
      type: types.find(t => t.key === form.mealType), mode: detail ? form.mode : modeFor(form)
    });
  },
  change(patch, reset = false) {
    const form = { ...this.data.form, ...patch };
    if (reset) Object.assign(form, { items: [], warning: '', manual: false, noteChanged: false });
    if (!detail && (form.beforeImage || form.afterImage || form.description || form.items.length)) {
      try { this.session.draft.write(form); } catch (_) { toast('本地空间不足，草稿未保存'); }
    } else if (!detail) this.session.draft.clear();
    this.render(form);
  },
  async run(label, fn) {
    if (this.data.busy || this.closed || this.finished) return;
    this.setData({ busy: label, error: '' });
    try { await fn(); } catch (e) {
      if (!this.closed && !/cancel/i.test(e.errMsg || '')) {
        this.setData({ error: e.message || '操作失败，请检查权限或网络后重试' });
      }
    } finally { if (!this.closed) this.setData({ busy: '' }); }
  },
  async revise(patch) {
    if (this.data.form.items.length && !await confirm('修改输入', '这会清空当前识别结果及手动修改，继续吗？')) return;
    this.change(patch, true);
  },
  selectMeal(e) {
    if (!this.data.busy) this.change({ mealType: e.currentTarget.dataset.type });
  },
  description(e) {
    if (this.data.busy) return;
    const patch = { description: e.detail.value };
    if (this.data.form.items.length) {
      patch.warning = '备注已修改，热量尚未更新。请重新识别或手动核对食物明细。';
      patch.noteChanged = true;
    }
    this.change(patch);
  },
  toggleAll() {
    if (!this.data.busy) this.revise({ allEaten: !this.data.form.allEaten, afterImage: '' });
  },
  removeImage(e) {
    if (!this.data.busy) this.revise({ [e.currentTarget.dataset.key]: '' });
  },
  choose(e) {
    const field = e.currentTarget.dataset.key;
    return this.run('处理照片中', async () => {
      if (this.data.form.items.length && !await confirm('更换照片', '更换后需重新识别，继续吗？')) return;
      const file = await choosePhoto(this);
      if (this.closed) return;
      const patch = { [field]: this.session.draft.keep(file) };
      if (field === 'afterImage') patch.allEaten = false;
      if (field === 'beforeImage' && !this.data.form.beforeImage) {
        const now = new Date();
        Object.assign(patch, { date: dateOf(now), mealTime: clock(now) });
      }
      this.change(patch, true);
    });
  },
  preview(e) {
    const { beforeImage, afterImage } = this.data.form;
    wx.previewImage({ current: e.currentTarget.dataset.src, urls: [beforeImage, afterImage].filter(Boolean) });
  },
  analyze() {
    return this.run('正在对照照片，估算摄入量…', async () => {
      const { mode, form } = this.data;
      if (!mode) throw Error('请先选餐前照片，再拍餐后照片、勾选全部吃完或补充吃了多少');
      if (form.items.length && !await confirm('重新识别', '新结果会替换当前明细，确认保存后才会更新记录。')) return;
      const consent = 'meal:consent:v1:' + this.session.owner;
      if (!wx.getStorageSync(consent)) {
        const ok = await confirm('使用 AI 估算热量', '压缩后的用餐照片和备注会发送给 DeepSeek 识别。请避开人脸及隐私信息。确认保存后，照片会保存在你的私人饮食记录中。', '同意识别');
        if (!ok) return;
        wx.setStorageSync(consent, true);
      }
      const result = detail ? await api.call('reanalyze', { id: this.id }) :
        await api.call('analyze', api.withImages({ ...form, mode }));
      if (this.closed) return;
      this.change({ ...result, manual: false, noteChanged: false });
      this.setData({ editing: true });
    });
  },
  startEdit() { this.setData({ editing: true }); },
  cancelEdit() {
    this.render(this.original);
    this.setData({ editing: false, error: '' });
  },
  editItem(e) {
    if (this.data.busy || !this.data.editing) return;
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.form.items[index] || { name: '', consumedWeight: '', kcalPer100g: '' };
    this.setData({ index, editor: { ...item }, estimated: item.calories || 0 });
  },
  editField(e) {
    const editor = { ...this.data.editor, [e.currentTarget.dataset.key]: e.detail.value };
    this.setData({ editor, estimated: Math.round(editor.consumedWeight * editor.kcalPer100g / 100) || 0 });
  },
  closeEditor() { this.setData({ editor: null }); },
  applyItem() {
    const { editor, form, index } = this.data;
    if (!editor.name.trim() || String(editor.kcalPer100g).trim() === '') return toast('请填完整食物信息');
    const items = form.items.slice();
    const next = { ...editor, name: editor.name.trim(), consumedWeight: Number(editor.consumedWeight),
      kcalPer100g: Number(editor.kcalPer100g), manualEdited: true };
    if (index < 0) items.push(next);
    else items[index] = next;
    try { calculate(items); } catch (e) { return toast(e.message); }
    this.change({ items, manual: form.manual || !form.items.length });
    this.closeEditor();
  },
  removeItem() {
    const items = this.data.form.items.slice();
    items.splice(this.data.index, 1);
    this.change({ items });
    this.closeEditor();
  },
  save() {
    return this.run('正在保存…', async () => {
      const { form, mode } = this.data;
      if (!form.items.length || !mode) throw Error('请先补齐照片和摄入信息');
      if (form.noteChanged && !await confirm('确认摄入量', '备注修改后未重新识别，确认按当前明细保存？')) return;
      if (detail) {
        await api.call('update', { id: this.id, items: form.items, warning: form.warning || '' });
      } else {
        await api.call('create', api.withImages({ ...form, mode, warning: form.noteChanged ? '' : (form.warning || '') }));
        this.session.draft.clear();
      }
      this.finish('已保存');
    });
  },
  discard() {
    return this.run('清理草稿…', async () => {
      if (await confirm('放弃本餐？', '这会移除本机草稿及其中的照片。', '放弃')) {
        this.session.draft.clear();
        this.finish('已清除草稿');
      }
    });
  },
  deleteMeal() {
    return this.run('正在删除…', async () => {
      if (!await confirm('删除这餐？', '记录及对应的用餐照片将一并删除。', '删除')) return;
      const { pending } = await api.call('delete', { id: this.id });
      this.finish(pending ? '记录已删，照片待清理' : '已删除');
    });
  },
  finish(message) {
    this.finished = true;
    wx.navigateBack({ success: () => toast(message) });
  }
});
