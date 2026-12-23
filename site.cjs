'use strict';

const fs = require('fs');
const path = require('path');

const root = __dirname;
const args = process.argv.slice(2);
const cmd = args[0] || 'bundle';

function inlineHtml(srcPath, outPath) {
  const srcDir = path.dirname(srcPath);
  let html = fs.readFileSync(srcPath, 'utf8');
  const css = fs.readFileSync(path.join(srcDir, 'style.css'), 'utf8');
  const js = fs.readFileSync(path.join(srcDir, 'game.js'), 'utf8');

  const linkRe = /<link\s+rel="stylesheet"\s+href="style\.css"\s*>/;
  if (!linkRe.test(html)) throw new Error('style.css link not found in ' + srcPath);
  html = html.replace(linkRe, () => '<style>' + css + '</style>');

  const scriptRe = /<script\s+src="game\.js"\s*><\/script>/;
  if (!scriptRe.test(html)) throw new Error('game.js script not found in ' + srcPath);
  html = html.replace(scriptRe, () => '<script>' + js + '</script>');

  fs.writeFileSync(outPath, html, 'utf8');
  console.log('bundled ' + outPath + ' (' + Buffer.byteLength(html, 'utf8') + ' bytes)');
}

function checkHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const must = [
    ['utf8 meta', /<meta\s+charset="utf-8"/i],
    ['title', /<title>.*НАЧАЛО.*<\/title>/],
    ['toolbar', /id="toolSelect"/],
    ['inline script', /<script>[\s\S]*function init\(\)/],
    ['inline style', /<style>[\s\S]*:root/],
  ];
  let ok = true;
  for (const [name, re] of must) {
    const pass = re.test(html);
    console.log((pass ? 'OK   ' : 'FAIL ') + name);
    if (!pass) ok = false;
  }
  if (!ok) process.exit(1);
}

if (cmd === 'bundle') {
  const src = args[1] ? path.resolve(root, args[1]) : path.join(root, 'src', 'index.html');
  const out = args[2] ? path.resolve(root, args[2]) : path.join(root, 'index.html');
  inlineHtml(src, out);
} else if (cmd === 'check') {
  const file = args[1] ? path.resolve(root, args[1]) : path.join(root, 'index.html');
  checkHtml(file);
} else {
  console.error('usage: node site.cjs bundle [src/index.html] [index.html] | check [index.html]');
  process.exit(1);
}
