import { useEffect, useRef, type ReactNode } from 'react'
import { useApp } from '../lib/store'
import { effectiveTheme } from '@shared/secret'

/*
 * Real-time ambient backdrop per theme, rendered to a single full-viewport
 * canvas behind the chrome (pointer-events off, aria-hidden, z-0; the
 * `#root > *` rule lifts the whole Shell subtree above the substrate/vignette
 * pseudo-overlays so this reads clearly).
 *
 *   • obsidian -> a raymarched, gravitationally-lensed black hole (WebGL):
 *     event-horizon shadow, a turbulent accretion disk with a temperature
 *     gradient and Doppler beaming, an Einstein ring of smeared stars.
 *   • midnight -> a hand-shaded moon (procedural craters + maria + limb
 *     darkening on an offscreen buffer), a parallax twinkling starfield, a
 *     faint milky-way band and shooting stars.
 *   • crimson  -> a blood-red solar eclipse: dark sun body, a living corona of
 *     flickering rays, a breathing halo and rising embers.
 *   • cyber    -> a synthwave scene: a sliced neon sun and a glowing
 *     perspective grid scrolling to the horizon, with faint digital rain.
 *
 * Everything is driven by the active theme and freezes to a single still frame
 * when reduceMotion is on; the loop also pauses while the window is hidden.
 */

interface Renderer {
  resize(cssW: number, cssH: number, dpr: number): void
  frame(t: number): void
  dispose(): void
}

const TAU = Math.PI * 2

/* ---------------------------------------------------------------- obsidian */

function createBlackHole(canvas: HTMLCanvasElement): Renderer | null {
  const gl = (canvas.getContext('webgl', { antialias: false, alpha: false, depth: false }) ||
    canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null
  if (!gl) return null

  const vsSrc = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }'
  const fsSrc = `
    precision highp float;
    uniform vec2 iResolution;
    uniform float iTime;

    float hash21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    float hash31(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float noise3(vec3 x){
      vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
      return mix(
        mix(mix(hash31(i+vec3(0.,0.,0.)), hash31(i+vec3(1.,0.,0.)), f.x),
            mix(hash31(i+vec3(0.,1.,0.)), hash31(i+vec3(1.,1.,0.)), f.x), f.y),
        mix(mix(hash31(i+vec3(0.,0.,1.)), hash31(i+vec3(1.,0.,1.)), f.x),
            mix(hash31(i+vec3(0.,1.,1.)), hash31(i+vec3(1.,1.,1.)), f.x), f.y), f.z);
    }
    float fbm(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<4;i++){ s+=a*noise3(p); p*=2.03; a*=0.5; } return s; }

    vec3 starField(vec3 dir){
      vec3 c = vec3(0.0);
      vec2 uv = vec2(atan(dir.z, dir.x), asin(clamp(dir.y,-1.0,1.0)));
      for(int k=0;k<3;k++){
        float fk = float(k);
        float sc = 55.0 + fk*70.0;
        vec2 g = uv*sc; vec2 id = floor(g); vec2 fr = fract(g)-0.5;
        float h = hash21(id + fk*51.7);
        float thr = 0.955;
        if(h > thr){
          float d = length(fr);
          float b = pow(smoothstep(0.5, 0.0, d), 10.0);
          float tw = 0.65 + 0.35*sin(iTime*1.4 + h*80.0);
          vec3 tint = mix(vec3(0.75,0.82,1.0), vec3(1.0,0.9,0.78), hash21(id+9.1));
          c += b*tw*tint*((h-thr)/(1.0-thr));
        }
      }
      c += 0.04*vec3(0.35,0.45,0.9)*pow(fbm(dir*3.0+5.0), 2.0);
      c += 0.025*vec3(0.6,0.3,0.55)*pow(fbm(dir*5.0-8.0), 2.0);
      return c;
    }

    // Disk extent, in Schwarzschild radii (Rs = 1 here).
    const float DISK_IN = 2.2;
    const float DISK_OUT = 10.0;

    void main(){
      vec2 uv = (gl_FragCoord.xy - 0.5*iResolution) / iResolution.y;

      // Camera: far enough that the ~2.6 Rs shadow is a small disc, slightly
      // above the equatorial plane so the disk tilts and its far side lenses
      // up over the top (the signature wrap).
      float incl = 0.18;
      float D = 26.0;
      vec3 cam = vec3(0.0, sin(incl)*D, -cos(incl)*D);
      vec3 cz = normalize(-cam);
      vec3 cx = normalize(cross(vec3(0.0,1.0,0.0), cz));
      vec3 cy = cross(cz, cx);
      vec3 ray = normalize(uv.x*cx + uv.y*cy + 0.9*cz);

      // Schwarzschild photon path integrated in u = 1/r along the ray's orbital
      // plane (Binet equation d2u/dphi2 = -u + 1.5 u^2), leapfrog stepping.
      // This is what yields a true photon ring and the over-the-top wrap; the
      // velocity is never renormalised.
      vec3 nrm = normalize(cam);
      vec3 tng = normalize(cross(cross(nrm, ray), nrm));
      float u = 1.0 / length(cam);
      float du = -dot(ray, nrm) / dot(ray, tng) * u;
      float phi = 0.0;
      float dphi = 2.0 * 6.2831853 / 200.0;

      vec3 pos = cam;
      vec3 prev = cam;
      vec3 col = vec3(0.0);
      float transmit = 1.0;
      bool captured = false;

      for(int i=0;i<200;i++){
        u += du * dphi;
        float ddu = -u * (1.0 - 1.5*u*u);
        du += ddu * dphi;
        phi += dphi;
        if(u < 0.0) break;                 // escaped to infinity
        prev = pos;
        pos = (cos(phi)*nrm + sin(phi)*tng) / u;
        if(u > 1.0){ captured = true; break; }  // crossed the horizon

        // accretion disk crossing of the equatorial plane y = 0
        if(prev.y * pos.y < 0.0){
          float k = prev.y / (prev.y - pos.y);
          vec3 hit = mix(prev, pos, k);
          float r = length(hit);
          if(r > DISK_IN && r < DISK_OUT){
            float ang = atan(hit.z, hit.x);
            float spin = iTime * 0.5;
            float n = fbm(vec3(cos(ang), sin(ang), 0.0)*r*0.9 + vec3(0.0,0.0,spin) + vec3(ang*2.0));
            float nn = fbm(vec3(cos(ang), sin(ang), 0.0)*r*3.0 - vec3(0.0,0.0,spin*1.7));
            float edge = smoothstep(DISK_IN, DISK_IN+1.2, r) * smoothstep(DISK_OUT, DISK_OUT*0.4, r);
            float dens = edge * (0.25 + 0.6*n + 0.3*nn);
            // temperature: hot blue-white inside -> orange -> deep red outside
            vec3 dcol = mix(vec3(0.75,0.86,1.0), vec3(1.0,0.95,0.82), smoothstep(DISK_IN, 4.5, r));
            dcol = mix(dcol, vec3(1.0,0.42,0.12), smoothstep(4.5, DISK_OUT, r));
            // relativistic orbital velocity + Doppler beaming (oseiskar form)
            vec3 vdisk = vec3(-hit.z, 0.0, hit.x) / sqrt(2.0*(r-1.0)) / (r*r);
            float g = 1.0 / sqrt(max(1.0e-4, 1.0 - dot(vdisk, vdisk)));
            float dopp = g * (1.0 + dot(ray, vdisk));
            float beam = clamp(1.0 / (dopp*dopp*dopp), 0.15, 7.0);
            dcol = mix(dcol, vec3(0.6,0.78,1.0), clamp((1.0/dopp - 1.0)*0.6, 0.0, 0.55));
            float em = dens * beam * 1.9;
            col += transmit * dcol * em;
            transmit *= clamp(1.0 - dens*0.9, 0.0, 1.0);
          }
        }
        if(transmit < 0.02) break;
      }

      if(!captured && transmit > 0.0){
        vec3 dir = normalize(pos - prev);
        col += transmit * starField(dir);
      }

      // tonemap + grade + gentle vignette
      col = col / (col + vec3(1.0));
      col = pow(col, vec3(0.80)) * 1.08;
      col *= 1.0 - 0.22*dot(uv, uv);
      gl_FragColor = vec4(col, 1.0);
    }
  `

  const compile = (type: number, src: string): WebGLShader | null => {
    const sh = gl.createShader(type)
    if (!sh) return null
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('[ThemeAmbient] shader:', gl.getShaderInfoLog(sh))
      gl.deleteShader(sh)
      return null
    }
    return sh
  }

  const vs = compile(gl.VERTEX_SHADER, vsSrc)
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc)
  if (!vs || !fs) return null
  const prog = gl.createProgram()
  if (!prog) return null
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('[ThemeAmbient] link:', gl.getProgramInfoLog(prog))
    return null
  }
  gl.useProgram(prog)

  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const ploc = gl.getAttribLocation(prog, 'p')
  gl.enableVertexAttribArray(ploc)
  gl.vertexAttribPointer(ploc, 2, gl.FLOAT, false, 0, 0)
  const uRes = gl.getUniformLocation(prog, 'iResolution')
  const uTime = gl.getUniformLocation(prog, 'iTime')

  let bw = 2
  let bh = 2
  return {
    resize(w, h, dpr) {
      // A raymarch is costly, so the backing store is capped in height and the
      // canvas is CSS-stretched to fill; aspect is preserved so nothing warps.
      const targetH = Math.min(Math.round(h * dpr), 760)
      const scale = targetH / Math.max(1, h)
      bw = Math.max(2, Math.round(w * scale))
      bh = Math.max(2, targetH)
      canvas.width = bw
      canvas.height = bh
      gl.viewport(0, 0, bw, bh)
    },
    frame(t) {
      gl.useProgram(prog)
      gl.uniform2f(uRes, bw, bh)
      gl.uniform1f(uTime, t)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
    dispose() {
      const ext = gl.getExtension('WEBGL_lose_context')
      if (ext) ext.loseContext()
    }
  }
}

/* ----------------------------------------------------------------- shared */

function fit(canvas: HTMLCanvasElement, w: number, h: number, dpr: number): { ctx: CanvasRenderingContext2D; W: number; H: number; DPR: number } {
  const DPR = Math.min(dpr, 2)
  const W = Math.max(2, Math.round(w * DPR))
  const H = Math.max(2, Math.round(h * DPR))
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  return { ctx, W, H, DPR }
}

/* ----------------------------------------------------------------- midnight */

function createMoon(canvas: HTMLCanvasElement): Renderer | null {
  let ctx: CanvasRenderingContext2D | null = null
  let W = 2
  let H = 2
  let DPR = 1
  let moon: HTMLCanvasElement | null = null
  let last = 0

  const stars = Array.from({ length: 300 }, () => ({
    x: Math.random(),
    y: Math.random() * 0.95,
    r: Math.random() * 1.5 + 0.3,
    ph: Math.random() * TAU,
    sp: 0.5 + Math.random() * 2.2,
    layer: Math.random()
  }))
  const shoots: { x: number; y: number; vx: number; vy: number; life: number }[] = []
  let nextShoot = 2 + Math.random() * 4

  const buildMoon = (R: number): HTMLCanvasElement => {
    const d = Math.ceil(R * 2 + 6)
    const off = document.createElement('canvas')
    off.width = d
    off.height = d
    const o = off.getContext('2d') as CanvasRenderingContext2D
    const cx = d / 2
    const cy = d / 2
    const lx = -0.5
    const ly = -0.58 // light direction (upper-left)

    const base = o.createRadialGradient(cx + lx * R * 0.55, cy + ly * R * 0.55, R * 0.1, cx, cy, R)
    base.addColorStop(0, '#fdfbf4')
    base.addColorStop(0.6, '#e6e9f1')
    base.addColorStop(1, '#a9b1c7')
    o.fillStyle = base
    o.beginPath()
    o.arc(cx, cy, R, 0, TAU)
    o.fill()

    o.save()
    o.beginPath()
    o.arc(cx, cy, R, 0, TAU)
    o.clip()

    // maria (dark seas)
    o.globalCompositeOperation = 'multiply'
    for (const [mx, my, mr] of [
      [0.36, 0.42, 0.3],
      [0.6, 0.58, 0.24],
      [0.52, 0.3, 0.17],
      [0.68, 0.44, 0.15]
    ]) {
      const gx = cx + (mx - 0.5) * 2 * R
      const gy = cy + (my - 0.5) * 2 * R
      const g = o.createRadialGradient(gx, gy, 0, gx, gy, mr * R)
      g.addColorStop(0, 'rgba(150,158,182,1)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      o.fillStyle = g
      o.fillRect(0, 0, d, d)
    }
    o.globalCompositeOperation = 'source-over'

    // craters with lit rim + shadowed floor for real relief
    for (let i = 0; i < 95; i++) {
      const a = Math.random() * TAU
      const rr = Math.sqrt(Math.random()) * R * 0.95
      const px = cx + Math.cos(a) * rr
      const py = cy + Math.sin(a) * rr
      const cr = Math.random() * Math.random() * R * 0.11 + 1.2
      o.globalCompositeOperation = 'multiply'
      const sg = o.createRadialGradient(px - lx * cr * 0.4, py - ly * cr * 0.4, cr * 0.1, px, py, cr)
      sg.addColorStop(0, 'rgba(118,124,146,0)')
      sg.addColorStop(0.72, 'rgba(104,110,136,0.5)')
      sg.addColorStop(1, 'rgba(90,96,120,0)')
      o.fillStyle = sg
      o.beginPath()
      o.arc(px, py, cr, 0, TAU)
      o.fill()
      o.globalCompositeOperation = 'screen'
      const hx = px + lx * cr * 0.5
      const hy = py + ly * cr * 0.5
      const hg = o.createRadialGradient(hx, hy, 0, hx, hy, cr * 0.9)
      hg.addColorStop(0, 'rgba(255,255,255,0.45)')
      hg.addColorStop(1, 'rgba(255,255,255,0)')
      o.fillStyle = hg
      o.beginPath()
      o.arc(px, py, cr, 0, TAU)
      o.fill()
    }
    o.globalCompositeOperation = 'source-over'

    // limb darkening + night terminator toward lower-right
    const lg = o.createRadialGradient(cx, cy, R * 0.6, cx, cy, R)
    lg.addColorStop(0, 'rgba(0,0,0,0)')
    lg.addColorStop(1, 'rgba(18,22,40,0.55)')
    o.fillStyle = lg
    o.fillRect(0, 0, d, d)
    const tg = o.createLinearGradient(cx - R, cy - R, cx + R, cy + R)
    tg.addColorStop(0, 'rgba(0,0,0,0)')
    tg.addColorStop(0.72, 'rgba(5,8,20,0)')
    tg.addColorStop(1, 'rgba(3,5,16,0.78)')
    o.fillStyle = tg
    o.fillRect(0, 0, d, d)
    o.restore()
    return off
  }

  return {
    resize(w, h, dpr) {
      const r = fit(canvas, w, h, dpr)
      ctx = r.ctx
      W = r.W
      H = r.H
      DPR = r.DPR
      moon = buildMoon(Math.max(70, Math.min(W, H) * 0.17))
    },
    frame(t) {
      if (!ctx) return
      const dt = Math.min(0.05, Math.max(0, t - last))
      last = t
      ctx.clearRect(0, 0, W, H)

      // milky-way band
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const mw = ctx.createLinearGradient(0, H * 0.08, W, H * 0.5)
      mw.addColorStop(0, 'rgba(60,70,130,0)')
      mw.addColorStop(0.5, 'rgba(96,106,168,0.1)')
      mw.addColorStop(1, 'rgba(60,70,130,0)')
      ctx.fillStyle = mw
      ctx.fillRect(0, 0, W, H)
      ctx.restore()

      // starfield (parallax layers + twinkle)
      for (const s of stars) {
        const tw = 0.4 + 0.6 * Math.sin(t * s.sp + s.ph)
        ctx.globalAlpha = Math.max(0, (0.22 + 0.78 * s.layer) * tw)
        ctx.fillStyle = s.layer > 0.82 ? '#ffffff' : '#dde6ff'
        ctx.beginPath()
        ctx.arc(s.x * W, s.y * H, s.r * DPR * (0.55 + 0.45 * s.layer), 0, TAU)
        ctx.fill()
      }
      ctx.globalAlpha = 1

      // moon glow + body
      const mx = W * 0.8
      const my = H * 0.26
      const R = moon ? moon.width / 2 : Math.min(W, H) * 0.17
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const halo = ctx.createRadialGradient(mx, my, R * 0.5, mx, my, R * 3.2)
      halo.addColorStop(0, 'rgba(150,170,232,0.32)')
      halo.addColorStop(1, 'rgba(150,170,232,0)')
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(mx, my, R * 3.2, 0, TAU)
      ctx.fill()
      ctx.restore()
      if (moon) {
        const bob = Math.sin(t * 0.2) * R * 0.015
        ctx.drawImage(moon, mx - moon.width / 2, my - moon.height / 2 + bob)
      }

      // shooting stars
      nextShoot -= dt
      if (nextShoot <= 0) {
        nextShoot = 5 + Math.random() * 7
        const sp = (0.5 + Math.random() * 0.4) * W
        shoots.push({ x: Math.random() * W * 0.5, y: Math.random() * H * 0.35, vx: sp, vy: sp * 0.4, life: 0.9 + Math.random() * 0.5 })
      }
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      for (let i = shoots.length - 1; i >= 0; i--) {
        const sh = shoots[i]
        sh.x += sh.vx * dt
        sh.y += sh.vy * dt
        sh.life -= dt
        if (sh.life <= 0 || sh.x > W + 50 || sh.y > H + 50) {
          shoots.splice(i, 1)
          continue
        }
        const tailX = sh.x - sh.vx * 0.12
        const tailY = sh.y - sh.vy * 0.12
        const g = ctx.createLinearGradient(tailX, tailY, sh.x, sh.y)
        g.addColorStop(0, 'rgba(200,220,255,0)')
        g.addColorStop(1, 'rgba(255,255,255,0.95)')
        ctx.strokeStyle = g
        ctx.lineWidth = 1.6 * DPR
        ctx.beginPath()
        ctx.moveTo(tailX, tailY)
        ctx.lineTo(sh.x, sh.y)
        ctx.stroke()
      }
      ctx.restore()
    },
    dispose() {}
  }
}

/* ----------------------------------------------------------------- crimson */

function createCrimson(canvas: HTMLCanvasElement): Renderer | null {
  let ctx: CanvasRenderingContext2D | null = null
  let W = 2
  let H = 2
  let DPR = 1
  let last = 0
  const mkEmber = (): { x: number; y: number; vy: number; sz: number; ph: number; warm: number } => ({
    x: 0.45 + (Math.random() - 0.5) * 0.7,
    y: 1 + Math.random() * 0.3,
    vy: 0.03 + Math.random() * 0.06,
    sz: Math.random() * 2 + 0.6,
    ph: Math.random() * TAU,
    warm: Math.random()
  })
  const embers = Array.from({ length: 80 }, mkEmber)

  return {
    resize(w, h, dpr) {
      const r = fit(canvas, w, h, dpr)
      ctx = r.ctx
      W = r.W
      H = r.H
      DPR = r.DPR
    },
    frame(t) {
      if (!ctx) return
      const dt = Math.min(0.05, Math.max(0, t - last))
      last = t
      ctx.clearRect(0, 0, W, H)
      const cx = W * 0.76
      const cy = H * 0.24
      const R = Math.min(W, H) * 0.22

      // atmospheric halo
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const halo = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 4.6)
      halo.addColorStop(0, 'rgba(180,20,30,0.45)')
      halo.addColorStop(0.3, 'rgba(120,12,22,0.2)')
      halo.addColorStop(1, 'rgba(60,4,10,0)')
      ctx.fillStyle = halo
      ctx.fillRect(0, 0, W, H)
      ctx.restore()

      // living corona rays
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      ctx.translate(cx, cy)
      const rays = 96
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * TAU
        const flick = 0.5 + 0.5 * Math.sin(t * 2 + i * 1.7) * Math.sin(t * 0.7 + i)
        const len = R * (1.12 + 0.55 * flick)
        const g = ctx.createLinearGradient(Math.cos(a) * R, Math.sin(a) * R, Math.cos(a) * len, Math.sin(a) * len)
        g.addColorStop(0, `rgba(255,96,42,${(0.26 * flick + 0.05).toFixed(3)})`)
        g.addColorStop(1, 'rgba(120,6,14,0)')
        ctx.strokeStyle = g
        ctx.lineWidth = R * 0.022
        ctx.beginPath()
        ctx.moveTo(Math.cos(a) * R * 0.98, Math.sin(a) * R * 0.98)
        ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len)
        ctx.stroke()
      }
      ctx.restore()

      // bright corona ring
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const ring = ctx.createRadialGradient(cx, cy, R * 0.82, cx, cy, R * 1.26)
      ring.addColorStop(0, 'rgba(0,0,0,0)')
      ring.addColorStop(0.5, 'rgba(255,70,40,0.78)')
      ring.addColorStop(0.64, 'rgba(255,142,70,0.9)')
      ring.addColorStop(1, 'rgba(120,6,14,0)')
      ctx.fillStyle = ring
      ctx.beginPath()
      ctx.arc(cx, cy, R * 1.26, 0, TAU)
      ctx.fill()
      ctx.restore()

      // dark eclipse body
      const body = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.2, R * 0.1, cx, cy, R)
      body.addColorStop(0, '#2a0206')
      body.addColorStop(0.7, '#160103')
      body.addColorStop(1, '#050000')
      ctx.fillStyle = body
      ctx.beginPath()
      ctx.arc(cx, cy, R, 0, TAU)
      ctx.fill()
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const limb = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R)
      limb.addColorStop(0, 'rgba(120,10,16,0)')
      limb.addColorStop(1, 'rgba(200,30,30,0.4)')
      ctx.fillStyle = limb
      ctx.beginPath()
      ctx.arc(cx, cy, R, 0, TAU)
      ctx.fill()
      ctx.restore()

      // breathing pulse
      const pulse = 0.5 + 0.5 * Math.sin(t * 0.8)
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const pr = R * (1.4 + 0.3 * pulse)
      const pg = ctx.createRadialGradient(cx, cy, R, cx, cy, pr)
      pg.addColorStop(0, `rgba(180,15,22,${(0.16 + 0.12 * pulse).toFixed(3)})`)
      pg.addColorStop(1, 'rgba(180,15,22,0)')
      ctx.fillStyle = pg
      ctx.beginPath()
      ctx.arc(cx, cy, pr, 0, TAU)
      ctx.fill()
      ctx.restore()

      // rising embers
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      for (const e of embers) {
        e.y -= e.vy * dt
        e.ph += dt * 3
        if (e.y < -0.05) Object.assign(e, mkEmber())
        const ex = (e.x + Math.sin(e.ph) * 0.012) * W
        const ey = e.y * H
        const fl = 0.5 + 0.5 * Math.sin(e.ph * 2)
        ctx.fillStyle = `rgba(255,${Math.floor(70 + 110 * e.warm)},40,${(0.5 * fl).toFixed(3)})`
        ctx.beginPath()
        ctx.arc(ex, ey, e.sz * DPR * (0.6 + 0.6 * fl), 0, TAU)
        ctx.fill()
      }
      ctx.restore()

      // low red haze
      const bh = ctx.createLinearGradient(0, H, 0, H * 0.55)
      bh.addColorStop(0, 'rgba(90,6,14,0.32)')
      bh.addColorStop(1, 'rgba(90,6,14,0)')
      ctx.fillStyle = bh
      ctx.fillRect(0, H * 0.55, W, H * 0.45)
    },
    dispose() {}
  }
}

/* ------------------------------------------------------------------- cyber */

function createCyber(canvas: HTMLCanvasElement): Renderer | null {
  let ctx: CanvasRenderingContext2D | null = null
  let W = 2
  let H = 2
  let DPR = 1
  let last = 0
  let scroll = 0
  const rain = Array.from({ length: 64 }, () => ({
    x: Math.random(),
    y: Math.random(),
    sp: 0.25 + Math.random() * 0.9,
    len: 0.04 + Math.random() * 0.1
  }))

  return {
    resize(w, h, dpr) {
      const r = fit(canvas, w, h, dpr)
      ctx = r.ctx
      W = r.W
      H = r.H
      DPR = r.DPR
    },
    frame(t) {
      if (!ctx) return
      const dt = Math.min(0.05, Math.max(0, t - last))
      last = t
      scroll = (scroll + dt * 0.5) % 1
      ctx.clearRect(0, 0, W, H)
      const hY = H * 0.56

      // upper sky wash + digital rain
      const sky = ctx.createLinearGradient(0, 0, 0, hY)
      sky.addColorStop(0, 'rgba(12,6,34,0)')
      sky.addColorStop(1, 'rgba(46,10,66,0.16)')
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, W, hY)

      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, W, hY)
      ctx.clip()
      ctx.globalCompositeOperation = 'screen'
      for (const d of rain) {
        d.y = (d.y + d.sp * dt) % 1
        const x = d.x * W
        const y = d.y * hY
        const h2 = d.len * hY
        const g = ctx.createLinearGradient(x, y - h2, x, y)
        g.addColorStop(0, 'rgba(0,255,180,0)')
        g.addColorStop(1, 'rgba(130,255,210,0.65)')
        ctx.strokeStyle = g
        ctx.lineWidth = 1.3 * DPR
        ctx.beginPath()
        ctx.moveTo(x, y - h2)
        ctx.lineTo(x, y)
        ctx.stroke()
      }
      ctx.restore()

      // sliced neon sun
      const sx = W * 0.5
      const sr = Math.min(W, H) * 0.22
      const sy = hY - sr * 0.08
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, W, hY)
      ctx.clip()
      const sg = ctx.createLinearGradient(sx, sy - sr, sx, sy + sr)
      sg.addColorStop(0, '#ffe44d')
      sg.addColorStop(0.5, '#ff5bb0')
      sg.addColorStop(1, '#a01e8f')
      ctx.fillStyle = sg
      ctx.shadowColor = 'rgba(255,70,160,0.85)'
      ctx.shadowBlur = 55 * DPR
      ctx.beginPath()
      ctx.arc(sx, sy, sr, 0, TAU)
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.globalCompositeOperation = 'destination-out'
      for (let i = 0; i < 7; i++) {
        const yy = sy - sr * 0.12 + i * (sr * 0.17)
        ctx.fillRect(sx - sr, yy, sr * 2, (i + 2) * 0.9 * DPR)
      }
      ctx.restore()

      // perspective grid floor
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, hY, W, H - hY)
      ctx.clip()
      ctx.shadowColor = 'rgba(0,230,255,0.9)'
      ctx.shadowBlur = 8 * DPR
      const vx = W * 0.5
      const cols = 26
      ctx.strokeStyle = 'rgba(0,230,255,0.5)'
      ctx.lineWidth = 1.1 * DPR
      for (let i = -cols; i <= cols; i++) {
        const fx = vx + (i / cols) * W * 1.5
        ctx.beginPath()
        ctx.moveTo(vx, hY)
        ctx.lineTo(fx, H)
        ctx.stroke()
      }
      const rows = 20
      for (let i = 0; i < rows; i++) {
        const f = (i + scroll) / rows
        const yy = hY + (H - hY) * Math.pow(f, 2.2)
        const a = Math.max(0, 1 - f) * 0.6
        ctx.strokeStyle = `rgba(255,0,200,${a.toFixed(3)})`
        ctx.beginPath()
        ctx.moveTo(0, yy)
        ctx.lineTo(W, yy)
        ctx.stroke()
      }
      ctx.restore()

      // horizon glow line
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const hg = ctx.createLinearGradient(0, hY - 6 * DPR, 0, hY + 6 * DPR)
      hg.addColorStop(0, 'rgba(0,230,255,0)')
      hg.addColorStop(0.5, 'rgba(120,240,255,0.7)')
      hg.addColorStop(1, 'rgba(0,230,255,0)')
      ctx.fillStyle = hg
      ctx.fillRect(0, hY - 6 * DPR, W, 12 * DPR)
      ctx.restore()
    },
    dispose() {}
  }
}

/* ------------------------------------------------------------------- mount */

function build(theme: string, canvas: HTMLCanvasElement): Renderer | null {
  if (theme === 'obsidian') return createBlackHole(canvas)
  if (theme === 'midnight') return createMoon(canvas)
  if (theme === 'crimson') return createCrimson(canvas)
  if (theme === 'cyber') return createCyber(canvas)
  return null
}

function SceneCanvas({ theme, reduceMotion }: { theme: string; reduceMotion: boolean }): ReactNode {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let renderer: Renderer | null = null
    try {
      renderer = build(theme, canvas)
    } catch (err) {
      console.warn('[ThemeAmbient] renderer failed:', err)
      renderer = null
    }
    if (!renderer) return

    const dprCap = theme === 'obsidian' ? 1.5 : 2
    const resize = (): void => {
      const w = canvas.clientWidth || window.innerWidth
      const h = canvas.clientHeight || window.innerHeight
      renderer?.resize(w, h, Math.min(window.devicePixelRatio || 1, dprCap))
    }
    resize()
    window.addEventListener('resize', resize)

    let raf = 0
    let running = false
    const start = performance.now()
    const loop = (): void => {
      if (!running) return
      renderer?.frame((performance.now() - start) / 1000)
      if (!document.hidden) raf = requestAnimationFrame(loop)
      else running = false
    }
    if (reduceMotion) {
      renderer.frame(6)
    } else {
      running = true
      raf = requestAnimationFrame(loop)
    }

    const onVis = (): void => {
      if (document.hidden) {
        running = false
        cancelAnimationFrame(raf)
      } else if (!reduceMotion && !running) {
        running = true
        raf = requestAnimationFrame(loop)
      }
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVis)
      renderer?.dispose()
    }
  }, [theme, reduceMotion])

  return <canvas ref={ref} aria-hidden />
}

export function ThemeAmbient(): ReactNode {
  const { settings } = useApp()
  // Use the EFFECTIVE theme: when a secret skin is on it forces its own theme
  // (secret500k / secret1b), which is not one of these, so this shader scene is
  // skipped and the secret wallpaper is the only backdrop (no two-layer overlap).
  const theme = effectiveTheme(settings.secretSkin, settings.theme)
  if (theme !== 'obsidian' && theme !== 'midnight' && theme !== 'crimson' && theme !== 'cyber') return null
  return (
    <div className="fx-sky" aria-hidden>
      <SceneCanvas key={theme} theme={theme} reduceMotion={settings.reduceMotion} />
    </div>
  )
}
