import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'chrome-launcher';
import { mkdir, writeFile } from 'node:fs/promises';
const url = process.argv[2] || 'http://localhost:3000/';
const destination = process.argv[3] || 'tmp/audits';
await mkdir(destination, { recursive: true });
for (const mode of ['mobile', 'desktop']) {
  const chrome = await launch({
    ...(process.env.CHROMIUM_PATH ? { chromePath: process.env.CHROMIUM_PATH } : {}),
    chromeFlags: ['--headless=new', '--disable-dev-shm-usage'],
  });
  try {
    const result = await lighthouse(
      url,
      {
        port: chrome.port,
        output: ['html', 'json'],
        logLevel: 'error',
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      },
      mode === 'desktop' ? desktopConfig : undefined,
    );
    if (!result || result.lhr.runtimeError)
      throw new Error(result?.lhr.runtimeError?.message || 'Audit failed');
    if (result.lhr.configSettings.formFactor !== mode)
      throw new Error('Unexpected Lighthouse profile');
    await writeFile(`${destination}/${mode}.html`, result.report[0]);
    await writeFile(`${destination}/${mode}.json`, result.report[1]);
    const scores = Object.fromEntries(
      Object.entries(result.lhr.categories).map(([key, category]) => [
        key,
        Math.round(category.score * 100),
      ]),
    );
    const failed = Object.values(result.lhr.audits)
      .filter((a) => a.score !== null && a.score < 1)
      .map((a) => ({ id: a.id, title: a.title, score: a.score, value: a.displayValue }));
    console.info(
      JSON.stringify({ mode, url: result.lhr.finalDisplayedUrl, scores, failed }, null, 2),
    );
  } finally {
    await chrome.kill();
  }
}
