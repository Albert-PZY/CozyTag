/**
 * 把 Astro 产出的 dist/ 合并成一个自包含的 HTML 文件。
 *
 * Astro 已经通过 build.inlineStylesheets='always' 内联了 CSS，
 * 这里只需要把入口 JS（assets/cozytag.[hash].js）塞回 <script type="module">，
 * 再清理掉 modulepreload / 空的 assets 目录，得到可直接双击打开的 CozyTag.html。
 */
import { readFile, writeFile, rm, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const entryHtml = path.join(dist, 'index.html');
const outHtml = path.join(dist, 'CozyTag.html');

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

/** 把内容塞进 HTML 时，避免其中的 </script> 提前闭合标签 */
const guard = (code) => code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

async function main() {
  if (!existsSync(entryHtml)) {
    console.error('[bundle] 找不到 dist/index.html，请先执行 astro build');
    process.exitCode = 1;
    return;
  }

  let html = await readFile(entryHtml, 'utf8');
  const before = Buffer.byteLength(html);

  // 1) 内联所有本地 <script type="module" src="...">
  const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*><\/script>/gi;
  const inlined = [];
  const tasks = [];

  html = html.replace(scriptRe, (tag, src) => {
    if (/^(https?:)?\/\//i.test(src) || src.startsWith('data:')) return tag; // 外链保留
    const file = path.join(dist, src.replace(/^\//, ''));
    const token = `\u0000SCRIPT_${inlined.length}\u0000`;
    inlined.push(token);
    tasks.push(
      readFile(file, 'utf8').then(
        (code) => ({ token, code, file, ok: true }),
        () => ({ token, code: '', file, ok: false })
      )
    );
    return token;
  });

  const results = await Promise.all(tasks);
  for (const r of results) {
    if (!r.ok) {
      console.warn(`[bundle] 跳过（读不到）：${path.relative(dist, r.file)}`);
      html = html.replace(r.token, '');
      continue;
    }
    const size = Buffer.byteLength(r.code);
    console.log(`[bundle] 内联脚本 ${path.relative(dist, r.file)}  ${kb(size)}`);
    // 用替换函数而非替换字符串，避免代码里的 $&、$1、$$ 等被 String.replace 当成特殊模式解释
    const replacement = `<script type="module">${guard(r.code)}</script>`;
    html = html.replace(r.token, () => replacement);
  }

  // 2) 内联遗留的 <link rel="stylesheet">（正常情况下 Astro 已内联，这里兜底）
  const linkRe = /<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi;
  const links = html.match(linkRe) ?? [];
  for (const tag of links) {
    const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || /^(https?:)?\/\//i.test(href)) continue;
    const file = path.join(dist, href.replace(/^\//, ''));
    try {
      const css = await readFile(file, 'utf8');
      console.log(`[bundle] 内联样式 ${path.relative(dist, file)}  ${kb(Buffer.byteLength(css))}`);
      const style = `<style>${css}</style>`;
      html = html.replace(tag, () => style);
    } catch {
      console.warn(`[bundle] 跳过（读不到）：${href}`);
    }
  }

  // 3) 清掉 modulepreload / prefetch —— 单文件里没有外部资源可预载
  html = html.replace(/<link\b[^>]*\brel=["'](?:modulepreload|preload|prefetch)["'][^>]*>/gi, '');

  await writeFile(outHtml, html, 'utf8');
  // index.html 与单文件版保持一致，直接双击 dist/index.html 也能用
  await writeFile(entryHtml, html, 'utf8');

  // 4) 资源已全部内联，清掉 assets 与 Astro 的 SSR 中间产物，保持 dist 干净
  const junk = ['assets', 'pages', 'chunks', 'renderers.mjs', 'entry.mjs', '_astro'];
  for (const name of junk) {
    const target = path.join(dist, name);
    if (!existsSync(target)) continue;
    try {
      await rm(target, { recursive: true, force: true });
    } catch {
      /* 某些环境会包装 fs.rm，报错但实际已删除，下面统一以是否存在为准 */
    }
    console.log(existsSync(target) ? `[bundle] 清理 dist/${name} 未成功（不影响产物）` : `[bundle] 已清理 dist/${name}`);
  }

  const after = (await stat(outHtml)).size;
  console.log(`[bundle] 完成：dist/CozyTag.html  ${kb(after)}（HTML 原始 ${kb(before)}）`);

  const remainingRef = /(?:src|href)=["'](?!data:|https?:|#|mailto:)[^"']+\.(?:js|css)["']/i.exec(html);
  if (remainingRef) {
    console.warn(`[bundle] 注意：仍存在外部引用 ${remainingRef[0]}`);
  } else {
    console.log('[bundle] 校验通过：无任何外部 js/css 引用，可离线单文件分发。');
  }
}

main().catch((err) => {
  console.error('[bundle] 失败：', err);
  process.exitCode = 1;
});
