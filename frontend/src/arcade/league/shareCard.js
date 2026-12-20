/*
  The result as a picture to share (owner request of 2026-12-20): drawn on this device, sent nowhere by the website.
  The phone's share sheet when it takes pictures, else a download.
*/
const SIZE = 1080;
const loadImage = (src) => new Promise((resolve) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => resolve(null); image.src = src; });

async function drawCard({ rtl, icon, lines }) {
  await document.fonts?.ready;
  const art = await loadImage(icon);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE; canvas.height = SIZE;
  const c = canvas.getContext('2d');
  const sky = c.createLinearGradient(0, 0, 0, SIZE);
  sky.addColorStop(0, '#133149'); sky.addColorStop(1, '#07111A');
  c.fillStyle = sky; c.fillRect(0, 0, SIZE, SIZE);
  c.strokeStyle = '#B6F23A'; c.lineWidth = 8; c.strokeRect(36, 36, SIZE - 72, SIZE - 72);
  if (art) { const height = 300; const width = (art.naturalWidth / art.naturalHeight) * height; c.drawImage(art, (SIZE - width) / 2, 90, width, height); }
  c.textAlign = 'center'; c.direction = rtl ? 'rtl' : 'ltr';
  const family = getComputedStyle(document.querySelector('.arcade') ?? document.body).fontFamily;
  for (const { text, y, size, color } of lines) {
    c.fillStyle = color; c.font = `700 ${size}px ${family}`;
    c.fillText(text, SIZE / 2, y, SIZE - 140);
  }
  return new Promise((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png'); });
}

export async function shareResult({ language, icon, nickname, game, level, points, place }) {
  const en = language === 'en';
  const blob = await drawCard({ rtl: !en, icon, lines: [
    { text: nickname, y: 480, size: 64, color: '#FFFFFF' },
    { text: `${game} · ${level}`, y: 560, size: 46, color: '#B8C7D1' },
    { text: String(points), y: 750, size: 190, color: '#B6F23A' },
    { text: en ? 'points out of 1000' : 'نقطة من 1000', y: 820, size: 42, color: '#B8C7D1' },
    ...(place ? [{ text: en ? `Place ${place} on the leaderboard` : `المركز ${place} في لوحة الصدارة`, y: 910, size: 52, color: '#F2C94C' }] : []),
    { text: 'robotactic.info/arcade', y: 990, size: 38, color: '#FFFFFF' },
  ] });
  const file = new File([blob], 'robotactic-result.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (error) { if (error.name === 'AbortError') return; } // closed by the player; anything else: download
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = file.name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
