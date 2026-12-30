/* ============================================================================
   TaxVault UI Helpers
   Formatting, XSS-safe escaping, toasts, and bottom-sheet modal controllers
   ============================================================================ */

(function (global) {
  'use strict';

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMoney(amount, symbol = '$') {
    const num = Number(amount) || 0;
    const formatted = Math.abs(num).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return num < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
  }

  function formatDistance(distance, unit = 'mi') {
    const num = Number(distance) || 0;
    return `${num.toFixed(1)} ${unit}`;
  }

  function todayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDisplayDate(iso) {
    if (!iso || typeof iso !== 'string') return '';
    const parts = iso.split('-');
    if (parts.length !== 3) return iso;
    const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (isNaN(dt.getTime())) return iso;
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function getYearFromDate(iso) {
    if (!iso || typeof iso !== 'string') return null;
    const y = parseInt(iso.slice(0, 4), 10);
    return Number.isFinite(y) ? y : null;
  }

  function showToast(message, type = 'default', durationMs = 2800) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    const toast = document.createElement('div');
    toast.className = `toast${type === 'success' ? ' is-success' : type === 'error' ? ' is-error' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 0.18s ease, transform 0.18s ease';
      setTimeout(() => toast.remove(), 200);
    }, durationMs);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    // Restore scroll if no other modal is open
    const anyOpen = document.querySelector('.modal-backdrop:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  global.TaxVaultUI = {
    escapeHtml,
    formatMoney,
    formatDistance,
    todayIso,
    formatDisplayDate,
    getYearFromDate,
    showToast,
    openModal,
    closeModal,
  };
})(window);
