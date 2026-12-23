const db = wx.cloud.database();
const app = getApp();
const meals = require('../../utils/meals');
const api = require('../../utils/mealApi');
const { getAll } = require('../../utils/db');
const { revokeByActionId } = require('../../utils/points');

Page({
  data: {
    viewMode: 'day',
    groups: [],
    dayMeals: [],
    dayTotal: 0,
    mealError: false,
    hasOlder: false,

    // Month view
    currentYear: 0,
    currentMonth: 0,
    monthDisplay: '',
    calendarGrid: [],
    selectedDate: '',
    selectedCheckins: [],
    displayTasks: [],
    displayCount: 0,
    checkedCount: 0
  },

  onShow() {
    const now = new Date();
    if (app.globalData.openMealTimeline) {
      app.globalData.openMealTimeline = false;
      this.setData({ viewMode: 'day', selectedDate: '' });
    }
    if (!this.data.currentYear || this.data.viewMode === 'day') this.setData({
      currentYear: now.getFullYear(),
      currentMonth: now.getMonth() + 1,
      monthDisplay: `${now.getFullYear()}年${now.getMonth() + 1}月`
    });
    return this.loadHistory();
  },

  loadHistory(callback) {
    const nickName = app.globalData.nickName;
    const token = this.historyRequest = {};

    return Promise.all([
      db.collection('tasks').where({ nickName }).limit(100).get(),
      getAll((limit) => db.collection('checkins').where({ nickName }).orderBy('_id', 'desc').limit(limit))
    ]).then(async ([tasksRes, allCheckins]) => {
      if (this.historyRequest !== token) return;
      const taskMap = {};
      tasksRes.data.forEach(t => { taskMap[t._id] = t; });

      this._taskMap = taskMap;
      this._allCheckins = allCheckins;
      // allCheckins is already a flat array from getAll()

      this.buildCalendar();
      this.cards = allCheckins.map(c => {
        const task = taskMap[c.taskId];
        // Backward compat: normalize images to displayImages array
        const displayImages = c.images && c.images.length
          ? c.images
          : (c.image ? [c.image] : []);
        return {
          ...c,
          displayImages,
          taskName: task ? task.name : '(已删除)',
          taskEmoji: task ? task.emoji : '❓'
        };
      });

      const selected = this.data.selectedDate;
      if (selected) this._selectDate(selected);
      await this.loadDays(false);
    }).catch(err => {
      console.error('加载记录失败', err);
      wx.showToast({ title: '加载失败', icon: 'none' });
    }).finally(() => {
      if (callback) callback();
    });
  },

  // Keep complete dates together, even when a page ends halfway through a day.
  async loadDays(append) {
    const token = this.dayRequest = {};
    const end = append ? this.olderEnd : meals.dateOf();
    const checkins = this.cards.filter(c => c.date <= end);
    const dates = [...new Set(checkins.map(c => c.date))].sort().reverse();
    let start = dates[19] || '1970-01-01';
    let rows = [];
    let mealError = false;
    this.setData({ loadingDays: true });
    try {
      const page = await api.call('list', { start, end });
      rows = page.rows;
      if (page.more) {
        start = rows[rows.length - 1].date;
        rows = rows.filter(r => r.date !== start).concat(await api.list(start));
      }
      if (!append && this.oldest && this.oldest < start) {
        start = this.oldest;
        rows = await api.list(start, end);
      }
    } catch (_) {
      mealError = true;
      rows = [];
      start = dates[19] || '1970-01-01';
    }
    if (this.dayRequest !== token) return;
    const groups = meals.timeline(checkins.filter(c => c.date >= start), rows);
    const last = new Date(start + 'T12:00:00');
    last.setDate(last.getDate() - 1);
    this.olderEnd = meals.dateOf(last);
    // On return from detail refresh only the previously visible dates, never the whole collection.
    const lastGroup = groups[groups.length - 1];
    this.oldest = lastGroup ? lastGroup.date : (append ? this.oldest : '');
    this.setData({
      groups: append ? this.data.groups.concat(groups) : groups,
      hasOlder: start !== '1970-01-01', loadingDays: false, mealError: mealError || (append && this.data.mealError)
    });
  },

  loadOlder() {
    if (!this.data.loadingDays && this.data.hasOlder) return this.loadDays(true);
  },

  retryMeals() { return this.loadDays(false); },

  openMeal(e) {
    wx.navigateTo({ url: '/pages/meal/detail/detail?id=' + e.currentTarget.dataset.id });
  },

  // ====== Month View ======

  buildCalendar() {
    const { currentYear, currentMonth } = this.data;
    const taskMap = this._taskMap || {};
    const allCheckins = this._allCheckins || [];

    const dateStats = {};
    allCheckins.forEach(c => {
      if (!taskMap[c.taskId]) return;
      if (!dateStats[c.date]) dateStats[c.date] = { checkinTaskIds: new Set() };
      dateStats[c.date].checkinTaskIds.add(c.taskId);
    });

    function activeTasksOnDate(dateStr) {
      let count = 0;
      Object.values(taskMap).forEach(t => {
        if (t.startDate <= dateStr && t.endDate >= dateStr) count++;
      });
      return count;
    }

    const firstDay = new Date(currentYear, currentMonth - 1, 1);
    const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
    const startWeekDay = firstDay.getDay();

    const grid = [];
    let row = [];
    let kid = 0;

    for (let i = 0; i < startWeekDay; i++) {
      row.push({ day: '', empty: true, kid: kid++ });
    }

    const todayStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const stats = dateStats[dateStr];
      const checkedCount = stats ? stats.checkinTaskIds.size : 0;
      const totalActive = activeTasksOnDate(dateStr);
      let state = 'none';
      if (checkedCount > 0 && checkedCount >= totalActive && totalActive > 0) state = 'all';
      else if (checkedCount > 0) state = 'partial';

      row.push({ day: d, date: dateStr, state, isToday: dateStr === todayStr, isFuture: dateStr > todayStr, kid: kid++ });

      if (row.length === 7) {
        grid.push(row);
        row = [];
      }
    }

    if (row.length > 0) {
      while (row.length < 7) row.push({ day: '', empty: true, kid: kid++ });
      grid.push(row);
    }

    this.setData({ calendarGrid: grid });
  },

  prevMonth() {
    let { currentYear, currentMonth } = this.data;
    currentMonth--;
    if (currentMonth < 1) { currentMonth = 12; currentYear--; }
    this.setData({
      currentYear, currentMonth,
      monthDisplay: `${currentYear}年${currentMonth}月`,
      selectedDate: '', selectedCheckins: []
    });
    this.buildCalendar();
  },

  nextMonth() {
    let { currentYear, currentMonth } = this.data;
    currentMonth++;
    if (currentMonth > 12) { currentMonth = 1; currentYear++; }
    this.setData({
      currentYear, currentMonth,
      monthDisplay: `${currentYear}年${currentMonth}月`,
      selectedDate: '', selectedCheckins: []
    });
    this.buildCalendar();
  },

  switchView(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ viewMode: mode, selectedDate: '', selectedCheckins: [] });
  },

  tapDate(e) {
    const { date, empty, isFuture } = e.currentTarget.dataset;
    if (empty || isFuture) return;
    return this._selectDate(date);
  },

  _selectDate(date) {
    const token = this.selectedRequest = {};
    const allCheckins = this._allCheckins || [];
    const taskMap = this._taskMap || {};

    const checkinMap = {};
    allCheckins
      .filter(c => c.date === date)
      .forEach(c => { checkinMap[c.taskId] = c; });

    const allTasks = Object.values(taskMap).filter(t =>
      t.startDate <= date && t.endDate >= date
    );

    const displayTasks = allTasks.map(task => {
      const checkin = checkinMap[task._id];
      return {
        taskId: task._id,
        taskName: task.name,
        taskEmoji: task.emoji,
        checkedIn: !!checkin,
        checkin: checkin ? {
          _id: checkin._id,
          description: checkin.description || '',
          displayImages: checkin.images && checkin.images.length
            ? checkin.images
            : (checkin.image ? [checkin.image] : []),
          date: checkin.date,
          isBackfill: checkin.isBackfill
        } : null
      };
    });

    displayTasks.sort((a, b) => {
      if (a.checkedIn && !b.checkedIn) return -1;
      if (!a.checkedIn && b.checkedIn) return 1;
      return 0;
    });

    this.setData({
      selectedDate: date,
      dayMeals: [], dayTotal: 0, dayError: false,
      displayTasks,
      displayCount: displayTasks.length,
      checkedCount: displayTasks.filter(t => t.checkedIn).length,
      selectedCheckins: allCheckins.filter(c => c.date === date).map(c => ({
        ...c,
        displayImages: c.images && c.images.length
          ? c.images
          : (c.image ? [c.image] : []),
        taskName: taskMap[c.taskId] ? taskMap[c.taskId].name : '(已删除)',
        taskEmoji: taskMap[c.taskId] ? taskMap[c.taskId].emoji : '❓'
      }))
    });
    return api.list(date).then(rows => {
      if (this.selectedRequest !== token || this.data.selectedDate !== date) return;
      this.setData({
        dayMeals: rows.map(meals.mealCard).sort((a, b) => b.time.localeCompare(a.time)),
        dayTotal: meals.summary(rows).total
      });
    }).catch(() => {
      if (this.selectedRequest === token) this.setData({ dayError: true });
    });
  },

  deleteRecord(e) {
    const item = e.currentTarget.dataset.item;
    wx.showModal({
      title: '删除记录',
      content: `确定删除 ${item.date}「${item.taskName}」的打卡记录吗？`,
      success: (res) => {
        if (!res.confirm) return;
        db.collection('checkins').doc(item._id).remove()
          .then(() => {
            revokeByActionId(item._id, app.globalData.nickName);
            wx.showToast({ title: '已删除', icon: 'success' });
            this.loadHistory();
          })
          .catch(err => {
            console.error('删除失败', err);
            wx.showToast({ title: '删除失败', icon: 'none' });
          });
      }
    });
  },

  previewImage(e) {
    const { url, urls } = e.currentTarget.dataset;
    if (url) {
      wx.previewImage({ urls: urls || [url], current: url });
    }
  }
});
