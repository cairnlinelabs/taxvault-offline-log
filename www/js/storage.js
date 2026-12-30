/* ============================================================================
   TaxVault Persistent Metadata Storage
   Backed by Capacitor Preferences with localStorage fallback
   Stores: settings, tax year, mileage rate, currency, Pro unlock state,
           receipt metadata list, and mileage trip log list.
   (Binary/base64 receipt images live in IndexedDB via db.js.)
   ============================================================================ */

(function (global) {
  'use strict';

  const { DEFAULT_SETTINGS, STORAGE_KEYS, COUNTRY_PRESETS } = global.TaxVaultConfig;
  const Plugins = global.TaxVaultPlugins;

  function safeParse(raw, fallback) {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function formatRef(prefix, seqNum) {
    const padded = String(seqNum).padStart(3, '0');
    return `#${prefix}-${padded}`;
  }

  async function loadSettings() {
    const raw = await Plugins.prefGet(STORAGE_KEYS.SETTINGS);
    const parsed = safeParse(raw, null);
    if (!parsed || typeof parsed !== 'object') {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
    const merged = Object.assign({}, DEFAULT_SETTINGS, parsed);
    if (!COUNTRY_PRESETS[merged.countryPreset]) {
      merged.countryPreset = 'US_IRS';
    }
    merged.taxYear = Number(merged.taxYear) || DEFAULT_SETTINGS.taxYear;
    merged.mileageRate = Number.isFinite(Number(merged.mileageRate))
      ? Number(merged.mileageRate)
      : COUNTRY_PRESETS[merged.countryPreset].defaultMileageRate;
    merged.receiptSeq = Number(merged.receiptSeq) || 0;
    merged.tripSeq = Number(merged.tripSeq) || 0;
    merged.proUnlocked = Boolean(merged.proUnlocked);
    return merged;
  }

  async function saveSettings(settings) {
    await Plugins.prefSet(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  }

  async function loadReceipts() {
    const raw = await Plugins.prefGet(STORAGE_KEYS.RECEIPTS);
    const parsed = safeParse(raw, []);
    return Array.isArray(parsed) ? parsed : [];
  }

  async function saveReceipts(receipts) {
    await Plugins.prefSet(STORAGE_KEYS.RECEIPTS, JSON.stringify(receipts));
  }

  async function loadTrips() {
    const raw = await Plugins.prefGet(STORAGE_KEYS.TRIPS);
    const parsed = safeParse(raw, []);
    return Array.isArray(parsed) ? parsed : [];
  }

  async function saveTrips(trips) {
    await Plugins.prefSet(STORAGE_KEYS.TRIPS, JSON.stringify(trips));
  }

  async function clearAllPrefs() {
    await Plugins.prefRemove(STORAGE_KEYS.SETTINGS);
    await Plugins.prefRemove(STORAGE_KEYS.RECEIPTS);
    await Plugins.prefRemove(STORAGE_KEYS.TRIPS);
  }

  function estimatePrefsBytes() {
    let total = 0;
    Object.values(STORAGE_KEYS).forEach((k) => {
      try {
        const val = global.localStorage.getItem(k);
        if (val) total += val.length * 2;
      } catch (_) {}
    });
    return total;
  }

  global.TaxVaultStorage = {
    loadSettings,
    saveSettings,
    loadReceipts,
    saveReceipts,
    loadTrips,
    saveTrips,
    clearAllPrefs,
    estimatePrefsBytes,
    formatRef,
  };
})(window);
