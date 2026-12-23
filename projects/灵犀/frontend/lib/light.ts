// 光丝沿球面经纬线运动。先累计光强，再降采样生成两层辉光。
export function renderer(g: CanvasRenderingContext2D) {
  const N = g.canvas.width,
    H = N / 2,
    R = N * 0.346,
    P = N * N,
    F = g.createImageData(N, N),
    out = F.data;
  const buf = new Float32Array(P),
    rad = new Float32Array(P),
    hue = new Float32Array(P),
    noise = new Float32Array(P);
  const { sin, cos, sqrt, exp, abs, PI, pow, min, max } = Math,
    T = PI * 2;
  let seed = 741191;
  function rnd() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const clamp = (v: number) => min(1, max(0, v)),
    S = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
  for (let j = 0, k = 0; j < N; j++)
    for (let i = 0; i < N; i++, k++) {
      const x = (i - H) / R,
        y = (j - H) / R;
      rad[k] = sqrt(x * x + y * y);
      hue[k] = clamp(0.5 + 0.47 * y - 0.33 * x - 0.19 * x * y);
      noise[k] = rnd() - 0.5;
      out[4 * k + 3] = 255;
      out[4 * k] = 6;
      out[4 * k + 1] = 7;
      out[4 * k + 2] = 15;
    }
  const rays: {
    a: number;
    w: number;
    p: number;
    r: number;
    f: number;
    s: number;
    strength: number;
    kind: number;
  }[] = [];
  for (let i = 0; i < 740; i++) {
    const a = rnd() * 2 - 1,
      b = rnd() * 2 - 1,
      group = i < 180 ? 0 : i < 420 ? 1 : 2;
    const angle = group == 0 ? a * 0.116 : group == 1 ? a * 0.69 : a * PI;
    rays.push({
      a: angle,
      w: b,
      p: rnd() * T,
      r: rnd(),
      f: rnd(),
      s: rnd(),
      strength: (0.3 + pow(rnd(), 3) * 2.5) * [0.345, 0.26, 0.159][group],
      kind: group,
    });
  }
  function deposit(x: number, y: number, f: number) {
    const ix = x | 0,
      iy = y | 0,
      k = ix + iy * N,
      dx = x - ix,
      dy = y - iy,
      lo = f * (1 - dy),
      hi = f * dy;
    buf[k] += lo * (1 - dx);
    buf[k + 1] += lo * dx;
    buf[k + N] += hi * (1 - dx);
    buf[k + N + 1] += hi * dx;
  }
  function spark(x: number, y: number, s: number, b: number) {
    const ix = x | 0,
      iy = y | 0;
    for (let j = iy - 3; j <= iy + 3; j++)
      for (let i = ix - 3; i <= ix + 3; i++) {
        const d = ((i - x) ** 2 + (j - y) ** 2) / s;
        buf[j * N + i] += b / (1 + d * (1.45 + d * 0.39));
      }
  }
  const L = 94,
    u0 = new Float32Array(L + 1),
    v0 = u0.slice(),
    tw = u0.slice(),
    amp = u0.slice(),
    wave = u0.slice(),
    bend = u0.slice();
  let t = 0,
    m = 0;
  function frame() {
    buf.fill(0);
    const breathing = sin(t * 1.52),
      scale = 1 + 0.016 * breathing + 0.006 * m * sin(3 * t),
      r = R * scale,
      tilt = 0.075 * sin(0.82 * t) + 0.06 + m * 0.13 * sin(0.75 * t),
      cs = cos(tilt),
      sn = sin(tilt);
    for (let i = 0; i <= L; i++) {
      const u = i / L,
        v = u * PI;
      u0[i] = sin(v);
      v0[i] = -cos(v);
      const y = v0[i];
      tw[i] =
        0.53 * sin(3.47 * y + 0.41 + 0.26 * sin(t * 0.71)) -
        0.055 -
        0.91 * S((y - 0.28) / 0.63) +
        0.113 * sin(t * 0.85 + y * 2.7) +
        m * 0.16 * sin(4 * y - t);
      amp[i] =
        0.4 + 0.7 * (0.5 + 0.5 * sin(6.4 * y + t * 0.73)) + 0.33 * abs(y);
      wave[i] = sin(y * 4 + t * 0.84);
      bend[i] = cos(y * 3.1 - t * 0.91);
    }
    for (let n = 0; n < rays.length; n++) {
      const l = rays[n],
        a = l.a,
        b = l.w,
        p = l.p,
        k = l.kind;
      const off = 0.06 * sin(0.73 * t + p) + l.f * 0.026,
        lat = k == 0 ? 0.09 * b : k == 1 ? 0.27 * b : 0.74 * b;
      const rl = r * (1 - (k == 2 ? 0.17 : k == 1 ? 0.061 : 0.021) * l.r);
      const flow = (l.s + t * (0.081 + 0.056 * l.r)) % 1;
      const ca = cos(lat),
        sa = sin(lat);
      let X = 0,
        Y = 0,
        B = 0;
      for (let i = 0; i <= L; i++) {
        const u = i / L,
          y = v0[i] * ca + u0[i] * sa,
          z0 = u0[i] * ca - v0[i] * sa;
        const phi =
          tw[i] +
          (k === 0
            ? a * amp[i]
            : k == 1
              ? a * (0.77 + 0.39 * wave[i]) + 0.18 * b * bend[i]
              : a + 0.43 * bend[i] * b) +
          off * wave[i] +
          0.028 * sin(11 * u + p - t * 0.83);
        const x = z0 * sin(phi),
          z = z0 * cos(phi);
        const xx = H + rl * (x * cs - y * sn),
          yy = H + rl * (y * cs + x * sn);
        let pulse = abs(u - flow);
        pulse = min(pulse, 1 - pulse);
        const light =
          (0.56 + 0.44 * S((z + 0.45) * 1.5)) *
          (0.25 + 0.75 * S(min(1 - u, u) * 9)) *
          (0.33 + 0.67 * abs(z0)) *
          (0.74 +
            0.28 * sin(p + u * 12 + t) +
            0.85 / (1 + 250 * pulse * pulse));
        const brightness = l.strength * light;
        if (i) {
          const dx = xx - X,
            dy = yy - Y,
            len = sqrt(dx * dx + dy * dy),
            steps = ((len * 1.07) | 0) + 1;
          const add = ((brightness + B) * 0.5 * len) / steps;
          for (let h = 0; h < steps; h++) {
            const q = h / steps;
            deposit(X + dx * q, Y + dy * q, add);
          }
          if (flow * L > i - 1 && flow * L <= i) {
            const f = flow * L - i + 1;
            spark(
              X + dx * f,
              Y + dy * f,
              0.19 + 1.16 * l.f ** 4,
              (1.8 + 13 * l.f ** 5) * light * S(min(1 - flow, flow) * 15),
            );
          }
        }
        X = xx;
        Y = yy;
        B = brightness;
      }
    }
    // Free tracer particles in a rotating outer shell
    for (let i = 0; i < 1650; i++) {
      const l = rays[i % 740],
        u = (l.r * 3 + i * 0.618033989 + t * (0.027 + 0.024 * l.f)) % 1,
        v = u * PI,
        y = -cos(v),
        phi = l.p + i * 1.91 + t * 0.155 + 0.46 * sin(y * 3.6 + t * 0.67);
      const x = sin(v) * sin(phi),
        z = sin(v) * cos(phi),
        rr = r * (0.83 + 0.197 * l.s);
      const f =
        (0.53 + 0.47 * sin(2.4 * t + i * 3.4)) ** 2 *
        S(min(u, 1 - u) * 7) *
        (0.6 + 0.4 * z);
      spark(
        H + rr * (x * cs - y * sn),
        H + rr * (y * cs + x * sn),
        0.16 + 1.47 * l.r ** 6,
        f * (2 + 16 * l.r ** 4),
      );
    }
    paint(scale, breathing);
  }
  const W = N / 4,
    Q = W * W,
    low = new Float32Array(Q),
    mid = low.slice(),
    wide = low.slice(),
    tmp = low.slice();
  function blur(src: Float32Array, dst: Float32Array, h: number) {
    const d = 1 / (2 * h + 1);
    for (let y = 0; y < Q; y += W) {
      let s = 0;
      for (let i = y; i < y + h; i++) s += src[i];
      for (let i = y; i < y + W; i++) {
        if (i + h < y + W) s += src[i + h];
        if (i > y + h) s -= src[i - h - 1];
        tmp[i] = s * d;
      }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = x; i < x + W * h; i += W) s += tmp[i];
      for (let i = x; i < Q; i += W) {
        if (i + W * h < Q) s += tmp[i + W * h];
        if (i >= W * (h + 1)) s -= tmp[i - W * (h + 1)];
        dst[i] = s * d;
      }
    }
  }
  function sample(a: Float32Array, i: number, x: number, y: number) {
    return (
      (a[i] * (1 - x) + a[i + 1] * x) * (1 - y) +
      (a[i + W] * (1 - x) + a[i + W + 1] * x) * y
    );
  }
  const tone = new Float32Array(5600);
  for (let i = 0; i < tone.length; i++) tone[i] = 255 * (1 - exp(-i * 0.001));
  function color(x: number) {
    return tone[min(5599, (x * 1000) | 0)];
  }
  function paint(scale: number, breathing: number) {
    low.fill(0);
    for (let j = 0, h = 0; j < N; j++)
      for (let i = 0; i < N; i++, h++)
        low[(j >> 2) * W + (i >> 2)] += min(15, buf[h]) * 0.0625;
    blur(low, mid, 1);
    blur(mid, mid, 1);
    blur(mid, wide, 5);
    blur(wide, wide, 5);
    for (let j = 4; j < N - 4; j++)
      for (let i = 4, k = j * N + 4; i < N - 4; i++, k++) {
        const d = rad[k] / scale,
          idx = k * 4;
        if (d > 1.38) {
          out[idx] = 6;
          out[idx + 1] = 7;
          out[idx + 2] = 15;
          continue;
        }
        const sx = (i - 1.5) * 0.25,
          sy = (j - 1.5) * 0.25,
          w = (sy | 0) * W + (sx | 0),
          fx = sx % 1,
          fy = sy % 1;
        const med = sample(mid, w, fx, fy),
          big = sample(wide, w, fx, fy),
          line = buf[k];
        const edge = d - 1,
          inside = S((1.005 - d) * 84),
          halo = 1 / (1 + 63 * edge * edge),
          rim = 1 / (1 + 23500 * edge * edge),
          fade = 1 - S((d - 1.02) / 0.37);
        const h = hue[k] - 0.12 * Math.sin(m * 2.35),
          cyan = S((h - 0.44 + 0.05 * sin(0.93 * t)) * 2.7),
          pink = S((0.39 - h) * 3.2);
        const e =
          (line * 0.82 +
            med * 0.32 +
            big * 0.18 +
            rim * 0.7 +
            halo * 0.054 +
            inside * 0.043) *
          (0.94 + 0.09 * breathing);
        const rr = 0.235 + pink * 0.296 - cyan * 0.18,
          gg =
            0.19 +
            cyan * 0.65 +
            0.12 * S((0.2 - (j - H) / R) * 1.6) -
            pink * 0.052;
        const white = max(0, e - 1.55) * 0.155;
        const base = (inside * 0.066 + 0.073 * halo + 0.068 * big) * fade;
        const grain = noise[k] * fade * 2;
        out[idx] = 6 + color(rr * e + white + base * 0.45) + grain;
        out[idx + 1] = 7 + color(gg * e + white + base * 0.29) + grain;
        out[idx + 2] = 15 + color(1.05 * e + base * 1.8) + grain;
      }
    g.putImageData(F, 0, 0);
  }
  return (dt: number, running: boolean, success: boolean) => {
    m += ((running ? 1 : 0) - m) * (1 - exp(-dt * 3));
    t += dt * (0.75 + 0.78 * m) * (success ? 0.72 : 1);
    frame();
  };
}
