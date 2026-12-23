const types = [
  { key: 'breakfast', icon: '🍳', name: '早餐' },
  { key: 'lunch', icon: '🍱', name: '午餐' },
  { key: 'dinner', icon: '🍲', name: '晚餐' },
  { key: 'snack', icon: '🍪', name: '加餐' }
];

function modeFor(draft) {
  if (!draft.beforeImage) return '';
  if (draft.afterImage) return 'before_after';
  if (draft.allEaten) return 'all_eaten';
  return (draft.description || '').trim() ? 'described' : '';
}

function summary(meals) {
  const slots = types.map(type => ({ ...type, kcal: null }));
  let total = 0;
  meals.forEach(meal => {
    const slot = slots.find(s => s.key === meal.mealType);
    slot.kcal = (slot.kcal || 0) + meal.totalCalories;
    total += meal.totalCalories;
  });
  return { total, slots };
}

function clock(d) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function dateOf(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-');
}

function mealCard(row) {
  const type = types.find(t => t.key === row.mealType);
  return {
    _id: row._id, date: row.date, time: row.mealTime, isMeal: true,
    title: type.icon + ' ' + type.name, kcal: row.totalCalories,
    image: row.beforeImage, foods: (row.items || []).map(x => x.name).join('、')
  };
}

function timeline(checkins, meals) {
  const days = {};
  function group(date) {
    if (!days[date]) days[date] = {
      date, weekday: '周' + '日一二三四五六'[new Date(date + 'T12:00:00').getDay()],
      checkins: [], total: 0, hasMeals: false
    };
    return days[date];
  }
  checkins.forEach(row => {
    const time = row.createTime ? clock(new Date(row.createTime)) : '';
    group(row.date).checkins.push({ ...row, time });
  });
  meals.forEach(row => {
    const day = group(row.date);
    day.total += row.totalCalories;
    day.hasMeals = true;
    day.checkins.push(mealCard(row));
  });
  return Object.keys(days).sort().reverse().map(date => {
    days[date].checkins.sort((a, b) => b.time.localeCompare(a.time));
    return days[date];
  });
}

module.exports = { types, modeFor, summary, timeline, mealCard, clock, dateOf };
