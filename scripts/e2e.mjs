/**
 * CozyTag 端到端回归：加载 dist/CozyTag.html，导入真实书签文件，
 * 校验数量、搜索、分类、主题、视图、导出往返、虚拟滚动性能与持久化。
 *
 * 用法：node scripts/e2e.mjs [--headed] [--keep]
 */
import { chromium } from 'playwright';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pageFile = path.join(root, 'dist', 'CozyTag.html');
const srcBookmarks = path.join(root, 'bookmarks_2026_8_9.html');
const shotDir = path.join(root, 'test-output');

const headed = process.argv.includes('--headed');
const keep = process.argv.includes('--keep');

/* ------------------------------ 断言小工具 ------------------------------ */
let pass = 0;
const fails = [];
const step = (s) => console.log(`\n\u001b[36m── ${s}\u001b[0m`);
function check(name, ok, extra = '') {
  if (ok) {
    pass++;
    console.log(`  \u001b[32m✓\u001b[0m ${name}${extra ? `  \u001b[90m${extra}\u001b[0m` : ''}`);
  } else {
    fails.push(name);
    console.log(`  \u001b[31m✗ ${name}\u001b[0m${extra ? `  ${extra}` : ''}`);
  }
}
const eq = (name, actual, expected) => check(name, actual === expected, `实际=${actual} 期望=${expected}`);

/* ------------------------------ 页面探针 ------------------------------ */
// 从页面内部拿状态：应用没有暴露全局，用 DOM + IndexedDB 读
const readDb = async (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('cozytag');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const names = [...db.objectStoreNames];
          const tx = db.transaction(names, 'readonly');
          const out = {};
          let left = names.length;
          for (const n of names) {
            const r = tx.objectStore(n).count();
            r.onsuccess = () => {
              out[n] = r.result;
              if (--left === 0) resolve(out);
            };
            r.onerror = () => reject(r.error);
          }
        };
      })
  );

const visibleCount = (page) => page.locator('#canvas .item').count();
const crumbTotal = async (page) => (await page.locator('#crumbs').innerText()).replace(/\s+/g, ' ').trim();

async function shoot(page, name) {
  await mkdir(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, `${name}.png`), fullPage: false });
}

/* ------------------------------ 主流程 ------------------------------ */
async function main() {
  if (!existsSync(pageFile)) throw new Error('缺少 dist/CozyTag.html，请先 npm run build');
  if (!existsSync(srcBookmarks)) throw new Error('缺少 bookmarks_2026_8_9.html');

  // 先用 Node 侧统计源文件里的真实条目，作为期望值
  const raw = await readFile(srcBookmarks, 'utf8');
  const srcLinks = (raw.match(/<A\s[^>]*HREF=/gi) ?? []).length;
  const srcFolders = (raw.match(/<H3[\s>]/gi) ?? []).length;
  const allSrcHrefs = [...raw.matchAll(/<A\s[^>]*HREF="([^"]*)"/gi)].map((mm) => mm[1]);
  // 与应用一致：parseNetscape 会先 decodeEntities 再 normalizeUrl，
  // 故源文件一侧也需先解码 HTML 实体（如 javascript: 书签里的 &gt;），否则同一链接会算出两种归一化结果。
  const decodeEnt = (str) =>
    str.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code) => {
      const lower = code.toLowerCase();
      if (lower[0] === '#') {
        const num = lower[1] === 'x' ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
        return Number.isFinite(num) ? String.fromCodePoint(num) : m;
      }
      const MAP = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
      return MAP[lower] ?? m;
    });
  // 与 store.normalizeUrl 保持一致：解码实体 → 去 fragment / query → 去尾斜杠 → 小写
  const normUrl = (s) => decodeEnt(s).replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
  const srcUnique = new Set(allSrcHrefs.map(normUrl));
  console.log(
    `源文件：${srcLinks} 条链接（去重后 ${srcUnique.size} 唯一） / ${srcFolders} 个分类 / ${(raw.length / 1048576).toFixed(2)} MB`,
  );

  if (!keep && existsSync(shotDir)) await rm(shotDir, { recursive: true, force: true }).catch(() => {});

  const browser = await chromium.launch({ headless: !headed });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();

  const consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));

  await page.goto(pathToFileURL(pageFile).href, { waitUntil: 'load' });

  /* ---------- 1. 首屏 ---------- */
  step('1. 首屏加载');
  await page.waitForSelector('#boot[hidden]', { timeout: 15000 });
  check('骨架屏已隐藏', true);
  check('顶栏渲染', await page.locator('.topbar .brand__name').isVisible());
  check('空状态提示出现', await page.locator('#empty').isVisible());
  eq('初始书签数为 0', await visibleCount(page), 0);
  await shoot(page, '01-empty');

  /* ---------- 2. 导入 ---------- */
  step('2. 导入 Chrome 书签');
  const t0 = Date.now();
  await page.locator('[data-act="import"]').click();
  await page.waitForSelector('.modal', { timeout: 5000 });
  await page.setInputFiles('.modal input[type="file"]', srcBookmarks);
  // 等待解析完成：导入树出现
  await page.waitForSelector('.modal .tree__row', { timeout: 60000 });
  const parseMs = Date.now() - t0;
  check('解析完成并显示可勾选树', true, `${parseMs} ms`);
  await shoot(page, '02-import-tree');

  const confirmBtn = page.locator('.modal .modal__foot button.btn--primary').last();
  await confirmBtn.click();

  // 等待导入结束（模态关闭 + 数据落库）
  await page.waitForSelector('.overlay', { state: 'detached', timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll('#canvas .item').length > 0, null, { timeout: 60000 });
  const importMs = Date.now() - t0;
  console.log(`  导入总耗时 ${importMs} ms`);

  const counts = await readDb(page);
  console.log(`  IndexedDB: ${JSON.stringify(counts)}`);
  eq('入库书签数 = 源文件去重后唯一链接数', counts.bookmarks, srcUnique.size);
  check('分类已入库', counts.folders > 0, `folders=${counts.folders}`);
  check('图标已入库', counts.icons > 0, `icons=${counts.icons}`);

  // 无静默丢数据：DB 中每条链接都来自源文件，源文件每条唯一链接也都已入库（仅做内部去重）
  const dbUrls = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('cozytag');
        req.onsuccess = () => {
          const tx = req.result.transaction('bookmarks', 'readonly');
          const out = [];
          const cur = tx.objectStore('bookmarks').openCursor();
          cur.onsuccess = () => {
            const c = cur.result;
            if (c) {
              out.push(c.value.url);
              c.continue();
            } else resolve(out);
          };
          cur.onerror = () => resolve(out);
        };
        req.onerror = () => resolve([]);
      }),
  );
  const dbSet = new Set(dbUrls.map(normUrl));
  let phantom = 0;
  for (const u of dbSet) if (!srcUnique.has(u)) phantom++;
  let lost = 0;
  for (const u of srcUnique) if (!dbSet.has(u)) lost++;
  check('无凭空新增的链接', phantom === 0, `异常 ${phantom}`);
  check('源文件唯一链接全部入库（仅去重，无丢失）', lost === 0, `缺失 ${lost}`);

  const footText = (await page.locator('#sidebar-foot').innerText()).replace(/\s+/g, ' ');
  check('侧栏统计显示书签总数', footText.includes(String(counts.bookmarks)), footText);
  await shoot(page, '03-imported');

  /* ---------- 3. 虚拟滚动 ---------- */
  step('3. 虚拟滚动');
  const domCount = await visibleCount(page);
  check('DOM 节点池远小于数据量', domCount > 0 && domCount < 200, `渲染 ${domCount} / 数据 ${srcLinks}`);

  const scrollStart = Date.now();
  for (let i = 1; i <= 12; i++) {
    await page.locator('#scroller').evaluate((el, i) => el.scrollTo(0, i * 2400), i);
    await page.waitForTimeout(30);
  }
  const scrollMs = Date.now() - scrollStart;
  check('连续滚动无异常', true, `12 次跳转共 ${scrollMs} ms`);
  const afterScrollDom = await visibleCount(page);
  check('滚动后节点池仍受控', afterScrollDom < 200, `${afterScrollDom} 个节点`);
  await page.locator('#scroller').evaluate((el) => el.scrollTo(0, 0));

  /* ---------- 4. 搜索 ---------- */
  step('4. 搜索');
  const input = page.locator('.search__input');
  await input.fill('github');
  await page.waitForTimeout(300);
  const hitCrumb = await crumbTotal(page);
  const hits = await page.evaluate(() => document.querySelectorAll('#canvas .item').length);
  check('搜索 github 有结果', hits > 0, `面包屑：${hitCrumb}`);
  const marked = await page.locator('#canvas .item mark').count();
  check('命中关键词高亮', marked > 0, `${marked} 处高亮`);
  await shoot(page, '04-search');

  await input.fill('zzzz-绝不可能存在的关键词-zzzz');
  await page.waitForTimeout(300);
  check('无结果时显示空状态', await page.locator('#empty').isVisible());

  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  eq('Esc 清空搜索框', await input.inputValue(), '');

  /* ---------- 5. 分类导航 ---------- */
  step('5. 分类导航');
  const folderRows = page.locator('#sidebar .nav-item[data-kind="folder"]');
  const folderTotal = await folderRows.count();
  check('侧栏渲染分类树', folderTotal > 0, `${folderTotal} 个一级分类`);
  const firstFolder = folderRows.first();
  const folderLabel = (await firstFolder.locator('.nav-item__label').innerText()).trim();
  await firstFolder.locator('.nav-item__label').click();
  await page.waitForTimeout(300);
  const inFolder = await crumbTotal(page);
  check('点击分类切换作用域', inFolder.includes(folderLabel), `${folderLabel} → ${inFolder}`);
  const folderItems = await visibleCount(page);
  check('分类内有书签', folderItems > 0, `渲染 ${folderItems} 条`);
  await shoot(page, '05-folder');

  // 智能视图
  for (const [v, name] of [['recent', '最近添加'], ['favorite', '星标'], ['unsorted', '未分类']]) {
    const row = page.locator(`#sidebar .nav-item[data-kind="smart"][data-value="${v}"]`);
    if (!(await row.count())) continue;
    await row.locator('.nav-item__label').click();
    await page.waitForTimeout(200);
    check(`智能视图「${name}」可切换`, (await crumbTotal(page)).includes(name), await crumbTotal(page));
  }

  /* ---------- 6. 视图切换 ---------- */
  step('6. 视图切换');
  for (const v of ['list', 'compact', 'grid']) {
    await page.locator(`[data-view="${v}"]`).click();
    await page.waitForTimeout(180);
    const cls = await page.locator('.content').getAttribute('class');
    check(`切换到 ${v} 视图`, (cls ?? '').includes(`view-${v}`), cls ?? '');
  }

  /* ---------- 7. 主题 ---------- */
  step('7. 主题切换');
  const themeBtn = page.locator('[data-act="theme"]');
  const seen = new Set();
  const modes = [];
  for (let i = 0; i < 3; i++) {
    await themeBtn.click();
    await page.waitForTimeout(260);
    seen.add(await page.evaluate(() => document.documentElement.dataset.theme));
    modes.push(await page.evaluate(() => localStorage.getItem('cozytag.theme')));
  }
  check('三轮切换覆盖亮/暗', seen.has('light') && seen.has('dark'), [...seen].join(','));
  check('主题模式写入 localStorage', modes.every(Boolean) && new Set(modes).size === 3, modes.join(' → '));
  // 停在 dark，便于校验刷新后是否保持
  for (let i = 0; i < 3; i++) {
    if ((await page.evaluate(() => localStorage.getItem('cozytag.theme'))) === 'dark') break;
    await themeBtn.click();
    await page.waitForTimeout(260);
  }
  eq('可稳定停在暗色', await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await shoot(page, '06-theme');

  /* ---------- 8. 命令面板 ---------- */
  step('8. 命令面板');
  await page.keyboard.press('Control+k');
  await page.waitForSelector('.palette', { timeout: 4000 });
  check('Ctrl+K 打开命令面板', true);
  await page.locator('.palette__input').fill('导出');
  await page.waitForTimeout(200);
  const paletteRows = await page.locator('.palette__item').count();
  check('命令面板可搜索', paletteRows > 0, `${paletteRows} 项`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.palette', { state: 'detached', timeout: 4000 });
  check('Esc 关闭命令面板', true);

  /* ---------- 9. 全选与批量条 ---------- */
  step('9. 选择与批量操作');
  await page.locator('#btn-select').click();
  await page.waitForTimeout(200);
  const selOpen = await page.locator('#selbar.is-open').count();
  check('全选后批量条弹出', selOpen === 1);
  const selText = await page.locator('.selbar__count').innerText();
  check('批量条显示选中数', /\d/.test(selText), selText);
  await shoot(page, '07-selection');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  eq('Esc 取消选择', await page.locator('#selbar.is-open').count(), 0);

  /* ---------- 10. 导出往返 ---------- */
  step('10. 导出往返');
  // 回到全部书签
  await page.locator('#sidebar .nav-item[data-kind="smart"][data-value="all"] .nav-item__label').click();
  await page.waitForTimeout(300);
  await page.locator('[data-act="export"]').click();
  await page.waitForSelector('.modal .tree__row', { timeout: 30000 });
  const exportSummary = (await page.locator('.modal .field__hint').first().innerText()).trim();
  console.log(`  导出预览：${exportSummary}`);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    page.locator('.modal .modal__foot button.btn--primary').last().click(),
  ]);
  await mkdir(shotDir, { recursive: true });
  const outFile = path.join(shotDir, 'exported.html');
  await download.saveAs(outFile);
  const exported = await readFile(outFile, 'utf8');
  const outLinks = (exported.match(/<A\s[^>]*HREF=/gi) ?? []).length;
  const outFolders = (exported.match(/<H3[\s>]/gi) ?? []).length;
  eq('导出链接数与导入一致', outLinks, counts.bookmarks);
  check('导出保留分类结构', outFolders > 0, `${outFolders} 个 H3`);
  check('导出为标准 Netscape 头', exported.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>'), exported.slice(0, 40));
  check('导出含图标数据', exported.includes('ICON="data:image'), '');

  /* ---------- 11. 持久化 ---------- */
  step('11. 刷新后持久化');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#boot[hidden]', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelectorAll('#canvas .item').length > 0, null, { timeout: 30000 });
  const after = await readDb(page);
  eq('刷新后书签数不变', after.bookmarks, counts.bookmarks);
  eq('刷新后主题保持暗色', await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  const viewAfter = await page.locator('.content').getAttribute('class');
  check('刷新后视图模式保持', (viewAfter ?? '').includes('view-grid'), viewAfter ?? '');
  await shoot(page, '08-reload');

  /* ---------- 12. 控制台 ---------- */
  step('12. 控制台');
  const realErrors = consoleErrors.filter((t) => !/favicon|net::ERR_FILE_NOT_FOUND/i.test(t));
  check('无 JS 运行时错误', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  // 不显式 await browser.close()：沙箱环境下关闭浏览器可能挂起，导致后续汇总与退出码无法执行。
  // 直接交由 process.exit 强制退出，浏览器子进程会一并被回收。
  const ok = fails.length === 0;

  /* ---------- 汇总 ---------- */
  console.log(`\n\u001b[1m结果：${pass} 项通过，${fails.length} 项失败\u001b[0m`);
  if (fails.length) {
    for (const f of fails) console.log(`  \u001b[31m- ${f}\u001b[0m`);
  }
  console.log(`截图目录：${shotDir}`);

  // 结果落盘为 JSON，便于稳定校验（stdout 在沙箱下捕获不稳定）
  writeFileSync(
    'e2e-result.json',
    JSON.stringify({ pass, fail: fails.length, fails, exit: ok ? 0 : 1 }, null, 2),
    'utf8',
  );
  // 用显式退出码收尾：成功时稳定返回 0
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('\n\u001b[31m测试异常终止：\u001b[0m', err);
  process.exitCode = 1;
});
