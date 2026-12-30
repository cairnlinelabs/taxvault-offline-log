/* ============================================================================
   TaxVault Capacitor Plugin Bridge (with graceful browser fallbacks)
   Supports:
     - @capacitor/camera
     - @capacitor/filesystem
     - @capacitor/share
     - @capacitor/preferences
   ============================================================================ */

(function (global) {
  'use strict';

  function getCap() {
    return global.Capacitor || null;
  }

  function isNative() {
    const cap = getCap();
    if (!cap) return false;
    if (typeof cap.isNativePlatform === 'function') {
      return cap.isNativePlatform();
    }
    return false;
  }

  function getPlugin(name) {
    const cap = getCap();
    if (!cap || !cap.Plugins) return null;
    return cap.Plugins[name] || null;
  }

  /* -------------------------------------------------------------------------
     Preferences (Capacitor Preferences -> localStorage fallback)
     ------------------------------------------------------------------------- */
  async function prefGet(key) {
    const Preferences = getPlugin('Preferences');
    if (Preferences && isNative()) {
      try {
        const res = await Preferences.get({ key });
        return res && typeof res.value === 'string' ? res.value : null;
      } catch (err) {
        console.warn('[Preferences.get] falling back to localStorage:', err);
      }
    }
    try {
      return global.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  async function prefSet(key, value) {
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    const Preferences = getPlugin('Preferences');
    if (Preferences && isNative()) {
      try {
        await Preferences.set({ key, value: strVal });
      } catch (err) {
        console.warn('[Preferences.set] native failed, using localStorage:', err);
      }
    }
    try {
      global.localStorage.setItem(key, strVal);
    } catch (err) {
      console.warn('[localStorage.set] failed:', err);
    }
  }

  async function prefRemove(key) {
    const Preferences = getPlugin('Preferences');
    if (Preferences && isNative()) {
      try {
        await Preferences.remove({ key });
      } catch (err) {
        console.warn('[Preferences.remove] failed:', err);
      }
    }
    try {
      global.localStorage.removeItem(key);
    } catch (_) {}
  }

  /* -------------------------------------------------------------------------
     Camera (@capacitor/camera -> HTML file input fallback)
     source: 'CAMERA' | 'PHOTOS'
     Returns dataURL string or null if cancelled.
     ------------------------------------------------------------------------- */
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
  }

  function triggerFileInput(inputId) {
    return new Promise((resolve) => {
      const input = document.getElementById(inputId);
      if (!input) {
        resolve(null);
        return;
      }
      input.value = '';
      let settled = false;

      const finish = (val) => {
        if (settled) return;
        settled = true;
        input.removeEventListener('change', onChange);
        resolve(val);
      };

      const onChange = async () => {
        const file = input.files && input.files[0];
        if (!file) {
          finish(null);
          return;
        }
        try {
          const dataUrl = await readFileAsDataUrl(file);
          finish(dataUrl);
        } catch (err) {
          console.error('[Camera fallback] read failed:', err);
          finish(null);
        }
      };

      input.addEventListener('change', onChange, { once: true });
      input.click();
    });
  }

  async function captureReceiptPhoto(source) {
    const Camera = getPlugin('Camera');
    if (Camera && isNative()) {
      try {
        const perms = await Camera.checkPermissions().catch(() => null);
        if (source === 'CAMERA' && perms && perms.camera === 'denied') {
          const req = await Camera.requestPermissions({ permissions: ['camera'] });
          if (req && req.camera === 'denied') {
            throw new Error('Camera permission denied. Enable camera access in Android Settings.');
          }
        }
        const photo = await Camera.getPhoto({
          quality: 85,
          allowEditing: false,
          resultType: 'dataUrl',
          source: source === 'CAMERA' ? 'CAMERA' : 'PHOTOS',
          correctOrientation: true,
          width: 1400,
        });
        return photo && photo.dataUrl ? photo.dataUrl : null;
      } catch (err) {
        const msg = String((err && err.message) || err || '');
        if (/cancel/i.test(msg)) return null;
        console.warn('[Camera.getPhoto] error:', err);
        throw err;
      }
    }

    // Web browser fallback
    return triggerFileInput(source === 'CAMERA' ? 'fallbackCameraInput' : 'fallbackGalleryInput');
  }

  /* -------------------------------------------------------------------------
     Filesystem + Share (@capacitor/filesystem & @capacitor/share -> Web fallback)
     ------------------------------------------------------------------------- */
  function base64ToBlob(base64, mimeType) {
    const binStr = atob(base64);
    const len = binStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  function triggerBrowserDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  /**
   * Saves and optionally shares a file.
   * @param {Object} opts
   * @param {string} opts.filename
   * @param {string} opts.mimeType
   * @param {string} [opts.textData] - UTF-8 text content (CSV/JSON)
   * @param {string} [opts.base64Data] - raw base64 payload without data: prefix (PDF)
   * @param {string} [opts.title]
   * @param {string} [opts.shareText]
   */
  async function saveAndShareFile(opts) {
    const { filename, mimeType, textData, base64Data, title, shareText } = opts;
    const Filesystem = getPlugin('Filesystem');
    const Share = getPlugin('Share');

    if (Filesystem && isNative()) {
      try {
        const writeOptions = {
          path: filename,
          directory: 'CACHE',
          recursive: true,
        };
        if (typeof base64Data === 'string') {
          writeOptions.data = base64Data;
        } else {
          writeOptions.data = textData || '';
          writeOptions.encoding = 'utf8';
        }

        const result = await Filesystem.writeFile(writeOptions);

        // Also save a copy into app Documents (no legacy WRITE_EXTERNAL_STORAGE needed on API 34+)
        try {
          const docOptions = Object.assign({}, writeOptions, { directory: 'DOCUMENTS' });
          await Filesystem.writeFile(docOptions);
        } catch (docErr) {
          console.info('[Filesystem] Documents copy skipped:', docErr);
        }

        if (Share && result && result.uri) {
          await Share.share({
            title: title || filename,
            text: shareText || `Exported ${filename} from TaxVault`,
            url: result.uri,
            dialogTitle: `Share ${filename}`,
          });
          return { mode: 'native-share', uri: result.uri, filename };
        }
        return { mode: 'native-save', uri: result ? result.uri : '', filename };
      } catch (err) {
        const msg = String((err && err.message) || err || '');
        if (/cancel/i.test(msg)) {
          return { mode: 'cancelled', filename };
        }
        console.warn('[Filesystem/Share] native path failed, falling back to download:', err);
      }
    }

    // Browser fallback: download blob (and offer Web Share if supported on mobile web)
    const blob =
      typeof base64Data === 'string'
        ? base64ToBlob(base64Data, mimeType)
        : new Blob([textData || ''], { type: mimeType });

    triggerBrowserDownload(blob, filename);
    return { mode: 'browser-download', filename };
  }

  function pickJsonBackupFile() {
    return new Promise((resolve) => {
      const input = document.getElementById('fallbackBackupInput');
      if (!input) {
        resolve(null);
        return;
      }
      input.value = '';
      input.addEventListener(
        'change',
        async () => {
          const file = input.files && input.files[0];
          if (!file) {
            resolve(null);
            return;
          }
          try {
            const text = await file.text();
            resolve(text);
          } catch (err) {
            console.error('[Backup import] failed to read file:', err);
            resolve(null);
          }
        },
        { once: true }
      );
      input.click();
    });
  }

  global.TaxVaultPlugins = {
    isNative,
    prefGet,
    prefSet,
    prefRemove,
    captureReceiptPhoto,
    saveAndShareFile,
    pickJsonBackupFile,
  };
})(window);
