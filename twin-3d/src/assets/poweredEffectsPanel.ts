import * as THREE from 'three';

// Printed at native panel aspect once, then sampled with mipmaps. A static face
// keeps small type stable and avoids repainting textures during camera moves.
export function panelFace(wide: boolean) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const w = (canvas.width = wide ? 1152 : 768);
  const h = (canvas.height = 768);
  const c = canvas.getContext('2d');
  if (!c) return null;
  const cream = '#ffe3ae',
    white = '#f4f6fa',
    muted = '#99afbf';
  const label = (value: string, x: number, y: number, size: number, color = white) => {
    c.fillStyle = color;
    c.font = '400 ' + size + 'px "Helvetica Neue", sans-serif';
    c.fillText(value, x, y);
  };
  const dial = (
    x: number,
    y: number,
    r: number,
    start: number,
    end: number,
    color: string,
    thickness: number
  ) => {
    c.strokeStyle = color;
    c.lineWidth = thickness;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(x, y, r, start, end);
    c.stroke();
  };
  const gradient = c.createLinearGradient(0, 0, w, h);
  gradient.addColorStop(0, '#152434');
  gradient.addColorStop(1, '#02050a');
  c.fillStyle = gradient;
  c.fillRect(0, 0, w, h);
  label('客厅', 58, 84, 36);
  label('21:08', w - 147, 82, 31);
  for (let i = 0; i < 3; i++) dial(w - 196, 78, 5 + i * 8, 3.95, 5.48, muted, 3);
  const cx = wide ? 310 : 384;
  dial(cx, 375, 196, 2.36, 7.06, '#304054', 11);
  dial(cx, 375, 196, 2.36, 5.42, cream, 11);
  for (let i = 0; i <= 48; i++) {
    const angle = 2.36 + (i * 4.7) / 48;
    dial(cx, 375, 172, angle, angle + 0.004, i < 32 ? cream : muted, i % 4 === 0 ? 7 : 3);
  }
  label('24', cx - 76, 416, 128);
  label('°C', cx + 70, 358, 36, cream);
  label('自动恒温', cx - 52, 473, 26, muted);
  if (wide) {
    for (const [i, name] of ['环境照明', '遮阳帘', '新风'].entries()) {
      const y = 170 + i * 143;
      c.fillStyle = '#172534';
      c.beginPath();
      c.roundRect(594, y, 494, 119, 30);
      c.fill();
      label(name, 630, y + 51, 30);
      const value = [0.68, 0.42, 0.82][i];
      label(Math.round(value * 100) + '%', 971, y + 51, 27, muted);
      c.fillStyle = '#384754';
      c.fillRect(633, y + 81, 414, 5);
      c.fillStyle = i === 2 ? '#94c6d0' : cream;
      c.fillRect(633, y + 81, 414 * value, 5);
    }
  }
  for (const [i, title] of ['回家', '会客', '观影', '晚安'].entries()) {
    const x = 50 + (i * (w - 84)) / 4;
    c.fillStyle = i === 2 ? '#40372c' : '#17212c';
    c.beginPath();
    c.roundRect(x, 626, (w - 134) / 4, 88, 44);
    c.fill();
    label(title, x + (w - 134) / 8 - 30, 681, 30, i === 2 ? cream : white);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}
