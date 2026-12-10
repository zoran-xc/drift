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
  // Fallback for the same rounded blue disc used by the 3D renderer.
  return drawItemPixels([
    '................',
    '................',
    '......1111......',
    '....11444411....',
    '...1444444441...',
    '..144445444441..',
    '.14444244444441.',
    '.14224444444241.',
    '.13222444442231.',
    '.13222222222231.',
    '..133222222331..',
    '...1133333311...',
    '.....111111.....',
    '................',
    '................',
    '................',
  ], { 1: '#193d54', 2: '#407ea2', 3: '#316884', 4: '#73b2cb', 5: '#4b8fae' });
}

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

export function drawFoundationItemCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  px(ctx, 1, 2, '#4e3117', 14, 12);
  px(ctx, 2, 3, '#c48f56', 12, 3);
  px(ctx, 2, 7, '#b47f47', 12, 3);
  px(ctx, 2, 11, '#9d6a37', 12, 2);
  px(ctx, 4, 2, '#e2ca95', 2, 12);
  px(ctx, 10, 2, '#e2ca95', 2, 12);
  px(ctx, 5, 3, '#b5965e', 1, 10);
  px(ctx, 11, 3, '#b5965e', 1, 10);
  return canvas;
}

export function drawPillarItemCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  px(ctx, 5, 1, '#432812', 6, 14);
  px(ctx, 6, 2, '#8b5c33', 4, 12);
  px(ctx, 6, 2, '#a67244', 1, 12);
  px(ctx, 6, 4, '#e0c690', 4, 2);
  px(ctx, 6, 11, '#e0c690', 4, 2);
  return canvas;
}

export function drawWandItemCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  for (let i = 0; i < 9; i++) {
    px(ctx, 2 + i, 13 - i, '#694120', 2, 2);
    px(ctx, 2 + i, 13 - i, '#a86e3b', 1, 1);
  }
  px(ctx, 10, 2, '#3bc9db', 4, 4);
  px(ctx, 11, 3, '#c5f6fa', 2, 2);
  px(ctx, 9, 4, '#e6c37a', 2, 2);
  return canvas;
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

const cachedItemDataUrls = new Map<string, string>();

function drawDenseItemCanvas(metal: boolean): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  if (metal) {
    px(ctx, 2, 5, '#252d34', 12, 8);
    px(ctx, 4, 3, '#46545f', 10, 9);
    px(ctx, 4, 4, '#9cabb8', 9, 3);
    px(ctx, 3, 7, '#626f7b', 9, 4);
    px(ctx, 5, 4, '#c8d4df', 5, 1);
  } else {
    px(ctx, 2, 7, '#343331', 12, 5);
    px(ctx, 4, 5, '#53524d', 8, 8);
    px(ctx, 6, 4, '#949084', 5, 2);
    px(ctx, 4, 6, '#767469', 7, 3);
    px(ctx, 10, 9, '#5e5c53', 3, 2);
  }
  return canvas;
}

function drawCompassItemCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createPixelCanvas(16, 16);
  px(ctx, 5, 2, '#594226', 6, 12);
  px(ctx, 2, 5, '#594226', 12, 6);
  px(ctx, 3, 3, '#b08f4d', 10, 10);
  px(ctx, 2, 5, '#c19d59', 12, 6);
  px(ctx, 5, 2, '#efd384', 6, 2);
  px(ctx, 4, 4, '#233634', 8, 8);
  px(ctx, 5, 5, '#314544', 6, 6);
  px(ctx, 8, 5, '#f58d77', 1, 2);
  px(ctx, 7, 7, '#f58d77', 2, 1);
  px(ctx, 7, 8, '#dfd2a6', 2, 1);
  px(ctx, 7, 9, '#dfd2a6', 1, 2);
  return canvas;
}

export function getItemPixelCanvas(itemId: string): HTMLCanvasElement {
  switch (itemId) {
    case 'plank':
      return drawPlankItemCanvas();
    case 'plastic':
      return drawPlasticCanvas();
    case 'tool_hammer':
      return drawHammerItemCanvas();
    case 'tool_compass':
      return drawCompassItemCanvas();
    case 'palm_leaf':
      return drawPalmLeafCanvas();
    case 'foundation_block':
      return drawFoundationItemCanvas();
    case 'crate_block':
      return drawCrateCanvas();
    case 'pillar_block':
      return drawPillarItemCanvas();
    case 'scrap_metal':
      return drawDenseItemCanvas(true);
    case 'stone':
      return drawDenseItemCanvas(false);
    case 'deck_lantern_item': {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      const ctx = canvas.getContext('2d')!;
      px(ctx, 6, 2, '#77543a', 4, 3);
      px(ctx, 4, 5, '#45372d', 8, 2);
      px(ctx, 5, 7, '#9c7346', 6, 5);
      px(ctx, 6, 7, '#d8a25b', 4, 4);
      px(ctx, 4, 12, '#774f32', 8, 2);
      return canvas;
    }
    case 'gear_sailor_hood': {
      const { canvas, ctx } = createPixelCanvas(16, 16);
      px(ctx, 5, 2, '#9b8960', 6, 2);
      px(ctx, 3, 4, '#887450', 10, 9);
      px(ctx, 5, 5, '#494232', 6, 6);
      px(ctx, 4, 12, '#6f6046', 8, 2);
      return canvas;
    }
    case 'gear_deck_goggles': {
      const { canvas, ctx } = createPixelCanvas(16, 16);
      px(ctx, 1, 7, '#41433a', 14, 2);
      for (const x of [2, 9]) {
        px(ctx, x, 5, '#aa9a76', 5, 6);
        px(ctx, x + 1, 6, '#7babb9', 3, 4);
      }
      return canvas;
    }
    case 'debug_wand':
    default:
      return drawWandItemCanvas();
  }
}

export function getItemPixelDataUrl(itemId: string): string {
  const cached = cachedItemDataUrls.get(itemId);
  if (cached) return cached;
  const url = getItemPixelCanvas(itemId).toDataURL('image/png');
  cachedItemDataUrls.set(itemId, url);
  return url;
}
