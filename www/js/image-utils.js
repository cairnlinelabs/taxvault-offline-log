/* ============================================================================
   TaxVault Image Utilities
   - Client-side Canvas compression (max 1200px width, JPEG quality 0.75)
   - Auto-Enhance / High-Contrast B&W filter for faded thermal receipts
   ============================================================================ */

(function (global) {
  'use strict';

  const { IMAGE_CONFIG } = global.TaxVaultConfig;

  function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode selected image.'));
      img.src = dataUrl;
    });
  }

  function estimateDataUrlBytes(dataUrl) {
    if (!dataUrl) return 0;
    const idx = dataUrl.indexOf(',');
    const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
    return Math.round((b64.length * 3) / 4);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  /**
   * Resizes an image to maxWidth (default 1200px) and encodes JPEG at quality 0.75.
   * Returns { originalDataUrl, width, height, bytes }.
   */
  async function compressReceiptImage(rawDataUrl, maxWidth = IMAGE_CONFIG.maxWidth, quality = IMAGE_CONFIG.jpegQuality) {
    const img = await loadImage(rawDataUrl);
    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;

    if (targetW > maxWidth) {
      const scale = maxWidth / targetW;
      targetW = Math.round(targetW * scale);
      targetH = Math.round(targetH * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');

    // Fill white background in case source PNG/WEBP had transparency
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const originalDataUrl = canvas.toDataURL('image/jpeg', quality);
    return {
      originalDataUrl,
      width: targetW,
      height: targetH,
      bytes: estimateDataUrlBytes(originalDataUrl),
    };
  }

  /**
   * Applies high-contrast grayscale & local-adaptive contrast enhancement
   * tuned to keep faded thermal paper receipts crisp and printable in PDFs.
   */
  async function enhanceThermalReceipt(dataUrl, quality = IMAGE_CONFIG.jpegQuality) {
    const img = await loadImage(dataUrl);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;
    const totalPixels = w * h;

    // 1. Convert to luminance & build histogram for percentile stretch
    const gray = new Uint8Array(totalPixels);
    const hist = new Uint32Array(256);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      gray[p] = lum;
      hist[lum]++;
    }

    // Find 2% low and 96% high percentiles for auto levels
    const lowTarget = Math.floor(totalPixels * 0.02);
    const highTarget = Math.floor(totalPixels * 0.96);
    let acc = 0;
    let minL = 0;
    let maxL = 255;

    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= lowTarget) {
        minL = i;
        break;
      }
    }
    acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= highTarget) {
        maxL = i;
        break;
      }
    }

    const span = Math.max(24, maxL - minL);

    // 2. Stretch contrast + gentle S-curve push toward crisp paper-white & ink-black
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      let norm = (gray[p] - minL) / span;
      if (norm < 0) norm = 0;
      if (norm > 1) norm = 1;

      // High-contrast boost centered around mid-tone
      let boosted;
      if (norm > 0.72) {
        // Push paper background cleanly to white
        boosted = 0.72 + (norm - 0.72) * 1.35;
      } else if (norm < 0.42) {
        // Darken faint ink text
        boosted = norm * 0.55;
      } else {
        boosted = 0.231 + ((norm - 0.42) / 0.30) * 0.489;
      }

      const v = Math.max(0, Math.min(255, Math.round(boosted * 255)));
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }

    ctx.putImageData(imageData, 0, 0);
    const enhancedDataUrl = canvas.toDataURL('image/jpeg', quality);
    return {
      enhancedDataUrl,
      bytes: estimateDataUrlBytes(enhancedDataUrl),
    };
  }

  /**
   * Generates a crisp synthetic receipt image data URL for optional demo entries
   * so users can preview thumbnails and embedded PDF receipt verification immediately.
   */
  function createDemoReceiptImage(opts) {
    const { refId, vendor, date, amountText, category, payment, lineItems } = opts;
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 480, 680);

    // Subtle paper border
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 444, 644);

    // Header
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 28px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(vendor.toUpperCase(), 240, 86);

    ctx.fillStyle = '#64748B';
    ctx.font = '16px monospace';
    ctx.fillText(`SAMPLE RECEIPT • ${refId}`, 240, 118);
    ctx.fillText(`Date: ${date}`, 240, 148);

    // Dashed rule
    ctx.strokeStyle = '#94A3B8';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(46, 178);
    ctx.lineTo(434, 178);
    ctx.stroke();
    ctx.setLineDash([]);

    // Line items
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '18px monospace';
    let y = 228;
    for (const [label, price] of lineItems || [['Business Expense', amountText]]) {
      ctx.fillText(label, 52, y);
      ctx.textAlign = 'right';
      ctx.fillText(price, 428, y);
      ctx.textAlign = 'left';
      y += 42;
    }

    // Dashed rule before total
    ctx.strokeStyle = '#94A3B8';
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(46, y + 18);
    ctx.lineTo(434, y + 18);
    ctx.stroke();
    ctx.setLineDash([]);

    // Total
    y += 72;
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 26px monospace';
    ctx.fillText('TOTAL', 52, y);
    ctx.textAlign = 'right';
    ctx.fillText(amountText, 428, y);

    // Footer meta
    ctx.textAlign = 'center';
    ctx.fillStyle = '#059669';
    ctx.font = 'bold 17px Arial, sans-serif';
    ctx.fillText(`PAID BY ${payment.toUpperCase()} • ${category.toUpperCase()}`, 240, 560);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '14px monospace';
    ctx.fillText('TAXVAULT DEMO RECEIPT IMAGE', 240, 610);

    return canvas.toDataURL('image/jpeg', 0.8);
  }

  global.TaxVaultImage = {
    compressReceiptImage,
    enhanceThermalReceipt,
    estimateDataUrlBytes,
    formatBytes,
    createDemoReceiptImage,
  };
})(window);
