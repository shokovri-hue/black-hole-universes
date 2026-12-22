'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'index.html');
const targetDir = path.join(__dirname, 'app');
const target = path.join(targetDir, 'index.html');

if (!fs.existsSync(source)) {
  console.error('Не найден собранный index.html: ' + source);
  process.exit(1);
}

const html = fs.readFileSync(source, 'utf8');
if (!html.includes('НАЧАЛО') || !html.includes('BlackHoleUniverses')) {
  console.error('index.html не похож на собранную игру НАЧАЛО.');
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(source, target);
console.log('desktop/app/index.html подготовлен: ' + fs.statSync(target).size + ' байт');
