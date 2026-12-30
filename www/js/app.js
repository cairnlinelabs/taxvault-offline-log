/* ============================================================================
   TaxVault: Receipt & Mile Log — Main Application Controller
   100% offline-first state manager binding Dashboard, Receipts, Mileage, Export
   ============================================================================ */

(function () {
  'use strict';

  const Config = window.TaxVaultConfig;
  const Plugins = window.TaxVaultPlugins;
  const Storage = window.TaxVaultStorage;
  const DB = window.TaxVaultDB;
  const Img = window.TaxVaultImage;
  const Exporter = window.TaxVaultExport;
  const UI = window.TaxVaultUI;

  const { COUNTRY_PRESETS, TAX_CATEGORIES, FREE_LIMITS } = Config;

  /* -------------------------------------------------------------------------
     Application State
     ------------------------------------------------------------------------- */
  const state = {
    activeTab: 'dashboard',
    settings: Object.assign({}, Config.DEFAULT_SETTINGS),
    receipts: [],
    trips: [],
    imagesMap: {}, // in-memory cache mirrored with IndexedDB
    receiptSearch: '',
    receiptCategoryFilter: 'All',
    tripSearch: '',
    tripMode: 'quick', // 'quick' | 'odometer'
    draftImage: null, // { originalDataUrl, enhancedDataUrl, useEnhanced, bytes }
    selectedReceiptId: null,
    selectedTripId: null,
  };

  function getCategoryColor(catId) {
    const found = TAX_CATEGORIES.find((c) => c.id === catId);
    return found ? found.color : '#64748B';
  }

  function getActiveYearReceipts() {
    return state.receipts.filter((r) => UI.getYearFromDate(r.date) === Number(state.settings.taxYear));
  }

  function getActiveYearTrips() {
    return state.trips.filter((t) => UI.getYearFromDate(t.date) === Number(state.settings.taxYear));
  }

  function getTripDeduction(trip) {
    const dist = Number(trip.distance) || 0;
    const rate = Number(trip.rate != null ? trip.rate : state.settings.mileageRate) || 0;
    return Number(trip.deduction != null ? trip.deduction : dist * rate) || 0;
  }

  function generateId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function getNextReceiptRef() {
    let maxSeq = Number(state.settings.receiptSeq) || 0;
    for (const r of state.receipts) {
      const m = /^#R-(\d+)$/.exec(r.refId || '');
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
    }
    state.settings.receiptSeq = maxSeq + 1;
    return Storage.formatRef('R', state.settings.receiptSeq);
  }

  function getNextTripRef() {
    let maxSeq = Number(state.settings.tripSeq) || 0;
    for (const t of state.trips) {
      const m = /^#M-(\d+)$/.exec(t.refId || '');
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
    }
    state.settings.tripSeq = maxSeq + 1;
    return Storage.formatRef('M', state.settings.tripSeq);
  }

  function checkFreeLimit(kind) {
    if (state.settings.proUnlocked) return true;
    if (kind === 'receipt' && state.receipts.length >= FREE_LIMITS.receipts) {
      UI.showToast(`Free tier limit (${FREE_LIMITS.receipts} receipts) reached. Unlock Pro for unlimited entries.`, 'error', 3600);
      openProModal();
      return false;
    }
    if (kind === 'trip' && state.trips.length >= FREE_LIMITS.trips) {
      UI.showToast(`Free tier limit (${FREE_LIMITS.trips} trips) reached. Unlock Pro for unlimited entries.`, 'error', 3600);
      openProModal();
      return false;
    }
    return true;
  }

  /* -------------------------------------------------------------------------
     Navigation
     ------------------------------------------------------------------------- */
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-view').forEach((el) => {
      el.classList.toggle('is-active', el.id === `view-${tabName}`);
    });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      if (active) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });
    window.scrollTo({ top: 0, behavior: 'instant' });
    renderAll();
  }

  /* -------------------------------------------------------------------------
     Renderers
     ------------------------------------------------------------------------- */
  function renderHeader() {
    const badge = document.getElementById('tierBadgeBtn');
    if (state.settings.proUnlocked) {
      badge.textContent = 'PRO UNLOCKED';
      badge.className = 'tier-badge is-pro';
    } else {
      badge.textContent = 'FREE PLAN';
      badge.className = 'tier-badge is-free';
    }
  }

  function renderDashboard() {
    const year = Number(state.settings.taxYear);
    const sym = state.settings.currencySymbol;
    const unit = state.settings.distanceUnit;
    const preset = COUNTRY_PRESETS[state.settings.countryPreset] || COUNTRY_PRESETS.US_IRS;

    // Year pills
    document.querySelectorAll('.year-pill').forEach((pill) => {
      pill.classList.toggle('is-active', Number(pill.dataset.year) === year);
    });

    const yearReceipts = getActiveYearReceipts();
    const yearTrips = getActiveYearTrips();

    const receiptsTotal = yearReceipts.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const mileageDist = yearTrips.reduce((s, t) => s + (Number(t.distance) || 0), 0);
    const mileageTotal = yearTrips.reduce((s, t) => s + getTripDeduction(t), 0);
    const combinedTotal = receiptsTotal + mileageTotal;

    document.getElementById('heroYearLabel').textContent = `${year} Estimated Write-Offs`;
    document.getElementById('heroPresetChip').textContent = preset.label;
    document.getElementById('heroTotalAmount').textContent = UI.formatMoney(combinedTotal, sym);
    document.getElementById('heroReceiptsTotal').textContent = UI.formatMoney(receiptsTotal, sym);
    document.getElementById('heroReceiptsCount').textContent = `${yearReceipts.length} ${yearReceipts.length === 1 ? 'receipt' : 'receipts'}`;
    document.getElementById('heroMileageTotal').textContent = UI.formatMoney(mileageTotal, sym);
    document.getElementById('heroMileageDist').textContent = `${mileageDist.toFixed(1)} ${unit} • ${yearTrips.length} ${yearTrips.length === 1 ? 'trip' : 'trips'}`;
    document.getElementById('dashTripRateSub').textContent = `${sym}${Number(state.settings.mileageRate).toFixed(2)} / ${unit} rate`;

    // Quota Banner
    const quotaBanner = document.getElementById('dashQuotaBanner');
    if (state.settings.proUnlocked) {
      quotaBanner.classList.add('hidden');
    } else {
      quotaBanner.classList.remove('hidden');
      const rCount = state.receipts.length;
      const tCount = state.trips.length;
      const rPct = Math.min(100, (rCount / FREE_LIMITS.receipts) * 100);
      const tPct = Math.min(100, (tCount / FREE_LIMITS.trips) * 100);
      document.getElementById('quotaText').textContent = `${rCount} / ${FREE_LIMITS.receipts} receipts • ${tCount} / ${FREE_LIMITS.trips} trips`;
      const rFill = document.getElementById('quotaReceiptFill');
      const tFill = document.getElementById('quotaTripFill');
      rFill.style.width = `${rPct}%`;
      tFill.style.width = `${tPct}%`;
      rFill.className = `mini-fill${rPct >= 100 ? ' is-full' : rPct >= 80 ? ' is-warn' : ''}`;
      tFill.className = `mini-fill${tPct >= 100 ? ' is-full' : tPct >= 80 ? ' is-warn' : ''}`;
    }

    // Category Breakdown Bars
    const catTotals = {};
    for (const c of TAX_CATEGORIES) catTotals[c.id] = 0;
    for (const r of yearReceipts) {
      const k = catTotals[r.category] !== undefined ? r.category : 'Other';
      catTotals[k] += Number(r.amount) || 0;
    }

    const catListEl = document.getElementById('categoryBreakdownList');
    document.getElementById('categoryBreakdownMeta').textContent = UI.formatMoney(receiptsTotal, sym);

    catListEl.innerHTML = TAX_CATEGORIES.map((c) => {
      const val = catTotals[c.id];
      const pct = receiptsTotal > 0 ? (val / receiptsTotal) * 100 : 0;
      return `
        <div class="cat-row">
          <div class="cat-row-top">
            <span class="cat-name-wrap">
              <span class="cat-dot" style="background:${c.color}"></span>
              <span>${UI.escapeHtml(c.label)}</span>
            </span>
            <span class="tabular">
              <span class="cat-amount">${UI.formatMoney(val, sym)}</span>
              <span class="cat-pct">${pct.toFixed(0)}%</span>
            </span>
          </div>
          <div class="cat-bar-track">
            <div class="cat-bar-fill" style="width:${pct.toFixed(1)}%;background:${c.color}"></div>
          </div>
        </div>
      `;
    }).join('');

    // Recent Combined Entries (latest 4)
    const recentEl = document.getElementById('dashRecentList');
    const sampleBanner = document.getElementById('sampleDataBanner');
    sampleBanner.classList.toggle('hidden', state.receipts.length > 0 || state.trips.length > 0);

    const combined = [
      ...yearReceipts.map((r) => ({ type: 'receipt', date: r.date, ts: r.createdAt || 0, data: r })),
      ...yearTrips.map((t) => ({ type: 'trip', date: t.date, ts: t.createdAt || 0, data: t })),
    ]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.ts - a.ts)
      .slice(0, 4);

    if (combined.length === 0) {
      recentEl.innerHTML = `
        <div class="empty-state" style="padding:22px 16px">
          <p class="empty-title">No entries for ${year} yet</p>
          <p class="empty-desc" style="margin-bottom:0">Tap "+ Snap Receipt" or "+ Log Trip" above to start tracking write-offs offline.</p>
        </div>
      `;
    } else {
      recentEl.innerHTML = combined
        .map((item) => (item.type === 'receipt' ? buildReceiptCardHtml(item.data) : buildTripCardHtml(item.data)))
        .join('');
      bindListCardEvents(recentEl);
    }
  }

  function buildReceiptCardHtml(r) {
    const sym = state.settings.currencySymbol;
    const imgRec = state.imagesMap[r.id];
    const thumbSrc = DB.getDisplayDataUrl(imgRec);
    const thumbHtml = thumbSrc
      ? `<img src="${thumbSrc}" alt="${UI.escapeHtml(r.vendor)} receipt" loading="lazy" />`
      : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>`;

    return `
      <button type="button" class="receipt-card" data-open-receipt="${UI.escapeHtml(r.id)}">
        <div class="receipt-thumb">${thumbHtml}</div>
        <div class="receipt-body">
          <div class="receipt-top">
            <span class="ref-badge">${UI.escapeHtml(r.refId)}</span>
            <span class="receipt-vendor">${UI.escapeHtml(r.vendor)}</span>
          </div>
          <div class="receipt-meta">
            <span class="cat-badge">${UI.escapeHtml(r.category)}</span>
            <span>${UI.escapeHtml(UI.formatDisplayDate(r.date))}</span>
            <span>&bull; ${UI.escapeHtml(r.paymentMethod || 'Card')}</span>
          </div>
        </div>
        <div class="receipt-amount tabular">
          ${UI.formatMoney(r.amount, sym)}
          ${imgRec && imgRec.useEnhanced ? '<small>B&amp;W Enhanced</small>' : thumbSrc ? '<small>Photo saved</small>' : '<small>No photo</small>'}
        </div>
      </button>
    `;
  }

  function buildTripCardHtml(t) {
    const sym = state.settings.currencySymbol;
    const ded = getTripDeduction(t);
    const unit = t.unit || state.settings.distanceUnit;
    const route = t.from || t.to ? `${t.from || 'Start'} → ${t.to || 'Destination'}` : 'Route not specified';

    return `
      <button type="button" class="trip-card" data-open-trip="${UI.escapeHtml(t.id)}">
        <div class="trip-main">
          <div class="trip-title-row">
            <span class="ref-badge">${UI.escapeHtml(t.refId)}</span>
            <span class="trip-purpose">${UI.escapeHtml(t.purpose)}</span>
          </div>
          <div class="trip-route">${UI.escapeHtml(route)}</div>
          <div class="trip-meta">
            <span>${UI.escapeHtml(UI.formatDisplayDate(t.date))}</span>
            ${t.roundTrip ? '<span class="round-chip">Round Trip</span>' : ''}
            ${t.entryMode === 'odometer' ? '<span>&bull; Odometer</span>' : ''}
          </div>
        </div>
        <div class="trip-right">
          <div class="trip-deduction tabular">${UI.formatMoney(ded, sym)}</div>
          <div class="trip-distance tabular">${UI.formatDistance(t.distance, unit)}</div>
        </div>
      </button>
    `;
  }

  function bindListCardEvents(container) {
    container.querySelectorAll('[data-open-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => openReceiptDetail(btn.dataset.openReceipt));
    });
    container.querySelectorAll('[data-open-trip]').forEach((btn) => {
      btn.addEventListener('click', () => openTripDetail(btn.dataset.openTrip));
    });
  }

  function renderReceiptsTab() {
    const year = Number(state.settings.taxYear);
    const sym = state.settings.currencySymbol;
    document.getElementById('receiptsYearSubtitle').textContent = `Tax Year ${year} • Local IndexedDB`;

    // Category Filter Chips
    const chipContainer = document.getElementById('receiptCategoryChips');
    const chips = ['All', ...TAX_CATEGORIES.map((c) => c.id)];
    chipContainer.innerHTML = chips
      .map(
        (cat) => `
        <button type="button" class="chip${state.receiptCategoryFilter === cat ? ' is-active' : ''}" data-cat-chip="${UI.escapeHtml(cat)}">
          ${UI.escapeHtml(cat)}
        </button>`
      )
      .join('');
    chipContainer.querySelectorAll('[data-cat-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.receiptCategoryFilter = btn.dataset.catChip;
        renderReceiptsTab();
      });
    });

    const query = state.receiptSearch.trim().toLowerCase();
    document.getElementById('receiptSearchClear').classList.toggle('hidden', !query);

    const filtered = getActiveYearReceipts()
      .filter((r) => {
        if (state.receiptCategoryFilter !== 'All' && r.category !== state.receiptCategoryFilter) return false;
        if (!query) return true;
        return (
          (r.vendor || '').toLowerCase().includes(query) ||
          (r.notes || '').toLowerCase().includes(query) ||
          (r.refId || '').toLowerCase().includes(query) ||
          (r.category || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));

    const total = filtered.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    document.getElementById('receiptsFilteredCount').textContent = `${filtered.length} ${filtered.length === 1 ? 'receipt' : 'receipts'}`;
    document.getElementById('receiptsFilteredTotal').textContent = UI.formatMoney(total, sym);

    const listEl = document.getElementById('receiptList');
    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>
          </div>
          <p class="empty-title">${query || state.receiptCategoryFilter !== 'All' ? 'No matching receipts' : `No receipts in ${year}`}</p>
          <p class="empty-desc">${query || state.receiptCategoryFilter !== 'All' ? 'Try clearing your search or selecting another category chip.' : 'Snap a photo or upload a receipt to store it safely offline.'}</p>
          <button type="button" class="btn btn-emerald btn-sm" id="emptyAddReceiptBtn">+ Snap Receipt</button>
        </div>
      `;
      const btn = document.getElementById('emptyAddReceiptBtn');
      if (btn) btn.addEventListener('click', () => openReceiptForm(null));
    } else {
      listEl.innerHTML = filtered.map(buildReceiptCardHtml).join('');
      bindListCardEvents(listEl);
    }
  }

  function renderMileageTab() {
    const year = Number(state.settings.taxYear);
    const sym = state.settings.currencySymbol;
    const unit = state.settings.distanceUnit;
    const preset = COUNTRY_PRESETS[state.settings.countryPreset] || COUNTRY_PRESETS.US_IRS;

    document.getElementById('mileageRateSubtitle').textContent = `${preset.label} • ${sym}${Number(state.settings.mileageRate).toFixed(2)} / ${unit}`;

    const query = state.tripSearch.trim().toLowerCase();
    document.getElementById('tripSearchClear').classList.toggle('hidden', !query);

    const filtered = getActiveYearTrips()
      .filter((t) => {
        if (!query) return true;
        return (
          (t.purpose || '').toLowerCase().includes(query) ||
          (t.from || '').toLowerCase().includes(query) ||
          (t.to || '').toLowerCase().includes(query) ||
          (t.notes || '').toLowerCase().includes(query) ||
          (t.refId || '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));

    const totalDist = filtered.reduce((s, t) => s + (Number(t.distance) || 0), 0);
    const totalDed = filtered.reduce((s, t) => s + getTripDeduction(t), 0);
    document.getElementById('mileageFilteredCount').textContent = `${filtered.length} ${filtered.length === 1 ? 'trip' : 'trips'} • ${totalDist.toFixed(1)} ${unit}`;
    document.getElementById('mileageFilteredTotal').textContent = UI.formatMoney(totalDed, sym);

    const listEl = document.getElementById('tripList');
    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2-4H8L6 10l-2.5 1.1C2.7 11.3 2 12.1 2 13v3c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>
          </div>
          <p class="empty-title">${query ? 'No matching trips' : `No trips logged in ${year}`}</p>
          <p class="empty-desc">${query ? 'Try a different client, route, or Ref ID search.' : 'Log business drives manually or with start/end odometer readings — no GPS required.'}</p>
          <button type="button" class="btn btn-emerald btn-sm" id="emptyAddTripBtn">+ Log Trip</button>
        </div>
      `;
      const btn = document.getElementById('emptyAddTripBtn');
      if (btn) btn.addEventListener('click', () => openTripForm(null));
    } else {
      listEl.innerHTML = filtered.map(buildTripCardHtml).join('');
      bindListCardEvents(listEl);
    }
  }

  function renderExportTab() {
    const s = state.settings;
    document.getElementById('exportHeroTitle').textContent = `${s.taxYear} Accountant Bundle`;
    document.getElementById('settingsCurrencyMeta').textContent = `${s.currencyCode} (${s.currencySymbol}) • ${s.distanceUnit}`;
    document.getElementById('settingsTaxYear').value = String(s.taxYear);
    document.getElementById('settingsMileageRate').value = Number(s.mileageRate).toFixed(2);
    document.getElementById('settingsRatePrefix').textContent = s.currencySymbol;
    document.getElementById('settingsRateSuffix').textContent = `/${s.distanceUnit}`;
    document.getElementById('settingsBusinessName').value = s.businessName || '';

    // Country preset grid
    const grid = document.getElementById('countryPresetGrid');
    grid.innerHTML = Object.values(COUNTRY_PRESETS)
      .map(
        (p) => `
        <button type="button" class="preset-btn${s.countryPreset === p.id ? ' is-active' : ''}" data-preset-id="${p.id}">
          <span class="preset-btn-title">${UI.escapeHtml(p.label)}</span>
          <span class="preset-btn-sub tabular">${UI.escapeHtml(p.currencySymbol)}${p.defaultMileageRate.toFixed(2)}/${p.distanceUnit} • ${p.currencyCode}</span>
        </button>`
      )
      .join('');
    grid.querySelectorAll('[data-preset-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const preset = COUNTRY_PRESETS[btn.dataset.presetId];
        if (!preset) return;
        state.settings.countryPreset = preset.id;
        state.settings.currencySymbol = preset.currencySymbol;
        state.settings.currencyCode = preset.currencyCode;
        state.settings.distanceUnit = preset.distanceUnit;
        state.settings.mileageRate = preset.defaultMileageRate;
        await Storage.saveSettings(state.settings);
        renderAll();
        UI.showToast(`Switched preset to ${preset.label} (${preset.currencySymbol}${preset.defaultMileageRate.toFixed(2)}/${preset.distanceUnit})`, 'success');
      });
    });

    // Pro card state
    const proCard = document.getElementById('settingsProCard');
    const proPill = document.getElementById('settingsProPill');
    const proPrice = document.getElementById('settingsProPrice');
    const proBody = document.getElementById('settingsProBody');
    if (s.proUnlocked) {
      proCard.classList.add('is-unlocked');
      proPill.textContent = 'PRO ACTIVE';
      proPrice.textContent = 'Lifetime Unlocked';
      proBody.innerHTML = `
        <div style="font-size:14px;font-weight:700;color:#047857;margin-bottom:4px">All Pro features unlocked on this device</div>
        <div style="font-size:12.5px;color:#475569;margin-bottom:10px">Unlimited receipts &amp; trips plus watermark-free CSV and Accountant PDF Bundle exports.</div>
        <button type="button" class="btn btn-outline btn-sm" id="revertFreeStubBtn">Reset to Free Tier (Test Stub)</button>
      `;
      document.getElementById('revertFreeStubBtn').addEventListener('click', async () => {
        state.settings.proUnlocked = false;
        await Storage.saveSettings(state.settings);
        renderAll();
        UI.showToast('Reverted to Free Tier (test stub)');
      });
    } else {
      proCard.classList.remove('is-unlocked');
      proPill.textContent = 'TaxVault Pro';
      proPrice.textContent = `${Config.PRO_PRICE_LABEL} One-Time`;
      proBody.innerHTML = `
        <div style="font-size:14px;font-weight:700;color:#0F172A;margin-bottom:4px">Unlimited entries &amp; watermark-free exports</div>
        <div style="font-size:12.5px;color:#475569;margin-bottom:12px">No subscriptions. Pay once, keep offline forever. Free tier includes ${FREE_LIMITS.receipts} receipts + ${FREE_LIMITS.trips} trips.</div>
        <button type="button" class="btn btn-primary btn-block btn-sm" id="settingsProOpenBtn">View Pro Unlock (${Config.PRO_PRICE_LABEL})</button>
      `;
      document.getElementById('settingsProOpenBtn').addEventListener('click', openProModal);
    }

    // Storage stats
    let imgBytes = 0;
    const imgCount = Object.keys(state.imagesMap).length;
    Object.values(state.imagesMap).forEach((rec) => {
      if (rec) imgBytes += Img.estimateDataUrlBytes(rec.originalDataUrl) + Img.estimateDataUrlBytes(rec.enhancedDataUrl);
    });
    const prefBytes = Storage.estimatePrefsBytes();
    document.getElementById('storageStatsText').textContent = `${state.receipts.length} receipts (${imgCount} photos, ${Img.formatBytes(imgBytes)}) • ${state.trips.length} trips • ${Img.formatBytes(prefBytes)} logs`;
  }

  function renderAll() {
    renderHeader();
    renderDashboard();
    renderReceiptsTab();
    renderMileageTab();
    renderExportTab();
  }

  /* -------------------------------------------------------------------------
     Receipt Modal & Image Handling
     ------------------------------------------------------------------------- */
  function populateCategorySelect() {
    const sel = document.getElementById('receiptCategory');
    sel.innerHTML = TAX_CATEGORIES.map((c) => `<option value="${UI.escapeHtml(c.id)}">${UI.escapeHtml(c.label)}</option>`).join('');
  }

  function updateReceiptImagePreviewUI() {
    const box = document.getElementById('receiptCaptureBox');
    const noImg = document.getElementById('receiptNoImageState');
    const hasImg = document.getElementById('receiptImagePreviewState');
    const imgEl = document.getElementById('receiptPreviewImg');
    const toggle = document.getElementById('receiptEnhanceToggle');
    const meta = document.getElementById('receiptImageMeta');
    const removeBtn = document.getElementById('removeReceiptImageBtn');

    if (!state.draftImage || (!state.draftImage.originalDataUrl && !state.draftImage.enhancedDataUrl)) {
      box.classList.remove('has-image');
      noImg.classList.remove('hidden');
      hasImg.classList.add('hidden');
      removeBtn.classList.add('hidden');
      toggle.checked = false;
      return;
    }

    box.classList.add('has-image');
    noImg.classList.add('hidden');
    hasImg.classList.remove('hidden');
    removeBtn.classList.remove('hidden');
    toggle.checked = Boolean(state.draftImage.useEnhanced);

    const activeUrl = state.draftImage.useEnhanced && state.draftImage.enhancedDataUrl
      ? state.draftImage.enhancedDataUrl
      : state.draftImage.originalDataUrl;
    imgEl.src = activeUrl;
    const byteSize = Img.estimateDataUrlBytes(activeUrl);
    meta.textContent = state.draftImage.useEnhanced
      ? `High-contrast B&W active (${Img.formatBytes(byteSize)})`
      : `Compressed color JPEG (${Img.formatBytes(byteSize)})`;
  }

  async function handleCaptureImage(source) {
    try {
      const rawDataUrl = await Plugins.captureReceiptPhoto(source);
      if (!rawDataUrl) return;
      UI.showToast('Compressing receipt locally...');
      const compressed = await Img.compressReceiptImage(rawDataUrl);
      state.draftImage = {
        originalDataUrl: compressed.originalDataUrl,
        enhancedDataUrl: null,
        useEnhanced: false,
        bytes: compressed.bytes,
      };
      updateReceiptImagePreviewUI();
      UI.showToast(`Photo ready (${compressed.width}×${compressed.height}, ${Img.formatBytes(compressed.bytes)})`, 'success');
    } catch (err) {
      UI.showToast(err.message || 'Could not capture photo.', 'error');
    }
  }

  async function handleToggleEnhance() {
    if (!state.draftImage || !state.draftImage.originalDataUrl) return;
    const toggle = document.getElementById('receiptEnhanceToggle');
    if (toggle.checked && !state.draftImage.enhancedDataUrl) {
      try {
        toggle.disabled = true;
        const result = await Img.enhanceThermalReceipt(state.draftImage.originalDataUrl);
        state.draftImage.enhancedDataUrl = result.enhancedDataUrl;
      } catch (err) {
        toggle.checked = false;
        UI.showToast('Could not enhance receipt image.', 'error');
        toggle.disabled = false;
        return;
      } finally {
        toggle.disabled = false;
      }
    }
    state.draftImage.useEnhanced = toggle.checked;
    updateReceiptImagePreviewUI();
  }

  function openReceiptForm(existingId) {
    if (!existingId && !checkFreeLimit('receipt')) return;

    const form = document.getElementById('receiptForm');
    form.reset();
    document.getElementById('receiptAmountPrefix').textContent = state.settings.currencySymbol;

    if (existingId) {
      const r = state.receipts.find((item) => item.id === existingId);
      if (!r) return;
      document.getElementById('receiptFormTitle').textContent = `Edit Receipt ${r.refId}`;
      document.getElementById('receiptSaveBtn').textContent = 'Update Receipt';
      document.getElementById('receiptEditId').value = r.id;
      document.getElementById('receiptVendor').value = r.vendor || '';
      document.getElementById('receiptDate').value = r.date || UI.todayIso();
      document.getElementById('receiptAmount').value = Number(r.amount).toFixed(2);
      document.getElementById('receiptCategory').value = r.category || 'Other';
      document.getElementById('receiptPayment').value = r.paymentMethod || 'Card';
      document.getElementById('receiptNotes').value = r.notes || '';

      const existingImg = state.imagesMap[r.id];
      state.draftImage = existingImg ? Object.assign({}, existingImg) : null;
    } else {
      document.getElementById('receiptFormTitle').textContent = 'Snap Receipt';
      document.getElementById('receiptSaveBtn').textContent = 'Save Receipt';
      document.getElementById('receiptEditId').value = '';
      // Default date to today if inside active tax year, else active year Jan 1 or today
      document.getElementById('receiptDate').value = UI.todayIso();
      document.getElementById('receiptCategory').value = 'Fuel';
      document.getElementById('receiptPayment').value = 'Card';
      state.draftImage = null;
    }

    updateReceiptImagePreviewUI();
    UI.openModal('receiptFormModal');
  }

  async function handleSaveReceipt(e) {
    e.preventDefault();
    const editId = document.getElementById('receiptEditId').value;
    const vendor = document.getElementById('receiptVendor').value.trim();
    const date = document.getElementById('receiptDate').value;
    const amount = parseFloat(document.getElementById('receiptAmount').value);
    const category = document.getElementById('receiptCategory').value;
    const paymentMethod = document.getElementById('receiptPayment').value;
    const notes = document.getElementById('receiptNotes').value.trim();

    if (!vendor) {
      UI.showToast('Please enter a vendor name.', 'error');
      return;
    }
    if (!date) {
      UI.showToast('Please select a date.', 'error');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      UI.showToast('Please enter a valid positive amount.', 'error');
      return;
    }

    const isEdit = Boolean(editId);
    const id = isEdit ? editId : generateId('rcpt');
    let refId = '';

    if (isEdit) {
      const idx = state.receipts.findIndex((r) => r.id === editId);
      if (idx === -1) return;
      refId = state.receipts[idx].refId;
      state.receipts[idx] = Object.assign({}, state.receipts[idx], {
        vendor,
        date,
        amount: Math.round(amount * 100) / 100,
        category,
        paymentMethod,
        notes,
        hasImage: Boolean(state.draftImage && state.draftImage.originalDataUrl),
        updatedAt: Date.now(),
      });
    } else {
      refId = getNextReceiptRef();
      state.receipts.push({
        id,
        refId,
        vendor,
        date,
        amount: Math.round(amount * 100) / 100,
        category,
        paymentMethod,
        notes,
        hasImage: Boolean(state.draftImage && state.draftImage.originalDataUrl),
        createdAt: Date.now(),
      });
    }

    // Persist image in IndexedDB
    try {
      if (state.draftImage && state.draftImage.originalDataUrl) {
        const record = {
          id,
          originalDataUrl: state.draftImage.originalDataUrl,
          enhancedDataUrl: state.draftImage.enhancedDataUrl || null,
          useEnhanced: Boolean(state.draftImage.useEnhanced),
          bytes: Img.estimateDataUrlBytes(state.draftImage.originalDataUrl),
        };
        await DB.saveImageRecord(record);
        state.imagesMap[id] = record;
      } else {
        await DB.deleteImageRecord(id);
        delete state.imagesMap[id];
      }
    } catch (err) {
      console.error('[IndexedDB] save failed:', err);
      UI.showToast('Receipt saved, but image storage encountered an error.', 'error');
    }

    // Auto-switch tax year view if entry date belongs to supported year
    const entryYear = UI.getYearFromDate(date);
    if (entryYear && Config.TAX_YEARS.includes(entryYear)) {
      state.settings.taxYear = entryYear;
    }

    await Storage.saveSettings(state.settings);
    await Storage.saveReceipts(state.receipts);
    UI.closeModal('receiptFormModal');
    renderAll();
    UI.showToast(`${isEdit ? 'Updated' : 'Saved'} receipt ${refId}`, 'success');
  }

  function openReceiptDetail(id) {
    const r = state.receipts.find((item) => item.id === id);
    if (!r) return;
    state.selectedReceiptId = id;
    const sym = state.settings.currencySymbol;
    const imgRec = state.imagesMap[id];
    const displayUrl = DB.getDisplayDataUrl(imgRec);

    document.getElementById('receiptDetailTitle').textContent = `Receipt ${r.refId}`;
    document.getElementById('receiptDetailBody').innerHTML = `
      ${
        displayUrl
          ? `<div class="detail-image-wrap"><img src="${displayUrl}" alt="${UI.escapeHtml(r.vendor)} receipt" /></div>`
          : `<div class="empty-state" style="padding:18px;margin-bottom:14px"><p class="empty-desc" style="margin:0">No receipt photo attached.</p></div>`
      }
      <div class="detail-kv-list">
        <div class="detail-kv"><span class="detail-k">Ref ID</span><span class="detail-v" style="font-family:var(--font-mono)">${UI.escapeHtml(r.refId)}</span></div>
        <div class="detail-kv"><span class="detail-k">Vendor</span><span class="detail-v">${UI.escapeHtml(r.vendor)}</span></div>
        <div class="detail-kv"><span class="detail-k">Amount</span><span class="detail-v tabular" style="color:var(--emerald-600);font-size:15px">${UI.formatMoney(r.amount, sym)}</span></div>
        <div class="detail-kv"><span class="detail-k">Date</span><span class="detail-v">${UI.escapeHtml(UI.formatDisplayDate(r.date))}</span></div>
        <div class="detail-kv"><span class="detail-k">Category</span><span class="detail-v">${UI.escapeHtml(r.category)}</span></div>
        <div class="detail-kv"><span class="detail-k">Payment Method</span><span class="detail-v">${UI.escapeHtml(r.paymentMethod || 'Card')}</span></div>
        <div class="detail-kv"><span class="detail-k">Image Filter</span><span class="detail-v">${imgRec ? (imgRec.useEnhanced ? 'High-Contrast B&W' : 'Standard Color') : 'None'}</span></div>
        <div class="detail-kv"><span class="detail-k">Notes</span><span class="detail-v">${UI.escapeHtml(r.notes || '—')}</span></div>
      </div>
    `;
    UI.openModal('receiptDetailModal');
  }

  async function deleteSelectedReceipt() {
    if (!state.selectedReceiptId) return;
    const r = state.receipts.find((item) => item.id === state.selectedReceiptId);
    if (!r) return;
    if (!window.confirm(`Delete receipt ${r.refId} (${r.vendor})? This cannot be undone.`)) return;

    state.receipts = state.receipts.filter((item) => item.id !== r.id);
    delete state.imagesMap[r.id];
    await DB.deleteImageRecord(r.id).catch(() => {});
    await Storage.saveReceipts(state.receipts);
    state.selectedReceiptId = null;
    UI.closeModal('receiptDetailModal');
    renderAll();
    UI.showToast(`Deleted ${r.refId}`);
  }

  /* -------------------------------------------------------------------------
     Mileage Trip Modal & Calculation
     ------------------------------------------------------------------------- */
  function setTripMode(mode) {
    state.tripMode = mode === 'odometer' ? 'odometer' : 'quick';
    document.querySelectorAll('[data-trip-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tripMode === state.tripMode);
    });
    document.getElementById('tripQuickFields').classList.toggle('hidden', state.tripMode !== 'quick');
    document.getElementById('tripOdometerFields').classList.toggle('hidden', state.tripMode !== 'odometer');
    updateTripLiveCalc();
  }

  function computeDraftTripDistance() {
    let base = 0;
    if (state.tripMode === 'odometer') {
      const start = parseFloat(document.getElementById('tripOdoStart').value);
      const end = parseFloat(document.getElementById('tripOdoEnd').value);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        base = end - start;
      }
    } else {
      const val = parseFloat(document.getElementById('tripDistance').value);
      if (Number.isFinite(val) && val > 0) base = val;
    }
    const roundTrip = document.getElementById('tripRoundTrip').checked;
    const total = roundTrip ? base * 2 : base;
    return Math.round(total * 10) / 10;
  }

  function updateTripLiveCalc() {
    const sym = state.settings.currencySymbol;
    const unit = state.settings.distanceUnit;
    const rate = Number(state.settings.mileageRate) || 0;
    const totalDist = computeDraftTripDistance();
    const deduction = totalDist * rate;

    document.getElementById('tripCalcRateLabel').textContent = `Estimated Deduction (${sym}${rate.toFixed(2)}/${unit})`;
    document.getElementById('tripCalcDistLabel').textContent = `${totalDist.toFixed(1)} ${unit}`;
    document.getElementById('tripCalcAmountLabel').textContent = UI.formatMoney(deduction, sym);
    document.getElementById('tripDistSuffix').textContent = unit;
  }

  function openTripForm(existingId) {
    if (!existingId && !checkFreeLimit('trip')) return;

    const form = document.getElementById('tripForm');
    form.reset();

    if (existingId) {
      const t = state.trips.find((item) => item.id === existingId);
      if (!t) return;
      document.getElementById('tripFormTitle').textContent = `Edit Trip ${t.refId}`;
      document.getElementById('tripSaveBtn').textContent = 'Update Trip';
      document.getElementById('tripEditId').value = t.id;
      document.getElementById('tripDate').value = t.date || UI.todayIso();
      document.getElementById('tripPurpose').value = t.purpose || '';
      document.getElementById('tripFrom').value = t.from || '';
      document.getElementById('tripTo').value = t.to || '';
      document.getElementById('tripNotes').value = t.notes || '';
      document.getElementById('tripRoundTrip').checked = Boolean(t.roundTrip);

      if (t.entryMode === 'odometer' && t.odoStart != null && t.odoEnd != null) {
        setTripMode('odometer');
        document.getElementById('tripOdoStart').value = t.odoStart;
        document.getElementById('tripOdoEnd').value = t.odoEnd;
      } else {
        setTripMode('quick');
        const base = t.roundTrip ? Number(t.distance) / 2 : Number(t.distance);
        document.getElementById('tripDistance').value = Number.isFinite(base) ? base.toFixed(1) : '';
      }
    } else {
      document.getElementById('tripFormTitle').textContent = 'Log Trip';
      document.getElementById('tripSaveBtn').textContent = 'Save Trip';
      document.getElementById('tripEditId').value = '';
      document.getElementById('tripDate').value = UI.todayIso();
      setTripMode('quick');
    }

    updateTripLiveCalc();
    UI.openModal('tripFormModal');
  }

  async function handleSaveTrip(e) {
    e.preventDefault();
    const editId = document.getElementById('tripEditId').value;
    const date = document.getElementById('tripDate').value;
    const purpose = document.getElementById('tripPurpose').value.trim();
    const from = document.getElementById('tripFrom').value.trim();
    const to = document.getElementById('tripTo').value.trim();
    const notes = document.getElementById('tripNotes').value.trim();
    const roundTrip = document.getElementById('tripRoundTrip').checked;

    if (!date || !purpose) {
      UI.showToast('Please enter a date and purpose.', 'error');
      return;
    }

    let odoStart = null;
    let odoEnd = null;
    if (state.tripMode === 'odometer') {
      odoStart = parseFloat(document.getElementById('tripOdoStart').value);
      odoEnd = parseFloat(document.getElementById('tripOdoEnd').value);
      if (!Number.isFinite(odoStart) || !Number.isFinite(odoEnd) || odoEnd <= odoStart) {
        UI.showToast('End odometer must be greater than start odometer.', 'error');
        return;
      }
    }

    const distance = computeDraftTripDistance();
    if (distance <= 0) {
      UI.showToast('Distance must be greater than zero.', 'error');
      return;
    }

    const rate = Number(state.settings.mileageRate) || 0;
    const unit = state.settings.distanceUnit;
    const deduction = Math.round(distance * rate * 100) / 100;

    const isEdit = Boolean(editId);
    let refId = '';

    if (isEdit) {
      const idx = state.trips.findIndex((t) => t.id === editId);
      if (idx === -1) return;
      refId = state.trips[idx].refId;
      state.trips[idx] = Object.assign({}, state.trips[idx], {
        date,
        purpose,
        from,
        to,
        notes,
        roundTrip,
        entryMode: state.tripMode,
        odoStart: state.tripMode === 'odometer' ? odoStart : null,
        odoEnd: state.tripMode === 'odometer' ? odoEnd : null,
        distance,
        unit,
        rate,
        deduction,
        updatedAt: Date.now(),
      });
    } else {
      refId = getNextTripRef();
      state.trips.push({
        id: generateId('trip'),
        refId,
        date,
        purpose,
        from,
        to,
        notes,
        roundTrip,
        entryMode: state.tripMode,
        odoStart: state.tripMode === 'odometer' ? odoStart : null,
        odoEnd: state.tripMode === 'odometer' ? odoEnd : null,
        distance,
        unit,
        rate,
        deduction,
        createdAt: Date.now(),
      });
    }

    const entryYear = UI.getYearFromDate(date);
    if (entryYear && Config.TAX_YEARS.includes(entryYear)) {
      state.settings.taxYear = entryYear;
    }

    await Storage.saveSettings(state.settings);
    await Storage.saveTrips(state.trips);
    UI.closeModal('tripFormModal');
    renderAll();
    UI.showToast(`${isEdit ? 'Updated' : 'Saved'} trip ${refId} (${UI.formatMoney(deduction, state.settings.currencySymbol)})`, 'success');
  }

  function openTripDetail(id) {
    const t = state.trips.find((item) => item.id === id);
    if (!t) return;
    state.selectedTripId = id;
    const sym = state.settings.currencySymbol;
    const unit = t.unit || state.settings.distanceUnit;
    const rate = Number(t.rate != null ? t.rate : state.settings.mileageRate) || 0;
    const ded = getTripDeduction(t);

    document.getElementById('tripDetailTitle').textContent = `Trip ${t.refId}`;
    document.getElementById('tripDetailBody').innerHTML = `
      <div class="calc-preview" style="margin-bottom:14px">
        <div>
          <div class="calc-preview-label">Estimated Deduction (${sym}${rate.toFixed(2)}/${unit})</div>
          <div class="calc-preview-dist tabular">${UI.formatDistance(t.distance, unit)}${t.roundTrip ? ' (Round Trip)' : ''}</div>
        </div>
        <div class="calc-preview-amount tabular">${UI.formatMoney(ded, sym)}</div>
      </div>
      <div class="detail-kv-list">
        <div class="detail-kv"><span class="detail-k">Ref ID</span><span class="detail-v" style="font-family:var(--font-mono)">${UI.escapeHtml(t.refId)}</span></div>
        <div class="detail-kv"><span class="detail-k">Purpose / Client</span><span class="detail-v">${UI.escapeHtml(t.purpose)}</span></div>
        <div class="detail-kv"><span class="detail-k">Date</span><span class="detail-v">${UI.escapeHtml(UI.formatDisplayDate(t.date))}</span></div>
        <div class="detail-kv"><span class="detail-k">From</span><span class="detail-v">${UI.escapeHtml(t.from || '—')}</span></div>
        <div class="detail-kv"><span class="detail-k">To</span><span class="detail-v">${UI.escapeHtml(t.to || '—')}</span></div>
        ${
          t.entryMode === 'odometer' && t.odoStart != null && t.odoEnd != null
            ? `<div class="detail-kv"><span class="detail-k">Odometer</span><span class="detail-v tabular">${t.odoStart} &rarr; ${t.odoEnd}</span></div>`
            : ''
        }
        <div class="detail-kv"><span class="detail-k">Round Trip</span><span class="detail-v">${t.roundTrip ? 'Yes (×2)' : 'No (One-way)'}</span></div>
        <div class="detail-kv"><span class="detail-k">Notes</span><span class="detail-v">${UI.escapeHtml(t.notes || '—')}</span></div>
      </div>
    `;
    UI.openModal('tripDetailModal');
  }

  async function deleteSelectedTrip() {
    if (!state.selectedTripId) return;
    const t = state.trips.find((item) => item.id === state.selectedTripId);
    if (!t) return;
    if (!window.confirm(`Delete trip ${t.refId} (${t.purpose})? This cannot be undone.`)) return;

    state.trips = state.trips.filter((item) => item.id !== t.id);
    await Storage.saveTrips(state.trips);
    state.selectedTripId = null;
    UI.closeModal('tripDetailModal');
    renderAll();
    UI.showToast(`Deleted ${t.refId}`);
  }

  /* -------------------------------------------------------------------------
     Pro Unlock Modal (Google Play Billing Stub)
     ------------------------------------------------------------------------- */
  function openProModal() {
    UI.openModal('proModal');
  }

  async function activateProStub() {
    // Production note: replace this stub with Google Play Billing purchase flow
    // for one-time non-consumable SKU `taxvault_pro_lifetime`.
    state.settings.proUnlocked = true;
    await Storage.saveSettings(state.settings);
    UI.closeModal('proModal');
    renderAll();
    UI.showToast('TaxVault Pro unlocked! Unlimited entries & clean exports active.', 'success', 3400);
  }

  /* -------------------------------------------------------------------------
     Demo Data Loader (optional preview helper for empty state)
     ------------------------------------------------------------------------- */
  async function loadDemoData() {
    const year = Number(state.settings.taxYear);
    const sym = state.settings.currencySymbol;
    const rate = Number(state.settings.mileageRate) || 0.70;
    const unit = state.settings.distanceUnit;

    const demoReceipts = [
      {
        vendor: 'Shell Fuel Station',
        date: `${year}-02-14`,
        amount: 64.80,
        category: 'Fuel',
        paymentMethod: 'Card',
        notes: 'Fuel fill-up for client site visits',
        lineItems: [['Unleaded Fuel 16.2 gal', `${sym}61.56`], ['Sales Tax', `${sym}3.24`]],
      },
      {
        vendor: 'Blue Bottle Coffee',
        date: `${year}-02-19`,
        amount: 28.50,
        category: 'Meals',
        paymentMethod: 'Card',
        notes: 'Lunch meeting with prospective client',
        lineItems: [['Artisan Espresso x2', `${sym}11.00`], ['Sandwiches x2', `${sym}17.50`]],
      },
      {
        vendor: 'Staples Business Depot',
        date: `${year}-03-04`,
        amount: 112.40,
        category: 'Supplies',
        paymentMethod: 'Card',
        notes: 'Printer toner, paper, shipping mailers',
        lineItems: [['Laser Toner Cartridge', `${sym}84.99`], ['Copy Paper & Mailers', `${sym}27.41`]],
      },
      {
        vendor: 'Figma Software',
        date: `${year}-03-15`,
        amount: 180.00,
        category: 'Software',
        paymentMethod: 'Bank',
        notes: 'Annual freelance design tool license',
        lineItems: [['Pro Annual Subscription', `${sym}180.00`]],
      },
    ];

    for (const d of demoReceipts) {
      const id = generateId('rcpt');
      const refId = getNextReceiptRef();
      const dataUrl = Img.createDemoReceiptImage({
        refId,
        vendor: d.vendor,
        date: d.date,
        amountText: UI.formatMoney(d.amount, sym),
        category: d.category,
        payment: d.paymentMethod,
        lineItems: d.lineItems,
      });
      const rec = {
        id,
        originalDataUrl: dataUrl,
        enhancedDataUrl: null,
        useEnhanced: false,
        bytes: Img.estimateDataUrlBytes(dataUrl),
      };
      await DB.saveImageRecord(rec);
      state.imagesMap[id] = rec;

      state.receipts.push({
        id,
        refId,
        vendor: d.vendor,
        date: d.date,
        amount: d.amount,
        category: d.category,
        paymentMethod: d.paymentMethod,
        notes: d.notes,
        hasImage: true,
        createdAt: Date.now(),
      });
    }

    const demoTrips = [
      {
        date: `${year}-02-12`,
        purpose: 'Client Strategy Meeting',
        from: 'Home Office',
        to: 'Downtown WeWork',
        distance: 28.4,
        roundTrip: true,
        entryMode: 'odometer',
        odoStart: 42110.0,
        odoEnd: 42124.2,
      },
      {
        date: `${year}-02-22`,
        purpose: 'Weekend Rideshare Shift',
        from: 'Central Station',
        to: 'Airport Loop',
        distance: 64.5,
        roundTrip: false,
        entryMode: 'quick',
        odoStart: null,
        odoEnd: null,
      },
      {
        date: `${year}-03-04`,
        purpose: 'Office Supply Run',
        from: 'Home Office',
        to: 'Staples Depot',
        distance: 11.2,
        roundTrip: true,
        entryMode: 'quick',
        odoStart: null,
        odoEnd: null,
      },
    ];

    for (const t of demoTrips) {
      const refId = getNextTripRef();
      const ded = Math.round(t.distance * rate * 100) / 100;
      state.trips.push({
        id: generateId('trip'),
        refId,
        date: t.date,
        purpose: t.purpose,
        from: t.from,
        to: t.to,
        notes: 'Demo trip entry',
        roundTrip: t.roundTrip,
        entryMode: t.entryMode,
        odoStart: t.odoStart,
        odoEnd: t.odoEnd,
        distance: t.distance,
        unit,
        rate,
        deduction: ded,
        createdAt: Date.now(),
      });
    }

    await Storage.saveSettings(state.settings);
    await Storage.saveReceipts(state.receipts);
    await Storage.saveTrips(state.trips);
    renderAll();
    UI.showToast('Loaded sample receipts (with photos) and mileage trips!', 'success');
  }

  /* -------------------------------------------------------------------------
     Exports & Backups
     ------------------------------------------------------------------------- */
  async function handleExportPdfBundle() {
    const btn = document.getElementById('exportPdfBundleBtn');
    const label = document.getElementById('exportPdfBtnLabel');
    try {
      btn.disabled = true;
      label.textContent = 'Building PDF Bundle...';
      const res = await Exporter.exportAccountantPdfBundle({
        receipts: getActiveYearReceipts(),
        trips: getActiveYearTrips(),
        imagesMap: state.imagesMap,
        settings: state.settings,
      });
      if (res.mode !== 'cancelled') {
        UI.showToast(`Accountant PDF exported: ${res.filename}`, 'success');
      }
    } catch (err) {
      console.error(err);
      UI.showToast(err.message || 'Failed to generate PDF bundle.', 'error');
    } finally {
      btn.disabled = false;
      label.textContent = 'Export Accountant PDF Bundle';
    }
  }

  async function handleExportReceiptsCsv() {
    try {
      const res = await Exporter.exportReceiptsCsv(getActiveYearReceipts(), state.settings);
      if (res.mode !== 'cancelled') {
        UI.showToast(`Exported ${res.filename}`, 'success');
      }
    } catch (err) {
      UI.showToast(err.message || 'CSV export failed.', 'error');
    }
  }

  async function handleExportMileageCsv() {
    try {
      const res = await Exporter.exportMileageCsv(getActiveYearTrips(), state.settings);
      if (res.mode !== 'cancelled') {
        UI.showToast(`Exported ${res.filename}`, 'success');
      }
    } catch (err) {
      UI.showToast(err.message || 'CSV export failed.', 'error');
    }
  }

  async function handleExportBackup() {
    try {
      const res = await Exporter.exportJsonBackup({
        settings: state.settings,
        receipts: state.receipts,
        trips: state.trips,
        imagesMap: state.imagesMap,
      });
      if (res.mode !== 'cancelled') {
        UI.showToast(`Backup saved: ${res.filename}`, 'success');
      }
    } catch (err) {
      UI.showToast(err.message || 'Backup export failed.', 'error');
    }
  }

  async function handleImportBackup() {
    try {
      const raw = await Plugins.pickJsonBackupFile();
      if (!raw) return;
      const parsed = Exporter.parseJsonBackup(raw);
      const replace = window.confirm(
        `Backup contains ${parsed.receipts.length} receipts and ${parsed.trips.length} trips.\n\nPress OK to REPLACE current data, or Cancel to abort.`
      );
      if (!replace) return;

      await DB.clearAllImages();
      state.imagesMap = {};
      for (const [id, rec] of Object.entries(parsed.images)) {
        if (rec && (rec.originalDataUrl || rec.enhancedDataUrl)) {
          await DB.saveImageRecord(Object.assign({}, rec, { id }));
          state.imagesMap[id] = Object.assign({}, rec, { id });
        }
      }

      if (parsed.settings) {
        state.settings = Object.assign({}, Config.DEFAULT_SETTINGS, parsed.settings);
      }
      state.receipts = parsed.receipts;
      state.trips = parsed.trips;

      await Storage.saveSettings(state.settings);
      await Storage.saveReceipts(state.receipts);
      await Storage.saveTrips(state.trips);
      renderAll();
      UI.showToast('Backup restored successfully!', 'success');
    } catch (err) {
      UI.showToast(err.message || 'Backup restore failed.', 'error');
    }
  }

  async function handleClearAllData() {
    if (!window.confirm('Permanently delete ALL receipts, photos, trips, and settings on this device?')) return;
    await DB.clearAllImages().catch(() => {});
    await Storage.clearAllPrefs();
    state.settings = Object.assign({}, Config.DEFAULT_SETTINGS);
    state.receipts = [];
    state.trips = [];
    state.imagesMap = {};
    renderAll();
    UI.showToast('All local data cleared.');
  }

  /* -------------------------------------------------------------------------
     Wire Up Event Listeners
     ------------------------------------------------------------------------- */
  function bindEvents() {
    // Bottom tab navigation
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Header Pro badge
    document.getElementById('tierBadgeBtn').addEventListener('click', openProModal);

    // Dashboard tax year pills
    document.querySelectorAll('.year-pill').forEach((pill) => {
      pill.addEventListener('click', async () => {
        state.settings.taxYear = Number(pill.dataset.year);
        await Storage.saveSettings(state.settings);
        renderAll();
      });
    });

    // Quick actions
    document.getElementById('dashSnapBtn').addEventListener('click', () => openReceiptForm(null));
    document.getElementById('dashTripBtn').addEventListener('click', () => openTripForm(null));
    document.getElementById('dashUpgradeBtn').addEventListener('click', openProModal);
    document.getElementById('dashGoExportBtn').addEventListener('click', () => switchTab('export'));
    document.getElementById('loadSampleBtn').addEventListener('click', loadDemoData);

    // Receipts tab
    document.getElementById('receiptsAddBtn').addEventListener('click', () => openReceiptForm(null));
    document.getElementById('receiptSearchInput').addEventListener('input', (e) => {
      state.receiptSearch = e.target.value;
      renderReceiptsTab();
    });
    document.getElementById('receiptSearchClear').addEventListener('click', () => {
      state.receiptSearch = '';
      document.getElementById('receiptSearchInput').value = '';
      renderReceiptsTab();
    });

    // Mileage tab
    document.getElementById('mileageAddBtn').addEventListener('click', () => openTripForm(null));
    document.getElementById('tripSearchInput').addEventListener('input', (e) => {
      state.tripSearch = e.target.value;
      renderMileageTab();
    });
    document.getElementById('tripSearchClear').addEventListener('click', () => {
      state.tripSearch = '';
      document.getElementById('tripSearchInput').value = '';
      renderMileageTab();
    });

    // Receipt form modal controls
    document.getElementById('captureCameraBtn').addEventListener('click', () => handleCaptureImage('CAMERA'));
    document.getElementById('captureGalleryBtn').addEventListener('click', () => handleCaptureImage('PHOTOS'));
    document.getElementById('receiptEnhanceToggle').addEventListener('change', handleToggleEnhance);
    document.getElementById('removeReceiptImageBtn').addEventListener('click', () => {
      state.draftImage = null;
      updateReceiptImagePreviewUI();
    });
    document.getElementById('receiptForm').addEventListener('submit', handleSaveReceipt);

    // Receipt detail controls
    document.getElementById('receiptEditBtn').addEventListener('click', () => {
      const id = state.selectedReceiptId;
      UI.closeModal('receiptDetailModal');
      openReceiptForm(id);
    });
    document.getElementById('receiptDeleteBtn').addEventListener('click', deleteSelectedReceipt);

    // Trip form modal controls
    document.querySelectorAll('[data-trip-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setTripMode(btn.dataset.tripMode));
    });
    ['tripDistance', 'tripOdoStart', 'tripOdoEnd', 'tripRoundTrip'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateTripLiveCalc);
      document.getElementById(id).addEventListener('change', updateTripLiveCalc);
    });
    document.getElementById('tripForm').addEventListener('submit', handleSaveTrip);

    // Trip detail controls
    document.getElementById('tripEditBtn').addEventListener('click', () => {
      const id = state.selectedTripId;
      UI.closeModal('tripDetailModal');
      openTripForm(id);
    });
    document.getElementById('tripDeleteBtn').addEventListener('click', deleteSelectedTrip);

    // Export & settings controls
    document.getElementById('exportPdfBundleBtn').addEventListener('click', handleExportPdfBundle);
    document.getElementById('exportReceiptsCsvBtn').addEventListener('click', handleExportReceiptsCsv);
    document.getElementById('exportMileageCsvBtn').addEventListener('click', handleExportMileageCsv);
    document.getElementById('exportBackupBtn').addEventListener('click', handleExportBackup);
    document.getElementById('importBackupBtn').addEventListener('click', handleImportBackup);
    document.getElementById('clearAllDataBtn').addEventListener('click', handleClearAllData);

    document.getElementById('settingsTaxYear').addEventListener('change', async (e) => {
      state.settings.taxYear = Number(e.target.value);
      await Storage.saveSettings(state.settings);
      renderAll();
    });

    document.getElementById('settingsMileageRate').addEventListener('change', async (e) => {
      const val = parseFloat(e.target.value);
      if (Number.isFinite(val) && val >= 0) {
        state.settings.mileageRate = Math.round(val * 1000) / 1000;
        await Storage.saveSettings(state.settings);
        renderAll();
        UI.showToast(`Mileage rate updated to ${state.settings.currencySymbol}${val.toFixed(2)}/${state.settings.distanceUnit}`, 'success');
      }
    });

    document.getElementById('settingsBusinessName').addEventListener('change', async (e) => {
      state.settings.businessName = e.target.value.trim();
      await Storage.saveSettings(state.settings);
      UI.showToast('Business name saved');
    });

    // Pro modal stub button
    document.getElementById('activateProStubBtn').addEventListener('click', activateProStub);

    // Generic modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => UI.closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) UI.closeModal(backdrop.id);
      });
    });

    // Escape key closes open modal
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const open = document.querySelector('.modal-backdrop:not(.hidden)');
        if (open) UI.closeModal(open.id);
      }
    });
  }

  /* -------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------- */
  async function init() {
    populateCategorySelect();
    bindEvents();

    try {
      const [settings, receipts, trips] = await Promise.all([
        Storage.loadSettings(),
        Storage.loadReceipts(),
        Storage.loadTrips(),
      ]);
      state.settings = settings;
      state.receipts = receipts;
      state.trips = trips;

      try {
        state.imagesMap = await DB.getAllImagesMap();
      } catch (dbErr) {
        console.warn('[IndexedDB] unavailable, running without photo persistence:', dbErr);
        state.imagesMap = {};
      }
    } catch (err) {
      console.error('[Init] failed:', err);
    }

    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
