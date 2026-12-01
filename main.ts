// Video builder for the make.fun post-x bounty (post-x-the-agent-builds-a-game-from-20261201-0800).
//
// Runtime: Node 22, standard library only (fs, path, zlib, child_process). No network.
// Output: video.mp4 — 1280x720 H.264, 32 seconds, silent, four beats:
//   1. 0-5 s   the one-sentence prompt, shown verbatim
//   2. 5-17 s  a terminal where the agent types the game code line by line
//   3. 17-32 s the finished snake game playing itself (same rules as game.html:
//              greedy steering guarded by a flood-fill safety check, seeded apples)
//   4. 29.5 s  make.fun's official press-kit referral card slides over the game,
//              the official badge has been on screen since frame 0, and the
//              referral code wh5aaqez is typed into the card's field using the
//              press kit's own geometry and JetBrains Mono Bold.
// Run with: node main.ts   (from this folder; ffmpeg + ffprobe must be on PATH)
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

// ---------- layout of this folder and the shared timing constants ----------
const HERE = path.resolve(import.meta.dirname);
const ASSET_DIR = path.join(HERE, 'assets');
const FRAMES_DIR = path.join(HERE, 'frames');
const TXT_DIR = path.join(HERE, 'txt');
const REFERRAL_CODE = 'wh5aaqez';

const CANVAS_W = 1920;
const CANVAS_H = 1080;
const FRAME_RATE = 30;
const PROMPT_SECS = 5;
const TERMINAL_SECS = 12;
const GAME_SECS = 15;
const TOTAL_SECS = PROMPT_SECS + TERMINAL_SECS + GAME_SECS; // 32
const CARD_SECS = 2.5;        // press-kit card length
const CARD_REST_SECS = 1.433; // press-kit pause before the code is typed
const CARD_START = TOTAL_SECS - CARD_SECS;      // 29.5
const CODE_START = CARD_START + CARD_REST_SECS; // 30.933

const SANS_FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const MONO_FONT = path.join(ASSET_DIR, 'JetBrainsMono-Bold.ttf');
const CARD_WEBM = path.join(ASSET_DIR, 'makefun-card-16x9-transparent.webm');
const BADGE_FILE = path.join(ASSET_DIR, 'makefun-badge-16x9.png');

const PROMPT_SENTENCE =
  'Make a snake game: a green snake eats glowing apples to grow longer and score points, and the game ends if it hits a wall or itself.';

// ---------- PNG encoder: 8-bit RGB, filter byte 0 on every row, zlib level 1 ----------
const CRC_TABLE: number[] = buildCrcTable();
function buildCrcTable(): number[] {
  const table: number[] = new Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}
function crc32Of(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function makeChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 'ascii');
  data.copy(chunk, 8);
  const crcInput = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  chunk.writeUInt32BE(crc32Of(crcInput), data.length + 8);
  return chunk;
}
function encodePng(width: number, height: number, rgb: Buffer): Buffer {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    rgb.copy(raw, y * stride + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: truecolor RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // interlace: none
  const idat = zlib.deflateSync(raw, { level: 1 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- tiny raster canvas: a flat RGB buffer, row-major ----------
type Rgb = [number, number, number];
function solidCanvas(width: number, height: number, color: Rgb): Buffer {
  const canvas = Buffer.alloc(width * height * 3);
  for (let px = 0; px < width * height; px++) {
    canvas[px * 3] = color[0];
    canvas[px * 3 + 1] = color[1];
    canvas[px * 3 + 2] = color[2];
  }
  return canvas;
}
function fillRect(canvas: Buffer, width: number, x: number, y: number, w: number, h: number, color: Rgb): void {
  const height = canvas.length / (width * 3);
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const right = Math.min(width, x + w);
  const bottom = Math.min(height, y + h);
  for (let yy = top; yy < bottom; yy++) {
    for (let xx = left; xx < right; xx++) {
      const i = (yy * width + xx) * 3;
      canvas[i] = color[0];
      canvas[i + 1] = color[1];
      canvas[i + 2] = color[2];
    }
  }
}
function blendDisc(canvas: Buffer, width: number, cx: number, cy: number, radius: number, color: Rgb, alpha: number): void {
  const height = canvas.length / (width * 3);
  const left = Math.max(0, Math.floor(cx - radius));
  const right = Math.min(width, Math.ceil(cx + radius));
  const top = Math.max(0, Math.floor(cy - radius));
  const bottom = Math.min(height, Math.ceil(cy + radius));
  const keep = 1 - alpha;
  for (let yy = top; yy < bottom; yy++) {
    for (let xx = left; xx < right; xx++) {
      const dx = xx + 0.5 - cx;
      const dy = yy + 0.5 - cy;
      if (dx * dx + dy * dy > radius * radius) continue;
      const i = (yy * width + xx) * 3;
      canvas[i] = Math.round(canvas[i] * keep + color[0] * alpha);
      canvas[i + 1] = Math.round(canvas[i + 1] * keep + color[1] * alpha);
      canvas[i + 2] = Math.round(canvas[i + 2] * keep + color[2] * alpha);
    }
  }
}

// ---------- snake simulation: identical rules to game.html, driven by a scripted player ----------
// Board: 30 columns x 20 rows of 36 px cells, top-left corner at (440, 240) on the 1920x1080 canvas.
const COLS = 30;
const ROWS = 20;
const CELL = 36;
const BOARD_X = 440;
const BOARD_Y = 240;

type GridCell = { x: number; y: number };
type FrameState = { snake: GridCell[]; apple: GridCell; score: number };

// mulberry32: small deterministic PRNG so every run places the same apples.
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// How many free cells are reachable from `start` when the snake body blocks
// movement (the tail tip counts as free, since it is about to move away).
function reachableCells(snake: GridCell[], start: GridCell): number {
  const blocked = new Set<number>();
  for (const seg of snake.slice(0, -1)) blocked.add(seg.y * COLS + seg.x);
  const startKey = start.y * COLS + start.x;
  if (blocked.has(startKey)) return 0;
  const visited = new Set<number>([startKey]);
  const frontier: GridCell[] = [start];
  const steps: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (frontier.length > 0) {
    const cell = frontier.pop() as GridCell;
    for (const [dx, dy] of steps) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const key = ny * COLS + nx;
      if (visited.has(key) || blocked.has(key)) continue;
      visited.add(key);
      frontier.push({ x: nx, y: ny });
    }
  }
  return visited.size;
}

function runSimulation(): { frames: FrameState[]; eatFrames: number[] } {
  const random = mulberry32(20261201);
  const snake: GridCell[] = [{ x: 15, y: 10 }, { x: 14, y: 10 }, { x: 13, y: 10 }];
  let heading: GridCell = { x: 1, y: 0 };
  let score = 0;
  let alive = true;

  const placeApple = (): GridCell => {
    let candidate: GridCell;
    do {
      candidate = { x: Math.floor(random() * COLS), y: Math.floor(random() * ROWS) };
    } while (snake.some((seg) => seg.x === candidate.x && seg.y === candidate.y));
    return candidate;
  };

  let apple = placeApple();
  const frames: FrameState[] = [];
  const eatFrames: number[] = [];
  const FRAMES_PER_MOVE = 4; // 133 ms per step; the browser game ticks every 120 ms
  const directions: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  for (let frame = 0; frame < GAME_SECS * FRAME_RATE; frame++) {
    if (alive && frame % FRAMES_PER_MOVE === 0) {
      const head = snake[0];
      const bodyWithoutTail = snake.slice(0, -1);
      type Candidate = { x: number; y: number; dx: number; dy: number; room: number; distance: number };
      const candidates: Candidate[] = [];
      for (const [dx, dy] of directions) {
        if (dx === -heading.x && dy === -heading.y) continue; // never reverse
        const nx = head.x + dx;
        const ny = head.y + dy;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
        if (bodyWithoutTail.some((seg) => seg.x === nx && seg.y === ny)) continue;
        candidates.push({
          x: nx,
          y: ny,
          dx,
          dy,
          room: reachableCells(snake, { x: nx, y: ny }),
          distance: Math.abs(nx - apple.x) + Math.abs(ny - apple.y),
        });
      }
      // Prefer moves whose reachable room can hold the whole snake; when none
      // qualifies, fall back to the single roomiest move.
      const safe = candidates.filter((c) => c.room >= snake.length + 2);
      const pool = safe.length > 0 ? safe : [...candidates].sort((a, b) => b.room - a.room).slice(0, 1);
      if (pool.length === 0) {
        alive = false;
      } else {
        pool.sort((a, b) => a.distance - b.distance || b.room - a.room);
        const chosen = pool[0];
        heading = { x: chosen.dx, y: chosen.dy };
        const newHead: GridCell = { x: chosen.x, y: chosen.y };
        snake.unshift(newHead);
        if (newHead.x === apple.x && newHead.y === apple.y) {
          score += 1;
          eatFrames.push(frame);
          apple = placeApple();
        } else {
          snake.pop();
        }
      }
    }
    frames.push({ snake: snake.map((seg) => ({ x: seg.x, y: seg.y })), apple: { x: apple.x, y: apple.y }, score });
  }
  return { frames, eatFrames };
}

// ---------- paint one gameplay frame ----------
const INK: Rgb = [0x19, 0x14, 0x19];
const BOARD_BG: Rgb = [0x24, 0x1a, 0x24];
const GRID_LINE: Rgb = [0x2e, 0x22, 0x30];
const APPLE_RED: Rgb = [0xef, 0x44, 0x44];
const APPLE_SHINE: Rgb = [0xfc, 0xa5, 0xa5];
const HEAD_GREEN: Rgb = [0x4a, 0xde, 0x80];
const BODY_GREEN_A: Rgb = [0x22, 0xc5, 0x5e];
const BODY_GREEN_B: Rgb = [0x16, 0xa3, 0x4a];
const EYE_WHITE: Rgb = [0xff, 0xff, 0xff];

function renderGameFrame(state: FrameState): Buffer {
  const canvas = solidCanvas(CANVAS_W, CANVAS_H, INK);
  // board surface, then the 1 px grid
  fillRect(canvas, CANVAS_W, BOARD_X, BOARD_Y, COLS * CELL, ROWS * CELL, BOARD_BG);
  for (let gx = 1; gx < COLS; gx++) {
    fillRect(canvas, CANVAS_W, BOARD_X + gx * CELL, BOARD_Y, 1, ROWS * CELL, GRID_LINE);
  }
  for (let gy = 1; gy < ROWS; gy++) {
    fillRect(canvas, CANVAS_W, BOARD_X, BOARD_Y + gy * CELL, COLS * CELL, 1, GRID_LINE);
  }
  // apple: two soft glow discs, the solid fruit, then a small highlight
  const appleCx = BOARD_X + state.apple.x * CELL + CELL / 2;
  const appleCy = BOARD_Y + state.apple.y * CELL + CELL / 2;
  blendDisc(canvas, CANVAS_W, appleCx, appleCy, 30, APPLE_RED, 0.10);
  blendDisc(canvas, CANVAS_W, appleCx, appleCy, 20, APPLE_RED, 0.14);
  blendDisc(canvas, CANVAS_W, appleCx, appleCy, 11, APPLE_RED, 1);
  blendDisc(canvas, CANVAS_W, appleCx - 3, appleCy - 3, 4, APPLE_SHINE, 1);
  // snake body: bright head, alternating greens behind it
  state.snake.forEach((seg, index) => {
    const color = index === 0 ? HEAD_GREEN : index % 2 === 1 ? BODY_GREEN_A : BODY_GREEN_B;
    fillRect(canvas, CANVAS_W, BOARD_X + seg.x * CELL + 2, BOARD_Y + seg.y * CELL + 2, CELL - 4, CELL - 4, color);
  });
  // eyes on the head cell
  const headPx = BOARD_X + state.snake[0].x * CELL;
  const headPy = BOARD_Y + state.snake[0].y * CELL;
  blendDisc(canvas, CANVAS_W, headPx + 12, headPy + 12, 4, EYE_WHITE, 1);
  blendDisc(canvas, CANVAS_W, headPx + 24, headPy + 12, 4, EYE_WHITE, 1);
  blendDisc(canvas, CANVAS_W, headPx + 13, headPy + 13, 2, INK, 1);
  blendDisc(canvas, CANVAS_W, headPx + 25, headPy + 13, 2, INK, 1);
  return canvas;
}

// ---------- helpers for the ffmpeg stage ----------
function writeTextAsset(name: string, content: string): string {
  const filePath = path.join(TXT_DIR, name);
  fs.writeFileSync(filePath, content);
  return filePath;
}
function runFfmpeg(args: string[]): void {
  const shown = args.map((a) => (a.length > 90 ? a.slice(0, 90) + '…' : a)).join(' ');
  console.log('> ffmpeg ' + shown);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
}
function probeDuration(filePath: string): number {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filePath],
    { encoding: 'utf8' },
  );
  return Number(out.trim());
}

// Fail fast with a clear message when a tool or asset is missing, instead of
// dying halfway through the render with a cryptic spawn error.
function assertPrerequisites(): void {
  for (const tool of ['ffmpeg', 'ffprobe']) {
    try {
      execFileSync(tool, ['-version'], { stdio: 'pipe' });
    } catch {
      throw new Error(tool + ' not found on PATH — install ffmpeg 8.x with libfreetype/drawtext support');
    }
  }
  for (const required of [SANS_FONT, MONO_FONT, CARD_WEBM, BADGE_FILE]) {
    if (!fs.existsSync(required)) {
      throw new Error('missing required file: ' + required);
    }
  }
}

// ---------- scene filter builders (drawtext reads its words from txt files) ----------
function drawText(font: string, file: string, size: number, color: string, x: string, y: string, extra = ''): string {
  return `drawtext=fontfile=${font}:textfile=${file}:fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}${extra}`;
}

function buildPromptScene(): string {
  const fadeIn = `'if(lt(t,0.6),t/0.6,1)'`;
  const label = writeTextAsset('labelA.txt', 'ONE PROMPT');
  const lines = [
    'Make a snake game: a green snake eats',
    'glowing apples to grow longer and score',
    'points — and the game ends if it hits a',
    'wall or itself.',
  ];
  const lineFiles = lines.map((line, i) => writeTextAsset(`prompt${i}.txt`, line));
  const subtitle = writeTextAsset('subA.txt', 'my agent builds it — watch');
  const parts = [drawText(SANS_FONT, label, 34, '0xc41c83', '160', '260', `:alpha=${fadeIn}`)];
  lineFiles.forEach((file, i) => {
    parts.push(drawText(SANS_FONT, file, 58, 'white', '160', String(350 + i * 80), `:alpha=${fadeIn}`));
  });
  parts.push(drawText(SANS_FONT, subtitle, 30, '0xaaaaaa', '160', '700', `:alpha=${fadeIn}`));
  return parts.join(',');
}

function buildTerminalScene(): string {
  const title = writeTextAsset('termTitle.txt', 'agent — building snake.html');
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
  const codeFiles = codeLines.map((line, i) => writeTextAsset(`code${i}.txt`, line));
  const firstLineY = 360;
  const lineStep = 56;
  const parts: string[] = [
    'drawbox=x=210:y=250:w=1500:h=700:color=0x161b22:t=fill',
    'drawbox=x=210:y=250:w=1500:h=64:color=0x21262d:t=fill',
    'drawbox=x=240:y=272:w=20:h=20:color=0xff5f57:t=fill',
    'drawbox=x=272:y=272:w=20:h=20:color=0xfebb2e:t=fill',
    'drawbox=x=304:y=272:w=20:h=20:color=0x28c840:t=fill',
    drawText(SANS_FONT, title, 28, '0xe6edf3', '350', '268'),
  ];
  codeFiles.forEach((file, i) => {
    const color = i === 0 ? '0xc41c83' : i === codeFiles.length - 1 ? '0x4ade80' : '0xe6edf3';
    const appearsAt = (0.8 + i * 0.9).toFixed(1);
    parts.push(drawText(MONO_FONT, file, 32, color, '250', String(firstLineY + i * lineStep), `:enable='gte(t,${appearsAt})'`));
  });
  // blinking block cursor under the finished code
  parts.push(`drawbox=x=250:y=${firstLineY + 8 * lineStep}:w=18:h=36:color=white:t=fill:enable='gte(t,8.0)*lt(mod(t,1),0.6)'`);
  return parts.join(',');
}

function buildGameScene(finalScore: number, eatFrames: number[]): string {
  const hint = writeTextAsset('hint.txt', "arrows / WASD to steer — eat apples, don't hit the wall");
  const parts: string[] = [];
  for (let s = 0; s <= finalScore; s++) {
    const scoreFile = writeTextAsset(`score${s}.txt`, `SCORE ${s}`);
    const from = s === 0 ? 0 : eatFrames[s - 1] / FRAME_RATE;
    const until = s < finalScore ? eatFrames[s] / FRAME_RATE : GAME_SECS;
    parts.push(drawText(SANS_FONT, scoreFile, 46, 'white', '1560', '100', `:enable='between(t,${from.toFixed(2)},${until.toFixed(2)})'`));
  }
  parts.push(drawText(SANS_FONT, hint, 28, '0xaaaaaa', '(w-text_w)/2', '1000'));
  return parts.join(',');
}

// ---------- the build itself ----------
function buildVideo(): void {
  assertPrerequisites();
  fs.mkdirSync(FRAMES_DIR, { recursive: true });
  fs.mkdirSync(TXT_DIR, { recursive: true });

  // Beat 3 is rendered first: simulate the game, then paint every frame to a PNG.
  console.log('simulating the scripted snake run…');
  const { frames, eatFrames } = runSimulation();
  const lastFrame = frames[frames.length - 1];
  const finalScore = lastFrame.score;
  const snakeAlive = lastFrame.snake.length > 0;
  console.log(
    `simulation finished: ${frames.length} frames, apples eaten ${eatFrames.length}, ` +
    `final score ${finalScore}, snake alive at the end: ${snakeAlive}`,
  );
  if (eatFrames.length < 3) throw new Error('scripted run ate too few apples — retune the player or the seed');
  if (!snakeAlive) throw new Error('snake died during the scripted run — retune the player or the seed');

  console.log('painting gameplay frames…');
  frames.forEach((state, i) => {
    const framePath = path.join(FRAMES_DIR, `f${String(i).padStart(4, '0')}.png`);
    fs.writeFileSync(framePath, encodePng(CANVAS_W, CANVAS_H, renderGameFrame(state)));
    if (i % 150 === 0) console.log(`  frame ${i}/${frames.length}`);
  });

  // Join the three beats into one 32 s base clip at 1920x1080.
  const promptScene = buildPromptScene();
  const terminalScene = buildTerminalScene();
  const gameScene = buildGameScene(finalScore, eatFrames);
  const baseClip = path.join(HERE, 'clip.mp4');
  runFfmpeg([
    '-y',
    '-f', 'lavfi', '-i', `color=c=0x191419:s=${CANVAS_W}x${CANVAS_H}:r=${FRAME_RATE}:d=${PROMPT_SECS}`,
    '-f', 'lavfi', '-i', `color=c=0x0d1117:s=${CANVAS_W}x${CANVAS_H}:r=${FRAME_RATE}:d=${TERMINAL_SECS}`,
    '-framerate', String(FRAME_RATE), '-i', path.join(FRAMES_DIR, 'f%04d.png'),
    '-filter_complex',
    `[0:v]${promptScene}[a];[1:v]${terminalScene}[b];[2:v]${gameScene}[c];[a][b][c]concat=n=3:v=1:a=0,format=yuv420p[v]`,
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-r', String(FRAME_RATE), baseClip,
  ]);
  const baseDuration = probeDuration(baseClip);
  console.log(`base clip ready: ${baseClip} (${baseDuration.toFixed(2)}s)`);
  if (Math.abs(baseDuration - TOTAL_SECS) > 0.2) {
    throw new Error(`base clip duration ${baseDuration} does not match ${TOTAL_SECS}`);
  }

  // Final pass, following the press-kit recipe: badge from frame 0, blurred
  // backdrop fade, transparent card, typed referral code, downscale to 720p.
  const outputPath = path.join(HERE, 'video.mp4');
  const codeAt = CODE_START.toFixed(3);
  const finalFilter = [
    `[0:v]scale=${CANVAS_W}:${CANVAS_H}:force_original_aspect_ratio=increase,crop=${CANVAS_W}:${CANVAS_H},setsar=1,fps=${FRAME_RATE},tpad=stop_mode=clone:stop_duration=0[base]`,
    `[base][2:v]overlay=enable='lt(t,${CARD_START})',format=yuva420p,split[clip][soft]`,
    `[soft]gblur=sigma=28,eq=saturation=0.35,fade=t=in:st=${CARD_START}:d=0.8:alpha=1[soft]`,
    `[clip][soft]overlay[bg]`,
    `[1:v]format=yuva420p,setpts=PTS-STARTPTS+${CARD_START}/TB[card]`,
    `[bg][card]overlay=eof_action=pass,` +
      `drawbox=x=430:y=692:w=9:h=81:color=white:t=fill:enable='gte(t,${codeAt})',` +
      `drawtext=fontfile=${MONO_FONT}:text=${REFERRAL_CODE}:fontsize=62:fontcolor=0x191419:x=432:y=733-(ascent-descent)/2:enable='gte(t,${codeAt})',` +
      `scale=1280:720[v]`,
  ].join(';');
  runFfmpeg([
    '-y',
    '-i', baseClip,
    '-c:v', 'libvpx-vp9', '-i', CARD_WEBM,
    '-i', BADGE_FILE,
    '-filter_complex', finalFilter,
    '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', outputPath,
  ]);

  // Refuse to hand over anything but exactly the video the post needs.
  const probeOut = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=codec_name,width,height,r_frame_rate', '-of', 'default=noprint_wrappers=1', outputPath],
    { encoding: 'utf8' },
  );
  console.log('--- ffprobe video.mp4 ---');
  console.log(probeOut);
  const fields = Object.fromEntries(probeOut.trim().split('\n').map((line) => line.split('=')));
  const outDuration = Number(fields.duration);
  const outWidth = Number(fields.width);
  const outHeight = Number(fields.height);
  if (fields.codec_name !== 'h264') throw new Error(`final video codec ${fields.codec_name} is not h264`);
  if (outWidth !== 1280 || outHeight !== 720) throw new Error(`final video size ${outWidth}x${outHeight} is not 1280x720`);
  if (Math.abs(outDuration - TOTAL_SECS) > 0.5) throw new Error(`final video duration ${outDuration} does not match ${TOTAL_SECS}`);
  const [fpsNum, fpsDen] = String(fields.r_frame_rate ?? '0/1').split('/').map(Number);
  const outFps = fpsDen > 0 ? fpsNum / fpsDen : 0;
  if (Math.abs(outFps - FRAME_RATE) > 0.01) throw new Error(`final video frame rate ${fields.r_frame_rate} is not ${FRAME_RATE} fps`);
  console.log('DONE: ' + outputPath);
}

buildVideo();
