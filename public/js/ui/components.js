/** 建立共用提示，可放進任一頁面或對話視窗。 */
export function createNotice(message, { error = false } = {}) {
  const notice = document.createElement('p');
  notice.className = error ? 'notice notice-error' : 'notice';
  notice.setAttribute('role', error ? 'alert' : 'status');
  notice.textContent = message;
  return notice;
}

/** 收到 AI 介面的 limited 回應時使用。 */
export function createAiLimitNotice() {
  return createNotice('今天的 AI 次數用完了，明天再來！');
}

/** 暫停按鈕操作，並保留原本的內容與圖示。 */
export async function withBusyButton(button, label, action) {
  const children = [...button.childNodes];
  const wasDisabled = button.disabled;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = label;
  try {
    return await action();
  } finally {
    button.replaceChildren(...children);
    button.removeAttribute('aria-busy');
    button.disabled = wasDisabled;
  }
}

export function showDialog(dialog, title, content) {
  dialog.querySelector('.dialog-heading h2').textContent = title;
  dialog.querySelector('#dialog-content').replaceChildren(content);
  if (!dialog.open) dialog.showModal();
}
