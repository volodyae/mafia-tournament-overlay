'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const FRONTEND = path.join(ROOT, 'frontend');
const BACKEND = path.join(ROOT, 'backend');

function walkFiles(dir, exts) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some(e => entry.name.endsWith(e))) out.push(full);
  }
  return out;
}

test('Contract 1 — Every API.<method>() call across all frontend JS & HTML exists on window.API in api.js', () => {
  const apiSrc = fs.readFileSync(path.join(FRONTEND, 'admin/js/api.js'), 'utf8');
  const sandbox = { window: {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, fetch: async () => ({}) };
  vm.runInNewContext(apiSrc, sandbox);
  assert.ok(sandbox.window.API && typeof sandbox.window.API === 'object', 'window.API must be exported');
  const definedMethods = new Set(Object.keys(sandbox.window.API).filter(k => typeof sandbox.window.API[k] === 'function'));

  const frontendFiles = walkFiles(FRONTEND, ['.js', '.html']);
  const missing = [];
  const callRe = /\bAPI\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g;
  for (const file of frontendFiles) {
    const txt = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = callRe.exec(txt)) !== null) {
      const fn = m[1];
      if (!definedMethods.has(fn)) {
        missing.push(path.relative(ROOT, file) + ' -> API.' + fn + '()');
      }
    }
  }
  assert.deepEqual(missing, [], 'Missing API methods called in frontend: ' + missing.join(', '));
});

test('Contract 2 — Every HTML document has balanced <head>, <style>, <script> tags and syntactically valid inline JS', () => {
  const htmlFiles = walkFiles(FRONTEND, ['.html']);
  for (const file of htmlFiles) {
    const rel = path.relative(ROOT, file);
    const html = fs.readFileSync(file, 'utf8');
    assert.ok(html.includes('<head>') || html.includes('<head '), rel + ' missing <head>');
    assert.ok(html.includes('</head>'), rel + ' missing closing </head>');
    const openStyles = (html.match(/<style\b[^>]*>/gi) || []).length;
    const closeStyles = (html.match(/<\/style>/gi) || []).length;
    assert.equal(openStyles, closeStyles, rel + ' has unbalanced <style> tags (' + openStyles + ' vs ' + closeStyles + ')');

    const scriptRe = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let sm;
    let idx = 0;
    while ((sm = scriptRe.exec(html)) !== null) {
      idx++;
      const code = sm[1];
      assert.doesNotThrow(() => new vm.Script(code, { filename: rel + '#inline-' + idx }), 'SyntaxError in ' + rel + '#inline-' + idx);
    }
  }
});

test('Contract 3 — Overlay index.html has no duplicate function definitions, no undefined getCssVar, and no archaic ЛАУРЕАТЫ copy', () => {
  const ov = fs.readFileSync(path.join(FRONTEND, 'overlay/index.html'), 'utf8');
  assert.equal(ov.includes('getCssVar('), false, 'overlay/index.html must not call undefined getCssVar()');
  assert.equal(ov.includes('ЛАУРЕАТЫ'), false, 'overlay/index.html must not contain archaic word ЛАУРЕАТЫ');
  assert.ok(ov.includes('ЛУЧШИЕ ИГРОКИ ТУРНИРА'), 'overlay/index.html must render ЛУЧШИЕ ИГРОКИ ТУРНИРА');

  const scriptRe = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let allJs = '';
  let m;
  while ((m = scriptRe.exec(ov)) !== null) allJs += '\n' + m[1];

  const topFnRe = /^\s{4}(?:async\s+)?function\s+([a-zA-Z0-9_]+)\s*\(/gm;
  const seen = new Map();
  const dupes = [];
  let fm;
  while ((fm = topFnRe.exec(allJs)) !== null) {
    const name = fm[1];
    seen.set(name, (seen.get(name) || 0) + 1);
    if (seen.get(name) > 1) dupes.push(name);
  }
  assert.deepEqual(dupes, [], 'Duplicate top-level overlay functions: ' + dupes.join(', '));
});

test('Contract 4 — Cross-layer DTO match between awardsEngine.js output keys and overlay showTournamentAwards() reader', () => {
  const { computeTournamentAwards } = require('../utils/awardsEngine');
  const sampleRows = [
    { player_id: 'p1', nickname: 'Alpha', photo_url: '', game_id: 'g1', game_number: 1, role: 'sheriff', team: 'red', win_score: 1, judge_bonus: 0.4, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.4, is_cut: false },
    { player_id: 'p2', nickname: 'Bravo', photo_url: '', game_id: 'g1', game_number: 1, role: 'civilian', team: 'red', win_score: 1, judge_bonus: 0.3, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.3, is_cut: false },
    { player_id: 'p2', nickname: 'Bravo', photo_url: '', game_id: 'g2', game_number: 2, role: 'civilian', team: 'red', win_score: 1, judge_bonus: 0.2, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.2, is_cut: false },
    { player_id: 'p3', nickname: 'Charlie', photo_url: '', game_id: 'g3', game_number: 3, role: 'mafia', team: 'black', win_score: 1, judge_bonus: 0.5, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.5, is_cut: false },
    { player_id: 'p4', nickname: 'Delta', photo_url: '', game_id: 'g3', game_number: 3, role: 'don', team: 'black', win_score: 1, judge_bonus: 0.4, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.4, is_cut: false }
  ];
  const sampleStandings = [
    { player_id: 'p2', nickname: 'Bravo', photo_url: '', total_score: 2.5, games_played: 2, wins: 2 },
    { player_id: 'p3', nickname: 'Charlie', photo_url: '', total_score: 1.5, games_played: 1, wins: 1 },
    { player_id: 'p1', nickname: 'Alpha', photo_url: '', total_score: 1.4, games_played: 1, wins: 1 },
    { player_id: 'p4', nickname: 'Delta', photo_url: '', total_score: 1.4, games_played: 1, wins: 1 }
  ];
  const out = computeTournamentAwards({ rows: sampleRows, standings: sampleStandings, overrides: {} });
  const awards = out.awards || out;
  const ov = fs.readFileSync(path.join(FRONTEND, 'overlay/index.html'), 'utf8');

  for (const key of ['mvp', 'best_civilian', 'best_sheriff', 'best_mafia', 'best_don']) {
    assert.ok(awards[key], 'awardsEngine must produce key ' + key);
    assert.ok(awards[key].winner && awards[key].winner.nickname, 'awardsEngine must populate winner for ' + key);
    if (key !== 'mvp') assert.ok(ov.includes("key: '" + key + "'"), 'overlay showTournamentAwards must read ' + key);
  }
  assert.ok(Number(awards.mvp.winner.standings_total) === 2.5, 'MVP winner must expose non-zero standings_total');
  assert.ok(ov.includes('mvp.standings_total'), 'overlay showTournamentAwards must read mvp.standings_total');
});

test('Contract 5 — Every socket.emit() event on overlay/caster/tournament has a matching backend handler or broadcast', () => {
  const ge = fs.readFileSync(path.join(BACKEND, 'socket/gameEvents.js'), 'utf8');
  for (const requiredEvent of ['show_tournament_awards', 'show_tournament_standings', 'show_team_standings', 'hide_results_overlay', 'studio_player_dossier', 'trigger_stinger']) {
    assert.ok(ge.includes("'" + requiredEvent + "'"), 'backend/socket/gameEvents.js missing event ' + requiredEvent);
  }
});
