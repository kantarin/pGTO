const puppeteer = require('puppeteer-core');
const chromium = require('@sparticuz/chromium').default;
const path = require('path');

(async () => {
  const exe = await chromium.executablePath();
  console.log('exe', exe);
  const browser = await puppeteer.launch({
    args: [...chromium.args, '--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--single-process'],
    dumpio: true,
    executablePath: exe,
    headless: 'shell',
    defaultViewport: { width: 1512, height: 900 },
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const url = process.argv[2] || 'http://127.0.0.1:8731/index.html';
  await page.goto(url, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 700));
  const out = process.argv[3] || 'shot.png';
  await page.screenshot({ path: out });
  console.log('saved', out, 'errors:', errs.length ? errs : 'none');
  await browser.close();
})();
