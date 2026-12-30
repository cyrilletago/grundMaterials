/* ==========================================================================
   MODULE CODES-BARRES FIXES (CODE 128B VECTORIEL), ÉTIQUETTES & SCAN CAMÉRA
   100% autonome hors-ligne pour GRUND MATERIALS Cameroun
   ========================================================================== */

// Table officielle ISO/IEC 15417 — 107 motifs Code 128 (widths: bar, space, bar, space, bar, space)
const CODE128_PATTERNS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112"
];

/**
 * Génère un SVG vectoriel Code 128B scannable par toutes douchettes 1D/2D et smartphones.
 */
function generateCode128SVG(rawText, opts = {}) {
  const cleanText = String(rawText || '').trim().replace(/[^\x20-\x7E]/g, '') || '000000';
  const height = opts.height || 44;
  const barWidth = opts.barWidth || 1.6;
  const showText = opts.showText !== false;
  const fontSize = opts.fontSize || 11;
  const quietZone = 10; // modules obligatoires de zone calme gauche/droite

  // Start Code B = 104
  const codes = [104];
  let checksum = 104;
  for (let i = 0; i < cleanText.length; i++) {
    const val = cleanText.charCodeAt(i) - 32;
    if (val >= 0 && val <= 94) {
      codes.push(val);
      checksum += val * (i + 1);
    }
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop pattern (13 modules)

  let modules = '';
  codes.forEach(code => {
    const pat = CODE128_PATTERNS[code];
    if (!pat) return;
    for (let j = 0; j < pat.length; j++) {
      const bit = (j % 2 === 0) ? '1' : '0';
      modules += bit.repeat(parseInt(pat[j], 10));
    }
  });

  const totalModules = modules.length + quietZone * 2;
  const svgWidth = Math.ceil(totalModules * barWidth);
  const textAreaHeight = showText ? (fontSize + 6) : 0;
  const svgHeight = height + textAreaHeight + 4;

  let rects = '';
  let x = quietZone;
  let i = 0;
  while (i < modules.length) {
    if (modules[i] === '1') {
      let run = 0;
      while (i + run < modules.length && modules[i + run] === '1') run++;
      rects += `<rect x="${(x * barWidth).toFixed(2)}" y="2" width="${(run * barWidth).toFixed(2)}" height="${height}" fill="#000000"/>`;
      x += run;
      i += run;
    } else {
      x++;
      i++;
    }
  }

  const labelEl = showText
    ? `<text x="${(svgWidth / 2).toFixed(1)}" y="${height + fontSize + 3}" text-anchor="middle" font-family="monospace" font-size="${fontSize}" font-weight="700" fill="#0f172a" letter-spacing="1">${escapeXmlBarcode(cleanText)}</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}" width="${svgWidth}" height="${svgHeight}" style="max-width:100%; height:auto; background:#ffffff; display:inline-block;">${rects}${labelEl}</svg>`;
}

function escapeXmlBarcode(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Petit bip sonore type douchette de caisse (Web Audio API)
 */
function playScanBeep(success = true) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = success ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(success ? 1480 : 320, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (success ? 0.11 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.12 : 0.24));
  } catch (e) { /* audio bloqué par navigateur */ }
}

/**
 * Recherche instantanée à la douchette USB / Bluetooth sur l'écran Vente (POS)
 */
function handlePosBarcodeKeydown(event) {
  if (event.key !== 'Enter') return;
  const input = document.getElementById('posSearchInput');
  if (!input) return;
  const raw = input.value.trim();
  if (!raw) return;

  const query = raw.toUpperCase();
  const exact = (productsList || []).find(p =>
    (p.barcode && String(p.barcode).trim().toUpperCase() === query) ||
    (p.code && String(p.code).trim().toUpperCase() === query)
  );

  if (exact) {
    event.preventDefault();
    addToPosCart(exact.id);
    playScanBeep(true);
    showAppToast("Article Scanné", `${exact.name} (${exact.barcode || exact.code}) ajouté au panier.`, "success", 2500);
    input.value = '';
    filterPosCatalog();
    input.focus();
  }
}

/**
 * Mise à jour de l'aperçu Code 128 dans la fiche produit (modalNewProduct)
 */
function updateProductBarcodePreview() {
  const input = document.getElementById('prodBarcodeInput');
  const box = document.getElementById('prodBarcodePreviewBox');
  if (!input || !box) return;
  const val = input.value.trim().toUpperCase();
  if (!val) {
    box.innerHTML = '<span style="font-size:11px; color:#64748b;">Saisissez ou générez un code-barres pour voir l\'aperçu.</span>';
    return;
  }
  box.innerHTML = generateCode128SVG(val, { height: 38, barWidth: 1.5, fontSize: 11 });
}

function regenerateProductBarcodeForNew() {
  const codeInput = document.getElementById('prodCodeInput');
  const bcInput = document.getElementById('prodBarcodeInput');
  if (!bcInput || bcInput.readOnly) return;
  const ref = (codeInput && codeInput.value.trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '')) || '';
  bcInput.value = ref || ('200' + String(Date.now()).slice(-7));
  if (typeof onProductBarcodeRegenerated === 'function') onProductBarcodeRegenerated();
  updateProductBarcodePreview();
  if (typeof checkProductDuplicateLive === 'function') checkProductDuplicateLive();
}

async function unlockProductBarcodeAdmin() {
  if (!currentUser || !(typeof isPartnerOrHigherUser === 'function' ? isPartnerOrHigherUser() : ['super_admin', 'partenaire', 'admin'].includes(currentUser.role))) {
    showAppToast("Accès Direction Requis", "Seuls les Partenaires ou l'Administrateur de Plateforme peuvent déverrouiller un code-barres déjà attribué.", "warning", 3500);
    return;
  }
  const ok = await openAppConfirmDialog({
    title: "Déverrouiller le code-barres",
    message: "Ce code-barres est fixe pour ce produit.\nSi des étiquettes sont déjà imprimées en boutique ou au dépôt, elles ne fonctionneront plus après modification.\n\nVoulez-vous vraiment le déverrouiller ?",
    confirmText: "Déverrouiller",
    variant: "warning",
    icon: "fa-unlock-keyhole"
  });
  if (!ok) return;
  const bcInput = document.getElementById('prodBarcodeInput');
  const flag = document.getElementById('prodBarcodeUnlockedFlag');
  const btn = document.getElementById('btnUnlockProdBarcode');
  if (bcInput) {
    bcInput.readOnly = false;
    bcInput.style.background = '#ffffff';
    bcInput.focus();
  }
  if (flag) flag.value = '1';
  if (btn) btn.style.display = 'none';
}

/* ==========================================================================
   SCAN CAMÉRA (SMARTPHONE / TABLETTE / WEBCAM)
   ========================================================================== */
let cameraScanStream = null;
let cameraScanRafId = null;
let cameraScanCallback = null;
let cameraHtml5Scanner = null;
let cameraScanActive = false;

async function openCameraScanner(targetContext = 'pos') {
  cameraScanCallback = (scannedValue) => {
    const clean = String(scannedValue || '').trim().toUpperCase();
    if (!clean) return;
    playScanBeep(true);
    closeCameraScanner();

    if (targetContext === 'pos') {
      const exact = (productsList || []).find(p =>
        (p.barcode && String(p.barcode).trim().toUpperCase() === clean) ||
        (p.code && String(p.code).trim().toUpperCase() === clean)
      );
      if (exact) {
        addToPosCart(exact.id);
        showAppToast("Scan Caméra Réussi", `${exact.name} ajouté au panier !`, "success", 3000);
      } else {
        const searchEl = document.getElementById('posSearchInput');
        if (searchEl) {
          searchEl.value = clean;
          filterPosCatalog();
        }
        showAppToast("Code non trouvé", `Aucun article exact pour "${clean}". Filtre appliqué.`, "warning", 3500);
      }
    } else if (targetContext === 'stock') {
      const searchEl = document.getElementById('searchStockInput');
      if (searchEl) {
        searchEl.value = clean;
        onStockSearchInput();
      }
      showAppToast("Code Scanné", `Recherche stock filtrée sur "${clean}".`, "info", 3000);
    } else if (targetContext === 'new-product') {
      const bcInput = document.getElementById('prodBarcodeInput');
      if (bcInput && !bcInput.readOnly) {
        bcInput.value = clean;
        if (typeof onProductBarcodeManualInput === 'function') onProductBarcodeManualInput();
        else updateProductBarcodePreview();
        showAppToast("Code Fabricant Scanné", `Code-barres "${clean}" renseigné sur la fiche article.`, "success", 3000);
      }
    }
  };

  const modal = document.getElementById('modalCameraScanner');
  const statusEl = document.getElementById('cameraScannerStatus');
  const videoEl = document.getElementById('cameraScannerVideo');
  const fallbackBox = document.getElementById('cameraScannerFallbackBox');
  if (!modal) return;

  modal.style.display = 'flex';
  if (fallbackBox) fallbackBox.style.display = 'none';
  if (statusEl) statusEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Activation de la caméra arrière...';
  cameraScanActive = true;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    if (statusEl) statusEl.innerHTML = '<span style="color:#dc2626;"><i class="fa-solid fa-triangle-exclamation"></i> Caméra indisponible dans ce navigateur (HTTPS ou localhost requis). Utilisez la douchette USB ou la saisie ci-dessous.</span>';
    if (fallbackBox) fallbackBox.style.display = 'block';
    return;
  }

  try {
    cameraScanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    if (videoEl) {
      videoEl.srcObject = cameraScanStream;
      await videoEl.play();
    }

    if ('BarcodeDetector' in window) {
      const detector = new window.BarcodeDetector({
        formats: ['code_128', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_39', 'qr_code']
      });
      if (statusEl) statusEl.innerHTML = '<span style="color:#059669;"><i class="fa-solid fa-camera"></i> Caméra active — Visez le code-barres (Code 128 / EAN-13)...</span>';

      const scanLoop = async () => {
        if (!cameraScanActive || !videoEl) return;
        try {
          if (videoEl.readyState === videoEl.HAVE_ENOUGH_DATA) {
            const barcodes = await detector.detect(videoEl);
            if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              if (cameraScanCallback) cameraScanCallback(barcodes[0].rawValue);
              return;
            }
          }
        } catch (err) { /* ignore single frame errors */ }
        cameraScanRafId = requestAnimationFrame(scanLoop);
      };
      cameraScanRafId = requestAnimationFrame(scanLoop);
    } else {
      if (statusEl) {
        statusEl.innerHTML = '<span style="color:#b45309;"><i class="fa-solid fa-info-circle"></i> Caméra ouverte, mais ce navigateur ne dispose pas du décodeur natif BarcodeDetector (utilisez Chrome / Edge sur Android, ou scannez avec votre douchette USB / saisie manuelle ci-dessous).</span>';
      }
      if (fallbackBox) fallbackBox.style.display = 'block';
    }
  } catch (err) {
    console.error("Camera error:", err);
    if (statusEl) {
      statusEl.innerHTML = '<span style="color:#dc2626;"><i class="fa-solid fa-video-slash"></i> Impossible d\'accéder à la caméra (permission refusée ou aucune caméra détectée). Utilisez la saisie rapide ci-dessous ou votre douchette USB.</span>';
    }
    if (fallbackBox) fallbackBox.style.display = 'block';
  }
}

function submitManualCameraBarcode() {
  const input = document.getElementById('cameraManualBarcodeInput');
  if (!input || !input.value.trim()) return;
  const val = input.value.trim();
  input.value = '';
  if (cameraScanCallback) cameraScanCallback(val);
}

function closeCameraScanner() {
  cameraScanActive = false;
  if (cameraScanRafId) {
    cancelAnimationFrame(cameraScanRafId);
    cameraScanRafId = null;
  }
  if (cameraScanStream) {
    cameraScanStream.getTracks().forEach(t => t.stop());
    cameraScanStream = null;
  }
  const videoEl = document.getElementById('cameraScannerVideo');
  if (videoEl) videoEl.srcObject = null;
  const modal = document.getElementById('modalCameraScanner');
  if (modal) modal.style.display = 'none';
}

/* ==========================================================================
   IMPRESSION D'ÉTIQUETTES AUTOCOLLANTES & CATALOGUE COMPTOIR (TÔLES & VRAC)
   ========================================================================== */
function openBarcodePrintModal(singleProductId = null) {
  const modal = document.getElementById('modalBarcodePrint');
  if (!modal) return;

  // Remplir le sélecteur de catégories
  const catSel = document.getElementById('barcodePrintCatFilter');
  if (catSel) {
    catSel.innerHTML = '<option value="ALL">Tous les articles du catalogue</option>';
    (categoriesList || []).forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.innerText = c.name;
      catSel.appendChild(opt);
    });
  }

  // Remplir le sélecteur d'article individuel (uniquement les articles actifs)
  const activeProds = (productsList || []).filter(p => !p.archived);
  const prodSel = document.getElementById('barcodePrintSingleProduct');
  if (prodSel) {
    prodSel.innerHTML = '<option value="">-- Tous selon la catégorie ci-dessus --</option>';
    activeProds.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.innerText = `[${p.code}] ${p.name} (CB: ${p.barcode || p.code})`;
      prodSel.appendChild(opt);
    });
    prodSel.value = singleProductId || '';
  }

  const copiesEl = document.getElementById('barcodePrintCopies');
  if (copiesEl) copiesEl.value = singleProductId ? '4' : '1';

  const modeEl = document.getElementById('barcodePrintMode');
  if (modeEl) modeEl.value = singleProductId ? 'LABELS' : 'CATALOG_SHEET';

  modal.style.display = 'flex';
  renderBarcodePrintPreview();
}

function closeBarcodePrintModal() {
  const modal = document.getElementById('modalBarcodePrint');
  if (modal) modal.style.display = 'none';
}

function getSelectedBarcodeProducts() {
  const singleId = document.getElementById('barcodePrintSingleProduct')?.value || '';
  const catId = document.getElementById('barcodePrintCatFilter')?.value || 'ALL';
  const activeProds = (productsList || []).filter(p => !p.archived);

  if (singleId) {
    const p = (productsList || []).find(it => it.id === singleId);
    return p ? [p] : [];
  }
  if (catId && catId !== 'ALL') {
    return activeProds.filter(p => p.category_id === catId);
  }
  return activeProds;
}

function renderBarcodePrintPreview() {
  const container = document.getElementById('barcodePrintPreviewArea');
  if (!container) return;

  const mode = document.getElementById('barcodePrintMode')?.value || 'LABELS';
  const showPrice = document.getElementById('barcodePrintShowPrice')?.checked !== false;
  const copies = Math.max(1, Math.min(40, parseInt(document.getElementById('barcodePrintCopies')?.value || '1', 10)));
  const items = getSelectedBarcodeProducts();

  const countBadge = document.getElementById('barcodePrintCountLabel');
  if (countBadge) {
    countBadge.innerText = mode === 'LABELS'
      ? `${items.length} article(s) × ${copies} = ${items.length * copies} étiquette(s)`
      : `${items.length} ligne(s) sur la fiche comptoir`;
  }

  if (items.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:24px; color:#64748b;">Aucun article sélectionné.</div>';
    return;
  }

  const companyName = (typeof companySettings !== 'undefined' && companySettings && companySettings.name) ? companySettings.name : 'GRUND MATERIALS';

  if (mode === 'CATALOG_SHEET') {
    // Fiche Comptoir Plastifiée (Spécial Tôles, Carreaux & Vrac)
    const rowsHtml = items.map(p => {
      const bcValue = (p.barcode || p.code || p.id).toString().trim().toUpperCase();
      const detailTtc = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc || 0).toLocaleString();
      const grosTtc = Number(p.prix_vente_gros_ttc || 0).toLocaleString();
      const isTile = (typeof isTileProductClient === 'function') && isTileProductClient(p);
      const priceSuffix = isTile ? '/m²' : '';
      return `
        <tr>
          <td style="padding:6px 8px; border:1px solid #cbd5e1; font-size:11px;">
            <strong style="color:#0f172a;">${p.name}</strong><br>
            <span style="color:#64748b; font-family:monospace;">Réf: ${p.code} • Unité: ${p.unite_vente || 'unité'}${isTile && p.surface_par_carton_m2 ? ' (' + p.surface_par_carton_m2 + ' m²/ctn)' : ''}</span>
          </td>
          ${showPrice ? `
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:right; font-size:11px; white-space:nowrap;">
              <div><strong>${detailTtc} F${priceSuffix}</strong> <span style="color:#64748b; font-size:9px;">Détail</span></div>
              <div style="color:#0f766e;"><strong>${grosTtc} F${priceSuffix}</strong> <span style="font-size:9px;">Gros</span></div>
            </td>
          ` : ''}
          <td style="padding:4px 8px; border:1px solid #cbd5e1; text-align:center; background:#ffffff;">
            ${generateCode128SVG(bcValue, { height: 34, barWidth: 1.35, fontSize: 10 })}
          </td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div style="background:#ffffff; padding:12px; border-radius:6px;">
        <div style="text-align:center; border-bottom:2px solid #1e3a8a; padding-bottom:6px; margin-bottom:10px;">
          <div style="font-weight:800; font-size:14px; color:#1e3a8a;">${companyName} — FICHE CODES-BARRES COMPTOIR</div>
          <div style="font-size:10px; color:#475569;">Scannez directement la ligne souhaitée à la douchette ou au smartphone (Spécial Tôles & Vrac)</div>
        </div>
        <table style="width:100%; border-collapse:collapse;">
          <thead>
            <tr style="background:#f1f5f9; font-size:11px;">
              <th style="padding:6px 8px; border:1px solid #cbd5e1; text-align:left;">Article & Référence</th>
              ${showPrice ? '<th style="padding:6px 8px; border:1px solid #cbd5e1; text-align:right;">Tarifs TTC</th>' : ''}
              <th style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center;">Code-Barres Fixe (Code 128)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  } else {
    // Grille d'étiquettes autocollantes (A4 / Thermique)
    const cards = [];
    items.forEach(p => {
      const bcValue = (p.barcode || p.code || p.id).toString().trim().toUpperCase();
      const detailTtc = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc || 0).toLocaleString();
      const svg = generateCode128SVG(bcValue, { height: 38, barWidth: 1.35, fontSize: 10 });
      const isTile = (typeof isTileProductClient === 'function') && isTileProductClient(p);
      const unitTxt = isTile ? 'm²' : (p.unite_vente || 'unité');
      for (let i = 0; i < copies; i++) {
        cards.push(`
          <div class="barcode-sticker-card" style="border:1px dashed #94a3b8; border-radius:6px; padding:8px; background:#ffffff; text-align:center; break-inside:avoid; page-break-inside:avoid;">
            <div style="font-size:9px; font-weight:800; color:#1e3a8a; text-transform:uppercase; letter-spacing:0.4px;">${companyName.slice(0, 26)}</div>
            <div style="font-size:11px; font-weight:700; color:#0f172a; margin:2px 0 4px; line-height:1.2; max-height:28px; overflow:hidden;">${p.name}</div>
            <div style="margin:2px 0;">${svg}</div>
            ${showPrice ? `<div style="font-size:12px; font-weight:900; color:#059669; margin-top:2px;">${detailTtc} FCFA <span style="font-size:9px; color:#64748b; font-weight:600;">/ ${unitTxt}</span></div>` : ''}
          </div>
        `);
      }
    });

    container.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(190px, 1fr)); gap:8px;">
        ${cards.join('')}
      </div>
    `;
  }
}

function executeBarcodePrint() {
  const preview = document.getElementById('barcodePrintPreviewArea');
  if (!preview || !preview.innerHTML.trim()) return;
  const printCompanyName = (typeof companySettings !== 'undefined' && companySettings && companySettings.name) ? companySettings.name : 'GRUND MATERIALS';
  const printHtml = `
    <!DOCTYPE html>
    <html lang="fr">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Impression Codes-Barres — ${printCompanyName}</title>
      <style>
        * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
        body { margin: 12mm; background: #ffffff; color: #0f172a; }
        .mobile-print-bar {
          position: sticky; top: 0; z-index: 50;
          display: flex; justify-content: space-between; align-items: center; gap: 8px;
          background: #0f172a; color: #ffffff; padding: 10px 14px; margin: -12mm -12mm 12px -12mm;
        }
        .mobile-print-bar button {
          background: #2563eb; color: #fff; border: none; border-radius: 6px;
          padding: 8px 14px; font-size: 13px; font-weight: 700; cursor: pointer;
        }
        .mobile-print-bar button.btn-close-tab {
          background: #475569;
        }
        @media print {
          body { margin: 8mm; }
          .no-print, .mobile-print-bar { display: none !important; }
        }
      </style>
    </head>
    <body>
      <div class="mobile-print-bar no-print">
        <span style="font-size:13px; font-weight:700;">Codes-Barres — ${printCompanyName}</span>
        <div style="display:flex; gap:8px;">
          <button type="button" onclick="window.print()">🖨️ Imprimer / PDF</button>
          <button type="button" class="btn-close-tab" onclick="window.close()">Fermer</button>
        </div>
      </div>
      ${preview.innerHTML}
      <script>
        window.onload = function() {
          setTimeout(function() { try { window.print(); } catch (e) {} }, 280);
        };
      </script>
    </body>
    </html>
  `;

  const isMobileViewport = window.innerWidth <= 900 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const win = !isMobileViewport ? window.open('', '_blank', 'width=960,height=720') : window.open('', '_blank');

  if (win) {
    win.document.open();
    win.document.write(printHtml);
    win.document.close();
    return;
  }

  // Fallback mobile / PWA si les popups sont bloquées : impression directe via iframe caché
  try {
    let iframe = document.getElementById('hiddenBarcodePrintFrame');
    if (iframe) iframe.remove();
    iframe = document.createElement('iframe');
    iframe.id = 'hiddenBarcodePrintFrame';
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(printHtml);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (err) {
        showAppToast("Impression bloquée", "Autorisez les popups ou l'impression dans votre navigateur mobile.", "warning", 4000);
      }
    }, 350);
  } catch (err) {
    showAppToast("Popup bloquée", "Autorisez l'ouverture de fenêtre d'impression dans votre navigateur.", "warning", 4000);
  }
}
