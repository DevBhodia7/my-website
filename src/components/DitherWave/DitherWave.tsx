import { useEffect, useRef } from 'react'

interface DitherWaveProps {
  className?: string
  backgroundColor?: string
  color?: string
  highlightColor?: string
  pixelSize?: number
  scale?: number
  sharpness?: number
  // How strongly the waves twist and fold
  intensity?: number
  speed?: number
  interactive?: boolean
  // How hard the pointer pushes the waves around, and how much it lights them up
  pointerStrength?: number
  pointerGlow?: number
}

function hexToRgb(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  return [r, g, b]
}

const MAX_RIPPLES = 4

const VERT = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`

const FRAG = `
precision mediump float;
uniform vec2  u_res;
uniform float u_time;
uniform float u_clock;
uniform vec2  u_mouse;
uniform float u_hover;
uniform float u_vel;
uniform vec3  u_rip[${MAX_RIPPLES}];
uniform vec3  u_bg;
uniform vec3  u_col;
uniform vec3  u_hi;
uniform float u_scale;
uniform float u_sharp;
uniform float u_amp;
uniform float u_push;
uniform float u_glow;

// Ordered (Bayer) dither threshold, 8x8, built from 2x2 steps
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (uv - 0.5) * aspect * u_scale;
  float t = u_time * 0.18;
  float lift = 0.0;

  // Pointer: bulge the field outward and swirl it, harder the faster it moves
  vec2 m = (u_mouse - 0.5) * aspect * u_scale;
  vec2 d = p - m;
  float near = exp(-dot(d, d) * 0.45) * u_hover;
  p += d * near * u_push * (0.35 + u_vel * 1.2);
  p += vec2(-d.y, d.x) * near * u_push * u_vel * 1.6;
  lift += near * u_glow;

  // Click / tap ripples: an expanding ring that shoves and brightens the bands
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec3 r = u_rip[i];
    float age = u_clock - r.z;
    if (age < 0.0 || age > 2.5) continue;
    vec2 rd = p - (r.xy - 0.5) * aspect * u_scale;
    float dist = length(rd);
    float ring = exp(-pow((dist - age * 2.4) * 2.2, 2.0)) * exp(-age * 1.6);
    p += rd / max(dist, 0.001) * ring * 0.45;
    lift += ring * 0.55;
  }

  // Domain warp: each pass folds the field into itself, giving long flowing ribbons
  for (int i = 1; i < 6; i++) {
    float fi = float(i);
    p.x += u_amp * 0.55 / fi * sin(fi * p.y + t + 0.3 * fi);
    p.y += u_amp * 0.45 / fi * cos(fi * p.x + t * 0.8 + 0.7 * fi);
  }

  // Ridged bands: bright cores fading out to black
  float band = 0.5 + 0.5 * sin(p.x * 2.2 + p.y * 0.5);
  float l = clamp(pow(band, u_sharp) + lift * (0.35 + band), 0.0, 1.0);

  // Three tones (bg -> colour -> highlight), dithered between neighbours
  float s = l * 2.0;
  float lvl = floor(s) + step(bayer8(gl_FragCoord.xy), fract(s));
  vec3 col = lvl < 0.5 ? u_bg : (lvl < 1.5 ? u_col : u_hi);

  gl_FragColor = vec4(col, 1.0);
}
`

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!
  gl.shaderSource(s, src)
  gl.compileShader(s)
  return s
}

export default function DitherWave({
  className = '',
  backgroundColor = '#070708',
  color = '#5B4FFF',
  highlightColor = '#F2F2F0',
  pixelSize = 3,
  scale = 3,
  sharpness = 2.5,
  intensity = 1,
  speed = 1,
  interactive = true,
  pointerStrength = 1,
  pointerGlow = 0.6,
}: DitherWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { antialias: false })
    if (!gl) return

    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
    const prog = gl.createProgram()!
    gl.attachShader(prog, vs); gl.attachShader(prog, fs)
    gl.linkProgram(prog); gl.useProgram(prog)

    const quad = new Float32Array([-1,-1, 1,-1, -1,1, 1,1])
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(prog, 'a_pos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const u = (n: string) => gl.getUniformLocation(prog, n)
    const uRes = u('u_res'), uTime = u('u_time'), uClock = u('u_clock')
    const uMouse = u('u_mouse'), uHover = u('u_hover'), uVel = u('u_vel'), uRip = u('u_rip')
    gl.uniform3f(u('u_bg'), ...hexToRgb(backgroundColor))
    gl.uniform3f(u('u_col'), ...hexToRgb(color))
    gl.uniform3f(u('u_hi'), ...hexToRgb(highlightColor))
    gl.uniform1f(u('u_scale'), scale)
    gl.uniform1f(u('u_sharp'), sharpness)
    gl.uniform1f(u('u_amp'), intensity)
    gl.uniform1f(u('u_push'), interactive ? pointerStrength : 0)
    gl.uniform1f(u('u_glow'), interactive ? pointerGlow : 0)

    // Pointer state: target is where the pointer is, mouse eases towards it
    const target = { x: 0.5, y: 0.5 }
    const mouse = { x: 0.5, y: 0.5 }
    let inside = false, hover = 0, vel = 0
    const ripples = new Float32Array(MAX_RIPPLES * 3).fill(-100)
    let nextRipple = 0

    let t = 0, clock = 0, last = 0
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const render = () => {
      gl.uniform1f(uTime, t)
      gl.uniform1f(uClock, clock)
      gl.uniform2f(uMouse, mouse.x, mouse.y)
      gl.uniform1f(uHover, hover)
      gl.uniform1f(uVel, vel)
      gl.uniform3fv(uRip, ripples)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    // Draw at 1/pixelSize resolution; CSS scales it up with hard pixel edges
    const resize = () => {
      canvas.width = Math.max(1, Math.round(canvas.offsetWidth / pixelSize))
      canvas.height = Math.max(1, Math.round(canvas.offsetHeight / pixelSize))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uRes, canvas.width, canvas.height)
      render()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const toUv = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      return { x: (e.clientX - rect.left) / rect.width, y: 1 - (e.clientY - rect.top) / rect.height }
    }
    const onMove = (e: PointerEvent) => {
      const p = toUv(e)
      if (!inside) { mouse.x = p.x; mouse.y = p.y }
      target.x = p.x; target.y = p.y
      inside = true
    }
    const onLeave = () => { inside = false }
    const onDown = (e: PointerEvent) => {
      onMove(e)
      const p = toUv(e)
      ripples.set([p.x, p.y, clock], nextRipple * 3)
      nextRipple = (nextRipple + 1) % MAX_RIPPLES
    }
    const host = canvas.parentElement ?? canvas
    if (interactive) {
      host.addEventListener('pointermove', onMove)
      host.addEventListener('pointerdown', onDown)
      host.addEventListener('pointerleave', onLeave)
    }

    const loop = (ts: number) => {
      const dt = last ? Math.min((ts - last) / 1000, 0.05) : 0
      last = ts
      const ease = 1 - Math.exp(-dt * 9)
      const dx = target.x - mouse.x, dy = target.y - mouse.y
      mouse.x += dx * ease; mouse.y += dy * ease
      // Speed of the eased pointer, smoothed so it swells and settles
      const speedNow = dt ? Math.min(Math.hypot(dx, dy) * ease / dt, 3) : 0
      vel += (speedNow - vel) * (1 - Math.exp(-dt * 4))
      hover += ((inside ? 1 : 0) - hover) * (1 - Math.exp(-dt * 4))
      clock += dt
      t += dt * speed * (1 + vel * 1.5)
      render()
      rafRef.current = requestAnimationFrame(loop)
    }

    // Only animate while the hero is on screen
    const io = new IntersectionObserver(([en]) => {
      cancelAnimationFrame(rafRef.current)
      if (en.isIntersecting && !reduced) { last = 0; rafRef.current = requestAnimationFrame(loop) }
    })
    io.observe(canvas)

    return () => {
      cancelAnimationFrame(rafRef.current)
      ro.disconnect()
      io.disconnect()
      if (interactive) {
        host.removeEventListener('pointermove', onMove)
        host.removeEventListener('pointerdown', onDown)
        host.removeEventListener('pointerleave', onLeave)
      }
      gl.deleteProgram(prog)
    }
  }, [backgroundColor, color, highlightColor, pixelSize, scale, sharpness, intensity, speed, interactive, pointerStrength, pointerGlow])

  return <canvas ref={canvasRef} className={`w-full h-full [image-rendering:pixelated] ${className}`} />
}
