import * as THREE from 'three';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context is unavailable');
  }
  return [canvas, ctx];
}

/**
 * 卓球台天板テクスチャ（トーナメントブルー・白線・ノングレア粒子ラフネスマップ）
 */
export function createTableTopTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 2048;
  const [colorCanvas, ctx] = createCanvas(w, h);
  const [roughCanvas, rCtx] = createCanvas(w, h);

  // 深いトーナメントブルー
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#0d2750');
  grad.addColorStop(0.5, '#113264');
  grad.addColorStop(1, '#0d2750');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // ラフネスベース（ノングレア仕上げ 0.55 程度）
  rCtx.fillStyle = 'rgb(142, 142, 142)';
  rCtx.fillRect(0, 0, w, h);

  // 微細なノングレア粒子ノイズ
  for (let i = 0; i < 18000; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 24634.6345) % 1;
    const px = Math.abs(x) * w;
    const py = Math.abs(y) * h;
    const v = i % 2 === 0 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},0.015)`;
    ctx.fillRect(px, py, 2, 2);

    const rv = 128 + (i % 34);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(px, py, 2, 2);
  }

  // 外周白線（20mm 相当 -> 約 13px）
  const lineW = 14;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = lineW;
  ctx.strokeRect(lineW / 2, lineW / 2, w - lineW, h - lineW);

  // センターライン（3mm 相当 -> 約 4px）
  ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
  ctx.fillRect(w / 2 - 2, 0, 4, h);

  // 台サイドの小さなロゴ風の印字
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PINPON PRO TOUR', w / 2, h * 0.14);
  ctx.save();
  ctx.translate(w / 2, h * 0.86);
  ctx.rotate(Math.PI);
  ctx.fillText('PINPON PRO TOUR', 0, 0);
  ctx.restore();

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  return { map, roughnessMap };
}

/**
 * アリーナ床テクスチャ（国際大会レッドスポーツマット）
 */
export function createArenaFloorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = '#7c1c28';
  ctx.fillRect(0, 0, size, size);

  // マットのペブル質感
  for (let i = 0; i < 24000; i++) {
    const px = Math.abs((Math.sin(i * 19.31) * 43758.54) % 1) * size;
    const py = Math.abs((Math.sin(i * 41.73) * 19283.17) % 1) * size;
    const bright = i % 3 === 0 ? 255 : 0;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},0.025)`;
    ctx.fillRect(px, py, 2, 2);
  }

  // うっすらと区画グリッド
  ctx.strokeStyle = 'rgba(255, 220, 220, 0.06)';
  ctx.lineWidth = 2;
  const step = 128;
  for (let p = 0; p <= size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 8);
  tex.anisotropy = 8;
  return tex;
}

/**
 * ネットテクスチャ（透過メッシュ網目 + 上部白布テープ）
 */
export function createNetTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.clearRect(0, 0, w, h);

  // 上部白布テープ（高さ 152.5mm のうち上 15mm 相当）
  const tapeH = Math.round(h * 0.11);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, tapeH);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.fillRect(0, tapeH - 3, w, 3);

  // 網目グリッド
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.lineWidth = 2;

  const spacing = 12;
  for (let x = 0; x <= w; x += spacing) {
    ctx.beginPath();
    ctx.moveTo(x, tapeH);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = tapeH; y <= h; y += spacing) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * ラケットラバー質感テクスチャ（微細粒）
 */
export function createRubberTexture(side: 'red' | 'black'): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = side === 'red' ? '#b91c1c' : '#18181b';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      ctx.fillStyle =
        side === 'red' ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.035)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * ラケット5枚合板木目テクスチャ
 */
export function createWoodBladeTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = '#c89b6e';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 3) {
    const shade = Math.sin(x * 0.14) * 14;
    ctx.fillStyle = `rgba(${110 + shade}, ${72 + shade}, ${38 + shade}, 0.16)`;
    ctx.fillRect(x, 0, 2, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 卓球ボールテクスチャ（視認性重視の白 + スピン可視化用3スターロゴ）
 */
export function createBallTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#fcfcfc';
  ctx.fillRect(0, 0, w, h);

  // 赤道付近のシーム風微細ライン
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  // スピンが目で追えるオレンジ〜ゴールドの 3-STAR 印字
  ctx.fillStyle = '#f97316';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★★★', w * 0.25, h * 0.48);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText('PINPON 40+', w * 0.25, h * 0.62);

  // 反対面にも小さなマーク
  ctx.fillStyle = '#f97316';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('★', w * 0.75, h * 0.5);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * ボール直下のソフト丸影（Blob Shadow）用ラジアルテクスチャ
 */
export function createBlobShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = createCanvas(size, size);

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}
