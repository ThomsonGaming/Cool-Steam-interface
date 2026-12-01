// Renders build/icon.svg to a multi-size Windows .ico (PNG-compressed entries).
// Run: node build/make-ico.js   (needs Playwright; only used when the icon changes)
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const svg = fs.readFileSync(path.join(__dirname, 'icon.svg'), 'utf8');
  const browser = await chromium.launch();
  const pngs = [];
  for (const s of sizes) {
    const page = await browser.newPage({ viewport: { width: s, height: s } });
    await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg.replace('width="1024" height="1024"', `width="${s}" height="${s}"`)}`);
    pngs.push(await page.screenshot({ omitBackground: true }));
    await page.close();
  }
  await browser.close();
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(pngs[i].length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), Buffer.concat([header, ...pngs]));
  console.log('wrote build/icon.ico', sizes.join(','));
})();
