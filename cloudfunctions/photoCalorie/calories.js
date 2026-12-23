/** 独立部署的小程序与云函数各保留一份，tests/meals.test.js 校验一致性。 */
function calculate(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 40) throw Error('请保留 1 到 40 项食物');
  let grams = 0;
  let totalCalories = 0;
  const items = rows.map(row => {
    const name = typeof row.name === 'string' && row.name.trim();
    const { consumedWeight, kcalPer100g } = row;
    if (!name || name.length > 40) throw Error('请填写食物名称，最多 40 个字');
    if (!Number.isFinite(consumedWeight) || consumedWeight < 0.1 || consumedWeight > 10000)
      throw Error('请填写 0.1 到 10000 克的摄入重量');
    if (!Number.isFinite(kcalPer100g) || kcalPer100g < 0 || kcalPer100g > 900)
      throw Error('每 100 克热量应为 0 到 900 kcal');
    const g = Math.round(consumedWeight * 10);
    const density = Math.round(kcalPer100g * 10);
    const calories = Math.round(g * density / 10000);
    grams += g;
    totalCalories += calories;
    const item = {
      name, consumedWeight: g / 10, kcalPer100g: density / 10,
      calories, manualEdited: row.manualEdited === true
    };
    for (const key of ['beforeWeight', 'remainingWeight']) {
      if (Number.isFinite(row[key]) && row[key] >= 0 && row[key] <= 10000) item[key] = row[key];
    }
    return item;
  });
  return { items, totalCalories, totalWeight: grams / 10 };
}
module.exports = { calculate };
