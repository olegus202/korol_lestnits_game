#!/usr/bin/env node
/**
 * Korol Lestnits — asset pipeline.
 *
 * Scans source folders (edits_video/, 0_IQ_MONSTER/, intro images), builds
 * lightweight browser-ready previews/textures and writes src/generated/assets.js.
 *
 * Run after adding new videos or monster pictures:
 *   node tools/build_assets.mjs
 *
 * Requires ffmpeg + ffprobe in PATH (only for rebuilding, not for playing).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'generated');
// Edits come from real video files: the starter is the loading video that
// plays on boot (project root "Загрузка.mp4"), and every other edit is a file
// physically present in edits_video/. EDIT_CONFIG only adds pretty
// titles/subtitles/order for known files; unknown videos in edits_video/ are
// picked up automatically and stay locked ("???") until first caught.
const EDIT_CONFIG = {
  'Король Лестниц.mp4': { title: 'Король Лестниц', subtitle: 'Эдит из коллекции', order: 0 },
};
const LOADING_EDIT = 'Загрузка.mp4';
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov']);

fs.mkdirSync(path.join(OUT, 'edits'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'monsters'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'intro'), { recursive: true });
// Drop generated previews/textures that no longer match a source file, so
// removing a video from edits_video/ also removes it from the index.
for (const dir of ['edits', 'monsters']) {
  for (const f of fs.readdirSync(path.join(OUT, dir))) {
    if (f.endsWith('.jpg')) fs.rmSync(path.join(OUT, dir, f), { force: true });
  }
}
fs.mkdirSync(path.join(ROOT, 'src', 'generated'), { recursive: true });

function run(bin, args) {
  return execFileSync(bin, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
function probe(file) {
  const raw = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,height:format=duration', '-of', 'json', file]);
  const data = JSON.parse(raw);
  return {
    width: Number(data.streams?.[0]?.width || 1),
    height: Number(data.streams?.[0]?.height || 1),
    duration: Number(data.format?.duration || 0),
  };
}
const toPosix = (p) => p.split(path.sep).join('/');

// --- Intro images -----------------------------------------------------------
run('ffmpeg', ['-y', '-v', 'error', '-i', 'Programming&modeling.png',
  '-vf', 'scale=min(900\\,iw):min(900\\,ih):force_original_aspect_ratio=decrease',
  '-frames:v', '1', 'assets/generated/intro/programming.png']);
run('ffmpeg', ['-y', '-v', 'error', '-i', 'Tihon.jpg',
  '-vf', 'scale=1000:1000:force_original_aspect_ratio=decrease', '-q:v', '3',
  'assets/generated/intro/tihon.jpg']);

// --- Monster pictures -------------------------------------------------------
const monsterDir = path.join(ROOT, '0_IQ_MONSTER');
const monsterFiles = fs.existsSync(monsterDir)
  ? fs.readdirSync(monsterDir).filter((f) => IMAGE_EXT.has(path.extname(f).toLowerCase())).sort()
  : [];
const monsters = [];
monsterFiles.forEach((file, i) => {
  const src = path.join('0_IQ_MONSTER', file);
  const info = probe(src);
  const outName = `monster-${String(i + 1).padStart(2, '0')}.jpg`;
  const out = `assets/generated/monsters/${outName}`;
  const scale = Math.min(1, 720 / Math.max(info.width, info.height));
  const w = Math.max(2, Math.round((info.width * scale) / 2) * 2);
  const h = Math.max(2, Math.round((info.height * scale) / 2) * 2);
  run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-vf', `scale=${w}:${h}`, '-q:v', '3', out]);
  monsters.push({ id: `monster-${i + 1}`, src: out, original: src, width: w, height: h });
});

// --- Edit videos + previews -------------------------------------------------
const editsDir = path.join(ROOT, 'edits_video');
const editFiles = fs.existsSync(editsDir)
  ? fs.readdirSync(editsDir).filter((f) => VIDEO_EXT.has(path.extname(f).toLowerCase()))
  : [];
const editSources = [];
if (fs.existsSync(path.join(ROOT, LOADING_EDIT)) && VIDEO_EXT.has(path.extname(LOADING_EDIT).toLowerCase())) {
  editSources.push({
    file: LOADING_EDIT,
    rel: LOADING_EDIT,
    title: 'Загрузка',
    subtitle: 'Стартовый эдит',
    order: -100,
    starter: true,
    intro: true, // played on loading; never used as the "caught" edit
    origIndex: -1,
  });
}
editFiles.forEach((file, idx) => {
  const cfg = EDIT_CONFIG[file] || {};
  editSources.push({
    file,
    rel: toPosix(path.join('edits_video', file)),
    title: cfg.title || file.replace(/\.[^.]+$/, ''),
    subtitle: cfg.subtitle || '',
    order: cfg.order ?? (100 + idx),
    starter: Boolean(cfg.starter),
    origIndex: idx,
  });
});
editSources.sort((a, b) => a.order - b.order || a.origIndex - b.origIndex);
const hasConfiguredStarter = editSources.some((s) => s.starter);
const edits = editSources.map((e, i) => {
  const id = `edit-${String(i + 1).padStart(2, '0')}`;
  const rel = e.rel;
  const info = probe(rel);
  const preview = `assets/generated/edits/${id}-preview.jpg`;
  const seek = Math.min(Math.max(0.6, info.duration * 0.22), 3.2);
  run('ffmpeg', ['-y', '-v', 'error', '-ss', seek.toFixed(2), '-i', rel, '-frames:v', '1',
    '-vf', 'scale=520:520:force_original_aspect_ratio=increase,crop=520:520', '-q:v', '3', preview]);
  return {
    id,
    title: e.title,
    subtitle: e.subtitle,
    src: rel,
    preview,
    duration: Math.round(info.duration * 10) / 10,
    starter: e.starter || (!hasConfiguredStarter && i === 0),
    intro: Boolean(e.intro),
  };
});
// Guarantee at least one starter edit is unlocked.
if (edits.length && !edits.some((e) => e.starter)) edits[0].starter = true;

// --- Manifest ---------------------------------------------------------------
const manifest = {
  intro: {
    image1: 'assets/generated/intro/programming.png',
    image2: 'assets/generated/intro/tihon.jpg',
    video: 'Загрузка.mp4',
  },
  monsters,
  edits,
};
const banner = '// AUTO-GENERATED by tools/build_assets.mjs. Do not edit by hand.\n';
fs.writeFileSync(path.join(ROOT, 'src', 'generated', 'assets.js'),
  `${banner}const ASSETS = ${JSON.stringify(manifest, null, 2)};\n\nexport default ASSETS;\n`, 'utf8');

console.log(`[assets] intro ready, ${monsters.length} monsters, ${edits.length} edits`);
for (const e of edits) console.log(`  ${e.starter ? '★' : '🔒'} ${e.id}: ${e.title} (${e.duration}s) ← ${e.src}`);
