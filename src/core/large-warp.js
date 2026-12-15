'use strict';


const align = require('../renderer/autoalign-engine');
function coordinates(geometry, W, H, compact = false) {
  const { point, mapX, mapY, m } = align.edgeSampler(geometry,W,H);
  if (compact && !geometry.field && m[1] === 0 && m[3] === 0) {
    const xs = Float32Array.from({ length: W }, (_, x) => mapX(x,0));
    const ys = Float32Array.from({ length: H }, (_, y) => mapY(0,y));
    return (start, rows) => {
      const stripe = ys.subarray(start, start + rows);
      const y0 = Math.max(0, Math.floor(Math.min(...stripe)) - 1);
      const y1 = Math.min(H, Math.floor(Math.max(...stripe)) + 3);
      return { xs, ys: stripe, y0, rows: y1 - y0 };
    };
  }
  return (start, rows) => {
    const points = new Float32Array(W * rows * 2);
    let min = H,
      max = 0;
    for (let y = start, i = 0; y < start + rows; y++)
      for (let x = 0; x < W; x++) {
        point(x,y,points,i);
        const val = points[i+1];
        i+=2;
        min = Math.min(min, val);
        max = Math.max(max, val);
      }
    const y0 = Math.max(0, Math.floor(min) - 1),
      y1 = Math.min(H, Math.floor(max) + 3);
    return { points, y0, rows: y1 - y0 };
  };
}

function weights(t, w) {
  const a = t * t,
    b = t * a;
  w[0] = (-b + 2 * a - t) * 0.5;
  w[1] = (3 * b - 5 * a + 2) * 0.5;
  w[2] = (-3 * b + 4 * a + t) * 0.5;
  w[3] = (b - a) * 0.5;
}


function opaque(data, W, { points, xs, ys, rows, y0 }) {
  const dst = Buffer.allocUnsafe(xs ? W * ys.length * 4 : points.length * 2);
  const stride = W * 4,
    edge = stride - 4,
    bottom = (rows - 1) * stride;
  const wy = new Float64Array(4);
  const byte = (n) => (n <= 0 ? 0 : n >= 255 ? 255 : Math.round(n));
  for (let k = 0, d = 0, col = 0, row = 0; d < dst.length; k += 2, d += 4) {
    const x = xs ? xs[col] : points[k],
      y = (ys ? ys[row] : points[k + 1]) - y0;
    if (++col === W) {
      col = 0;
      row++;
    }
    const i = x | 0,
      j = y | 0,
      t = x - i,
      a = t * t,
      b = t * a;
    const x0 = (-b + 2 * a - t) * 0.5,
      x1 = (3 * b - 5 * a + 2) * 0.5,
      x2 = (-3 * b + 4 * a + t) * 0.5,
      x3 = (b - a) * 0.5;
    weights(y - j, wy);
    const p1 = i * 4,
      p0 = Math.max(0, p1 - 4),
      p2 = Math.min(edge, p1 + 4),
      p3 = Math.min(edge, p1 + 8);
    let r = 0,
      g = 0,
      blue = 0;
    for (let h = 0; h < 4; h++) {
      const base = Math.min(bottom, Math.max(0, (j - 1 + h) * stride));
      const w = wy[h];
      let v = w * x0,
        p = base + p0;
      r += v * data[p];
      g += v * data[p + 1];
      blue += v * data[p + 2];
      v = w * x1;
      p = base + p1;
      r += v * data[p];
      g += v * data[p + 1];
      blue += v * data[p + 2];
      v = w * x2;
      p = base + p2;
      r += v * data[p];
      g += v * data[p + 1];
      blue += v * data[p + 2];
      v = w * x3;
      p = base + p3;
      r += v * data[p];
      g += v * data[p + 1];
      blue += v * data[p + 2];
    }
    dst[d] = byte(r);
    dst[d + 1] = byte(g);
    dst[d + 2] = byte(blue);
    dst[d + 3] = 255;
  }
  return dst;
}
function warp(data, W, coords, alpha) {
  if (!alpha) return opaque(data, W, coords);
  const { points, y0, rows } = coords;
  const out = Buffer.allocUnsafe(points.length * 2);
  const wx = new Float64Array(4),
    wy = new Float64Array(4),
    xx = new Int32Array(4);
  const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let k = 0, d = 0; k < points.length; k += 2, d += 4) {
    const x = points[k],
      y = points[k + 1] - y0,
      i = x | 0,
      j = y | 0;
    weights(x - i, wx);
    weights(y - j, wy);
    for (let t = 0; t < 4; t++) xx[t] = Math.max(0, Math.min(W - 1, i - 1 + t)) * 4;
    let r = 0,
      g = 0,
      b = 0,
      a = 0;
    for (let t = 0; t < 4; t++) {
      const row = Math.min(rows - 1, Math.max(0, j - 1 + t)) * W * 4;
      for (let p = 0; p < 4; p++) {
        const idx = row + xx[p],
          v = wy[t] * wx[p] * (alpha ? data[idx + 3] / 255 : 1);
        r += v * data[idx];
        g += v * data[idx + 1];
        b += v * data[idx + 2];
        a += v;
      }
    }
    if (alpha && a > 1e-6) {
      r /= a;
      g /= a;
      b /= a;
    }
    out[d] = byte(r);
    out[d + 1] = byte(g);
    out[d + 2] = byte(b);
    out[d + 3] = alpha ? byte(a * 255) : 255;
  }
  return out;
}
module.exports = { coordinates, warp };
