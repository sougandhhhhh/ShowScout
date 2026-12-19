/**
 * ShowScout Responsive & Overflow QA Harness
 * Usage:
 *   BASE_URL=http://127.0.0.1:4321 node tests/responsive-qa.mjs
 *   (or after `pnpm add -D playwright @axe-core/playwright && npx playwright install chromium`)
 */
const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4321').replace(/\/+$/, '');
const ROUTES = ['/', '/movies?city=kochi', '/theatres?city=kochi', '/compare?city=kochi', '/about', '/terms', '/privacy'];
const VIEWPORTS = [
  { name: 'iphone-se-320', width: 320, height: 568 },
  { name: 'iphone-se-375', width: 375, height: 667 },
  { name: 'iphone-14-390', width: 390, height: 844 },
  { name: 'pixel-412', width: 412, height: 915 },
  { name: 'iphone-pro-max-430', width: 430, height: 932 },
  { name: 'ipad-mini-768', width: 768, height: 1024 },
  { name: 'ipad-pro-1024', width: 1024, height: 1366 },
  { name: 'laptop-1280', width: 1280, height: 720 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'fhd-1920', width: 1920, height: 1080 },
  { name: 'qhd-2560', width: 2560, height: 1440 },
  { name: '4k-3840', width: 3840, height: 2160 },
];
const THEMES = ['dark', 'light'];

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error(
    'Playwright is not installed yet. Install it locally with:\n  pnpm add -D playwright && npx playwright install chromium',
  );
  process.exit(1);
}

const browser = await chromium.launch();
let failures = 0;

try {
  for (const theme of THEMES) {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      await ctx.addInitScript((t) => {
        try {
          localStorage.setItem('showscout-theme', t);
          localStorage.setItem('showscout_location_chosen_day', new Date().toISOString().slice(0, 10));
        } catch {}
      }, theme);
      const page = await ctx.newPage();
      const errors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      page.on('pageerror', (err) => errors.push(err.message));

      for (const route of ROUTES) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(() => {
          const doc = document.documentElement;
          const offenders = [];
          if (doc.scrollWidth > doc.clientWidth + 1) {
            for (const el of document.querySelectorAll('body *')) {
              if (el.scrollWidth > el.clientWidth + 2) {
                offenders.push(`${el.tagName}.${String(el.className).slice(0, 40)}`);
                if (offenders.length >= 5) break;
              }
            }
          }
          return {
            scrollWidth: doc.scrollWidth,
            clientWidth: doc.clientWidth,
            offenders,
          };
        });

        if (overflow.scrollWidth > overflow.clientWidth + 1 || errors.length > 0) {
          failures += 1;
          console.error(
            `FAIL [${theme}] ${vp.name} ${route} overflow=${overflow.scrollWidth}/${overflow.clientWidth} offenders=${overflow.offenders.join(',')} errors=${errors.length}`,
          );
          errors.length = 0;
        } else {
          console.log(`PASS [${theme}] ${vp.name} ${route}`);
        }
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}

process.exit(failures > 0 ? 1 : 0);
