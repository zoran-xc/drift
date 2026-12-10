import { DEFAULT_USER_SETTINGS, type GraphicsQuality } from '@drift/shared';
import { DriftSceneManager, type OceanExperimentFactory } from '../../src/engine/scene-manager.js';
import type { OceanPreviewControls } from '../../src/engine/ocean-atmosphere.js';
import type { WaterImpactMaterial } from '../../src/engine/water-impact-profile.js';

const rendererMode = document.querySelector<HTMLSelectElement>('#renderer-mode')!;
const rain = document.querySelector<HTMLSelectElement>('#rain')!;
const splashMaterial = document.querySelector<HTMLSelectElement>('#splash-material')!;
const splashCloseup = document.querySelector<HTMLInputElement>('#splash-closeup')!;
const probe = document.querySelector<HTMLInputElement>('#probe')!;
const quality = document.querySelector<HTMLSelectElement>('#quality')!;
const seaBlend = document.querySelector<HTMLInputElement>('#sea-blend')!;
const skyBlend = document.querySelector<HTMLInputElement>('#sky-blend')!;
const seaReadout = document.querySelector<HTMLOutputElement>('#sea-readout')!;
const skyReadout = document.querySelector<HTMLOutputElement>('#sky-readout')!;
const seaValues = ['calm','moderate','rough','extreme'];
const skyValues = ['clear','fair','layered','overcast'];
const seaLabels = ['平静','中浪','大浪','巨浪'];
const skyLabels = ['晴空','薄云','层云','乌云'];
const sea = document.querySelector<HTMLSelectElement>('#sea')!;
const sky = document.querySelector<HTMLSelectElement>('#sky')!;
const hour = document.querySelector<HTMLInputElement>('#hour')!;
const playing = document.querySelector<HTMLInputElement>('#playing')!;
const dayAuto = document.querySelector<HTMLInputElement>('#day-auto')!;
const photo = document.querySelector<HTMLImageElement>('#reference')!;
const source = document.querySelector<HTMLAnchorElement>('#source')!;
const referenceMode = document.querySelector<HTMLSelectElement>('#reference-mode')!;
const referenceTitle = document.querySelector<HTMLElement>('#reference-title')!;
const referenceCaption = document.querySelector<HTMLElement>('#reference-caption')!;
const game = document.querySelector<HTMLElement>('#game')!;
const readout = document.querySelector<HTMLOutputElement>('#readout')!;
const clock = document.querySelector<HTMLOutputElement>('#clock')!;
const button = document.querySelector<HTMLButtonElement>('#view')!;
const mode = document.querySelector<HTMLElement>('#mode')!;
const query = new URLSearchParams(location.search);
for (const [id, input] of Object.entries({ sea, sky, hour, quality, rain, material: splashMaterial, "renderer-mode": rendererMode })) {
  const value = query.get(id);
  if (value !== null && (input === hour || [...(input as HTMLSelectElement).options].some((o) => o.value === value))) input.value = value;
}
playing.checked = query.get('still') !== '1';
probe.checked = query.get('probe') === '1';
splashCloseup.checked = query.get('closeup') === '1';
if (query.get('reference') === 'film') { referenceMode.value = 'film'; sea.value = 'extreme'; }
if (query.get('autoDay') === '1') dayAuto.checked = true;
function selectPreset() {
  const seaIndex = seaValues.indexOf(sea.value);
  if (seaIndex >= 0) seaBlend.value = String(seaIndex);
  const skyIndex = skyValues.indexOf(sky.value);
  if (skyIndex >= 0) skyBlend.value = String(skyIndex);
  if (sky.value === 'follow' && sea.value !== 'auto') skyBlend.value = seaBlend.value;
}
selectPreset();

const wrapHour = (value: number) => ((value % 24) + 24) % 24;
function describe(labels: string[], value: number) {
  const lo = Math.floor(value), hi = Math.ceil(value);
  return lo === hi ? labels[lo]! : `${labels[lo]} → ${labels[hi]} ${Math.round((value - lo) * 100)}%`;
}

function controls(): OceanPreviewControls {
  const water = sea.value === 'auto' ? 'auto' : +seaBlend.value;
  return { sea: water,
    sky: sky.value === 'follow' ? water : sky.value === 'auto' ? 'auto' : +skyBlend.value,
    hour: dayAuto.checked ? null : wrapHour(+hour.value), playing: playing.checked,
    precipitation: rain.value === 'auto' ? null : +rain.value };
}
const manager = new DriftSceneManager(game, {
  quality: quality.value as GraphicsQuality,
  oceanPreview: controls(),
});
manager.setOceanProbe(probe.checked);
manager.setSplashCloseup(splashCloseup.checked);

let request = 0;
async function switchRenderer() {
  const chosen = rendererMode.value;
  const id = ++request;
  document.body.dataset.variant = 'loading';
  try {
    let factory: OceanExperimentFactory | null = null;
    if (chosen === 'fft' || (chosen === 'combined' && quality.value !== 'low')) {
      const { createFftWater } = await import('../../src/engine/spectral-water/index.js');
      factory = (_original, renderer) => createFftWater(renderer, chosen === 'combined', quality.value as GraphicsQuality);
    } else if (chosen === 'optics') {
      const { createOpticalWater } = await import('./optics/index.js');
      factory = createOpticalWater;
    } else if (chosen === 'jacobian') {
      const { createJacobianWater } = await import('./jacobian/index.js');
      factory = createJacobianWater;
    }
    if (id !== request) return;
    manager.setOceanExperiment(factory);
    document.body.dataset.variant = chosen;
    document.body.dataset.surface = chosen === 'combined' && quality.value === 'low' ? 'low' : chosen;
    delete document.body.dataset.variantError;
  } catch (error) {
    if (id !== request) return;
    manager.setOceanExperiment(null);
    document.body.dataset.variant = 'error';
    const reason = error instanceof Error ? error.message : String(error);
    document.body.dataset.variantError = reason;
    console.error(error);
  }
}
void switchRenderer();
let room = false;
document.querySelector('#controls')?.addEventListener('input', (event) => {
  if (event.target === rendererMode) void switchRenderer();
  if (event.target === seaBlend) sea.value = 'manual';
  if (event.target === skyBlend) sky.value = 'manual';
  if (event.target === hour) dayAuto.checked = false;
  if (event.target === sea || event.target === sky || event.target === seaBlend) selectPreset();
  if (event.target === probe) manager.setOceanProbe(probe.checked);
  if (event.target === splashCloseup) manager.setSplashCloseup(splashCloseup.checked);
  if (event.target === quality) {
    manager.applyGraphics({ quality: quality.value as GraphicsQuality, fov: DEFAULT_USER_SETTINGS.graphics.fov });
    void switchRenderer();
  }
  if (event.target === referenceMode && referenceMode.value === 'film') {
    sea.value = 'extreme';
    selectPreset();
  }
  if ((event.target === sea || event.target === seaBlend) && sea.value !== 'extreme') referenceMode.value = 'photo';
  refresh();
});
hour.addEventListener('wheel', (event) => {
  if (document.activeElement !== hour || event.deltaY === 0) return;
  event.preventDefault();
  hour.value = String(wrapHour(+hour.value + Math.sign(event.deltaY) * .25));
  dayAuto.checked = false;
  refresh();
}, { passive: false });
document.querySelector('#splash')?.addEventListener('click', () => {
  if (!playing.checked) { playing.checked = true; refresh(); }
  manager.demoOceanSplash(splashMaterial.value as WaterImpactMaterial);
});
button.addEventListener('click', () => {
  room = !room;
  manager.setMode(room ? 'room' : 'menu');
  manager.setInputEnabled(room);
  if (room) manager.requestPointerLock();
  button.textContent = room ? '回到固定机位' : '上筏试玩';
  mode.textContent = room ? 'WASD 行走、空格跳跃或上浮、Ctrl 下潜，Esc 释放鼠标；点画面重新锁定。'
    : '固定机位。切换海况可直接比较；也可用同一机位对照木、金属、石、塑料的水花和湿面。';
});
game.addEventListener('click', () => { if (room) manager.requestPointerLock(); });

function refresh(): void {
  manager.setOceanPreview(controls());
  const automaticSky = sky.value === 'auto' || (sky.value === 'follow' && sea.value === 'auto');
  seaReadout.value = sea.value === 'auto' ? '自动演变' : describe(seaLabels, +seaBlend.value);
  skyReadout.value = automaticSky ? '自动演变' : describe(skyLabels, +skyBlend.value);
  const level = sea.value === 'auto' ? 5 : [0, 5, 7, 10][Math.round(+seaBlend.value)]!;
  if (referenceMode.value === 'film') {
    const url = '/dev/ocean/references/film-target-extreme.jpg';
    if (photo.dataset.level !== 'film') photo.src = url;
    photo.dataset.level = 'film';
    photo.alt = '用 Drift 旧版巨浪截图制作的图生图目标';
    source.href = url;
    source.textContent = '打开参考原图';
    referenceTitle.textContent = '巨浪电影感目标（图生图）';
    referenceCaption.textContent = '· 这是美术目标，不是游戏实况。';
  } else if (photo.dataset.level !== String(level)) {
    photo.dataset.level = String(level);
    photo.src = `/dev/ocean/references/beaufort-${level}.jpg`;
    photo.alt = `美国国家气象局蒲福风级 ${level} 级海况`;
    source.href = `https://commons.wikimedia.org/wiki/File:Beaufort_scale_${level}.jpg`;
    source.textContent = `原图：蒲福 ${level} 级`;
    referenceTitle.textContent = '现实海况参考';
    referenceCaption.textContent = '· 美国国家气象局，公有领域。只对照浪形和白沫，不照搬真实浪高。';
  }
}
refresh();
const timer = window.setInterval(() => {
  const v = manager.getOceanPreviewReadout();
  const effects = manager.getOceanPreviewEffects();
  document.body.dataset.effects = JSON.stringify(effects);
  if (dayAuto.checked) hour.value = String(v.hour);
  const minutes = Math.round(v.hour * 60) % 1440;
  clock.value = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const deg = (value: number) => (value * 180 / Math.PI).toFixed(1);
  if (document.body.dataset.variantError) {
    readout.value = '预览模块运行失败：'+document.body.dataset.variantError;
    return;
  }
  readout.value = `木筏升沉 ${v.heave.toFixed(2)} m · 横摇 ${deg(v.roll)}° · 纵摇 ${deg(v.pitch)}°${room ? ' · ' + (v.onRaft ? '甲板接触' : '未接触甲板') : ''} · 降雨 ${Math.round(effects.precipitation * 100)}%${document.body.dataset.surface === 'low' ? ' · 轻量水面' : ''}`;
  document.body.dataset.ready = game.querySelector('canvas') ? 'true' : 'false';
}, 140);
window.addEventListener('pagehide', () => { window.clearInterval(timer); manager.dispose(); }, { once: true });
