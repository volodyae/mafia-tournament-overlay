#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const raw = fs.readFileSync(0, 'utf8');
if (!raw.trim()) {
  console.error('Empty patch payload on stdin');
  process.exit(1);
}

const spec = JSON.parse(raw);
const staged = new Map();

function readCurrent(relPath) {
  if (staged.has(relPath)) return staged.get(relPath);
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) throw new Error(`File not found: ${relPath}`);
  return fs.readFileSync(abs, 'utf8');
}

for (const op of (spec.ops || [])) {
  const rel = op.file;
  if (!rel || rel.includes('..')) throw new Error(`Invalid file path: ${rel}`);

  if (op.action === 'write') {
    staged.set(rel, op.content);
  } else if (op.action === 'replace') {
    const src = readCurrent(rel);
    const normSrc = src.replace(/\r\n/g, '\n');
    const find = op.find.replace(/\r\n/g, '\n');
    const replace = op.replace.replace(/\r\n/g, '\n');
    const idx = normSrc.indexOf(find);
    if (idx === -1) {
      throw new Error(`Anchor not found in ${rel} [${op.label || 'unnamed'}]`);
    }
    const secondIdx = normSrc.indexOf(find, idx + find.length);
    if (secondIdx !== -1 && !op.allowMultiple) {
      throw new Error(`Ambiguous anchor (matches >1 times) in ${rel} [${op.label || 'unnamed'}]`);
    }
    const updated = op.allowMultiple
      ? normSrc.split(find).join(replace)
      : normSrc.slice(0, idx) + replace + normSrc.slice(idx + find.length);
    staged.set(rel, updated);
  } else {
    throw new Error(`Unknown op action: ${op.action}`);
  }
}

// Проверяем синтаксис всех JS-файлов во временных файлах ДО перезаписи оригиналов
const tmpFiles = [];
try {
  for (const [rel, content] of staged.entries()) {
    if (rel.endsWith('.js')) {
      const tmp = path.join('/tmp', `maflegend_check_${ process.pid }_${ path.basename(rel) }`);
      fs.writeFileSync(tmp, content, 'utf8');
      tmpFiles.push(tmp);
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'inherit' });
    }
  }
} finally {
  for (const t of tmpFiles) {
    try { fs.unlinkSync(t); } catch (_) {}
  }
}

// Атомарно записываем все проверенные файлы
for (const [rel, content] of staged.entries()) {
  const abs = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  console.log(`✓ Applied: ${rel}`);
}
console.log(`✅ Patch transaction complete (${staged.size} file(s)).`);
