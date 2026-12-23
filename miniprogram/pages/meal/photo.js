// Redraw instead of copying the source file so EXIF location is not forwarded.
async function choosePhoto(page) {
  const { tempFiles } = await wx.chooseMedia({
    count: 1, mediaType: ['image'], sourceType: ['camera', 'album'], sizeType: ['compressed']
  });
  const canvas = await new Promise(resolve => {
    page.createSelectorQuery().select('#photoCanvas').node(res => resolve(res && res.node)).exec();
  });
  if (!canvas) throw Error('无法处理照片，请重新进入页面');
  const img = canvas.createImage();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(Error('无法读取这张照片'));
    img.src = tempFiles[0].tempFilePath;
  });
  const fs = wx.getFileSystemManager();
  for (const [max, quality] of [[1280, 0.82], [1024, 0.7], [768, 0.6]]) {
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { tempFilePath } = await wx.canvasToTempFilePath({
      canvas, fileType: 'jpg', quality, destWidth: canvas.width, destHeight: canvas.height
    });
    if (fs.statSync(tempFilePath).size <= 350000) return tempFilePath;
  }
  throw Error('照片过大，请裁剪后重试');
}
module.exports = { choosePhoto };
