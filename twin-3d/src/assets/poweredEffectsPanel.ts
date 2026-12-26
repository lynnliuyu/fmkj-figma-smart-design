import * as THREE from 'three';

const panelFaceCanvasCache = new Map<string, HTMLCanvasElement>();

function getOrCreatePanelFaceCanvas(wide: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = wide ? 'wide' : 'square';
  const cached = panelFaceCanvasCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas'), w = (canvas.width = wide ? 1152 : 768), h = (canvas.height = 768);
  const c = canvas.getContext('2d');
  if (!c) return null;
  const cream = '#ffe3ae', white = '#f4f6fa', muted = '#99afbf';
  const label = (val: string, x: number, y: number, size: number, color = white) => {
    c.fillStyle = color; c.font = `400 ${size}px "Helvetica Neue", sans-serif`; c.fillText(val, x, y);
  };
  const dial = (x: number, y: number, r: number, start: number, end: number, color: string, lw: number) => {
    c.strokeStyle = color; c.lineWidth = lw; c.lineCap = 'round'; c.beginPath(); c.arc(x, y, r, start, end); c.stroke();
  };
  const grad = c.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#526776'); grad.addColorStop(1, '#263744');
  c.fillStyle = grad; c.fillRect(0, 0, w, h);
  label('客厅', 58, 84, 36); label('21:08', w - 147, 82, 31);
  for (let i = 0; i < 3; i++) dial(w - 196, 78, 5 + i * 8, 3.95, 5.48, muted, 3);
  const cx = wide ? 310 : 384;
  dial(cx, 375, 196, 2.36, 7.06, '#304054', 11); dial(cx, 375, 196, 2.36, 5.42, cream, 11);
  for (let i = 0; i <= 48; i++) { const a = 2.36 + (i * 4.7) / 48; dial(cx, 375, 172, a, a + 0.004, i < 32 ? cream : muted, i % 4 === 0 ? 7 : 3); }
  label('24', cx - 76, 416, 128); label('°C', cx + 70, 358, 36, cream); label('自动恒温', cx - 52, 473, 26, muted);
  if (wide) {
    (['环境照明', '遮阳帘', '新风'] as const).forEach((name, i) => {
      const y = 170 + i * 143, value = [0.68, 0.42, 0.82][i];
      c.fillStyle = '#354c5b'; c.beginPath(); c.roundRect(594, y, 494, 119, 30); c.fill();
      label(name, 630, y + 51, 30); label(`${Math.round(value * 100)}%`, 971, y + 51, 27, muted);
      c.fillStyle = '#627682'; c.fillRect(633, y + 81, 414, 5);
      c.fillStyle = i === 2 ? '#94c6d0' : cream; c.fillRect(633, y + 81, 414 * value, 5);
    });
  }
  (['回家', '会客', '观影', '晚安'] as const).forEach((title, i) => {
    const x = 50 + (i * (w - 84)) / 4;
    c.fillStyle = i === 2 ? '#625749' : '#364b59'; c.beginPath(); c.roundRect(x, 626, (w - 134) / 4, 88, 44); c.fill();
    label(title, x + (w - 134) / 8 - 30, 681, 30, i === 2 ? cream : white);
  });
  panelFaceCanvasCache.set(key, canvas);
  return canvas;
}

export function panelFace(wide: boolean) {
  const canvas = getOrCreatePanelFaceCanvas(wide);
  if (!canvas) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

export type Readout = 'standby' | 'thermostat' | 'climate';
export function standbyFace(kind: Readout, aspect: number) {
  if (typeof document === 'undefined') return null;
  if (kind === 'standby') { const tex = panelFace(aspect > 1.22); if (tex) tex.colorSpace = THREE.SRGBColorSpace; return tex; }
  const h = 512, w = Math.round(h * aspect);
  const key = `${kind}:${w}x${h}`;
  let canvas = panelFaceCanvasCache.get(key);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.height = h; canvas.width = w;
    const c = canvas.getContext('2d');
    if (!c) return null;
    const ink = kind === 'climate', grad = c.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, ink ? '#dfe3d8' : '#879da7'); grad.addColorStop(1, ink ? '#bfc9c1' : '#475968');
    c.fillStyle = grad; c.fillRect(0, 0, w, h); c.textAlign = 'center';
    const type = (text: string, size: number, y: number, color: string) => { c.font = `300 ${size}px "Helvetica Neue", sans-serif`; c.fillStyle = color; c.fillText(text, w / 2, y); };
    if (ink) { type('24.5°', 215, 249, '#394b4c'); type('RH    48 %', 76, 392, '#516160'); }
    else {
      type('24°', 136, 294, '#fffaf1'); type('自动恒温', 28, 360, '#d6e4e5'); c.lineCap = 'round';
      [7.06, 5.37].forEach((end, i) => { c.beginPath(); c.arc(w / 2, 255, 187, 2.36, end); c.lineWidth = 6; c.strokeStyle = i ? '#f2d6a5' : '#b2c5cb'; c.stroke(); });
      type('−        +', 40, 443, '#ffe4bd');
    }
    panelFaceCanvasCache.set(key, canvas);
  }
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
