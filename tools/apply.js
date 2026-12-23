#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = process.cwd();
const raw = fs.readFileSync(0, 'utf8').trim();
if (!raw) process.exit(0);

const parsed = JSON.parse(raw);
const ops = Array.isArray(parsed)
  ? parsed
  : (parsed.operations || parsed.ops || parsed.files || []);

if (!ops.length) {
  console.error('apply.js error: 0 operations received.');
  process.exit(1);
}

const backups = new Map();
function remember(rel) {
  const abs = path.join(root, rel);
  if (!backups.has(rel)) {
    backups.set(rel, fs.existsSync(abs) ? fs.readFileSync(abs) : null);
  }
}

try {
  for (const op of ops) {
    const abs = path.join(root, op.file);
    const act = op.action || op.op;
    if (act !== 'replace' && act !== 'write') throw new Error('Invalid action in apply.js: ' + act);
    op.action = act;
    if (op.action === 'replace') {
      if (!fs.existsSync(abs)) throw new Error('File not found: ' + op.file);
      const cur = fs.readFileSync(abs, 'utf8');
      if (!cur.includes(op.find)) {
        throw new Error('Anchor not found in ' + op.file + ' [' + (op.label || 'replace') + ']');
      }
    }
  }

  const jsToCheck = new Set();
  for (const op of ops) {
    const abs = path.join(root, op.file);
    remember(op.file);
    if (op.action === 'write') {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, op.content, 'utf8');
    } else if (op.action === 'replace') {
      const cur = fs.readFileSync(abs, 'utf8');
      fs.writeFileSync(abs, cur.replace(op.find, op.replace), 'utf8');
    }
    if (op.file.endsWith('.js')) jsToCheck.add(abs);
  }

  for (const jsAbs of jsToCheck) {
    execFileSync(process.execPath, ['--check', jsAbs], { stdio: 'pipe' });
  }
  console.log('Patch transaction complete (' + ops.length + ' operation(s)).');
} catch (err) {
  for (const [rel, buf] of backups.entries()) {
    const abs = path.join(root, rel);
    if (buf === null) {
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } else {
      fs.writeFileSync(abs, buf);
    }
  }
  console.error('Rolled back patch:', err.message);
  process.exit(1);
}
