// ① 題目掃描與文字確認前端模組（負責人：呂○蓁）
// 規則：
//   - 所有後端呼叫一律透過 public/js/api.js（api.scan、api.confirmProblem）。
//   - 不使用 innerHTML，所有文字一律使用 textContent 與 DOM 建立。
//   - 顏色、字型、間距一律沿用 public/css/variables.css 與 public/css/ui.css。
//   - 上傳前用瀏覽器內建 canvas 縮小至長邊 1600 像素以內，不安裝外部套件。

import { api, ApiError } from './api.js';
import { createNotice, createAiLimitNotice, withBusyButton } from './ui/components.js';
import { createQuestionCard } from './ui/question-card.js';

export const MAX_IMAGE_SIDE = 1600;
const JPEG_QUALITY = 0.8;

/** 產生遞增請求序號，確保非同步工作只採納最後一次的結果（避免先選圖 A 晚完成覆蓋圖 B） */
export function createLatestGuard() {
  let current = 0;
  return {
    next: () => ++current,
    isLatest: (token) => token === current,
    invalidate: () => {
      current += 1;
    },
  };
}

/**
 * 計算縮圖後的目標尺寸：長邊不超過 maxSide，且不放大原本較小的圖片。
 * @param {number} width
 * @param {number} height
 * @param {number} [maxSide=1600]
 * @returns {{ width: number, height: number }}
 */
export function computeTargetSize(width, height, maxSide = MAX_IMAGE_SIDE) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    throw new Error('圖片尺寸不正確');
  }
  const longest = Math.max(w, h);
  if (longest <= maxSide) {
    return { width: Math.round(w), height: Math.round(h) };
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** 讀取圖片檔並使用瀏覽器內建 canvas 縮圖成 JPEG data URL */
export async function resizeImageFile(file, { maxSide = MAX_IMAGE_SIDE, quality = JPEG_QUALITY } = {}) {
  if (!file || !(file instanceof Blob)) {
    throw new Error('請先選擇一張題目照片');
  }
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('請選擇圖片檔案（JPG、PNG 或 WebP）');
  }

  let bitmap = null;
  let objectUrl = null;
  let source;
  let srcWidth;
  let srcHeight;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        bitmap = await createImageBitmap(file);
      }
      source = bitmap;
      srcWidth = bitmap.width;
      srcHeight = bitmap.height;
    } else {
      objectUrl = URL.createObjectURL(file);
      const img = await loadImage(objectUrl);
      source = img;
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
    }

    const { width, height } = computeTargetSize(srcWidth, srcHeight, maxSide);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器無法處理圖片縮放，請換個瀏覽器試試看');

    // 先鋪白底，避免透明 PNG 轉成 JPEG 後變成黑底
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
      throw new Error('圖片轉換失敗，請重新選擇照片');
    }
    return dataUrl;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法讀取這張圖片，請重新拍照或換一張'));
    img.src = src;
  });
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * 建立「① 題目掃描與文字確認」畫面，掛載到指定的容器元素。
 * 可嵌入大廳場景、獨立頁面或對話視窗。
 *
 * @param {HTMLElement} container  掛載容器
 * @param {object} [options]
 * @param {(draft: { draftId: string, text: string, grade: number, unit: string, difficulty: number }) => void} [options.onConfirmed]
 *   學生確認題目並建立草稿後的回呼（可接著交給 ② 引導機器人）
 * @param {() => void} [options.onBack]  按下「返回基地」的回呼
 */
export function createScanView(container, { onConfirmed, onBack } = {}) {
  const events = new AbortController();
  const { signal } = events;
  const photoGuard = createLatestGuard();
  const scanGuard = createLatestGuard();
  const confirmGuard = createLatestGuard();
  let currentDataUrl = '';
  let isConfirming = false;

  const root = makeEl('section', 'game-card view');
  root.style.padding = 'var(--space-6)';
  root.style.display = 'grid';
  root.style.gap = 'var(--space-4)';

  // 標題列
  const header = makeEl('div', 'info-bar');
  const title = makeEl('h2', '', '拍照上傳數學題目');
  title.tabIndex = -1;
  header.append(title);
  if (typeof onBack === 'function') {
    const backBtn = makeEl('button', 'button button-secondary back-base', '返回基地');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => onBack(), { signal });
    header.append(backBtn);
  }

  // 個資與拍照提醒
  const privacyTip = createNotice(
    '小提醒：每次只拍「單一題目」，不要拍到姓名、座號或學校喔！圖片辨識完就會丟棄，不會保存。',
  );

  // 步驟一：拍照／選擇圖片
  const uploadBlock = makeEl('div');
  uploadBlock.style.display = 'grid';
  uploadBlock.style.gap = 'var(--space-3)';

  const fileLabel = makeEl('label', 'field', '步驟 1：拍下或選擇題目照片');
  const fileInputId = `scan-photo-${Math.random().toString(36).slice(2, 8)}`;
  fileLabel.htmlFor = fileInputId;

  const fileInput = document.createElement('input');
  fileInput.id = fileInputId;
  fileInput.className = 'input';
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.setAttribute('capture', 'environment');

  const previewImg = document.createElement('img');
  previewImg.alt = '已選擇的題目照片預覽';
  previewImg.hidden = true;
  previewImg.style.maxWidth = '100%';
  previewImg.style.maxHeight = '16rem';
  previewImg.style.objectFit = 'contain';
  previewImg.style.borderRadius = 'var(--radius-sm)';
  previewImg.style.border = 'var(--border) solid var(--line)';
  previewImg.style.background = 'var(--deep)';

  const scanActions = makeEl('div');
  scanActions.style.display = 'flex';
  scanActions.style.flexWrap = 'wrap';
  scanActions.style.gap = 'var(--space-3)';

  const scanBtn = makeEl('button', 'button button-primary', '開始辨識題目');
  scanBtn.type = 'button';
  scanBtn.disabled = true;

  const clearBtn = makeEl('button', 'button button-secondary', '重選照片');
  clearBtn.type = 'button';
  clearBtn.hidden = true;

  scanActions.append(scanBtn, clearBtn);
  uploadBlock.append(fileLabel, fileInput, previewImg, scanActions);

  // 狀態與錯誤提示區
  const statusBox = makeEl('div');
  statusBox.style.display = 'grid';
  statusBox.style.gap = 'var(--space-2)';

  // 步驟二：確認與修正文字
  const confirmForm = document.createElement('form');
  confirmForm.noValidate = true;
  confirmForm.style.display = 'grid';
  confirmForm.style.gap = 'var(--space-3)';

  const textLabel = makeEl('label', 'field', '步驟 2：確認或修正辨識出的題目文字');
  const textAreaId = `scan-text-${Math.random().toString(36).slice(2, 8)}`;
  textLabel.htmlFor = textAreaId;

  const textArea = document.createElement('textarea');
  textArea.id = textAreaId;
  textArea.className = 'input';
  textArea.rows = 4;
  textArea.placeholder = '辨識完成後題目會出現在這裡，也可以直接修正辨識錯的數字或文字。';
  textArea.style.resize = 'vertical';

  const confirmBtn = makeEl('button', 'button button-primary', '確認題目，進入引導！');
  confirmBtn.type = 'submit';
  confirmBtn.disabled = true;

  confirmForm.append(textLabel, textArea, confirmBtn);

  // 審題通過摘要區
  const resultBox = makeEl('div');
  resultBox.hidden = true;
  resultBox.style.display = 'grid';
  resultBox.style.gap = 'var(--space-3)';

  root.append(header, privacyTip, uploadBlock, statusBox, confirmForm, resultBox);
  container.replaceChildren(root);

  function showStatus(node) {
    statusBox.replaceChildren(node);
  }

  function clearStatus() {
    statusBox.replaceChildren();
  }

  function syncConfirmButton() {
    confirmBtn.disabled = isConfirming || !textArea.value.trim();
  }

  function clearPreviewState() {
    currentDataUrl = '';
    previewImg.hidden = true;
    previewImg.removeAttribute('src');
    scanBtn.disabled = true;
    clearBtn.hidden = true;
  }

  function resetPhoto() {
    photoGuard.invalidate();
    scanGuard.invalidate();
    confirmGuard.invalidate();
    clearPreviewState();
    fileInput.value = '';
  }

  function reset() {
    confirmGuard.invalidate();
    resetPhoto();
    textArea.value = '';
    syncConfirmButton();
    clearStatus();
    resultBox.hidden = true;
    resultBox.replaceChildren();
  }

  fileInput.addEventListener(
    'change',
    async () => {
      clearStatus();
      resultBox.hidden = true;
      resultBox.replaceChildren();
      const file = fileInput.files?.[0];
      if (!file) {
        resetPhoto();
        return;
      }
      // 每次選圖遞增序號並作廢進行中的辨識／審題，避免舊回覆覆蓋新預覽或誤觸發 onConfirmed
      const token = photoGuard.next();
      scanGuard.invalidate();
      confirmGuard.invalidate();
      clearPreviewState();

      const loading = createNotice('正在整理並縮小照片…');
      loading.classList.add('notice-loading');
      showStatus(loading);
      try {
        const dataUrl = await resizeImageFile(file);
        if (!photoGuard.isLatest(token)) return;
        currentDataUrl = dataUrl;
        previewImg.src = currentDataUrl;
        previewImg.hidden = false;
        scanBtn.disabled = false;
        clearBtn.hidden = false;
        showStatus(createNotice('照片準備好了！按下「開始辨識題目」讓 AI 幫你讀題。'));
      } catch (err) {
        if (!photoGuard.isLatest(token)) return;
        resetPhoto();
        showStatus(createNotice(err instanceof Error ? err.message : '圖片讀取失敗，請重新選擇。', { error: true }));
      }
    },
    { signal },
  );

  clearBtn.addEventListener(
    'click',
    () => {
      resetPhoto();
      clearStatus();
      fileInput.focus();
    },
    { signal },
  );

  scanBtn.addEventListener(
    'click',
    async () => {
      if (!currentDataUrl) return;
      const token = scanGuard.next();
      confirmGuard.invalidate();
      const imageToScan = currentDataUrl;
      clearStatus();
      resultBox.hidden = true;
      resultBox.replaceChildren();
      try {
        const res = await withBusyButton(scanBtn, '辨識中…', () => api.scan(imageToScan));
        if (!scanGuard.isLatest(token)) return;
        if (res?.limited) {
          showStatus(createAiLimitNotice());
          return;
        }
        const scanned = String(res?.text ?? '').trim();
        if (!scanned) {
          showStatus(createNotice('看不清楚，請重新拍一張', { error: true }));
          return;
        }
        textArea.value = scanned;
        syncConfirmButton();
        showStatus(createNotice('辨識完成！請核對數字與分數有沒有看錯，確認沒問題再送出。'));
        textArea.focus();
      } catch (err) {
        if (!scanGuard.isLatest(token)) return;
        const msg = err instanceof ApiError ? err.message : '辨識失敗，請稍後再試一次。';
        showStatus(createNotice(msg, { error: true }));
      } finally {
        scanBtn.disabled = !currentDataUrl;
      }
    },
    { signal },
  );

  textArea.addEventListener(
    'input',
    () => {
      // 修改題目文字時作廢進行中的審題請求，避免舊文字的審題結果誤觸發 onConfirmed
      confirmGuard.invalidate();
      resultBox.hidden = true;
      resultBox.replaceChildren();
      if (isConfirming) {
        showStatus(createNotice('題目已修改，請等目前驗算結束後再重新按「確認題目」。'));
      }
      syncConfirmButton();
    },
    { signal },
  );

  confirmForm.addEventListener(
    'submit',
    async (event) => {
      event.preventDefault();
      if (isConfirming) return;
      const text = textArea.value.trim();
      if (!text) {
        showStatus(createNotice('請先拍照辨識或輸入題目文字。', { error: true }));
        return;
      }
      const token = confirmGuard.next();
      isConfirming = true;
      clearStatus();
      resultBox.hidden = true;
      resultBox.replaceChildren();
      try {
        const res = await withBusyButton(confirmBtn, '審題驗算中…', () => api.confirmProblem(text));
        if (!confirmGuard.isLatest(token)) return;
        if (res?.limited) {
          showStatus(createAiLimitNotice());
          return;
        }
        if (res?.rejected) {
          showStatus(
            createNotice(res.reason || '這一題目前不適合收錄，請換一題計算或應用題試試看！', { error: true }),
          );
          return;
        }
        const draft = {
          draftId: res.draftId,
          text,
          grade: res.grade,
          unit: res.unit,
          difficulty: res.difficulty,
        };
        resultBox.replaceChildren(
          createNotice('題目確認完成，已準備好進入引導機器人！'),
          createQuestionCard(draft),
        );
        resultBox.hidden = false;
        if (typeof onConfirmed === 'function') onConfirmed(draft);
      } catch (err) {
        if (!confirmGuard.isLatest(token)) return;
        const msg = err instanceof ApiError ? err.message : '確認題目失敗，請稍後再試一次。';
        showStatus(createNotice(msg, { error: true }));
      } finally {
        isConfirming = false;
        syncConfirmButton();
      }
    },
    { signal },
  );

  return {
    open() {
      root.hidden = false;
      title.focus({ preventScroll: true });
    },
    reset,
    close() {
      root.hidden = true;
    },
    dispose() {
      events.abort();
      reset();
      container.replaceChildren();
    },
  };
}
