/* ============================================================================
   TaxVault IndexedDB Image Store
   Persists compressed receipt photos locally on-device (offline-first).
   Store: receipt_images (keyPath: "id")
   Record: { id, originalDataUrl, enhancedDataUrl, useEnhanced, bytes, updatedAt }
   ============================================================================ */

(function (global) {
  'use strict';

  const DB_NAME = 'taxvault_media_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'receipt_images';

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB is not supported in this environment.'));
        return;
      }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
    });
    return dbPromise;
  }

  async function saveImageRecord(record) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const data = Object.assign({}, record, { updatedAt: Date.now() });
      const req = store.put(data);
      req.onsuccess = () => resolve(data);
      req.onerror = () => reject(req.error || new Error('Failed to store receipt image.'));
    });
  }

  async function getImageRecord(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error || new Error('Failed to load receipt image.'));
    });
  }

  async function deleteImageRecord(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to delete receipt image.'));
    });
  }

  async function getAllImagesMap() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const map = {};
        const items = req.result || [];
        for (const item of items) {
          map[item.id] = item;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error || new Error('Failed to read receipt images.'));
    });
  }

  async function clearAllImages() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to clear receipt images.'));
    });
  }

  function getDisplayDataUrl(record) {
    if (!record) return null;
    if (record.useEnhanced && record.enhancedDataUrl) return record.enhancedDataUrl;
    return record.originalDataUrl || record.enhancedDataUrl || null;
  }

  global.TaxVaultDB = {
    openDB,
    saveImageRecord,
    getImageRecord,
    deleteImageRecord,
    getAllImagesMap,
    clearAllImages,
    getDisplayDataUrl,
  };
})(window);
