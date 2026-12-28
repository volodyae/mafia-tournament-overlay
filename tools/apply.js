#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = process.cwd();
const raw = fs.readFileSync(0, 'utf8');
const parsed = JSON.parse(raw);
const ops = Array.isArray(parsed) ? parsed : (parsed.operations || parsed.ops || parsed.files || []);
if (!ops.length) {
  console.error('No patch operations provided');
  process.exit(1);
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count++;
    pos = idx + needle.length;
  }
  return count;
}

const simulated = new Map();
const backups = new Map();
const createdFiles = new Set();
const touchedJs = new Set();

function readCurrent(rel) {
  if (simulated.has(rel)) return simulated.get(rel);
  const abs = path.resolve(ROOT, rel);
  if (!fs.existsSync(abs)) return null;
  const txt = fs.readFileSync(abs, 'utf8');
  simulated.set(rel, txt);
  return txt;
}

for (const op of ops) {
  const act = op.action || op.op;
  const lbl = op.label || act;
  if (act !== 'replace' && act !== 'write' && act !== 'replace_between') {
    throw new Error('Invalid action in apply.js: ' + act);
  }
  if (act === 'replace') {
    const cur = readCurrent(op.file);
    if (cur === null) throw new Error('File not found: ' + op.file + ' [' + lbl + ']');
    const hits = countOccurrences(cur, op.find);
    if (hits === 0) throw new Error('Anchor not found in ' + op.file + ' [' + lbl + ']');
    if (hits > 1 && !op.allow_multiple) {
      throw new Error('Ambiguous anchor (' + hits + ' matches) in ' + op.file + ' [' + lbl + ']');
    }
    simulated.set(op.file, cur.replace(op.find, op.replace));
  } else if (act === 'replace_between') {
    const cur = readCurrent(op.file);
    if (cur === null) throw new Error('File not found: ' + op.file + ' [' + lbl + ']');
    const startHits = countOccurrences(cur, op.start_anchor);
    if (startHits === 0) throw new Error('Start anchor not found in ' + op.file + ' [' + lbl + ']');
    if (startHits > 1 && !op.allow_first_start) {
      throw new Error('Ambiguous start_anchor (' + startHits + ' matches) in ' + op.file + ' [' + lbl + ']');
    }
    const sIdx = cur.indexOf(op.start_anchor);
    const eIdx = cur.indexOf(op.end_anchor, sIdx + op.start_anchor.length);
    if (eIdx === -1) throw new Error('End anchor not found after start_anchor in ' + op.file + ' [' + lbl + ']');
    simulated.set(op.file, cur.slice(0, sIdx) + op.replace + cur.slice(eIdx + op.end_anchor.length));
  } else if (act === 'write') {
    simulated.set(op.file, op.content);
  }
}

try {
  for (const [rel, nextContent] of simulated.entries()) {
    const abs = path.resolve(ROOT, rel);
    if (fs.existsSync(abs)) {
      if (!backups.has(abs)) backups.set(abs, fs.readFileSync(abs, 'utf8'));
    } else {
      createdFiles.add(abs);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
    }
    fs.writeFileSync(abs, nextContent, 'utf8');
    if (abs.endsWith('.js')) touchedJs.add(abs);
  }
  for (const jsFile of touchedJs) {
    execFileSync(process.execPath, ['--check', jsFile], { stdio: 'pipe' });
  }
  console.log('Patch transaction complete (' + ops.length + ' operation(s)).');
} catch (err) {
  for (const [abs, orig] of backups.entries()) {
    try { fs.writeFileSync(abs, orig, 'utf8'); } catch (_) {}
  }
  for (const abs of createdFiles) {
    try { if (fs.existsSync(abs)) fs.unlinkSync(abs); } catch (_) {}
  }
  console.error('Rolled back patch:', err.message);
  process.exit(1);
}
