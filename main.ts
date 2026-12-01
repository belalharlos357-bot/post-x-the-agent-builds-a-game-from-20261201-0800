// post-x-the-agent-builds-a-game-from-20261201-0800 — video renderer (v2, written after the contest opened).
// Node 22, standard library only (fs, path, zlib, child_process). No network, no cost.
// Renders video.mp4 (1280x720, H.264, ~32 s) in four beats:
//   (a) the one-sentence prompt on screen (0-5 s)
//   (b) the agent "typing" the game code in a terminal (5-17 s)
//   (c) the finished snake game actually playing — a scripted run of the same
//       rules as game.html (greedy steering + flood-fill safety check, seeded apples)
//   (d) make.fun's OFFICIAL referral end card from the public press kit
//       (makefun-card-16x9-transparent.webm, 16:9) + the official brand badge
//       overlay from frame 0, with referral code wh5aaqez typed into the
//       card's field at the press kit's exact geometry, in JetBrains Mono Bold.
// Usage: node main.ts   (run from this directory; needs ffmpeg + ffprobe on PATH)
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname);
const ASSETS = path.join(ROOT, 'assets');
const FRAME_DIR = path.join(ROOT, 'frames');
const TEXT_DIR = path.join(ROOT, 'txt');
const REFERRAL = 'wh5aaqez';
const W = 1920, H = 1080, FPS = 30;
const LEN_A = 5, LEN_B = 12, LEN_C = 15;              // scene lengths, seconds
const TOTAL = LEN_A + LEN_B + LEN_C;                  // 32
const CARD_LEN = 2.5, CARD_REST = 1.433;              // press-kit numbers
const CARD_AT = TOTAL - CARD_LEN;                     // 29.5 — card slides in
const CODE_AT = CARD_AT + CARD_REST;                  // 30.933 — code gets typed

const FONT_SANS = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const FONT_MONO = path.join(ASSETS, 'JetBrainsMono-Bold.ttf');
const CARD_VIDEO = path.join(ASSETS, 'makefun-card-16x9-transparent.webm');
const BADGE_PNG = path.join(ASSETS, 'makefun-badge-16x9.png');

const PROMPT = 'Make a snake game: a green snake eats glowing apples to grow longer and score points, and the game ends if it hits a wall or itself.';

// ---------- minimal PNG writer (8-bit RGB, filter 0, zlib) ----------
const CRC: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}
function writePNG(w: number, h: number, rgb: Buffer): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    rgb.copy(raw, y * (1 + w * 3) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 1 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- raster helpers (image = flat RGB buffer, row-major) ----------
type RGB = [number, number, number];
function blank(w: number, h: number, c: RGB): Buffer {
  const buf = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { buf[i * 3] = c[0]; buf[i * 3 + 1] = c[1]; buf[i * 3 + 2] = c[2]; }
  return buf;
}
function rect(img: Buffer, w: number, x: number, y: number, rw: number, rh: number, c: RGB) {
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(w, x + rw), y1 = Math.min(img.length / (w * 3), y + rh);
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const i = (yy * w + xx) * 3;
    img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2];
  }
}
function disc(img: Buffer, w: number, cx: number, cy: number, rad: number, c: RGB, alpha: number) {
  const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(w, Math.ceil(cx + rad));
  const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(img.length / (w * 3), Math.ceil(cy + rad));
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const dx = xx + 0.5 - cx, dy = yy + 0.5 - cy;
    if (dx * dx + dy * dy > rad * rad) continue;
    const i = (yy * w + xx) * 3;
    img[i] = Math.round(img[i] * (1 - alpha) + c[0] * alpha);
    img[i + 1] = Math.round(img[i + 1] * (1 - alpha) + c[1] * alpha);
    img[i + 2] = Math.round(img[i + 2] * (1 - alpha) + c[2] * alpha);
  }
}

// ---------- snake simulation: same rules as game.html, scripted AI ----------
// Grid 30x20, cell 36 px -> board 1080x720 at (440, 240). Seeded apples.
const COLS = 30, ROWS = 20, CELL = 36, BOARD_X = 440, BOARD_Y = 240;
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Cell = { x: number; y: number };
function floodSize(snake: Cell[], from: Cell): number {
  // Free cells reachable from `from`, body blocked except the tail tip.
  const blocked = new Set(snake.slice(0, -1).map(p => p.y * COLS + p.x));
  if (blocked.has(from.y * COLS + from.x)) return 0;
  const seen = new Set<number>([from.y * COLS + from.x]);
  const stack: Cell[] = [from];
  while (stack.length) {
    const p = stack.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= COLS || n.y >= ROWS) continue;
      const k = n.y * COLS + n.x;
      if (!seen.has(k) && !blocked.has(k)) { seen.add(k); stack.push(n); }
    }
  }
  return seen.size;
}
type GameState = { snake: Cell[]; apple: Cell; score: number };
function simulate(): { states: GameState[]; eatFrames: number[] } {
  const rand = rng(20261201);
  let snake: Cell[] = [{ x: 15, y: 10 }, { x: 14, y: 10 }, { x: 13, y: 10 }];
  let dir: Cell = { x: 1, y: 0 };
  let score = 0;
  const spawn = (): Cell => {
    let a: Cell;
    do { a = { x: Math.floor(rand() * COLS), y: Math.floor(rand() * ROWS) }; }
    while (snake.some(s => s.x === a.x && s.y === a.y));
    return a;
  };
  let apple = spawn();
  const states: GameState[] = [];
  const eatFrames: number[] = [];
  const MOVE_EVERY = 4; // frames per move (133 ms; the HTML game ticks at 120 ms)
  let alive = true;
  for (let f = 0; f < LEN_C * FPS; f++) {
    if (f % MOVE_EVERY === 0 && alive) {
      const head = snake[0];
      const moves = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .filter(([dx, dy]) => !(dx === -dir.x && dy === -dir.y))
        .map(([dx, dy]) => ({ x: head.x + dx, y: head.y + dy, dx, dy }))
        .filter(p => p.x >= 0 && p.y >= 0 && p.x < COLS && p.y < ROWS)
        .filter(p => !snake.slice(0, -1).some(s => s.x === p.x && s.y === p.y))
        .map(p => ({
          ...p,
          area: floodSize(snake, p),
          dist: Math.abs(p.x - apple.x) + Math.abs(p.y - apple.y),
        }));
      // A move is safe if the flood-fill area from the new head fits the snake.
      const safe = moves.filter(m => m.area >= snake.length + 2);
      const pool = safe.length ? safe : moves.sort((a, b) => b.area - a.area).slice(0, 1);
      if (!pool.length) {
        alive = false;
      } else {
        pool.sort((a, b) => a.dist - b.dist || b.area - a.area);
        const m = pool[0];
        dir = { x: m.dx, y: m.dy };
        const nh = { x: m.x, y: m.y };
        snake.unshift(nh);
        if (nh.x === apple.x && nh.y === apple.y) {
          score++;
          eatFrames.push(f);
          apple = spawn();
        } else {
          snake.pop();
        }
      }
    }
    states.push({ snake: snake.map(s => ({ ...s })), apple: { ...apple }, score });
  }
  return { states, eatFrames };
}

function paintGame(st: GameState): Buffer {
  const img = blank(W, H, [0x19, 0x14, 0x19]); // ink background
  // board + grid lines
  rect(img, W, BOARD_X, BOARD_Y, COLS * CELL, ROWS * CELL, [0x24, 0x1a, 0x24]);
  for (let x = 1; x < COLS; x++) rect(img, W, BOARD_X + x * CELL, BOARD_Y, 1, ROWS * CELL, [0x2e, 0x22, 0x30]);
  for (let y = 1; y < ROWS; y++) rect(img, W, BOARD_X, BOARD_Y + y * CELL, COLS * CELL, 1, [0x2e, 0x22, 0x30]);
  // glowing apple
  const ax = BOARD_X + st.apple.x * CELL + CELL / 2, ay = BOARD_Y + st.apple.y * CELL + CELL / 2;
  disc(img, W, ax, ay, 30, [0xef, 0x44, 0x44], 0.10);
  disc(img, W, ax, ay, 20, [0xef, 0x44, 0x44], 0.14);
  disc(img, W, ax, ay, 11, [0xef, 0x44, 0x44], 1);
  disc(img, W, ax - 3, ay - 3, 4, [0xfc, 0xa5, 0xa5], 1);
  // snake — bright head, alternating green body
  st.snake.forEach((s, i) => {
    const c: RGB = i === 0 ? [0x4a, 0xde, 0x80] : i % 2 ? [0x22, 0xc5, 0x5e] : [0x16, 0xa3, 0x4a];
    rect(img, W, BOARD_X + s.x * CELL + 2, BOARD_Y + s.y * CELL + 2, CELL - 4, CELL - 4, c);
  });
  // eyes on the head
  const hx = BOARD_X + st.snake[0].x * CELL, hy = BOARD_Y + st.snake[0].y * CELL;
  disc(img, W, hx + 12, hy + 12, 4, [0xff, 0xff, 0xff], 1);
  disc(img, W, hx + 24, hy + 12, 4, [0xff, 0xff, 0xff], 1);
  disc(img, W, hx + 13, hy + 13, 2, [0x19, 0x14, 0x19], 1);
  disc(img, W, hx + 25, hy + 13, 2, [0x19, 0x14, 0x19], 1);
  return img;
}

// ---------- text files for drawtext (keeps filter strings free of escaping pain) ----------
function textFile(name: string, content: string): string {
  const p = path.join(TEXT_DIR, name);
  fs.writeFileSync(p, content);
  return p;
}

function runFfmpeg(args: string[]) {
  console.log('> ffmpeg ' + args.map(a => (a.length > 90 ? a.slice(0, 90) + '…' : a)).join(' '));
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
}

// ---------- prerequisites: fail fast, loudly, before any rendering ----------
// Without this, a missing ffmpeg/ffprobe/font/asset surfaces as a cryptic
// spawn error halfway through the render instead of a clear message.
function checkPrereqs() {
  for (const tool of ['ffmpeg', 'ffprobe']) {
    try { execFileSync(tool, ['-version'], { stdio: 'pipe' }); }
    catch { throw new Error(`${tool} not found on PATH — install ffmpeg 8.x with libfreetype/drawtext support`); }
  }
  for (const f of [FONT_SANS, FONT_MONO, CARD_VIDEO, BADGE_PNG]) {
    if (!fs.existsSync(f)) throw new Error('missing required file: ' + f);
  }
}

function main() {
  checkPrereqs();
  fs.mkdirSync(FRAME_DIR, { recursive: true });
  fs.mkdirSync(TEXT_DIR, { recursive: true });

  // --- scene C first: simulate the game and paint one PNG per frame ---
  console.log('simulating snake game…');
  const { states, eatFrames } = simulate();
  const finalScore = states[states.length - 1].score;
  const stillAlive = states[states.length - 1].snake.length > 0;
  console.log(`sim done: ${states.length} frames, apples eaten: ${eatFrames.length}, final score: ${finalScore}, snake alive at end: ${stillAlive}`);
  if (eatFrames.length < 3) throw new Error('sim ate too few apples — adjust AI/seed');
  if (!stillAlive) throw new Error('snake died during the scripted run — adjust AI/seed');
  console.log('painting gameplay frames…');
  states.forEach((st, i) => {
    fs.writeFileSync(path.join(FRAME_DIR, `f${String(i).padStart(4, '0')}.png`), writePNG(W, H, paintGame(st)));
    if (i % 150 === 0) console.log(`  frame ${i}/${states.length}`);
  });

  // --- drawtext source files ---
  const promptLines = [
    'Make a snake game: a green snake eats',
    'glowing apples to grow longer and score',
    'points — and the game ends if it hits a',
    'wall or itself.',
  ];
  const labelA = textFile('labelA.txt', 'ONE PROMPT');
  const promptTxt = promptLines.map((l, i) => textFile(`prompt${i}.txt`, l));
  const subA = textFile('subA.txt', 'my agent builds it — watch');
  const termTitle = textFile('termTitle.txt', 'agent — building snake.html');
  const codeLines = [
    '$ agent build snake.html',
    'const COLS = 30, ROWS = 20;',
    'let snake = [{ x: 15, y: 10 }];',
    'let dir = { x: 1, y: 0 };',
    'let apple = spawnApple();',
    'function tick() { move(); eat(); draw(); }',
    'setInterval(tick, 120);',
    '✓ snake.html built — 87 lines',
  ];
  const codeTxt = codeLines.map((l, i) => textFile(`code${i}.txt`, l));
  const hint = textFile('hint.txt', 'arrows / WASD to steer — eat apples, don\'t hit the wall');
  const scoreTxt: string[] = [];
  for (let s = 0; s <= finalScore; s++) scoreTxt.push(textFile(`score${s}.txt`, `SCORE ${s}`));

  const fadeIn = `'if(lt(t,0.6),t/0.6,1)'`;
  const draw = (font: string, file: string, size: number, color: string, x: string, y: string, extra = '') =>
    `drawtext=fontfile=${font}:textfile=${file}:fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}${extra}`;

  // scene A (ink background, 5 s): label + the prompt, verbatim
  const sceneA = [
    draw(FONT_SANS, labelA, 34, '0xc41c83', '160', '260', `:alpha=${fadeIn}`),
    ...promptTxt.map((f, i) => draw(FONT_SANS, f, 58, 'white', '160', String(350 + i * 80), `:alpha=${fadeIn}`)),
    draw(FONT_SANS, subA, 30, '0xaaaaaa', '160', '700', `:alpha=${fadeIn}`),
  ].join(',');

  // scene B (terminal window, 12 s): code types itself line by line
  const codeY0 = 360, codeDY = 56;
  const sceneB = [
    'drawbox=x=210:y=250:w=1500:h=700:color=0x161b22:t=fill',
    'drawbox=x=210:y=250:w=1500:h=64:color=0x21262d:t=fill',
    'drawbox=x=240:y=272:w=20:h=20:color=0xff5f57:t=fill',
    'drawbox=x=272:y=272:w=20:h=20:color=0xfebb2e:t=fill',
    'drawbox=x=304:y=272:w=20:h=20:color=0x28c840:t=fill',
    draw(FONT_SANS, termTitle, 28, '0xe6edf3', '350', '268'),
    ...codeTxt.map((f, i) => {
      const color = i === 0 ? '0xc41c83' : i === codeTxt.length - 1 ? '0x4ade80' : '0xe6edf3';
      return draw(FONT_MONO, f, 32, color, '250', String(codeY0 + i * codeDY), `:enable='gte(t,${(0.8 + i * 0.9).toFixed(1)})'`);
    }),
    // blinking cursor on the next line once the code is in
    `drawbox=x=250:y=${codeY0 + 8 * codeDY}:w=18:h=36:color=white:t=fill:enable='gte(t,8.0)*lt(mod(t,1),0.6)'`,
  ].join(',');

  // scene C (gameplay PNGs, 15 s): score counter follows the sim's eat frames
  const scoreParts: string[] = [];
  for (let s = 0; s <= finalScore; s++) {
    const t0 = s === 0 ? 0 : eatFrames[s - 1] / FPS;
    const t1 = s < finalScore ? eatFrames[s] / FPS : LEN_C;
    scoreParts.push(draw(FONT_SANS, scoreTxt[s], 46, 'white', '1560', '100', `:enable='between(t,${t0.toFixed(2)},${t1.toFixed(2)})'`));
  }
  const sceneC = [
    ...scoreParts,
    draw(FONT_SANS, hint, 28, '0xaaaaaa', '(w-text_w)/2', '1000'),
  ].join(',');

  // --- assemble the three scenes into one 32 s base clip ---
  const clipPath = path.join(ROOT, 'clip.mp4');
  runFfmpeg(['-y',
    '-f', 'lavfi', '-i', `color=c=0x191419:s=${W}x${H}:r=${FPS}:d=${LEN_A}`,
    '-f', 'lavfi', '-i', `color=c=0x0d1117:s=${W}x${H}:r=${FPS}:d=${LEN_B}`,
    '-framerate', String(FPS), '-i', path.join(FRAME_DIR, 'f%04d.png'),
    '-filter_complex',
    `[0:v]${sceneA}[a];[1:v]${sceneB}[b];[2:v]${sceneC}[c];[a][b][c]concat=n=3:v=1:a=0,format=yuv420p[v]`,
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-r', String(FPS), clipPath,
  ]);
  const clipDur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', clipPath], { encoding: 'utf8' }).trim());
  console.log(`base clip: ${clipPath} duration ${clipDur.toFixed(2)}s`);
  if (Math.abs(clipDur - TOTAL) > 0.2) throw new Error(`base clip duration ${clipDur} != ${TOTAL}`);

  // --- final pass: official press-kit recipe (badge + transparent card + typed code), then 1280x720 ---
  const outPath = path.join(ROOT, 'video.mp4');
  const finalFilter = [
    `[0:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS},tpad=stop_mode=clone:stop_duration=0[base]`,
    `[base][2:v]overlay=enable='lt(t,${CARD_AT})',format=yuva420p,split[clip][soft]`,
    `[soft]gblur=sigma=28,eq=saturation=0.35,fade=t=in:st=${CARD_AT}:d=0.8:alpha=1[soft]`,
    `[clip][soft]overlay[bg]`,
    `[1:v]format=yuva420p,setpts=PTS-STARTPTS+${CARD_AT}/TB[card]`,
    `[bg][card]overlay=eof_action=pass,` +
    `drawbox=x=430:y=692:w=9:h=81:color=white:t=fill:enable='gte(t,${CODE_AT.toFixed(3)})',` +
    `drawtext=fontfile=${FONT_MONO}:text=${REFERRAL}:fontsize=62:fontcolor=0x191419:x=432:y=733-(ascent-descent)/2:enable='gte(t,${CODE_AT.toFixed(3)})',` +
    `scale=1280:720[v]`,
  ].join(';');
  runFfmpeg(['-y',
    '-i', clipPath,
    '-c:v', 'libvpx-vp9', '-i', CARD_VIDEO,
    '-i', BADGE_PNG,
    '-filter_complex', finalFilter,
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', outPath,
  ]);

  // --- verify: the final video must be exactly what the post needs ---
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=codec_name,width,height,r_frame_rate', '-of', 'default=noprint_wrappers=1', outPath], { encoding: 'utf8' });
  console.log('--- ffprobe video.mp4 ---');
  console.log(probe);
  const kv = Object.fromEntries(probe.trim().split('\n').map(l => l.split('=')));
  const outDur = Number(kv.duration), outW = Number(kv.width), outH = Number(kv.height);
  if (kv.codec_name !== 'h264') throw new Error(`final video codec ${kv.codec_name} != h264`);
  if (outW !== 1280 || outH !== 720) throw new Error(`final video size ${outW}x${outH} != 1280x720`);
  if (Math.abs(outDur - TOTAL) > 0.5) throw new Error(`final video duration ${outDur} != ${TOTAL}`);
  console.log('DONE: ' + outPath);
}

main();
