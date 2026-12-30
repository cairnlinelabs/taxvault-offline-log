/* ============================================================================
   TaxVault Export Engine (100% Offline)
   - Receipts CSV
   - Mileage CSV
   - Multi-page Accountant PDF Bundle (jsPDF + jspdf-autotable)
   - Full JSON Backup Export / Import
   ============================================================================ */

(function (global) {
  'use strict';

  const { TAX_CATEGORIES, COUNTRY_PRESETS, BACKUP_VERSION } = global.TaxVaultConfig;
  const Plugins = global.TaxVaultPlugins;
  const DB = global.TaxVaultDB;

  function csvCell(val) {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function formatMoneyPlain(amount, symbol) {
    const num = Number(amount) || 0;
    const abs = Math.abs(num).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return num < 0 ? `-${symbol}${abs}` : `${symbol}${abs}`;
  }

  // jsPDF built-in Helvetica handles Latin-1 (£, $, etc.) well; sanitize anything unusual
  function pdfSafeText(str) {
    return String(str || '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
  }

  /* -------------------------------------------------------------------------
     Receipts CSV
     Columns: Ref ID, Date, Vendor, Category, Payment Method, Amount, Notes
     ------------------------------------------------------------------------- */
  async function exportReceiptsCsv(receipts, settings) {
    const header = ['Ref ID', 'Date', 'Vendor', 'Category', 'Payment Method', 'Amount', 'Notes'];
    const sorted = receipts.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.refId || '').localeCompare(b.refId || ''));
    const rows = [header.map(csvCell).join(',')];

    for (const r of sorted) {
      rows.push(
        [
          r.refId || '',
          r.date || '',
          r.vendor || '',
          r.category || 'Other',
          r.paymentMethod || 'Card',
          (Number(r.amount) || 0).toFixed(2),
          r.notes || '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    if (!settings.proUnlocked) {
      rows.push('');
      rows.push(csvCell('Generated with TaxVault Free — Unlock Pro ($6.99 one-time) for watermark-free exports.'));
    }

    const filename = `TaxVault_Receipts_${settings.taxYear}.csv`;
    // Prepend UTF-8 BOM so Excel displays £ cleanly
    const csvContent = '\uFEFF' + rows.join('\r\n');
    return Plugins.saveAndShareFile({
      filename,
      mimeType: 'text/csv;charset=utf-8',
      textData: csvContent,
      title: `TaxVault ${settings.taxYear} Receipts CSV`,
      shareText: `TaxVault ${settings.taxYear} Receipt Log (${sorted.length} entries)`,
    });
  }

  /* -------------------------------------------------------------------------
     Mileage CSV
     Columns: Ref ID, Date, Purpose, From, To, Distance, Unit, Rate, Deduction
     ------------------------------------------------------------------------- */
  async function exportMileageCsv(trips, settings) {
    const header = ['Ref ID', 'Date', 'Purpose', 'From', 'To', 'Distance', 'Unit', 'Rate', 'Deduction'];
    const sorted = trips.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.refId || '').localeCompare(b.refId || ''));
    const rows = [header.map(csvCell).join(',')];

    for (const t of sorted) {
      const dist = Number(t.distance) || 0;
      const rate = Number(t.rate != null ? t.rate : settings.mileageRate) || 0;
      const deduction = Number(t.deduction != null ? t.deduction : dist * rate) || 0;
      rows.push(
        [
          t.refId || '',
          t.date || '',
          t.purpose || '',
          t.from || '',
          t.to || '',
          dist.toFixed(1),
          t.unit || settings.distanceUnit,
          rate.toFixed(2),
          deduction.toFixed(2),
        ]
          .map(csvCell)
          .join(',')
      );
    }

    if (!settings.proUnlocked) {
      rows.push('');
      rows.push(csvCell('Generated with TaxVault Free — Unlock Pro ($6.99 one-time) for watermark-free exports.'));
    }

    const filename = `TaxVault_Mileage_${settings.taxYear}.csv`;
    const csvContent = '\uFEFF' + rows.join('\r\n');
    return Plugins.saveAndShareFile({
      filename,
      mimeType: 'text/csv;charset=utf-8',
      textData: csvContent,
      title: `TaxVault ${settings.taxYear} Mileage CSV`,
      shareText: `TaxVault ${settings.taxYear} Mileage Log (${sorted.length} trips)`,
    });
  }

  /* -------------------------------------------------------------------------
     Helper: load image dimensions for aspect-preserving PDF placement
     ------------------------------------------------------------------------- */
  function getImageDims(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  function addPageFooterAndWatermark(doc, pageNum, totalPages, settings) {
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // Free-tier diagonal watermark
    if (!settings.proUnlocked) {
      doc.saveGraphicsState();
      try {
        if (doc.GState) {
          doc.setGState(new doc.GState({ opacity: 0.09 }));
        }
      } catch (_) {}
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(34);
      doc.setTextColor(15, 23, 42);
      doc.text('TAXVAULT FREE PREVIEW', pageW / 2, pageH / 2 + 25, {
        align: 'center',
        angle: 35,
      });
      doc.restoreGraphicsState();
    }

    // Footer bar
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(14, pageH - 12, pageW - 14, pageH - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    const leftText = settings.proUnlocked
      ? `TaxVault Accountant Bundle • Tax Year ${settings.taxYear}`
      : `TaxVault Free Preview • Upgrade to Pro for watermark-free exports`;
    doc.text(pdfSafeText(leftText), 14, pageH - 7);
    doc.text(`Page ${pageNum} of ${totalPages}`, pageW - 14, pageH - 7, { align: 'right' });
  }

  /* -------------------------------------------------------------------------
     Multi-Page Accountant PDF Bundle
     Page 1: Tax Deduction Summary Sheet
     Next Pages: Itemized Mileage Log Table
     Following Pages: Receipt Log Table + Embedded Receipt Images (#R-001...)
     ------------------------------------------------------------------------- */
  async function exportAccountantPdfBundle({ receipts, trips, imagesMap, settings }) {
    if (!global.jspdf || !global.jspdf.jsPDF) {
      throw new Error('Offline PDF library (jsPDF) failed to load.');
    }

    const { jsPDF } = global.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const sym = settings.currencySymbol || '$';
    const preset = COUNTRY_PRESETS[settings.countryPreset] || COUNTRY_PRESETS.US_IRS;

    const sortedReceipts = receipts.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.refId || '').localeCompare(b.refId || ''));
    const sortedTrips = trips.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.refId || '').localeCompare(b.refId || ''));

    const receiptsTotal = sortedReceipts.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const totalDistance = sortedTrips.reduce((sum, t) => sum + (Number(t.distance) || 0), 0);
    const mileageTotal = sortedTrips.reduce((sum, t) => {
      const rate = Number(t.rate != null ? t.rate : settings.mileageRate) || 0;
      const ded = Number(t.deduction != null ? t.deduction : (Number(t.distance) || 0) * rate) || 0;
      return sum + ded;
    }, 0);
    const combinedTotal = receiptsTotal + mileageTotal;

    const todayStr = new Date().toISOString().slice(0, 10);

    // =========================================================================
    // PAGE 1: TAX DEDUCTION SUMMARY SHEET
    // =========================================================================
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageW, 44, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(255, 255, 255);
    doc.text('TaxVault Accountant Bundle', 14, 18);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(203, 213, 225);
    const filerLine = settings.businessName
      ? `Filer: ${settings.businessName}  |  Tax Year ${settings.taxYear}  |  ${preset.fullName}`
      : `Tax Year ${settings.taxYear}  |  ${preset.fullName}  |  Generated ${todayStr}`;
    doc.text(pdfSafeText(filerLine), 14, 27);

    doc.setFontSize(9);
    doc.setTextColor(110, 231, 183);
    doc.text(pdfSafeText(`Currency: ${settings.currencyCode} (${sym})  •  Default Mileage Rate: ${sym}${Number(settings.mileageRate).toFixed(2)}/${settings.distanceUnit}  •  Generated ${todayStr}`), 14, 35);

    // Summary KPI Cards
    const cardY = 53;
    const cardGap = 5;
    const cardW = (pageW - 28 - cardGap * 2) / 3;

    // Combined Card (Emerald Accent)
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(14, cardY, cardW, 24, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(4, 120, 87);
    doc.text('TOTAL WRITE-OFFS', 18, cardY + 7);
    doc.setFontSize(15);
    doc.text(pdfSafeText(formatMoneyPlain(combinedTotal, sym)), 18, cardY + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(`${sortedReceipts.length} receipts + ${sortedTrips.length} trips`, 18, cardY + 21);

    // Receipts Card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14 + cardW + cardGap, cardY, cardW, 24, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('RECEIPT EXPENSES', 18 + cardW + cardGap, cardY + 7);
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(formatMoneyPlain(receiptsTotal, sym)), 18 + cardW + cardGap, cardY + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${sortedReceipts.length} itemized entries`, 18 + cardW + cardGap, cardY + 21);

    // Mileage Card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14 + (cardW + cardGap) * 2, cardY, cardW, 24, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('MILEAGE DEDUCTION', 18 + (cardW + cardGap) * 2, cardY + 7);
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(formatMoneyPlain(mileageTotal, sym)), 18 + (cardW + cardGap) * 2, cardY + 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${totalDistance.toFixed(1)} ${settings.distanceUnit} across ${sortedTrips.length} trips`, 18 + (cardW + cardGap) * 2, cardY + 21);

    // Deduction Totals by Category Table
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Deduction Summary by Category', 14, 90);

    const catTotals = {};
    const catCounts = {};
    for (const c of TAX_CATEGORIES) {
      catTotals[c.id] = 0;
      catCounts[c.id] = 0;
    }
    for (const r of sortedReceipts) {
      const cat = catTotals[r.category] !== undefined ? r.category : 'Other';
      catTotals[cat] += Number(r.amount) || 0;
      catCounts[cat] += 1;
    }

    const summaryRows = TAX_CATEGORIES.map((c) => {
      const amt = catTotals[c.id];
      const pct = combinedTotal > 0 ? ((amt / combinedTotal) * 100).toFixed(1) + '%' : '0.0%';
      return [c.label, String(catCounts[c.id]), pct, pdfSafeText(formatMoneyPlain(amt, sym))];
    });

    const milePct = combinedTotal > 0 ? ((mileageTotal / combinedTotal) * 100).toFixed(1) + '%' : '0.0%';
    summaryRows.push([
      `Business Mileage (${totalDistance.toFixed(1)} ${settings.distanceUnit})`,
      String(sortedTrips.length),
      milePct,
      pdfSafeText(formatMoneyPlain(mileageTotal, sym)),
    ]);

    doc.autoTable({
      startY: 94,
      head: [['Deduction Category', 'Entries', '% of Total', `Total (${settings.currencyCode})`]],
      body: summaryRows,
      foot: [['Combined Estimated Deductions', String(sortedReceipts.length + sortedTrips.length), '100.0%', pdfSafeText(formatMoneyPlain(combinedTotal, sym))]],
      theme: 'striped',
      margin: { left: 14, right: 14, bottom: 20 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9, fontStyle: 'bold' },
      bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
      footStyles: { fillColor: [236, 253, 245], textColor: [4, 120, 87], fontSize: 9.5, fontStyle: 'bold' },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'right' },
        3: { halign: 'right' },
      },
    });

    // Compliance & Verification Note
    const noteY = (doc.lastAutoTable ? doc.lastAutoTable.finalY : 190) + 12;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(14, noteY, pageW - 28, 22, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Accountant Verification Notes', 18, noteY + 6.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      '• Receipt images attached at the end of this PDF are cross-referenced using Ref IDs (#R-001, #R-002, etc.).',
      18,
      noteY + 12
    );
    doc.text(
      '• Please verify the current year official IRS/HMRC/ATO/CRA mileage rate and deductibility rules before filing.',
      18,
      noteY + 17
    );

    // =========================================================================
    // NEXT PAGES: ITEMIZED MILEAGE LOG TABLE
    // =========================================================================
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`Itemized Mileage Log — ${settings.taxYear}`, 14, 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(`${sortedTrips.length} trips  •  ${totalDistance.toFixed(1)} ${settings.distanceUnit} total  •  Total Deduction: ${formatMoneyPlain(mileageTotal, sym)}`), 14, 24);

    if (sortedTrips.length === 0) {
      doc.setFontSize(10);
      doc.text('No mileage trips recorded for this tax year.', 14, 38);
    } else {
      const tripBody = sortedTrips.map((t) => {
        const dist = Number(t.distance) || 0;
        const rate = Number(t.rate != null ? t.rate : settings.mileageRate) || 0;
        const ded = Number(t.deduction != null ? t.deduction : dist * rate) || 0;
        return [
          t.refId || '',
          t.date || '',
          pdfSafeText(t.purpose || ''),
          pdfSafeText(t.from || '—'),
          pdfSafeText(t.to || '—'),
          `${dist.toFixed(1)} ${t.unit || settings.distanceUnit}`,
          pdfSafeText(`${sym}${rate.toFixed(2)}`),
          pdfSafeText(formatMoneyPlain(ded, sym)),
        ];
      });

      doc.autoTable({
        startY: 30,
        head: [['Ref ID', 'Date', 'Purpose', 'From', 'To', 'Distance', 'Rate', 'Deduction']],
        body: tripBody,
        foot: [['', '', 'TOTAL', '', '', `${totalDistance.toFixed(1)} ${settings.distanceUnit}`, '', pdfSafeText(formatMoneyPlain(mileageTotal, sym))]],
        theme: 'grid',
        margin: { left: 14, right: 14, bottom: 20 },
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8, fontStyle: 'bold' },
        bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59], cellPadding: 2.2 },
        footStyles: { fillColor: [236, 253, 245], textColor: [4, 120, 87], fontSize: 8, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 16, fontStyle: 'bold' },
          1: { cellWidth: 19 },
          5: { halign: 'right', cellWidth: 18 },
          6: { halign: 'right', cellWidth: 15 },
          7: { halign: 'right', cellWidth: 20 },
        },
      });
    }

    // =========================================================================
    // FOLLOWING PAGES: ITEMIZED RECEIPT LOG TABLE
    // =========================================================================
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`Itemized Receipt Log — ${settings.taxYear}`, 14, 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(`${sortedReceipts.length} receipts  •  Total Expenses: ${formatMoneyPlain(receiptsTotal, sym)}`), 14, 24);

    if (sortedReceipts.length === 0) {
      doc.setFontSize(10);
      doc.text('No receipts recorded for this tax year.', 14, 38);
    } else {
      const recBody = sortedReceipts.map((r) => [
        r.refId || '',
        r.date || '',
        pdfSafeText(r.vendor || ''),
        pdfSafeText(r.category || 'Other'),
        pdfSafeText(r.paymentMethod || 'Card'),
        pdfSafeText(formatMoneyPlain(r.amount, sym)),
        pdfSafeText(r.notes || ''),
      ]);

      doc.autoTable({
        startY: 30,
        head: [['Ref ID', 'Date', 'Vendor', 'Category', 'Payment', 'Amount', 'Notes']],
        body: recBody,
        foot: [['', '', 'TOTAL', '', '', pdfSafeText(formatMoneyPlain(receiptsTotal, sym)), '']],
        theme: 'grid',
        margin: { left: 14, right: 14, bottom: 20 },
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8, fontStyle: 'bold' },
        bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59], cellPadding: 2.2 },
        footStyles: { fillColor: [236, 253, 245], textColor: [4, 120, 87], fontSize: 8, fontStyle: 'bold' },
        columnStyles: {
          0: { cellWidth: 16, fontStyle: 'bold' },
          1: { cellWidth: 19 },
          3: { cellWidth: 22 },
          4: { cellWidth: 16 },
          5: { halign: 'right', cellWidth: 21 },
        },
      });
    }

    // =========================================================================
    // RECEIPT EVIDENCE APPENDIX (2 receipts per page with matching Ref IDs)
    // =========================================================================
    const receiptsWithImages = sortedReceipts
      .map((r) => {
        const rec = imagesMap && imagesMap[r.id];
        const dataUrl = DB.getDisplayDataUrl(rec);
        return dataUrl ? { receipt: r, dataUrl } : null;
      })
      .filter(Boolean);

    if (receiptsWithImages.length > 0) {
      const boxW = pageW - 28;
      const slotH = 122;
      const slotPositions = [28, 156];

      for (let i = 0; i < receiptsWithImages.length; i++) {
        const slotIdx = i % 2;
        if (slotIdx === 0) {
          doc.addPage();
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(14);
          doc.setTextColor(15, 23, 42);
          doc.text(`Receipt Images Appendix — ${settings.taxYear}`, 14, 17);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.setTextColor(100, 116, 139);
          doc.text('Cross-referenced to Itemized Receipt Log by Ref ID (#R-001, #R-002, etc.)', 14, 22.5);
        }

        const { receipt, dataUrl } = receiptsWithImages[i];
        const topY = slotPositions[slotIdx];

        // Card container
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(14, topY, boxW, slotH, 2.5, 2.5, 'FD');

        // Header strip
        doc.setFillColor(241, 245, 249);
        doc.rect(14.2, topY + 0.2, boxW - 0.4, 11.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfSafeText(`${receipt.refId}  •  ${receipt.vendor}`), 18, topY + 7.5);
        doc.setTextColor(5, 150, 105);
        doc.text(pdfSafeText(formatMoneyPlain(receipt.amount, sym)), 14 + boxW - 4, topY + 7.5, { align: 'right' });

        // Meta line
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(71, 85, 105);
        doc.text(
          pdfSafeText(`Date: ${receipt.date}  |  Category: ${receipt.category}  |  Payment: ${receipt.paymentMethod}${receipt.notes ? '  |  Notes: ' + receipt.notes : ''}`),
          18,
          topY + 16.5,
          { maxWidth: boxW - 8 }
        );

        // Fit image cleanly inside remaining box preserving aspect ratio
        const dims = await getImageDims(dataUrl);
        const imgAreaY = topY + 21;
        const imgAreaH = slotH - 25;
        const imgAreaW = boxW - 12;

        if (dims) {
          const ratio = Math.min(imgAreaW / dims.w, imgAreaH / dims.h);
          const drawW = dims.w * ratio;
          const drawH = dims.h * ratio;
          const drawX = 14 + (boxW - drawW) / 2;
          const drawY = imgAreaY + (imgAreaH - drawH) / 2;
          const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
          try {
            doc.addImage(dataUrl, format, drawX, drawY, drawW, drawH, undefined, 'FAST');
          } catch (imgErr) {
            doc.setFontSize(9);
            doc.setTextColor(185, 28, 28);
            doc.text('Unable to render this receipt image in PDF.', 18, imgAreaY + 20);
          }
        }
      }
    }

    // Apply footers & optional free watermark to every page
    const totalPages = doc.internal.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      addPageFooterAndWatermark(doc, p, totalPages, settings);
    }

    const pdfDataUri = doc.output('datauristring');
    const base64Data = pdfDataUri.split(',')[1];
    const filename = `TaxVault_Accountant_Bundle_${settings.taxYear}.pdf`;

    return Plugins.saveAndShareFile({
      filename,
      mimeType: 'application/pdf',
      base64Data,
      title: `TaxVault ${settings.taxYear} Accountant Bundle`,
      shareText: `TaxVault ${settings.taxYear} Tax Summary, Mileage Log & Receipt Images PDF`,
    });
  }

  /* -------------------------------------------------------------------------
     Full JSON Backup Export / Import (includes IndexedDB receipt photos!)
     ------------------------------------------------------------------------- */
  async function exportJsonBackup({ settings, receipts, trips, imagesMap }) {
    const payload = {
      app: 'TaxVault: Receipt & Mile Log',
      backupVersion: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      settings,
      receipts,
      trips,
      images: imagesMap || {},
    };
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `TaxVault_Backup_${dateStamp}.json`;
    return Plugins.saveAndShareFile({
      filename,
      mimeType: 'application/json;charset=utf-8',
      textData: JSON.stringify(payload),
      title: 'TaxVault Full JSON Backup',
      shareText: `TaxVault full offline backup (${receipts.length} receipts, ${trips.length} trips)`,
    });
  }

  function parseJsonBackup(rawText) {
    let data;
    try {
      data = JSON.parse(rawText);
    } catch (_) {
      throw new Error('Selected file is not valid JSON.');
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.receipts) || !Array.isArray(data.trips)) {
      throw new Error('Invalid TaxVault backup file format.');
    }
    return {
      settings: data.settings && typeof data.settings === 'object' ? data.settings : null,
      receipts: data.receipts,
      trips: data.trips,
      images: data.images && typeof data.images === 'object' ? data.images : {},
    };
  }

  global.TaxVaultExport = {
    exportReceiptsCsv,
    exportMileageCsv,
    exportAccountantPdfBundle,
    exportJsonBackup,
    parseJsonBackup,
  };
})(window);
