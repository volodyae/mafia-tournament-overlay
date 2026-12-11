window.UI = window.UI || {};

(function ensureToastTopZIndex() {
  if (document.getElementById('ml-ui-toast-zfix')) return;
  const st = document.createElement('style');
  st.id = 'ml-ui-toast-zfix';
  st.textContent = '.toast { z-index: 100050 !important; }';
  (document.head || document.documentElement).appendChild(st);
})();

UI.checkAuth = function () {
  if (window.location.pathname.includes('login.html')) return;
  const token = localStorage.getItem('auth_token');
  if (!token) {
    window.location.href = 'login.html';
  }
};

UI.checkAuth();

UI.showToast = function (message, type = 'info') {
  console.log('[' + type + '] ' + message);
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.style.zIndex = '100050';
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => toast.remove(), 3400);
};

UI.showEmpty = UI.showEmpty || function (container, message) {
  if (!container) return;
  container.innerHTML = '<div class="empty-state"><p>' + message + '</p></div>';
};

UI.formatDate = UI.formatDate || function (dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return dd + '.' + mm + '.' + yyyy;
};

UI.showLoading = UI.showLoading || function (container) {
  if (!container) return;
  container.innerHTML = '<div class="loading-state"><p>Загрузка...</p></div>';
};

UI.hideLoading = UI.hideLoading || function () {};

UI.confirm = UI.confirm || function (message) {
  return window.confirm(message);
};

UI.escapeHtml = function (str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

UI.copyToClipboard = async function (text, containerEl) {
  const value = String(text ?? '');
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch (_) {}
  }
  const host = (containerEl && containerEl.appendChild) ? containerEl : document.body;
  const ta = document.createElement('textarea');
  ta.value = value;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.width = '1px';
  ta.style.height = '1px';
  ta.style.opacity = '0';
  host.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, value.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (_) {}
  ta.remove();
  return ok;
};
