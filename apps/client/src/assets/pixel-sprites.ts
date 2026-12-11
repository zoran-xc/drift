/**
 * 浮木 · Drift — 零 Three.js 依赖的 16x16 / 8x8 Minecraft 像素图集生成器
 * 同时服务于 2D UI 物品图标（快捷栏/背包）与 3D Three.js 像素纹理包，保证 100% 像素级同源。
 */

function createPixelCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法创建 2D Canvas 上下文');
  }
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, w = 1, h = 1): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function hash2(x: number, y: number, seed: number): number {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** One board per UV island. The gaps between boards come from the mesh. */
export function drawRaftDeckWoodCanvas(seed = 41): HTMLCanvasElement {
  const width = 24, length = 64;
  const { canvas, ctx } = createPixelCanvas(width, length);
  const knots = [
    { x: 8, y: 21, radius: 2.4 }, { x: 18, y: 49, radius: 1.4 },
  ];
  for (let y = 0; y < length; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let bend = 0, knot = 0;
      for (const node of knots) {
        const dx = x - node.x, dy = (y - node.y) * .38;
        const r = Math.hypot(dx, dy);
        bend += Math.sign(dx) * 2.2 * Math.exp(-r * .29);
        if (r < node.radius) knot -= 25 * (1 - r / node.radius);
        knot -= 7 * Math.exp(-Math.abs(r - node.radius - .7) * 2);
      }
      const lane = x + bend + 1.15 * Math.sin(y * .11 + x * .23) + .53 * Math.sin(y * .27 + x * .12);
      const grain = Math.sin(lane * 1.82) * 3.8 + Math.sin(lane * .63) * 5.9;
      const edge = Math.min(x, width - 1 - x);
      const weathering = 4.8 * Math.sin(y * .079 + x * .11) + 3.5 * (hash2(x, y, seed) - .5);
      const shade = grain + knot + weathering + (edge === 0 ? -11 : edge === 1 ? 4 : 0);
      px(ctx, x, y, `rgb(${Math.round(158 + shade)},${Math.round(123 + shade)},${Math.round(88 + shade)})`);
    }
  }
  return canvas;
}

export function drawLogBarkCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  const tones = ['#7d5430', '#8c6038', '#6b4626', '#9a6d43'];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2(x, Math.floor(y / 2), 33);
      px(ctx, x, y, tones[Math.floor(n * tones.length)] ?? '#7d5430');
    }
  }
  px(ctx, 0, 0, '#52341b', 16, 1);
  px(ctx, 0, 15, '#52341b', 16, 1);
  return canvas;
}

export function drawRopeCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const diag = (x + y) % 4;
      const color =
        diag === 0 ? '#a88c58' : diag === 1 ? '#d8be89' : diag === 2 ? '#e6cf9f' : '#bfa36d';
      px(ctx, x, y, color);
    }
  }
  return canvas;
}

export function drawCrateCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  for (let y = 2; y < 14; y++) {
    for (let x = 2; x < 14; x++) {
      const seam = y === 6 || y === 10;
      const c = seam ? '#6c4724' : hash2(x, y, 71) > 0.5 ? '#b8834b' : '#a8743e';
      px(ctx, x, y, c);
    }
  }
  for (let i = 2; i < 14; i++) {
    px(ctx, i, i, '#956231', 1, 1);
    if (i + 1 < 14) px(ctx, i + 1, i, '#c9975e', 1, 1);
  }
  px(ctx, 0, 0, '#5d3b1d', 16, 2);
  px(ctx, 0, 14, '#5d3b1d', 16, 2);
  px(ctx, 0, 0, '#5d3b1d', 2, 16);
  px(ctx, 14, 0, '#5d3b1d', 2, 16);
  px(ctx, 1, 1, '#8c5c30', 14, 1);
  px(ctx, 1, 1, '#8c5c30', 1, 14);
  px(ctx, 1, 1, '#4b5563');
  px(ctx, 14, 1, '#4b5563');
  px(ctx, 1, 14, '#4b5563');
  px(ctx, 14, 14, '#4b5563');
  return canvas;
}

export function drawBarrelCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const isBand = y === 3 || y === 4 || y === 11 || y === 12;
      if (isBand) {
        px(ctx, x, y, x % 3 === 0 ? '#5c6670' : '#3d454d');
      } else {
        const isStave = x % 4 === 0;
        px(ctx, x, y, isStave ? '#59371c' : hash2(x, y, 91) > 0.5 ? '#8f5d32' : '#7f5029');
      }
    }
  }
  return canvas;
}

export function drawPalmLeafCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  const shape = [
    '..........444...',
    '........443334..',
    '.......4332234..',
    '......43221234..',
    '.....43211234...',
    '....43212234....',
    '...43212334.....',
    '...4312334......',
    '..4312344.......',
    '..42134.........',
    '.42134..........',
    '.4124...........',
    '.414............',
    '..4.............',
    '................',
    '................',
  ];
  const map: Record<string, string> = {
    '1': '#2d6624',
    '2': '#4a9437',
    '3': '#69b84a',
    '4': '#1e4719',
  };
  for (let y = 0; y < 16; y++) {
    const row = shape[y] ?? '';
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      if (ch && map[ch]) px(ctx, x, y, map[ch]);
    }
  }
  return canvas;
}

function drawItemPixels(rows: readonly string[], palette: Record<string, string>): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x] ?? ''];
      if (color) px(ctx, x, y, color);
    }
  });
  return canvas;
}

export function drawPlasticCanvas(): HTMLCanvasElement {
  return drawItemPixels([
    '....111.........', '...15451........', '..151.151.......', '..15..145111....',
    '..15114333451..', '..154323331451..', '..144321111451..', '..143441154431..',
    '...14445544431..', '...1445544331...', '....145443331...', '.....1443311....',
    '......1111......',
  ], { 1: '#78511c', 2: '#a8761b', 3: '#ce951e', 4: '#edbd36', 5: '#ffe791' });
}

const EXTRA_ITEM_PIXELS: Record<string, readonly [readonly string[], Record<string, string>]> = {
  scrap: [[
    '........11111...', '.....114333251..', '...114444325151.', '..1344444335151.',
    '..1344444335251.', '...13333322551..', '...1133321111...', '..14322134431...',
    '.1443221344321..', '.134432143431...', '..1344314331....', '...13311411.....',
    '....11.11.......',
  ], { 1: '#373840', 2: '#686675', 3: '#928b88', 4: '#aab1b4', 5: '#c6c9c8' }],
  stone: [[
    '.....1111.......', '...1134331......', '..124433321.....', '..1244332221....',
    '.123433222221...', '.123332222221...', '..1222222221....', '...11111111.....',
  ], { 1: '#44423f', 2: '#777772', 3: '#999891', 4: '#b7b4a7' }],
  raw_potato: [[
    '.....1111.......', '...11444311.....', '..1444344431....', '.144444334331...',
    '.144234443221...', '.134443432221...', '..1333243221....', '...11111111.....',
  ], { 1: '#654622', 2: '#a67539', 3: '#c89551', 4: '#edba69' }],
  raw_beet: [[
    '...56.....56....', '....56...65.....', '.....56655......', '......655.......',
    '.....11311......', '...113443311....', '..13443333331...', '..14333233221...',
    '..13333332221...', '...133322221....', '....1322211.....', '.....1211.......',
    '......11........', '......1.........',
  ], { 1: '#591a37', 2: '#782041', 3: '#ac3553', 4: '#d55e70', 5: '#44683d', 6: '#86a750' }],
  cloth: [[
    '...1111111......', '..1455554511....', '..14445443311...', '..14434442231...',
    '.144334432231...', '.143344322331...', '.133443223331...', '..1113233331....',
    '....1133331.....', '......1111......',
  ], { 1: '#665748', 2: '#948173', 3: '#b49c82', 4: '#d0b69b', 5: '#e7d0b0' }],
};

export function drawPlankItemCanvas(): HTMLCanvasElement {
  // A single broad board, placed diagonally with a dark end and a readable grain.
  return drawItemPixels([
    '................',
    '..........111...',
    '.........14421..',
    '........1445321.',
    '.......1455331..',
    '......1454531...',
    '.....1445331....',
    '....1443431.....',
    '...1443541......',
    '..1443531.......',
    '.1454441........',
    '.144431.........',
    '.12331..........',
    '..121...........',
    '...11...........',
    '................',
  ], { 1: '#614129', 2: '#85562f', 3: '#9f6b40', 4: '#be8b56', 5: '#dbad79' });
}

export function drawHammerItemCanvas(): HTMLCanvasElement {
  return drawItemPixels([
    '................',
    '....11111111....',
    '...1555555511...',
    '..15555555421...',
    '..14445444321...',
    '..14444444321...',
    '..14344444321...',
    '..11111111111...',
    '......1561......',
    '......1561......',
    '.....1561.......',
    '.....1561.......',
    '....1561........',
    '....1561........',
    '....111.........',
    '................',
  ], { 1: '#513522', 2: '#845732', 3: '#9d7046', 4: '#b88755', 5: '#dbb078', 6: '#ecc38f' });
}

export function drawFaceCanvas(isHost: boolean): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(8, 8);
  const skin = isHost ? '#f0c297' : '#ecc09a';
  const skinShade = isHost ? '#dfa97c' : '#d9a880';
  const hair = isHost ? '#59371e' : '#2f2722';
  const eye = isHost ? '#2b5d87' : '#2a4d3c';

  px(ctx, 0, 0, skin, 8, 8);
  px(ctx, 0, 0, hair, 8, 2);
  px(ctx, 0, 2, hair, 1, 2);
  px(ctx, 7, 2, hair, 1, 2);
  if (isHost) {
    px(ctx, 1, 2, hair, 1, 1);
  } else {
    px(ctx, 6, 2, hair, 1, 1);
  }
  px(ctx, 1, 4, '#ffffff', 1, 1);
  px(ctx, 2, 4, eye, 1, 1);
  px(ctx, 5, 4, eye, 1, 1);
  px(ctx, 6, 4, '#ffffff', 1, 1);
  px(ctx, 3, 5, skinShade, 2, 1);
  px(ctx, 3, 6, '#b87654', 2, 1);
  return canvas;
}

export function drawTorsoCanvas(isHost: boolean, accentHex?: string): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(8, 12);
  const base = accentHex ?? (isHost ? '#e6c57a' : '#4a9ec7');
  const stripe = isHost ? '#f5e6c4' : '#f2f7fb';
  const vest = isHost ? '#7a4d28' : '#2c5b78';

  px(ctx, 0, 0, base, 8, 12);
  if (isHost) {
    px(ctx, 0, 0, vest, 2, 10);
    px(ctx, 6, 0, vest, 2, 10);
    px(ctx, 2, 0, stripe, 4, 10);
    px(ctx, 3, 1, '#c9a66b', 2, 1);
    px(ctx, 3, 4, '#543519', 1, 1);
    px(ctx, 3, 7, '#543519', 1, 1);
  } else {
    for (let y = 1; y < 10; y += 2) {
      px(ctx, 0, y, stripe, 8, 1);
    }
    px(ctx, 2, 0, vest, 4, 2);
  }
  px(ctx, 0, 10, '#4d311a', 8, 2);
  px(ctx, 3, 10, '#e6c37a', 2, 2);
  return canvas;
}

export function drawStrawHatCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(8, 8);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      px(ctx, x, y, (x + y) % 2 === 0 ? '#e8c46a' : '#d4aa4f');
    }
  }
  px(ctx, 0, 6, '#c84b3c', 8, 1);
  return canvas;
}

export function drawBackpackCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(8, 8);
  px(ctx, 0, 0, '#7c5330', 8, 8);
  px(ctx, 1, 1, '#9c6b3f', 6, 6);
  px(ctx, 0, 3, '#543519', 8, 1);
  px(ctx, 2, 2, '#d8b66c', 1, 3);
  px(ctx, 5, 2, '#d8b66c', 1, 3);
  return canvas;
}

function drawRopeItemCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  for (let y = 2; y < 14; y++) {
    for (let x = 1; x < 15; x++) {
      const distance = Math.hypot((x - 7.5) / 6.5, (y - 7.5) / 5.5);
      if (distance > 1 || distance < .43) continue;
      const color = distance > .87 || distance < .53 ? '#805b39'
        : (x + 2 * y) % 4 === 0 ? '#ebc38c' : '#bf925e';
      px(ctx, x, y, color, 1, 1);
    }
  }
  px(ctx, 10, 12, '#bf925e', 4, 2);
  px(ctx, 13, 13, '#ebc38c', 2, 1);
  return canvas;
}

const cachedItemDataUrls = new Map<string, string>();

export function getItemPixelCanvas(itemId: string): HTMLCanvasElement {
  switch (itemId) {
    case 'plank':
      return drawPlankItemCanvas();
    case 'plastic':
      return drawPlasticCanvas();
    case 'tool_plastic_hook':
      return drawItemPixels([
        '.........111....', '.........1341...', '..........1341..', '...........1341.',
        '.........1..141.', '........1344441.', '.......1344431..', '......1554311...',
        '.....15551......', '....15551.......', '...16651........', '..16651.........',
        '.16651..........', '.1651...........', '..11............',
      ], { 1: '#48362b', 3: '#bd562e', 4: '#e6864b', 5: '#ae7f53', 6: '#755440' });
    case 'rope':
      return drawRopeItemCanvas();
    case 'tool_hammer':
      return drawHammerItemCanvas();
    case 'palm_leaf':
      return drawPalmLeafCanvas();
    default:
      return Object.hasOwn(EXTRA_ITEM_PIXELS, itemId)
        ? drawItemPixels(...EXTRA_ITEM_PIXELS[itemId]!) : createPixelCanvas(16, 16).canvas;
  }
}

export function getItemPixelDataUrl(itemId: string): string {
  const cached = cachedItemDataUrls.get(itemId);
  if (cached) return cached;
  const url = getItemPixelCanvas(itemId).toDataURL('image/png');
  cachedItemDataUrls.set(itemId, url);
  return url;
}
