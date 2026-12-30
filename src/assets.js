// URL helpers + preloading. Paths are relative to the project root so the game
// works from GitHub Pages project subpaths (e.g. /KorolLestnits/).
import * as THREE from 'three';

export const BASE_URL = new URL('../', import.meta.url);

export function assetUrl(relPath) {
  const encoded = String(relPath).split('/').map((part) => encodeURIComponent(part)).join('/');
  return new URL(encoded, BASE_URL).href;
}

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Не удалось загрузить изображение: ${url}`));
    img.src = url;
  });
}

export function imageToTexture(img, { srgb = true, anisotropy = 4 } = {}) {
  const tex = new THREE.Texture(img);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Preload intro images, monster pictures and edit previews.
 * Returns rich asset cache consumed by rendering / UI.
 */
export async function preloadAssets(manifest, onProgress = () => {}) {
  const tasks = [];
  const total = 2 + (manifest.monsters?.length || 0) + (manifest.edits?.length || 0);
  let done = 0;
  const tick = () => { done += 1; onProgress(done / total); };

  const job = (url) => loadImage(url).then((img) => { tick(); return img; }, (err) => { tick(); throw err; });

  const intro1P = job(assetUrl(manifest.intro.image1));
  const intro2P = job(assetUrl(manifest.intro.image2));
  const monsterPs = (manifest.monsters || []).map((m) => job(assetUrl(m.src)).then((img) => ({ ...m, img })));
  const editPs = (manifest.edits || []).map((e) => job(assetUrl(e.preview)).then((img) => ({ ...e, img })));

  const [intro1, intro2, monsterImgs, editImgs] = await Promise.all([intro1P, intro2P, Promise.all(monsterPs), Promise.all(editPs)]);

  const monsterTextures = monsterImgs.map((m) => {
    const tex = imageToTexture(m.img, { anisotropy: 4 });
    tex.userData = { id: m.id, width: m.img.naturalWidth || m.width, height: m.img.naturalHeight || m.height };
    return tex;
  });
  const editPreviews = new Map(editImgs.map((e) => [e.id, e.img]));
  const textures = { monsterTextures };

  // Keep the browser cache warm for intro video + edit videos (metadata only).
  try {
    const warm = document.createElement('video');
    warm.preload = 'metadata';
    warm.src = assetUrl(manifest.intro.video);
  } catch { /* ignore */ }

  return {
    intro: {
      image1Url: assetUrl(manifest.intro.image1),
      image2Url: assetUrl(manifest.intro.image2),
      videoUrl: assetUrl(manifest.intro.video),
      img1: intro1,
      img2: intro2,
    },
    monsters: monsterImgs,
    monsterImgs,
    monsterTextures,
    editPreviews,
    textures,
    edits: manifest.edits || [],
    editUrl: (id) => {
      const e = (manifest.edits || []).find((x) => x.id === id);
      return e ? assetUrl(e.src) : '';
    },
    previewUrl: (id) => {
      const e = (manifest.edits || []).find((x) => x.id === id);
      return e ? assetUrl(e.preview) : '';
    },
  };
}
