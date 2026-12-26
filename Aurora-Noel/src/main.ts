import { setText, cameraReason, setWish } from './locale';
import { Scene } from './scene/Scene';
import { PhotoOrnaments } from './scene/Photos';
import { Fallback } from './scene/Fallback';
import type { View } from './scene/view';
import { bindInput } from './ui/input';
import { drawUI, $ } from './ui/interface';
import { bindCameraSync } from './ui/cameraSync';
import { bindMusic, preloadMusic } from './ui/music';
import { GestureController } from './gestures/GestureController';
import type { CameraState } from './gestures/HandTracker';
import { warmUpGestureBackend } from './gestures/warmup';
import { WishDeck } from './ui/wishes';
import wishSource from '../code_artifact.md?raw';
const cleanupUI = drawUI(),
  host = $('#stage');
let scene!: View;
function scheduleGestureWarmup() {
  let started = false;
  const run = () => {
    if (started) return;
    started = true;
    for (const name of ['pointerdown', 'keydown', 'touchstart'])
      window.removeEventListener(name, run, true);
    clearTimeout(timer);
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => warmUpGestureBackend(), { timeout: 3000 });
    } else {
      window.setTimeout(warmUpGestureBackend, 2000);
    }
  };
  // 手势模型与 WASM 合计约 17 MB，等用户真正开始操作（或空闲十秒）再预热，
  // 避免抢走首屏与入场动画的带宽。
  for (const name of ['pointerdown', 'keydown', 'touchstart'])
    window.addEventListener(name, run, { capture: true, passive: true });
  const timer = window.setTimeout(run, 10000);
}
function schedulePhotoLoad() {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(() => loadPhotos(), { timeout: 2000 });
  } else {
    window.setTimeout(loadPhotos, 1000);
  }
}
const photos = new PhotoOrnaments();
const PHOTO_STORAGE_KEY = 'aurora-noel-photo-deck:v1';
type SavedPhoto = { id: string; name: string; url: string };
const presetModules = import.meta.glob('./media/gallery/*.{jpg,jpeg,png,webp,gif}', {
  eager: true,
  import: 'default',
}) as Record<string, string>;
const presetPhotos = Object.entries(presetModules).map(([path, url], i) => ({
  id: `preset-${i}`,
  name: (path.match(/([^/\\]+)$/) ?? [])[1] ?? `相册 ${i + 1}`,
  url,
}));

function loadPhotos() {
  const queue: SavedPhoto[] = [...presetPhotos];
  try {
    const raw = window.localStorage.getItem(PHOTO_STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as SavedPhoto[];
      if (Array.isArray(saved))
        for (const item of saved) {
          if (!item || typeof item.url !== 'string' || item.url.startsWith('blob:')) continue;
          queue.push({ id: item.id || '', name: item.name || '', url: item.url });
        }
    }
  } catch { }
  // 分批挂载，避免二十多张贴图同时解码拖慢首屏与动画。
  const step = () => {
    for (const item of queue.splice(0, 3)) photos.add(item.url, item.name, item.id || undefined);
    if (queue.length) window.setTimeout(step, 140);
  };
  step();
}
function storePhotos() {
  try {
    const payload: SavedPhoto[] = photos.items
      .filter(({ id }) => !id.startsWith('preset-'))
      .map(({ id, url, name }) => ({
        id,
        name,
        url,
      }));
    window.localStorage.setItem(PHOTO_STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError')
      message('照片太多，超出浏览器存储上限，部分照片暂停保存');
  }
}
function boot() {
  try {
    scene = new Scene(host);
    host.dataset.renderer = 'webgl';
    // 挂上照片层
    (scene as Scene).root.add(photos.group);
  } catch {
    host.replaceChildren();
    scene = new Fallback(host);
    host.dataset.renderer = 'canvas2d';
    message('当前设备使用轻量画面，仍可触控或开启手势');
  }
}

let toastTimer = 0;
function message(text: string) {
  setText($('#toast'), text);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => setText($('#toast'), ''), 4200);
}
const ui = $('#ui');
function alignOverlay() {
  scene.motion.uiHidden = document.body.classList.contains('clean');
  scene.motion.onCenter = x => ui.style.setProperty('--parcel-x', x * 100 + '%');
}
let storage: Storage | undefined;
try {
  storage = window.localStorage;
} catch {
  /* The deck also works in memory. */
}
const wishes = new WishDeck(wishSource, storage);
function sync() {
  document.body.dataset.gift = scene.opened ? 'open' : scene.focused ? 'focused' : 'idle';
  $('#gift-open').hidden = !scene.focused || scene.opened;
  setText($('#gift-open b'), scene.focusedBall ? '打开彩球' : '拆开礼物');
  $('#wish-slip').hidden = !scene.opened;
  document.body.dataset.scene = scene.focused ? 'FOCUS' : scene.scatter ? 'SCATTER' : 'TREE';
  setText($('#mode span'), scene.scatter ? '聚合星树' : '散开星树');
  $('#snow').setAttribute('aria-pressed', String(scene.snow));
  $('#orbit').setAttribute('aria-pressed', String(scene.auto));
}
function shape(scatter: boolean) {
  scene.scatter = scatter;
  scene.blur();
  sync();
}
function turn(yaw: number, pitch: number) {
  scene.motion.turn(scene, yaw, pitch);
}
function blur() {
  if (scene.opened) photos.focus = -1;
  scene.blur();
  sync();
}
function openGift() {
  if (scene.opened) return;

  const body = $('#wish-body') as HTMLElement;
  const imageWrap = $('#wish-image-wrap') as HTMLElement;
  const image = $('#wish-image') as HTMLImageElement;

  // 1) 当前点中的是树上的照片
  if (photos.focusedItem) {
    body.hidden = true;
    imageWrap.hidden = false;
    image.src = photos.focusedItem.url;
    setWish(body, '');
    scene.opened = true;
    sync();
    return;
  }

  // 2) 普通礼物：有上传照片时，有概率抽出照片
  if (!scene.focused) return;

  if (photos.items.length > 0 && Math.random() < 0.6) {
    const item = photos.items[Math.floor(Math.random() * photos.items.length)];
    body.hidden = true;
    imageWrap.hidden = false;
    image.src = item.url;
    setWish(body, '');
  } else {
    body.hidden = false;
    imageWrap.hidden = true;
    image.src = '';
    setWish(body, wishes.draw());
  }

  scene.opened = true;
  sync();
}
function focus(x: number, y: number, nearest = false) {
  if (scene.opened) {
    blur();
    return false;
  }

  // 先尝试点照片
  const photoIndex =
    scene instanceof Scene ? photos.pickAt(scene.camera, x, y) : -1;
  if (photoIndex >= 0) {
    scene.blur(); // 清掉礼盒焦点
    sync();
    // 再点一次同一张就打开
    openGift();
    return true;
  }

  const same = scene.focusAt(x, y, nearest);
  if (same && !nearest) openGift();
  else sync();
  return scene.focused;
}
$('#gift-open').onclick = () => {
  openGift();
  $('#wish-accept').focus({ preventScroll: true });
};
$('#wish-accept').onclick = () => {
  blur();
  $('#mode').focus({ preventScroll: true });
};

function renderPhotoList() {
  const list = document.getElementById('photo-list');
  const count = document.getElementById('photo-count');
  if (!list || !count) return;
  list.innerHTML = '';
  count.textContent = `共 ${photos.items.length} 张`;

  photos.items.forEach((item) => {
    const card = document.createElement('div');
    card.style.cssText =
      'background:#15233d;border:1px solid rgba(239,218,168,.18);border-radius:10px;overflow:hidden;';
    card.innerHTML = `
      <img src="${item.url}" style="width:100%;height:110px;object-fit:cover;display:block;" />
      <div style="padding:8px;display:flex;gap:6px;">
        <button data-act="delete" data-id="${item.id}" style="flex:1;padding:6px 0;border-radius:6px;border:1px solid rgba(239,218,168,.3);background:#4a1a1a;color:#f4e8cf;cursor:pointer;">删除</button>
      </div>`;
    list.appendChild(card);
  });
}

const photoPanel = document.getElementById('photo-panel') as HTMLElement;
const photoInput = document.getElementById('photo-input') as HTMLInputElement;

document.getElementById('photo-manage')!.onclick = () => {
  renderPhotoList();
  photoPanel.hidden = false;
};
document.getElementById('photo-close')!.onclick = () => {
  photoPanel.hidden = true;
};
photoPanel.addEventListener('click', (e) => {
  if (e.target === photoPanel) photoPanel.hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !photoPanel.hidden) photoPanel.hidden = true;
});
document.getElementById('photo-add')!.onclick = () => photoInput.click();
document.getElementById('photo-clear')!.onclick = () => {
  photos.clear();
  storePhotos();
  renderPhotoList();
  message('已清空照片');
};

async function fileToDataUrl(file: File) {
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = source;
  });
  const edge = 720;
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.82);
}
photoInput.onchange = async (e) => {
  const files = (e.target as HTMLInputElement).files;
  if (!files) return;
  let n = 0;
  for (const file of Array.from(files)) {
    if (!file.type.startsWith('image/')) continue;
    try {
      photos.add(await fileToDataUrl(file), file.name);
      n++;
    } catch { }
  }
  storePhotos();
  if (n) {
    message(`已添加 ${n} 张照片到树上`);
    renderPhotoList();
  }
  photoInput.value = '';
};

document.getElementById('photo-list')!.onclick = (e) => {
  const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!btn || btn.dataset.act !== 'delete' || !btn.dataset.id) return;
  photos.remove(btn.dataset.id);
  storePhotos();
  renderPhotoList();
  message('已删除照片');
};

const cameraLabels: Record<CameraState, [string, string]> = {
  OFF: ['开启手势控制', '摄像头画面仅在本机处理'],
  REQUESTING: ['取消开启', '正在连接摄像头与本地模型…'],
  LOADING_MODEL: ['取消开启', '摄像头已授权，正在加载本地手势模型…'],
  INITIALIZING: ['取消开启', '正在初始化手势模型…'],
  READY: ['关闭手势控制', '摄像头已连接'],
  TRACKING: ['关闭手势控制', '已识别手部 · 手势控制中'],
  NO_HAND: ['关闭手势控制', '请将一只手放入摄像头画面'],
  DENIED: ['重新开启手势', '摄像头权限未开启'],
  ERROR: ['重试手势控制', '摄像头连接失败'],
};
function zoom(factor: number) {
  scene.zoom = Math.max(0.68, Math.min(1.48, scene.zoom * factor));
  return scene.zoom;
}
function snow() {
  scene.snow = !scene.snow;
  sync();
}
function reset() {
  scene.reset();
  sync();
  message('视角已重置');
}
const updateCameraSync = bindCameraSync(() => gestures.tracker.stop());
const gestures = new GestureController(
  {
    shape: (scatter) => {
      if (!scene.opened) shape(scatter);
    },
    turn: (yaw, pitch) => {
      if (!scene.opened) scene.motion.turnHand(scene, yaw, pitch);
    },
    blur: () => {
      if (!scene.opened) blur();
    },
    open: openGift,
    reading: () => scene.opened,
    dismiss: blur,
    focus: (x, y) => focus(x, y, true),
    tracking: (active, palmOpen = false) => {
      scene.tracking = active;
      scene.motion.palmOpen = palmOpen;
    },
    zoom: (factor) => (scene.opened ? scene.zoom : zoom(factor)),
    snow,
    reset,
    feedback: (gesture, text) => {
      const note = $('#camera-note');
      setText(note, text);
      if (document.body.dataset.gesture !== gesture) document.body.dataset.gesture = gesture;
    },
  },
  (state, reason) => {
    if (scene instanceof Scene) {
      scene.loadingCamera = state === 'LOADING_MODEL' || state === 'INITIALIZING';
      scene.setCameraActive(['READY', 'TRACKING', 'NO_HAND'].includes(state));
    }
    document.body.dataset.camera = state;
    delete document.body.dataset.gesture;
    setText($('#camera span'), cameraLabels[state][0]);
    setText($('#camera-note'), reason ? cameraReason(reason) : cameraLabels[state][1]);
    $('#camera').setAttribute(
      'aria-pressed',
      String(['READY', 'TRACKING', 'NO_HAND'].includes(state)),
    );
    updateCameraSync(state, reason && cameraReason(reason));
    if (reason && $('#camera-sync').hidden) message(cameraReason(reason));
  },
);
document.body.dataset.camera = 'OFF';
$('#camera').setAttribute('aria-pressed', 'false');
$('#camera-note').setAttribute('aria-live', 'polite');
$('#camera').onclick = () => {
  if (['OFF', 'DENIED', 'ERROR'].includes(gestures.tracker.state)) void gestures.tracker.start();
  else gestures.tracker.stop();
};


$('#mode').onclick = () => shape(!scene.scatter);
$('#snow').onclick = snow;
$('#orbit').onclick = () => {
  scene.auto = !scene.auto;
  sync();
};
$('#reset').onclick = reset;

function hide() {
  const clean = document.body.classList.toggle('clean');
  scene.motion.uiHidden = clean;
  document.querySelectorAll<HTMLElement>('.chrome').forEach((el) => {
    el.inert = clean;
  });
  $('#restore').hidden = !clean;
  if (clean) $('#restore').focus({ preventScroll: true });
  else $('#hide').focus({ preventScroll: true });
}
let simulatedFull = false;
async function fullscreen() {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const doc = document as Document & {
    webkitFullscreenElement?: Element;
    webkitExitFullscreen?: () => void;
  };
  try {
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else doc.webkitExitFullscreen?.();
    } else if (root.requestFullscreen) await root.requestFullscreen();
    else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
    else {
      simulatedFull = !simulatedFull;
      document.body.classList.toggle('immersive', simulatedFull);
      $('#full').setAttribute('aria-pressed', String(simulatedFull));
      message(simulatedFull ? '已进入沉浸视图' : '已退出沉浸视图');
    }
  } catch {
    message('当前浏览器限制了全屏显示');
  }
}
const onFullscreen = () =>
  $('#full').setAttribute(
    'aria-pressed',
    String(
      !!(
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement
      ),
    ),
  );
document.addEventListener('fullscreenchange', onFullscreen);
document.addEventListener('webkitfullscreenchange', onFullscreen);
$('#full').onclick = fullscreen;
$('#hide').onclick = $('#restore').onclick = hide;
const bindControls = () => bindInput(host, () => scene, {
  turn,
  zoom,
  focus,
  blur: () => {
    if (!$('#camera-sync').hidden) {
      $('#sync-close').click();
      return;
    }
    blur();
    if (
      simulatedFull ||
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement
    )
      void fullscreen();
  },
  shape: () => shape(!scene.scatter),
  hide,
  full: fullscreen,
  reset: () => $('#reset').click(),
});
function useFallback(previous: Scene) {
  const { scatter, auto, snow, yaw, pitch, zoom } = previous;
  const entrance = previous.motion.entrance;
  previous.dispose();
  scene = new Fallback(host);
  scene.motion.entrance = entrance;
  scene.motion.angle.value = previous.motion.angle.value;
  scene.motion.angle.velocity = previous.motion.angle.velocity;
  scene.motion.tilt.value = previous.motion.tilt.value;
  scene.motion.tilt.velocity = previous.motion.tilt.velocity;
  Object.assign(scene, { scatter, auto, snow, yaw, pitch, zoom });
  host.dataset.renderer = 'canvas2d';
  message('当前设备使用轻量画面，仍可触控或开启手势');
  void present(scene);
}
host.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  if (!disposed && scene instanceof Scene) useFallback(scene);
}, true);
const motionSetting = matchMedia('(prefers-reduced-motion: reduce)');
const applyMotionSetting = () => {
  if (!scene) return;
  if (motionSetting.matches) scene.auto = false;
  sync();
};
motionSetting.addEventListener('change', applyMotionSetting);
let unbind: (() => void) | undefined;
let disposed = false;
const onVisibility = () => scene?.motion.pauseEntrance();
document.addEventListener('visibilitychange', onVisibility);

async function present(view: View) {
  try {
    const logo = $<HTMLImageElement>('.wordmark img');
    void document.fonts.ready.catch(() => { });
    if (logo) void logo.decode().catch(() => { });
    await view.prepare?.();
  } catch {
    if (view === scene && !disposed && view instanceof Scene) useFallback(view);
    return;
  }
  if (view !== scene || disposed) return;
  alignOverlay();
  if (view instanceof Scene) view.onSlow = () => gestures.tracker.lowerResolution();
  let firstFrame = true;
  view.motion.onEntranceFrame = progress => {
    if (firstFrame) {
      firstFrame = false;
      view.motion.resumeEntrance(performance.now());
      if (!document.body.classList.contains('scene-ready')) {
        document.body.classList.add('scene-ready');
        ui.inert = false;
        $('#boot').remove();
        preloadMusic($<HTMLAudioElement>('#bgm'));
        bindMusic($<HTMLButtonElement>('#music'), $<HTMLAudioElement>('#bgm'), message);
        scheduleGestureWarmup();
        schedulePhotoLoad();
      }
      sync();
    }
    const phase = progress === 1 ? 'complete' : 'playing';
    if (document.body.dataset.entrance !== phase) document.body.dataset.entrance = phase;
    if (progress === 1) unbind ??= bindControls();
  };
  view.start();
}

// Give the loading wordmark one paint before constructing geometry and GPU resources.
requestAnimationFrame(() => window.setTimeout(() => {
  if (disposed) return;
  boot();
  void present(scene);
}, 0));
window.addEventListener('pagehide', (e) => {
  gestures.tracker.stop();
  if (!e.persisted) {
    disposed = true;
    document.removeEventListener('visibilitychange', onVisibility);
    unbind?.();
    cleanupUI();
    motionSetting.removeEventListener('change', applyMotionSetting);
    clearTimeout(toastTimer);
    document.removeEventListener('fullscreenchange', onFullscreen);
    document.removeEventListener('webkitfullscreenchange', onFullscreen);
    scene?.dispose();
  }
});