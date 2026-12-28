/**
 * BATI-GESCOM CAMEROUN — Front-End Application Logic (Complet & Épuré)
 * Vente directe, Commandes avec approvisionnement, Plan d'Épargne Mensualités,
 * Réductions temporaires, Formulaires modaux complets.
 */

// Global State
let currentUser = null;
let realUser = null;
let isImpersonating = false;
let canSwitchProfile = false;
let activePreviewRole = null; // Super Admin : 'partenaire' | 'directeur' | 'employe' | 'commercial' | null (Vue Globale)
let appEnvironment = 'production';
let usersList = [];
let companySettings = null;
let productsList = [];
let categoriesList = [];
let clientsList = [];
let suppliersList = [];
let customerOrdersList = [];
let completedSalesList = [];
let stockMovementsList = [];
let quotesList = [];
let currentPosCart = [];
let modalOrderItems = [];
let activeOrderForAction = null;
let activeOrderForInstallment = null;

// Initialize : vérifier la session authentifiée avant de charger l'application
document.addEventListener('DOMContentLoaded', async () => {
  initFormDrafts();
  initMobileResponsiveTables();
  initUniversalSearchableSelects();
  initMobileModalViewportHelper();
  await bootstrapSession();
});

/* ==========================================================================
   SUPPORT CLAVIER VIRTUEL MOBILE DANS LES MODALES (visualViewport)
   Ajuste dynamiquement la hauteur utile au-dessus du clavier + auto-scroll champ actif
   ========================================================================== */
function initMobileModalViewportHelper() {
  const root = document.documentElement;
  let baseHeight = window.innerHeight || 0;

  const updateViewportVars = () => {
    const vv = window.visualViewport;
    const h = vv ? Math.round(vv.height) : window.innerHeight;
    const top = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
    if (h > baseHeight) baseHeight = h;
    root.style.setProperty('--vvh', `${h}px`);
    root.style.setProperty('--vvt', `${top}px`);

    const isMobile = window.innerWidth <= 900;
    const keyboardOpen = isMobile && baseHeight > 0 && h < baseHeight * 0.82;
    document.body.classList.toggle('mobile-keyboard-open', keyboardOpen);
  };

  updateViewportVars();
  window.addEventListener('resize', updateViewportVars);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateViewportVars);
    window.visualViewport.addEventListener('scroll', updateViewportVars);
  }

  // Lorsqu'un champ d'une modale reçoit le focus sur mobile, le ramener visible au-dessus du clavier
  document.addEventListener('focusin', (e) => {
    if (window.innerWidth > 900) return;
    const target = e.target;
    if (!target || !target.matches('input, textarea, select')) return;
    const modalBody = target.closest('.modal-body');
    if (!modalBody) return;
    setTimeout(() => {
      updateViewportVars();
      try {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {}
    }, 260);
  });
}

/* ==========================================================================
   UNIVERSAL SEARCHABLE DROPDOWNS (TOUS LES <select class="form-control">)
   Recherche instantanée par nom, téléphone (chiffres), ville, code, etc.
   Transparent pour tout le code existant (.value, .innerHTML, onchange...)
   ========================================================================== */
const SearchableSelectManager = (() => {
  const enhanced = new WeakMap();
  let activeInstance = null;

  const normText = (str) => String(str || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();

  const normDigits = (str) => String(str || '').replace(/\D/g, '');

  const closeActive = () => {
    if (activeInstance) activeInstance.close();
  };

  function shouldEnhance(sel) {
    if (!sel || sel.tagName !== 'SELECT') return false;
    if (sel.multiple) return false;
    if (sel.dataset.noSearch === 'true') return false;
    if (sel.classList.contains('table-page-size-select')) return false;
    if (enhanced.has(sel)) return false;
    return sel.classList.contains('form-control') || sel.dataset.searchable === 'true';
  }

  function enhanceSelect(selectEl) {
    if (!shouldEnhance(selectEl)) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'ss-wrapper';
    // Préserver les styles de largeur/flex du <select> sur son wrapper
    if (selectEl.style.width) {
      wrapper.style.width = selectEl.style.width;
      if (selectEl.style.width !== '100%') wrapper.classList.add('ss-inline');
    }
    if (selectEl.style.flex) wrapper.style.flex = selectEl.style.flex;
    if (selectEl.style.minWidth) wrapper.style.minWidth = selectEl.style.minWidth;
    if (selectEl.style.maxWidth) wrapper.style.maxWidth = selectEl.style.maxWidth;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ss-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML = `<span class="ss-trigger-label"></span><i class="fa-solid fa-chevron-down ss-trigger-chevron"></i>`;
    const labelSpan = trigger.querySelector('.ss-trigger-label');

    selectEl.parentNode.insertBefore(wrapper, selectEl);
    wrapper.appendChild(selectEl);
    wrapper.appendChild(trigger);
    selectEl.classList.add('ss-native-select');

    let panel = null;
    let searchInput = null;
    let listEl = null;
    let highlightedIdx = -1;
    let visibleOptions = [];

    const nativeValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');

    function syncTriggerLabel() {
      trigger.disabled = Boolean(selectEl.disabled);
      const selectedOpt = selectEl.options[selectEl.selectedIndex];
      const txt = selectedOpt ? (selectedOpt.textContent || '').trim() : '';
      labelSpan.textContent = txt || '-- Sélectionner --';
      labelSpan.classList.toggle('is-placeholder', !selectedOpt || selectedOpt.value === '');
    }

    // Intercepter selectEl.value = '...' pour synchroniser instantanément le label affiché
    Object.defineProperty(selectEl, 'value', {
      configurable: true,
      get() {
        return nativeValueDesc.get.call(this);
      },
      set(val) {
        nativeValueDesc.set.call(this, val);
        syncTriggerLabel();
      }
    });

    function collectEntries() {
      const entries = [];
      Array.from(selectEl.children).forEach(child => {
        if (child.tagName === 'OPTGROUP') {
          const groupOpts = Array.from(child.children).filter(c => c.tagName === 'OPTION');
          entries.push({
            type: 'group',
            label: child.label || '',
            options: groupOpts
          });
        } else if (child.tagName === 'OPTION') {
          entries.push({ type: 'option', option: child });
        }
      });
      return entries;
    }

    function matchesQuery(opt, rawQuery) {
      if (!rawQuery) return true;
      const qNorm = normText(rawQuery);
      const qDigits = normDigits(rawQuery);
      const hay = normText((opt.textContent || '') + ' ' + (opt.dataset.search || '') + ' ' + (opt.value || ''));
      if (qNorm && hay.includes(qNorm)) return true;
      if (qDigits.length >= 2) {
        const hayDigits = normDigits((opt.textContent || '') + ' ' + (opt.dataset.search || ''));
        if (hayDigits.includes(qDigits)) return true;
      }
      return false;
    }

    function renderOptions(query = '') {
      if (!listEl) return;
      listEl.innerHTML = '';
      visibleOptions = [];
      highlightedIdx = -1;

      const entries = collectEntries();
      const currentVal = selectEl.value;

      const appendOptionEl = (opt) => {
        const item = document.createElement('div');
        item.className = 'ss-option';
        if (opt.value === currentVal) item.classList.add('is-selected');
        if (opt.disabled) item.classList.add('is-disabled');
        item.textContent = (opt.textContent || '').trim();
        const idx = visibleOptions.length;
        visibleOptions.push({ opt, el: item });
        if (opt.value === currentVal) highlightedIdx = idx;

        item.addEventListener('mousedown', (e) => {
          e.preventDefault();
          if (opt.disabled) return;
          selectOption(opt);
        });
        listEl.appendChild(item);
      };

      entries.forEach(entry => {
        if (entry.type === 'group') {
          const matched = entry.options.filter(o => matchesQuery(o, query));
          if (matched.length > 0) {
            const gEl = document.createElement('div');
            gEl.className = 'ss-group-label';
            gEl.textContent = entry.label;
            listEl.appendChild(gEl);
            matched.forEach(appendOptionEl);
          }
        } else if (matchesQuery(entry.option, query)) {
          appendOptionEl(entry.option);
        }
      });

      if (visibleOptions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ss-empty';
        empty.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i> Aucun résultat trouvé';
        listEl.appendChild(empty);
      } else if (highlightedIdx < 0) {
        highlightedIdx = 0;
        visibleOptions[0].el.classList.add('is-highlighted');
      } else {
        visibleOptions[highlightedIdx].el.classList.add('is-highlighted');
      }
    }

    function selectOption(opt) {
      const prevVal = selectEl.value;
      nativeValueDesc.set.call(selectEl, opt.value);
      syncTriggerLabel();
      instance.close();
      if (prevVal !== opt.value) {
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      trigger.focus();
    }

    function positionPanel() {
      if (!panel) return;
      const rect = trigger.getBoundingClientRect();
      const panelWidth = Math.max(rect.width, 240);
      const maxW = Math.min(panelWidth, window.innerWidth - 16);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - maxW - 8);
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;

      panel.style.width = `${maxW}px`;
      panel.style.left = `${left}px`;
      if (openUp) {
        panel.style.top = 'auto';
        panel.style.bottom = `${window.innerHeight - rect.top + 4}px`;
      } else {
        panel.style.bottom = 'auto';
        panel.style.top = `${rect.bottom + 4}px`;
      }
    }

    const instance = {
      open() {
        if (trigger.disabled) return;
        if (activeInstance && activeInstance !== instance) activeInstance.close();
        if (panel) return;

        const isClientDropdown = ['posClientSelect', 'advanceSaleClientSelect', 'creditClientSelect', 'orderClientSelect', 'quoteClientSelect'].includes(selectEl.id);
        panel = document.createElement('div');
        panel.className = 'ss-panel';
        panel.innerHTML = `
          <div class="ss-search-box">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input type="text" class="ss-search-input" placeholder="Rechercher (nom, tél, code)..." autocomplete="off">
          </div>
          <div class="ss-options-list" role="listbox"></div>
          ${isClientDropdown ? `
            <div class="ss-footer-action">
              <button type="button" class="ss-new-client-btn">
                <i class="fa-solid fa-user-plus"></i> + Nouveau Client
              </button>
            </div>
          ` : ''}
        `;
        searchInput = panel.querySelector('.ss-search-input');
        listEl = panel.querySelector('.ss-options-list');
        if (isClientDropdown) {
          const addBtn = panel.querySelector('.ss-new-client-btn');
          if (addBtn) {
            addBtn.addEventListener('mousedown', (e) => {
              e.preventDefault();
              const typedQuery = (searchInput && searchInput.value ? searchInput.value.trim() : '');
              instance.close();
              if (typeof openQuickClientModal === 'function') {
                openQuickClientModal(selectEl.id);
                if (typedQuery) {
                  setTimeout(() => {
                    const digitsOnly = typedQuery.replace(/[\s+\-()]/g, '');
                    if (/^\d{6,}$/.test(digitsOnly)) {
                      const phEl = document.getElementById('quickClientPhone');
                      if (phEl && !phEl.value) phEl.value = typedQuery;
                    } else {
                      const nmEl = document.getElementById('quickClientName');
                      if (nmEl && !nmEl.value) nmEl.value = typedQuery;
                    }
                  }, 60);
                }
              }
            });
          }
        }

        document.body.appendChild(panel);
        renderOptions('');
        positionPanel();

        trigger.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        activeInstance = instance;

        // Défiler vers l'option sélectionnée
        if (highlightedIdx >= 0 && visibleOptions[highlightedIdx]) {
          visibleOptions[highlightedIdx].el.scrollIntoView({ block: 'nearest' });
        }

        searchInput.addEventListener('input', () => {
          renderOptions(searchInput.value);
          positionPanel();
        });

        searchInput.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            instance.close();
            trigger.focus();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!visibleOptions.length) return;
            if (highlightedIdx >= 0 && visibleOptions[highlightedIdx]) {
              visibleOptions[highlightedIdx].el.classList.remove('is-highlighted');
            }
            highlightedIdx = (highlightedIdx + 1) % visibleOptions.length;
            visibleOptions[highlightedIdx].el.classList.add('is-highlighted');
            visibleOptions[highlightedIdx].el.scrollIntoView({ block: 'nearest' });
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!visibleOptions.length) return;
            if (highlightedIdx >= 0 && visibleOptions[highlightedIdx]) {
              visibleOptions[highlightedIdx].el.classList.remove('is-highlighted');
            }
            highlightedIdx = (highlightedIdx - 1 + visibleOptions.length) % visibleOptions.length;
            visibleOptions[highlightedIdx].el.classList.add('is-highlighted');
            visibleOptions[highlightedIdx].el.scrollIntoView({ block: 'nearest' });
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const pick = visibleOptions[highlightedIdx] || visibleOptions[0];
            if (pick && !pick.opt.disabled) selectOption(pick.opt);
          }
        });

        setTimeout(() => searchInput && searchInput.focus(), 10);
      },
      close() {
        if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
        panel = null;
        searchInput = null;
        listEl = null;
        trigger.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
        if (activeInstance === instance) activeInstance = null;
      },
      sync: syncTriggerLabel,
      reposition: positionPanel
    };

    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (panel) instance.close();
      else instance.open();
    });

    selectEl.addEventListener('change', syncTriggerLabel);

    // Observer les ajouts/suppressions d'options (innerHTML, appendChild...)
    if (typeof MutationObserver !== 'undefined') {
      const optObserver = new MutationObserver(() => {
        syncTriggerLabel();
        if (panel && searchInput) renderOptions(searchInput.value);
      });
      optObserver.observe(selectEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'label'] });
    }

    syncTriggerLabel();
    enhanced.set(selectEl, instance);
  }

  function init() {
    document.querySelectorAll('select').forEach(enhanceSelect);

    document.addEventListener('mousedown', (e) => {
      if (!activeInstance) return;
      if (e.target.closest('.ss-panel') || e.target.closest('.ss-wrapper')) return;
      closeActive();
    });

    window.addEventListener('resize', () => {
      if (activeInstance) activeInstance.reposition();
    });

    window.addEventListener('scroll', (e) => {
      if (!activeInstance) return;
      if (e.target && e.target.closest && e.target.closest('.ss-panel')) return;
      activeInstance.reposition();
    }, true);

    if (typeof MutationObserver !== 'undefined') {
      const bodyObs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type !== 'childList' || !m.addedNodes.length) continue;
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.tagName === 'SELECT') enhanceSelect(node);
            else if (node.querySelectorAll) node.querySelectorAll('select').forEach(enhanceSelect);
          }
        }
      });
      bodyObs.observe(document.body, { childList: true, subtree: true });
    }
  }

  return { init, enhanceSelect, closeActive };
})();

function initUniversalSearchableSelects() {
  SearchableSelectManager.init();
}

/* Helper réutilisable : appel API avec confirmation in-app en cas de doublon détecté */
async function apiWithDuplicateConfirm(endpoint, method, payload, entityLabel = 'cet enregistrement') {
  let res = await api(endpoint, method, payload);
  if (!res.success && res.duplicate_warning && Array.isArray(res.duplicates) && res.duplicates.length > 0) {
    const isUpdate = ['PUT', 'PATCH'].includes(String(method || '').toUpperCase()) || Boolean(res.is_update);
    const lines = res.duplicates.map(d => {
      const meta = [d.phone, d.city].filter(Boolean).join(' • ');
      const why = (d.reasons || []).join(', ');
      return `• [${d.type}] ${d.name}${meta ? ' (' + meta + ')' : ''} — ${why}`;
    }).join('\n');

    const proceed = await openAppConfirmDialog(isUpdate ? {
      title: 'Information déjà présente sur une autre fiche',
      message: `Les coordonnées modifiées correspondent aussi à une autre fiche existante :\n\n${lines}\n\nSouhaitez-vous tout de même enregistrer la modification sur ${entityLabel} ?\n(L'identifiant existant est conservé — aucune nouvelle fiche ne sera créée.)`,
      confirmText: 'Enregistrer la modification',
      cancelText: 'Annuler',
      variant: 'warning',
      icon: 'fa-triangle-exclamation'
    } : {
      title: 'Doublon potentiel détecté',
      message: `Un contact similaire existe déjà dans la plateforme :\n\n${lines}\n\nVoulez-vous tout de même créer ${entityLabel} ?\n(Un nouvel identifiant séparé sera attribué.)`,
      confirmText: 'Continuer et créer',
      cancelText: 'Annuler',
      variant: 'warning',
      icon: 'fa-triangle-exclamation'
    });
    if (!proceed) {
      return { success: false, cancelled: true };
    }
    res = await api(endpoint, method, { ...payload, force_duplicate: true });
  }
  return res;
}

/* ==========================================================================
   TABLES RESPONSIVES MOBILES UNIVERSELLES (ZÉRO SCROLL HORIZONTAL <= 900px)
   Injecte automatiquement les libellés d'en-tête (data-label) dans chaque cellule
   de toutes les .data-table de l'application (Stock, Ventes, Devis, Comptabilité...)
   ========================================================================== */
function syncResponsiveTableLabels(table) {
  if (!table || table.classList.contains('pos-catalog-table')) return;
  const theadRow = table.querySelector('thead tr');
  const tbody = table.querySelector('tbody');
  if (!theadRow || !tbody) return;

  const headers = Array.from(theadRow.children)
    .filter(el => el.tagName === 'TH')
    .map(th => (th.textContent || '')
      .replace(/\d+\s*\/\s*\d+/g, '')
      .replace(/\s+/g, ' ')
      .trim());

  const isPosCart = table.id === 'tablePosCart';
  const isPermMatrix = table.classList.contains('permissions-matrix-table');

  Array.from(tbody.children).forEach(tr => {
    if (tr.tagName !== 'TR') return;
    const cells = Array.from(tr.children).filter(el => el.tagName === 'TD');
    if (cells.length === 0) return;

    // Ligne pleine largeur (message vide ou en-tête de section avec colspan)
    if (cells.length === 1 && Number(cells[0].getAttribute('colspan') || 1) > 1) {
      if (!tr.classList.contains('mobile-full-row')) tr.classList.add('mobile-full-row');
      if (cells[0].hasAttribute('data-label')) cells[0].removeAttribute('data-label');
      return;
    }

    if (tr.classList.contains('mobile-full-row')) tr.classList.remove('mobile-full-row');

    cells.forEach((td, idx) => {
      const label = headers[idx] || '';
      const isLast = idx === cells.length - 1;
      const hasBtn = Boolean(td.querySelector('button, .btn'));
      const isActionCol = /^actions?\b/i.test(label) || (label === '' && hasBtn) || (isLast && hasBtn && !isPermMatrix);
      const isStackCol = (isPosCart && idx === 0)
        || (isPermMatrix && idx === 0)
        || /^(articles?\s*[\/&]|détails?\s*&|motif\s*&)/i.test(label);

      if (isActionCol) {
        if (!td.classList.contains('mobile-actions-cell')) td.classList.add('mobile-actions-cell');
        if (td.getAttribute('data-label') !== '') td.setAttribute('data-label', '');
      } else {
        if (td.classList.contains('mobile-actions-cell')) td.classList.remove('mobile-actions-cell');
        if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label);
      }

      if (isStackCol) {
        if (!td.classList.contains('mobile-stack-cell')) td.classList.add('mobile-stack-cell');
      } else if (td.classList.contains('mobile-stack-cell')) {
        td.classList.remove('mobile-stack-cell');
      }
    });
  });
}

function initMobileResponsiveTables() {
  const pendingTables = new Set();
  let scheduled = false;

  const flush = () => {
    scheduled = false;
    pendingTables.forEach(tbl => syncResponsiveTableLabels(tbl));
    pendingTables.clear();
  };

  const enqueueTable = (tbl) => {
    if (!tbl || tbl.classList.contains('pos-catalog-table')) return;
    pendingTables.add(tbl);
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  };

  // Synchronisation initiale de toutes les tables présentes dans le DOM
  document.querySelectorAll('table.data-table').forEach(syncResponsiveTableLabels);

  if (typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type !== 'childList') continue;
      const target = m.target;
      if (!target || target.nodeType !== 1) continue;
      if (target.tagName === 'TBODY' || target.tagName === 'TABLE' || target.tagName === 'TR') {
        const tbl = target.closest('table.data-table');
        if (tbl) enqueueTable(tbl);
      } else if (m.addedNodes && m.addedNodes.length) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches && node.matches('table.data-table')) {
            enqueueTable(node);
          } else if (node.querySelectorAll) {
            node.querySelectorAll('table.data-table').forEach(enqueueTable);
          }
        }
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
}

function applyAppEnvironmentStamp(envName) {
  const normalized = String(envName || '').toLowerCase();
  const isTest = normalized ? (normalized === 'test') : Boolean(document.body && document.body.dataset && document.body.dataset.appEnv === 'test');
  const existingOverlay = document.getElementById('envTestWatermarkOverlay');
  const existingPill = document.getElementById('envTestCornerPill');

  if (!isTest) {
    if (document.body && document.body.dataset) delete document.body.dataset.appEnv;
    if (existingOverlay) existingOverlay.remove();
    if (existingPill) existingPill.remove();
    return;
  }

  if (document.body && document.body.dataset) {
    document.body.dataset.appEnv = 'test';
  }
  if (document.title && !document.title.startsWith('[TEST] ')) {
    document.title = `[TEST] ${document.title}`;
  }

  if (!existingOverlay && document.body) {
    const overlay = document.createElement('div');
    overlay.id = 'envTestWatermarkOverlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = `
      <div class="env-test-big-stamp">
        <span class="env-test-big-stamp-main">TEST</span>
        <span class="env-test-big-stamp-sub">ENVIRONNEMENT D'ESSAI</span>
      </div>
    `;
    document.body.appendChild(overlay);
  }

  if (!existingPill && document.body) {
    const pill = document.createElement('div');
    pill.id = 'envTestCornerPill';
    pill.className = 'env-test-corner-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.innerHTML = `<i class="fa-solid fa-flask"></i> MODE TEST`;
    document.body.appendChild(pill);
  }
}

const LANDING_I18N = {
  fr: {
    nav_collection: 'Collection',
    nav_contact: 'Contact',
    nav_login: 'Se connecter',
    hero_eyebrow: 'Carreaux Twyford Cameroun & Production de Tôles • Détail & Gros',
    hero_title: 'Des matériaux durables pour réussir tous vos chantiers.',
    hero_lead: '<strong>GRUND MATERIALS</strong> vous propose une large sélection de <strong>carreaux camerounais (Twyford Cameroun)</strong> et importés (Italiens, Chinois), ainsi que la <strong>production et vente de tôles</strong> sur mesure.',
    cta_wa: 'Écrire sur WhatsApp',
    wa_prefill: 'Bonjour GRUND MATERIALS, je souhaite des informations sur vos carreaux et tôles.',
    trust_1: 'Twyford Cameroun',
    trust_2: 'Devis & calcul de surface rapide',
    trust_3: 'Commandes directes usine',
    showroom_caption: 'Aperçu de notre showroom — Carreaux sol, mur & faïences',
    col_kicker: 'Collection Twyford Cameroun & Couverture',
    col_title: 'Explorez nos gammes en stock',
    col_sub: 'Des finitions modernes sélectionnées pour durer — disponibles au carton, au m² et sur commande usine.',
    col1_tag: 'Twyford Cameroun • Sol Luxe',
    col1_title: 'Porcelaine Polie Effet Marbre',
    col1_desc: 'Brillance miroir et veinage élégant pour salons, halls et espaces modernes.',
    col1_wa: 'Bonjour GRUND MATERIALS, je souhaite voir vos carreaux Twyford 60x60 / 60x120 effet marbre.',
    col2_tag: 'Twyford Cameroun • Murs',
    col2_title: 'Faïence Cuisine & Salle de Bain',
    col2_desc: 'Formats rectangulaires lumineux, décors 3D et entretien ultra-facile.',
    col2_wa: 'Bonjour GRUND MATERIALS, je souhaite voir vos faïences murales 30x60 et 25x40.',
    col3_tag: 'Twyford Cameroun • Résistant',
    col3_title: 'Sol Résidentiel & Extérieur',
    col3_desc: 'Finitions pierre naturelle & antidérapantes pour chambres, balcons et terrasses.',
    col3_wa: 'Bonjour GRUND MATERIALS, je souhaite voir vos carreaux sol 40x40 et extérieur 30x30.',
    col4_pill: 'Sur mesure usine',
    col4_tag: 'Production & Profilage',
    col4_title: 'Tôles Bac, Ondulées & Planes',
    col4_desc: 'Tôles métalliques prélaquées et alu-zinc découpées aux dimensions exactes de votre charpente.',
    col4_wa: 'Bonjour GRUND MATERIALS, je souhaite un devis pour des tôles (bac, ondulée, plane).',
    col_cta: 'Demander sur WhatsApp',
    offer_title: 'Nos produits phares',
    offer_sub: 'Qualité contrôlée, prix détail & gros, accompagnement personnalisé de votre devis jusqu’à la livraison.',
    card1_badge: 'Spécialité',
    card1_title: 'Carreaux Locaux & Importés',
    card1_desc: 'Distributeur de <strong>carreaux camerounais Twyford Cameroun</strong>, ainsi qu’une sélection soignée de carreaux <strong>Italiens</strong> et <strong>Chinois</strong>.',
    card1_li1: 'Carreaux de sol grand format, salon, terrasse &amp; extérieur',
    card1_li2: 'Faïences murales cuisine &amp; salle de bain',
    card1_li3: 'Conseil surface (m² / cartons) &amp; tarification gros ou détail',
    card2_title: 'Production & Vente de Tôles',
    card2_desc: 'Fourniture et profilage de tôles résistantes pour habitations, bâtiments commerciaux et chantiers professionnels.',
    card2_li1: '<strong>Tôle bac</strong> prélaquée &amp; alu-zinc (toutes épaisseurs)',
    card2_li2: '<strong>Tôle ondulée</strong> (corrugated) &amp; <strong>Tôle plane</strong> (flat sheets)',
    card2_li3: 'Accessoires de couverture (faîtières, pointes) &amp; commandes sur mesure usine',
    contact_kicker: 'Showroom & Point de vente',
    contact_title: 'Passez nous voir ou demandez votre devis sur WhatsApp',
    contact_addr_label: 'Adresse physique',
    contact_addr_default: 'Commissariat Barrière (Avant la station Green Oil)',
    contact_phone_label: 'Téléphone & WhatsApp',
    contact_email_label: 'Email',
    contact_wa_btn: 'Ouvrir WhatsApp (wa.me/237697696163)',
    contact_qr_caption: 'Scannez ou cliquez pour discuter sur WhatsApp',
    footer_login: 'Espace équipe (Se connecter)',
    back_home: "Retour à l'accueil"
  },
  en: {
    nav_collection: 'Collection',
    nav_contact: 'Contact',
    nav_login: 'Sign in',
    hero_eyebrow: 'Twyford Cameroon Tiles & Roofing Sheets • Retail & Wholesale',
    hero_title: 'Durable building materials to make every project a success.',
    hero_lead: '<strong>GRUND MATERIALS</strong> offers a wide selection of <strong>Cameroonian tiles (Twyford Cameroon)</strong> and imported tiles (Italian, Chinese), alongside custom <strong>roofing sheets production and sales</strong>.',
    cta_wa: 'Chat on WhatsApp',
    wa_prefill: 'Hello GRUND MATERIALS, I would like information about your tiles and roofing sheets.',
    trust_1: 'Twyford Cameroon',
    trust_2: 'Fast quotes & area calculation',
    trust_3: 'Direct factory orders',
    showroom_caption: 'Inside our showroom — Floor, wall & decorative tiles',
    col_kicker: 'Twyford Cameroon & Roofing Collection',
    col_title: 'Explore our in-stock collections',
    col_sub: 'Modern finishes built to last — available by carton, per m², and via custom factory orders.',
    col1_tag: 'Twyford Cameroon • Luxury Floors',
    col1_title: 'Polished Marble-Effect Porcelain',
    col1_desc: 'Mirror-gloss sheen and refined veining for living rooms, lobbies, and modern spaces.',
    col1_wa: 'Hello GRUND MATERIALS, I would like to see your Twyford 60x60 / 60x120 marble-effect floor tiles.',
    col2_tag: 'Twyford Cameroon • Walls',
    col2_title: 'Kitchen & Bathroom Wall Tiles',
    col2_desc: 'Bright rectangular glazed tiles, 3D accent textures, and effortless daily cleaning.',
    col2_wa: 'Hello GRUND MATERIALS, I would like to see your 30x60 and 25x40 kitchen & bathroom wall tiles.',
    col3_tag: 'Twyford Cameroon • Heavy-Duty',
    col3_title: 'Residential & Outdoor Flooring',
    col3_desc: 'Natural stone & anti-slip finishes crafted for bedrooms, balconies, and verandas.',
    col3_wa: 'Hello GRUND MATERIALS, I would like to see your 40x40 and 30x30 indoor/outdoor floor tiles.',
    col4_pill: 'Custom factory cut',
    col4_tag: 'Production & Profiling',
    col4_title: 'Box-Rib, Corrugated & Flat Sheets',
    col4_desc: 'Pre-painted and alu-zinc metal roofing sheets cut to the exact dimensions of your roof.',
    col4_wa: 'Hello GRUND MATERIALS, I would like a quote for metal roofing sheets (box-rib, corrugated, flat sheets).',
    col_cta: 'Ask on WhatsApp',
    offer_title: 'Our Core Products',
    offer_sub: 'Verified quality, retail & wholesale pricing, and tailored support from your quote through delivery.',
    card1_badge: 'Specialty',
    card1_title: 'Local & Imported Tiles',
    card1_desc: 'Stockist of <strong>Cameroonian Twyford Cameroon tiles</strong>, alongside a curated range of <strong>Italian</strong> and <strong>Chinese</strong> tiles.',
    card1_li1: 'Large-format floor tiles for living rooms, terraces &amp; outdoors',
    card1_li2: 'Kitchen &amp; bathroom wall tiles',
    card1_li3: 'Surface guidance (m² / cartons) &amp; wholesale or retail pricing',
    card2_title: 'Roofing Sheets Production & Sales',
    card2_desc: 'Supply and custom profiling of durable roofing sheets for homes, commercial buildings, and construction sites.',
    card2_li1: 'Pre-painted &amp; alu-zinc <strong>Box-rib sheets (Tôle bac)</strong>',
    card2_li2: '<strong>Corrugated sheets</strong> &amp; <strong>Flat sheets</strong>',
    card2_li3: 'Roofing accessories (ridge caps, nails) &amp; custom factory orders',
    contact_kicker: 'Showroom & Sales Point',
    contact_title: 'Visit us or request your quote on WhatsApp',
    contact_addr_label: 'Physical Address',
    contact_addr_default: 'Commissariat Barrière (Before Green Oil station)',
    contact_phone_label: 'Phone & WhatsApp',
    contact_email_label: 'Email',
    contact_wa_btn: 'Open WhatsApp (wa.me/237697696163)',
    contact_qr_caption: 'Scan or click to chat on WhatsApp',
    footer_login: 'Staff Portal (Sign in)',
    back_home: 'Back to home'
  }
};

let activeLandingLang = 'fr';
let cachedLandingCustomSite = '';

function getInitialLandingLanguage() {
  try {
    const saved = localStorage.getItem('gm_landing_lang');
    if (saved === 'en' || saved === 'fr') return saved;
  } catch (_) {}
  const navLang = String(navigator.language || 'fr').toLowerCase();
  return navLang.startsWith('en') ? 'en' : 'fr';
}

function setLandingLanguage(lang) {
  const target = (lang === 'en') ? 'en' : 'fr';
  activeLandingLang = target;
  try { localStorage.setItem('gm_landing_lang', target); } catch (_) {}
  const dict = LANDING_I18N[target] || LANDING_I18N.fr;

  document.querySelectorAll('[data-landing-i18n]').forEach(el => {
    const k = el.getAttribute('data-landing-i18n');
    if (k && dict[k] !== undefined) el.textContent = dict[k];
  });
  document.querySelectorAll('[data-landing-i18n-html]').forEach(el => {
    const k = el.getAttribute('data-landing-i18n-html');
    if (k && dict[k] !== undefined) el.innerHTML = dict[k];
  });
  document.querySelectorAll('.gm-lang-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-lang') === target);
  });

  const waBtn = document.getElementById('landingWaPrimaryBtn');
  if (waBtn && dict.wa_prefill) {
    waBtn.href = `https://wa.me/237697696163?text=${encodeURIComponent(dict.wa_prefill)}`;
  }

  document.querySelectorAll('.gm-col-link[data-wa-topic]').forEach(link => {
    const topic = link.getAttribute('data-wa-topic');
    const msg = dict[`${topic}_wa`];
    if (msg) link.href = `https://wa.me/237697696163?text=${encodeURIComponent(msg)}`;
  });

  const addrEl = document.getElementById('landingAddressText');
  if (addrEl) {
    if (target === 'en' && (!cachedLandingCustomSite || cachedLandingCustomSite.toLowerCase().includes('commissariat'))) {
      addrEl.textContent = dict.contact_addr_default;
    } else {
      addrEl.textContent = cachedLandingCustomSite || dict.contact_addr_default;
    }
  }
  if (typeof syncLandingAuthButtonLabel === 'function') syncLandingAuthButtonLabel();
}

let isRestoringFromPopState = false;

function pushAppPath(path, replace = false) {
  if (isRestoringFromPopState) return;
  const cleanPath = String(path || '/').startsWith('/') ? String(path || '/') : '/' + String(path || '');
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (current === cleanPath) return;
  try {
    if (replace && history.replaceState) {
      history.replaceState({ path: cleanPath }, '', cleanPath);
    } else if (history.pushState) {
      history.pushState({ path: cleanPath }, '', cleanPath);
    }
  } catch (_) {}
}

function isDetailPath(pathname = window.location.pathname) {
  return /^\/(client|fournisseur|commercial|article|vente|utilisateur)\/[^/]+/i.test(String(pathname || ''));
}

function scrollToLandingSection(sectionId, pushUrl = true) {
  const screen = document.getElementById('publicLandingScreen');
  if (!sectionId) {
    if (screen) screen.scrollTo({ top: 0, behavior: 'smooth' });
    if (pushUrl) pushAppPath('/');
    return;
  }
  const el = document.getElementById(sectionId);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (pushUrl) {
    if (sectionId === 'gm-landing-collection') pushAppPath('/collection');
    else if (sectionId === 'gm-landing-contact') pushAppPath('/contact');
  }
}

function isResetPasswordRoutePath() {
  const path = String(window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  return path === '/reset-password';
}

function shouldPreferDirectLoginScreen() {
  const host = String(window.location.hostname || '').toLowerCase();
  const path = String(window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  const hash = String(window.location.hash || '').toLowerCase();
  if (host.startsWith('app.')) return true;
  if (path === '/login' || path === '/connexion' || path === '/reset-password') return true;
  if (hash === '#login' || hash === '#connexion') return true;
  return false;
}

function evaluateStrongPasswordClient(password) {
  const pwd = String(password || '');
  const checks = {
    length: pwd.length >= 8,
    upper: /[A-Z]/.test(pwd),
    lower: /[a-z]/.test(pwd),
    digit: /[0-9]/.test(pwd),
    special: /[^A-Za-z0-9]/.test(pwd)
  };
  const score = Object.values(checks).filter(Boolean).length;
  const missing = [];
  if (!checks.length) missing.push('8+ car.');
  if (!checks.upper) missing.push('1 majuscule');
  if (!checks.lower) missing.push('1 minuscule');
  if (!checks.digit) missing.push('1 chiffre');
  if (!checks.special) missing.push('1 caractère spécial');
  return {
    valid: missing.length === 0,
    score,
    checks,
    message: missing.length === 0 ? 'Mot de passe fort.' : `Requis : ${missing.join(', ')}.`
  };
}

function updatePasswordStrengthMeter(inputId, meterId) {
  const input = document.getElementById(inputId);
  const meter = document.getElementById(meterId);
  if (!input || !meter) return;
  const val = String(input.value || '');
  if (!val) {
    meter.innerHTML = '';
    return;
  }
  const ev = evaluateStrongPasswordClient(val);
  const cls = ev.score <= 2 ? 's-weak' : (ev.score === 3 ? 's-medium' : (ev.score === 4 ? 's-good' : 's-strong'));
  const bars = [1, 2, 3, 4, 5].map(i => `<span class="pwd-strength-bar ${i <= ev.score ? cls : ''}"></span>`).join('');
  meter.innerHTML = `
    <div class="pwd-strength-bars">${bars}</div>
    <div class="pwd-strength-checks">
      <span class="${ev.checks.length ? 'ok' : ''}">${ev.checks.length ? '✓' : '○'} 8+ car.</span>
      <span class="${ev.checks.upper ? 'ok' : ''}">${ev.checks.upper ? '✓' : '○'} Maj.</span>
      <span class="${ev.checks.lower ? 'ok' : ''}">${ev.checks.lower ? '✓' : '○'} Min.</span>
      <span class="${ev.checks.digit ? 'ok' : ''}">${ev.checks.digit ? '✓' : '○'} Chiffre</span>
      <span class="${ev.checks.special ? 'ok' : ''}">${ev.checks.special ? '✓' : '○'} Spécial (!@#)</span>
    </div>
  `;
}

let activeResetPasswordToken = '';
let activeResetShareData = null;

function showLoginFormBox() {
  const fLogin = document.getElementById('loginForm');
  const fForgot = document.getElementById('forgotPasswordBox');
  const fReset = document.getElementById('resetPasswordBox');
  if (fLogin) fLogin.style.display = 'block';
  if (fForgot) fForgot.style.display = 'none';
  if (fReset) fReset.style.display = 'none';
  if (isResetPasswordRoutePath()) pushAppPath('/login', true);
}

function openForgotPasswordView() {
  const fLogin = document.getElementById('loginForm');
  const fForgot = document.getElementById('forgotPasswordBox');
  const fReset = document.getElementById('resetPasswordBox');
  const resBox = document.getElementById('forgotResultBox');
  if (fLogin) fLogin.style.display = 'none';
  if (fReset) fReset.style.display = 'none';
  if (fForgot) fForgot.style.display = 'block';
  if (resBox) { resBox.style.display = 'none'; resBox.innerHTML = ''; }
  const prefill = document.getElementById('loginUsernameInput')?.value.trim() || '';
  const inp = document.getElementById('forgotIdentifierInput');
  if (inp) {
    if (prefill && !inp.value) inp.value = prefill;
    setTimeout(() => inp.focus(), 40);
  }
}

async function submitForgotPasswordForm(e) {
  if (e) e.preventDefault();
  const ident = (document.getElementById('forgotIdentifierInput')?.value || '').trim();
  const btn = document.getElementById('btnForgotSubmit');
  const resBox = document.getElementById('forgotResultBox');
  if (!ident) return;
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Envoi en cours...'; }
  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: ident })
    });
    const data = await res.json();
    if (resBox) {
      const waPhone = String(data.support_phone || '237697696163').replace(/\D/g, '') || '237697696163';
      const waMsg = encodeURIComponent(`Bonjour, j'ai besoin d'un lien de réinitialisation de mot de passe pour mon compte GRUND MATERIALS (${ident}).`);
      resBox.style.display = 'block';
      resBox.innerHTML = `
        <div style="background:${data.email_sent ? '#ecfdf5' : '#eff6ff'}; border:1px solid ${data.email_sent ? '#a7f3d0' : '#bfdbfe'}; color:${data.email_sent ? '#065f46' : '#1e3a8a'}; border-radius:10px; padding:12px; font-size:12.5px; line-height:1.5;">
          <div><strong>${data.email_sent ? '✓ E-mail envoyé !' : '✓ Demande enregistrée'}</strong></div>
          <div style="margin-top:4px;">${escapeDialogHtml(data.message || '')}</div>
          ${!data.email_sent ? `
            <a href="https://wa.me/${waPhone}?text=${waMsg}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm" style="margin-top:10px; display:inline-flex; align-items:center; gap:6px;">
              <i class="fa-brands fa-whatsapp"></i> Contacter l'administrateur sur WhatsApp
            </a>
          ` : ''}
        </div>
      `;
    }
  } catch (_) {
    if (resBox) {
      resBox.style.display = 'block';
      resBox.innerHTML = `<div class="auth-login-error" style="display:flex;"><i class="fa-solid fa-circle-exclamation"></i><span>Erreur réseau. Veuillez réessayer.</span></div>`;
    }
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Demander un lien de réinitialisation'; }
  }
}

async function initResetPasswordViewFromUrl() {
  const params = new URLSearchParams(window.location.search || '');
  activeResetPasswordToken = (params.get('token') || '').trim();
  document.body.classList.add('auth-locked');
  document.body.classList.remove('show-public-landing');
  const fLogin = document.getElementById('loginForm');
  const fForgot = document.getElementById('forgotPasswordBox');
  const fReset = document.getElementById('resetPasswordBox');
  const formEl = document.getElementById('resetPasswordForm');
  const infoEl = document.getElementById('resetAccountInfo');
  const errEl = document.getElementById('resetErrorAlert');
  const errTxt = document.getElementById('resetErrorText');
  if (fLogin) fLogin.style.display = 'none';
  if (fForgot) fForgot.style.display = 'none';
  if (fReset) fReset.style.display = 'block';
  if (formEl) formEl.style.display = 'none';
  if (errEl) errEl.style.display = 'none';

  if (!activeResetPasswordToken) {
    if (infoEl) infoEl.innerText = '';
    if (errTxt) errTxt.innerText = 'Jeton de réinitialisation manquant dans le lien.';
    if (errEl) errEl.style.display = 'flex';
    return;
  }

  try {
    const res = await fetch('/api/auth/reset-password/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: activeResetPasswordToken })
    });
    const data = await res.json();
    if (res.ok && data.success && data.user) {
      if (infoEl) {
        infoEl.innerHTML = `Compte : <strong>${escapeDialogHtml(data.user.name)}</strong> (<code>${escapeDialogHtml(data.user.username)}</code>) — choisissez votre nouveau mot de passe fort.`;
      }
      if (formEl) formEl.style.display = 'block';
      setTimeout(() => document.getElementById('resetNewPassInput')?.focus(), 50);
    } else {
      if (infoEl) infoEl.innerText = '';
      if (errTxt) errTxt.innerText = data.message || 'Ce lien est invalide ou a expiré.';
      if (errEl) errEl.style.display = 'flex';
    }
  } catch (_) {
    if (errTxt) errTxt.innerText = 'Impossible de vérifier le lien. Vérifiez votre connexion.';
    if (errEl) errEl.style.display = 'flex';
  }
}

async function submitResetPasswordForm(e) {
  if (e) e.preventDefault();
  const p1 = (document.getElementById('resetNewPassInput')?.value || '').trim();
  const p2 = (document.getElementById('resetConfirmPassInput')?.value || '').trim();
  const errEl = document.getElementById('resetErrorAlert');
  const errTxt = document.getElementById('resetErrorText');
  const btn = document.getElementById('btnResetPassSubmit');

  const pol = evaluateStrongPasswordClient(p1);
  if (!pol.valid) {
    if (errTxt) errTxt.innerText = pol.message;
    if (errEl) errEl.style.display = 'flex';
    return;
  }
  if (p1 !== p2) {
    if (errTxt) errTxt.innerText = 'Les deux mots de passe ne correspondent pas.';
    if (errEl) errEl.style.display = 'flex';
    return;
  }
  if (errEl) errEl.style.display = 'none';
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Validation...'; }

  try {
    const res = await fetch('/api/auth/reset-password/complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: activeResetPasswordToken, new_password: p1 })
    });
    const data = await res.json();
    if (res.ok && data.success && data.user) {
      try { localStorage.setItem('gm_has_session', '1'); } catch (_) {}
      currentUser = data.user;
      realUser = data.realUser || data.user;
      isImpersonating = false;
      canSwitchProfile = Boolean(data.canSwitchProfile);
      activeResetPasswordToken = '';
      pushAppPath('/', true);
      showLoginFormBox();
      document.body.classList.remove('auth-locked', 'show-public-landing');
      updateImpersonationBanner();
      await loadCompany();
      await loadUsers();
      await loadInitialData();
      showAppToast('Mot de passe activé', data.message || 'Vous êtes connecté avec votre nouveau mot de passe fort !', 'success', 4500);
    } else {
      if (errTxt) errTxt.innerText = data.message || 'Impossible de réinitialiser le mot de passe.';
      if (errEl) errEl.style.display = 'flex';
    }
  } catch (_) {
    if (errTxt) errTxt.innerText = 'Erreur réseau. Veuillez réessayer.';
    if (errEl) errEl.style.display = 'flex';
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check-circle"></i> Enregistrer et me connecter'; }
  }
}

function openForcePasswordChangeModal() {
  const modal = document.getElementById('modalForcePasswordChange');
  if (!modal) return;
  const cur = document.getElementById('forceCurPassInput');
  const p1 = document.getElementById('forceNewPassInput');
  const p2 = document.getElementById('forceConfirmPassInput');
  const meter = document.getElementById('forcePassMeter');
  if (cur) cur.value = '';
  if (p1) p1.value = '';
  if (p2) p2.value = '';
  if (meter) meter.innerHTML = '';
  modal.style.display = 'flex';
  setTimeout(() => cur && cur.focus(), 60);
}

async function submitForcePasswordChange(e) {
  if (e) e.preventDefault();
  const cur = document.getElementById('forceCurPassInput')?.value || '';
  const p1 = (document.getElementById('forceNewPassInput')?.value || '').trim();
  const p2 = (document.getElementById('forceConfirmPassInput')?.value || '').trim();
  const btn = document.getElementById('btnForceChangePassSubmit');
  const pol = evaluateStrongPasswordClient(p1);
  if (!pol.valid) {
    showAppToast('Mot de passe trop faible', pol.message, 'warning', 4500);
    return;
  }
  if (p1 !== p2) {
    showAppToast('Confirmation incorrecte', 'Les deux mots de passe ne correspondent pas.', 'warning');
    return;
  }
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Enregistrement...'; }
  try {
    const res = await api('/api/auth/change-password', 'POST', { current_password: cur, new_password: p1 });
    if (res.success && res.user) {
      currentUser = { ...currentUser, ...res.user, must_change_password: false };
      if (realUser && realUser.id === currentUser.id) realUser = { ...realUser, ...res.user, must_change_password: false };
      const modal = document.getElementById('modalForcePasswordChange');
      if (modal) modal.style.display = 'none';
      showAppToast('Mot de passe sécurisé', res.message || 'Votre nouveau mot de passe personnel est actif.', 'success', 4500);
    } else {
      showAppToast('Erreur', res.message || 'Impossible de modifier le mot de passe.', 'error', 4500);
    }
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check-circle"></i> Activer mon mot de passe sécurisé'; }
  }
}

function hydratePublicLandingInfo(comp) {
  const yr = document.getElementById('landingYear');
  if (yr) yr.innerText = String(new Date().getFullYear());
  if (!comp) {
    setLandingLanguage(getInitialLandingLanguage());
    return;
  }
  const nameEl = document.getElementById('landingCompanyName');
  if (nameEl && comp.name) nameEl.innerText = comp.name;
  const site = (comp.physical_site || comp.address || '').trim();
  if (site && !site.toLowerCase().includes('bonaberi')) {
    cachedLandingCustomSite = site;
  }
  const emailRow = document.getElementById('landingEmailRow');
  const emailEl = document.getElementById('landingEmailText');
  if (emailRow && emailEl && comp.email && String(comp.email).trim()) {
    emailEl.innerHTML = `<a href="mailto:${escapeHtmlAttr(comp.email.trim())}">${escapeDialogHtml(comp.email.trim())}</a>`;
    emailRow.style.display = 'flex';
  }
  setLandingLanguage(getInitialLandingLanguage());
}

function syncLandingAuthButtonLabel() {
  const dict = LANDING_I18N[activeLandingLang] || LANDING_I18N.fr;
  const isLogged = Boolean(currentUser);
  const topBtnSpan = document.querySelector('.gm-landing-login-btn [data-landing-i18n="nav_login"]');
  if (topBtnSpan) {
    topBtnSpan.textContent = isLogged ? (activeLandingLang === 'en' ? 'My Workspace' : 'Mon espace') : dict.nav_login;
  }
  const footSpan = document.querySelector('.gm-landing-footer-login [data-landing-i18n="footer_login"]');
  if (footSpan) {
    footSpan.textContent = isLogged ? (activeLandingLang === 'en' ? 'Back to Workspace' : 'Revenir à mon espace') : dict.footer_login;
  }
}

function openPublicHomeKeepingSession(pushUrl = true) {
  closeMobileSidebar();
  setLandingLanguage(getInitialLandingLanguage());
  syncLandingAuthButtonLabel();
  document.body.classList.add('auth-locked', 'show-public-landing');
  if (pushUrl) pushAppPath('/');
  const screen = document.getElementById('publicLandingScreen');
  if (screen) screen.scrollTo(0, 0);
}

function showPublicLandingScreen(pushUrl = true) {
  setLandingLanguage(getInitialLandingLanguage());
  currentUser = null;
  realUser = null;
  isImpersonating = false;
  canSwitchProfile = false;
  activePreviewRole = null;
  try { sessionStorage.removeItem('gm_admin_preview_role'); } catch (_) {}
  usersList = [];
  syncLandingAuthButtonLabel();
  document.body.classList.add('auth-locked', 'show-public-landing');
  updateImpersonationBanner();
  if (typeof closeSpotlightTour === 'function') closeSpotlightTour(false);
  if (typeof closeInteractiveHelpCenter === 'function') closeInteractiveHelpCenter();
  const welcomeModal = document.getElementById('modalGuideWelcome');
  if (welcomeModal) welcomeModal.style.display = 'none';
  const curPath = String(window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  if (pushUrl && curPath !== '/' && curPath !== '/collection' && curPath !== '/contact') {
    pushAppPath('/');
  }
  if (curPath === '/collection') {
    setTimeout(() => scrollToLandingSection('gm-landing-collection', false), 60);
  } else if (curPath === '/contact') {
    setTimeout(() => scrollToLandingSection('gm-landing-contact', false), 60);
  } else {
    const screen = document.getElementById('publicLandingScreen');
    if (screen) screen.scrollTo(0, 0);
  }
}

function openLoginFromLanding() {
  if (currentUser) {
    document.body.classList.remove('auth-locked', 'show-public-landing');
    handleAppRouting();
    return;
  }
  document.body.classList.remove('show-public-landing');
  pushAppPath('/login');
  showLoginScreen();
}

async function bootstrapSession() {
  try {
    applyAppEnvironmentStamp(document.body?.dataset?.appEnv || '');
    // Si le lien est une page /reset-password?token=..., afficher directement le formulaire de réinitialisation
    if (isResetPasswordRoutePath()) {
      await initResetPasswordViewFromUrl();
      return;
    }
    // Éviter le flash de l'écran de connexion pour les visiteurs publics non connectés
    if (!shouldPreferDirectLoginScreen() && localStorage.getItem('gm_has_session') !== '1') {
      document.body.classList.add('show-public-landing');
    }
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    const data = await res.json();

    if (data && data.company) {
      hydratePublicLandingInfo(data.company);
      const loginTitle = document.getElementById('loginCompanyName');
      const loginSlogan = document.getElementById('loginCompanySlogan');
      if (loginTitle && data.company.name) loginTitle.innerText = data.company.name;
      if (loginSlogan && data.company.slogan) loginSlogan.innerText = data.company.slogan;
      document.title = `${data.company.name || 'GRUND MATERIALS'} — Carreaux Twyford & Tôles`;
    }

    appEnvironment = (data && data.environment) ? data.environment : 'production';
    applyAppEnvironmentStamp(appEnvironment);
    const envBadge = document.getElementById('loginEnvBadge');
    if (envBadge) {
      envBadge.style.display = appEnvironment === 'test' ? 'inline-flex' : 'none';
    }

    if (data && data.authenticated && data.user) {
      try { localStorage.setItem('gm_has_session', '1'); } catch (_) {}
      currentUser = data.user;
      realUser = data.realUser || data.user;
      isImpersonating = Boolean(data.isImpersonating);
      canSwitchProfile = Boolean(data.canSwitchProfile);
      restoreSavedRolePreview();
      document.body.classList.remove('auth-locked', 'show-public-landing');
      updateImpersonationBanner();
      await loadCompany();
      await loadUsers();
      await loadInitialData();
      if (realUser && realUser.must_change_password && !isImpersonating) {
        openForcePasswordChangeModal();
      } else if (typeof initInteractiveGuideForCurrentUser === 'function') {
        initInteractiveGuideForCurrentUser();
      }
      return;
    }
  } catch (err) {
    console.error('Bootstrap session error:', err);
  }

  // Non authentifié : afficher la vitrine publique (sauf sur app.grundmaterials.com ou #login)
  try { localStorage.removeItem('gm_has_session'); } catch (_) {}
  if (shouldPreferDirectLoginScreen()) {
    showLoginScreen();
  } else {
    showPublicLandingScreen();
  }
}

function showLoginScreen(errorMsg = '') {
  currentUser = null;
  realUser = null;
  isImpersonating = false;
  canSwitchProfile = false;
  activePreviewRole = null;
  try { sessionStorage.removeItem('gm_admin_preview_role'); } catch (_) {}
  usersList = [];
  document.body.classList.add('auth-locked');
  document.body.classList.remove('show-public-landing');
  if (!isResetPasswordRoutePath() && typeof showLoginFormBox === 'function') showLoginFormBox();
  updateImpersonationBanner();
  if (typeof closeSpotlightTour === 'function') closeSpotlightTour(false);
  if (typeof closeInteractiveHelpCenter === 'function') closeInteractiveHelpCenter();
  const welcomeModal = document.getElementById('modalGuideWelcome');
  if (welcomeModal) welcomeModal.style.display = 'none';

  const errBox = document.getElementById('loginErrorAlert');
  const errTxt = document.getElementById('loginErrorText');
  if (errBox && errTxt) {
    if (errorMsg) {
      errTxt.innerText = errorMsg;
      errBox.style.display = 'flex';
    } else {
      errBox.style.display = 'none';
    }
  }
  const userInput = document.getElementById('loginUsernameInput');
  if (userInput) setTimeout(() => userInput.focus(), 50);
}

function toggleLoginPasswordVisibility() {
  const input = document.getElementById('loginPasswordInput');
  const icon = document.getElementById('loginEyeIcon');
  if (!input) return;
  const isPass = input.type === 'password';
  input.type = isPass ? 'text' : 'password';
  if (icon) icon.className = isPass ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
}

async function submitLoginForm(e) {
  if (e) e.preventDefault();
  const username = (document.getElementById('loginUsernameInput')?.value || '').trim();
  const password = document.getElementById('loginPasswordInput')?.value || '';
  const errBox = document.getElementById('loginErrorAlert');
  const errTxt = document.getElementById('loginErrorText');
  const btn = document.getElementById('btnLoginSubmit');

  if (!username || !password) {
    if (errBox && errTxt) {
      errTxt.innerText = "Veuillez saisir votre identifiant et votre mot de passe.";
      errBox.style.display = 'flex';
    }
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connexion en cours...';
  }
  if (errBox) errBox.style.display = 'none';

  const rememberMe = document.getElementById('loginRememberMeCheckbox')?.checked !== false;
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, remember_me: rememberMe })
    });
    const data = await res.json();

    if (res.ok && data.success && data.user) {
      try { localStorage.setItem('gm_has_session', '1'); } catch (_) {}
      currentUser = data.user;
      realUser = data.realUser || data.user;
      isImpersonating = Boolean(data.isImpersonating);
      canSwitchProfile = Boolean(data.canSwitchProfile);
      activePreviewRole = null;
      try { sessionStorage.removeItem('gm_admin_preview_role'); } catch (_) {}
      // Réinitialiser sur une URL propre à la connexion afin d'ouvrir directement la page d'accueil du profil
      const postLoginPath = (window.location.pathname === '/login' || window.location.pathname === '/connexion' || window.location.pathname === '/collection' || window.location.pathname === '/contact' || window.location.pathname === '/reset-password')
        ? '/'
        : (window.location.pathname || '/');
      pushAppPath(postLoginPath, true);
      document.getElementById('loginPasswordInput').value = '';
      document.body.classList.remove('auth-locked', 'show-public-landing');
      updateImpersonationBanner();
      await loadCompany();
      await loadUsers();
      await loadInitialData();
      showAppToast("Connexion réussie", `Bienvenue ${currentUser.name} !`, "success", 3500);
      if (data.must_change_password || currentUser.must_change_password) {
        openForcePasswordChangeModal();
      } else if (typeof initInteractiveGuideForCurrentUser === 'function') {
        initInteractiveGuideForCurrentUser();
      }
    } else {
      if (errBox && errTxt) {
        errTxt.innerText = data.message || "Identifiant ou mot de passe incorrect.";
        errBox.style.display = 'flex';
      }
    }
  } catch (err) {
    if (errBox && errTxt) {
      errTxt.innerText = "Impossible de joindre le serveur. Vérifiez votre connexion.";
      errBox.style.display = 'flex';
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Se connecter';
    }
  }
}

async function logoutCurrentUser() {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch (_e) {}
  const popover = document.getElementById('profileDropdownPopover');
  if (popover) popover.style.display = 'none';
  localStorage.removeItem('bati_user_id');
  try { localStorage.removeItem('gm_has_session'); } catch (_) {}
  if (shouldPreferDirectLoginScreen()) {
    showLoginScreen();
  } else {
    showPublicLandingScreen();
  }
}

const ROLE_PREVIEW_OPTIONS = [
  { role: '', label: 'Vue Globale (Super Admin)', sub: 'Accès complet, administration & gouvernance', icon: 'fa-shield-halved', color: '#dc2626' },
  { role: 'partenaire', label: 'Vue Actionnaire / Partenaire', sub: 'Finances, Actionnariat, Audit & Gestion équipe', icon: 'fa-crown', color: '#7c3aed' },
  { role: 'directeur', label: 'Vue Directeur Boutique', sub: 'Tableau de bord, Stock, Devis, Clients & Société', icon: 'fa-briefcase', color: '#1d4ed8' },
  { role: 'employe', label: 'Vue Employé(e) Boutique', sub: 'Caisse, Vente, Commandes, Stock & Clients', icon: 'fa-cart-shopping', color: '#0284c7' },
  { role: 'commercial', label: 'Vue Commercial / Apporteur', sub: 'Espace personnel, Code promo & Commissions', icon: 'fa-handshake', color: '#059669' }
];

function restoreSavedRolePreview() {
  activePreviewRole = null;
  if (!isRealPlatformAdmin()) {
    try { sessionStorage.removeItem('gm_admin_preview_role'); } catch (_) {}
    return;
  }
  try {
    const saved = sessionStorage.getItem('gm_admin_preview_role') || '';
    if (['partenaire', 'directeur', 'employe', 'commercial'].includes(saved)) {
      activePreviewRole = saved;
    }
  } catch (_) {}
}

function updateImpersonationBanner() {
  const banner = document.getElementById('impersonationBanner');
  const textEl = document.getElementById('impersonationBannerText');
  const quickSel = document.getElementById('previewRoleQuickSelect');
  if (!banner) return;

  if (isPreviewingRole() && currentUser) {
    const meta = getRoleDisplayMeta(activePreviewRole);
    if (textEl) {
      textEl.innerHTML = `<strong>Mode Aperçu de Vue :</strong> <span class="status-pill ${meta.badgeClass}" style="margin:0 4px;">Vue ${meta.label}</span> — Connecté avec votre compte <strong>${currentUser.name}</strong> (rôle Super Admin maintenu).`;
    }
    if (quickSel) quickSel.value = activePreviewRole;
    banner.style.display = 'flex';
  } else if (isImpersonating && currentUser && realUser) {
    const meta = getRoleDisplayMeta(currentUser.role);
    if (textEl) {
      textEl.innerHTML = `<strong>Mode Aperçu Super Admin :</strong> vous naviguez actuellement en tant que <strong>${currentUser.name}</strong> (${meta.label}).`;
    }
    if (quickSel) quickSel.value = '';
    banner.style.display = 'flex';
  } else {
    if (quickSel) quickSel.value = '';
    banner.style.display = 'none';
  }
}

async function setRolePreview(targetRole) {
  if (!isRealPlatformAdmin()) {
    showAppToast("Accès réservé", "Seul l'Administrateur de Plateforme peut prévisualiser les vues par rôle.", "error", 3500);
    return;
  }

  const normalized = ['partenaire', 'directeur', 'employe', 'commercial'].includes(targetRole) ? targetRole : null;
  activePreviewRole = normalized;
  try {
    if (normalized) {
      sessionStorage.setItem('gm_admin_preview_role', normalized);
    } else {
      sessionStorage.removeItem('gm_admin_preview_role');
    }
  } catch (_) {}

  // Si une ancienne impersonation serveur existait, la nettoyer proprement pour rester sur son propre compte Super Admin
  if (isImpersonating && realUser) {
    const res = await api('/api/auth/impersonate', 'POST', { target_user_id: realUser.id });
    if (res.success && res.user) {
      currentUser = res.user;
      realUser = res.realUser || realUser;
      isImpersonating = false;
    }
  }

  stockAlertDismissed = false;
  updateImpersonationBanner();
  updateUserSelectDropdowns();
  applyRolePermissions();

  const meta = getRoleDisplayMeta(normalized || 'super_admin');
  showAppToast(
    normalized ? `Vue ${meta.label}` : 'Vue Globale rétablie',
    normalized
      ? `Vous visualisez l'application comme un profil « ${meta.label} ». Votre compte et rôle Super Admin restent actifs.`
      : 'Vous êtes revenu sur votre Vue Globale complète (Administrateur Plateforme).',
    'info',
    4000
  );

  // Adapter ou rafraîchir l'onglet actif selon la vue choisie et la matrice de permissions
  const activePane = document.querySelector('.tab-pane.active');
  const activeTabId = activePane ? activePane.id : '';
  const effRole = getEffectiveViewRole();

  if (!canAccessTab(activeTabId)) {
    const fallbackTab = effRole === 'commercial' ? 'tab-commerciaux' : (canAccessTab('tab-caisse') ? 'tab-caisse' : 'tab-stock');
    switchTab(fallbackTab);
  } else {
    if (activeTabId === 'tab-actionnariat') loadActionnariatTab();
    if (activeTabId === 'tab-entrees') loadEntreesTab();
    if (activeTabId === 'tab-depenses') loadExpensesTab();
    if (activeTabId === 'tab-comptabilite') loadAccounting();
    if (activeTabId === 'tab-settings') renderSettingsHub();
    if (activeTabId === 'tab-settings-users') renderUsersManagementSection();
    if (activeTabId === 'tab-settings-permissions') renderPermissionsMatrixPage();
    if (activeTabId === 'tab-commerciaux') loadCommerciaux();
    if (activeTabId === 'tab-partners') { renderClientsTable(clientsList); }
    if (activeTabId === 'tab-suppliers') { renderSuppliersTable(suppliersList); }
  }
}

async function stopRolePreview() {
  await setRolePreview('');
}

async function stopImpersonation() {
  await stopRolePreview();
}

// API Helper (Session sécurisée via Cookie HttpOnly signé)
async function api(endpoint, method = 'GET', data = null) {
  const headers = { 'Content-Type': 'application/json' };
  const opt = { method, headers, credentials: 'same-origin' };
  if (data && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    opt.body = JSON.stringify(data);
  }

  try {
    const res = await fetch(endpoint, opt);
    const json = await res.json();
    if (res.status === 401 && json && json.code === 'AUTH_REQUIRED') {
      showLoginScreen("Votre session a expiré. Veuillez vous reconnecter.");
    }
    return json;
  } catch (err) {
    console.error(`API Error on ${endpoint}:`, err);
    return { success: false, message: "Erreur réseau ou serveur indisponible" };
  }
}

// ====================================================================
// SYSTÈME DE TOASTS IN-APP (REMPLACEMENT DES ALERTS DU NAVIGATEUR)
// ====================================================================
function showAppToast(title, message, type = 'success', duration = 4000) {
  const container = document.getElementById('appToastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `app-toast ${type}`;

  const iconMap = {
    success: 'fa-circle-check',
    error: 'fa-circle-xmark',
    warning: 'fa-triangle-exclamation',
    info: 'fa-circle-info'
  };
  const icon = iconMap[type] || 'fa-bell';

  toast.innerHTML = `
    <i class="fa-solid ${icon} toast-icon"></i>
    <div class="toast-content">
      <div class="toast-title">${title}</div>
      <div class="toast-message">${message}</div>
    </div>
    <button class="toast-close" onclick="this.parentElement.remove()">&times;</button>
  `;

  container.appendChild(toast);

  if (duration > 0) {
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100%)';
      setTimeout(() => toast.remove(), 350);
    }, duration);
  }
}

// ====================================================================
// MODALES UNIVERSELLES IN-APP (THÈME LANGUAGEFLOW — 0 POPUP NAVIGATEUR)
// ====================================================================
function escapeDialogHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function openAppConfirmDialog({
  title = 'Confirmation',
  message = '',
  confirmText = 'Confirmer',
  cancelText = 'Annuler',
  variant = 'primary',
  icon = null
} = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById('modalAppUniversalDialog');
    if (!modal) return resolve(false);

    const headerEl = document.getElementById('appDialogHeader');
    const titleEl = document.getElementById('appDialogTitle');
    const msgEl = document.getElementById('appDialogMessage');
    const fieldsEl = document.getElementById('appDialogFieldsContainer');
    const errEl = document.getElementById('appDialogError');
    const cancelBtn = document.getElementById('appDialogCancelBtn');
    const confirmBtn = document.getElementById('appDialogConfirmBtn');
    const closeBtn = document.getElementById('appDialogCloseBtn');

    const variantMap = {
      danger: {
        btnClass: 'btn btn-danger',
        icon: icon || 'fa-triangle-exclamation',
        iconColor: '#dc2626',
        headerBg: 'linear-gradient(90deg, #fef2f2 0%, #fff1f2 100%)',
        headerBorder: '#fecaca'
      },
      warning: {
        btnClass: 'btn btn-warning',
        icon: icon || 'fa-circle-exclamation',
        iconColor: '#d97706',
        headerBg: 'linear-gradient(90deg, #fffbeb 0%, #fef3c7 100%)',
        headerBorder: '#fde68a'
      },
      success: {
        btnClass: 'btn btn-success',
        icon: icon || 'fa-circle-check',
        iconColor: '#16a34a',
        headerBg: 'linear-gradient(90deg, #f0fdf4 0%, #dcfce7 100%)',
        headerBorder: '#bbf7d0'
      },
      primary: {
        btnClass: 'btn btn-primary',
        icon: icon || 'fa-circle-question',
        iconColor: '#2563eb',
        headerBg: 'linear-gradient(90deg, #eff6ff 0%, #eef2ff 100%)',
        headerBorder: '#dbeafe'
      }
    };
    const cfg = variantMap[variant] || variantMap.primary;

    if (headerEl) {
      headerEl.style.background = cfg.headerBg;
      headerEl.style.borderBottom = `1px solid ${cfg.headerBorder}`;
    }
    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid ${cfg.icon}" style="color:${cfg.iconColor};"></i> <span>${escapeDialogHtml(title)}</span>`;
    }
    if (msgEl) {
      msgEl.style.display = message ? 'block' : 'none';
      msgEl.textContent = message || '';
    }
    if (fieldsEl) {
      fieldsEl.innerHTML = '';
      fieldsEl.style.display = 'none';
    }
    if (errEl) {
      errEl.style.display = 'none';
      errEl.textContent = '';
    }
    if (cancelBtn) {
      cancelBtn.textContent = cancelText;
      cancelBtn.style.display = cancelText ? 'inline-flex' : 'none';
    }
    if (confirmBtn) {
      confirmBtn.className = cfg.btnClass;
      confirmBtn.innerHTML = `<i class="fa-solid fa-check"></i> ${escapeDialogHtml(confirmText)}`;
    }

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      modal.style.display = 'none';
      document.removeEventListener('keydown', onKeyDown);
      modal.onclick = null;
      if (cancelBtn) cancelBtn.onclick = null;
      if (closeBtn) closeBtn.onclick = null;
      if (confirmBtn) confirmBtn.onclick = null;
      resolve(val);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Enter' && document.activeElement !== cancelBtn) {
        e.preventDefault();
        finish(true);
      }
    };

    if (cancelBtn) cancelBtn.onclick = () => finish(false);
    if (closeBtn) closeBtn.onclick = () => finish(false);
    if (confirmBtn) confirmBtn.onclick = () => finish(true);
    modal.onclick = (e) => { if (e.target === modal) finish(false); };
    document.addEventListener('keydown', onKeyDown);

    modal.style.display = 'flex';
    setTimeout(() => { if (confirmBtn) confirmBtn.focus(); }, 40);
  });
}

function openAppFormDialog({
  title = 'Saisie',
  message = '',
  fields = [],
  confirmText = 'Enregistrer',
  cancelText = 'Annuler',
  variant = 'primary',
  icon = 'fa-pen-to-square',
  validate = null
} = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById('modalAppUniversalDialog');
    if (!modal) return resolve(null);

    const headerEl = document.getElementById('appDialogHeader');
    const titleEl = document.getElementById('appDialogTitle');
    const msgEl = document.getElementById('appDialogMessage');
    const fieldsEl = document.getElementById('appDialogFieldsContainer');
    const errEl = document.getElementById('appDialogError');
    const cancelBtn = document.getElementById('appDialogCancelBtn');
    const confirmBtn = document.getElementById('appDialogConfirmBtn');
    const closeBtn = document.getElementById('appDialogCloseBtn');

    const variantBtnMap = {
      danger: 'btn btn-danger',
      warning: 'btn btn-warning',
      success: 'btn btn-success',
      primary: 'btn btn-primary'
    };

    if (headerEl) {
      headerEl.style.background = 'linear-gradient(90deg, #eff6ff 0%, #eef2ff 100%)';
      headerEl.style.borderBottom = '1px solid #dbeafe';
    }
    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid ${icon}" style="color:#2563eb;"></i> <span>${escapeDialogHtml(title)}</span>`;
    }
    if (msgEl) {
      msgEl.style.display = message ? 'block' : 'none';
      msgEl.textContent = message || '';
    }
    if (errEl) {
      errEl.style.display = 'none';
      errEl.textContent = '';
    }

    if (fieldsEl) {
      fieldsEl.style.display = 'flex';
      fieldsEl.innerHTML = fields.map((f, idx) => {
        const inputId = `appDialogField_${idx}_${f.name}`;
        const fType = f.type || 'text';
        const val = escapeDialogHtml(f.value != null ? f.value : '');
        const ph = escapeDialogHtml(f.placeholder || '');
        const reqMark = f.required ? ' <span class="text-danger">*</span>' : '';
        const minAttr = f.min !== undefined ? ` min="${f.min}"` : '';
        const maxAttr = f.max !== undefined ? ` max="${f.max}"` : '';
        const stepAttr = f.step !== undefined ? ` step="${f.step}"` : '';
        const autoComplete = fType === 'password' ? ' autocomplete="new-password"' : '';
        let controlHtml = '';
        if (fType === 'password') {
          controlHtml = `
            <div class="app-dialog-password-wrap">
              <input type="password" id="${inputId}" data-field-name="${escapeDialogHtml(f.name)}" class="form-control" value="${val}" placeholder="${ph}"${autoComplete}>
              <button type="button" class="app-dialog-password-toggle" data-toggle-target="${inputId}" title="Afficher / Masquer">
                <i class="fa-solid fa-eye"></i>
              </button>
            </div>
          `;
        } else {
          controlHtml = `<input type="${escapeDialogHtml(fType)}" id="${inputId}" data-field-name="${escapeDialogHtml(f.name)}" class="form-control" value="${val}" placeholder="${ph}"${minAttr}${maxAttr}${stepAttr}>`;
        }
        const hintHtml = f.hint ? `<small style="color:#64748b; font-size:11px; display:block; margin-top:4px;">${escapeDialogHtml(f.hint)}</small>` : '';
        return `
          <div>
            <label class="form-label" for="${inputId}" style="margin-bottom:5px;">${escapeDialogHtml(f.label || f.name)}${reqMark}</label>
            ${controlHtml}
            ${hintHtml}
          </div>
        `;
      }).join('');

      fieldsEl.querySelectorAll('.app-dialog-password-toggle').forEach((btn) => {
        btn.onclick = () => {
          const targetId = btn.getAttribute('data-toggle-target');
          const inp = document.getElementById(targetId);
          if (!inp) return;
          const isPwd = inp.type === 'password';
          inp.type = isPwd ? 'text' : 'password';
          btn.innerHTML = isPwd ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
        };
      });
    }

    if (cancelBtn) {
      cancelBtn.textContent = cancelText;
      cancelBtn.style.display = 'inline-flex';
    }
    if (confirmBtn) {
      confirmBtn.className = variantBtnMap[variant] || 'btn btn-primary';
      confirmBtn.innerHTML = `<i class="fa-solid fa-floppy-disk"></i> ${escapeDialogHtml(confirmText)}`;
    }

    const showErr = (msg) => {
      if (!errEl) return;
      errEl.textContent = msg;
      errEl.style.display = 'block';
    };

    const collectAndValidate = () => {
      const values = {};
      fields.forEach((f, idx) => {
        const inp = document.getElementById(`appDialogField_${idx}_${f.name}`);
        values[f.name] = inp ? inp.value : '';
      });
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        const raw = String(values[f.name] ?? '').trim();
        if (f.required && !raw) {
          showErr(`Veuillez renseigner le champ « ${f.label || f.name} ».`);
          const inp = document.getElementById(`appDialogField_${i}_${f.name}`);
          if (inp) inp.focus();
          return null;
        }
      }
      if (typeof validate === 'function') {
        const customErr = validate(values);
        if (customErr) {
          showErr(customErr);
          return null;
        }
      }
      return values;
    };

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      modal.style.display = 'none';
      document.removeEventListener('keydown', onKeyDown);
      modal.onclick = null;
      if (cancelBtn) cancelBtn.onclick = null;
      if (closeBtn) closeBtn.onclick = null;
      if (confirmBtn) confirmBtn.onclick = null;
      resolve(val);
    };

    const trySubmit = () => {
      const values = collectAndValidate();
      if (values !== null) finish(values);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(null);
      } else if (e.key === 'Enter' && document.activeElement !== cancelBtn) {
        e.preventDefault();
        trySubmit();
      }
    };

    if (cancelBtn) cancelBtn.onclick = () => finish(null);
    if (closeBtn) closeBtn.onclick = () => finish(null);
    if (confirmBtn) confirmBtn.onclick = () => trySubmit();
    modal.onclick = (e) => { if (e.target === modal) finish(null); };
    document.addEventListener('keydown', onKeyDown);

    modal.style.display = 'flex';
    setTimeout(() => {
      const firstInput = fieldsEl ? fieldsEl.querySelector('input') : null;
      if (firstInput) {
        firstInput.focus();
        if (firstInput.type === 'text' || firstInput.type === 'number') {
          try { firstInput.select(); } catch (_) {}
        }
      }
    }, 50);
  });
}

window.openAppConfirmDialog = openAppConfirmDialog;
window.openAppFormDialog = openAppFormDialog;

// ====================================================================
// SYSTÈME DE BROUILLONS AUTOMATIQUES (AUTO-SAVE & REPRISE À ZÉRO)
// Sauvegarde locale par utilisateur — sans jamais stocker de mot de passe
// ====================================================================
const FormDraftManager = (() => {
  const configs = new Map();
  const timers = new Map();
  const listenersBound = new Set();

  function getStorageKey(draftKey) {
    const uid = (typeof currentUser !== 'undefined' && currentUser && currentUser.id) ? currentUser.id : 'anon';
    return `gm_draft_${uid}_${draftKey}`;
  }

  function readFieldValues(cfg) {
    const values = {};
    cfg.fields.forEach((f) => {
      if (f.type === 'checkboxGroup') {
        const boxes = document.querySelectorAll(f.selector);
        values[f.key] = Array.from(boxes).filter(b => b.checked).map(b => b.value);
      } else if (f.type === 'radioGroup') {
        const checked = document.querySelector(`${f.selector}:checked`);
        values[f.key] = checked ? checked.value : '';
      } else {
        const el = document.getElementById(f.id);
        if (el) values[f.key || f.id] = el.value;
      }
    });
    return values;
  }

  function hasMeaningfulData(cfg, values) {
    return cfg.fields.some((f) => {
      if (!f.meaningful) return false;
      const val = values[f.key || f.id];
      if (Array.isArray(val)) return val.length > 0;
      const str = String(val == null ? '' : val).trim();
      const def = String(f.defaultVal == null ? '' : f.defaultVal).trim();
      return str !== '' && str !== def;
    });
  }

  function getPreviewLabel(cfg, values) {
    for (let i = 0; i < cfg.fields.length; i++) {
      const f = cfg.fields[i];
      if (f.preview) {
        const v = String(values[f.key || f.id] || '').trim();
        if (v) return v.length > 42 ? v.slice(0, 42) + '…' : v;
      }
    }
    return '';
  }

  function getDraft(draftKey) {
    try {
      const raw = localStorage.getItem(getStorageKey(draftKey));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.values) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function saveNow(draftKey) {
    const cfg = configs.get(draftKey);
    if (!cfg) return;
    if (typeof cfg.isCreateMode === 'function' && !cfg.isCreateMode()) return;

    const values = readFieldValues(cfg);
    if (!hasMeaningfulData(cfg, values)) {
      clear(draftKey);
      return;
    }
    const payload = {
      savedAt: Date.now(),
      preview: getPreviewLabel(cfg, values),
      values
    };
    try {
      localStorage.setItem(getStorageKey(draftKey), JSON.stringify(payload));
    } catch (_) {}
  }

  function scheduleSave(draftKey) {
    if (timers.has(draftKey)) clearTimeout(timers.get(draftKey));
    timers.set(draftKey, setTimeout(() => {
      timers.delete(draftKey);
      saveNow(draftKey);
    }, 250));
  }

  function clear(draftKey) {
    if (timers.has(draftKey)) {
      clearTimeout(timers.get(draftKey));
      timers.delete(draftKey);
    }
    try {
      localStorage.removeItem(getStorageKey(draftKey));
    } catch (_) {}
    hideBanner(draftKey);
  }

  function hideBanner(draftKey) {
    const cfg = configs.get(draftKey);
    if (!cfg) return;
    const container = document.getElementById(cfg.containerId);
    if (!container) return;
    const existing = container.querySelector(`.draft-recovery-banner[data-draft-key="${draftKey}"]`);
    if (existing) existing.remove();
  }

  function applyDraftValues(cfg, values) {
    cfg.fields.forEach((f) => {
      const key = f.key || f.id;
      if (!(key in values)) return;
      const val = values[key];
      if (f.type === 'checkboxGroup') {
        const set = new Set(Array.isArray(val) ? val : []);
        document.querySelectorAll(f.selector).forEach((b) => {
          b.checked = set.has(b.value);
        });
      } else if (f.type === 'radioGroup') {
        document.querySelectorAll(f.selector).forEach((r) => {
          r.checked = (r.value === val);
        });
      } else {
        const el = document.getElementById(f.id);
        if (el) el.value = val == null ? '' : val;
      }
    });
    if (typeof cfg.onAfterRestore === 'function') {
      cfg.onAfterRestore(values);
    }
  }

  function formatDraftDate(ts) {
    try {
      const d = new Date(ts);
      const dd = d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
      const hh = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      return `le ${dd} à ${hh}`;
    } catch (_) {
      return 'récemment';
    }
  }

  function check(draftKey) {
    const cfg = configs.get(draftKey);
    if (!cfg) return;
    hideBanner(draftKey);

    if (typeof cfg.isCreateMode === 'function' && !cfg.isCreateMode()) return;

    const draft = getDraft(draftKey);
    if (!draft || !hasMeaningfulData(cfg, draft.values)) return;

    // Éviter d'afficher le bandeau si le formulaire contient déjà exactement ces valeurs (ex: re-rendu de la page utilisateurs)
    const currentVals = readFieldValues(cfg);
    if (hasMeaningfulData(cfg, currentVals)) return;

    const container = document.getElementById(cfg.containerId);
    if (!container) return;
    const target = cfg.bannerTargetSelector
      ? container.querySelector(cfg.bannerTargetSelector)
      : (container.querySelector('.modal-body') || container);
    if (!target) return;

    const banner = document.createElement('div');
    banner.className = 'draft-recovery-banner';
    banner.setAttribute('data-draft-key', draftKey);
    const previewTxt = draft.preview ? ` (« ${escapeDialogHtml(draft.preview)} »)` : '';
    const dateTxt = formatDraftDate(draft.savedAt);

    banner.innerHTML = `
      <div style="display:flex; align-items:center; gap:9px; flex:1 1 220px;">
        <i class="fa-solid fa-clock-rotate-left" style="color:#2563eb; font-size:16px; flex-shrink:0;"></i>
        <div>
          <div style="font-weight:800; color:#1e3a8a; font-size:12.5px;">Brouillon non enregistré trouvé${previewTxt}</div>
          <div style="font-size:11.5px; color:#475569;">Sauvegardé automatiquement ${dateTxt}. Voulez-vous continuer ?</div>
        </div>
      </div>
      <div class="draft-actions">
        <button type="button" class="btn btn-sm btn-primary" data-draft-action="restore" style="padding:5px 11px; font-size:11.5px;">
          <i class="fa-solid fa-play"></i> Continuer
        </button>
        <button type="button" class="btn btn-sm btn-warning" data-draft-action="discard" style="padding:5px 11px; font-size:11.5px;">
          <i class="fa-solid fa-rotate-left"></i> Reprendre à zéro
        </button>
      </div>
    `;

    banner.querySelector('[data-draft-action="restore"]').onclick = () => {
      applyDraftValues(cfg, draft.values);
      banner.remove();
      showAppToast("Brouillon restauré", "Vos informations en cours ont été récupérées.", "info", 3000);
    };
    banner.querySelector('[data-draft-action="discard"]').onclick = () => {
      clear(draftKey);
      if (typeof cfg.onResetFresh === 'function') cfg.onResetFresh();
      showAppToast("Formulaire réinitialisé", "Le brouillon a été effacé. Vous repartez à zéro.", "info", 2800);
    };

    if (cfg.insertAfterSelector) {
      const anchor = container.querySelector(cfg.insertAfterSelector);
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(banner, anchor.nextSibling);
        return;
      }
    }
    target.insertBefore(banner, target.firstChild);
  }

  function register(cfg) {
    configs.set(cfg.key, cfg);
    const container = document.getElementById(cfg.containerId);
    if (!container || listenersBound.has(cfg.key)) return;
    listenersBound.add(cfg.key);

    const onUserEdit = (e) => {
      if (e.target && e.target.closest('.draft-recovery-banner')) return;
      if (typeof cfg.isCreateMode === 'function' && !cfg.isCreateMode()) return;
      hideBanner(cfg.key);
      scheduleSave(cfg.key);
    };

    container.addEventListener('input', onUserEdit);
    container.addEventListener('change', onUserEdit);
  }

  return { register, check, clear, hideBanner, saveNow };
})();

function initFormDrafts() {
  // 1. Ajouter un Actionnaire / Partenaire (aucun mot de passe stocké)
  FormDraftManager.register({
    key: 'add_partner',
    containerId: 'modalAddPartner',
    isCreateMode: () => !(document.getElementById('editPartnerId')?.value || '').trim(),
    fields: [
      { id: 'addPartnerNameInput', meaningful: true, preview: true },
      { id: 'addPartnerRoleInput', defaultVal: 'Partenaire / Actionnaire' },
      { id: 'addPartnerPhoneInput', meaningful: true },
      { id: 'addPartnerEmailInput', meaningful: true },
      { id: 'addPartnerShareInput', meaningful: true, defaultVal: '0' },
      { id: 'addPartnerMotifInput', meaningful: true },
      { id: 'addPartnerAccountMode', defaultVal: 'none' },
      { id: 'addPartnerLinkedUserSelect' },
      { id: 'addPartnerAccUsernameInput', meaningful: true },
      { id: 'addPartnerInitAmountInput', meaningful: true },
      { id: 'addPartnerInitCompteSelect', defaultVal: 'banque_afriland' },
      { id: 'addPartnerInitRefInput', meaningful: true }
    ],
    onAfterRestore: () => {
      onPartnerAccountModeChange();
      updateAddPartnerInitEur();
      checkMatchingUsersForPartner();
    },
    onResetFresh: () => {
      openAddPartnerModal(null);
    }
  });

  // 2. Contribution / Dépense Directe / Remboursement Partenaire
  FormDraftManager.register({
    key: 'partner_expense',
    containerId: 'modalPartnerExpense',
    isCreateMode: () => true,
    fields: [
      { id: 'pePartnerSelect' },
      { id: 'peOperationTypeSelect', defaultVal: 'APPORT_CASH' },
      { id: 'peCompteSelect' },
      { id: 'peCategorySelect', defaultVal: 'LOYER_BOUTIQUE' },
      { id: 'peLibelleInput', meaningful: true, preview: true },
      { id: 'peMontantInput', meaningful: true },
      { id: 'peTiersInput', meaningful: true },
      { id: 'peRefPieceInput', meaningful: true },
      { id: 'peDateInput' },
      { id: 'peNotesInput', meaningful: true }
    ],
    onAfterRestore: () => {
      onPartnerOpTypeChanged();
      updatePartnerExpenseEurConversion();
    },
    onResetFresh: () => {
      openPartnerExpenseModal();
    }
  });

  // 3. Écriture Comptable (Dépense / Recette)
  FormDraftManager.register({
    key: 'accounting_entry',
    containerId: 'modalAccountingEntry',
    isCreateMode: () => true,
    fields: [
      { key: 'accType', type: 'radioGroup', selector: 'input[name="accTypeRadio"]' },
      { id: 'accCompteSelect' },
      { id: 'accCategorieSelect' },
      { id: 'accLibelleInput', meaningful: true, preview: true },
      { id: 'accMontantInput', meaningful: true },
      { id: 'accTiersInput', meaningful: true },
      { id: 'accRefPieceInput', meaningful: true },
      { id: 'accDateInput' },
      { id: 'accNotesInput', meaningful: true }
    ],
    onAfterRestore: (vals) => {
      onAccTypeChanged();
      if (vals.accCategorieSelect) {
        const sel = document.getElementById('accCategorieSelect');
        if (sel) sel.value = vals.accCategorieSelect;
      }
      updateAccEurConversion();
    },
    onResetFresh: () => {
      openNewAccountingEntryModal('SORTIE');
    }
  });

  // 4. Créer un compte Utilisateur (aucun mot de passe stocké)
  FormDraftManager.register({
    key: 'create_user',
    containerId: 'cardUsersFormBox',
    insertAfterSelector: '.card-header',
    isCreateMode: () => !(document.getElementById('editUserId')?.value || '').trim(),
    fields: [
      { id: 'newUserNameInput', meaningful: true, preview: true },
      { id: 'newUserUsernameInput', meaningful: true },
      { id: 'newUserEmailInput', meaningful: true },
      { id: 'newUserPhoneInput', meaningful: true },
      { id: 'newUserPinInput', meaningful: true },
      { id: 'newUserPartnerSelect' },
      { key: 'roles', type: 'checkboxGroup', selector: '#newUserRolesCheckboxes input[name="userRoleCheckbox"]' }
    ],
    onResetFresh: () => {
      cancelEditUser();
    }
  });

  // 5. Créer un nouvel Article / Produit
  FormDraftManager.register({
    key: 'new_product',
    containerId: 'modalNewProduct',
    isCreateMode: () => !editingProductId,
    fields: [
      { id: 'prodNameInput', meaningful: true, preview: true },
      { id: 'prodCodeInput' },
      { id: 'prodBarcodeInput' },
      { id: 'prodCategorySelect' },
      { id: 'prodUniteSelect' },
      { id: 'prodFormatInput', meaningful: true },
      { id: 'prodSurfaceM2Input' },
      { id: 'prodPiecesInput' },
      { id: 'prodBuyPriceInput', meaningful: true },
      { id: 'prodSellDetailTtcInput', meaningful: true },
      { id: 'prodSellGrosTtcInput', meaningful: true },
      { id: 'prodInitialStockInput', defaultVal: '0' },
      { id: 'prodMinStockInput', defaultVal: '10' },
      { id: 'prodNuanceInput', meaningful: true }
    ],
    onAfterRestore: () => {
      toggleProdTypeFields();
      calculateSellMargins();
      if (typeof syncProdDraftAutoState === 'function') syncProdDraftAutoState();
      if (typeof updateProductBarcodePreview === 'function') updateProductBarcodePreview();
      if (typeof checkProductDuplicateLive === 'function') checkProductDuplicateLive();
    },
    onResetFresh: () => {
      openNewProductModal(null);
    }
  });

  // 6. Nouveau Client Rapide
  FormDraftManager.register({
    key: 'quick_client',
    containerId: 'modalQuickClient',
    isCreateMode: () => true,
    fields: [
      { id: 'quickClientName', meaningful: true, preview: true },
      { id: 'quickClientPhone', meaningful: true },
      { id: 'quickClientEmail', meaningful: true },
      { id: 'quickClientCity', defaultVal: 'Douala' },
      { id: 'quickClientAddress', meaningful: true },
      { id: 'quickClientNiu', meaningful: true }
    ],
    onResetFresh: () => {
      openQuickClientModal(quickClientTargetSelectId);
    }
  });

  // 7. Nouveau Fournisseur Rapide
  FormDraftManager.register({
    key: 'quick_supplier',
    containerId: 'modalQuickSupplier',
    isCreateMode: () => true,
    fields: [
      { id: 'quickSupplierName', meaningful: true, preview: true },
      { id: 'quickSupplierPhone', meaningful: true },
      { id: 'quickSupplierCity', defaultVal: 'Douala' },
      { id: 'quickSupplierCategory', defaultVal: 'Tôles Bac Alu & Gouttières' },
      { id: 'quickSupplierContribuable', meaningful: true }
    ],
    onResetFresh: () => {
      openQuickSupplierModal(quickSupplierTargetSelectId);
    }
  });

  // 8. Nouvel Apporteur d'Affaires / Commercial
  FormDraftManager.register({
    key: 'new_commercial',
    containerId: 'modalCommercialEdit',
    isCreateMode: () => !(document.getElementById('editCommId')?.value || '').trim(),
    fields: [
      { id: 'editCommName', meaningful: true, preview: true },
      { id: 'editCommPhone', meaningful: true },
      { id: 'editCommProfession', meaningful: true },
      { id: 'editCommCode', meaningful: true },
      { id: 'editCommStatut', defaultVal: 'actif' },
      { id: 'editCommNotes', meaningful: true }
    ],
    onResetFresh: () => {
      openCommercialEditModal(null);
    }
  });

  // 9. Nouvelle Catégorie de Matériaux
  FormDraftManager.register({
    key: 'new_category',
    containerId: 'modalCategoryEdit',
    isCreateMode: () => !(document.getElementById('editCatId')?.value || '').trim(),
    fields: [
      { id: 'editCatName', meaningful: true, preview: true },
      { id: 'editCatType', defaultVal: 'tole' },
      { id: 'editCatDesc', meaningful: true }
    ],
    onResetFresh: () => {
      openCategoryEditModal(null);
    }
  });
}

// ====================================================================
// MODALE DE CONFIRMATION AVANT TRANSACTION (AVEC RÉCAPITULATIF COMPLET)
// ====================================================================
let pendingTransactionCallback = null;

function showTransactionConfirmModal({
  title = "Confirmation de la Transaction",
  opBadge = "Paiement / Encaissement",
  amount = 0,
  details = [],
  onConfirm = null
}) {
  pendingTransactionCallback = onConfirm;

  const titleEl = document.getElementById('confirmModalTitle');
  if (titleEl) {
    titleEl.innerHTML = `<i class="fa-solid fa-shield-halved text-warning"></i> ${title}`;
  }
  const badgeEl = document.getElementById('confirmOpBadge');
  if (badgeEl) badgeEl.innerText = opBadge;

  const dateEl = document.getElementById('confirmDateBadge');
  if (dateEl) {
    dateEl.innerHTML = `<i class="fa-solid fa-calendar-day"></i> ${new Date().toLocaleDateString('fr-FR')} ${new Date().toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'})}`;
  }

  const amountFcfa = Number(amount) || 0;
  const fcfaEl = document.getElementById('confirmAmountFcfa');
  if (fcfaEl) fcfaEl.innerText = `${amountFcfa.toLocaleString()} FCFA`;

  const list = document.getElementById('confirmDetailsList');
  if (list) {
    list.innerHTML = '';
    details.forEach(d => {
      const item = document.createElement('div');
      item.className = `confirm-recap-item ${d.fullWidth ? 'full-width' : ''}`;
      let valClass = 'confirm-recap-value';
      if (d.highlight === 'green') valClass += ' highlight-green';
      if (d.highlight === 'red') valClass += ' highlight-red';

      item.innerHTML = `
        <div class="confirm-recap-label">${d.label}</div>
        <div class="${valClass}">${d.value}</div>
      `;
      list.appendChild(item);
    });
  }

  const modal = document.getElementById('modalConfirmTransaction');
  if (modal) modal.style.display = 'flex';
}

function cancelTransactionConfirmation() {
  const modal = document.getElementById('modalConfirmTransaction');
  if (modal) modal.style.display = 'none';
  pendingTransactionCallback = null;
}

async function executeConfirmedTransaction() {
  const modal = document.getElementById('modalConfirmTransaction');
  if (modal) modal.style.display = 'none';

  if (typeof pendingTransactionCallback === 'function') {
    const cb = pendingTransactionCallback;
    pendingTransactionCallback = null;
    await cb();
  }
}

// ====================================================================
// MODALE DE SUCCÈS AVEC COMPTE À REBOURS DE 3S POUR ÉDITION DU REÇU
// ====================================================================
let receiptCountdownTimer = null;
let receiptCountdownSeconds = 3;
let receiptCountdownCallback = null;

function showReceiptCountdownModal({
  title = "Paiement Enregistré avec Succès !",
  message = "Le versement a bien été validé et comptabilisé en caisse.",
  onPrint = null
}) {
  receiptCountdownCallback = onPrint;
  receiptCountdownSeconds = 3;

  const titleEl = document.getElementById('rcSuccessTitle');
  if (titleEl) titleEl.innerText = title;

  const msgEl = document.getElementById('rcSuccessMessage');
  if (msgEl) msgEl.innerHTML = message;

  const timerEl = document.getElementById('rcTimerText');
  if (timerEl) timerEl.innerText = '3s';

  const bar = document.getElementById('rcProgressBar');
  if (bar) {
    bar.style.transition = 'none';
    bar.style.width = '100%';
  }

  const modal = document.getElementById('modalReceiptCountdown');
  if (modal) modal.style.display = 'flex';

  setTimeout(() => {
    if (bar) {
      bar.style.transition = 'width 3s linear';
      bar.style.width = '0%';
    }
  }, 50);

  if (receiptCountdownTimer) clearInterval(receiptCountdownTimer);

  receiptCountdownTimer = setInterval(() => {
    receiptCountdownSeconds--;
    if (receiptCountdownSeconds > 0) {
      const t = document.getElementById('rcTimerText');
      if (t) t.innerText = `${receiptCountdownSeconds}s`;
    } else {
      clearInterval(receiptCountdownTimer);
      receiptCountdownTimer = null;
      triggerReceiptNow();
    }
  }, 1000);
}

function triggerReceiptNow() {
  if (receiptCountdownTimer) {
    clearInterval(receiptCountdownTimer);
    receiptCountdownTimer = null;
  }
  const modal = document.getElementById('modalReceiptCountdown');
  if (modal) modal.style.display = 'none';

  if (typeof receiptCountdownCallback === 'function') {
    const cb = receiptCountdownCallback;
    receiptCountdownCallback = null;
    cb();
  }
}

function skipReceiptCountdownAndClose() {
  if (receiptCountdownTimer) {
    clearInterval(receiptCountdownTimer);
    receiptCountdownTimer = null;
  }
  const modal = document.getElementById('modalReceiptCountdown');
  if (modal) modal.style.display = 'none';
  receiptCountdownCallback = null;
}

// ====================================================================
// CONTRÔLEUR UNIVERSEL DE TABLES (RECHERCHE, TRI ET PAGINATION)
// ====================================================================
function createTableController(config) {
  return {
    items: [],
    filteredItems: [],
    currentPage: 1,
    pageSize: config.defaultPageSize || 10,
    searchQuery: '',
    sortField: config.defaultSortField || null,
    sortAsc: config.defaultSortAsc !== undefined ? config.defaultSortAsc : true,
    filterFn: config.filterFn || null,
    renderRow: config.renderRow,
    tbodyId: config.tbodyId,
    infoId: config.infoId,
    btnsId: config.btnsId,
    tableId: config.tableId,
    emptyMessage: config.emptyMessage || "Aucun enregistrement trouvé.",
    controllerVar: config.controllerVar,

    setData(data) {
      this.items = data || [];
      this.applyFiltersAndSort();
    },

    setSearch(query) {
      this.searchQuery = (query || '').toLowerCase().trim();
      this.currentPage = 1;
      this.applyFiltersAndSort();
    },

    setPageSize(size) {
      this.pageSize = Number(size) || 10;
      this.currentPage = 1;
      this.render();
    },

    setSort(field) {
      if (this.sortField === field) {
        this.sortAsc = !this.sortAsc;
      } else {
        this.sortField = field;
        this.sortAsc = true;
      }
      this.applyFiltersAndSort();
    },

    setPage(page) {
      const maxPage = Math.max(1, Math.ceil(this.filteredItems.length / this.pageSize));
      this.currentPage = Math.max(1, Math.min(page, maxPage));
      this.render();
    },

    applyFiltersAndSort() {
      let list = this.items.slice();

      if (this.filterFn) {
        list = list.filter(item => this.filterFn(item));
      }

      if (this.searchQuery) {
        list = list.filter(item => {
          const rowStr = Object.values(item).map(v => {
            if (v && typeof v === 'object') return Object.values(v).join(' ');
            return String(v || '');
          }).join(' ').toLowerCase();
          return rowStr.includes(this.searchQuery);
        });
      }

      if (this.sortField) {
        const sf = this.sortField;
        const dir = this.sortAsc ? 1 : -1;
        list.sort((a, b) => {
          let va = a[sf];
          let vb = b[sf];

          if (va && typeof va === 'object' && va.name) va = va.name;
          if (vb && typeof vb === 'object' && vb.name) vb = vb.name;

          if (typeof va === 'number' && typeof vb === 'number') {
            return (va - vb) * dir;
          }

          const sa = String(va || '').toLowerCase();
          const sb = String(vb || '').toLowerCase();
          return sa.localeCompare(sb) * dir;
        });
      }

      this.filteredItems = list;
      const maxPage = Math.max(1, Math.ceil(this.filteredItems.length / this.pageSize));
      if (this.currentPage > maxPage) this.currentPage = maxPage;
      this.render();
    },

    render() {
      const tbody = document.getElementById(this.tbodyId);
      if (!tbody) return;

      const total = this.filteredItems.length;
      if (total === 0) {
        const ths = document.querySelectorAll(`#${this.tableId} thead th`);
        const colCount = ths.length || 8;
        tbody.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center; padding:30px; color:#94a3b8;">${this.emptyMessage}</td></tr>`;
        this.renderPagination(0, 0, 0, 1);
        this.updateHeaderSortIndicators();
        return;
      }

      const start = (this.currentPage - 1) * this.pageSize;
      const end = Math.min(start + this.pageSize, total);
      const pageItems = this.filteredItems.slice(start, end);

      tbody.innerHTML = pageItems.map((item, idx) => this.renderRow(item, start + idx)).join('');

      this.renderPagination(start + 1, end, total, Math.ceil(total / this.pageSize));
      this.updateHeaderSortIndicators();
    },

    renderPagination(start, end, total, totalPages) {
      const infoEl = document.getElementById(this.infoId);
      if (infoEl) {
        infoEl.innerText = total > 0 
          ? `Affichage ${start} à ${end} sur ${total} élément(s)` 
          : `Affichage 0 sur 0 élément`;
      }

      const btnsEl = document.getElementById(this.btnsId);
      if (!btnsEl) return;

      if (totalPages <= 1) {
        btnsEl.innerHTML = '';
        return;
      }

      let html = '';
      html += `<button class="pagination-btn" ${this.currentPage <= 1 ? 'disabled' : ''} onclick="${this.controllerVar}.setPage(1)" title="Première page">«</button>`;
      html += `<button class="pagination-btn" ${this.currentPage <= 1 ? 'disabled' : ''} onclick="${this.controllerVar}.setPage(${this.currentPage - 1})" title="Page précédente">‹</button>`;

      const pStart = Math.max(1, this.currentPage - 2);
      const pEnd = Math.min(totalPages, this.currentPage + 2);
      for (let p = pStart; p <= pEnd; p++) {
        html += `<button class="pagination-btn ${p === this.currentPage ? 'active' : ''}" onclick="${this.controllerVar}.setPage(${p})">${p}</button>`;
      }

      html += `<button class="pagination-btn" ${this.currentPage >= totalPages ? 'disabled' : ''} onclick="${this.controllerVar}.setPage(${this.currentPage + 1})" title="Page suivante">›</button>`;
      html += `<button class="pagination-btn" ${this.currentPage >= totalPages ? 'disabled' : ''} onclick="${this.controllerVar}.setPage(${totalPages})" title="Dernière page">»</button>`;

      btnsEl.innerHTML = html;
    },

    updateHeaderSortIndicators() {
      if (!this.tableId) return;
      const ths = document.querySelectorAll(`#${this.tableId} th`);
      ths.forEach(th => {
        th.classList.remove('sort-asc', 'sort-desc');
        const onclickAttr = th.getAttribute('onclick') || '';
        if (this.sortField && onclickAttr.includes(`'${this.sortField}'`)) {
          th.classList.add(this.sortAsc ? 'sort-asc' : 'sort-desc');
        }
      });
    }
  };
}

// Initialisation des Table Controllers
function isManualProduct(p) {
  if (!p) return false;
  if (p.source === 'MANUEL') return true;
  if (p.source === 'INITIAL') return false;
  return !/^ART-[A-Z]+-\d+$/.test(String(p.id || ''));
}

function getActiveProducts() {
  return (Array.isArray(productsList) ? productsList : []).filter(p => !p.archived);
}

let stockOriginFilter = 'all';
let stockCategoryFilter = 'all';
let stockArchiveFilter = 'active';

function applyStockOriginFilter() {
  const allList = Array.isArray(productsList) ? productsList : [];
  const activeCount = allList.filter(p => !p.archived).length;
  const archivedCount = allList.length - activeCount;

  const archSel = document.getElementById('stockArchiveFilterSelect');
  if (archSel && archSel.options && archSel.options.length >= 3) {
    archSel.options[0].text = `Actifs (${activeCount})`;
    archSel.options[1].text = `Archivés (${archivedCount})`;
    archSel.options[2].text = `Tous (${allList.length})`;
  }

  // 0. Filtre par statut d'archivage (par défaut : Actifs uniquement)
  let list = allList;
  if (stockArchiveFilter === 'active') {
    list = allList.filter(p => !p.archived);
  } else if (stockArchiveFilter === 'archived') {
    list = allList.filter(p => Boolean(p.archived));
  }

  // 1. Filtre par catégorie
  let catFiltered = list;
  if (stockCategoryFilter && stockCategoryFilter !== 'all') {
    catFiltered = list.filter(p => String(p.category_id || '') === String(stockCategoryFilter));
  }

  const manualCount = catFiltered.filter(isManualProduct).length;
  const initialCount = catFiltered.length - manualCount;

  const sel = document.getElementById('stockOriginFilterSelect');
  if (sel && sel.options && sel.options.length >= 3) {
    sel.options[0].text = `Origine : Tous (${catFiltered.length})`;
    sel.options[1].text = `Manuels (${manualCount})`;
    sel.options[2].text = `Initiaux (${initialCount})`;
  }

  // 2. Filtre par origine (Manuel / Initial)
  let filtered = catFiltered;
  if (stockOriginFilter === 'manual') {
    filtered = catFiltered.filter(isManualProduct);
  } else if (stockOriginFilter === 'initial') {
    filtered = catFiltered.filter(p => !isManualProduct(p));
  }

  stockTableCtrl.setData(filtered);
}

function onStockArchiveFilterChange() {
  const sel = document.getElementById('stockArchiveFilterSelect');
  stockArchiveFilter = sel ? sel.value : 'active';
  applyStockOriginFilter();
}

async function toggleArchiveProduct(productId, shouldArchive, productName = '') {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Seul le Directeur ou un profil supérieur peut archiver ou restaurer un article.", "warning");
    return;
  }
  const ok = await openAppConfirmDialog({
    title: shouldArchive ? 'Archiver cet article' : 'Restaurer cet article',
    message: shouldArchive
      ? `Archiver « ${productName || productId} » ?\n\nCet article n'apparaîtra plus lors des ventes ni dans le stock actif, mais restera visible dans tous les historiques (ventes passées, mouvements de stock, commandes).`
      : `Restaurer « ${productName || productId} » dans le stock actif et le catalogue de vente ?`,
    confirmText: shouldArchive ? 'Archiver' : 'Restaurer',
    variant: shouldArchive ? 'warning' : 'success',
    icon: shouldArchive ? 'fa-box-archive' : 'fa-box-open'
  });
  if (!ok) return;

  const res = await api(`/api/products/${encodeURIComponent(productId)}/archive`, 'PUT', { archived: Boolean(shouldArchive) });
  if (res.success) {
    showAppToast(shouldArchive ? 'Article archivé' : 'Article restauré', res.message || 'Statut mis à jour.', 'success', 4000);
    await loadStockInventory();
    renderPosCatalog(getActiveProducts());
    if (activeDetailProductId === productId && document.getElementById('viewStockProductDetail')?.style.display !== 'none') {
      openProductDetailPage(productId, false);
    }
  } else {
    showAppToast('Erreur', res.message || "Impossible de modifier le statut d'archivage.", 'error');
  }
}

function toggleArchiveActiveProductFromDetail() {
  if (!activeDetailProductId) return;
  const prod = (productsList || []).find(p => p.id === activeDetailProductId);
  if (!prod) return;
  toggleArchiveProduct(prod.id, !prod.archived, prod.name);
}

function onStockOriginFilterChange() {
  const sel = document.getElementById('stockOriginFilterSelect');
  stockOriginFilter = sel ? sel.value : 'all';
  applyStockOriginFilter();
}

function onStockCategoryFilterChange() {
  const sel = document.getElementById('stockCategoryFilterSelect');
  stockCategoryFilter = sel ? sel.value : 'all';
  applyStockOriginFilter();
}

/* ==========================================================================
   LIENS CLIQUABLES UNIVERSELS VERS FICHES DÉDIÉES (CLIENT, FOURNISSEUR, ARTICLE, COMMERCIAL)
   ========================================================================== */
function normalizeEntityLookup(val) {
  return String(val || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim();
}

function findClientRecord(clientIdOrObj, fallbackName = '') {
  const list = Array.isArray(clientsList) ? clientsList : [];
  let id = '';
  let name = fallbackName || '';
  if (clientIdOrObj && typeof clientIdOrObj === 'object') {
    id = clientIdOrObj.id || '';
    name = clientIdOrObj.name || name;
  } else if (clientIdOrObj) {
    id = String(clientIdOrObj);
  }
  if (id && id !== 'CLI-001' && id !== 'CLI-COMPTOIR') {
    const byId = list.find(c => c.id === id);
    if (byId) return byId;
  }
  const nKey = normalizeEntityLookup(name);
  if (nKey && nKey !== 'client comptoir particulier' && nKey !== 'client comptoir') {
    const byName = list.find(c => !c.is_default && c.id !== 'CLI-001' && normalizeEntityLookup(c.name) === nKey);
    if (byName) return byName;
  }
  return null;
}

function renderClientLink(clientIdOrObj, fallbackName = 'Client Comptoir') {
  const displayName = (clientIdOrObj && typeof clientIdOrObj === 'object' ? clientIdOrObj.name : '') || fallbackName || 'Client Comptoir';
  const found = findClientRecord(clientIdOrObj, displayName);
  if (!found) return `<strong>${escapeDialogHtml(displayName)}</strong>`;
  return `<a href="/client/${encodeURIComponent(found.id)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('client-detail', { id: '${found.id}' }); return false;" title="Ouvrir la fiche client de ${escapeDialogHtml(found.name)}">${escapeDialogHtml(displayName)}</a>`;
}

function findSupplierRecord(supplierIdOrObj, fallbackName = '') {
  const list = Array.isArray(suppliersList) ? suppliersList : [];
  let id = '';
  let name = fallbackName || '';
  if (supplierIdOrObj && typeof supplierIdOrObj === 'object') {
    id = supplierIdOrObj.id || '';
    name = supplierIdOrObj.name || name;
  } else if (supplierIdOrObj) {
    id = String(supplierIdOrObj);
  }
  if (id) {
    const byId = list.find(s => s.id === id);
    if (byId) return byId;
  }
  const nKey = normalizeEntityLookup(name || id);
  if (nKey) {
    const byName = list.find(s => normalizeEntityLookup(s.name) === nKey);
    if (byName) return byName;
  }
  return null;
}

function renderSupplierLink(supplierIdOrObj, fallbackName = '-') {
  const displayName = (supplierIdOrObj && typeof supplierIdOrObj === 'object' ? supplierIdOrObj.name : '') || fallbackName || '-';
  const found = findSupplierRecord(supplierIdOrObj, displayName);
  if (!found) return `<strong>${escapeDialogHtml(displayName)}</strong>`;
  return `<a href="/fournisseur/${encodeURIComponent(found.id)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('fournisseur-detail', { id: '${found.id}' }); return false;" title="Ouvrir la fiche fournisseur de ${escapeDialogHtml(found.name)}">${escapeDialogHtml(displayName)}</a>`;
}

function findProductRecord(productIdOrObj, fallbackName = '') {
  const list = Array.isArray(productsList) ? productsList : [];
  let id = '';
  let name = fallbackName || '';
  if (productIdOrObj && typeof productIdOrObj === 'object') {
    id = productIdOrObj.id || productIdOrObj.product_id || '';
    name = productIdOrObj.name || name;
  } else if (productIdOrObj) {
    id = String(productIdOrObj);
  }
  if (id) {
    const byId = list.find(p => p.id === id);
    if (byId) return byId;
  }
  const nKey = normalizeEntityLookup(name);
  if (nKey) {
    const byName = list.find(p => normalizeEntityLookup(p.name) === nKey);
    if (byName) return byName;
  }
  return null;
}

function getProductRefCode(productIdOrObj, fallbackCode = '') {
  if (productIdOrObj && typeof productIdOrObj === 'object') {
    const direct = String(productIdOrObj.code || productIdOrObj.code_reference || productIdOrObj.reference || '').trim();
    if (direct) return direct;
  }
  if (fallbackCode && String(fallbackCode).trim()) return String(fallbackCode).trim();
  const found = findProductRecord(productIdOrObj, '');
  return found && found.code ? String(found.code).trim() : '';
}

function renderProductRefBadge(code) {
  const clean = String(code || '').trim();
  if (!clean) return '';
  return ` <span class="article-ref-tag" title="Référence article">${escapeDialogHtml(clean)}</span>`;
}

function renderProductLink(productIdOrObj, fallbackName = '-', opts = {}) {
  const displayName = (productIdOrObj && typeof productIdOrObj === 'object' ? productIdOrObj.name : '') || fallbackName || '-';
  const found = findProductRecord(productIdOrObj, displayName);
  const showRef = !(opts && opts.showRef === false);
  const refCode = showRef ? getProductRefCode(productIdOrObj, (found && found.code) || (opts && opts.code) || '') : '';
  const refHtml = refCode ? renderProductRefBadge(refCode) : '';
  if (!found) return `<strong>${escapeDialogHtml(displayName)}</strong>${refHtml}`;
  const archBadge = found.archived ? ' <span class="status-pill gray" style="font-size:9.5px; padding:1px 5px; margin-left:3px;">Archivé</span>' : '';
  return `<a href="/article/${encodeURIComponent(found.id)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('article-detail', { id: '${found.id}' }); return false;" title="Ouvrir la fiche article de ${escapeDialogHtml(found.name)}">${escapeDialogHtml(displayName)}</a>${refHtml}${archBadge}`;
}

function findSaleRecord(saleIdOrObj, fallbackInvoice = '') {
  const list = Array.isArray(completedSalesList) ? completedSalesList : [];
  let id = '';
  let inv = fallbackInvoice || '';
  if (saleIdOrObj && typeof saleIdOrObj === 'object') {
    id = saleIdOrObj.id || saleIdOrObj.sale_id || '';
    inv = saleIdOrObj.invoice_number || inv;
  } else if (saleIdOrObj) {
    id = String(saleIdOrObj);
  }
  if (id) {
    const byId = list.find(s => s.id === id || s.invoice_number === id);
    if (byId) return byId;
  }
  if (inv) {
    const byInv = list.find(s => s.invoice_number === inv);
    if (byInv) return byInv;
  }
  return null;
}

function renderSaleLink(saleIdOrObj, fallbackInvoice = '-') {
  const isObj = saleIdOrObj && typeof saleIdOrObj === 'object';
  const rawId = isObj ? (saleIdOrObj.id || saleIdOrObj.sale_id || '') : String(saleIdOrObj || '');
  const label = (isObj ? (saleIdOrObj.invoice_number || saleIdOrObj.id) : '') || fallbackInvoice || rawId || '-';
  const found = findSaleRecord(saleIdOrObj, label);
  const targetId = (found && found.id) || rawId || (String(label).startsWith('FAC-') ? label : '');
  if (!targetId || targetId === '-') return `<strong>${escapeDialogHtml(label)}</strong>`;
  return `<a href="/vente/${encodeURIComponent(targetId)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('sale-detail', { id: '${escapeDialogHtml(targetId)}' }); return false;" title="Ouvrir la fiche complète de la vente ${escapeDialogHtml(label)}">${escapeDialogHtml(label)}</a>`;
}

function findUserRecord(userIdOrObj, fallbackName = '') {
  const list = Array.isArray(usersList) ? usersList : [];
  let id = '';
  let name = fallbackName || '';
  if (userIdOrObj && typeof userIdOrObj === 'object') {
    id = userIdOrObj.id || '';
    name = userIdOrObj.name || name;
  } else if (userIdOrObj) {
    id = String(userIdOrObj);
  }
  if (id) {
    const byId = list.find(u => u.id === id);
    if (byId) return byId;
  }
  const nKey = normalizeEntityLookup(name);
  if (nKey) {
    const byName = list.find(u => normalizeEntityLookup(u.name) === nKey || normalizeEntityLookup(u.username) === nKey);
    if (byName) return byName;
  }
  return null;
}

function renderUserLink(userIdOrObj, fallbackName = '-', optionalCode = '') {
  const displayName = (userIdOrObj && typeof userIdOrObj === 'object' ? userIdOrObj.name : '') || fallbackName || '-';
  if (!displayName || displayName === '-') return '-';
  const found = findUserRecord(userIdOrObj, displayName);
  const code = optionalCode || (found && found.acronym) || '';
  const codeHtml = code
    ? `<span class="status-pill blue" style="font-family:monospace; font-size:10px; padding:1px 5px; margin-right:4px;">${escapeDialogHtml(code)}</span>`
    : '';
  if (!found) return `${codeHtml}<span>${escapeDialogHtml(displayName)}</span>`;
  return `${codeHtml}<a href="/utilisateur/${encodeURIComponent(found.id)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('user-detail', { id: '${escapeDialogHtml(found.id)}' }); return false;" title="Ouvrir la fiche profil & parrainage de ${escapeDialogHtml(found.name)}">${escapeDialogHtml(displayName)}</a>`;
}

function getItemUnitPurchaseCost(it, prodOverride = null) {
  if (!it || it.is_prestation) return 0;
  const prod = prodOverride || findProductRecord(it.product_id, it.name);
  return (
    Number(it.prix_achat_unitaire) ||
    Number(it.prix_achat_ht) ||
    (prod ? (Number(prod.prix_achat_ht) || Number(prod.pump) || Number(prod.dernier_prix_achat) || 0) : 0)
  );
}

// Helpers Carrelage (Prix en FCFA/m², Quantités en cartons avec surface_par_carton_m2)
function isTileProductClient(prod) {
  if (!prod || prod.is_prestation) return false;
  const cid = String(prod.category_id || '').trim().toLowerCase();
  if (!cid || cid.includes('accessoire') || cid.includes('colle') || cid.includes('tole')) return false;
  return isTileCategoryValue(prod.category_id);
}

function getProductM2PerCartonClient(prod) {
  if (!isTileProductClient(prod)) return 1;
  const surf = Number(prod.surface_par_carton_m2);
  return (surf > 0 && isFinite(surf)) ? surf : 1;
}

function getCartItemM2Info(item, prodObj = null) {
  if (!item || item.is_prestation) return { isTile: false, m2: 1 };
  const prod = prodObj || (productsList || []).find(p => p.id === item.product_id);
  const isTile = item.is_tile_m2 === true || (item.is_tile_m2 !== false && prod && isTileProductClient(prod));
  if (!isTile) return { isTile: false, m2: 1 };
  const s = Number(item.surface_par_carton_m2) || (prod ? getProductM2PerCartonClient(prod) : 1);
  return { isTile: true, m2: (s > 0 && isFinite(s)) ? s : 1 };
}

function getStoredSaleItemM2Factor(item) {
  if (!item || item.is_prestation) return 1;
  if (item.is_tile_m2 === true) {
    const s = Number(item.surface_par_carton_m2);
    return (s > 0 && isFinite(s)) ? s : 1;
  }
  return 1;
}

function formatM2Value(val) {
  const n = Math.round((Number(val) || 0) * 100) / 100;
  return n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function formatProductStockQty(qty, prod, compact = false) {
  const n = Math.round((Number(qty) || 0) * 10000) / 10000;
  const unit = (prod && prod.unite_stock) ? prod.unite_stock : '';
  if (!prod || !isTileProductClient(prod)) {
    return `${n} ${unit}`.trim();
  }
  const pcsPerCtn = Number(prod.pieces_par_carton) || 0;
  if (pcsPerCtn > 1) {
    const sign = n < 0 ? '-' : '';
    const absN = Math.abs(n);
    let whole = Math.floor(absN + 1e-6);
    let remPcs = Math.round((absN - whole) * pcsPerCtn);
    if (remPcs >= pcsPerCtn) {
      whole += 1;
      remPcs = 0;
    }
    const ctnLbl = compact ? 'ctn' : (whole > 1 ? 'cartons' : 'carton');
    if (remPcs > 0) {
      return whole > 0
        ? `${sign}${whole} ${ctnLbl} + ${remPcs} pcs`
        : `${sign}${remPcs} pcs`;
    }
    return `${sign}${whole} ${ctnLbl}`;
  }
  return `${n} ${unit || (compact ? 'ctn' : 'carton')}`.trim();
}

function computeSaleFinancialsClient(sale, linkedOrders = null) {
  const items = Array.isArray(sale && sale.items) ? sale.items : [];
  const totalVente = Number(sale && sale.total_ttc) || 0;
  const reg = (sale && sale.reglement) || {};
  const montantPayeClient = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalVente;
  const resteClient = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalVente - montantPayeClient);

  const orders = Array.isArray(linkedOrders)
    ? linkedOrders
    : (Array.isArray(supplierOrdersList) ? supplierOrdersList.filter(o => o.sale_id === sale.id || o.invoice_number === sale.invoice_number) : []);

  let coutAchat = 0;
  let coutAchatStock = 0;
  let coutAchatCommandes = 0;
  items.forEach(it => {
    if (!it || it.is_prestation) return;
    const qty = Number(it.quantite) || 0;
    const unitBuy = getItemUnitPurchaseCost(it);
    const m2F = getStoredSaleItemM2Factor(it);
    const lineCost = (it.cout_achat_total !== undefined && Number(it.cout_achat_total) > 0)
      ? Math.round(Number(it.cout_achat_total))
      : Math.round(unitBuy * qty * m2F);
    coutAchat += lineCost;
    const isSupItem = Boolean(
      it.supplier_order_id ||
      it.supplier_order_number ||
      String(it.statut_livraison || '').toUpperCase() === 'A_COMMANDER' ||
      String(it.statut_livraison || '').toUpperCase() === 'COMMANDE' ||
      Number(it.quantite_a_commander || 0) > 0
    );
    if (isSupItem) coutAchatCommandes += lineCost;
    else coutAchatStock += lineCost;
  });
  const ordersPurchaseSum = orders.reduce((acc, o) => acc + (Number(o.total_ht) || 0), 0);
  if (coutAchat === 0 && ordersPurchaseSum > 0) {
    coutAchat = ordersPurchaseSum;
    coutAchatCommandes = ordersPurchaseSum;
  }

  const fraisTransport = orders.reduce((acc, o) => acc + (Number(o.frais_transport) || 0), 0);
  const coutAchatAvecTransport = coutAchat + fraisTransport;
  const verseFournisseurs = orders.reduce((acc, o) => acc + (Number(o.montant_avance_verse) || 0), 0);
  const margePotentielle = totalVente - coutAchatAvecTransport;
  // Marge matérialisée : lorsque la vente est soldée par le client, la marge réalisée est exactement la marge nette (Total vente - Achat stock - Achat commandes - Transport).
  // Tant que le client n'a pas soldé, elle reste en attente et on suit le net actuel en caisse (encaissé client - versé fournisseurs - transport).
  const margeMaterialisee = resteClient <= 0 ? margePotentielle : null;
  const netEnCaisse = montantPayeClient - verseFournisseurs - fraisTransport;

  let deliveredCount = 0;
  let readyCount = 0;
  let orderedCount = 0;
  let toOrderCount = 0;
  items.forEach(it => {
    const st = String(it.statut_livraison || ((it.is_prestation || Number(it.quantite_a_commander || 0) === 0) ? 'LIVRE' : 'A_COMMANDER')).toUpperCase();
    if (st === 'LIVRE') deliveredCount++;
    else if (st === 'PRET_A_LIVRER') readyCount++;
    else if (st === 'COMMANDE') orderedCount++;
    else toOrderCount++;
  });

  return {
    totalVente,
    montantPayeClient,
    resteClient,
    coutAchat,
    coutAchatStock,
    coutAchatCommandes,
    fraisTransport,
    coutAchatAvecTransport,
    verseFournisseurs,
    margePotentielle,
    margeMaterialisee,
    netEnCaisse,
    linkedOrders: orders,
    deliveredCount,
    readyCount,
    orderedCount,
    toOrderCount,
    totalItems: items.length
  };
}

function getItemDeliveryBadgeHtml(status) {
  const st = String(status || 'LIVRE').toUpperCase();
  if (st === 'LIVRE') return '<span class="status-pill green">✓ Livré</span>';
  if (st === 'PRET_A_LIVRER') return '<span class="status-pill blue">📦 Prêt à récupérer</span>';
  if (st === 'COMMANDE') return '<span class="status-pill amber">⏳ Commandé usine</span>';
  return '<span class="status-pill red">⚠️ À commander</span>';
}

function renderCommercialLink(commIdOrObj, fallbackName = '-') {
  const list = Array.isArray(commerciauxList) ? commerciauxList : [];
  const id = (commIdOrObj && typeof commIdOrObj === 'object') ? commIdOrObj.id : String(commIdOrObj || '');
  const displayName = (commIdOrObj && typeof commIdOrObj === 'object' ? commIdOrObj.name : '') || fallbackName || '-';
  const found = list.find(c => c.id === id) || list.find(c => normalizeEntityLookup(c.name) === normalizeEntityLookup(displayName));
  if (!found) return `<strong>${escapeDialogHtml(displayName)}</strong>`;
  return `<a href="/commercial/${encodeURIComponent(found.id)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('commercial-detail', { id: '${found.id}' }); return false;" title="Ouvrir la fiche du commercial ${escapeDialogHtml(found.name)}">${escapeDialogHtml(displayName)}</a>`;
}

function renderEntityTiersLink(tiersName) {
  const raw = String(tiersName || '').trim();
  if (!raw || raw === '-') return '-';
  const cli = findClientRecord(null, raw);
  if (cli) return renderClientLink(cli, raw);
  const sup = findSupplierRecord(null, raw);
  if (sup) return renderSupplierLink(sup, raw);
  const comm = (commerciauxList || []).find(c => normalizeEntityLookup(c.name) === normalizeEntityLookup(raw));
  if (comm) return renderCommercialLink(comm, raw);
  return escapeDialogHtml(raw);
}

let activeDetailProductId = null;

function openProductDetailPage(productId, pushHash = true) {
  const prod = (productsList || []).find(p => p.id === productId);
  if (!prod) {
    showAppToast("Article introuvable", "Impossible de charger la fiche de cet article.", "warning");
    return;
  }
  activeDetailProductId = prod.id;

  // Afficher l'onglet Gestion des stocks sans masquer la vue détail
  switchTab('tab-stock', true);

  const stockHeader = document.getElementById('stockListScreenHeader');
  const listWrap = document.getElementById('viewStockListContainer');
  const detailView = document.getElementById('viewStockProductDetail');
  if (stockHeader) stockHeader.style.display = 'none';
  if (listWrap) listWrap.style.display = 'none';
  if (detailView) detailView.style.display = 'flex';

  const catObj = (categoriesList || []).find(c => c.id === prod.category_id);
  const isManual = isManualProduct(prod);
  const isTile = isTileProductClient(prod);
  const m2Factor = getProductM2PerCartonClient(prod);
  const unitSuffix = isTile ? '/m²' : '';
  const buyPrice = Number(prod.prix_achat_ht) || 0;
  const stockQty = Number(prod.stock_actuel) || 0;
  const stockMin = Number(prod.stock_mini) || 0;
  const detailTtc = Number(prod.prix_vente_detail_ttc || prod.prix_vente_ttc) || 0;
  const grosTtc = Number(prod.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
  const stockVal = Math.round(stockQty * m2Factor * buyPrice);

  document.getElementById('pageProductDetailName').innerText = prod.name || '-';
  const photoEl = document.getElementById('pageProductDetailPhoto');
  if (photoEl) {
    if (prod.photo_url) {
      photoEl.src = prod.photo_url;
      photoEl.style.display = 'block';
    } else {
      photoEl.src = '';
      photoEl.style.display = 'none';
    }
  }
  document.getElementById('pageProductDetailCategory').innerText = catObj ? catObj.name : (prod.category_id || '-');
  const originBadge = document.getElementById('pageProductDetailOriginBadge');
  if (originBadge) {
    originBadge.innerText = prod.archived ? 'Archivé' : (isManual ? 'Manuel' : 'Initial');
    originBadge.style.background = prod.archived ? '#f1f5f9' : (isManual ? '#ecfdf5' : '#f1f5f9');
    originBadge.style.color = prod.archived ? '#64748b' : (isManual ? '#047857' : '#64748b');
    originBadge.style.border = prod.archived ? '1px solid #cbd5e1' : (isManual ? '1px solid #a7f3d0' : '1px solid #e2e8f0');
  }
  const archBtn = document.getElementById('btnToggleArchiveProductDetail');
  if (archBtn) {
    archBtn.style.display = isDirectorOrHigherUser() ? 'inline-flex' : 'none';
    archBtn.className = prod.archived ? 'btn btn-success btn-sm' : 'btn btn-outline-warning btn-sm';
    archBtn.innerHTML = prod.archived
      ? '<i class="fa-solid fa-box-open"></i> Restaurer'
      : '<i class="fa-solid fa-box-archive"></i> Archiver';
  }
  document.getElementById('pageProductDetailCode').innerText = prod.code || prod.id;
  const infoNameEl = document.getElementById('pageProductInfoName');
  if (infoNameEl) infoNameEl.innerText = prod.name || '-';
  const infoCodeEl = document.getElementById('pageProductInfoCode');
  if (infoCodeEl) infoCodeEl.innerText = prod.code || prod.id;
  document.getElementById('pageProductDetailBarcode').innerText = prod.barcode || prod.code || '-';
  document.getElementById('pageProductDetailFormat').innerText = `${prod.format || prod.epaisseur || 'Standard'}${isTile ? ` (${formatM2Value(m2Factor)} m² / carton)` : ''}`;
  const originEl = document.getElementById('pageProductDetailOrigin');
  const linkedSupIds = getProductSupplierIds(prod);
  const linkedSuppliers = linkedSupIds
    .map(id => (suppliersList || []).find(s => s.id === id))
    .filter(Boolean);
  if (originEl) {
    if (linkedSuppliers.length > 0) {
      originEl.innerHTML = linkedSuppliers.map(s => renderSupplierLink(s, s.name)).join(' • ');
    } else {
      originEl.innerHTML = prod.origine ? renderSupplierLink(null, prod.origine) : (prod.nuance || 'Non renseignée');
    }
  }
  const supCountEl = document.getElementById('pageProductSuppliersCount');
  const supListEl = document.getElementById('pageProductSuppliersList');
  if (supCountEl) supCountEl.innerText = `${linkedSuppliers.length} fournisseur(s)`;
  if (supListEl) {
    if (linkedSuppliers.length === 0) {
      supListEl.innerHTML = '<div style="font-size:12.5px; color:#64748b; padding:6px 2px;">Aucun fournisseur encore lié à cet article. Cliquez sur <strong>« Gérer les fournisseurs liés »</strong> pour en associer un ou plusieurs.</div>';
    } else {
      supListEl.innerHTML = linkedSuppliers.map(s => `
        <button type="button" class="linked-supplier-card" onclick="navigateTo('fournisseur-detail', { id: '${escapeHtmlAttr(s.id)}' })" title="Ouvrir la fiche de ${escapeHtmlAttr(s.name)}">
          <i class="fa-solid fa-industry text-primary"></i>
          <div style="text-align:left;">
            <div>${escapeHtml(s.name)}</div>
            <div style="font-size:10.5px; font-weight:500; color:#64748b;">${escapeHtml(s.city || 'Douala')}${s.phone ? ' • ' + escapeHtml(s.phone) : ''}</div>
          </div>
          <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:10.5px; opacity:0.6;"></i>
        </button>
      `).join('');
    }
  }

  const stockEl = document.getElementById('pageProductStockDisplay');
  const stockWrap = document.getElementById('pageProductStockWrap');
  const isLowStock = (stockMin > 0 && stockQty <= stockMin) || stockQty <= 0;
  if (stockEl) {
    const m2Hint = (isTile && stockQty > 0) ? ` (${formatM2Value(stockQty * m2Factor)} m²)` : '';
    stockEl.innerText = (stockQty > 0 || stockMin > 0) ? `${formatProductStockQty(stockQty, prod)}${m2Hint}`.trim() : 'À renseigner';
    stockEl.style.color = '';
  }
  if (stockWrap) stockWrap.classList.toggle('has-due', isLowStock && (stockQty > 0 || stockMin > 0));
  document.getElementById('pageProductMinStockDisplay').innerText = stockMin > 0 ? `${stockMin} ${prod.unite_stock || ''}`.trim() : '—';
  document.getElementById('pageProductBuyPriceDisplay').innerText = buyPrice > 0 ? `${buyPrice.toLocaleString()} F${unitSuffix}` : '—';

  const marginDetail = detailTtc > 0 ? Math.round(detailTtc - buyPrice) : 0;
  const pctDetail = (buyPrice > 0 && detailTtc > 0) ? Math.round((marginDetail / buyPrice) * 100) : 0;
  document.getElementById('pageProductDetailPriceDisplay').innerText = detailTtc > 0
    ? `${detailTtc.toLocaleString()} F${unitSuffix}${buyPrice > 0 ? ` (+${pctDetail}%)` : ''}`
    : '—';

  const marginGros = grosTtc > 0 ? Math.round(grosTtc - buyPrice) : 0;
  const pctGros = (buyPrice > 0 && grosTtc > 0) ? Math.round((marginGros / buyPrice) * 100) : 0;
  document.getElementById('pageProductGrosPriceDisplay').innerText = grosTtc > 0
    ? `${grosTtc.toLocaleString()} F${unitSuffix}${buyPrice > 0 ? ` (+${pctGros}%)` : ''}`
    : '—';

  document.getElementById('pageProductValueDisplay').innerText = stockVal > 0 ? `${stockVal.toLocaleString()} FCFA` : '—';

  // Mouvements de stock de cet article
  const mvtBody = document.getElementById('tbodyPageProductMovements');
  const mvtCount = document.getElementById('pageProductMovementsCount');
  const prodMovements = (stockMovementsList || [])
    .filter(m => m.product_id === prod.id || (m.product_name && m.product_name === prod.name))
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  if (mvtCount) mvtCount.innerText = `${prodMovements.length} mouvement(s)`;
  if (mvtBody) {
    if (prodMovements.length === 0) {
      mvtBody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:16px; color:#64748b;">Aucun mouvement enregistré pour cet article.</td></tr>';
    } else {
      mvtBody.innerHTML = prodMovements.slice(0, 50).map(m => {
        const isPos = Number(m.quantite) > 0;
        return `
          <tr>
            <td><small>${new Date(m.date).toLocaleString('fr-FR')}</small></td>
            <td><span class="status-pill ${isPos ? 'green' : 'amber'}">${m.type}</span></td>
            <td style="text-align:right; font-weight:800; color:${isPos ? '#059669' : '#dc2626'};">${isPos ? '+' : ''}${m.quantite}</td>
            <td><span class="status-pill gray">${escapeHtml(formatDepotLabel(m.depot_id))}</span></td>
            <td>${escapeDialogHtml(m.user_name || '-')}</td>
            <td><small>${escapeDialogHtml(m.motif || m.reference_document || '-')}</small></td>
          </tr>
        `;
      }).join('');
    }
  }

  // Historique des ventes contenant cet article
  const salesBody = document.getElementById('tbodyPageProductSales');
  const salesCount = document.getElementById('pageProductSalesCount');
  const prodSalesLines = [];
  (completedSalesList || []).forEach(s => {
    (s.items || []).forEach(it => {
      if (it.product_id === prod.id || (it.code && it.code === prod.code)) {
        prodSalesLines.push({ sale: s, item: it });
      }
    });
  });
  prodSalesLines.sort((a, b) => new Date(b.sale.date) - new Date(a.sale.date));
  if (salesCount) salesCount.innerText = `${prodSalesLines.length} vente(s)`;
  if (salesBody) {
    if (prodSalesLines.length === 0) {
      salesBody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:16px; color:#64748b;">Aucune vente enregistrée pour cet article.</td></tr>';
    } else {
      salesBody.innerHTML = prodSalesLines.slice(0, 50).map(({ sale, item }) => {
        const unitP = Number(item.prix_unitaire_ttc || item.prix_unitaire_ht || 0);
        const lineT = Number(item.total_ttc || (unitP * (Number(item.quantite) || 0)));
        return `
          <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${sale.id}' })" title="Double-cliquer pour ouvrir la fiche complète de la vente">
            <td>${renderSaleLink(sale, sale.invoice_number)}</td>
            <td><small>${new Date(sale.date).toLocaleDateString('fr-FR')}</small></td>
            <td>${renderClientLink(sale.client, sale.client ? sale.client.name : 'Client Comptoir')}</td>
            <td style="text-align:center;"><strong>${item.quantite}</strong></td>
            <td style="text-align:right;">${unitP.toLocaleString()} F</td>
            <td style="text-align:right;"><strong style="color:#059669;">${Math.round(lineT).toLocaleString()} F</strong></td>
          </tr>
        `;
      }).join('');
    }
  }

  if (pushHash) {
    pushAppPath(`/article/${encodeURIComponent(prod.id)}`);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function sellActiveProductFromDetail() {
  if (!activeDetailProductId) return;
  switchTab('tab-pos');
  addToPosCart(activeDetailProductId);
}
function entryActiveProductFromDetail() {
  if (!activeDetailProductId) return;
  openStockEntryForProduct(activeDetailProductId);
}
function editActiveProductFromDetail() {
  if (!activeDetailProductId) return;
  openNewProductModal(activeDetailProductId);
}
function barcodeActiveProductFromDetail() {
  if (!activeDetailProductId) return;
  openBarcodePrintModal(activeDetailProductId);
}

const stockTableCtrl = createTableController({
  tableId: 'tableStockInventory',
  tbodyId: 'tbodyStockInventory',
  infoId: 'paginationStockInfo',
  btnsId: 'paginationStockBtns',
  controllerVar: 'stockTableCtrl',
  defaultPageSize: 10,
  defaultSortField: 'name',
  emptyMessage: 'Aucun article trouvé dans l\'inventaire.',
  renderRow: (p) => {
    const buyPrice = Number(p.prix_achat_ht) || 0;
    const stockQty = Number(p.stock_actuel) || 0;
    const stockMin = Number(p.stock_mini) || 0;
    const isTile = isTileProductClient(p);
    const m2Factor = getProductM2PerCartonClient(p);
    const stockVal = Math.round(stockQty * m2Factor * buyPrice);
    const unitSuffix = isTile ? '/m²' : '';
    const isLow = stockMin > 0 && stockQty <= stockMin;
    const detailTtc = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
    const grosTtc = Number(p.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
    const isManual = isManualProduct(p);
    const emptyDash = '<span style="color:#94a3b8;">—</span>';
    return `
      <tr class="clickable-detail-row" ondblclick="navigateTo('article-detail', { id: '${p.id}' })" title="Double-cliquer pour ouvrir la fiche détaillée de l'article">
        <td>
          <strong>${p.code}</strong>
          <div style="font-size:10px; color:#0284c7; font-family:monospace;" title="Code-barres fixe Code 128"><i class="fa-solid fa-barcode"></i> ${p.barcode || p.code}</div>
        </td>
        <td>
          <div style="display:flex; align-items:center; gap:8px;">
            ${p.photo_url ? `<img src="${p.photo_url}" class="prod-thumb-sm" alt="" onclick="event.stopPropagation(); openProductPhotoLightbox('${p.photo_url}', '${String(p.name || '').replace(/'/g, "\\'")}')" title="Agrandir la photo" style="cursor:zoom-in;">` : ''}
            <div>
              ${renderProductLink(p, p.name, { showRef: false })}
              <span style="display:inline-block; margin-left:6px; font-size:9.5px; font-weight:600; padding:1px 6px; border-radius:999px; vertical-align:middle; ${isManual ? 'background:#ecfdf5; color:#047857; border:1px solid #a7f3d0;' : 'background:#f1f5f9; color:#64748b; border:1px solid #e2e8f0;'}" title="${isManual ? 'Article ajouté manuellement' : 'Article issu du catalogue initial'}">${isManual ? 'Manuel' : 'Initial'}</span>
              ${p.tile_origin ? `<span style="display:inline-block; margin-left:4px; font-size:9.5px; font-weight:700; padding:1px 6px; border-radius:999px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe;">${escapeDialogHtml(p.tile_origin)}</span>` : ''}
            </div>
          </div>
        </td>
        <td><span class="status-pill blue">${p.category_id}</span></td>
        <td>
          <small>${p.format || p.epaisseur || '-'}</small>
          ${isTile ? `<div style="font-size:10px; color:#0f766e; font-weight:600;">${formatM2Value(m2Factor)} m²/ctn</div>` : ''}
        </td>
        <td style="text-align:center;">
          ${(stockQty > 0 || stockMin > 0) ? `
            <strong style="color:${isLow ? '#dc2626' : '#059669'}; font-size:13px;">
              ${formatProductStockQty(stockQty, p)}
            </strong>
            ${isTile && stockQty > 0 ? `<div style="font-size:10px; color:#64748b;">(${formatM2Value(stockQty * m2Factor)} m²)</div>` : ''}
          ` : emptyDash}
        </td>
        <td style="text-align:center;">${stockMin > 0 ? `${stockMin} ${p.unite_stock || ''}` : emptyDash}</td>
        <td style="text-align:right; font-weight:600; color:#475569;" title="${isTile ? 'Prix d\'achat au m² (PUMP)' : 'PUMP (Coût Unitaire Moyen Pondéré)'}">${buyPrice > 0 ? `${buyPrice.toLocaleString()} F${unitSuffix}` : emptyDash}</td>
        <td style="text-align:right; font-weight:700; color:#1e3a8a;">${detailTtc > 0 ? `${detailTtc.toLocaleString()} F${unitSuffix}` : emptyDash}</td>
        <td style="text-align:right; font-weight:700; color:#0f766e;">${grosTtc > 0 ? `<span class="status-pill green" style="font-size:11px;">${grosTtc.toLocaleString()} F${unitSuffix}</span>` : emptyDash}</td>
        <td style="text-align:right;">${stockVal > 0 ? `${stockVal.toLocaleString()} F` : emptyDash}</td>
        <td style="text-align:center;">
          <div style="display:flex; gap:4px; justify-content:center;">
            <button class="btn btn-sm btn-primary" onclick="openBarcodePrintModal('${p.id}')" title="Imprimer étiquettes Code-Barres Code 128 pour cet article">
              <i class="fa-solid fa-barcode"></i>
            </button>
            ${hasPermission('stock.entry') ? `
              <button class="btn btn-sm btn-secondary" onclick="openStockEntryForProduct('${p.id}')" title="Ajouter du stock / Réception (recalcul du PUMP)">
                <i class="fa-solid fa-plus"></i>
              </button>
            ` : ''}
            ${hasPermission('products.create_edit') ? `
              <button class="btn btn-sm btn-outline-primary" onclick="openNewProductModal('${p.id}')" title="Modifier la fiche article, prix et spécifications">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
            ` : ''}
            ${isDirectorOrHigherUser() ? `
              <button class="btn btn-sm ${p.archived ? 'btn-success' : 'btn-outline-warning'}" onclick="toggleArchiveProduct('${p.id}', ${p.archived ? 'false' : 'true'}, '${String(p.name || '').replace(/'/g, "\\'")}')" title="${p.archived ? 'Restaurer cet article (réafficher en stock et en vente)' : 'Archiver cet article (masquer en vente et stock actif, conserver en historique)'}">
                <i class="fa-solid ${p.archived ? 'fa-box-open' : 'fa-box-archive'}"></i>${p.archived ? ' Restaurer' : ''}
              </button>
            ` : ''}
            ${hasPermission('products.delete') ? `
              <button class="btn btn-sm btn-danger" onclick="deleteProduct('${p.id}', '${String(p.name || '').replace(/'/g, "\\'")}')" title="Supprimer cet article">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }
});

const salesTableCtrl = createTableController({
  tableId: 'tableSalesHistory',
  tbodyId: 'tbodySalesHistory',
  infoId: 'paginationSalesInfo',
  btnsId: 'paginationSalesBtns',
  controllerVar: 'salesTableCtrl',
  defaultPageSize: 25,
  defaultSortField: 'date',
  defaultSortAsc: false,
  emptyMessage: 'Aucune vente enregistrée pour le moment.',
  renderRow: (s) => {
    const fin = computeSaleFinancialsClient(s);
    const payBadge = fin.resteClient <= 0
      ? `<span class="status-pill green">✓ Soldé</span>`
      : (fin.montantPayeClient > 0
          ? `<span class="status-pill amber">Avance</span><div style="font-size:10.5px; color:#dc2626; font-weight:700;">Reste : ${fin.resteClient.toLocaleString()} F</div>`
          : `<span class="status-pill red">À payer</span><div style="font-size:10.5px; color:#dc2626; font-weight:700;">${fin.resteClient.toLocaleString()} F</div>`);

    let delivBadge = '<span class="status-pill green">✓ Livré</span>';
    if (fin.totalItems > 0 && fin.deliveredCount < fin.totalItems) {
      if (fin.readyCount > 0 && fin.toOrderCount === 0 && fin.orderedCount === 0) {
        delivBadge = `<span class="status-pill blue">📦 Prêt (${fin.deliveredCount}/${fin.totalItems})</span>`;
      } else if (fin.orderedCount > 0) {
        delivBadge = `<span class="status-pill amber">⏳ Commandé (${fin.deliveredCount}/${fin.totalItems})</span>`;
      } else {
        delivBadge = `<span class="status-pill red">⚠️ À commander (${fin.deliveredCount}/${fin.totalItems})</span>`;
      }
    }
    const marginColor = fin.margePotentielle >= 0 ? '#0f766e' : '#dc2626';
    const marginDisplay = fin.coutAchat > 0
      ? (marginPrivacyHidden ? '<span class="revolut-dots" style="font-size:12px;">••••••</span>' : `<strong style="color:${marginColor};">${(fin.margePotentielle >= 0 ? '+' : '') + fin.margePotentielle.toLocaleString() + ' F'}</strong>`)
      : '—';
    return `
      <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${s.id}' })" title="Double-cliquer pour ouvrir le détail de la vente (articles, livraisons, marges)">
        <td>${renderSaleLink(s, s.invoice_number)}</td>
        <td><small>${new Date(s.date).toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' })}</small></td>
        <td>${renderClientLink(s.client, s.client ? s.client.name : 'Client Comptoir')}</td>
        <td><small>${renderUserLink(s.vendeur_id, s.vendeur_name || '-', s.vendeur_code || '')}</small></td>
        <td style="text-align:center;">${payBadge}</td>
        <td style="text-align:center;">${delivBadge}</td>
        <td style="text-align:right;">${marginDisplay}</td>
        <td style="text-align:right;"><strong style="color:#1e3a8a;">${fin.totalVente.toLocaleString()} F</strong></td>
        <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">
          <button class="btn btn-sm btn-outline-primary" style="padding:3px 7px; font-size:11px;" onclick="navigateTo('sale-detail', { id: '${s.id}' })" title="Voir le contenu de la vente, livraisons & marges">
            <i class="fa-solid fa-eye"></i> Détail
          </button>
          <button class="btn btn-sm btn-secondary" style="padding:3px 7px; font-size:11px;" onclick="printSaleById('${s.id}')" title="Afficher / Imprimer le reçu">
            <i class="fa-solid fa-print"></i>
          </button>
          ${isDirectorOrHigherUser() ? `
            <button class="btn btn-sm btn-outline-primary" style="padding:3px 7px; font-size:11px;" onclick="openEditSaleModal('${s.id}')" title="Modifier cette vente (Directeur+)">
              <i class="fa-solid fa-pen"></i>
            </button>
            <button class="btn btn-sm btn-outline-danger" style="padding:3px 7px; font-size:11px;" onclick="deleteSaleById('${s.id}', '${escapeHtmlAttr(s.invoice_number || s.id)}')" title="Annuler / Supprimer cette vente (Directeur+)">
              <i class="fa-solid fa-trash"></i>
            </button>
          ` : ''}
        </td>
      </tr>
    `;
  }
});

const movementsTableCtrl = createTableController({
  tableId: 'tableStockMovements',
  tbodyId: 'tbodyStockMovements',
  infoId: 'paginationMovementsInfo',
  btnsId: 'paginationMovementsBtns',
  controllerVar: 'movementsTableCtrl',
  defaultPageSize: 25,
  defaultSortField: 'date',
  defaultSortAsc: false,
  emptyMessage: 'Aucun mouvement de stock enregistré.',
  renderRow: (m) => {
    const isPositive = m.quantite > 0;
    const prodMatch = findProductRecord(m.product_id, m.product_name);
    const dblAttr = prodMatch ? `class="clickable-detail-row" ondblclick="navigateTo('article-detail', { id: '${prodMatch.id}' })" title="Double-cliquer pour ouvrir la fiche de l'article"` : '';
    return `
      <tr ${dblAttr}>
        <td><small>${new Date(m.date).toLocaleString('fr-FR')}</small></td>
        <td><span class="status-pill ${isPositive ? 'green' : (m.type === 'SORTIE_EXCEPTIONNELLE_CASSE' ? 'red' : 'amber')}">${m.type}</span></td>
        <td>${renderProductLink(m.product_id, m.product_name)}</td>
        <td style="text-align:right; font-weight:800; color:${isPositive ? '#059669' : '#dc2626'};">
          ${isPositive ? '+' : ''}${m.quantite}
        </td>
        <td><span class="status-pill gray">${escapeHtml(formatDepotLabel(m.depot_id))}</span></td>
        <td>${renderUserLink(null, m.user_name || '-')}</td>
        <td><small>${String(m.reference_document || '').startsWith('FAC-') ? renderSaleLink(null, m.reference_document) : `<strong>${escapeDialogHtml(m.reference_document || '-')}</strong>`}</small></td>
        <td><small>${m.motif || '-'}</small></td>
      </tr>
    `;
  }
});

const quotesTableCtrl = createTableController({
  tableId: 'tableQuotes',
  tbodyId: 'tbodyQuotesList',
  infoId: 'paginationQuotesInfo',
  btnsId: 'paginationQuotesBtns',
  controllerVar: 'quotesTableCtrl',
  defaultPageSize: 10,
  defaultSortField: 'date',
  defaultSortAsc: false,
  emptyMessage: 'Aucun devis créé pour le moment.',
  renderRow: (q) => {
    const itemsSummary = q.items ? q.items.map(it => `${it.quantite}x ${it.name || it.designation}`).join(', ') : '-';
    const truncatedSummary = itemsSummary.length > 45 ? itemsSummary.slice(0, 42) + '...' : itemsSummary;
    return `
      <tr class="clickable-detail-row" ondblclick="viewPrintReceipt('quote', '${q.id}')" title="Double-cliquer pour afficher le devis proforma">
        <td><strong style="color:#1e3a8a;">${q.quote_number}</strong></td>
        <td>${new Date(q.date).toLocaleDateString('fr-FR')}</td>
        <td><span class="status-pill gray">${q.validite_jours || 15} jours</span></td>
        <td>
          ${renderClientLink(q.client, q.client ? q.client.name : 'Client')}
          ${q.client && q.client.phone ? `<br><small style="color:#64748b;">📞 ${q.client.phone}</small>` : ''}
        </td>
        <td title="${itemsSummary}"><small>${truncatedSummary}</small></td>
        <td style="text-align:right;"><strong style="color:#0f766e;">${Number(q.total_ttc).toLocaleString()} FCFA</strong></td>
        <td><small>${q.vendeur_name || 'Boutique'}</small></td>
        <td>
          <span class="status-pill ${q.statut === 'CONVERTI' ? 'green' : (q.statut === 'EXPIRE' ? 'red' : 'amber')}">
            ${q.statut === 'CONVERTI' ? 'Converti' : (q.statut === 'EN_ATTENTE' ? 'En Attente' : q.statut)}
          </span>
        </td>
        <td style="text-align:center;">
          <div style="display:flex; gap:6px; justify-content:center; flex-wrap:wrap;">
            <button class="btn btn-sm btn-secondary" onclick="viewPrintReceipt('quote', '${q.id}')" title="Imprimer la Facture Proforma">
              <i class="fa-solid fa-print"></i> Proforma
            </button>
            ${q.statut !== 'CONVERTI' ? `
              <button class="btn btn-sm btn-success" onclick="convertQuoteToSale('${q.id}')" title="Encaisser en vente directe">
                <i class="fa-solid fa-bolt"></i> Vendre
              </button>
              <button class="btn btn-sm btn-warning" onclick="convertQuoteToOrder('${q.id}')" title="Passer en commande appro ou mensualités">
                <i class="fa-solid fa-truck-ramp-box"></i> Commande
              </button>
            ` : ''}
            <button class="btn btn-sm btn-danger" onclick="deleteQuote('${q.id}', '${String(q.quote_number || '').replace(/'/g, "\\'")}')" title="Supprimer ce devis">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }
});

const accountingTableCtrl = createTableController({
  tableId: 'tableAccounting',
  tbodyId: 'tbodyAccountingList',
  infoId: 'paginationAccountingInfo',
  btnsId: 'paginationAccountingBtns',
  controllerVar: 'accountingTableCtrl',
  defaultPageSize: 25,
  defaultSortField: 'date',
  defaultSortAsc: false,
  emptyMessage: 'Aucune écriture comptable trouvée.',
  renderRow: (e) => {
    const isEntree = e.type === 'ENTREE';
    const isAnnule = e.statut === 'ANNULE';
    return `
      <tr>
        <td><small>${new Date(e.date).toLocaleDateString('fr-FR')}</small></td>
        <td><strong style="color:#1e3a8a;">${e.numero_ecriture}</strong></td>
        <td>
          <strong style="${isAnnule ? 'text-decoration:line-through; color:#94a3b8;' : ''}">${e.libelle}</strong>
          ${e.notes ? `<br><small style="color:#64748b;">${e.notes}</small>` : ''}
        </td>
        <td>${renderEntityTiersLink(e.tiers)}</td>
        <td><span class="status-pill gray">${e.categorie_label || e.categorie}</span></td>
        <td>
          <small><strong>${e.compte_label || e.compte}</strong></small>
          ${e.financement_mode === 'FONDS_PROPRES_ASSOCIE' ? `<br><span class="status-pill purple" style="font-size:10px; padding:1px 5px; margin-top:2px; display:inline-block;">Fonds Propres Associé</span>` : ''}
        </td>
        <td style="text-align:right; font-weight:700; color:#059669;">
          ${isEntree && !isAnnule ? `+ ${Number(e.montant).toLocaleString()} F` : '-'}
        </td>
        <td style="text-align:right; font-weight:700; color:#dc2626;">
          ${!isEntree && !isAnnule ? `- ${Number(e.montant).toLocaleString()} F` : '-'}
        </td>
        <td><small>${e.enregistre_par}</small></td>
        <td>
          <small>${e.reference_piece || '-'}</small>
          ${e.receipt_photo_url ? (() => { window._receiptPhotosById = window._receiptPhotosById || {}; window._receiptPhotosById[e.id] = e.receipt_photo_url; return ` <button type="button" class="btn btn-xs btn-outline-primary" style="padding:1px 5px; font-size:10px;" onclick="openStoredReceiptPhoto('${escapeHtmlAttr(e.id)}', '${escapeHtmlAttr(e.libelle || e.numero_ecriture || 'Reçu')}')" title="Voir la photo du reçu"><i class="fa-solid fa-camera"></i></button>`; })() : ''}
        </td>
        <td style="text-align:center;">
          ${!isAnnule ? `
            <button class="btn btn-sm btn-secondary" onclick="deleteAccountingEntry('${e.id}')" title="Annuler cette écriture">
              <i class="fa-solid fa-ban text-danger"></i>
            </button>
          ` : `<span class="status-pill red">Annulé</span>`}
        </td>
      </tr>
    `;
  }
});

const auditTableCtrl = createTableController({
  tableId: 'tableAudit',
  tbodyId: 'tbodyAuditLogs',
  infoId: 'paginationAuditInfo',
  btnsId: 'paginationAuditBtns',
  controllerVar: 'auditTableCtrl',
  defaultPageSize: 15,
  defaultSortField: 'timestamp',
  defaultSortAsc: false,
  emptyMessage: 'Aucune trace d\'audit enregistrée.',
  renderRow: (l) => `
    <tr>
      <td><small>${new Date(l.timestamp).toLocaleString('fr-FR')}</small></td>
      <td>${renderUserLink(l.user_id, l.user_name || '-')}</td>
      <td><span class="status-pill gray">${l.user_role}</span></td>
      <td><strong>${l.action}</strong></td>
      <td>${l.details}</td>
    </tr>
  `
});

// Handlers globaux pour recherche et tri
function sortStockTable(field) { stockTableCtrl.setSort(field); }
function onStockSearchInput() { stockTableCtrl.setSearch(document.getElementById('searchStockInput').value); }
function onStockPageSizeChange() { stockTableCtrl.setPageSize(document.getElementById('pageSizeStockSelect').value); }

function sortSalesTable(field) { salesTableCtrl.setSort(field); }
function onSalesSearchInput() { salesTableCtrl.setSearch(document.getElementById('searchSalesInput').value); }
function onSalesPageSizeChange() { salesTableCtrl.setPageSize(document.getElementById('pageSizeSalesSelect').value); }
function onSalesStatusFilterChange() {
  const flt = document.getElementById('salesPaymentStatusFilter')?.value || 'all';
  if (flt === 'all') {
    salesTableCtrl.filterFn = null;
  } else {
    salesTableCtrl.filterFn = (s) => {
      const fin = computeSaleFinancialsClient(s);
      return flt === 'unpaid' ? fin.resteClient > 0 : fin.resteClient <= 0;
    };
  }
  salesTableCtrl.currentPage = 1;
  salesTableCtrl.render();
}
function printSaleById(saleId) {
  const s = completedSalesList.find(x => x.id === saleId);
  if (s) viewPrintReceipt('invoice', s);
}

function sortMovementsTable(field) { movementsTableCtrl.setSort(field); }
function onMovementsSearchInput() { movementsTableCtrl.setSearch(document.getElementById('searchMovementsInput').value); }
function onMovementsPageSizeChange() { movementsTableCtrl.setPageSize(document.getElementById('pageSizeMovementsSelect').value); }
function onStockMovementsFilterChange() {
  const flt = document.getElementById('filterMovementType').value;
  movementsTableCtrl.filterFn = flt ? (m => {
    if (flt === 'ENTREE') return m.quantite > 0;
    if (flt === 'SORTIE') return m.quantite < 0 && m.type !== 'SORTIE_EXCEPTIONNELLE_CASSE';
    if (flt === 'CASSE') return m.type === 'SORTIE_EXCEPTIONNELLE_CASSE';
    return true;
  }) : null;
  movementsTableCtrl.applyFiltersAndSort();
}

function sortQuotesTable(field) { quotesTableCtrl.setSort(field); }
function onQuotesSearchInput() { quotesTableCtrl.setSearch(document.getElementById('searchQuotesInput').value); }
function onQuotesPageSizeChange() { quotesTableCtrl.setPageSize(document.getElementById('pageSizeQuotesSelect').value); }

function sortAccountingTable(field) { accountingTableCtrl.setSort(field); }
function onAccountingSearchInput() { accountingTableCtrl.setSearch(document.getElementById('searchAccountingInput').value); }
function onAccountingPageSizeChange() { accountingTableCtrl.setPageSize(document.getElementById('pageSizeAccountingSelect').value); }

function sortAuditTable(field) { auditTableCtrl.setSort(field); }
function onAuditSearchInput() { auditTableCtrl.setSearch(document.getElementById('searchAuditInput').value); }
function onAuditPageSizeChange() { auditTableCtrl.setPageSize(document.getElementById('pageSizeAuditSelect').value); }

// ====================================================================
// 1. NAVIGATION & GESTION DES ACCÈS PAR RÔLE
// ====================================================================
function toggleMobileSidebar() {
  const sidebar = document.querySelector('.app-sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (!sidebar) return;
  const isOpen = sidebar.classList.toggle('open');
  if (backdrop) backdrop.classList.toggle('active', isOpen);
}

function closeMobileSidebar() {
  const sidebar = document.querySelector('.app-sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (sidebar) sidebar.classList.remove('open');
  if (backdrop) backdrop.classList.remove('active');
}

function getUserRolesArray(user = currentUser) {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length > 0) {
    return user.roles;
  }
  return user.role ? [user.role] : [];
}

function isRealPlatformAdmin() {
  const baseUser = realUser || currentUser;
  if (!baseUser) return false;
  return getUserRolesArray(baseUser).includes('super_admin');
}

function isPreviewingRole() {
  return Boolean(activePreviewRole && isRealPlatformAdmin());
}

function getEffectiveViewRoles(user = currentUser) {
  if (user === currentUser && isPreviewingRole()) {
    return [activePreviewRole];
  }
  return getUserRolesArray(user);
}

function getEffectiveViewRole(user = currentUser) {
  if (user === currentUser && isPreviewingRole()) {
    return activePreviewRole;
  }
  return (user && user.role) ? user.role : '';
}

function userHasRoleClient(user, roleName) {
  return getEffectiveViewRoles(user).includes(roleName);
}

function isPlatformAdminUser(user = currentUser) {
  return userHasRoleClient(user, 'super_admin');
}

function isPartnerOrHigherUser(user = currentUser) {
  const roles = getEffectiveViewRoles(user);
  return roles.some(r => ['super_admin', 'partenaire', 'admin'].includes(r));
}

function isDirectorOrHigherUser(user = currentUser) {
  const roles = getEffectiveViewRoles(user);
  return roles.some(r => ['super_admin', 'partenaire', 'admin', 'directeur'].includes(r));
}

// ====================================================================
// MATRICE CONFIGURABLE DES DROITS D'ACCÈS PAR RÔLE (PRÉREMPLIE + LIVE)
// ====================================================================
const ROLE_PERMISSIONS_CATALOG = [
  {
    group: '📦 Catalogue, Articles & Stock',
    items: [
      { key: 'products.create_edit', label: 'Créer & modifier des articles', desc: 'Désignation, prix détail/gros, stock mini, codes-barres' },
      { key: 'products.delete', label: 'Supprimer des articles', desc: 'Retirer définitivement un article du catalogue' },
      { key: 'stock.entry', label: 'Entrées & réceptions de stock', desc: 'Ajouter du stock physique et recalculer le PUMP' },
      { key: 'stock.loss', label: 'Déclarer casse / avarie', desc: 'Sorties exceptionnelles et déclassages de stock' },
      { key: 'stock.history', label: 'Consulter les mouvements de stock', desc: 'Accéder à l\'historique complet des entrées/sorties' },
      { key: 'categories.manage', label: 'Gérer les catégories de matériaux', desc: 'Créer, modifier ou supprimer les familles d\'articles' }
    ]
  },
  {
    group: '💵 Ventes, Caisse & Devis',
    items: [
      { key: 'pos.sell', label: 'Ventes au comptoir & encaissements', desc: 'Utiliser la caisse de vente directe et facturer' },
      { key: 'pos.discount', label: 'Accorder des réductions / remises', desc: 'Appliquer des déductions temporaires au comptoir' },
      { key: 'caisse.manage', label: 'Caisse du jour, dépenses & clôture', desc: 'Consulter la caisse, saisir petites dépenses et billetage' },
      { key: 'quotes.manage', label: 'Gérer les devis & proformas', desc: 'Créer, imprimer, convertir ou supprimer des devis' }
    ]
  },
  {
    group: '👥 Clients, Crédits & Fournisseurs',
    items: [
      { key: 'clients.manage', label: 'Créer & modifier clients / fournisseurs', desc: 'Enregistrer et mettre à jour les fiches contacts' },
      { key: 'clients.delete', label: 'Supprimer clients / fournisseurs', desc: 'Supprimer définitivement une fiche client ou usine' },
      { key: 'credits.collect', label: 'Encaisser les crédits & mensualités', desc: 'Enregistrer les règlements de reliquats clients' },
      { key: 'orders.manage', label: 'Commandes fournisseurs & réceptions', desc: 'Passer et réceptionner des bons de commande usine' }
    ]
  },
  {
    group: '📣 Commerciaux & Commissions',
    items: [
      { key: 'commerciaux.manage', label: 'Gérer les commerciaux & commissions', desc: 'Créer des apporteurs d\'affaires et régler leurs commissions' }
    ]
  },
  {
    group: '📊 Finances, Actionnariat & Paramètres',
    items: [
      { key: 'dashboard.view', label: 'Consulter le Tableau de Bord & KPIs', desc: 'Chiffre d\'affaires, valorisation stock et rapprochement' },
      { key: 'accounting.view', label: 'Consulter Dépenses & Comptabilité', desc: 'Accéder aux journaux de dépenses et grand livre' },
      { key: 'accounting.write', label: 'Saisir / annuler des écritures comptables', desc: 'Enregistrer recettes/dépenses ou annuler une écriture' },
      { key: 'actionnariat.view', label: 'Consulter l\'Actionnariat & parts', desc: 'Voir les apports, CCA et répartition du capital' },
      { key: 'audit.view', label: 'Consulter le Journal d\'Audit', desc: 'Accéder à la traçabilité des opérations sensibles' },
      { key: 'settings.company', label: 'Modifier l\'identité société & fiscalité', desc: 'Nom entreprise, NUI, RCCM, téléphones, comptes MoMo/OM' },
      { key: 'users.manage', label: 'Gérer les comptes utilisateurs', desc: 'Créer, modifier, réinitialiser MDP et désactiver des comptes' }
    ]
  }
];

const DEFAULT_ROLE_PERMISSIONS_CLIENT = {
  partenaire: {
    'products.create_edit': true, 'products.delete': true, 'stock.entry': true, 'stock.loss': true, 'stock.history': true, 'categories.manage': true,
    'pos.sell': true, 'pos.discount': true, 'caisse.manage': true, 'quotes.manage': true,
    'clients.manage': true, 'clients.delete': true, 'credits.collect': true, 'orders.manage': true,
    'commerciaux.manage': true,
    'dashboard.view': true, 'accounting.view': true, 'accounting.write': true, 'actionnariat.view': true, 'audit.view': true, 'settings.company': true, 'users.manage': true
  },
  directeur: {
    'products.create_edit': true, 'products.delete': false, 'stock.entry': true, 'stock.loss': true, 'stock.history': true, 'categories.manage': true,
    'pos.sell': true, 'pos.discount': true, 'caisse.manage': true, 'quotes.manage': true,
    'clients.manage': true, 'clients.delete': false, 'credits.collect': true, 'orders.manage': true,
    'commerciaux.manage': true,
    'dashboard.view': true, 'accounting.view': false, 'accounting.write': false, 'actionnariat.view': false, 'audit.view': false, 'settings.company': true, 'users.manage': false
  },
  employe: {
    'products.create_edit': true, 'products.delete': false, 'stock.entry': true, 'stock.loss': false, 'stock.history': false, 'categories.manage': false,
    'pos.sell': true, 'pos.discount': true, 'caisse.manage': true, 'quotes.manage': true,
    'clients.manage': true, 'clients.delete': false, 'credits.collect': true, 'orders.manage': true,
    'commerciaux.manage': false,
    'dashboard.view': false, 'accounting.view': false, 'accounting.write': false, 'actionnariat.view': false, 'audit.view': false, 'settings.company': false, 'users.manage': false
  },
  commercial: {
    'products.create_edit': false, 'products.delete': false, 'stock.entry': false, 'stock.loss': false, 'stock.history': false, 'categories.manage': false,
    'pos.sell': false, 'pos.discount': false, 'caisse.manage': false, 'quotes.manage': false,
    'clients.manage': false, 'clients.delete': false, 'credits.collect': false, 'orders.manage': false,
    'commerciaux.manage': false,
    'dashboard.view': false, 'accounting.view': false, 'accounting.write': false, 'actionnariat.view': false, 'audit.view': false, 'settings.company': false, 'users.manage': false
  }
};

let rolePermissionsMatrix = JSON.parse(JSON.stringify(DEFAULT_ROLE_PERMISSIONS_CLIENT));

function syncRolePermissionsFromCompany() {
  const saved = (companySettings && companySettings.role_permissions && typeof companySettings.role_permissions === 'object')
    ? companySettings.role_permissions
    : {};
  const merged = {};
  Object.keys(DEFAULT_ROLE_PERMISSIONS_CLIENT).forEach(role => {
    merged[role] = { ...DEFAULT_ROLE_PERMISSIONS_CLIENT[role] };
    if (saved[role] && typeof saved[role] === 'object') {
      Object.keys(DEFAULT_ROLE_PERMISSIONS_CLIENT[role]).forEach(k => {
        if (typeof saved[role][k] === 'boolean') merged[role][k] = saved[role][k];
      });
    }
  });
  rolePermissionsMatrix = merged;
}

function hasPermission(permKey, user = currentUser) {
  if (!user) return false;
  const roles = getEffectiveViewRoles(user);
  if (roles.includes('super_admin')) return true;
  return roles.some(r => {
    const mapped = (r === 'admin') ? 'partenaire' : r;
    return Boolean(rolePermissionsMatrix[mapped] && rolePermissionsMatrix[mapped][permKey] === true);
  });
}

function canAccessTab(tabId) {
  if (!currentUser) return false;
  if (tabId === 'tab-user-detail') return true;
  if (isPlatformAdminUser()) return true;
  if (tabId === 'tab-settings-permissions') return false;
  if (tabId === 'tab-commerciaux') return true;
  const effRole = getEffectiveViewRole();
  if (effRole === 'commercial') {
    const commercialMap = {
      'tab-caisse': hasPermission('caisse.manage'),
      'tab-pos': hasPermission('pos.sell'),
      'tab-orders': hasPermission('orders.manage'),
      'tab-partners': hasPermission('clients.manage') || hasPermission('credits.collect'),
      'tab-suppliers': hasPermission('clients.manage') || hasPermission('orders.manage') || hasPermission('stock.entry'),
      'tab-stock': hasPermission('stock.entry') || hasPermission('products.create_edit'),
      'tab-quotes': hasPermission('quotes.manage'),
      'tab-whatsapp': hasPermission('pos.sell') || hasPermission('clients.manage') || hasPermission('quotes.manage'),
      'tab-sales-history': hasPermission('pos.sell'),
      'tab-stock-history': hasPermission('stock.history'),
      'tab-actionnariat': hasPermission('actionnariat.view'),
      'tab-entrees': hasPermission('caisse.manage') || hasPermission('pos.sell') || hasPermission('accounting.view') || hasPermission('dashboard.view'),
      'tab-depenses': hasPermission('caisse.manage') || hasPermission('pos.sell') || hasPermission('accounting.view') || hasPermission('dashboard.view'),
      'tab-comptabilite': hasPermission('accounting.view'),
      'tab-dashboard': hasPermission('dashboard.view'),
      'tab-audit': hasPermission('audit.view'),
      'tab-settings': hasPermission('settings.company') || hasPermission('categories.manage') || hasPermission('users.manage'),
      'tab-settings-company': hasPermission('settings.company'),
      'tab-settings-referentiels': hasPermission('settings.company'),
      'tab-settings-categories': hasPermission('categories.manage'),
      'tab-settings-users': hasPermission('users.manage')
    };
    return Boolean(commercialMap[tabId]);
  }

  switch (tabId) {
    case 'tab-caisse': return hasPermission('caisse.manage');
    case 'tab-pos': return hasPermission('pos.sell');
    case 'tab-orders': return hasPermission('orders.manage');
    case 'tab-partners': return hasPermission('clients.manage') || hasPermission('credits.collect');
    case 'tab-suppliers': return hasPermission('clients.manage') || hasPermission('orders.manage') || hasPermission('stock.entry');
    case 'tab-stock': return true;
    case 'tab-quotes': return hasPermission('quotes.manage');
    case 'tab-whatsapp': return hasPermission('pos.sell') || hasPermission('clients.manage') || hasPermission('quotes.manage');
    case 'tab-sales-history': return hasPermission('pos.sell') || hasPermission('caisse.manage') || hasPermission('dashboard.view');
    case 'tab-stock-history': return hasPermission('stock.history');
    case 'tab-actionnariat': return hasPermission('actionnariat.view');
    case 'tab-entrees': return hasPermission('caisse.manage') || hasPermission('pos.sell') || hasPermission('accounting.view') || hasPermission('dashboard.view');
    case 'tab-depenses': return hasPermission('caisse.manage') || hasPermission('pos.sell') || hasPermission('accounting.view') || hasPermission('dashboard.view');
    case 'tab-comptabilite': return hasPermission('accounting.view');
    case 'tab-dashboard': return hasPermission('dashboard.view');
    case 'tab-audit': return hasPermission('audit.view');
    case 'tab-settings': return hasPermission('settings.company') || hasPermission('categories.manage') || hasPermission('users.manage');
    case 'tab-settings-company': return hasPermission('settings.company');
    case 'tab-settings-referentiels': return hasPermission('settings.company');
    case 'tab-settings-categories': return hasPermission('categories.manage');
    case 'tab-settings-users': return hasPermission('users.manage');
    default: return true;
  }
}

function renderRoleBadgesHtml(user) {
  const roles = getUserRolesArray(user);
  if (roles.length === 0) {
    return '<span class="status-pill gray" style="font-size:10.5px;">Aucun rôle (bloqué)</span>';
  }
  return roles.map(r => {
    const m = getRoleDisplayMeta(r);
    return `<span class="status-pill ${m.badgeClass}" style="font-size:10.5px; font-weight:700; margin-right:4px; margin-bottom:2px;">${m.label}</span>`;
  }).join('');
}

function getRoleDisplayMeta(role) {
  switch (role) {
    case 'super_admin':
      return { label: 'Admin Plateforme', shortTag: 'Admin Plateforme', avatarClass: 'admin', badgeClass: 'purple', color: '#dc2626', icon: 'fa-shield-halved text-danger' };
    case 'partenaire':
    case 'admin':
      return { label: 'Partenaire / Actionnaire', shortTag: 'Partenaire', avatarClass: 'admin', badgeClass: 'purple', color: '#7c3aed', icon: 'fa-crown text-warning' };
    case 'directeur':
      return { label: 'Directeur Boutique', shortTag: 'Directeur', avatarClass: 'employe', badgeClass: 'blue', color: '#1d4ed8', icon: 'fa-briefcase text-primary' };
    case 'commercial':
      return { label: 'Commercial / Prescripteur', shortTag: 'Commercial', avatarClass: 'commercial', badgeClass: 'amber', color: '#059669', icon: 'fa-handshake text-info' };
    default:
      return { label: 'Employé(e) Boutique', shortTag: 'Employé', avatarClass: 'employe', badgeClass: 'green', color: '#0284c7', icon: 'fa-user-check text-success' };
  }
}

const NAV_GROUPS_CONFIG = {
  ventes: {
    sidebarTab: 'tab-pos',
    tabs: [
      { id: 'tab-pos', label: 'Vendre', icon: 'fa-cash-register' },
      { id: 'tab-sales-history', label: 'Historique des Ventes', icon: 'fa-receipt' },
      { id: 'tab-quotes', label: 'Devis & Proformas', icon: 'fa-file-invoice' }
    ]
  },
  stocks: {
    sidebarTab: 'tab-stock',
    tabs: [
      { id: 'tab-stock', label: 'Inventaire Stock', icon: 'fa-boxes-stacked' },
      { id: 'tab-stock-history', label: 'Mouvements de Stock', icon: 'fa-clock-rotate-left' }
    ]
  },
  contacts: {
    sidebarTab: 'tab-partners',
    tabs: [
      { id: 'tab-partners', label: 'Clients & Crédits', icon: 'fa-users' },
      { id: 'tab-suppliers', label: 'Fournisseurs & Usines', icon: 'fa-industry' },
      { id: 'tab-commerciaux', label: 'Commerciaux', icon: 'fa-user-tie' }
    ]
  },
  finance: {
    sidebarTab: 'tab-dashboard',
    tabs: [
      { id: 'tab-dashboard', label: 'KPIs & Pilotage', icon: 'fa-chart-line' },
      { id: 'tab-comptabilite', label: 'Comptabilité', icon: 'fa-book-bookmark' },
      { id: 'tab-actionnariat', label: 'Actionnariat', icon: 'fa-handshake' },
      { id: 'tab-audit', label: 'Audit', icon: 'fa-shield-halved' }
    ]
  }
};

function getNavGroupForTab(tabId) {
  for (const [key, cfg] of Object.entries(NAV_GROUPS_CONFIG)) {
    if (cfg.tabs.some(t => t.id === tabId)) return { key, ...cfg };
  }
  return null;
}

function openContactsGroupTab() {
  const grp = NAV_GROUPS_CONFIG.contacts;
  const firstAllowed = grp.tabs.find(t => canAccessTab(t.id));
  switchTab(firstAllowed ? firstAllowed.id : 'tab-partners');
}

function openFinanceGroupTab() {
  const grp = NAV_GROUPS_CONFIG.finance;
  const firstAllowed = grp.tabs.find(t => canAccessTab(t.id));
  switchTab(firstAllowed ? firstAllowed.id : 'tab-dashboard');
}

function renderWorkspaceSubnav(activeTabId) {
  const bar = document.getElementById('workspaceSubnavBar');
  if (!bar) return;
  const grp = getNavGroupForTab(activeTabId);
  if (!grp) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }
  const allowedTabs = grp.tabs.filter(t => canAccessTab(t.id));
  if (allowedTabs.length <= 1) {
    bar.style.display = 'none';
    bar.innerHTML = '';
    return;
  }
  bar.style.display = 'flex';
  bar.innerHTML = allowedTabs.map(t => `
    <button type="button" class="ws-subnav-pill ${t.id === activeTabId ? 'active' : ''}" onclick="switchTab('${t.id}')">
      <i class="fa-solid ${t.icon}"></i>
      <span>${t.label}</span>
    </button>
  `).join('');
}

function updateMobileBottomNavActive(tabId) {
  const nav = document.getElementById('mobileBottomNav');
  if (!nav) return;
  const grp = getNavGroupForTab(tabId);
  const resolved = grp ? grp.sidebarTab : tabId;
  nav.querySelectorAll('.mbn-item').forEach(btn => {
    const t = btn.getAttribute('data-mbn-tab');
    if (t === 'menu') {
      btn.classList.remove('active');
    } else {
      btn.style.display = canAccessTab(t) ? 'flex' : 'none';
      btn.classList.toggle('active', t === resolved);
    }
  });
}

function switchTab(tabId, preserveSubView = false) {
  closeMobileSidebar();

  // Garde-fous d'accès dynamiques selon la matrice des droits d'accès (respecte l'aperçu de rôle)
  const effectiveRole = getEffectiveViewRole();
  if (currentUser && !canAccessTab(tabId)) {
    const fallbackTab = effectiveRole === 'commercial' ? 'tab-commerciaux' : (canAccessTab('tab-caisse') ? 'tab-caisse' : 'tab-stock');
    if (tabId !== fallbackTab) {
      showAppToast("Accès non autorisé", "Votre rôle actuel ne dispose pas des droits requis pour accéder à cette section.", "warning", 3500);
      tabId = fallbackTab;
    }
  }

  document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.sidebar-nav .nav-item').forEach(el => el.classList.remove('active'));

  const targetPane = document.getElementById(tabId);
  if (targetPane) targetPane.classList.add('active');

  const navGroup = getNavGroupForTab(tabId);
  const sidebarTabKey = tabId.startsWith('tab-settings-')
    ? 'tab-settings'
    : (navGroup ? navGroup.sidebarTab : tabId);
  const targetBtn = document.querySelector(`.sidebar-nav [data-tab="${sidebarTabKey}"]`);
  if (targetBtn) targetBtn.classList.add('active');

  renderWorkspaceSubnav(tabId);
  updateMobileBottomNavActive(tabId);

  const isComm = currentUser && effectiveRole === 'commercial';
  const titles = {
    'tab-pos': '⚡ Vendre',
    'tab-orders': '🚚 Commandes Fournisseurs & Approvisionnements',
    'tab-commerciaux': isComm ? '🤝 Mon Espace Commercial & Commissions' : '🤝 Commerciaux & Apporteurs d\'Affaires',
    'tab-quotes': '📜 Devis & Factures Proformas',
    'tab-whatsapp': '💬 WhatsApp & Campagnes Commerciales',
    'tab-stock': '📦 Gestion des stocks',
    'tab-sales-history': '🧾 Historique des Ventes & Encaissements',
    'tab-stock-history': '📦 Mouvements & Historique de Stock',
    'tab-caisse': '💵 Caisse & Règlements Journaliers',
    'tab-partners': '👥 Clients, Crédits & Mensualités',
    'tab-suppliers': '🏭 Fournisseurs & Usines Partenaires',
    'tab-actionnariat': '🤝 Actionnariat & Contributions des Partenaires',
    'tab-entrees': '📥 Entrées de Trésorerie (Ventes & Recettes)',
    'tab-depenses': '📤 Sorties de Trésorerie (Dépenses, Fournisseurs & Caisse)',
    'tab-comptabilite': '📒 Comptabilité Générale & Trésorerie',
    'tab-dashboard': '📊 Tableau de Bord & Indicateurs',
    'tab-audit': '🛡️ Journal d\'Audit & Contrôle',
    'tab-settings': '⚙️ Paramètres & Administration',
    'tab-settings-company': '🏢 Identité Société & Fiscalité',
    'tab-settings-referentiels': '📋 Listes, Dépôts & Référentiels',
    'tab-settings-categories': '📦 Catégories de Matériaux',
    'tab-settings-users': '👥 Comptes Utilisateurs & Rôles',
    'tab-settings-permissions': '🔐 Droits d\'Accès par Rôle',
    'tab-user-detail': '👤 Fiche Profil & Parrainage'
  };
  document.getElementById('topBarTitle').innerText = titles[tabId] || getCompanyDisplayName();

  // Afficher le bouton Panier dans la topbar uniquement sur l'écran Vendre
  const topbarCartBtn = document.getElementById('btnTopbarPosCart');
  if (topbarCartBtn) topbarCartBtn.style.display = (tabId === 'tab-pos') ? 'inline-flex' : 'none';

  if (tabId === 'tab-pos') {
    loadPosCatalog();
    if (typeof initPosCartSessionsIfNeeded === 'function') initPosCartSessionsIfNeeded();
  }
  if (tabId === 'tab-orders') loadSupplierOrders();
  if (tabId === 'tab-commerciaux') {
    if (!preserveSubView && typeof showCommerciauxGlobalList === 'function') {
      showCommerciauxGlobalList();
    }
    loadCommerciaux();
  }
  if (tabId === 'tab-quotes') loadQuotes();
  if (tabId === 'tab-whatsapp') refreshWhatsappHub();
  if (tabId === 'tab-stock') {
    if (!preserveSubView) {
      const stockHeader = document.getElementById('stockListScreenHeader');
      const listWrap = document.getElementById('viewStockListContainer');
      const detailView = document.getElementById('viewStockProductDetail');
      if (stockHeader) stockHeader.style.display = 'flex';
      if (listWrap) listWrap.style.display = 'block';
      if (detailView) detailView.style.display = 'none';
    }
    loadStockInventory();
    loadStockMovements();
  }
  if (tabId === 'tab-sales-history') {
    if (!preserveSubView) {
      const listWrap = document.getElementById('viewSalesHistoryList');
      const detailView = document.getElementById('viewSaleDetail');
      if (listWrap) listWrap.style.display = 'block';
      if (detailView) detailView.style.display = 'none';
    }
    loadSalesHistory();
    loadSupplierOrders();
  }
  if (tabId === 'tab-stock-history') loadStockMovements();
  if (tabId === 'tab-caisse') loadDailyCash();
  if (tabId === 'tab-partners') {
    if (!preserveSubView) {
      const listHeader = document.getElementById('partnersListScreenHeader');
      const subtabsBar = document.getElementById('partnersSubtabsBar');
      const detailView = document.getElementById('viewPartnersClientDetail');
      if (detailView && detailView.style.display !== 'none') {
        detailView.style.display = 'none';
        if (listHeader) listHeader.style.display = 'flex';
        if (subtabsBar) subtabsBar.style.display = 'flex';
        const cliView = document.getElementById('viewPartnersClients');
        if (cliView) cliView.style.display = 'block';
      }
    }
    loadClients();
    loadClientCredits();
  }
  if (tabId === 'tab-suppliers') {
    if (!preserveSubView) {
      const supHeader = document.getElementById('suppliersListScreenHeader');
      const listView = document.getElementById('viewPartnersSuppliers');
      const detailView = document.getElementById('viewPartnersSupplierDetail');
      if (supHeader) supHeader.style.display = 'flex';
      if (listView) listView.style.display = 'block';
      if (detailView) detailView.style.display = 'none';
    }
    loadSuppliers();
  }
  if (tabId === 'tab-actionnariat') loadActionnariatTab();
  if (tabId === 'tab-entrees') loadEntreesTab();
  if (tabId === 'tab-depenses') loadExpensesTab();
  if (tabId === 'tab-comptabilite') loadAccounting();
  if (tabId === 'tab-dashboard') loadDashboard();
  if (tabId === 'tab-audit') loadAuditLogs();
  if (tabId === 'tab-settings') renderSettingsHub();
  if (tabId === 'tab-settings-company') populateSettingsForm();
  if (tabId === 'tab-settings-referentiels') renderReferentielsSettingsPage();
  if (tabId === 'tab-settings-categories') loadCategoriesSettings();
  if (tabId === 'tab-settings-users') { cancelEditUser(); renderUsersManagementSection(); }
  if (tabId === 'tab-settings-permissions') renderPermissionsMatrixPage();

  // Support vraies URLs individuelles (History API sans #) et bouton Retour natif du navigateur
  const routeAliases = {
    'tab-caisse': '/caisse',
    'tab-pos': '/vendre',
    'tab-orders': '/commandes',
    'tab-commerciaux': '/commerciaux',
    'tab-quotes': '/devis',
    'tab-whatsapp': '/whatsapp',
    'tab-stock': '/stock',
    'tab-sales-history': '/historique-ventes',
    'tab-stock-history': '/historique-stock',
    'tab-partners': '/clients',
    'tab-suppliers': '/fournisseurs',
    'tab-actionnariat': '/actionnariat',
    'tab-entrees': '/entrees',
    'tab-depenses': '/sorties',
    'tab-comptabilite': '/comptabilite',
    'tab-dashboard': '/pilotage',
    'tab-audit': '/audit',
    'tab-settings': '/parametres',
    'tab-settings-company': '/parametres-societe',
    'tab-settings-referentiels': '/parametres-listes',
    'tab-settings-categories': '/parametres-categories',
    'tab-settings-users': '/parametres-utilisateurs',
    'tab-settings-permissions': '/parametres-droits'
  };
  const targetPath = routeAliases[tabId] || ('/' + tabId);
  if (!isRestoringFromPopState && !preserveSubView && window.location.pathname !== targetPath) {
    pushAppPath(targetPath);
  }
}

function getCompanyDisplayName() {
  return (companySettings && companySettings.name && companySettings.name.trim()) ? companySettings.name.trim() : 'GRUND MATERIALS';
}

function applyCompanyBranding(comp) {
  if (!comp) return;
  const companyName = (comp.name && comp.name.trim()) ? comp.name.trim() : 'GRUND MATERIALS';
  document.title = `${companyName} — Gestion Boutique & Matériaux`;

  const elSidebarName = document.getElementById('sidebarCompanyName');
  if (elSidebarName) elSidebarName.innerText = companyName;

  const elFooterCompany = document.getElementById('sidebarFooterCompany');
  if (elFooterCompany) elFooterCompany.innerText = `${companyName} • Douala`;

  const elShowroomPhone = document.getElementById('cardShowroomPhone');
  if (elShowroomPhone && comp.phone) elShowroomPhone.innerText = comp.phone.split('/')[0].trim();

  const elCardSlogan = document.getElementById('cardBrandSlogan');
  if (elCardSlogan && comp.slogan) elCardSlogan.innerText = comp.slogan;

  document.querySelectorAll('.dynamic-company-name').forEach(el => {
    el.innerText = companyName;
  });

  const elRate = document.getElementById('headerEurRate');
  if (elRate && comp.eur_rate) {
    elRate.innerText = Number(comp.eur_rate).toLocaleString();
  }
}

async function loadCompany() {
  const res = await api('/api/company');
  if (res.success && res.company) {
    companySettings = res.company;
    syncRolePermissionsFromCompany();
    syncReferentielsFromCompany();
    if (typeof syncWhatsappConfigFromCompany === 'function') syncWhatsappConfigFromCompany();
    applyCompanyBranding(companySettings);
    populateSettingsForm();
    applyReferentielsToAllDropdowns();
  }
}

async function loadUsers() {
  const res = await api('/api/users');
  if (res.success && res.users) {
    usersList = res.users;
    // Rafraîchir les infos du currentUser sans jamais l'écraser par un autre utilisateur
    if (currentUser) {
      const refreshed = usersList.find(u => u.id === currentUser.id);
      if (refreshed) currentUser = { ...currentUser, ...refreshed };
    }
    updateUserSelectDropdowns();
    applyRolePermissions();
  }
}

function updateUserSelectDropdowns() {
  if (!currentUser && usersList && usersList.length > 0) {
    currentUser = usersList[0];
  }
  if (!currentUser) return;

  // Calcul des initiales (ex: Béatrice FOTSO -> BF)
  const nameParts = (currentUser.name || 'U').split(' ').filter(Boolean);
  const initials = nameParts.length >= 2 
    ? (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase()
    : (nameParts[0].substring(0, 2)).toUpperCase();

  // Déterminer l'affichage : on conserve toujours l'identité réelle du Super Admin, en indiquant la vue simulée si active
  const effRole = getEffectiveViewRole();
  const realMeta = getRoleDisplayMeta(currentUser.role);
  const viewMeta = getRoleDisplayMeta(effRole);
  const roleType = realMeta.avatarClass;
  const roleText = isPreviewingRole() ? `👁️ Vue : ${viewMeta.shortTag}` : realMeta.label;
  const roleBadgeClass = isPreviewingRole() ? viewMeta.badgeClass : realMeta.badgeClass;

  // Mise à jour de l'avatar Top Bar
  const circleTop = document.getElementById('topbarAvatarCircle');
  if (circleTop) {
    circleTop.className = `avatar-circle ${roleType}`;
  }
  const initSpan = document.getElementById('topbarAvatarInitials');
  if (initSpan) initSpan.innerText = initials;

  const nameSpan = document.getElementById('topbarAvatarName');
  if (nameSpan) nameSpan.innerText = currentUser.name;

  const roleSpan = document.getElementById('topbarAvatarRole');
  if (roleSpan) roleSpan.innerText = roleText;

  // Mise à jour du Popover Profil
  const popCircle = document.getElementById('popoverAvatarCircle');
  if (popCircle) {
    popCircle.className = `popover-avatar-lg ${roleType}`;
    popCircle.innerText = initials;
  }
  const popName = document.getElementById('popoverUserName');
  if (popName) popName.innerText = currentUser.name;

  const popBadge = document.getElementById('popoverUserBadge');
  if (popBadge) {
    popBadge.innerText = realMeta.label;
    popBadge.className = `status-pill ${realMeta.badgeClass}`;
  }

  const popPhone = document.getElementById('popoverUserPhone');
  if (popPhone) popPhone.innerText = currentUser.phone || '';

  const popEmail = document.getElementById('popoverUserEmail');
  if (popEmail) {
    if (currentUser.email) {
      popEmail.innerHTML = `<i class="fa-solid fa-envelope"></i> ${escapeDialogHtml(currentUser.email)}`;
      popEmail.style.display = 'block';
    } else {
      popEmail.textContent = '';
      popEmail.style.display = 'none';
    }
  }

  const popSub = document.getElementById('popoverUserSub');
  if (popSub) {
    popSub.innerText = isPreviewingRole()
      ? `Aperçu actif : Vue ${viewMeta.label} (rôle principal maintenu)`
      : (currentUser.roleLabel || '');
  }

  // Bannière code parrainage personnel (chaque utilisateur est commercial / apporteur)
  const commBanner = document.getElementById('popoverCommercialCard');
  const commCode = document.getElementById('popoverCommCode');
  if (currentUser && currentUser.code_promo) {
    if (commBanner) commBanner.style.display = 'block';
    if (commCode) commCode.innerText = currentUser.code_promo;
  } else {
    if (commBanner) commBanner.style.display = 'none';
  }

  // Sélecteur de VUE PAR RÔLE : STRICTEMENT RÉSERVÉ AU SUPER ADMIN AUTHENTIFIÉ
  // Le Super Admin conserve son compte et son rôle principal, sans usurper le compte d'un autre utilisateur
  const switchSection = document.getElementById('popoverSwitchProfileSection');
  const listContainer = document.getElementById('popoverUsersList');
  const allowRolePreview = isRealPlatformAdmin();
  if (switchSection) {
    switchSection.style.display = allowRolePreview ? 'block' : 'none';
  }
  if (listContainer && allowRolePreview) {
    listContainer.innerHTML = '';
    const currentViewKey = activePreviewRole || '';
    ROLE_PREVIEW_OPTIONS.forEach(opt => {
      const isCur = opt.role === currentViewKey;
      const item = document.createElement('div');
      item.className = `popover-user-item ${isCur ? 'active' : ''}`;
      item.onclick = () => {
        setRolePreview(opt.role);
        const popover = document.getElementById('profileDropdownPopover');
        if (popover) popover.style.display = 'none';
        const chevron = document.getElementById('topbarAvatarChevron');
        if (chevron) chevron.style.transform = 'rotate(0deg)';
      };
      item.innerHTML = `
        <div style="display:flex; align-items:center; gap:9px; min-width:0;">
          <div style="width:28px; height:28px; border-radius:9px; background:${opt.color}; color:white; font-size:12px; display:flex; align-items:center; justify-content:center; flex-shrink:0;">
            <i class="fa-solid ${opt.icon}"></i>
          </div>
          <div style="min-width:0;">
            <div style="font-weight:700; font-size:12px; line-height:1.25;">${opt.label}</div>
            <div style="font-size:10px; color:#64748b; line-height:1.25;">${opt.sub}</div>
          </div>
        </div>
        ${isCur ? '<i class="fa-solid fa-circle-check text-primary" style="font-size:14px; flex-shrink:0;"></i>' : ''}
      `;
      listContainer.appendChild(item);
    });
  } else if (listContainer) {
    listContainer.innerHTML = '';
  }

  // Support rétrocompatible pour d'anciens sélecteurs si présents
  const sidebarSel = document.getElementById('activeUserSelect');
  const topbarSel = document.getElementById('topBarUserSelect');
  [sidebarSel, topbarSel].forEach(sel => {
    if (sel) {
      sel.innerHTML = '';
      usersList.forEach(u => {
        const opt = document.createElement('option');
        opt.value = u.id;
        opt.innerText = `${u.name} [${u.role}]`;
        if (currentUser && u.id === currentUser.id) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.value = currentUser.id;
    }
  });
}

function toggleProfilePopover(e) {
  if (e) e.stopPropagation();
  const popover = document.getElementById('profileDropdownPopover');
  if (!popover) return;
  const isShown = popover.style.display !== 'none';
  popover.style.display = isShown ? 'none' : 'block';
  const chevron = document.getElementById('topbarAvatarChevron');
  if (chevron) {
    chevron.style.transform = isShown ? 'rotate(0deg)' : 'rotate(180deg)';
  }
}

// Fermer le popover au clic en dehors
document.addEventListener('click', (e) => {
  const container = document.getElementById('topbarProfileContainer');
  const popover = document.getElementById('profileDropdownPopover');
  if (popover && popover.style.display !== 'none') {
    if (!container || !container.contains(e.target)) {
      popover.style.display = 'none';
      const chevron = document.getElementById('topbarAvatarChevron');
      if (chevron) chevron.style.transform = 'rotate(0deg)';
    }
  }
});

function openProfileEditModal() {
  const popover = document.getElementById('profileDropdownPopover');
  if (popover) popover.style.display = 'none';
  const chevron = document.getElementById('topbarAvatarChevron');
  if (chevron) chevron.style.transform = 'rotate(0deg)';

  if (!currentUser) return;
  document.getElementById('inputProfileName').value = currentUser.name || '';
  const emailEl = document.getElementById('inputProfileEmail');
  if (emailEl) emailEl.value = currentUser.email || '';
  document.getElementById('inputProfilePhone').value = currentUser.phone || '';
  document.getElementById('inputProfilePin').value = currentUser.pin || '';
  const curPassEl = document.getElementById('inputProfileCurPass');
  const newPassEl = document.getElementById('inputProfileNewPass');
  if (curPassEl) curPassEl.value = '';
  if (newPassEl) newPassEl.value = '';

  const commBox = document.getElementById('commercialProfileDetails');
  const commCodeDisplay = document.getElementById('profileCodePromoDisplay');
  if (currentUser.role === 'commercial' && currentUser.code_promo) {
    commBox.style.display = 'block';
    commCodeDisplay.innerText = currentUser.code_promo;
  } else {
    commBox.style.display = 'none';
  }

  const modal = document.getElementById('modalEditProfile');
  if (modal) modal.style.display = 'flex';
}

function closeProfileEditModal() {
  const modal = document.getElementById('modalEditProfile');
  if (modal) modal.style.display = 'none';
}

async function saveUserProfile(e) {
  e.preventDefault();
  const name = document.getElementById('inputProfileName').value.trim();
  const email = (document.getElementById('inputProfileEmail')?.value || '').trim();
  const phone = document.getElementById('inputProfilePhone').value.trim();
  const pin = document.getElementById('inputProfilePin').value.trim();
  const current_password = document.getElementById('inputProfileCurPass')?.value || '';
  const new_password = (document.getElementById('inputProfileNewPass')?.value || '').trim();

  if (!name) {
    showAppToast("Champ requis", "Le nom est obligatoire.", "warning");
    return;
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showAppToast("E-mail invalide", "Veuillez saisir une adresse e-mail valide (ou laisser vide).", "warning");
    return;
  }
  if (new_password) {
    const pol = evaluateStrongPasswordClient(new_password);
    if (!pol.valid) {
      showAppToast("Mot de passe trop faible", pol.message, "warning", 4500);
      return;
    }
  }

  const payload = { name, email, phone, pin };
  if (new_password) {
    payload.current_password = current_password;
    payload.new_password = new_password;
  }

  const res = await api('/api/users/profile', 'PUT', payload);

  if (res.success && res.user) {
    currentUser = { ...currentUser, ...res.user };
    if (realUser && realUser.id === currentUser.id) {
      realUser = { ...realUser, ...res.user };
    }
    const uIdx = usersList.findIndex(u => u.id === currentUser.id);
    if (uIdx !== -1) usersList[uIdx] = { ...usersList[uIdx], ...res.user };

    if (currentUser.role === 'commercial') {
      await loadCommerciaux();
    }

    updateUserSelectDropdowns();
    closeProfileEditModal();
    showAppToast("Profil Mis à Jour", new_password ? "Profil et mot de passe enregistrés avec succès." : "Vos informations personnelles ont été enregistrées.", "success", 4000);
  } else {
    showAppToast("Erreur", res.message || "Erreur lors de la mise à jour du profil.", "error", 4500);
  }
}

async function switchActiveUser(userId) {
  if (!canSwitchProfile) {
    showAppToast("Accès réservé", "Seul l'Administrateur de Plateforme peut basculer de profil.", "error", 3500);
    return;
  }

  const res = await api('/api/auth/impersonate', 'POST', { target_user_id: userId });
  if (!res.success || !res.user) {
    showAppToast("Bascule refusée", res.message || "Impossible de basculer vers ce profil.", "error", 4000);
    return;
  }

  currentUser = res.user;
  realUser = res.realUser || realUser;
  isImpersonating = Boolean(res.isImpersonating);
  canSwitchProfile = Boolean(res.canSwitchProfile);
  stockAlertDismissed = false;

  updateImpersonationBanner();
  updateUserSelectDropdowns();
  applyRolePermissions();
  showUserSwitchToast(currentUser);

  // Redirection / rafraîchissement automatique par profil
  const activePane = document.querySelector('.tab-pane.active');
  const activeTabId = activePane ? activePane.id : '';
  if (currentUser.role === 'employe') {
    switchTab('tab-caisse');
  } else if (currentUser.role === 'commercial') {
    switchTab('tab-commerciaux');
  } else if (currentUser.role === 'directeur') {
    if (['tab-actionnariat', 'tab-comptabilite', 'tab-audit', 'tab-settings-users'].includes(activeTabId)) {
      switchTab('tab-dashboard');
    } else if (activeTabId === 'tab-entrees') {
      loadEntreesTab();
    } else if (activeTabId === 'tab-depenses') {
      loadExpensesTab();
    } else if (activeTabId === 'tab-settings') {
      renderSettingsHub();
    }
  } else if (isPartnerOrHigherUser()) {
    if (activeTabId === 'tab-actionnariat') loadActionnariatTab();
    if (activeTabId === 'tab-entrees') loadEntreesTab();
    if (activeTabId === 'tab-depenses') loadExpensesTab();
    if (activeTabId === 'tab-comptabilite') loadAccounting();
    if (activeTabId === 'tab-settings') renderSettingsHub();
    if (activeTabId === 'tab-settings-users') renderUsersManagementSection();
  }
}

function showUserSwitchToast(user) {
  const existing = document.querySelector('.user-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'user-toast';
  const meta = getRoleDisplayMeta(user.role);
  const iconClass = meta.icon;
  const roleTitle = user.roleLabel || meta.label;

  toast.innerHTML = `
    <i class="fa-solid ${iconClass}" style="font-size:18px;"></i>
    <div>
      <div style="font-weight:700; font-size:13px;">Profil actif : ${user.name}</div>
      <div style="font-size:11px; color:#94a3b8;">${roleTitle}</div>
    </div>
  `;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = 'opacity 0.5s ease';
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 500);
  }, 3500);
}

function updatePartnerGovernanceButtons() {
  const isSuperAdmin = isPlatformAdminUser();
  const btnAddP = document.getElementById('btnAddNewPartner');
  const btnContrib = document.getElementById('btnAddPartnerContribHeader');
  const btnShares = document.getElementById('btnPartnerSharesConfig');
  const hint = document.getElementById('partnerAdminOnlyHint');
  const accPartnerWrap = document.getElementById('accPartnerSelectWrap');

  if (btnAddP) btnAddP.style.display = isSuperAdmin ? 'inline-flex' : 'none';
  if (btnContrib) btnContrib.style.display = isSuperAdmin ? 'inline-flex' : 'none';
  if (btnShares) btnShares.style.display = isSuperAdmin ? 'inline-flex' : 'none';
  if (hint) hint.style.display = isSuperAdmin ? 'none' : 'inline-flex';
  // Les opérations Actionnaires passent exclusivement par l'onglet dédié Actionnariat
  if (accPartnerWrap) accPartnerWrap.style.display = 'none';
}

function applyRolePermissions() {
  if (!currentUser) return;
  const role = getEffectiveViewRole();

  // Appliquer la visibilité de tous les boutons marqués data-perm="..."
  document.querySelectorAll('[data-perm]').forEach(el => {
    const key = el.getAttribute('data-perm');
    el.style.display = hasPermission(key) ? '' : 'none';
  });

  // Nettoyer tout ancien badge rouge/violet injecté dans la sidebar
  document.querySelectorAll('.app-sidebar .role-pill-badge').forEach(b => b.remove());

  // Afficher/masquer dynamiquement chaque élément de la sidebar (en tenant compte des groupes d'onglets)
  document.querySelectorAll('.app-sidebar .nav-item').forEach(btn => {
    const tab = btn.getAttribute('data-tab');
    const grpKey = btn.getAttribute('data-nav-group');
    let allowed = canAccessTab(tab);
    if (grpKey && NAV_GROUPS_CONFIG[grpKey]) {
      allowed = NAV_GROUPS_CONFIG[grpKey].tabs.some(t => canAccessTab(t.id));
    }
    btn.style.display = allowed ? 'flex' : 'none';
  });

  const contactsLbl = document.getElementById('navItemContactsLabel');
  if (contactsLbl) {
    contactsLbl.innerText = (role === 'commercial' && !canAccessTab('tab-partners')) ? 'Mon Espace' : 'Contacts';
  }
  const activePaneNow = document.querySelector('.tab-pane.active');
  if (activePaneNow && activePaneNow.id) {
    renderWorkspaceSubnav(activePaneNow.id);
    updateMobileBottomNavActive(activePaneNow.id);
  }

  // Gérer la visibilité des titres de sections dans la sidebar
  const secBoutique = document.getElementById('secTitleBoutique');
  const secHist = document.getElementById('secTitleHistoriques');
  const secFinance = document.getElementById('secTitleFinance');

  if (role === 'commercial' && !canAccessTab('tab-caisse') && !canAccessTab('tab-pos')) {
    if (secBoutique) {
      secBoutique.style.display = 'block';
      secBoutique.innerText = 'ESPACE COMMERCIAL';
    }
    if (secHist) secHist.style.display = 'none';
    if (secFinance) secFinance.style.display = 'none';
  } else {
    if (secBoutique) {
      secBoutique.style.display = 'block';
      secBoutique.innerText = 'OPÉRATIONS BOUTIQUE';
    }
    const anyHist = canAccessTab('tab-sales-history') || canAccessTab('tab-stock-history');
    if (secHist) secHist.style.display = anyHist ? 'block' : 'none';
    const anyFin = canAccessTab('tab-actionnariat') || canAccessTab('tab-depenses') || canAccessTab('tab-comptabilite') || canAccessTab('tab-dashboard') || canAccessTab('tab-audit') || canAccessTab('tab-settings');
    if (secFinance) secFinance.style.display = anyFin ? 'block' : 'none';
  }

  // Appliquer l'ordre d'affichage Caisse du Jour selon le profil (Manager/Admin vs Employé)
  applyCaisseRoleLayout();

  // Espace Commercial personnel vs Gestion globale des commerciaux
  const personalView = document.getElementById('commercialPersonalView');
  const globalHeader = document.getElementById('commerciauxGlobalHeader');
  const globalKpis = document.getElementById('commerciauxGlobalKpis');
  const globalTableCard = document.getElementById('commerciauxGlobalTableCard');
  const commNavBtn = document.getElementById('navItemCommerciauxLabel');

  if (role === 'commercial' && !hasPermission('commerciaux.manage')) {
    if (commNavBtn) commNavBtn.innerText = 'Mon Espace Commercial';
    if (globalHeader) globalHeader.style.display = 'none';
    if (globalKpis) globalKpis.style.display = 'none';
    if (globalTableCard) globalTableCard.style.display = 'none';
    if (personalView) personalView.style.display = 'block';
    checkStockAlerts();
    renderCommercialPersonalDashboard();
    return;
  }

  if (personalView) personalView.style.display = 'none';
  if (globalHeader) globalHeader.style.display = 'flex';
  if (globalKpis) globalKpis.style.display = 'grid';
  if (globalTableCard) globalTableCard.style.display = 'block';
  if (commNavBtn) commNavBtn.innerText = 'Commerciaux & Apporteurs';

  updatePartnerGovernanceButtons();
  renderSettingsHub();
  if (hasPermission('users.manage')) {
    renderUsersManagementSection();
  } else {
    const usersCard = document.getElementById('cardUsersManagement');
    if (usersCard) usersCard.style.display = 'none';
  }

  // Rafraîchir les tableaux d'actions si déjà chargés pour refléter les droits en direct
  if (typeof stockTableCtrl !== 'undefined' && Array.isArray(productsList) && productsList.length > 0) {
    stockTableCtrl.render();
  }
  renderCommerciauxTable();
  updateCommerciauxKpis();
  checkStockAlerts();
}

/* ==========================================================================
   HUB PARAMÈTRES & GESTION CRUD COMPLÈTE DES UTILISATEURS
   ========================================================================== */
function renderSettingsHub() {
  const isPartnerOrUp = isPartnerOrHigherUser();
  const elCompName = document.getElementById('hubCompanyNamePreview');
  const elRate = document.getElementById('hubCompanyRateBadge');
  const elCatCount = document.getElementById('hubCategoriesCountBadge');
  const elUsersCount = document.getElementById('hubUsersCountBadge');
  const elPartnersCount = document.getElementById('hubPartnersCountBadge');

  if (elCompName) elCompName.innerText = getCompanyDisplayName();
  if (elRate) {
    elRate.innerText = 'Devise : FCFA (XAF)';
  }
  if (elCatCount) elCatCount.innerText = `${(categoriesList || []).length} catégorie(s)`;
  if (elUsersCount) elUsersCount.innerText = `${(usersList || []).length} compte(s)`;
  if (elPartnersCount) {
    const pCount = (companySettings && Array.isArray(companySettings.partners)) ? companySettings.partners.length : 0;
    elPartnersCount.innerText = `${pCount} actionnaire(s)`;
  }

  const hubUsers = document.getElementById('hubCardUsersLink');
  if (hubUsers) hubUsers.style.display = hasPermission('users.manage') ? 'flex' : 'none';

  const hubRefs = document.getElementById('hubCardReferentielsLink');
  if (hubRefs) hubRefs.style.display = hasPermission('settings.company') ? 'flex' : 'none';
  const elRefsCount = document.getElementById('hubReferentielsCountBadge');
  if (elRefsCount) {
    const locCount = getAppReferentielList('storage_locations').length;
    elRefsCount.innerText = `${REFERENTIELS_SCHEMA.length} listes • ${locCount} dépôt(s)`;
  }

  const hubPerms = document.getElementById('hubCardPermissionsLink');
  if (hubPerms) hubPerms.style.display = isPlatformAdminUser() ? 'flex' : 'none';

  const hubAct = document.getElementById('hubCardActionnariatLink');
  if (hubAct) hubAct.style.display = hasPermission('actionnariat.view') ? 'flex' : 'none';

  const hubAudit = document.getElementById('hubCardAuditLink');
  if (hubAudit) hubAudit.style.display = hasPermission('audit.view') ? 'flex' : 'none';
}

function renderPermissionsMatrixPage() {
  const tbody = document.getElementById('tbodyPermissionsMatrix');
  if (!tbody) return;

  if (!isPlatformAdminUser()) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:24px; color:#dc2626; font-weight:700;">Accès réservé à l\'Administrateur Plateforme (Super Admin).</td></tr>';
    return;
  }

  const rolesOrder = ['partenaire', 'directeur', 'employe', 'commercial'];
  let html = '';

  ROLE_PERMISSIONS_CATALOG.forEach(group => {
    html += `<tr class="perm-group-row"><td colspan="6">${group.group}</td></tr>`;
    group.items.forEach(item => {
      html += `
        <tr>
          <td>
            <div style="font-weight:700; color:#0f172a; font-size:13px;">${escapeDialogHtml(item.label)}</div>
            <div style="font-size:11.5px; color:#64748b; margin-top:2px;">${escapeDialogHtml(item.desc)}</div>
          </td>
          <td class="perm-checkbox-cell" title="Le Super Admin conserve toujours tous les droits">
            <input type="checkbox" checked disabled>
          </td>
          ${rolesOrder.map(r => {
            const checked = Boolean(rolePermissionsMatrix[r] && rolePermissionsMatrix[r][item.key]);
            return `
              <td class="perm-checkbox-cell">
                <input type="checkbox" data-perm-role="${r}" data-perm-key="${item.key}" ${checked ? 'checked' : ''} onchange="updatePermissionsHeaderCounts()">
              </td>
            `;
          }).join('')}
        </tr>
      `;
    });
  });

  tbody.innerHTML = html;
  updatePermissionsHeaderCounts();
}

function updatePermissionsHeaderCounts() {
  const total = ROLE_PERMISSIONS_CATALOG.reduce((sum, g) => sum + g.items.length, 0);
  const badgeMap = {
    partenaire: 'permCountPartenaire',
    directeur: 'permCountDirecteur',
    employe: 'permCountEmploye',
    commercial: 'permCountCommercial'
  };
  Object.entries(badgeMap).forEach(([role, elId]) => {
    const boxes = document.querySelectorAll(`#tbodyPermissionsMatrix input[data-perm-role="${role}"]`);
    const checkedCount = Array.from(boxes).filter(b => b.checked).length;
    const el = document.getElementById(elId);
    if (el) el.innerText = `${checkedCount}/${total}`;
  });
}

async function saveRolePermissionsMatrix() {
  if (!isPlatformAdminUser()) {
    showAppToast("Accès réservé", "Seul le Super Admin peut modifier les droits d'accès.", "error");
    return;
  }

  const nextMatrix = { partenaire: {}, directeur: {}, employe: {}, commercial: {} };
  document.querySelectorAll('#tbodyPermissionsMatrix input[data-perm-role]').forEach(box => {
    const r = box.getAttribute('data-perm-role');
    const k = box.getAttribute('data-perm-key');
    if (nextMatrix[r]) nextMatrix[r][k] = Boolean(box.checked);
  });

  const res = await api('/api/permissions', 'PUT', { permissions: nextMatrix });
  if (res.success && res.permissions) {
    rolePermissionsMatrix = res.permissions;
    if (companySettings) companySettings.role_permissions = res.permissions;
    applyRolePermissions();
    showAppToast("Droits d'accès enregistrés", "La matrice des permissions par rôle a été sauvegardée et appliquée immédiatement.", "success", 4500);
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer les droits d'accès.", "error", 4500);
  }
}

async function resetRolePermissionsToDefault() {
  const ok = await openAppConfirmDialog({
    title: "Réinitialiser les droits d'accès",
    message: "Voulez-vous restaurer toutes les cases aux droits par défaut d'origine (Partenaire, Directeur, Employé, Commercial) ?",
    confirmText: 'Réinitialiser',
    variant: 'warning',
    icon: 'fa-rotate-left'
  });
  if (!ok) return;

  const res = await api('/api/permissions', 'PUT', { permissions: DEFAULT_ROLE_PERMISSIONS_CLIENT });
  if (res.success && res.permissions) {
    rolePermissionsMatrix = res.permissions;
    if (companySettings) companySettings.role_permissions = res.permissions;
    renderPermissionsMatrixPage();
    applyRolePermissions();
    showAppToast("Droits réinitialisés", "Les droits par défaut ont été restaurés.", "info", 4000);
  } else {
    showAppToast("Erreur", res.message || "Impossible de réinitialiser les droits.", "error");
  }
}

function renderUsersManagementSection() {
  const card = document.getElementById('cardUsersManagement');
  const formBox = document.getElementById('cardUsersFormBox');
  if (!card) return;

  if (!isPartnerOrHigherUser()) {
    card.style.display = 'none';
    if (formBox) formBox.style.display = 'none';
    return;
  }
  card.style.display = 'block';
  if (formBox) formBox.style.display = 'block';

  const isSuperAdmin = isPlatformAdminUser();
  const hint = document.getElementById('usersRoleRuleHint');
  if (hint) {
    hint.innerHTML = isSuperAdmin
      ? '<strong style="color:#dc2626;">Mode Administrateur Plateforme :</strong> CRUD complet sur tous les rôles (Actionnaires, Directeur, Employés, Commerciaux, Super Admin), réinitialisation MDP et activation/désactivation.'
      : '<strong style="color:#7c3aed;">Mode Partenaire :</strong> CRUD complet sur le <strong>Directeur</strong>, les <strong>Employés</strong> et les <strong>Commerciaux</strong>. Les comptes Actionnaires / Super Admin sont gérés par le Super Admin.';
  }

  // Remplir les cases multi-rôles autorisées pour l'utilisateur connecté
  renderUserRolesCheckboxes(getSelectedUserRoles());

  // Option Super Admin : lier le compte à un actionnaire existant
  const partnerWrap = document.getElementById('newUserPartnerWrap');
  const partnerSel = document.getElementById('newUserPartnerSelect');
  if (partnerWrap) partnerWrap.style.display = isSuperAdmin ? 'block' : 'none';
  if (partnerSel && isSuperAdmin) {
    const partners = (partnersAccountingData && partnersAccountingData.partners)
      ? partnersAccountingData.partners
      : ((companySettings && Array.isArray(companySettings.partners)) ? companySettings.partners : []);
    const prevP = partnerSel.value;
    partnerSel.innerHTML = '<option value="">-- Aucun lien actionnaire --</option>' +
      partners.map(p => `<option value="${p.id}">🤝 ${p.name} (${p.share_percent || 0}%)</option>`).join('');
    if (prevP) partnerSel.value = prevP;
  }

  const countBadge = document.getElementById('usersActiveCountBadge');
  if (countBadge) countBadge.innerText = `${(usersList || []).length} compte(s)`;

  if (!(document.getElementById('editUserId')?.value || '').trim()) {
    FormDraftManager.check('create_user');
  } else {
    FormDraftManager.hideBanner('create_user');
  }

  const tbody = document.getElementById('tbodyUsersManagement');
  if (!tbody) return;

  const searchTerm = (document.getElementById('searchUsersInput')?.value || '').trim().toLowerCase();
  const roleFilter = document.getElementById('filterUsersRole')?.value || '';

  const filteredUsers = (usersList || []).filter(u => {
    const uRoles = getUserRolesArray(u);
    if (roleFilter && !uRoles.includes(roleFilter)) return false;
    if (searchTerm) {
      const hay = `${u.name || ''} ${u.username || ''} ${u.email || ''} ${u.phone || ''} ${u.roleLabel || ''} ${uRoles.join(' ')}`.toLowerCase();
      if (!hay.includes(searchTerm)) return false;
    }
    return true;
  });

  const filtBadge = document.getElementById('usersFilteredCountBadge');
  if (filtBadge) filtBadge.innerText = `${filteredUsers.length} affiché(s)`;

  const partnersAll = (partnersAccountingData && partnersAccountingData.partners)
    ? partnersAccountingData.partners
    : ((companySettings && Array.isArray(companySettings.partners)) ? companySettings.partners : []);

  if (filteredUsers.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:22px; color:#6b7280;">Aucun compte utilisateur trouvé pour ce filtre.</td></tr>';
    return;
  }

  tbody.innerHTML = filteredUsers.map(u => {
    const uRoles = getUserRolesArray(u);
    const isSelf = currentUser && u.id === currentUser.id;
    const canManage = isSuperAdmin || uRoles.every(r => ['directeur', 'employe', 'commercial'].includes(r));
    const canToggleOrDelete = !isSelf && canManage;
    const linkedPartner = partnersAll.find(p => p.user_id === u.id || p.id === u.partner_id);
    const safeName = String(u.name || '').replace(/'/g, "\\'");
    const lastLoginTxt = u.last_login_at
      ? new Date(u.last_login_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
      : 'Jamais connecté';
    const secBadges = [
      u.password_reset_requested_at ? '<span class="status-pill amber" style="font-size:9.5px; padding:1px 6px;">Reset demandé</span>' : '',
      u.must_change_password ? '<span class="status-pill blue" style="font-size:9.5px; padding:1px 6px;">MDP à changer</span>' : '',
      u.locked_until ? '<span class="status-pill red" style="font-size:9.5px; padding:1px 6px;">Verrouillé 5m</span>' : ''
    ].filter(Boolean).join(' ');
    return `
      <tr class="user-row-clickable" ondblclick="openUserDetailModal('${u.id}')" title="Double-cliquez pour consulter le profil complet">
        <td>
          <a href="/utilisateur/${encodeURIComponent(u.id)}" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('user-detail', { id: '${escapeHtmlAttr(u.id)}' }); return false;">${escapeDialogHtml(u.name)}</a>
          <span class="status-pill blue" style="font-family:monospace; font-size:10.5px; margin-left:5px; padding:1px 6px;" title="Code / Acronyme imprimé sur les reçus">${escapeDialogHtml(u.acronym || computeClientUserAcronym(u.name))}</span>
          ${u.email ? `<br><small style="color:#2563eb;"><i class="fa-solid fa-envelope"></i> ${escapeDialogHtml(u.email)}</small>` : ''}
          ${u.phone ? `<br><small style="color:#64748b;"><i class="fa-solid fa-phone"></i> ${escapeDialogHtml(u.phone)}</small>` : ''}
          <div style="font-size:10px; color:#64748b; margin-top:2px;"><i class="fa-regular fa-clock"></i> Dernière connexion : ${lastLoginTxt}</div>
          ${secBadges ? `<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:3px;">${secBadges}</div>` : ''}
        </td>
        <td><code style="font-size:12px; color:#0f172a;">${escapeDialogHtml(u.username || '-')}</code></td>
        <td>
          <div style="display:flex; flex-wrap:wrap; gap:3px;">${renderRoleBadgesHtml(u)}</div>
          ${linkedPartner ? `<div style="font-size:10.5px; color:#1d4ed8; font-weight:600; margin-top:3px;"><i class="fa-solid fa-handshake"></i> Actionnaire : ${escapeDialogHtml(linkedPartner.name)}</div>` : ''}
          ${u.code_promo ? `<div style="font-size:10px; color:#b45309; font-family:monospace;">Code: ${escapeDialogHtml(u.code_promo)}</div>` : ''}
        </td>
        <td style="text-align:center; font-family:monospace; font-weight:700;">${escapeDialogHtml(u.pin || '••••')}</td>
        <td style="text-align:center;">
          <span class="status-pill ${u.active !== false ? 'green' : 'red'}">${u.active !== false ? 'Actif' : 'Désactivé'}</span>
        </td>
        <td style="text-align:center;" ondblclick="event.stopPropagation()">
          <div style="display:flex; gap:5px; justify-content:center; flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-outline-info" style="padding:4px 8px; font-size:11px;" onclick="openUserDetailModal('${u.id}')" title="Consulter la fiche complète (ou double-clic sur la ligne)">
              <i class="fa-solid fa-eye"></i>
            </button>
            ${canManage ? `
              <button type="button" class="btn btn-sm btn-primary" style="padding:4px 8px; font-size:11px;" onclick="startEditUser('${u.id}')" title="Modifier ce compte utilisateur">
                <i class="fa-solid fa-pen"></i> Modifier
              </button>
              <button type="button" class="btn btn-sm btn-success" style="padding:4px 8px; font-size:11px;" onclick="openGenerateUserResetLinkModal('${u.id}')" title="Générer un lien de réinitialisation 15 min (Email + WhatsApp)">
                <i class="fa-solid fa-link"></i> Lien Reset
              </button>
              <button type="button" class="btn btn-sm btn-outline-primary" style="padding:4px 8px; font-size:11px;" onclick="resetUserPassword('${u.id}', '${safeName}')" title="Définir manuellement un mot de passe temporaire">
                <i class="fa-solid fa-key"></i> MDP
              </button>
              <button type="button" class="btn btn-sm btn-outline-secondary" style="padding:4px 8px; font-size:11px;" onclick="revokeUserSessions('${u.id}', '${safeName}')" title="Déconnecter immédiatement tous les appareils (et déverrouiller)">
                <i class="fa-solid fa-power-off"></i>
              </button>
            ` : ''}
            ${canToggleOrDelete ? `
              <button type="button" class="btn btn-sm ${u.active !== false ? 'btn-warning' : 'btn-success'}" style="padding:4px 8px; font-size:11px;" onclick="toggleUserActiveStatus('${u.id}', ${u.active === false ? 'true' : 'false'})" title="${u.active !== false ? 'Désactiver le compte' : 'Réactiver le compte'}">
                <i class="fa-solid ${u.active !== false ? 'fa-user-slash' : 'fa-user-check'}"></i> ${u.active !== false ? 'Désactiver' : 'Réactiver'}
              </button>
              <button type="button" class="btn btn-sm btn-danger" style="padding:4px 8px; font-size:11px;" onclick="deleteUserAccount('${u.id}', '${safeName}')" title="Supprimer définitivement ce compte">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : (!canManage ? `<span style="font-size:11px; color:#94a3b8; align-self:center;">🔒 Protégé</span>` : `<span style="font-size:10.5px; color:#6b7280; align-self:center;">(Votre compte)</span>`)}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function describeUserRolesAccess(roles) {
  if (!roles || roles.length === 0) return "Aucun rôle actif — connexion bloquée.";
  if (roles.includes('super_admin')) return "Accès global complet : gouvernance plateforme, actionnariat, comptabilité, audit, gestion complète des utilisateurs et aperçu des vues par rôle.";
  if (roles.includes('partenaire')) return "Accès Direction & Associés : Actionnariat, Dépenses, Comptabilité générale, Audit, Tableau de bord et gestion Directeur/Employés/Commerciaux.";
  if (roles.includes('directeur')) return "Accès Direction Boutique : Caisse, Ventes, Commandes, Stock, Devis, Clients, Tableau de bord, Identité société et Catégories.";
  if (roles.includes('employe')) return "Accès Opérations Boutique : Caisse du jour, Vente, Commandes, Clients, Stock, Devis et Historique des ventes.";
  if (roles.includes('commercial')) return "Accès Espace Commercial : Code promo personnel, suivi des ventes apportées anonymisées, commissions et carte digitale.";
  return "Accès standard.";
}

let activeDetailUserId = null;

function openMyUserDetailPage() {
  const popover = document.getElementById('profileDropdownPopover');
  if (popover) popover.style.display = 'none';
  const chevron = document.getElementById('topbarAvatarChevron');
  if (chevron) chevron.style.transform = 'rotate(0deg)';
  if (currentUser && currentUser.id) {
    navigateTo('user-detail', { id: currentUser.id });
  }
}

function openUserDetailModal(userId) {
  openUserDetailPage(userId, true);
}

function openUserDetailPage(userId, pushHash = true) {
  const allKnown = Array.isArray(usersList) ? usersList : [];
  let u = allKnown.find(it => it.id === userId);
  if (!u && currentUser && currentUser.id === userId) u = currentUser;
  if (!u) {
    showAppToast("Profil introuvable", "Impossible de charger la fiche de cet utilisateur.", "warning");
    return;
  }

  activeDetailUserId = u.id;
  switchTab('tab-user-detail', true);

  const uRoles = getUserRolesArray(u);
  const partnersAll = (partnersAccountingData && partnersAccountingData.partners)
    ? partnersAccountingData.partners
    : ((companySettings && Array.isArray(companySettings.partners)) ? companySettings.partners : []);
  const linkedPartner = partnersAll.find(p => p.user_id === u.id || p.id === u.partner_id);

  const isSuperAdmin = isPlatformAdminUser();
  const isSelf = currentUser && u.id === currentUser.id;
  const canManage = isPartnerOrHigherUser() && (isSuperAdmin || uRoles.every(r => ['directeur', 'employe', 'commercial'].includes(r)));

  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setT('pageUserDetailName', u.name || 'Utilisateur');
  setT('pageUserDetailRole', u.roleLabel || uRoles.map(r => getRoleDisplayMeta(r).label).join(' • ') || 'Utilisateur');
  setT('pageUserDetailId', u.id);

  const stEl = document.getElementById('pageUserDetailStatus');
  if (stEl) {
    stEl.className = `status-pill ${u.active !== false ? 'green' : 'red'}`;
    stEl.innerText = u.active !== false ? (isSelf ? 'Actif • Vous' : 'Actif') : 'Désactivé';
  }

  setT('pageUserInfoFullName', u.name || '—');
  setT('pageUserInfoUsername', '@' + (u.username || '—'));
  const rolesEl = document.getElementById('pageUserInfoRoles');
  if (rolesEl) rolesEl.innerHTML = renderRoleBadgesHtml(u);
  setT('pageUserInfoAcronym', u.acronym || computeClientUserAcronym(u.name || 'OP'));
  setT('pageUserInfoPhone', u.phone || '—');
  const emailEl = document.getElementById('pageUserInfoEmail');
  if (emailEl) {
    emailEl.innerHTML = u.email ? `<a href="mailto:${escapeHtmlAttr(u.email)}" style="color:#2563eb;">${escapeDialogHtml(u.email)}</a>` : '—';
  }

  const promoCode = u.code_promo || '';
  setT('pageUserPromoCodeDisplay', promoCode || '—');
  const copyBtn = document.getElementById('btnCopyUserPromo');
  if (copyBtn) copyBtn.style.display = promoCode ? 'inline-flex' : 'none';

  const metaParts = [];
  if (u.last_login_at) {
    try {
      metaParts.push('Dernière connexion : ' + new Date(u.last_login_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    } catch (_) {}
  } else {
    metaParts.push('Jamais connecté');
  }
  if (linkedPartner) {
    metaParts.push(`Actionnaire : ${linkedPartner.name} (${Number(linkedPartner.share_percent || 0)}%)`);
  }
  if (isSuperAdmin && u.pin) {
    metaParts.push(`PIN : ${u.pin}`);
  }
  setT('pageUserInfoMeta', metaParts.join(' • '));

  // Stats de ventes enregistrées par cet utilisateur
  const recordedSales = (completedSalesList || []).filter(s =>
    (s.vendeur_id && s.vendeur_id === u.id) ||
    (s.caissier_id && s.caissier_id === u.id) ||
    (!s.vendeur_id && s.vendeur_name && u.name && s.vendeur_name.toLowerCase() === u.name.toLowerCase())
  ).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  // Stats parrainage / commissions de cet utilisateur
  const refStats = computeEntityReferralStats({
    code_promo: promoCode,
    user_id: u.id,
    commercial_id: u.commercial_id || null
  });

  setT('pageUserSalesCountDisplay', `${recordedSales.length}`);
  setT('pageUserRefCountDisplay', `${refStats.salesCount}`);
  setT('pageUserCommTotalDisplay', `${Math.round(refStats.totalComm).toLocaleString()} FCFA`);
  setT('pageUserCommDueDisplay', `${Math.round(refStats.dueComm).toLocaleString()} FCFA`);
  const dueWrap = document.getElementById('pageUserCommDueWrap');
  if (dueWrap) dueWrap.classList.toggle('has-due', refStats.dueComm > 0);

  // Bloc Parrainage & Commissions
  renderEntityReferralSection('userReferralSectionMount', {
    code_promo: promoCode,
    name: u.name,
    phone: u.phone || '',
    profession: u.roleLabel || 'Équipe / Parrain',
    user_id: u.id,
    commercial_id: u.commercial_id || null
  });

  // Bloc Ventes enregistrées par cet utilisateur
  const cardRec = document.getElementById('cardPageUserRecordedSales');
  const cntRec = document.getElementById('pageUserRecordedSalesCounter');
  const tbodyRec = document.getElementById('tbodyPageUserRecordedSales');
  if (cntRec) cntRec.innerText = `${recordedSales.length} vente(s)`;
  if (cardRec) cardRec.style.display = (recordedSales.length > 0 || !uRoles.includes('commercial')) ? 'block' : 'none';
  if (tbodyRec) {
    if (recordedSales.length === 0) {
      tbodyRec.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:16px; color:#64748b;">Aucune vente enregistrée par cet utilisateur.</td></tr>';
    } else {
      tbodyRec.innerHTML = recordedSales.map(s => {
        const fin = computeSaleFinancialsClient(s);
        return `
          <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${escapeHtmlAttr(s.id)}' })">
            <td>${renderSaleLink(s, s.invoice_number)}</td>
            <td><small>${s.date ? new Date(s.date).toLocaleDateString('fr-FR') : '-'}</small></td>
            <td>${renderClientLink(s.client, s.client ? s.client.name : 'Client Comptoir')}</td>
            <td style="text-align:right; font-weight:600;">${fin.totalVente.toLocaleString()} F</td>
            <td style="text-align:right; color:#334155;">${fin.montantPayeClient.toLocaleString()} F</td>
            <td style="text-align:right; font-weight:700; color:${fin.resteClient > 0 ? '#dc2626' : '#94a3b8'};">${fin.resteClient > 0 ? fin.resteClient.toLocaleString() + ' F' : '0 F'}</td>
            <td style="text-align:center;"><span class="status-pill ${fin.resteClient > 0 ? 'amber' : 'green'}">${fin.resteClient > 0 ? (fin.montantPayeClient > 0 ? 'Partiel' : 'Impayé') : 'Soldé'}</span></td>
          </tr>
        `;
      }).join('');
    }
  }

  // Boutons conditionnels
  const setDisp = (id, show) => { const el = document.getElementById(id); if (el) el.style.display = show ? 'inline-flex' : 'none'; };
  setDisp('btnPageUserCardShortcut', Boolean(promoCode));
  setDisp('btnPageUserEditTop', canManage);
  setDisp('btnPageUserEditShortcut', canManage);
  setDisp('btnPageUserResetLinkShortcut', canManage);
  setDisp('btnPageUserRevokeShortcut', canManage && !isSelf);

  if (pushHash) {
    pushAppPath(`/utilisateur/${encodeURIComponent(u.id)}`);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function goBackFromUserDetail() {
  if (window.history.length > 1) {
    window.history.back();
  } else if (canAccessTab('tab-settings-users')) {
    navigateTo('parametres-utilisateurs');
  } else {
    navigateTo('caisse');
  }
}

function editActiveUserFromDetail() {
  if (!activeDetailUserId) return;
  navigateTo('parametres-utilisateurs');
  setTimeout(() => startEditUser(activeDetailUserId), 80);
}

function openUserCommercialCardFromDetail() {
  const allKnown = Array.isArray(usersList) ? usersList : [];
  const u = allKnown.find(it => it.id === activeDetailUserId) || (currentUser && currentUser.id === activeDetailUserId ? currentUser : null);
  if (!u || !u.code_promo) return;
  openBusinessCardModal({
    name: u.name,
    phone: u.phone || '',
    profession: u.roleLabel || 'Équipe / Parrain',
    code_promo: u.code_promo
  });
}

function resetLinkActiveUserFromDetail() {
  if (activeDetailUserId) openGenerateUserResetLinkModal(activeDetailUserId);
}

function revokeActiveUserFromDetail() {
  const u = (usersList || []).find(it => it.id === activeDetailUserId);
  if (u) revokeUserSessions(u.id, u.name);
}

function closeUserDetailModal() {
  const modal = document.getElementById('modalUserProfileDetail');
  if (modal) modal.style.display = 'none';
}

function renderUserRolesCheckboxes(selectedRoles = []) {
  const wrap = document.getElementById('newUserRolesCheckboxes');
  if (!wrap) return;
  const isSuperAdmin = isPlatformAdminUser();
  const roleOptions = isSuperAdmin
    ? [
        { value: 'super_admin', label: '🛡️ Administrateur Plateforme' },
        { value: 'partenaire', label: '🤝 Actionnaire / Partenaire' },
        { value: 'directeur', label: '💼 Directeur Boutique' },
        { value: 'employe', label: '🛒 Employé(e) Boutique' },
        { value: 'commercial', label: '📣 Commercial / Apporteur' }
      ]
    : [
        { value: 'directeur', label: '💼 Directeur Boutique' },
        { value: 'employe', label: '🛒 Employé(e) Boutique' },
        { value: 'commercial', label: '📣 Commercial / Apporteur' }
      ];
  const checkedSet = new Set(selectedRoles && selectedRoles.length > 0 ? selectedRoles : ['employe']);
  wrap.innerHTML = roleOptions.map(o => `
    <label class="role-checkbox-pill">
      <input type="checkbox" name="userRoleCheckbox" value="${o.value}" ${checkedSet.has(o.value) ? 'checked' : ''}>
      <span>${o.label}</span>
    </label>
  `).join('');
}

function getSelectedUserRoles() {
  const boxes = document.querySelectorAll('#newUserRolesCheckboxes input[name="userRoleCheckbox"]:checked');
  return Array.from(boxes).map(b => b.value);
}

function startEditUser(userId) {
  const u = (usersList || []).find(it => it.id === userId);
  if (!u) return;

  const partnersAll = (partnersAccountingData && partnersAccountingData.partners)
    ? partnersAccountingData.partners
    : ((companySettings && Array.isArray(companySettings.partners)) ? companySettings.partners : []);
  const linkedPartner = partnersAll.find(p => p.user_id === u.id || p.id === u.partner_id);

  document.getElementById('editUserId').value = u.id;
  document.getElementById('newUserNameInput').value = u.name || '';
  document.getElementById('newUserUsernameInput').value = u.username || '';
  const emailEl = document.getElementById('newUserEmailInput');
  if (emailEl) emailEl.value = u.email || '';
  document.getElementById('newUserPasswordInput').value = '';
  document.getElementById('newUserPhoneInput').value = u.phone || '';
  const acrEl = document.getElementById('newUserAcronymInput');
  if (acrEl) acrEl.value = u.acronym || computeClientUserAcronym(u.name);
  document.getElementById('newUserPinInput').value = u.pin || '';

  renderUserRolesCheckboxes(getUserRolesArray(u));

  const partnerSel = document.getElementById('newUserPartnerSelect');
  if (partnerSel) {
    partnerSel.value = linkedPartner ? linkedPartner.id : '';
  }

  const titleEl = document.getElementById('userFormCardTitle');
  const passLabel = document.getElementById('newUserPasswordLabel');
  const btnSubmit = document.getElementById('btnSubmitUserForm');
  const btnCancel = document.getElementById('btnCancelUserEdit');

  if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-user-pen text-primary"></i> Modifier le compte : ${u.name}`;
  if (passLabel) passLabel.innerText = 'Nouveau mot de passe (optionnel)';
  if (btnSubmit) btnSubmit.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Enregistrer';
  if (btnCancel) btnCancel.style.display = 'inline-flex';

  const formBox = document.getElementById('cardUsersFormBox');
  if (formBox) formBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
  FormDraftManager.hideBanner('create_user');
}

function cancelEditUser() {
  const idEl = document.getElementById('editUserId');
  if (idEl) idEl.value = '';
  ['newUserNameInput', 'newUserUsernameInput', 'newUserEmailInput', 'newUserPasswordInput', 'newUserPhoneInput', 'newUserAcronymInput', 'newUserPinInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const pSel = document.getElementById('newUserPartnerSelect');
  if (pSel) pSel.value = '';
  renderUserRolesCheckboxes(['employe']);

  const titleEl = document.getElementById('userFormCardTitle');
  const passLabel = document.getElementById('newUserPasswordLabel');
  const btnSubmit = document.getElementById('btnSubmitUserForm');
  const btnCancel = document.getElementById('btnCancelUserEdit');

  if (titleEl) titleEl.innerHTML = '<i class="fa-solid fa-user-plus text-primary"></i> Créer un nouveau compte utilisateur';
  if (passLabel) passLabel.innerText = 'Mot de passe * (min. 6 car.)';
  if (btnSubmit) btnSubmit.innerHTML = '<i class="fa-solid fa-plus"></i> Créer le Compte';
  if (btnCancel) btnCancel.style.display = 'none';
}

async function resetUserPassword(userId, userName) {
  const form = await openAppFormDialog({
    title: `Réinitialiser le mot de passe`,
    message: `Définissez un nouveau mot de passe sécurisé pour le compte « ${userName} » (minimum 6 caractères).`,
    confirmText: 'Mettre à jour le mot de passe',
    icon: 'fa-key',
    fields: [
      {
        name: 'new_password',
        label: 'Nouveau mot de passe',
        type: 'password',
        required: true,
        placeholder: 'Min. 8 car., Maj, min, chiffre, spécial'
      },
      {
        name: 'confirm_password',
        label: 'Confirmer le mot de passe',
        type: 'password',
        required: true,
        placeholder: 'Ressaisir le nouveau mot de passe'
      }
    ],
    validate: (vals) => {
      const p1 = String(vals.new_password || '').trim();
      const p2 = String(vals.confirm_password || '').trim();
      const pol = evaluateStrongPasswordClient(p1);
      if (!pol.valid) return pol.message;
      if (p1 !== p2) return 'Les deux mots de passe ne correspondent pas.';
      return null;
    }
  });
  if (!form) return;
  const res = await api(`/api/users/${userId}/password`, 'PUT', { new_password: form.new_password.trim(), must_change_password: true });
  if (res.success) {
    await loadUsers();
    renderUsersManagementSection();
    showAppToast("Mot de passe mis à jour", res.message, "success", 4500);
  } else {
    showAppToast("Action refusée", res.message || "Erreur lors de la réinitialisation.", "error");
  }
}

async function openGenerateUserResetLinkModal(userId) {
  const res = await api(`/api/users/${encodeURIComponent(userId)}/reset-link`, 'POST', { send_email: true });
  if (!res || !res.success) {
    showAppToast("Erreur", (res && res.message) || "Impossible de générer le lien de réinitialisation.", "error");
    return;
  }
  activeResetShareData = res;
  const banner = document.getElementById('resetShareStatusBanner');
  const urlInp = document.getElementById('resetShareUrlInput');
  if (urlInp) urlInp.value = res.reset_url || '';
  if (banner) {
    if (res.email_sent) {
      banner.innerHTML = `<div style="background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; border-radius:10px; padding:10px 12px; font-size:12.5px;"><strong><i class="fa-solid fa-envelope-circle-check"></i> E-mail envoyé automatiquement</strong> à <strong>${escapeDialogHtml(res.user_email)}</strong> depuis <code>no-reply@grundmaterials.com</code>. Vous pouvez aussi le partager sur WhatsApp ci-dessous.</div>`;
    } else if (!res.user_email) {
      banner.innerHTML = `<div style="background:#eff6ff; border:1px solid #bfdbfe; color:#1e3a8a; border-radius:10px; padding:10px 12px; font-size:12.5px;"><strong><i class="fa-solid fa-circle-info"></i> Aucune adresse e-mail renseignée</strong> pour <strong>${escapeDialogHtml(res.user_name)}</strong>. Envoyez ce lien unique en 1 clic sur WhatsApp ci-dessous.</div>`;
    } else {
      banner.innerHTML = `<div style="background:#fffbeb; border:1px solid #fde68a; color:#92400e; border-radius:10px; padding:10px 12px; font-size:12.5px;"><strong><i class="fa-solid fa-triangle-exclamation"></i> Lien généré (envoi e-mail non activé)</strong> — ajoutez la clé <code>RESEND_API_KEY</code> ou <code>BREVO_API_KEY</code> dans Cloudflare pour l'envoi auto depuis <code>no-reply@grundmaterials.com</code>. En attendant, envoyez-le sur WhatsApp ci-dessous.</div>`;
    }
  }
  const modal = document.getElementById('modalUserResetLinkShare');
  if (modal) modal.style.display = 'flex';
  await loadUsers();
  renderUsersManagementSection();
}

function closeUserResetLinkModal() {
  const modal = document.getElementById('modalUserResetLinkShare');
  if (modal) modal.style.display = 'none';
}

async function copyResetShareUrl() {
  const val = document.getElementById('resetShareUrlInput')?.value || '';
  if (!val) return;
  try {
    await navigator.clipboard.writeText(val);
    showAppToast("Lien copié", "Lien de réinitialisation copié (valable 15 minutes).", "success", 3000);
  } catch (_) {
    const inp = document.getElementById('resetShareUrlInput');
    if (inp) { inp.select(); document.execCommand('copy'); }
    showAppToast("Lien copié", "Lien copié dans le presse-papiers.", "success", 3000);
  }
}

function sendResetLinkViaWhatsApp() {
  if (!activeResetShareData) return;
  const text = activeResetShareData.whatsapp_text || activeResetShareData.reset_url || '';
  if (typeof openWhatsappUrl === 'function') {
    openWhatsappUrl(activeResetShareData.user_phone || '', text);
  } else {
    const digits = String(activeResetShareData.user_phone || '').replace(/\D/g, '');
    const url = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener');
  }
}

async function revokeUserSessions(userId, userName) {
  const ok = await openAppConfirmDialog({
    title: 'Déconnecter tous les appareils',
    message: `Voulez-vous déconnecter immédiatement toutes les sessions actives de « ${userName} » (téléphones & PC) et réinitialiser tout verrouillage éventuel ?`,
    confirmText: 'Déconnecter maintenant',
    variant: 'warning',
    icon: 'fa-power-off'
  });
  if (!ok) return;
  const res = await api(`/api/users/${encodeURIComponent(userId)}/revoke-sessions`, 'POST', {});
  if (res && res.success) {
    await loadUsers();
    renderUsersManagementSection();
    showAppToast("Sessions révoquées", res.message, "success", 4000);
  } else {
    showAppToast("Erreur", (res && res.message) || "Impossible de révoquer les sessions.", "error");
  }
}

async function submitNewUserForm() {
  const editId = (document.getElementById('editUserId')?.value || '').trim();
  const name = document.getElementById('newUserNameInput')?.value.trim();
  const username = document.getElementById('newUserUsernameInput')?.value.trim();
  const email = (document.getElementById('newUserEmailInput')?.value || '').trim();
  const password = document.getElementById('newUserPasswordInput')?.value.trim() || '';
  const roles = getSelectedUserRoles();
  const phone = document.getElementById('newUserPhoneInput')?.value.trim();
  const acronym = (document.getElementById('newUserAcronymInput')?.value || '').trim().toUpperCase();
  const pin = document.getElementById('newUserPinInput')?.value.trim();
  const partner_id = document.getElementById('newUserPartnerSelect')?.value || '';

  if (!name || !username || roles.length === 0) {
    showAppToast("Champs requis", "Veuillez renseigner le nom, l'identifiant et cocher au moins un rôle.", "warning");
    return;
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showAppToast("E-mail invalide", "Veuillez saisir une adresse e-mail valide (ou laisser ce champ vide).", "warning");
    return;
  }

  if (!editId) {
    const pol = evaluateStrongPasswordClient(password);
    if (!pol.valid) {
      showAppToast("Mot de passe fort requis", pol.message, "warning", 4500);
      return;
    }
  }
  if (editId && password) {
    const pol = evaluateStrongPasswordClient(password);
    if (!pol.valid) {
      showAppToast("Mot de passe fort requis", pol.message, "warning", 4500);
      return;
    }
  }
  const mustChangePass = document.getElementById('newUserMustChangePassCheckbox')?.checked !== false;

  let res;
  if (editId) {
    const payload = {
      name,
      username,
      email,
      roles,
      phone,
      acronym,
      pin: pin || undefined,
      partner_id: isPlatformAdminUser() ? (partner_id || null) : undefined
    };
    if (password) {
      payload.password = password;
      payload.must_change_password = mustChangePass;
    }
    res = await api(`/api/users/${editId}`, 'PUT', payload);
  } else {
    res = await api('/api/users', 'POST', {
      name,
      username,
      email,
      password,
      must_change_password: mustChangePass,
      roles,
      phone,
      acronym,
      pin: pin || undefined,
      partner_id: partner_id || undefined
    });
  }

  if (res.success && res.user) {
    if (!editId) FormDraftManager.clear('create_user');
    cancelEditUser();
    await Promise.all([loadUsers(), loadCompany()]);
    renderUsersManagementSection();
    renderSettingsHub();
    showAppToast(
      editId ? "Compte Modifié" : "Compte Créé",
      res.message || `${res.user.name} enregistré avec succès.`,
      "success",
      5000
    );
  } else {
    showAppToast("Opération refusée", res.message || "Impossible d'enregistrer ce compte.", "error", 4500);
  }
}

async function confirmCriticalDeleteWithDependencies(entityType, entityId, opts = {}) {
  const {
    title = 'Confirmer la suppression',
    fallbackMessage = 'Confirmez-vous cette suppression ?',
    confirmText = 'Supprimer définitivement',
    icon = 'fa-trash'
  } = opts;

  let dep = null;
  try {
    const res = await api(`/api/dependencies/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`);
    if (res && res.success) dep = res;
  } catch (_) {}

  if (dep && dep.can_delete === false) {
    const blockMsg = `⛔ Suppression impossible pour « ${dep.label || entityId} ».\n\n${dep.block_reason || 'Des éléments actifs en dépendent encore.'}` +
      (dep.warnings && dep.warnings.length ? `\n\nÉléments liés :\n${dep.warnings.join('\n')}` : '');
    if (dep.recommend_archive && opts.onArchiveInstead) {
      const wantArch = await openAppConfirmDialog({
        title: 'Suppression bloquée — Archiver à la place ?',
        message: blockMsg,
        confirmText: 'Archiver cet article',
        cancelText: 'Fermer',
        variant: 'primary',
        icon: 'fa-box-archive'
      });
      if (wantArch) await opts.onArchiveInstead();
      return false;
    }
    await openAppConfirmDialog({
      title: 'Suppression impossible',
      message: blockMsg,
      confirmText: 'Compris',
      cancelText: 'Fermer',
      variant: 'primary',
      icon: 'fa-shield-halved'
    });
    return false;
  }

  let msg = dep
    ? `Action critique : vous êtes sur le point de supprimer « ${dep.label || entityId} ».`
    : fallbackMessage;
  if (dep && Array.isArray(dep.warnings) && dep.warnings.length > 0) {
    msg += `\n\n⚠️ Éléments liés et impacts automatiques :\n${dep.warnings.join('\n')}`;
  } else if (dep) {
    msg += `\n\nAucun élément bloquant détecté. Cette action est irréversible et sera tracée dans le Journal d'Audit.`;
  }
  if (opts.extraNote) {
    msg += `\n\n${opts.extraNote}`;
  }

  return await openAppConfirmDialog({
    title,
    message: msg,
    confirmText,
    variant: 'danger',
    icon
  });
}

async function deleteUserAccount(userId, userName) {
  const ok = await confirmCriticalDeleteWithDependencies('user', userId, {
    title: 'Supprimer définitivement le compte',
    fallbackMessage: `Voulez-vous vraiment supprimer définitivement le compte de « ${userName} » ?`,
    confirmText: 'Supprimer définitivement',
    icon: 'fa-user-xmark'
  });
  if (!ok) return;
  const res = await api(`/api/users/${userId}`, 'DELETE');
  if (res.success) {
    if (document.getElementById('editUserId')?.value === userId) {
      cancelEditUser();
    }
    await Promise.all([loadUsers(), loadCompany()]);
    renderUsersManagementSection();
    renderSettingsHub();
    showAppToast("Compte Supprimé", res.message, "success", 4500);
  } else {
    showAppToast("Suppression refusée", res.message || "Impossible de supprimer ce compte.", "error", 4500);
  }
}

async function toggleUserActiveStatus(userId, nextActive) {
  const u = (usersList || []).find(x => x.id === userId);
  if (nextActive === false) {
    const ok = await openAppConfirmDialog({
      title: 'Désactiver ce compte utilisateur',
      message: `Voulez-vous désactiver le compte de « ${(u && u.name) || userId} » ?\n\nToutes ses sessions actives seront immédiatement révoquées et il ne pourra plus se connecter tant que le compte reste désactivé.`,
      confirmText: 'Désactiver le compte',
      variant: 'danger',
      icon: 'fa-user-slash'
    });
    if (!ok) return;
  }
  const res = await api(`/api/users/${userId}/status`, 'PUT', { active: nextActive });
  if (res.success) {
    await loadUsers();
    renderUsersManagementSection();
    showAppToast("Statut mis à jour", res.message, "success", 3000);
  } else {
    showAppToast("Action refusée", res.message || "Modification impossible.", "error", 4000);
  }
}

/* ==========================================================================
   GESTION DES ALERTES DE STOCK CRITIQUE (TOUS SAUF LES COMMERCIAUX)
   ========================================================================== */
let stockAlertDismissed = false;

function checkStockAlerts() {
  const badge = document.getElementById('badgeLowStock');
  const banner = document.getElementById('globalStockAlertBanner');

  // RÈGLE FORMELLE DU CAHIER DES CHARGES :
  // Les commerciaux NE DOIVENT JAMAIS voir les alertes de stock, ni le badge, ni la bannière
  if (currentUser && getEffectiveViewRole() === 'commercial') {
    if (badge) badge.style.display = 'none';
    if (banner) banner.style.display = 'none';
    return;
  }

  if (!productsList || productsList.length === 0) {
    if (badge) badge.style.display = 'none';
    if (banner) banner.style.display = 'none';
    return;
  }

  // Filtrer les produits actifs configurés dont le stock actuel est <= seuil mini (seuil > 0)
  const lowStockItems = getActiveProducts().filter(p => {
    const act = Number(p.stock_actuel) || 0;
    const min = Number(p.stock_mini) || 0;
    return min > 0 && act <= min;
  });

  // 1. Badge d'alerte sur la sidebar (Stock & Réceptions)
  if (badge) {
    if (lowStockItems.length > 0) {
      badge.innerText = lowStockItems.length;
      badge.style.display = 'inline-block';
      badge.title = `${lowStockItems.length} article(s) sous le seuil d'alerte de stock`;
    } else {
      badge.style.display = 'none';
    }
  }

  // 2. Bannière visuelle persistante en haut de l'espace de travail
  if (banner) {
    if (lowStockItems.length > 0 && !stockAlertDismissed) {
      const msg = document.getElementById('stockAlertMessage');
      const list = document.getElementById('stockAlertList');
      if (msg) {
        msg.innerHTML = `<strong>${lowStockItems.length} article(s)</strong> ont atteint ou dépassé le seuil de réapprovisionnement :`;
      }
      if (list) {
        const sample = lowStockItems.slice(0, 3).map(p => {
          const act = Number(p.stock_actuel) || 0;
          const unite = p.unite_stock || 'unités';
          return `${p.name} (${act <= 0 ? 'RUPTURE 0 ' + unite : act + ' ' + unite + ' restants, seuil mini: ' + p.stock_mini})`;
        }).join(' • ');
        const extra = lowStockItems.length > 3 ? ` et ${lowStockItems.length - 3} autre(s)...` : '';
        list.innerText = sample + extra;
      }
      banner.style.display = 'flex';
    } else {
      banner.style.display = 'none';
    }
  }
}

function dismissStockAlertBanner() {
  stockAlertDismissed = true;
  const banner = document.getElementById('globalStockAlertBanner');
  if (banner) banner.style.display = 'none';
}

async function loadInitialData() {
  await Promise.all([
    loadCategories(),
    loadClients(),
    loadSuppliers(),
    loadPosCatalog(),
    loadSupplierOrders(),
    loadCommerciaux(),
    loadClientCredits(),
    loadSalesHistory(),
    loadStockMovements()
  ]);

  // Vérifier et afficher les alertes de stock (pour employés et direction)
  checkStockAlerts();

  // Routage initial basé sur l'URL ou selon rôle
  handleAppRouting();
}

window.addEventListener('popstate', () => {
  isRestoringFromPopState = true;
  try {
    const curPath = String(window.location.pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
    if (!currentUser) {
      if (shouldPreferDirectLoginScreen()) {
        showLoginScreen();
      } else {
        showPublicLandingScreen(false);
      }
    } else if (curPath === '/' || curPath === '/collection' || curPath === '/contact') {
      openPublicHomeKeepingSession(false);
      if (curPath === '/collection') setTimeout(() => scrollToLandingSection('gm-landing-collection', false), 40);
      else if (curPath === '/contact') setTimeout(() => scrollToLandingSection('gm-landing-contact', false), 40);
    } else {
      document.body.classList.remove('auth-locked', 'show-public-landing');
      handleAppRouting();
    }
  } finally {
    isRestoringFromPopState = false;
  }
});

window.addEventListener('hashchange', () => {
  if (!currentUser) {
    if (shouldPreferDirectLoginScreen()) showLoginScreen();
    else showPublicLandingScreen(false);
    return;
  }
  handleAppRouting();
});

function buildCleanRoutePath(route, params = {}) {
  const safeId = (val) => encodeURIComponent(String(val || '').trim());
  if (route === 'caisse' || route === 'tab-caisse') return '/caisse';
  if (route === 'ventes' || route === 'vendre' || route === 'pos' || route === 'tab-pos') return '/vendre';
  if (route === 'commandes' || route === 'orders' || route === 'tab-orders') return '/commandes';
  if (route === 'clients') return '/clients';
  if (route === 'client-detail') return `/client/${safeId(params.id || activeDetailClientId || '')}`;
  if (route === 'credits') return '/credits';
  if (route === 'layaways' || route === 'mensualites') return '/mensualites';
  if (route === 'fournisseurs' || route === 'suppliers') return '/fournisseurs';
  if (route === 'fournisseur-detail') return `/fournisseur/${safeId(params.id || activeDetailSupplierId || '')}`;
  if (route === 'commerciaux' || route === 'tab-commerciaux') return '/commerciaux';
  if (route === 'commercial-detail') return `/commercial/${safeId(params.id || activeDetailCommercialId || '')}`;
  if (route === 'stock' || route === 'tab-stock') return '/stock';
  if (route === 'article-detail') return `/article/${safeId(params.id || activeDetailProductId || '')}`;
  if (route === 'quotes' || route === 'devis' || route === 'tab-quotes') return '/devis';
  if (route === 'whatsapp' || route === 'tab-whatsapp') return '/whatsapp';
  if (route === 'sales-history' || route === 'historique-ventes' || route === 'tab-sales-history') return '/historique-ventes';
  if (route === 'sale-detail') return `/vente/${safeId(params.id || activeDetailSaleId || '')}`;
  if (route === 'stock-history' || route === 'historique-stock' || route === 'tab-stock-history') return '/historique-stock';
  if (route === 'actionnariat' || route === 'tab-actionnariat') return '/actionnariat';
  if (route === 'entrees' || route === 'tab-entrees') return '/entrees';
  if (route === 'sorties' || route === 'depenses' || route === 'tab-depenses') return '/sorties';
  if (route === 'comptabilite' || route === 'tab-comptabilite') return '/comptabilite';
  if (route === 'dashboard' || route === 'pilotage' || route === 'tab-dashboard') return '/pilotage';
  if (route === 'audit' || route === 'tab-audit') return '/audit';
  if (route === 'settings' || route === 'parametres' || route === 'tab-settings') return '/parametres';
  if (route === 'parametres-societe' || route === 'tab-settings-company') return '/parametres-societe';
  if (route === 'parametres-listes' || route === 'tab-settings-referentiels') return '/parametres-listes';
  if (route === 'parametres-categories' || route === 'tab-settings-categories') return '/parametres-categories';
  if (route === 'parametres-utilisateurs' || route === 'tab-settings-users') return '/parametres-utilisateurs';
  if (route === 'user-detail') return `/utilisateur/${safeId(params.id || activeDetailUserId || '')}`;
  if (route === 'parametres-droits' || route === 'tab-settings-permissions') return '/parametres-droits';
  return '/' + String(route || '').replace(/^\/+/, '');
}

function navigateTo(route, params = {}) {
  const newPath = buildCleanRoutePath(route, params);
  pushAppPath(newPath);
  handleAppRouting();
}

function parseCurrentAppRoute() {
  // 1. Compatibilité ascendante avec les anciens liens #route?id=... (convertis proprement en URL sans #)
  const rawHash = (window.location.hash || '').replace(/^#/, '').trim();
  if (rawHash && !rawHash.startsWith('gm-landing-')) {
    const [hRoute, hQuery] = rawHash.split('?');
    const hParams = {};
    if (hQuery) {
      hQuery.split('&').forEach(p => {
        const [k, v] = p.split('=');
        if (k) hParams[k] = decodeURIComponent(v || '');
      });
    }
    const upgradedPath = buildCleanRoutePath(hRoute, hParams);
    try {
      if (history.replaceState) history.replaceState({ path: upgradedPath }, '', upgradedPath);
    } catch (_) {}
    return { routePart: hRoute, params: hParams };
  }

  // 2. Lecture des vraies URLs propres (/vendre, /entrees, /vente/SALE-123, /client/CLI-001...)
  const cleanPath = String(window.location.pathname || '/').replace(/\/+$/, '') || '/';
  const searchParams = new URLSearchParams(window.location.search || '');
  const params = {};
  for (const [k, v] of searchParams.entries()) params[k] = v;

  if (cleanPath === '/' || cleanPath === '/index.html' || cleanPath === '/login' || cleanPath === '/connexion' || cleanPath === '/collection' || cleanPath === '/contact') {
    return { routePart: '', params };
  }

  const segments = cleanPath.replace(/^\/+/, '').split('/').filter(Boolean);
  const head = (segments[0] || '').toLowerCase();
  const tailId = segments[1] ? decodeURIComponent(segments.slice(1).join('/')) : (params.id || '');

  if (head === 'client' && tailId) return { routePart: 'client-detail', params: { ...params, id: tailId } };
  if (head === 'fournisseur' && tailId) return { routePart: 'fournisseur-detail', params: { ...params, id: tailId } };
  if (head === 'commercial' && tailId) return { routePart: 'commercial-detail', params: { ...params, id: tailId } };
  if (head === 'article' && tailId) return { routePart: 'article-detail', params: { ...params, id: tailId } };
  if (head === 'vente' && tailId) return { routePart: 'sale-detail', params: { ...params, id: tailId } };
  if (head === 'utilisateur' && tailId) return { routePart: 'user-detail', params: { ...params, id: tailId } };

  return { routePart: head, params };
}

function handleAppRouting() {
  const { routePart, params } = parseCurrentAppRoute();
  if (!routePart) {
    // Page d'accueil à la connexion : Caisse du Jour (Admin / Directeur / Associé / Employé), ou Espace Commercial pour un commercial
    let defaultRoute = 'stock';
    if (currentUser && getEffectiveViewRole() === 'commercial') defaultRoute = 'commerciaux';
    else if (canAccessTab('tab-caisse')) defaultRoute = 'caisse';
    else if (canAccessTab('tab-pos')) defaultRoute = 'vendre';
    pushAppPath(buildCleanRoutePath(defaultRoute), true);
    handleAppRouting();
    return;
  }

  switch (routePart) {
    case 'caisse':
    case 'tab-caisse':
      switchTab('tab-caisse');
      break;

    case 'vendre':
    case 'ventes':
    case 'pos':
    case 'tab-pos':
      switchTab('tab-pos');
      break;

    case 'commandes':
    case 'orders':
    case 'tab-orders':
      switchTab('tab-orders');
      break;

    case 'clients':
      switchTab('tab-partners');
      switchPartnersSubtab('clients');
      break;

    case 'client-detail':
      if (params.id) {
        openClientDetailPage(params.id, false);
      } else {
        navigateTo('clients');
      }
      break;

    case 'credits':
      switchTab('tab-partners', true);
      switchPartnersSubtab('credits', false);
      break;

    case 'layaways':
    case 'mensualites':
      switchTab('tab-partners', true);
      switchPartnersSubtab('layaways', false);
      break;

    case 'fournisseurs':
    case 'suppliers':
    case 'tab-suppliers':
      switchTab('tab-suppliers');
      break;

    case 'fournisseur-detail':
      if (params.id) {
        openSupplierDetailPage(params.id, false);
      } else {
        navigateTo('fournisseurs');
      }
      break;

    case 'commerciaux':
    case 'tab-commerciaux':
      switchTab('tab-commerciaux');
      showCommerciauxGlobalList();
      break;

    case 'commercial-detail':
      if (params.id) {
        openCommercialDetailPage(params.id, false);
      } else {
        navigateTo('commerciaux');
      }
      break;

    case 'stock':
    case 'tab-stock':
      switchTab('tab-stock');
      break;

    case 'article-detail':
      if (params.id) {
        openProductDetailPage(params.id, false);
      } else {
        navigateTo('stock');
      }
      break;

    case 'devis':
    case 'quotes':
    case 'tab-quotes':
      switchTab('tab-quotes');
      break;

    case 'whatsapp':
    case 'tab-whatsapp':
      switchTab('tab-whatsapp');
      break;

    case 'historique-ventes':
    case 'sales-history':
    case 'tab-sales-history':
      switchTab('tab-sales-history');
      break;

    case 'sale-detail':
      if (params.id) {
        openSaleDetailPage(params.id, false);
      } else {
        navigateTo('sales-history');
      }
      break;

    case 'historique-stock':
    case 'stock-history':
    case 'tab-stock-history':
      switchTab('tab-stock-history');
      break;

    case 'actionnariat':
    case 'tab-actionnariat':
      switchTab('tab-actionnariat');
      break;

    case 'entrees':
    case 'tab-entrees':
      switchTab('tab-entrees');
      break;

    case 'sorties':
    case 'depenses':
    case 'tab-depenses':
      switchTab('tab-depenses');
      break;

    case 'comptabilite':
    case 'tab-comptabilite':
      switchTab('tab-comptabilite');
      break;

    case 'pilotage':
    case 'dashboard':
    case 'tab-dashboard':
      switchTab('tab-dashboard');
      break;

    case 'audit':
    case 'tab-audit':
      switchTab('tab-audit');
      break;

    case 'parametres':
    case 'settings':
    case 'tab-settings':
      switchTab('tab-settings');
      break;

    case 'parametres-societe':
    case 'tab-settings-company':
      switchTab('tab-settings-company');
      break;

    case 'parametres-listes':
    case 'tab-settings-referentiels':
      switchTab('tab-settings-referentiels');
      break;

    case 'parametres-categories':
    case 'tab-settings-categories':
      switchTab('tab-settings-categories');
      break;

    case 'parametres-utilisateurs':
    case 'tab-settings-users':
      switchTab('tab-settings-users');
      break;

    case 'user-detail':
      if (params.id) {
        openUserDetailPage(params.id, false);
      } else if (currentUser && currentUser.id) {
        openUserDetailPage(currentUser.id, false);
      } else {
        navigateTo('parametres-utilisateurs');
      }
      break;

    case 'parametres-droits':
    case 'tab-settings-permissions':
      switchTab('tab-settings-permissions');
      break;

    default:
      if (document.getElementById(routePart)) {
        switchTab(routePart);
      } else {
        switchTab(canAccessTab('tab-caisse') ? 'tab-caisse' : 'tab-pos');
      }
      break;
  }
}

async function loadCategories() {
  const res = await api('/api/categories');
  if (res.success) {
    categoriesList = res.categories;
    populateCategorySelects();
    const catCountEl = document.getElementById('categoriesPageCountBadge');
    if (catCountEl) catCountEl.innerText = `${categoriesList.length} catégorie(s)`;
    const hubCatEl = document.getElementById('hubCategoriesCountBadge');
    if (hubCatEl) hubCatEl.innerText = `${categoriesList.length} catégorie(s)`;
  }
}

let quickClientTargetSelectId = null;
let quickSupplierTargetSelectId = null;

async function loadClients() {
  const res = await api('/api/clients');
  if (res.success && res.clients) {
    clientsList = res.clients;
    populateClientSelects();
    renderClientsTable(clientsList);
  }
}

function getDefaultDummyClient() {
  const existing = (clientsList || []).find(c => c && (c.is_default || c.id === 'CLI-001'));
  if (existing) return existing;
  return {
    id: 'CLI-001',
    name: 'Client Comptoir (Anonyme)',
    phone: '',
    city: 'Douala',
    address: 'Comptoir',
    credit_limit: 0,
    solde: 0,
    is_default: true
  };
}

function isDummyDefaultClientObj(c) {
  if (!c) return true;
  if (typeof c === 'string') return !c || c === 'CLI-001' || c === 'CLI-COMPTOIR';
  return Boolean(c.is_default || c.id === 'CLI-001' || c.id === 'CLI-COMPTOIR');
}

function resolveSelectedBuyerObject(rawVal) {
  const val = String(rawVal || '').trim();
  if (!val || val === 'CLI-001' || val === 'CLI-COMPTOIR') {
    return getDefaultDummyClient();
  }
  if (val.startsWith('SUP:')) {
    const supId = val.slice(4);
    const sup = (suppliersList || []).find(s => s.id === supId);
    if (sup) {
      return {
        id: 'SUP:' + sup.id,
        name: sup.name,
        phone: sup.phone || '',
        city: sup.city || 'Douala',
        niu: sup.contribuable || '',
        buyer_source_type: 'supplier',
        source_entity_id: sup.id
      };
    }
  }
  if (val.startsWith('COM:')) {
    const commId = val.slice(4);
    const comm = (commerciauxList || []).find(c => c.id === commId);
    if (comm) {
      return {
        id: 'COM:' + comm.id,
        name: comm.name,
        phone: comm.phone || '',
        city: 'Douala',
        niu: '',
        buyer_source_type: 'commercial',
        source_entity_id: comm.id
      };
    }
  }
  return (clientsList || []).find(c => c.id === val) || getDefaultDummyClient();
}

function populateClientSelects() {
  const selects = ['posClientSelect', 'orderClientSelect', 'creditClientSelect', 'advanceSaleClientSelect', 'quoteClientSelect'];
  const linkedClientIds = new Set((clientsList || []).map(c => c.id));
  const linkedSupplierIds = new Set((clientsList || []).map(c => c.linked_supplier_id).filter(Boolean));
  const linkedCommIds = new Set((clientsList || []).map(c => c.linked_commercial_id).filter(Boolean));

  const dummyClient = getDefaultDummyClient();
  const namedClients = (clientsList || []).filter(c => c && !c.is_default && c.id !== 'CLI-001');

  selects.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const currentVal = el.value;
    el.innerHTML = '';

    const isCreditOnlySelect = (id === 'advanceSaleClientSelect' || id === 'creditClientSelect' || id === 'orderClientSelect');

    if (isCreditOnlySelect) {
      const placeholderOpt = document.createElement('option');
      placeholderOpt.value = '';
      placeholderOpt.innerText = '-- Choisir un client nominatif ou + Nouveau Client --';
      el.appendChild(placeholderOpt);
    } else {
      // Client par défaut (anonyme / de passage) toujours en première position sur Vendre & Devis
      const dummyOpt = document.createElement('option');
      dummyOpt.value = dummyClient.id || 'CLI-001';
      dummyOpt.innerText = `👤 ${dummyClient.name || 'Client Comptoir (Anonyme)'} — par défaut`;
      dummyOpt.dataset.search = `${dummyClient.name || ''} client comptoir anonyme passage par defaut dummy sans nom`;
      el.appendChild(dummyOpt);
    }

    const includeAllContacts = (id === 'posClientSelect' || id === 'creditClientSelect' || id === 'advanceSaleClientSelect' || id === 'quoteClientSelect');

    // Groupe 1 : Clients enregistrés (nominatifs)
    const grpClients = document.createElement('optgroup');
    grpClients.label = '👥 Clients enregistrés';
    namedClients.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      const phonePart = c.phone ? ` — ${c.phone}` : '';
      const cityPart = c.city ? ` (${c.city})` : '';
      opt.innerText = `${c.name}${phonePart}${cityPart}`;
      const digits = String(c.phone || '').replace(/\D/g, '');
      opt.dataset.search = `${c.name || ''} ${c.phone || ''} ${digits} ${c.city || ''} ${c.address || ''} ${c.niu || ''} client`;
      grpClients.appendChild(opt);
    });
    el.appendChild(grpClients);

    if (includeAllContacts) {
      // Groupe 2 : Fournisseurs & Usines (vente possible -> ajout auto en client)
      const availSuppliers = (suppliersList || []).filter(s => !linkedSupplierIds.has(s.id));
      if (availSuppliers.length > 0) {
        const grpSup = document.createElement('optgroup');
        grpSup.label = '🏭 Fournisseurs & Usines (ajout auto en client à la vente)';
        availSuppliers.forEach(s => {
          const opt = document.createElement('option');
          opt.value = 'SUP:' + s.id;
          const phonePart = s.phone ? ` — ${s.phone}` : '';
          opt.innerText = `🏭 ${s.name}${phonePart} (${s.city || 'Fournisseur'}) [Fournisseur]`;
          const digits = String(s.phone || '').replace(/\D/g, '');
          opt.dataset.search = `${s.name || ''} ${s.phone || ''} ${digits} ${s.city || ''} ${s.category || ''} ${s.contribuable || ''} fournisseur usine`;
          grpSup.appendChild(opt);
        });
        el.appendChild(grpSup);
      }

      // Groupe 3 : Commerciaux & Apporteurs (vente possible -> ajout auto en client)
      const availComms = (commerciauxList || []).filter(cm =>
        !linkedCommIds.has(cm.id) && !(cm.client_id && linkedClientIds.has(cm.client_id))
      );
      if (availComms.length > 0) {
        const grpComm = document.createElement('optgroup');
        grpComm.label = '🤝 Commerciaux & Apporteurs (ajout auto en client à la vente)';
        availComms.forEach(cm => {
          const opt = document.createElement('option');
          opt.value = 'COM:' + cm.id;
          const phonePart = cm.phone ? ` — ${cm.phone}` : '';
          const codePart = cm.code_promo ? ` (${cm.code_promo})` : '';
          opt.innerText = `🤝 ${cm.name}${phonePart}${codePart} [Commercial]`;
          const digits = String(cm.phone || '').replace(/\D/g, '');
          opt.dataset.search = `${cm.name || ''} ${cm.phone || ''} ${digits} ${cm.code_promo || ''} ${cm.profession || ''} commercial apporteur`;
          grpComm.appendChild(opt);
        });
        el.appendChild(grpComm);
      }
    }

    if (currentVal && Array.from(el.options).some(o => o.value === currentVal)) {
      el.value = currentVal;
    } else if (el.options.length > 0) {
      el.value = el.options[0].value;
    }
    el.dispatchEvent(new Event('change', { bubbles: false }));
  });
  if (typeof populatePosReferralClients === 'function') populatePosReferralClients();
}

function renderClientsTable(list) {
  const tbody = document.getElementById('tbodyClientsList');
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!list || list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:15px; color:#94a3b8;">Aucun client trouvé.</td></tr>';
    return;
  }
  list.forEach(c => {
    // Calcul encours crédit restant pour ce client
    const clientCredits = (clientCreditsList || []).filter(cred => {
      return (cred.client_id && cred.client_id === c.id) ||
             (cred.client_name && cred.client_name.toLowerCase() === c.name.toLowerCase());
    });
    const creditRemaining = clientCredits.reduce((sum, cred) => {
      if (cred.statut !== 'SOLDE') return sum + (Number(cred.solde_restant_du) || 0);
      return sum;
    }, 0);

    const linkedComm = (commerciauxList || []).find(cm => cm.client_id === c.id || (c.commercial_id && cm.id === c.commercial_id));
    const promoCode = linkedComm ? linkedComm.code_promo : (c.code_promo || '');
    const avoir = Number(c.avoir_disponible) || 0;

    const tr = document.createElement('tr');
    tr.className = 'clickable-detail-row';
    tr.title = 'Double-cliquer pour ouvrir la fiche détaillée du client';
    tr.ondblclick = () => navigateTo('client-detail', { id: c.id });
    tr.innerHTML = `
      <td>
        ${renderClientLink(c, c.name)}
        ${(c.is_default || c.id === 'CLI-001') ? `<span class="badge" style="background:#e0f2fe; color:#0369a1; border:1px solid #bae6fd; font-size:10px; font-weight:700; margin-left:6px;">Par défaut (Anonyme)</span>` : ''}
        ${promoCode ? `<span class="badge" style="${linkedComm ? 'background:#fef3c7; color:#b45309; border:1px solid #f59e0b;' : 'background:#f1f5f9; color:#334155; border:1px solid #cbd5e1;'} font-size:10px; font-weight:700; margin-left:6px; font-family:monospace;">${linkedComm ? '⭐ ' : 'Code: '}${promoCode}</span>` : ''}
        <br>
        <small style="color:#64748b;">
          ${c.niu ? 'NIU: ' + c.niu : 'Particulier'}
          ${avoir > 0 ? ` • <strong style="color:#059669;">Avoir: ${avoir.toLocaleString()} F</strong>` : ''}
        </small>
      </td>
      <td>
        <i class="fa-solid fa-phone text-muted"></i> ${c.phone || '-'}
        ${c.email ? `<div style="font-size:11px; color:#2563eb;"><i class="fa-solid fa-envelope"></i> ${escapeDialogHtml(c.email)}</div>` : ''}
      </td>
      <td>${c.city || 'Douala'}${c.address ? ' — ' + c.address : ''}</td>
      <td style="text-align:right; font-weight:700; color:${creditRemaining > 0 ? '#dc2626' : '#059669'};">
        ${creditRemaining > 0 ? Number(creditRemaining).toLocaleString() + ' FCFA' : '<span style="color:#64748b; font-weight:normal;">Aucun</span>'}
      </td>
      <td style="text-align:center; white-space:nowrap;">
        <button class="btn btn-sm btn-outline-primary" style="padding:3px 8px; font-size:11px; margin-right:3px;" onclick="navigateTo('client-detail', { id: '${c.id}' })" title="Voir la fiche détaillée du client">
          <i class="fa-solid fa-id-card"></i> Fiche
        </button>
        <button class="btn btn-sm btn-primary" style="padding:3px 8px; font-size:11px; margin-right:3px;" onclick="serveClientAtPos('${c.id}')" title="Initier une vente pour ce client">
          <i class="fa-solid fa-cart-shopping"></i> Vente
        </button>
        ${hasPermission('clients.manage') ? `
          <button class="btn btn-sm btn-outline-secondary" style="padding:3px 7px; font-size:11px; margin-right:3px;" onclick="editClientQuick('${c.id}')" title="Modifier ce client">
            <i class="fa-solid fa-pen"></i>
          </button>
        ` : ''}
        ${!c.is_default && c.id !== 'CLI-001' && hasPermission('clients.delete') ? `
          <button class="btn btn-sm btn-danger" style="padding:3px 7px; font-size:11px;" onclick="deleteClient('${c.id}', '${String(c.name || '').replace(/'/g, "\\'")}')" title="Supprimer ce client">
            <i class="fa-solid fa-trash"></i>
          </button>
        ` : ''}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function filterClientsTable() {
  const q = (document.getElementById('searchClientsInput')?.value || '').toLowerCase().trim();
  if (!q) {
    renderClientsTable(clientsList);
    return;
  }
  const filtered = clientsList.filter(c => 
    (c.name && c.name.toLowerCase().includes(q)) ||
    (c.phone && c.phone.toLowerCase().includes(q)) ||
    (c.city && c.city.toLowerCase().includes(q)) ||
    (c.address && c.address.toLowerCase().includes(q)) ||
    (c.niu && c.niu.toLowerCase().includes(q))
  );
  renderClientsTable(filtered);
}

function serveClientAtPos(clientId) {
  switchTab('tab-pos');
  const sel = document.getElementById('posClientSelect');
  if (sel) sel.value = clientId;
}

async function loadSuppliers() {
  const res = await api('/api/suppliers');
  if (res.success && res.suppliers) {
    suppliersList = res.suppliers;
    populateSupplierSelects();
    populateClientSelects();
    renderSuppliersTable(suppliersList);
  }
}

function populateSupplierSelects() {
  const selects = ['orderSupplierSelect', 'entrySupplierSelect'];
  selects.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const currentVal = el.value;
    el.innerHTML = '';
    suppliersList.forEach(s => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.innerText = `${s.name} (${s.category})`;
      el.appendChild(opt);
    });
    if (currentVal && suppliersList.some(s => s.id === currentVal)) {
      el.value = currentVal;
    }
  });
}

function renderSuppliersTable(list) {
  const tbody = document.getElementById('tbodySuppliersList');
  if (!tbody) return;
  tbody.innerHTML = '';
  if (!list || list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:15px; color:#94a3b8;">Aucun fournisseur trouvé.</td></tr>';
    return;
  }
  list.forEach(s => {
    const linkedCount = getProductsLinkedToSupplier(s).length;
    const tr = document.createElement('tr');
    tr.className = 'clickable-detail-row';
    tr.title = 'Double-cliquer pour ouvrir la fiche détaillée du fournisseur';
    tr.ondblclick = () => navigateTo('fournisseur-detail', { id: s.id });
    tr.innerHTML = `
      <td>
        ${renderSupplierLink(s, s.name)}
        <div style="margin-top:3px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="status-pill gray" style="font-size:10px; padding:1px 6px;"><i class="fa-solid fa-cubes"></i> ${linkedCount} article(s) lié(s)</span>
          ${s.code_promo ? `<code style="font-size:10px; background:#f1f5f9; color:#334155; padding:1px 5px; border-radius:4px;">${escapeDialogHtml(s.code_promo)}</code>` : ''}
        </div>
      </td>
      <td><span class="status-pill blue">${s.category || 'Matériaux'}</span></td>
      <td><i class="fa-solid fa-phone text-muted"></i> ${s.phone || '-'} <br><small style="color:#64748b;">${s.city || 'Douala'}</small></td>
      <td><small>${s.contribuable || '-'}</small></td>
      <td style="text-align:center; white-space:nowrap;">
        <button class="btn btn-sm btn-outline-primary" style="padding:3px 8px; font-size:11px; margin-right:3px;" onclick="navigateTo('fournisseur-detail', { id: '${s.id}' })" title="Voir la fiche détaillée de l'usine partenaire">
          <i class="fa-solid fa-industry"></i> Fiche
        </button>
        ${hasPermission('clients.manage') ? `
          <button class="btn btn-sm btn-outline-secondary" style="padding:3px 7px; font-size:11px; margin-right:3px;" onclick="editSupplierQuick('${s.id}')" title="Modifier ce fournisseur">
            <i class="fa-solid fa-pen"></i>
          </button>
        ` : ''}
        ${hasPermission('clients.delete') ? `
          <button class="btn btn-sm btn-danger" style="padding:3px 7px; font-size:11px;" onclick="deleteSupplier('${s.id}', '${String(s.name || '').replace(/'/g, "\\'")}')" title="Supprimer ce fournisseur">
            <i class="fa-solid fa-trash"></i>
          </button>
        ` : ''}
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function filterSuppliersTable() {
  const q = (document.getElementById('searchSuppliersInput')?.value || '').toLowerCase().trim();
  if (!q) {
    renderSuppliersTable(suppliersList);
    return;
  }
  const filtered = suppliersList.filter(s => 
    (s.name && s.name.toLowerCase().includes(q)) ||
    (s.phone && s.phone.toLowerCase().includes(q)) ||
    (s.category && s.category.toLowerCase().includes(q)) ||
    (s.city && s.city.toLowerCase().includes(q)) ||
    (s.contribuable && s.contribuable.toLowerCase().includes(q))
  );
  renderSuppliersTable(filtered);
}

// ==========================================
// FORMULAIRES RAPIDES : CLIENT & FOURNISSEUR
// ==========================================

function openQuickClientModal(targetSelectId = null) {
  quickClientTargetSelectId = targetSelectId;
  document.getElementById('quickClientName').value = '';
  document.getElementById('quickClientPhone').value = '';
  const qcEmail = document.getElementById('quickClientEmail');
  if (qcEmail) qcEmail.value = '';
  document.getElementById('quickClientCity').value = 'Douala';
  document.getElementById('quickClientAddress').value = '';
  document.getElementById('quickClientNiu').value = '';
  
  const modal = document.getElementById('modalQuickClient');
  if (modal) modal.style.display = 'flex';
  FormDraftManager.check('quick_client');
  setTimeout(() => {
    document.getElementById('quickClientName')?.focus();
  }, 100);
}

function closeQuickClientModal() {
  FormDraftManager.saveNow('quick_client');
  const modal = document.getElementById('modalQuickClient');
  if (modal) modal.style.display = 'none';
  quickClientTargetSelectId = null;
}

async function submitQuickClient() {
  const name = document.getElementById('quickClientName').value.trim();
  const phone = document.getElementById('quickClientPhone').value.trim();
  const email = (document.getElementById('quickClientEmail')?.value || '').trim().toLowerCase();
  const city = document.getElementById('quickClientCity').value.trim() || 'Douala';
  const address = document.getElementById('quickClientAddress').value.trim();
  const niu = document.getElementById('quickClientNiu').value.trim();

  if (!name) {
    showAppToast("Nom Obligatoire", "Veuillez renseigner le nom complet ou l'entreprise du client.", "warning");
    document.getElementById('quickClientName').focus();
    return;
  }

  const payload = { name, phone, email, city, address, niu };
  const res = await apiWithDuplicateConfirm('/api/clients', 'POST', payload, `le client « ${name} »`);
  if (res.cancelled) return;

  if (res.success && res.client) {
    const newClient = res.client;
    await loadClients();

    // Auto-select in caller dropdown
    if (quickClientTargetSelectId) {
      const targetEl = document.getElementById(quickClientTargetSelectId);
      if (targetEl) {
        targetEl.value = newClient.id;
        targetEl.dispatchEvent(new Event('change', { bubbles: true }));
        if (quickClientTargetSelectId === 'quoteClientSelect') {
          onQuoteClientChange();
        }
        // Si créé depuis le modal d'avance/paiement différé, synchroniser aussi le sélecteur POS principal
        if (quickClientTargetSelectId === 'advanceSaleClientSelect') {
          const posSel = document.getElementById('posClientSelect');
          if (posSel) {
            posSel.value = newClient.id;
            posSel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }
    }

    closeQuickClientModal();
    FormDraftManager.clear('quick_client');
    showAppToast("Client Enregistré", `Client "${newClient.name}" enregistré avec succès et sélectionné !`, "success", 4000);
  } else {
    showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement du client.", "error");
  }
}

function openQuickSupplierModal(targetSelectId = null) {
  quickSupplierTargetSelectId = targetSelectId;
  document.getElementById('quickSupplierName').value = '';
  document.getElementById('quickSupplierPhone').value = '';
  document.getElementById('quickSupplierCity').value = 'Douala';
  document.getElementById('quickSupplierCategory').value = 'Tôles Bac Alu & Gouttières';
  document.getElementById('quickSupplierContribuable').value = '';
  supModalSelectedProductIds.clear();
  const supSearch = document.getElementById('supProductsSearchInput');
  if (supSearch) supSearch.value = '';
  renderSupProductsChecklist();

  const modal = document.getElementById('modalQuickSupplier');
  if (modal) modal.style.display = 'flex';
  FormDraftManager.check('quick_supplier');
  setTimeout(() => {
    document.getElementById('quickSupplierName')?.focus();
  }, 100);
}

function closeQuickSupplierModal() {
  FormDraftManager.saveNow('quick_supplier');
  const modal = document.getElementById('modalQuickSupplier');
  if (modal) modal.style.display = 'none';
  quickSupplierTargetSelectId = null;
}

async function submitQuickSupplier() {
  const name = document.getElementById('quickSupplierName').value.trim();
  const phone = document.getElementById('quickSupplierPhone').value.trim();
  const city = document.getElementById('quickSupplierCity').value.trim() || 'Douala';
  const category = document.getElementById('quickSupplierCategory').value.trim() || 'Matériaux de construction';
  const contribuable = document.getElementById('quickSupplierContribuable').value.trim();
  const productIds = Array.from(supModalSelectedProductIds);

  if (!name) {
    showAppToast("Nom Obligatoire", "Veuillez renseigner le nom de l'usine ou du fournisseur.", "warning");
    document.getElementById('quickSupplierName').focus();
    return;
  }

  const payload = { name, phone, city, category, contribuable, product_ids: productIds };
  const res = await apiWithDuplicateConfirm('/api/suppliers', 'POST', payload, `le fournisseur « ${name} »`);
  if (res.cancelled) return;

  if (res.success && res.supplier) {
    const newSup = res.supplier;
    await loadSuppliers();
    if (productIds.length > 0) {
      await loadStockInventory();
    }

    if (quickSupplierTargetSelectId === '__PROD_MULTI__') {
      prodModalSelectedSupplierIds.add(newSup.id);
      renderProdSuppliersChecklist();
    } else if (quickSupplierTargetSelectId) {
      const targetEl = document.getElementById(quickSupplierTargetSelectId);
      if (targetEl) targetEl.value = newSup.id;
    }

    closeQuickSupplierModal();
    FormDraftManager.clear('quick_supplier');
    showAppToast("Fournisseur Enregistré", `Fournisseur "${newSup.name}" enregistré${productIds.length ? ` avec ${productIds.length} article(s) lié(s)` : ''} !`, "success", 4000);
  } else {
    showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement du fournisseur.", "error");
  }
}

// ====================================================================
// 2. ÉCRAN 1 : VENTE DIRECTE EN BOUTIQUE & RÉDUCTIONS TEMPORAIRES
// ====================================================================
function getTodayYmdLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function initPosSaleDate(forceReset = false) {
  const el = document.getElementById('posSaleDateInput');
  if (!el) return;
  const today = getTodayYmdLocal();
  if (forceReset || !el.value) {
    el.value = today;
  }
  onPosSaleDateChanged();
}

function onPosSaleDateChanged() {
  const el = document.getElementById('posSaleDateInput');
  if (!el) return;
  const today = getTodayYmdLocal();
  const isDifferent = Boolean(el.value && el.value !== today);
  el.style.borderColor = isDifferent ? '#d97706' : '#cbd5e1';
  el.style.background = isDifferent ? '#fffbeb' : '#ffffff';
  el.style.color = isDifferent ? '#92400e' : '#1e293b';
}

function getSelectedPosSaleDate() {
  const el = document.getElementById('posSaleDateInput');
  const val = (el && el.value ? el.value : '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : getTodayYmdLocal();
}

async function loadPosCatalog() {
  initPosSaleDate(false);
  const res = await api('/api/products');
  if (res.success && res.products) {
    productsList = res.products;
    populateCategorySelects();
    if (typeof initPosCartSessionsIfNeeded === 'function') initPosCartSessionsIfNeeded();
    renderPosCatalog(getActiveProducts());
    populateProductSelects();
    checkStockAlerts();
  }
}

function filterPosCatalog() {
  const query = document.getElementById('posSearchInput').value.toLowerCase().trim();
  const cat = document.getElementById('posCatSelect').value;

  const filtered = getActiveProducts().filter(p => {
    const matchCat = (cat === 'all' || p.category_id === cat);
    const matchQuery = (
      p.name.toLowerCase().includes(query) ||
      p.code.toLowerCase().includes(query) ||
      (p.barcode && p.barcode.includes(query))
    );
    return matchCat && matchQuery;
  });

  renderPosCatalog(filtered);
}

let currentPosTariff = 'DETAIL';
let isPosQuoteMode = false;

function getPosTvaFactor() {
  if (typeof companySettings !== 'undefined' && companySettings) {
    if (companySettings.tva_active === false) return 1;
    const rate = Number(companySettings.tva_rate);
    return 1 + ((isNaN(rate) ? 19.25 : rate) / 100);
  }
  return 1.1925;
}

function toggleTileCalculator() {
  const box = document.getElementById('boxTileCalculator');
  const icon = document.getElementById('iconToggleCalc');
  const label = document.getElementById('labelToggleCalc');
  if (!box) return;

  if (box.style.display === 'none' || !box.style.display) {
    box.style.display = 'block';
    if (icon) icon.className = 'fa-solid fa-chevron-up';
    if (label) label.innerText = 'Masquer le calculateur';
  } else {
    box.style.display = 'none';
    if (icon) icon.className = 'fa-solid fa-chevron-down';
    if (label) label.innerText = 'Ouvrir le calculateur';
  }
}

function setPosTariff(tariff) {
  currentPosTariff = tariff;
  const btnDetail = document.getElementById('btnTariffDetail');
  const btnGros = document.getElementById('btnTariffGros');
  const labelActive = document.getElementById('activeTariffLabel');
  const tvaFactor = getPosTvaFactor();

  if (tariff === 'GROS') {
    if (btnDetail) btnDetail.className = 'btn btn-sm btn-outline-primary';
    if (btnGros) btnGros.className = 'btn btn-sm btn-primary';
    if (labelActive) {
      labelActive.innerText = 'Prix négocié (Réf. Gros)';
      labelActive.style.color = '#0f766e';
    }
  } else {
    if (btnDetail) btnDetail.className = 'btn btn-sm btn-primary';
    if (btnGros) btnGros.className = 'btn btn-sm btn-outline-primary';
    if (labelActive) {
      labelActive.innerText = 'Prix négocié (Réf. Détail)';
      labelActive.style.color = '#2563eb';
    }
  }

  // Remplissage rapide des articles déjà dans le panier avec le tarif de référence choisi (toujours modifiable manuellement)
  let updatedCount = 0;
  currentPosCart.forEach(it => {
    if (!it.is_prestation) {
      const prod = productsList.find(p => p.id === it.product_id);
      if (prod) {
        const detailTtc = Number(prod.prix_vente_detail_ttc || prod.prix_vente_ttc) || 0;
        const grosTtc = Number(prod.prix_vente_gros_ttc) || Math.round((detailTtc * 0.88) / 25) * 25;
        it.tariff = tariff;
        it.prix_unitaire_ttc = (tariff === 'GROS') ? grosTtc : detailTtc;
        it.prix_unitaire_ht = Math.round(it.prix_unitaire_ttc / tvaFactor);
        updatedCount++;
      }
    }
  });

  if (updatedCount > 0) {
    showAppToast(
      tariff === 'GROS' ? 'Prix de référence Gros appliqués' : 'Prix de référence Détail appliqués',
      `${updatedCount} ligne(s) pré-remplie(s). Vous pouvez ajuster librement chaque prix négocié.`,
      'info',
      3000
    );
  }

  renderPosCart();
  filterPosCatalog();
}

function applyRefPriceToCartItem(productId, price, tariffLabel) {
  const item = currentPosCart.find(it => it.product_id === productId);
  if (!item) return;
  const numPrice = Math.max(0, Math.round(Number(price) || 0));
  const tvaFactor = getPosTvaFactor();
  item.prix_unitaire_ttc = numPrice > 0 ? numPrice : '';
  item.prix_unitaire_ht = numPrice > 0 ? Math.round(numPrice / tvaFactor) : 0;
  item.tariff = tariffLabel || 'NEGOCIE';
  renderPosCart();
}

function toggleItemTariff(productId) {
  const item = currentPosCart.find(it => it.product_id === productId);
  if (!item || item.is_prestation) return;
  const prod = productsList.find(p => p.id === productId);
  if (!prod) return;

  const detailTtc = Number(prod.prix_vente_detail_ttc || prod.prix_vente_ttc) || 0;
  const grosTtc = Number(prod.prix_vente_gros_ttc) || Math.round((detailTtc * 0.88) / 25) * 25;

  if (item.tariff === 'GROS') {
    applyRefPriceToCartItem(productId, detailTtc, 'DETAIL');
  } else {
    applyRefPriceToCartItem(productId, grosTtc, 'GROS');
  }
}

function renderPosCatalog(products) {
  const tbody = document.getElementById('tbodyPosCatalog');
  tbody.innerHTML = '';

  const countBadge = document.getElementById('posCatalogCountBadge');
  if (countBadge) countBadge.innerText = `${(products || []).length}`;

  products.forEach((p, idx) => {
    const stockQty = Number(p.stock_actuel) || 0;
    const stockMin = Number(p.stock_mini) || 0;
    const isUnset = stockQty <= 0 && stockMin <= 0;
    const isLow = stockMin > 0 && stockQty <= stockMin;
    const isOut = stockQty <= 0;

    let stockBadge = '';
    if (isUnset) {
      stockBadge = '<span class="pos-stock-pill">À renseigner</span>';
    } else if (isOut) {
      stockBadge = '<span class="pos-stock-pill is-out">Épuisé</span>';
    } else {
      stockBadge = `<span class="pos-stock-pill">${formatProductStockQty(stockQty, p, true)}</span>`;
    }

    const detailTtc = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
    const grosTtc = Number(p.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
    const defaultPrice = (currentPosTariff === 'GROS' && grosTtc > 0) ? grosTtc : detailTtc;
    const isDetailSel = detailTtc > 0 && Math.round(defaultPrice) === Math.round(detailTtc);
    const isGrosSel = grosTtc > 0 && Math.round(defaultPrice) === Math.round(grosTtc);
    const isTile = isTileProductClient(p);
    const m2Factor = getProductM2PerCartonClient(p);
    const pcsPerCtn = isTile ? (Number(p.pieces_par_carton) || 0) : 0;
    const priceSuffix = isTile ? '/m²' : '';
    const qtyUnitLabel = isTile ? 'carton' : (p.unite_vente || p.unite_stock || 'u');
    const specTxt = p.format || p.epaisseur || '';
    const inCart = currentPosCart.find(it => it.product_id === p.id);
    const inCartBadge = inCart
      ? `<span class="pos-neutral-pill" style="font-size:9.5px; padding:1px 5px; margin-left:4px;">🛒 ${inCart.sell_mode === 'piece' && inCart.quantite_pieces ? `${inCart.quantite_pieces} pcs` : `${inCart.quantite}${isTile ? ' ctn' : ''}`}</span>`
      : '';
    const safeId = escapeHtmlAttr(p.id);
    const rowKey = `r${idx}`;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="pos-name-cell">
        <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:6px;">
          <div style="display:flex; align-items:center; gap:7px; min-width:0; flex:1;">
            ${p.photo_url ? `<img src="${p.photo_url}" class="prod-thumb-sm" alt="" onclick="event.stopPropagation(); openProductPhotoLightbox('${p.photo_url}', '${String(p.name || '').replace(/'/g, "\\'")}')" style="cursor:zoom-in; width:34px; height:34px;">` : ''}
            <div style="min-width:0; flex:1;">
              <div style="display:block; line-height:1.2; font-size:12.8px;">${renderProductLink(p, p.name)}${inCartBadge}</div>
              ${(specTxt || isTile || p.tile_origin) ? `<small style="color:#64748b; font-size:10.5px; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${[specTxt, isTile ? `${formatM2Value(m2Factor)} m²/ctn` : '', p.tile_origin || ''].filter(Boolean).map(escapeDialogHtml).join(' • ')}</small>` : ''}
            </div>
          </div>
          <span class="pos-mobile-stock-inline">${stockBadge}</span>
        </div>
      </td>
      <td class="pos-stock-cell-desktop">${stockBadge}</td>
      <td class="pos-inline-controls-cell">
        <div class="pos-inline-controls-wrap">
          <div class="pos-inline-controls-top">
            <div style="display:flex; flex-direction:column; align-items:center;">
              <div class="pos-inline-qty-stepper" title="${isTile ? 'Quantité (cartons ou pièces)' : 'Quantité à ajouter'}">
                <button type="button" class="pos-inline-qty-btn" onclick="stepPosRowQty('${rowKey}', -1)" aria-label="Diminuer">−</button>
                <input type="number" id="posRowQty_${rowKey}" value="1" min="0.1" step="any" aria-label="Quantité">
                <button type="button" class="pos-inline-qty-btn" onclick="stepPosRowQty('${rowKey}', 1)" aria-label="Augmenter">+</button>
              </div>
              ${isTile && pcsPerCtn > 1 ? `
                <div id="posRowUnit_${rowKey}" data-unit="carton" class="unit-mini-toggle umt-xs" title="Choisir cartons (ctn) ou pièces (pcs) — ${pcsPerCtn} pcs/carton">
                  <button type="button" class="umt-btn active" data-val="carton" onclick="setPosRowUnit('${rowKey}', 'carton')">ctn</button>
                  <button type="button" class="umt-btn" data-val="piece" onclick="setPosRowUnit('${rowKey}', 'piece')">pcs</button>
                </div>
              ` : `<span class="pos-unit-tag">${escapeDialogHtml(qtyUnitLabel)}</span>`}
            </div>
            <div class="pos-inline-price-col">
              <input type="number"
                id="posRowPrice_${rowKey}"
                class="pos-inline-price-input"
                value="${defaultPrice > 0 ? defaultPrice : ''}"
                placeholder="${isTile ? 'Prix F/m²' : 'Prix F'}"
                min="1"
                step="1"
                oninput="syncPosRowTariffHighlight('${rowKey}', ${detailTtc}, ${grosTtc})"
                onkeydown="if(event.key==='Enter'){ event.preventDefault(); addPosRowToCart('${safeId}', '${rowKey}'); }"
                title="${isTile ? 'Prix négocié au m² (multiplié par ' + formatM2Value(m2Factor) + ' m²/carton)' : 'Prix unitaire négocié (Détail par défaut)'}">
              ${isTile ? `<span class="pos-unit-tag">FCFA / m²</span>` : ''}
            </div>
            <button type="button" class="btn btn-sm ${isOut ? 'btn-outline-primary' : 'btn-primary'} pos-mobile-add-btn" onclick="addPosRowToCart('${safeId}', '${rowKey}')" title="Ajouter au panier">
              <i class="fa-solid fa-cart-plus"></i> +
            </button>
          </div>
          ${(detailTtc > 0 || grosTtc > 0) ? `
            <div class="pos-inline-chips-row">
              ${detailTtc > 0 ? `<button type="button" id="posRowDet_${rowKey}" class="pos-ref-price-chip detail ${isDetailSel ? 'is-selected' : ''}" onclick="selectPosRowTariff('${rowKey}', ${detailTtc}, ${detailTtc}, ${grosTtc})">Détail: ${detailTtc.toLocaleString()} F${priceSuffix}</button>` : ''}
              ${grosTtc > 0 ? `<button type="button" id="posRowGros_${rowKey}" class="pos-ref-price-chip gros ${isGrosSel ? 'is-selected' : ''}" onclick="selectPosRowTariff('${rowKey}', ${grosTtc}, ${detailTtc}, ${grosTtc})">Gros: ${grosTtc.toLocaleString()} F${priceSuffix}</button>` : ''}
            </div>
          ` : ''}
        </div>
      </td>
      <td class="pos-action-cell" style="text-align:center;">
        <button type="button" class="btn btn-sm ${isOut ? 'btn-outline-primary' : 'btn-primary'} btn-pos-servir" onclick="addPosRowToCart('${safeId}', '${rowKey}')" title="Ajouter directement au panier">
          <i class="fa-solid fa-cart-plus"></i> Panier
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function stepPosRowQty(rowKey, delta) {
  const inp = document.getElementById(`posRowQty_${rowKey}`);
  if (!inp) return;
  const cur = parseFloat(inp.value) || 0;
  inp.value = Math.max(1, Math.round((cur + delta) * 100) / 100);
}

function syncPosRowTariffHighlight(rowKey, detailTtc, grosTtc) {
  const price = Math.round(parseFloat(document.getElementById(`posRowPrice_${rowKey}`)?.value) || 0);
  const detBtn = document.getElementById(`posRowDet_${rowKey}`);
  const grosBtn = document.getElementById(`posRowGros_${rowKey}`);
  if (detBtn) detBtn.classList.toggle('is-selected', detailTtc > 0 && price === Math.round(detailTtc));
  if (grosBtn) grosBtn.classList.toggle('is-selected', grosTtc > 0 && price === Math.round(grosTtc));
}

function selectPosRowTariff(rowKey, chosenPrice, detailTtc, grosTtc) {
  const inp = document.getElementById(`posRowPrice_${rowKey}`);
  if (inp && chosenPrice > 0) {
    inp.value = Math.round(chosenPrice);
    syncPosRowTariffHighlight(rowKey, detailTtc, grosTtc);
  }
}

function setPosRowUnit(rowKey, unit) {
  const wrap = document.getElementById(`posRowUnit_${rowKey}`);
  const nextUnit = unit === 'piece' ? 'piece' : 'carton';
  if (wrap) {
    wrap.setAttribute('data-unit', nextUnit);
    wrap.querySelectorAll('.umt-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-val') === nextUnit);
    });
  }
  const inp = document.getElementById(`posRowQty_${rowKey}`);
  if (inp) {
    inp.step = nextUnit === 'piece' ? '1' : 'any';
    inp.min = nextUnit === 'piece' ? '1' : '0.1';
    if (nextUnit === 'piece') {
      inp.value = Math.max(1, Math.round(parseFloat(inp.value) || 1));
    }
  }
}

function addPosRowToCart(productId, rowKey) {
  const prod = productsList.find(p => p.id === productId);
  if (!prod) return;
  const qtyInput = document.getElementById(`posRowQty_${rowKey}`);
  const priceInput = document.getElementById(`posRowPrice_${rowKey}`);
  const unitWrap = document.getElementById(`posRowUnit_${rowKey}`);
  const sellMode = (unitWrap && unitWrap.getAttribute('data-unit') === 'piece') ? 'piece' : 'carton';
  const qty = parseFloat(qtyInput?.value) || 1;
  const rawPrice = parseFloat(priceInput?.value);
  const price = (!isNaN(rawPrice) && rawPrice > 0) ? Math.round(rawPrice) : null;

  if (qty <= 0) {
    showAppToast('Quantité invalide', 'Veuillez saisir une quantité positive.', 'warning', 2200);
    return;
  }

  // Conserver exactement la position de scroll actuelle sur Article & Format
  const scrollYBefore = window.scrollY;
  addToPosCart(productId, qty, price, sellMode);
  window.scrollTo({ top: scrollYBefore });

  const sessName = getPosCartSessionDisplayName(getActivePosCartSession());
  showAppToast(
    `Ajouté au panier (${sessName})`,
    `+${qty} × ${prod.name}${price ? ' à ' + price.toLocaleString() + ' F' : ''} • ${currentPosCart.length} article(s) au panier`,
    'success',
    2400
  );
}

/* ==========================================================================
   PANIERS PERSISTANTS MULTI-CLIENTS (Client 1, Client 2...) & AJOUT STYLE AMAZON
   ========================================================================== */
const POS_CARTS_STORAGE_KEY = 'gm_pos_carts_v1';
let posCartSessions = [];
let activePosCartSessionId = null;
let posCartSessionsLoaded = false;

function getTheoreticalClientLabel(num) {
  return `Client ${num}`;
}

function getNextTheoreticalClientNumber() {
  const used = new Set(posCartSessions.map(s => Number(s.num) || 0));
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

function getActivePosCartSession() {
  if (!posCartSessions.length) {
    posCartSessions = [{
      id: 'cart_1',
      num: 1,
      defaultLabel: 'Client 1',
      clientId: '',
      clientName: '',
      items: [],
      discount: 0,
      discountMotif: ''
    }];
    activePosCartSessionId = 'cart_1';
  }
  let s = posCartSessions.find(x => x.id === activePosCartSessionId);
  if (!s) {
    s = posCartSessions[0];
    activePosCartSessionId = s.id;
  }
  return s;
}

function getPosCartSessionDisplayName(sess) {
  if (!sess) return 'Client 1';
  if (sess.clientName && sess.clientName.trim()) return sess.clientName.trim();
  return sess.defaultLabel || getTheoreticalClientLabel(sess.num || 1);
}

function savePosCartSessionsToStorage() {
  try {
    localStorage.setItem(POS_CARTS_STORAGE_KEY, JSON.stringify({
      activeId: activePosCartSessionId,
      sessions: posCartSessions
    }));
  } catch (_) {}
}

function initPosCartSessionsIfNeeded() {
  if (posCartSessionsLoaded) {
    renderPosCartSessionsBar();
    updatePosCartHeaderBadges(false);
    return;
  }
  posCartSessionsLoaded = true;
  try {
    const raw = localStorage.getItem(POS_CARTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
        posCartSessions = parsed.sessions;
        activePosCartSessionId = parsed.activeId || posCartSessions[0].id;
      }
    }
  } catch (_) {}

  const active = getActivePosCartSession();
  currentPosCart = Array.isArray(active.items) ? active.items : [];
  const discEl = document.getElementById('posDiscountInput');
  const motifEl = document.getElementById('posDiscountMotifInput');
  if (discEl) discEl.value = active.discount || 0;
  if (motifEl) motifEl.value = active.discountMotif || '';
  if (active.clientId) {
    const sel = document.getElementById('posClientSelect');
    if (sel && [...sel.options].some(o => o.value === active.clientId)) {
      sel.value = active.clientId;
    }
  }
  renderPosCart();
}

function syncActivePosCartToStore(triggerBump = false) {
  const sess = getActivePosCartSession();
  sess.items = Array.isArray(currentPosCart) ? currentPosCart : [];
  sess.discount = Number(document.getElementById('posDiscountInput')?.value) || 0;
  sess.discountMotif = document.getElementById('posDiscountMotifInput')?.value || '';

  const sel = document.getElementById('posClientSelect');
  if (sel && sel.value && sel.value !== 'CLI-001') {
    sess.clientId = sel.value;
    const opt = sel.options[sel.selectedIndex];
    const cleanText = opt ? String(opt.textContent || '').split('(')[0].split('—')[0].trim() : '';
    sess.clientName = cleanText || '';
  } else {
    sess.clientId = '';
    sess.clientName = '';
  }

  savePosCartSessionsToStorage();
  renderPosCartSessionsBar();
  updatePosCartHeaderBadges(triggerBump);
}

function renderPosCartSessionsBar() {
  const bar = document.getElementById('posCartSessionsBar');
  if (!bar) return;
  const active = getActivePosCartSession();
  const pillsHtml = posCartSessions.map(s => {
    const isAct = s.id === active.id;
    const count = (s.items || []).length;
    const label = getPosCartSessionDisplayName(s);
    const shortLabel = label.length > 20 ? label.slice(0, 19) + '…' : label;
    return `
      <button type="button" class="pos-cart-session-pill ${isAct ? 'active' : ''}" onclick="switchPosCartSession('${s.id}')" title="${escapeHtmlAttr(label)}">
        <i class="fa-solid fa-user"></i>
        <span>${escapeHtml(shortLabel)}</span>
        <span class="pill-count">${count}</span>
      </button>
    `;
  }).join('');

  const nextNum = getNextTheoreticalClientNumber();
  bar.innerHTML = `
    ${pillsHtml}
    <button type="button" class="btn btn-sm btn-outline-primary" style="padding:3px 8px; font-size:11px; border-radius:999px;" onclick="createNewPosCartSession()" title="Mettre ce panier en attente et démarrer un nouveau client">
      <i class="fa-solid fa-plus"></i> Client ${nextNum}
    </button>
  `;
}

function createNewPosCartSession() {
  syncActivePosCartToStore(false);
  const num = getNextTheoreticalClientNumber();
  const newSess = {
    id: 'cart_' + Date.now(),
    num,
    defaultLabel: getTheoreticalClientLabel(num),
    clientId: '',
    clientName: '',
    items: [],
    discount: 0,
    discountMotif: ''
  };
  posCartSessions.push(newSess);
  switchPosCartSession(newSess.id);
  showAppToast(`Nouveau panier : ${newSess.defaultLabel}`, 'Le panier précédent reste sauvegardé. Vous pouvez basculer entre vos clients à tout moment.', 'info', 3000);
}

function switchPosCartSession(sessionId) {
  if (activePosCartSessionId && activePosCartSessionId !== sessionId) {
    const prev = posCartSessions.find(s => s.id === activePosCartSessionId);
    if (prev) {
      prev.items = Array.isArray(currentPosCart) ? currentPosCart : [];
      prev.discount = Number(document.getElementById('posDiscountInput')?.value) || 0;
      prev.discountMotif = document.getElementById('posDiscountMotifInput')?.value || '';
    }
  }
  const target = posCartSessions.find(s => s.id === sessionId);
  if (!target) return;
  activePosCartSessionId = target.id;
  currentPosCart = Array.isArray(target.items) ? target.items : [];

  const discEl = document.getElementById('posDiscountInput');
  const motifEl = document.getElementById('posDiscountMotifInput');
  if (discEl) discEl.value = target.discount || 0;
  if (motifEl) motifEl.value = target.discountMotif || '';

  const sel = document.getElementById('posClientSelect');
  if (sel) {
    if (target.clientId && [...sel.options].some(o => o.value === target.clientId)) {
      sel.value = target.clientId;
    } else if ([...sel.options].some(o => o.value === 'CLI-001')) {
      sel.value = 'CLI-001';
    } else {
      sel.selectedIndex = 0;
    }
    sel.dispatchEvent(new Event('change', { bubbles: false }));
  }

  savePosCartSessionsToStorage();
  renderPosCart();
  filterPosCatalog();
}

function updatePosCartHeaderBadges(triggerBump = false) {
  const sess = getActivePosCartSession();
  const displayName = getPosCartSessionDisplayName(sess);
  const linesCount = currentPosCart.length;

  const topCount = document.getElementById('topbarPosCartCount');
  const topLabel = document.getElementById('topbarPosCartLabel');
  const inlineCount = document.getElementById('posInlineCartCount');
  const inlineName = document.getElementById('posInlineCartClientName');
  const headerName = document.getElementById('posActiveCartHeaderName');

  if (topCount) topCount.innerText = linesCount;
  if (topLabel) topLabel.innerText = displayName.length > 14 ? displayName.slice(0, 13) + '…' : displayName;
  if (inlineCount) inlineCount.innerText = linesCount;
  if (inlineName) inlineName.innerText = displayName.length > 14 ? displayName.slice(0, 13) + '…' : displayName;
  if (headerName) headerName.innerText = displayName;

  if (triggerBump) {
    ['btnTopbarPosCart', 'posInlineCartJumpBtn'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.remove('cart-bump');
      void el.offsetWidth;
      el.classList.add('cart-bump');
    });
  }
}

function scrollToPosCart() {
  const el = document.getElementById('posCartCardSection');
  if (!el) return;
  const y = el.getBoundingClientRect().top + window.scrollY - 64;
  window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
}

function scrollToPosCatalog() {
  const el = document.getElementById('posCatalogStickyHeader');
  if (!el) return;
  const y = el.getBoundingClientRect().top + window.scrollY - 64;
  window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
}

/* --- MODALE AJOUT RAPIDE STYLE AMAZON (QUANTITÉ + PRIX DÉTAIL PAR DÉFAUT + BOUTONS EN BAS) --- */
let qaActiveProduct = null;

function openPosQuickAddModal(productId) {
  const prod = productsList.find(p => p.id === productId);
  if (!prod) return;
  qaActiveProduct = prod;

  const detailTtc = Number(prod.prix_vente_detail_ttc || prod.prix_vente_ttc) || 0;
  const grosTtc = Number(prod.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
  const stockQty = Number(prod.stock_actuel) || 0;
  const existing = currentPosCart.find(it => it.product_id === productId);

  document.getElementById('qaProductId').value = prod.id;
  document.getElementById('qaProductName').innerText = prod.name || 'Article';
  const specTxt = prod.format || prod.epaisseur || '';
  const inCartTxt = existing ? ` • Déjà ${existing.quantite} au panier` : '';
  document.getElementById('qaProductMeta').innerText =
    `${prod.code || ''}${specTxt ? ' • ' + specTxt : ''} • Stock: ${stockQty > 0 ? formatProductStockQty(stockQty, prod, true) : 'Sur commande'}${inCartTxt}`;
  document.getElementById('qaProductUnit').innerText = prod.unite_vente || prod.unite_stock || 'unité';

  const thumb = document.getElementById('qaProductThumb');
  if (thumb) {
    if (prod.photo_url) {
      thumb.src = prod.photo_url;
      thumb.style.display = 'block';
    } else {
      thumb.style.display = 'none';
    }
  }

  document.getElementById('qaQtyInput').value = 1;
  // Par défaut : prix de détail (ou le prix déjà négocié dans le panier si l'article y est déjà)
  const defaultPrice = (existing && Number(existing.prix_unitaire_ttc) > 0)
    ? Number(existing.prix_unitaire_ttc)
    : (currentPosTariff === 'GROS' && grosTtc > 0 ? grosTtc : detailTtc);

  document.getElementById('qaPriceInput').value = defaultPrice > 0 ? defaultPrice : '';
  document.getElementById('qaDetailRefLabel').innerText = detailTtc > 0 ? `${detailTtc.toLocaleString()} F` : 'N/A';
  document.getElementById('qaGrosRefLabel').innerText = grosTtc > 0 ? `${grosTtc.toLocaleString()} F` : 'N/A';
  document.getElementById('btnQaDetail').disabled = !(detailTtc > 0);
  document.getElementById('btnQaGros').disabled = !(grosTtc > 0);

  updatePosQuickAddPreview();
  document.getElementById('modalPosQuickAdd').style.display = 'flex';
}

function closePosQuickAddModal() {
  const modal = document.getElementById('modalPosQuickAdd');
  if (modal) modal.style.display = 'none';
  qaActiveProduct = null;
}

function stepPosQuickAddQty(delta) {
  const input = document.getElementById('qaQtyInput');
  if (!input) return;
  const cur = parseFloat(input.value) || 0;
  const next = Math.max(1, Math.round((cur + delta) * 100) / 100);
  input.value = next;
  updatePosQuickAddPreview();
}

function selectPosQuickAddTariff(mode) {
  if (!qaActiveProduct) return;
  const detailTtc = Number(qaActiveProduct.prix_vente_detail_ttc || qaActiveProduct.prix_vente_ttc) || 0;
  const grosTtc = Number(qaActiveProduct.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
  const price = mode === 'GROS' ? grosTtc : detailTtc;
  if (price > 0) {
    document.getElementById('qaPriceInput').value = price;
    updatePosQuickAddPreview();
  }
}

function updatePosQuickAddPreview() {
  if (!qaActiveProduct) return;
  const qty = parseFloat(document.getElementById('qaQtyInput')?.value) || 0;
  const price = parseFloat(document.getElementById('qaPriceInput')?.value) || 0;
  const detailTtc = Number(qaActiveProduct.prix_vente_detail_ttc || qaActiveProduct.prix_vente_ttc) || 0;
  const grosTtc = Number(qaActiveProduct.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
  const buyRef = Number(qaActiveProduct.prix_achat_ht) || 0;

  const btnDet = document.getElementById('btnQaDetail');
  const btnGros = document.getElementById('btnQaGros');
  if (btnDet) btnDet.className = (detailTtc > 0 && Math.round(price) === Math.round(detailTtc)) ? 'btn btn-sm btn-primary' : 'btn btn-sm btn-outline-primary';
  if (btnGros) btnGros.className = (grosTtc > 0 && Math.round(price) === Math.round(grosTtc)) ? 'btn btn-sm btn-success' : 'btn btn-sm btn-outline-success';

  const warnEl = document.getElementById('qaLossWarn');
  const buySpan = document.getElementById('qaBuyPriceRef');
  if (warnEl) {
    const isBelow = buyRef > 0 && price > 0 && price < buyRef;
    warnEl.style.display = isBelow ? 'inline-block' : 'none';
    if (buySpan) buySpan.innerText = buyRef.toLocaleString();
  }

  const totalEl = document.getElementById('qaLineTotalPreview');
  if (totalEl) {
    const tot = Math.round(qty * price);
    totalEl.innerText = (qty > 0 && price > 0) ? `${tot.toLocaleString()} FCFA` : '—';
  }
}

function confirmPosQuickAdd(goToCartAfter = false) {
  if (!qaActiveProduct) return;
  const prod = qaActiveProduct;
  const qty = parseFloat(document.getElementById('qaQtyInput')?.value) || 0;
  const price = Math.round(parseFloat(document.getElementById('qaPriceInput')?.value) || 0);

  if (qty <= 0) {
    showAppToast('Quantité invalide', 'Veuillez indiquer une quantité positive.', 'warning', 2500);
    return;
  }

  addToPosCart(prod.id, qty, price);
  closePosQuickAddModal();

  const sessName = getPosCartSessionDisplayName(getActivePosCartSession());
  showAppToast(
    `Ajouté au panier (${sessName})`,
    `+${qty} × ${prod.name}${price > 0 ? ' à ' + price.toLocaleString() + ' F' : ''} — ${currentPosCart.length} article(s) dans le panier.`,
    'success',
    2600
  );

  if (goToCartAfter) {
    scrollToPosCart();
  }
}

function addToPosCart(productId, customQty = 1, customPriceTtc = null, sellMode = 'carton') {
  const prod = productsList.find(p => p.id === productId);
  if (!prod) return;

  const detailTtc = Number(prod.prix_vente_detail_ttc || prod.prix_vente_ttc) || 0;
  const grosTtc = Number(prod.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);
  const tvaFactor = getPosTvaFactor();

  // Prix par défaut = Prix de détail (sauf si prix négocié fourni ou tarif Gros actif)
  const resolvedPrice = (customPriceTtc !== null && Number(customPriceTtc) > 0)
    ? Math.round(Number(customPriceTtc))
    : (currentPosTariff === 'GROS' && grosTtc > 0 ? grosTtc : detailTtc);

  const isTile = isTileProductClient(prod);
  const m2Factor = getProductM2PerCartonClient(prod);
  const pcsPerCtn = isTile ? (Number(prod.pieces_par_carton) || 0) : 0;
  const isPieceAdd = isTile && sellMode === 'piece' && pcsPerCtn > 1;
  const qtyPcsToAdd = isPieceAdd ? Math.max(1, Math.round(Number(customQty) || 1)) : 0;
  const qtyToAdd = isPieceAdd
    ? Math.round((qtyPcsToAdd / pcsPerCtn) * 10000) / 10000
    : Math.max(0.1, Number(customQty) || 1);

  const existing = currentPosCart.find(it => it.product_id === productId);
  if (existing) {
    existing.quantite = Math.round(((Number(existing.quantite) || 0) + qtyToAdd) * 10000) / 10000;
    existing.is_tile_m2 = isTile;
    existing.surface_par_carton_m2 = m2Factor;
    if (pcsPerCtn > 1) {
      existing.pieces_par_carton = pcsPerCtn;
      if (isPieceAdd || existing.sell_mode === 'piece') {
        existing.sell_mode = 'piece';
        existing.quantite_pieces = Math.max(1, Math.round(existing.quantite * pcsPerCtn));
      }
    }
    if (customPriceTtc !== null && Number(customPriceTtc) > 0) {
      existing.prix_unitaire_ttc = resolvedPrice;
      existing.prix_unitaire_ht = Math.round(resolvedPrice / tvaFactor);
    }
  } else {
    currentPosCart.push({
      product_id: prod.id,
      code: prod.code,
      name: prod.name,
      format: prod.format || prod.epaisseur || "",
      unite_vente: isTile ? 'carton' : (prod.unite_vente || prod.unite_stock || "unité"),
      is_tile_m2: isTile,
      surface_par_carton_m2: m2Factor,
      pieces_par_carton: pcsPerCtn || undefined,
      sell_mode: isPieceAdd ? 'piece' : 'carton',
      quantite_pieces: isPieceAdd ? qtyPcsToAdd : null,
      tariff: (grosTtc > 0 && resolvedPrice === grosTtc) ? 'GROS' : 'DETAIL',
      prix_ref_detail_ttc: detailTtc,
      prix_ref_gros_ttc: grosTtc,
      prix_achat_ht: Number(prod.prix_achat_ht) || 0,
      prix_unitaire_ht: resolvedPrice > 0 ? Math.round(resolvedPrice / tvaFactor) : 0,
      prix_unitaire_ttc: resolvedPrice > 0 ? resolvedPrice : '',
      quantite: qtyToAdd,
      stock_dispo: Number(prod.stock_actuel) || 0
    });
  }

  // On ne saute PAS vers le panier : on reste sur Article & Format, et on fait rebondir le badge Panier !
  renderPosCart(true);
  filterPosCatalog();
}

function updateCartUnitPrice(productId, rawVal, idx) {
  const item = currentPosCart.find(it => it.product_id === productId);
  if (!item) return;

  const str = String(rawVal == null ? '' : rawVal).trim();
  const num = parseFloat(str);
  const tvaFactor = getPosTvaFactor();

  if (str === '' || isNaN(num) || num <= 0) {
    item.prix_unitaire_ttc = '';
    item.prix_unitaire_ht = 0;
  } else {
    item.prix_unitaire_ttc = Math.round(num);
    item.prix_unitaire_ht = Math.round(item.prix_unitaire_ttc / tvaFactor);
  }
  item.tariff = 'NEGOCIE';

  const inputEl = document.getElementById(`posPriceInput_${idx}`);
  if (inputEl) {
    inputEl.classList.toggle('is-empty', !(Number(item.prix_unitaire_ttc) > 0));
  }

  const { isTile, m2: m2Factor } = getCartItemM2Info(item);
  const lineEl = document.getElementById(`posLineTotal_${idx}`);
  if (lineEl) {
    const lineTotal = Math.round((Number(item.prix_unitaire_ttc) || 0) * (Number(item.quantite) || 0) * m2Factor);
    lineEl.innerText = Number(item.prix_unitaire_ttc) > 0 ? `${lineTotal.toLocaleString()} F` : '—';
  }
  const equivEl = document.getElementById(`posCartEquivCtn_${idx}`);
  if (equivEl && isTile) {
    const ctnPrice = Number(item.prix_unitaire_ttc) > 0 ? Math.round(Number(item.prix_unitaire_ttc) * m2Factor) : 0;
    equivEl.innerText = ctnPrice > 0 ? `≈ ${ctnPrice.toLocaleString()} F/ctn (${formatM2Value(m2Factor)} m²)` : `${formatM2Value(m2Factor)} m²/ctn`;
  }

  const warnEl = document.getElementById(`posLossWarn_${idx}`);
  if (warnEl) {
    const purchaseRef = Number(item.prix_achat_ht) || 0;
    const isBelowCost = !item.is_prestation && purchaseRef > 0 && Number(item.prix_unitaire_ttc) > 0 && Number(item.prix_unitaire_ttc) < purchaseRef;
    warnEl.style.display = isBelowCost ? 'inline-block' : 'none';
  }

  updatePosTotals();
  syncActivePosCartToStore(false);
}

function validatePosCartManualPrices() {
  for (let idx = 0; idx < currentPosCart.length; idx++) {
    const it = currentPosCart[idx];
    const price = Number(it.prix_unitaire_ttc);
    if (!price || price <= 0) {
      const inputEl = document.getElementById(`posPriceInput_${idx}`);
      if (inputEl) {
        inputEl.classList.add('is-empty');
        inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        inputEl.focus();
      }
      showAppToast(
        'Prix final requis',
        `Veuillez saisir manuellement le prix de vente négocié (FCFA) pour « ${it.name} » (ou cliquer sur son prix de référence Détail / Gros).`,
        'warning',
        4500
      );
      return false;
    }
  }
  return true;
}

function updateCartQty(productId, qty) {
  const item = currentPosCart.find(it => it.product_id === productId);
  if (!item) return;

  const val = parseFloat(qty);
  if (isNaN(val) || val <= 0) {
    currentPosCart = currentPosCart.filter(it => it.product_id !== productId);
  } else {
    const prod = productsList.find(p => p.id === item.product_id);
    const pcsPerCtn = Number(item.pieces_par_carton || (prod && prod.pieces_par_carton)) || 0;
    if (item.sell_mode === 'piece' && pcsPerCtn > 1) {
      const pcs = Math.max(1, Math.round(val));
      item.quantite_pieces = pcs;
      item.quantite = Math.round((pcs / pcsPerCtn) * 10000) / 10000;
    } else {
      item.quantite = Math.round(val * 10000) / 10000;
      item.quantite_pieces = null;
    }
  }
  renderPosCart();
  filterPosCatalog();
}

function setCartItemSellMode(productId, mode) {
  const item = currentPosCart.find(it => it.product_id === productId);
  if (!item) return;
  const prod = productsList.find(p => p.id === item.product_id);
  const pcsPerCtn = Number(item.pieces_par_carton || (prod && prod.pieces_par_carton)) || 0;
  if (pcsPerCtn <= 1) return;
  item.pieces_par_carton = pcsPerCtn;

  if (mode === 'piece') {
    item.sell_mode = 'piece';
    const curPcs = Math.max(1, Math.round((Number(item.quantite) || 1) * pcsPerCtn));
    item.quantite_pieces = curPcs;
    item.quantite = Math.round((curPcs / pcsPerCtn) * 10000) / 10000;
  } else {
    item.sell_mode = 'carton';
    item.quantite = Math.max(1, Math.round((Number(item.quantite) || 1) * 100) / 100);
    item.quantite_pieces = null;
  }
  renderPosCart();
  filterPosCatalog();
}

function removeCartItem(productId) {
  currentPosCart = currentPosCart.filter(it => it.product_id !== productId);
  renderPosCart();
  filterPosCatalog();
}

function clearPosCart() {
  currentPosCart = [];
  const discEl = document.getElementById('posDiscountInput');
  const motifEl = document.getElementById('posDiscountMotifInput');
  if (discEl) discEl.value = 0;
  if (motifEl) motifEl.value = '';
  clearPosCommercialCode();
  exitPosQuoteMode();
  initPosSaleDate(true);

  // Si plusieurs paniers en parallèle existent, fermer le panier terminé et revenir au précédent
  if (posCartSessions.length > 1) {
    posCartSessions = posCartSessions.filter(s => s.id !== activePosCartSessionId);
    const next = posCartSessions[0];
    activePosCartSessionId = next.id;
    currentPosCart = Array.isArray(next.items) ? next.items : [];
    const sel = document.getElementById('posClientSelect');
    if (sel) {
      if (next.clientId && [...sel.options].some(o => o.value === next.clientId)) sel.value = next.clientId;
      else if ([...sel.options].some(o => o.value === 'CLI-001')) sel.value = 'CLI-001';
      sel.dispatchEvent(new Event('change', { bubbles: false }));
    }
    savePosCartSessionsToStorage();
  } else {
    const sess = getActivePosCartSession();
    sess.items = [];
    sess.clientId = '';
    sess.clientName = '';
    sess.discount = 0;
    sess.discountMotif = '';
    const sel = document.getElementById('posClientSelect');
    if (sel && [...sel.options].some(o => o.value === 'CLI-001')) {
      sel.value = 'CLI-001';
      sel.dispatchEvent(new Event('change', { bubbles: false }));
    }
    savePosCartSessionsToStorage();
  }

  renderPosCart();
  filterPosCatalog();
}

function startQuoteInPos() {
  isPosQuoteMode = true;
  switchTab('tab-pos');

  const banner = document.getElementById('posQuoteModeBanner');
  if (banner) banner.style.display = 'block';

  const btnQuote = document.getElementById('btnPosSaveQuote');
  if (btnQuote) {
    btnQuote.classList.remove('btn-outline-primary');
    btnQuote.classList.add('btn-primary');
    btnQuote.innerHTML = '<i class="fa-solid fa-file-invoice"></i> 💾 Enregistrer en Devis / Proforma';
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => {
    const searchEl = document.getElementById('posSearchInput');
    if (searchEl) searchEl.focus();
  }, 150);

  showAppToast(
    'Mode Création de Devis',
    'Ajoutez vos articles comme une vente normale, saisissez les prix négociés puis cliquez sur « Enregistrer en Devis ».',
    'info',
    4500
  );
}

function exitPosQuoteMode() {
  isPosQuoteMode = false;
  const banner = document.getElementById('posQuoteModeBanner');
  if (banner) banner.style.display = 'none';

  const btnQuote = document.getElementById('btnPosSaveQuote');
  if (btnQuote) {
    btnQuote.classList.remove('btn-primary');
    btnQuote.classList.add('btn-outline-primary');
    btnQuote.innerHTML = '<i class="fa-solid fa-file-invoice"></i> 💾 En Devis';
  }
}

/* Vérification code commercial / apporteur / client parrain + anti-auto-parrainage */
let activePosCommercial = null;
async function verifyPosCommercialCode() {
  const input = document.getElementById('posCommercialCodeInput');
  const feedback = document.getElementById('posCommercialFeedback');
  const details = document.getElementById('posCommercialDetails');
  if (!input || !feedback) return;

  const code = input.value.trim().toUpperCase();
  if (!code) {
    feedback.innerHTML = '';
    if (details) details.style.display = 'none';
    activePosCommercial = null;
    return;
  }

  try {
    const res = await api(`/api/commerciaux/check-code/${encodeURIComponent(code)}`);
    if (res.success && res.commercial) {
      // Vérifier l'anti-auto-parrainage par rapport à l'acheteur sélectionné (Client, Fournisseur ou Commercial)
      const buyerId = document.getElementById('posClientSelect')?.value || '';
      const buyerObj = resolveSelectedBuyerObject(buyerId);
      const buyerPhone = buyerObj && buyerObj.phone ? String(buyerObj.phone).replace(/\D/g, '') : '';
      const commPhone = res.commercial.phone ? String(res.commercial.phone).replace(/\D/g, '') : '';
      const isSelfReferral = Boolean(
        (buyerId === ('COM:' + res.commercial.id)) ||
        (res.commercial.client_id && buyerId && res.commercial.client_id === buyerId) ||
        (res.commercial.client_id && buyerPhone && buyerPhone.length >= 8 && buyerPhone === commPhone)
      );

      if (isSelfReferral) {
        activePosCommercial = null;
        feedback.innerHTML = `<span style="color:#dc2626;"><i class="fa-solid fa-ban"></i> Auto-parrainage interdit</span>`;
        if (details) {
          details.style.display = 'block';
          details.innerHTML = `<span style="color:#dc2626;"><strong>${res.commercial.name}</strong> ne peut pas utiliser son propre code promo sur sa propre facture.</span>`;
        }
        return;
      }

      activePosCommercial = res.commercial;
      feedback.innerHTML = `<span style="color:#334155;"><i class="fa-solid fa-check-circle"></i> Code actif</span>`;
      if (details) {
        details.style.display = 'block';
        details.innerHTML = `Code <strong>${escapeDialogHtml(res.commercial.code_promo)}</strong> appliqué — renseignez <strong>Comm./u</strong> sur les articles du panier.`;
      }
      renderPosCart();
    } else {
      activePosCommercial = null;
      feedback.innerHTML = `<span style="color:#dc2626;"><i class="fa-solid fa-times-circle"></i> Inexistant</span>`;
      if (details) details.style.display = 'none';
      renderPosCart();
    }
  } catch (err) {
    activePosCommercial = null;
  }
}

function onPosClientChanged() {
  populatePosReferralClients();
  // Revérifier immédiatement si le code promo saisi appartient au nouveau client sélectionné
  const input = document.getElementById('posCommercialCodeInput');
  if (input && input.value.trim()) {
    verifyPosCommercialCode();
  }
  if (typeof syncActivePosCartToStore === 'function') syncActivePosCartToStore(false);
}

function buildPromoPickerOptionsHtml(excludeBuyerId = '') {
  const seenCodes = new Set();
  const commOpts = [];
  const cliOpts = [];
  const supOpts = [];
  const usrOpts = [];

  const pushOpt = (arr, code, name, phone, suffix = '') => {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean || seenCodes.has(clean)) return;
    seenCodes.add(clean);
    const label = `${escapeDialogHtml(name)}${phone ? ' — ' + escapeDialogHtml(phone) : ''}${suffix ? ' (' + escapeDialogHtml(suffix) + ')' : ''} [${escapeDialogHtml(clean)}]`;
    arr.push(`<option value="${escapeHtmlAttr(clean)}">${label}</option>`);
  };

  (commerciauxList || []).forEach(cm => {
    if (!cm || cm.statut === 'inactif' || !cm.code_promo) return;
    if (excludeBuyerId && (cm.client_id === excludeBuyerId || ('COM:' + cm.id) === excludeBuyerId)) return;
    pushOpt(commOpts, cm.code_promo, cm.name, cm.phone);
  });
  (clientsList || []).forEach(c => {
    if (!c || c.is_default || c.id === 'CLI-001' || c.id === excludeBuyerId || !c.code_promo) return;
    pushOpt(cliOpts, c.code_promo, c.name, c.phone);
  });
  (suppliersList || []).forEach(s => {
    if (!s || ('SUP:' + s.id) === excludeBuyerId || !s.code_promo) return;
    pushOpt(supOpts, s.code_promo, s.name, s.phone);
  });
  (usersList || []).forEach(u => {
    if (!u || u.active === false || !u.code_promo) return;
    pushOpt(usrOpts, u.code_promo, u.name, u.phone, u.roleLabel || '');
  });
  (promoDirectoryList || []).forEach(entry => {
    if (!entry || !entry.code_promo) return;
    if (excludeBuyerId && (entry.client_id === excludeBuyerId || ('SUP:' + entry.supplier_id) === excludeBuyerId)) return;
    if (entry.entity_type === 'client') pushOpt(cliOpts, entry.code_promo, entry.name, entry.phone);
    else if (entry.entity_type === 'supplier') pushOpt(supOpts, entry.code_promo, entry.name, entry.phone);
    else if (entry.entity_type === 'user') pushOpt(usrOpts, entry.code_promo, entry.name, entry.phone, entry.label || '');
    else pushOpt(commOpts, entry.code_promo, entry.name, entry.phone);
  });

  let html = '<option value="">-- Choisir un parrain (client, fournisseur, équipe, commercial) --</option>';
  if (commOpts.length > 0) html += `<optgroup label="🤝 Commerciaux & Apporteurs">${commOpts.join('')}</optgroup>`;
  if (usrOpts.length > 0) html += `<optgroup label="👤 Équipe & Utilisateurs">${usrOpts.join('')}</optgroup>`;
  if (cliOpts.length > 0) html += `<optgroup label="👥 Clients">${cliOpts.join('')}</optgroup>`;
  if (supOpts.length > 0) html += `<optgroup label="🏭 Fournisseurs & Usines">${supOpts.join('')}</optgroup>`;
  return html;
}

function populatePosReferralClients() {
  const sel = document.getElementById('posReferralClientSelect');
  if (!sel) return;
  const buyerId = document.getElementById('posClientSelect')?.value || '';
  const prev = sel.value;
  sel.innerHTML = buildPromoPickerOptionsHtml(buyerId);
  if (prev && Array.from(sel.options).some(o => o.value === prev)) {
    sel.value = prev;
  }
}

function onPosQuickPromoSelect(codeVal) {
  const code = String(codeVal || '').trim().toUpperCase();
  const input = document.getElementById('posCommercialCodeInput');
  if (input) input.value = code;
  if (code) {
    verifyPosCommercialCode();
  } else {
    clearPosCommercialCode();
  }
}

function togglePosClientReferralBox() {
  populatePosReferralClients();
}

async function applyClientReferralAtPos() {
  const sel = document.getElementById('posReferralClientSelect');
  if (sel && sel.value) onPosQuickPromoSelect(sel.value);
}

function clearPosCommercialCode() {
  const input = document.getElementById('posCommercialCodeInput');
  const feedback = document.getElementById('posCommercialFeedback');
  const details = document.getElementById('posCommercialDetails');
  const picker = document.getElementById('posReferralClientSelect');
  if (input) input.value = '';
  if (feedback) feedback.innerHTML = '';
  if (details) details.style.display = 'none';
  if (picker) {
    picker.value = '';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  }
  activePosCommercial = null;
  currentPosCart.forEach(it => { it.commission_unitaire_fcfa = 0; });
  renderPosCart();
}

function updateCartItemCommission(productId, val, idx) {
  const item = currentPosCart.find(it => it.product_id === productId);
  if (!item) return;
  item.commission_unitaire_fcfa = Math.max(0, Math.round(parseFloat(val) || 0));
  const lineComm = Math.round(item.commission_unitaire_fcfa * (Number(item.quantite) || 0));
  const el = document.getElementById(`posLineCommTotal_${idx}`);
  if (el) el.innerText = `${lineComm.toLocaleString()} F`;
  updatePosTotals();
  syncActivePosCartToStore(false);
}

function renderPosCart(triggerBump = false) {
  const tbody = document.getElementById('tbodyPosCart');
  tbody.innerHTML = '';

  const countPill = document.getElementById('posCartItemsCountPill');
  if (countPill) {
    const n = currentPosCart.length;
    countPill.innerText = `${n} article${n > 1 ? 's' : ''}`;
  }

  if (currentPosCart.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:20px; color:#94a3b8;">Le panier est vide. Sélectionnez un article ci-dessus.</td></tr>';
    const banner = document.getElementById('cartStockSplitBanner');
    if (banner) banner.style.display = 'none';
    const commBanner = document.getElementById('posCommissionSummaryBanner');
    if (commBanner) commBanner.style.display = 'none';
    updatePosTotals();
    syncActivePosCartToStore(triggerBump);
    return;
  }

  let totalDispoSum = 0;
  let totalOrderSum = 0;
  const hasCommActive = Boolean(activePosCommercial);

  currentPosCart.forEach((it, idx) => {
    const prod = productsList.find(p => p.id === it.product_id);
    const stockActuel = prod ? Math.max(0, Number(prod.stock_actuel) || 0) : (it.is_prestation ? 9999 : 0);
    const requested = Number(it.quantite) || 0;
    const isShort = !it.is_prestation && requested > stockActuel;
    const dispo = it.is_prestation ? requested : (isShort ? 0 : requested);
    const manquant = isShort ? requested : 0;

    if (!it.is_prestation) {
      totalDispoSum += dispo;
      totalOrderSum += manquant;
    }

    const detailRef = Number(it.prix_ref_detail_ttc || (prod ? (prod.prix_vente_detail_ttc || prod.prix_vente_ttc) : 0)) || 0;
    const grosRef = Number(it.prix_ref_gros_ttc || (prod ? prod.prix_vente_gros_ttc : 0)) || (detailRef > 0 ? Math.round((detailRef * 0.88) / 25) * 25 : 0);
    const purchaseRef = Number(it.prix_achat_ht || (prod ? prod.prix_achat_ht : 0)) || 0;
    const numPrice = Number(it.prix_unitaire_ttc) || 0;
    const hasPrice = numPrice > 0;
    const { isTile, m2: m2Factor } = getCartItemM2Info(it, prod);
    const pcsPerCtn = isTile ? (Number(it.pieces_par_carton || (prod && prod.pieces_par_carton)) || 0) : 0;
    const isPieceMode = isTile && it.sell_mode === 'piece' && pcsPerCtn > 1;
    const displayQtyVal = isPieceMode ? (Number(it.quantite_pieces) || Math.max(1, Math.round(requested * pcsPerCtn))) : requested;
    const totalSurfaceM2 = isTile ? Math.round(requested * m2Factor * 100) / 100 : 0;
    const lineTotal = hasPrice ? Math.round(numPrice * requested * m2Factor) : 0;
    const equivCtnPrice = (isTile && hasPrice) ? Math.round(numPrice * m2Factor) : 0;
    const equivPcePrice = (isPieceMode && hasPrice) ? Math.round((numPrice * m2Factor) / pcsPerCtn) : 0;
    const priceSuffix = isTile ? '/m²' : '';
    const isBelowCost = !it.is_prestation && purchaseRef > 0 && hasPrice && numPrice < purchaseRef;
    const isDetailSel = detailRef > 0 && Math.round(numPrice) === Math.round(detailRef);
    const isGrosSel = grosRef > 0 && Math.round(numPrice) === Math.round(grosRef);
    const unitComm = Math.max(0, Math.round(Number(it.commission_unitaire_fcfa) || 0));
    const lineComm = Math.round(unitComm * requested);

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div style="display:block; line-height:1.25;">${renderProductLink(it, it.name)}</div>
        ${!it.is_prestation ? `
          <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:4px; align-items:center;">
            ${manquant > 0 ? `
              <span class="pos-stock-pill is-out">
                <i class="fa-solid fa-truck"></i> ${isTile && prod ? formatProductStockQty(manquant, prod, true) : manquant} à cmd
              </span>
            ` : `
              <span class="pos-stock-pill">
                <i class="fa-solid fa-check"></i> ${isTile && prod ? formatProductStockQty(dispo, prod, true) : dispo} dispo
              </span>
            `}
            ${isTile ? `<span class="pos-stock-pill">${formatM2Value(m2Factor)} m²/ctn${pcsPerCtn > 1 ? ` • ${pcsPerCtn} pcs` : ''}</span>` : ''}
          </div>
          <div id="posLossWarn_${idx}" class="pos-loss-warn" style="display:${isBelowCost ? 'inline-block' : 'none'};">
            <i class="fa-solid fa-triangle-exclamation"></i> Sous prix d'achat (${purchaseRef.toLocaleString()} F${priceSuffix})
          </div>
        ` : `<small style="color:#64748b;">Prestation de service</small>`}
        ${hasCommActive ? `
          <div class="pos-cart-comm-inline">
            <span style="font-weight:700;">Comm./${isTile ? 'ctn' : 'u'} (F) :</span>
            <span style="display:inline-flex; align-items:center; gap:5px;">
              <input type="number" class="form-control" min="0" step="1" value="${unitComm}" placeholder="0" oninput="updateCartItemCommission('${it.product_id}', this.value, ${idx})">
              <strong id="posLineCommTotal_${idx}" style="min-width:52px; text-align:right; color:#334155;">${lineComm.toLocaleString()} F</strong>
            </span>
          </div>
        ` : ''}
      </td>
      <td data-label="${isTile ? (isPieceMode ? 'Qté (pièces)' : 'Qté (cartons)') : 'Quantité'}">
        <div style="display:flex; flex-direction:column; align-items:center; gap:1px;">
          <input type="number" class="form-control" style="width:62px; padding:4px 6px; text-align:center;" value="${displayQtyVal}" min="${isPieceMode ? '1' : '0.1'}" step="${isPieceMode ? '1' : 'any'}" onchange="updateCartQty('${it.product_id}', this.value)">
          ${isTile && pcsPerCtn > 1 ? `
            <div class="unit-mini-toggle umt-xs" title="Vendre en cartons (ctn) ou à la pièce (pcs) — ${pcsPerCtn} pcs/carton">
              <button type="button" class="umt-btn ${!isPieceMode ? 'active' : ''}" onclick="setCartItemSellMode('${it.product_id}', 'carton')">ctn</button>
              <button type="button" class="umt-btn ${isPieceMode ? 'active' : ''}" onclick="setCartItemSellMode('${it.product_id}', 'piece')">pcs</button>
            </div>
          ` : `<span class="pos-unit-tag">${isTile ? 'carton(s)' : escapeDialogHtml(it.unite_vente || 'u')}</span>`}
          ${isTile ? `<span class="pos-m2-equiv-hint">${isPieceMode ? `= ${formatM2Value(requested)} ctn • ${formatM2Value(totalSurfaceM2)} m²` : `= ${formatM2Value(totalSurfaceM2)} m²`}</span>` : ''}
        </div>
      </td>
      <td data-label="${isTile ? 'Prix Négocié (F/m²)' : 'Prix Négocié (FCFA)'}">
        <div class="pos-price-cell-stack">
          <input type="number"
            id="posPriceInput_${idx}"
            class="form-control pos-price-input ${hasPrice ? '' : 'is-empty'}"
            value="${hasPrice ? numPrice : ''}"
            placeholder="${isTile ? 'Prix F/m² *' : 'Prix négocié *'}"
            min="1"
            step="1"
            oninput="updateCartUnitPrice('${it.product_id}', this.value, ${idx})"
            title="${isTile ? 'Prix négocié au m² (calculé sur ' + formatM2Value(m2Factor) + ' m²/carton)' : 'Prix unitaire négocié (Détail par défaut, modifiable librement)'}">
          ${isTile ? `<span id="posCartEquivCtn_${idx}" class="pos-m2-equiv-hint">${isPieceMode && equivPcePrice > 0 ? `≈ ${equivPcePrice.toLocaleString()} F/pce (${equivCtnPrice.toLocaleString()} F/ctn)` : (equivCtnPrice > 0 ? `≈ ${equivCtnPrice.toLocaleString()} F/ctn (${formatM2Value(m2Factor)} m²)` : `${formatM2Value(m2Factor)} m²/ctn`)}</span>` : ''}
          ${!it.is_prestation && (detailRef > 0 || grosRef > 0) ? `
            <div class="pos-price-chips-below">
              ${detailRef > 0 ? `<button type="button" class="pos-ref-price-chip detail ${isDetailSel ? 'is-selected' : ''}" onclick="applyRefPriceToCartItem('${it.product_id}', ${detailRef}, 'DETAIL')" title="Appliquer le prix Détail">Détail: ${detailRef.toLocaleString()}${priceSuffix}</button>` : ''}
              ${grosRef > 0 ? `<button type="button" class="pos-ref-price-chip gros ${isGrosSel ? 'is-selected' : ''}" onclick="applyRefPriceToCartItem('${it.product_id}', ${grosRef}, 'GROS')" title="Appliquer le prix Gros">Gros: ${grosRef.toLocaleString()}${priceSuffix}</button>` : ''}
            </div>
          ` : ''}
        </div>
      </td>
      <td data-label="Total" class="pos-cart-total-td" style="text-align:right; white-space:nowrap;">
        <div class="pos-cart-total-cell">
          <strong id="posLineTotal_${idx}" style="color:#0f172a;">${hasPrice ? lineTotal.toLocaleString() + ' F' : '—'}</strong>
          <button type="button" class="btn btn-sm btn-outline-danger pos-cart-del-btn" onclick="removeCartItem('${it.product_id}')" title="Retirer du panier">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  const banner = document.getElementById('cartStockSplitBanner');
  if (banner) {
    let dispoUnits = 0;
    let orderUnits = 0;
    currentPosCart.forEach(it => {
      if (it.is_prestation) return;
      const q = Number(it.quantite) || 0;
      const st = Number(it.stock_dispo) || 0;
      if (q > st) orderUnits += q;
      else dispoUnits += q;
    });
    if (orderUnits > 0) {
      banner.style.display = 'block';
      const elDispo = document.getElementById('cartStockDispoCount');
      const elOrder = document.getElementById('cartStockOrderCount');
      if (elDispo) elDispo.innerText = `${dispoUnits} unité(s) en stock`;
      if (elOrder) elOrder.innerText = `${orderUnits} unité(s) → Commande complète usine (sans subdiviser l'article)`;
    } else {
      banner.style.display = 'none';
    }
  }

  updatePosTotals();
  syncActivePosCartToStore(triggerBump);
}

let marginPrivacyHidden = true;

function formatPrivateAmount(amount, showPlus = true, suffix = ' FCFA') {
  if (marginPrivacyHidden) return '••••••';
  const n = Math.round(Number(amount) || 0);
  const sign = (showPlus && n > 0) ? '+' : '';
  return `${sign}${n.toLocaleString()}${suffix}`;
}

function updateMarginPrivacyEyeIcons() {
  const iconClass = marginPrivacyHidden ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
  document.querySelectorAll('[data-margin-eye-icon]').forEach(ic => { ic.className = iconClass; });
  const posEye = document.querySelector('#btnTogglePosGainEye i');
  if (posEye) posEye.className = iconClass;
}

function updatePosPotentialGainDisplay() {
  const bar = document.getElementById('posPotentialGainBar');
  const valEl = document.getElementById('posPotentialGainValue');
  if (!bar || !valEl) return;

  if (!Array.isArray(currentPosCart) || currentPosCart.length === 0) {
    bar.style.display = 'none';
    return;
  }

  let subtotal = 0;
  let totalBuy = 0;
  let hasCost = false;
  currentPosCart.forEach(it => {
    const qty = Number(it.quantite) || 0;
    const sellP = Number(it.prix_unitaire_ttc) || 0;
    const prod = (productsList || []).find(p => p.id === it.product_id);
    const { m2: m2Factor } = getCartItemM2Info(it, prod);
    subtotal += Math.round(sellP * qty * m2Factor);
    if (!it.is_prestation) {
      const buyP = getItemUnitPurchaseCost(it, prod);
      if (buyP > 0) {
        hasCost = true;
        totalBuy += Math.round(buyP * qty * m2Factor);
      }
    }
  });

  if (!hasCost) {
    bar.style.display = 'none';
    return;
  }

  const discount = Math.max(0, Math.round(parseFloat(document.getElementById('posDiscountInput')?.value) || 0));
  const netTotal = Math.max(0, Math.round(subtotal - discount));
  const totalComm = activePosCommercial
    ? currentPosCart.reduce((s, it) => s + Math.round((Number(it.commission_unitaire_fcfa) || 0) * (Number(it.quantite) || 0)), 0)
    : 0;
  const gain = Math.round(netTotal - totalBuy - totalComm);

  bar.style.display = 'flex';
  if (marginPrivacyHidden) {
    valEl.innerText = '••••••';
    valEl.className = 'revolut-dots';
    valEl.style.color = '#0f766e';
  } else {
    valEl.innerText = `${gain >= 0 ? '+' : ''}${gain.toLocaleString()} FCFA`;
    valEl.className = '';
    valEl.style.fontWeight = '800';
    valEl.style.color = gain >= 0 ? '#0f766e' : '#dc2626';
  }
}

function toggleMarginPrivacy() {
  marginPrivacyHidden = !marginPrivacyHidden;
  updateMarginPrivacyEyeIcons();
  updatePosPotentialGainDisplay();
  if (typeof recomputeDispatchModalSummary === 'function' && document.getElementById('modalPostSaleSupplierDispatch')?.style.display === 'flex') {
    recomputeDispatchModalSummary(false);
  }
  if (typeof renderSaleDetailPage === 'function' && activeDetailSaleObj && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
    renderSaleDetailPage(activeDetailSaleObj, activeDetailSaleLinkedOrders);
  }
  if (typeof salesTableCtrl !== 'undefined' && salesTableCtrl && typeof salesTableCtrl.render === 'function') {
    salesTableCtrl.render();
  }
}

function updatePosTotals() {
  let subtotal = 0;
  let totalComm = 0;
  currentPosCart.forEach(it => {
    const unitPrice = Number(it.prix_unitaire_ttc) || 0;
    const qty = Number(it.quantite) || 0;
    const { m2: m2Factor } = getCartItemM2Info(it);
    subtotal += Math.round(unitPrice * qty * m2Factor);
    if (activePosCommercial) {
      totalComm += Math.round((Number(it.commission_unitaire_fcfa) || 0) * qty);
    }
  });

  subtotal = Math.round(subtotal);
  const discount = Math.max(0, Math.round(parseFloat(document.getElementById('posDiscountInput')?.value) || 0));
  const netTotal = Math.max(0, Math.round(subtotal - discount));

  const subEl = document.getElementById('posSubtotalDisplay');
  if (subEl) subEl.innerText = Number(subtotal).toLocaleString() + " FCFA";
  const totEl = document.getElementById('posTotalDisplay');
  if (totEl) totEl.innerText = Number(netTotal).toLocaleString() + " FCFA";

  const discHint = document.getElementById('posDiscountSubHint');
  if (discHint) {
    if (discount > 0) {
      discHint.style.display = 'block';
      discHint.innerText = `Remise appliquée : -${discount.toLocaleString()} FCFA`;
    } else {
      discHint.style.display = 'none';
    }
  }

  // Résumé Commission Commercial dans le panier
  const commBanner = document.getElementById('posCommissionSummaryBanner');
  if (commBanner) {
    if (activePosCommercial && currentPosCart.length > 0) {
      commBanner.style.display = 'block';
      const nmEl = document.getElementById('posCommSummaryName');
      const totCommEl = document.getElementById('posCommSummaryTotal');
      if (nmEl) nmEl.innerText = `${activePosCommercial.name} (${activePosCommercial.code_promo})`;
      if (totCommEl) totCommEl.innerText = `${totalComm.toLocaleString()} FCFA`;
    } else {
      commBanner.style.display = 'none';
    }
  }

  // Badge "Actif" sur le tiroir Remise & Code commercial
  const advBadge = document.getElementById('posAdvOptsBadge');
  if (advBadge) {
    const hasAdv = discount > 0 || Boolean(activePosCommercial);
    advBadge.style.display = hasAdv ? 'inline-block' : 'none';
    if (hasAdv) {
      const parts = [];
      if (activePosCommercial) parts.push(activePosCommercial.code_promo);
      if (discount > 0) parts.push(`-${discount.toLocaleString()} F`);
      advBadge.innerText = parts.join(' • ');
    }
  }

  document.getElementById('directCashReceived').value = netTotal;
  updatePosPotentialGainDisplay();
  updateMarginPrivacyEyeIcons();
  computeDirectChange();
}

function toggleDirectPayFields() {
  const mode = document.querySelector('input[name="directPayMode"]:checked')?.value || 'especes';
  const cashBox = document.getElementById('directCashField');
  const momoBox = document.getElementById('directMomoField');
  if (cashBox) cashBox.style.display = 'block';
  if (momoBox) momoBox.style.display = (mode !== 'especes') ? 'block' : 'none';
  computeDirectChange();
}

function computeDirectChange() {
  const total = parseFloat((document.getElementById('posTotalDisplay')?.innerText || '').replace(/[^0-9]/g, '')) || 0;
  const rawInput = (document.getElementById('directCashReceived')?.value || '').trim();
  const received = rawInput !== '' ? (parseFloat(rawInput) || 0) : 0;

  const lblEl = document.getElementById('directChangeLabel');
  const valEl = document.getElementById('directChangeDisplay');
  const hintEl = document.getElementById('posAdvanceLiveHint');
  const mainBtn = document.getElementById('btnPosDirectSale');
  const secBtn = document.getElementById('btnPosSecondaryPay');

  if (total > 0 && rawInput !== '' && received > 0 && received < total) {
    // Cas 1 : Avance partielle saisie
    const rest = total - received;
    if (lblEl) { lblEl.innerText = 'Reste à payer client :'; lblEl.style.color = '#b91c1c'; }
    if (valEl) { valEl.innerText = rest.toLocaleString() + ' FCFA'; valEl.style.color = '#dc2626'; }
    if (hintEl) {
      hintEl.style.display = 'block';
      hintEl.innerHTML = `<i class="fa-solid fa-hand-holding-dollar"></i> Avance encaissée : <strong>${received.toLocaleString()} FCFA</strong> &nbsp;•&nbsp; Reste à compléter : <strong style="color:#b91c1c;">${rest.toLocaleString()} FCFA</strong>`;
    }
    if (mainBtn && !isPosQuoteMode) {
      mainBtn.className = 'btn btn-warning btn-lg btn-block';
      mainBtn.innerHTML = `<i class="fa-solid fa-hand-holding-dollar"></i> Enregistrer l'avance (${received.toLocaleString()} F)`;
    }
    if (secBtn) {
      secBtn.style.display = 'none';
    }
  } else if (total > 0 && (rawInput === '' || received === 0)) {
    // Cas 2 : Montant vide ou 0 -> Payer plus tard (paiement différé)
    if (lblEl) { lblEl.innerText = 'Reste à payer client :'; lblEl.style.color = '#b91c1c'; }
    if (valEl) { valEl.innerText = total.toLocaleString() + ' FCFA'; valEl.style.color = '#dc2626'; }
    if (hintEl) {
      hintEl.style.display = 'block';
      hintEl.innerHTML = `<i class="fa-solid fa-clock"></i> Aucun montant encaissé immédiatement &nbsp;•&nbsp; Total en paiement différé : <strong style="color:#b91c1c;">${total.toLocaleString()} FCFA</strong>`;
    }
    if (mainBtn && !isPosQuoteMode) {
      mainBtn.className = 'btn btn-warning btn-lg btn-block';
      mainBtn.innerHTML = `<i class="fa-solid fa-clock"></i> Payer plus tard (0 F)`;
    }
    if (secBtn) {
      secBtn.style.display = 'none';
    }
  } else {
    // Cas 3 : Paiement intégral (received >= total) ou panier vide -> Encaisser & Facturer (masquer Payer plus tard)
    const change = Math.max(0, received - total);
    if (lblEl) { lblEl.innerText = 'Monnaie à rendre :'; lblEl.style.color = '#065f46'; }
    if (valEl) { valEl.innerText = Number(change).toLocaleString() + ' FCFA'; valEl.style.color = '#059669'; }
    if (hintEl) hintEl.style.display = 'none';
    if (mainBtn && !isPosQuoteMode) {
      mainBtn.className = 'btn btn-success btn-lg btn-block';
      mainBtn.innerHTML = `<i class="fa-solid fa-circle-check"></i> Encaisser &amp; Facturer`;
    }
    if (secBtn) {
      secBtn.style.display = 'none';
    }
  }
}

/* Modal Enregistrer l'avance / Payer plus tard */
let pendingCreditSaleData = null;

function openCreditConfirmModal(totalNet, received) {
  const safeReceived = Math.max(0, Math.min(totalNet, Number(received) || 0));
  const isAdvance = safeReceived > 0;
  pendingCreditSaleData = {
    totalNet,
    received: safeReceived,
    remaining: Math.max(0, totalNet - safeReceived),
    isAdvance
  };

  const titleEl = document.getElementById('creditModalTitle');
  const bannerEl = document.getElementById('creditModalBanner');
  const btnEl = document.getElementById('btnConfirmAdvanceOrLater');

  if (titleEl) {
    titleEl.innerHTML = isAdvance
      ? `<i class="fa-solid fa-hand-holding-dollar text-warning"></i> Enregistrer l'Avance Client`
      : `<i class="fa-solid fa-clock text-warning"></i> Payer Plus Tard (Paiement Différé)`;
  }
  if (bannerEl) {
    bannerEl.innerHTML = isAdvance
      ? `<i class="fa-solid fa-circle-info"></i> <strong>Avance Client :</strong> Le client verse <strong>${safeReceived.toLocaleString()} FCFA</strong> aujourd'hui et pourra compléter le reste à tout moment.`
      : `<i class="fa-solid fa-clock"></i> <strong>Payer plus tard :</strong> Aucun montant encaissé immédiatement. La totalité reste à régler par le client.`;
  }
  if (btnEl) {
    btnEl.innerHTML = isAdvance
      ? `<i class="fa-solid fa-check"></i> Enregistrer l'Avance`
      : `<i class="fa-solid fa-check"></i> Enregistrer (Payer plus tard)`;
  }

  document.getElementById('creditTotalSaleDisplay').innerText = Number(totalNet).toLocaleString() + " FCFA";
  document.getElementById('creditImmediatePayDisplay').innerText = Number(safeReceived).toLocaleString() + " FCFA";
  document.getElementById('creditRemainingDisplay').innerText = Number(totalNet - safeReceived).toLocaleString() + " FCFA";

  // Synchroniser le dropdown Client du modal avec exactement les mêmes contacts (Clients + Fournisseurs + Commerciaux) que Vendre
  populateClientSelects();
  const posClientVal = document.getElementById('posClientSelect')?.value || '';
  const credClientSel = document.getElementById('advanceSaleClientSelect');
  if (credClientSel) {
    if (posClientVal && !isDummyDefaultClientObj(posClientVal) && Array.from(credClientSel.options).some(o => o.value === posClientVal)) {
      credClientSel.value = posClientVal;
    } else {
      credClientSel.value = '';
    }
    credClientSel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const dueEl = document.getElementById('creditDueDateInput');
  if (dueEl) dueEl.value = '';
  const notesEl = document.getElementById('creditNotesInput');
  if (notesEl) notesEl.value = '';

  document.getElementById('modalCreditConfirm').style.display = 'flex';
}

function closeCreditConfirmModal() {
  document.getElementById('modalCreditConfirm').style.display = 'none';
  pendingCreditSaleData = null;
}

function openCreditSaleModalDirect() {
  if (currentPosCart.length === 0) {
    showAppToast("Panier Vide", "Veuillez ajouter des articles avant d'enregistrer une vente.", "warning");
    return;
  }
  if (!validatePosCartManualPrices()) return;

  const discount = parseFloat(document.getElementById('posDiscountInput').value) || 0;
  let totalGross = 0;
  currentPosCart.forEach(it => {
    const { m2: m2F } = getCartItemM2Info(it);
    totalGross += Math.round((Number(it.prix_unitaire_ttc) || 0) * (Number(it.quantite) || 0) * m2F);
  });
  const totalNet = Math.max(0, Math.round(totalGross - discount));
  const rawInput = (document.getElementById('directCashReceived')?.value || '').trim();
  const received = rawInput !== '' ? (parseFloat(rawInput) || 0) : 0;
  // Si le bouton secondaire "Payer plus tard (0 F)" est cliqué alors qu'un montant partiel était saisi, forcer 0 F ; sinon 0 F
  openCreditConfirmModal(totalNet, received > 0 && received < totalNet ? 0 : 0);
}

async function handlePostSaleFollowUp(res, modeLabel = 'Vente enregistrée') {
  if (!res || !res.sale) return;
  await Promise.all([loadSalesHistory(), loadSupplierOrders()]);

  // Si la vente comporte des articles à commander chez le fournisseur, ouvrir immédiatement le dispatch multi-fournisseurs avec bandeau de confirmation
  if (res.has_backorder || res.sale.has_backorder) {
    openPostSaleSupplierDispatchModal(res.sale, { justCreatedSale: true, modeLabel });
    return;
  }

  // Sinon, proposer un accès rapide au reçu, à la fiche vente, ou à une commande fournisseur
  const sale = res.sale;
  const fin = computeSaleFinancialsClient(sale);
  showReceiptCountdownModal({
    title: `🧾 ${modeLabel}`,
    message: `
      Facture N° : <strong>${escapeDialogHtml(res.invoiceNumber || sale.invoice_number)}</strong><br>
      Client : <strong>${escapeDialogHtml(sale.client ? sale.client.name : 'Client Comptoir')}</strong><br>
      Total Vente : <strong>${fin.totalVente.toLocaleString()} FCFA</strong><br>
      Encaissé : <strong style="color:#059669;">${fin.montantPayeClient.toLocaleString()} FCFA</strong>
      ${fin.resteClient > 0 ? `<br>Reste à payer : <strong style="color:#dc2626;">${fin.resteClient.toLocaleString()} FCFA</strong>` : ''}
      <div style="margin-top:10px; display:flex; gap:6px; justify-content:center; flex-wrap:wrap;">
        <button type="button" class="btn btn-sm btn-outline-primary" onclick="skipReceiptCountdownAndClose(); navigateTo('sale-detail', { id: '${sale.id}' });">
          <i class="fa-solid fa-eye"></i> Ouvrir Fiche Vente
        </button>
        <button type="button" class="btn btn-sm btn-outline-warning" onclick="skipReceiptCountdownAndClose(); openPostSaleSupplierDispatchModal('${sale.id}');">
          <i class="fa-solid fa-truck-fast"></i> Passer Commande Fournisseur
        </button>
      </div>
    `,
    onPrint: () => {
      viewPrintReceipt('invoice', sale);
    }
  });
}

async function confirmCreditSaleExecution() {
  if (!pendingCreditSaleData) return;

  const clientId = document.getElementById('advanceSaleClientSelect')?.value || '';
  const clientObj = resolveSelectedBuyerObject(clientId);
  if (!clientObj || clientObj.name === 'Client Comptoir Particulier' || clientObj.is_default || clientObj.id === 'CLI-001') {
    showAppToast("Client nominatif requis", "Veuillez sélectionner un client nominatif (ou créer une fiche client) pour suivre le reste à payer.", "warning", 4500);
    return;
  }

  const dueDate = (document.getElementById('creditDueDateInput')?.value || '').trim();
  const notes = (document.getElementById('creditNotesInput')?.value || '').trim();
  const discount = parseFloat(document.getElementById('posDiscountInput').value) || 0;
  const motifRemise = document.getElementById('posDiscountMotifInput').value.trim();
  const mode = document.querySelector('input[name="directPayMode"]:checked')?.value || 'especes';
  const momoPhone = document.getElementById('directMomoPhone')?.value || '';
  const momoRef = document.getElementById('directMomoRef')?.value || '';
  const commCode = document.getElementById('posCommercialCodeInput')?.value.trim();
  const isAdvance = pendingCreditSaleData.received > 0;
  const snapData = { ...pendingCreditSaleData };

  const saleDateOp = getSelectedPosSaleDate();

  const payload = {
    client: clientObj,
    items: currentPosCart,
    remise_globale_fcfa: discount,
    motif_remise: motifRemise,
    mode_reglement: mode,
    montant_recu: snapData.received,
    montant_paye_immediat: snapData.received,
    is_credit_sale: true,
    date_echeance: dueDate,
    date_operation: saleDateOp,
    commercial_code: commCode || (activePosCommercial ? activePosCommercial.code_promo : ''),
    momo_phone: momoPhone,
    transaction_ref: momoRef,
    observations: notes || (isAdvance ? "Avance client enregistrée au comptoir" : "Paiement différé (Payer plus tard)")
  };

  const res = await api('/api/sales/direct', 'POST', payload);
  if (res.success && res.sale) {
    closeCreditConfirmModal();
    clearPosCart();
    await loadPosCatalog();
    await loadDailyCash();
    await loadClients();
    if (res.auto_created_client) {
      showAppToast("Ajouté aux Clients", `« ${res.auto_created_client.name} » a été automatiquement ajouté à la liste des clients.`, "info", 4500);
    }

    showAppToast(
      isAdvance ? "Avance Client Enregistrée" : "Vente Enregistrée (Payer plus tard)",
      `Facture ${res.invoiceNumber} enregistrée. Avance : ${snapData.received.toLocaleString()} F • Reste à payer : ${snapData.remaining.toLocaleString()} F.`,
      "success",
      5000
    );

    await handlePostSaleFollowUp(res, isAdvance ? "Avance Client Enregistrée !" : "Vente Enregistrée (Payer plus tard)");
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer la vente.", "error", 4500);
  }
}

async function executeDirectSale() {
  if (currentPosCart.length === 0) {
    showAppToast("Panier Vide", "Veuillez ajouter au moins un produit au panier avant d'encaisser.", "warning");
    return;
  }
  if (!validatePosCartManualPrices()) return;

  const clientId = document.getElementById('posClientSelect').value;
  const clientObj = resolveSelectedBuyerObject(clientId) || { name: "Client Comptoir Particulier" };
  const mode = document.querySelector('input[name="directPayMode"]:checked')?.value || 'especes';
  const discount = parseFloat(document.getElementById('posDiscountInput').value) || 0;
  const motifRemise = document.getElementById('posDiscountMotifInput').value.trim();
  const rawReceived = (document.getElementById('directCashReceived')?.value || '').trim();
  const momoPhone = document.getElementById('directMomoPhone')?.value || '';
  const momoRef = document.getElementById('directMomoRef')?.value || '';

  let totalGross = 0;
  currentPosCart.forEach(it => {
    const { m2: m2F } = getCartItemM2Info(it);
    totalGross += Math.round((Number(it.prix_unitaire_ttc) || 0) * (Number(it.quantite) || 0) * m2F);
  });
  const totalNet = Math.max(0, Math.round(totalGross - discount));

  const received = rawReceived !== '' ? (parseFloat(rawReceived) || 0) : 0;

  // Si un montant partiel a été saisi (0 < received < totalNet) : ouvrir directement "Enregistrer l'avance"
  if (rawReceived !== '' && received > 0 && received < totalNet) {
    openCreditConfirmModal(totalNet, received);
    return;
  }
  // Si 0 ou champ vide avec un panier > 0 : ouvrir "Payer plus tard"
  if ((rawReceived === '' || received === 0) && totalNet > 0) {
    openCreditConfirmModal(totalNet, 0);
    return;
  }

  const change = (mode === 'especes') ? Math.max(0, received - totalNet) : 0;
  const commCode = document.getElementById('posCommercialCodeInput')?.value.trim();
  const saleDateOp = getSelectedPosSaleDate();
  const isBackdatedSaleOp = saleDateOp !== getTodayYmdLocal();

  // Confirmation avant d'enregistrer la vente intégralement réglée
  showTransactionConfirmModal({
    title: "Confirmation d'Encaissement Vente",
    opBadge: isBackdatedSaleOp ? `Vente du ${saleDateOp}` : "Vente Boutique",
    amount: totalNet,
    details: [
      { label: "Client", value: `<strong>${clientObj.name}</strong>` },
      ...(isBackdatedSaleOp ? [{ label: "Date de l'opération", value: `<strong>${saleDateOp}</strong> (opération passée)`, highlight: 'warning' }] : []),
      { label: "Articles au panier", value: `${currentPosCart.length} article(s)` },
      { label: "Mode de règlement", value: `<span class="status-pill blue">${mode.toUpperCase()}</span>` },
      ...(discount > 0 ? [{ label: "Déduction temporaire accordée", value: `-${discount.toLocaleString()} FCFA (${motifRemise || 'Remise'})` }] : []),
      ...(activePosCommercial ? [{ label: "Apporteur / Commercial", value: `<strong>${activePosCommercial.name}</strong> (Code: ${activePosCommercial.code_promo})` }] : []),
      ...(mode === 'especes' ? [
        { label: "Montant reçu", value: `${received.toLocaleString()} FCFA` },
        { label: "Monnaie à rendre", value: `<strong>${change.toLocaleString()} FCFA</strong>`, highlight: 'green' }
      ] : [
        { label: "Téléphone Mobile Money", value: momoPhone || '-' },
        { label: "Référence Transaction", value: momoRef || '-' }
      ])
    ],
    onConfirm: async () => {
      const payload = {
        client: clientObj,
        items: currentPosCart,
        remise_globale_fcfa: discount,
        motif_remise: motifRemise,
        mode_reglement: mode,
        montant_recu: received,
        montant_paye_immediat: totalNet,
        is_credit_sale: false,
        date_operation: saleDateOp,
        commercial_code: commCode || (activePosCommercial ? activePosCommercial.code_promo : ''),
        momo_phone: momoPhone,
        transaction_ref: momoRef,
        observations: motifRemise ? `Déduction temporaire accordée : ${motifRemise}` : "Vente directe comptoir"
      };

      const res = await api('/api/sales/direct', 'POST', payload);
      if (res.success && res.sale) {
        clearPosCart();
        await loadPosCatalog();
        await loadDailyCash();
        await loadCommerciaux();
        if (res.auto_created_client) {
          await loadClients();
          showAppToast("Ajouté aux Clients", `« ${res.auto_created_client.name} » a été automatiquement ajouté à la liste des clients.`, "info", 4500);
        }

        showAppToast(
          "Vente Enregistrée",
          `Facture ${res.invoiceNumber} enregistrée (${totalNet.toLocaleString()} FCFA).`,
          "success",
          5000
        );

        await handlePostSaleFollowUp(res, "Vente Enregistrée avec Succès !");
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de la vente.", "error");
      }
    }
  });
}

async function saveCartAsQuote() {
  if (!currentPosCart || currentPosCart.length === 0) {
    showAppToast("Panier Vide", "Veuillez ajouter des articles dans le panier avant de le sauvegarder en devis.", "warning");
    return;
  }
  if (!validatePosCartManualPrices()) return;

  // Client actif sélectionné (Client, Fournisseur ou Commercial)
  const clientSel = document.getElementById('posClientSelect');
  const clientId = clientSel ? clientSel.value : '';
  const client = resolveSelectedBuyerObject(clientId) || {
    id: "CLI-COMPTOIR",
    name: "Client Comptoir Particulier",
    phone: "",
    city: "Douala"
  };

  const discount = Number(document.getElementById('posDiscountInput')?.value) || 0;
  const discountMotif = document.getElementById('posDiscountMotifInput')?.value || '';
  let grossTtc = 0;
  currentPosCart.forEach(it => {
    const { m2: m2F } = getCartItemM2Info(it);
    grossTtc += Math.round((Number(it.prix_unitaire_ttc) || 0) * (Number(it.quantite) || 0) * m2F);
  });
  const previewNetTtc = Math.max(0, Math.round(grossTtc - discount));

  const dialogValues = await openAppFormDialog({
    title: 'Enregistrer en Devis / Facture Proforma',
    message: `Client : ${client.name} — ${currentPosCart.length} ligne(s) — Net TTC négocié : ${previewNetTtc.toLocaleString()} FCFA.`,
    icon: 'fa-file-invoice',
    variant: 'primary',
    confirmText: 'Créer le Devis',
    cancelText: 'Annuler',
    fields: [
      {
        name: 'validite_jours',
        label: 'Validité du devis (en jours)',
        type: 'number',
        value: '15',
        min: 1,
        max: 365,
        required: true,
        hint: 'Durée pendant laquelle les prix négociés restent valables.'
      },
      {
        name: 'observations',
        label: 'Observations / Conditions (optionnel)',
        type: 'text',
        value: 'Prix négociés valables selon la durée indiquée. Livraison chantier possible en sus.',
        placeholder: 'Ex: Acompte 50% à la commande, délai 48h...'
      }
    ],
    validate: (vals) => {
      const days = Number(vals.validite_jours);
      if (!days || days < 1) return "Veuillez indiquer une validité d'au moins 1 jour.";
      return null;
    }
  });

  if (!dialogValues) return;

  const tvaFactor = getPosTvaFactor();
  const items = currentPosCart.map(it => {
    const unitTtc = Math.round(Number(it.prix_unitaire_ttc) || 0);
    const unitHt = Math.round(unitTtc / tvaFactor);
    const qty = Number(it.quantite) || 0;
    return {
      product_id: it.product_id,
      code: it.code,
      name: it.name,
      format: it.format || "",
      unite_vente: it.unite_vente || "unité",
      quantite: qty,
      tariff: it.tariff || 'NEGOCIE',
      prix_unitaire_ht: unitHt,
      prix_unitaire_ttc: unitTtc,
      total_ht: Math.round(unitHt * qty),
      total_ttc: Math.round(unitTtc * qty),
      is_prestation: !!it.is_prestation
    };
  });

  const payload = {
    client_id: client.id,
    client: client,
    items: items,
    remise_globale_fcfa: discount,
    motif_remise: discountMotif,
    observations: (dialogValues.observations || '').trim() || 'Devis proforma (prix négociés au comptoir)',
    validite_jours: Math.max(1, Math.round(Number(dialogValues.validite_jours) || 15))
  };

  const res = await api('/api/quotes', 'POST', payload);
  if (res.success && res.quote) {
    exitPosQuoteMode();
    if (res.auto_created_client) {
      await loadClients();
      showAppToast("Ajouté aux Clients", `« ${res.auto_created_client.name} » a été automatiquement ajouté à la liste des clients.`, "info", 4500);
    }
    if (typeof loadQuotes === 'function') {
      await loadQuotes();
    }

    showTransactionConfirmModal({
      title: "Devis Sauvegardé avec Succès !",
      opBadge: "PROFORMA CRÉÉE EN BASE DE DONNÉES",
      amount: res.quote.total_ttc,
      details: [
        { label: "N° Devis Proforma", value: `<strong>${res.quote.quote_number}</strong>` },
        { label: "Client Destinataire", value: res.quote.client.name },
        { label: "Validité de l'offre", value: `${res.quote.validite_jours} jours` },
        { label: "Nombre d'articles", value: `${items.length} ligne(s)` },
        { label: "Tarification", value: 'Prix finaux négociés (FCFA)' }
      ],
      confirmText: "🖨️ Imprimer la Proforma",
      cancelText: "Garder le panier",
      onConfirm: () => {
        viewPrintReceipt('quote', res.quote.id);
        clearPosCart();
      }
    });

    showAppToast(
      "Devis Enregistré",
      `Le devis ${res.quote.quote_number} (${Number(res.quote.total_ttc).toLocaleString()} FCFA) a été généré avec succès.`,
      "success",
      4000
    );
  } else {
    showAppToast("Erreur", res.message || "Erreur lors de la sauvegarde du devis.", "error");
  }
}

// Prestation de service modal
function openServiceModal() {
  document.getElementById('serviceNameInput').value = 'Transport & Livraison Chantier';
  document.getElementById('servicePriceInput').value = '15000';
  document.getElementById('modalService').style.display = 'flex';
}
function closeServiceModal() {
  document.getElementById('modalService').style.display = 'none';
}
function addServiceToCart() {
  const name = document.getElementById('serviceNameInput').value.trim();
  const qty = parseFloat(document.getElementById('serviceQtyInput').value) || 1;
  const price = parseFloat(document.getElementById('servicePriceInput').value) || 0;

  if (!name || price <= 0) {
    showAppToast("Champs requis", "Veuillez renseigner le nom de la prestation et son prix.", "warning");
    return;
  }

  currentPosCart.push({
    product_id: "SRV-" + Date.now(),
    code: "PRESTATION",
    name: name,
    format: "Service",
    unite_vente: "prestation",
    prix_unitaire_ht: Math.round(price / 1.1925),
    prix_unitaire_ttc: price,
    quantite: qty,
    stock_dispo: 9999,
    is_prestation: true
  });

  closeServiceModal();
  renderPosCart();
}

function runTileCalculator() {
  const m2 = parseFloat(document.getElementById('calcSurfaceM2').value) || 0;
  const formatVal = document.getElementById('calcFormatSelect').value;
  let ctnSurface = 1.44;
  if (formatVal === '1.60') ctnSurface = 1.60;
  if (formatVal === '1.00') ctnSurface = 1.00;

  if (m2 <= 0) {
    document.getElementById('calcResultDisplay').innerHTML = "Saisissez la surface du client pour connaître le nombre de cartons et de colle.";
    return;
  }

  const m2Net = m2 * 1.10;
  const cartons = Math.ceil(m2Net / ctnSurface);
  const glueBags = Math.ceil(m2Net / 5);

  document.getElementById('calcResultDisplay').innerHTML = `
    <strong>${cartons} Cartons requis</strong> (soit ${(cartons * ctnSurface).toFixed(2)} m² avec 10% de marge de coupe).<br>
    <span style="font-size:11px;">+ Prévoir environ <strong>${glueBags} sacs de colle C2TE (25kg)</strong> et 1 sachet de croisillons.</span>
  `;
}

// ====================================================================
// 3. ÉCRAN 2 : COMMANDES, APPROVISIONNEMENT & MENSUALITÉS CLIENTS
// "recueillir les avances des clients qui souhaitent payer en mensualités"
// ====================================================================
async function loadCustomerOrders() {
  const res = await api('/api/orders');
  if (res.success && res.orders) {
    customerOrdersList = res.orders;
    renderCustomerOrdersPipeline(customerOrdersList);
  }
}

function renderCustomerOrdersPipeline(orders) {
  const col1 = document.getElementById('colStep1Body');
  const col2 = document.getElementById('colStep2Body');
  const col3 = document.getElementById('colStep3Body');

  col1.innerHTML = '';
  col2.innerHTML = '';
  col3.innerHTML = '';

  let count1 = 0, count2 = 0, count3 = 0;

  orders.forEach(order => {
    const card = document.createElement('div');
    card.className = 'order-card';
    const isLayaway = (order.type_commande === 'PLAN_EPARGNE_MENSUALITES');

    // ÉTAPE 1 : EN ATTENTE FOURNISSEUR OU EN COURS DE PAIEMENT MENSUALITÉS
    if (order.statut === 'EN_ATTENTE_FOURNISSEUR' || order.statut === 'EN_COURS_DE_PAIEMENT_MENSUALITES') {
      count1++;

      const typeBadge = isLayaway 
        ? '<span class="status-pill purple"><i class="fa-solid fa-calendar-check"></i> Plan Mensualités</span>'
        : '<span class="status-pill amber"><i class="fa-solid fa-hourglass-half"></i> Fournisseur</span>';

      card.innerHTML = `
        <div class="order-card-header">
          <span class="order-number">${order.order_number}</span>
          ${typeBadge}
        </div>
        <div class="order-client">${order.client.name}</div>
        <div style="font-size:11px; color:#64748b; margin-top:2px;">
          ${isLayaway ? 'Épargne progressive • Retrait quand solde = 0' : `Fournisseur : <strong>${order.supplier.name}</strong> • Délai : ${order.delai_estime_jours}j`}
        </div>

        <div class="order-amounts">
          <div>Total commande : <strong>${Number(order.total_ttc).toLocaleString()} FCFA</strong></div>
          <div style="color:#059669;">Cumul payé : <strong>${Number(order.cumul_versements || order.acompte_verse).toLocaleString()} FCFA</strong> (${(order.versements || []).length} tranche(s))</div>
          <div style="color:#dc2626; font-size:13px; font-weight:800;">Solde restant : ${Number(order.solde_restant).toLocaleString()} FCFA</div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
          <button class="btn btn-sm btn-secondary" onclick="viewPrintReceipt('order_deposit', '${order.id}')" title="Imprimer reçu">
            <i class="fa-solid fa-print"></i> Reçu
          </button>
          
          <div style="display:flex; gap:6px;">
            <!-- Bouton Enregistrer une nouvelle Mensualité / Avance -->
            <button class="btn btn-sm btn-warning" onclick="openInstallmentModal('${order.id}')" title="Encaisser une mensualité">
              <i class="fa-solid fa-plus"></i> Mensualité
            </button>
            
            ${!isLayaway ? `
              <button class="btn btn-sm btn-success" onclick="openReceiveModal('${order.id}')">
                <i class="fa-solid fa-box-open"></i> Réceptionner
              </button>
            ` : `
              <span class="status-pill red" title="Retrait interdit tant que non soldé"><i class="fa-solid fa-lock"></i> Bloqué</span>
            `}
          </div>
        </div>
      `;
      col1.appendChild(card);
    }
    // ÉTAPE 2 : REÇU EN BOUTIQUE OU SOLDÉ INTÉGRALEMENT (PRÊT POUR RETRAIT)
    else if (order.statut === 'RECU_EN_BOUTIQUE' || order.statut === 'SOLDE_COMPLET_PRET_A_ENLEVER') {
      count2++;
      const isReadyPick = (order.solde_restant === 0);

      card.innerHTML = `
        <div class="order-card-header">
          <span class="order-number">${order.order_number}</span>
          <span class="status-pill green"><i class="fa-solid fa-circle-check"></i> Prêt pour enlèvement</span>
        </div>
        <div class="order-client">${order.client.name}</div>
        <div style="font-size:11px; color:#15803d; font-weight:700; margin:4px 0;">
          <i class="fa-solid fa-box"></i> Marchandise disponible en boutique !
        </div>
        
        <div class="order-amounts">
          <div>Total réglé : <strong>${Number(order.cumul_versements || order.acompte_verse).toLocaleString()} FCFA</strong></div>
          <div>Solde restant : <strong style="color:${isReadyPick ? '#059669' : '#dc2626'}; font-size:13px;">${Number(order.solde_restant).toLocaleString()} FCFA</strong></div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
          <button class="btn btn-sm btn-secondary" onclick="viewPrintReceipt('order_deposit', '${order.id}')">
            <i class="fa-solid fa-print"></i> Reçu
          </button>
          <button class="btn btn-sm btn-primary" onclick="openDeliverModal('${order.id}')">
            <i class="fa-solid fa-handshake"></i> Remettre au Client
          </button>
        </div>
      `;
      col2.appendChild(card);
    }
    // ÉTAPE 3 : MARCHANDISE ENLEVÉE & SOLDÉE
    else if (order.statut === 'LIVRE_ET_SOLDE') {
      count3++;
      card.innerHTML = `
        <div class="order-card-header">
          <span class="order-number">${order.order_number}</span>
          <span class="status-pill gray">Enlevé & Soldé</span>
        </div>
        <div class="order-client">${order.client.name}</div>
        <div style="font-size:11px; color:#64748b;">Facture : ${order.facture_numero || '-'} • Bon : ${order.bon_sortie_numero || '-'}</div>
        <div class="order-amounts">
          <div>Total réglé : <strong>${Number(order.total_ttc).toLocaleString()} FCFA</strong></div>
        </div>
        <div style="text-align:right; margin-top:6px;">
          <button class="btn btn-sm btn-secondary" onclick="viewPrintReceipt('final_invoice', '${order.id}')">
            <i class="fa-solid fa-receipt"></i> Facture Finale
          </button>
        </div>
      `;
      col3.appendChild(card);
    }
  });

  document.getElementById('countColStep1').innerText = count1;
  document.getElementById('countColStep2').innerText = count2;
  document.getElementById('countColStep3').innerText = count3;
  document.getElementById('badgeOrdersPending').innerText = count1 + count2;
}

// Modal Nouvelle Commande / Mensualités
function openNewOrderModal() {
  modalOrderItems = [];
  document.getElementById('orderAcompteInput').value = '';
  document.getElementById('orderDiscountInput').value = '0';
  document.getElementById('tbodyOrderItems').innerHTML = '<tr><td colspan="5" style="text-align:center; color:#94a3b8; padding:12px;">Aucun article ajouté.</td></tr>';
  toggleOrderTypeFields();
  updateOrderBalance();
  document.getElementById('modalNewOrder').style.display = 'flex';
}
function closeNewOrderModal() {
  document.getElementById('modalNewOrder').style.display = 'none';
}

function toggleOrderTypeFields() {
  const type = document.querySelector('input[name="orderTypeRadio"]:checked')?.value || 'COMMANDE_APPRO_FOURNISSEUR';
  const isSupplier = (type === 'COMMANDE_APPRO_FOURNISSEUR');
  document.getElementById('divOrderSupplier').style.display = isSupplier ? 'block' : 'none';
  document.getElementById('divOrderDelai').style.display = isSupplier ? 'block' : 'none';
}

function populateProductSelects() {
  const el = document.getElementById('orderProductSelect');
  const elLoss = document.getElementById('lossProductSelect');
  const elEntry = document.getElementById('entryProductSelect');

  if (el) el.innerHTML = '';
  if (elLoss) elLoss.innerHTML = '';
  if (elEntry) elEntry.innerHTML = '';

  getActiveProducts().forEach(p => {
    const codePart = p.code ? ` [${p.code}]` : '';
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.innerText = `${p.name}${codePart} (${p.format || p.epaisseur || ''}) — ${Number(p.prix_vente_ttc).toLocaleString()} F`;
    if (el) el.appendChild(opt);

    const opt2 = document.createElement('option');
    opt2.value = p.id;
    opt2.innerText = `${p.name}${codePart} [Stock: ${p.stock_actuel} ${p.unite_stock}]`;
    if (elLoss) elLoss.appendChild(opt2);

    const opt3 = document.createElement('option');
    opt3.value = p.id;
    opt3.innerText = `${p.name}${codePart} — Actuel: ${p.stock_actuel} ${p.unite_stock}`;
    if (elEntry) elEntry.appendChild(opt3);
  });
}

function addOrderItem() {
  const pId = document.getElementById('orderProductSelect').value;
  const qty = parseFloat(document.getElementById('orderQtyInput').value) || 1;
  const prod = productsList.find(p => p.id === pId);
  if (!prod) return;

  const existing = modalOrderItems.find(it => it.product_id === pId);
  if (existing) {
    existing.quantite += qty;
  } else {
    modalOrderItems.push({
      product_id: prod.id,
      code: prod.code,
      name: prod.name,
      format: prod.format || prod.epaisseur || "",
      unite_vente: prod.unite_vente,
      prix_unitaire_ht: prod.prix_vente_ht,
      prix_unitaire_ttc: prod.prix_vente_ttc,
      quantite: qty
    });
  }

  renderModalOrderItems();
}

function renderModalOrderItems() {
  const tbody = document.getElementById('tbodyOrderItems');
  tbody.innerHTML = '';

  let total = 0;
  modalOrderItems.forEach((it, idx) => {
    const lineTotal = it.prix_unitaire_ttc * it.quantite;
    total += lineTotal;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong>${escapeDialogHtml(it.name)}</strong>${renderProductRefBadge(getProductRefCode(it))}</td>
      <td>${it.quantite} ${it.unite_vente}</td>
      <td>${Number(it.prix_unitaire_ttc).toLocaleString()} F</td>
      <td><strong>${Number(lineTotal).toLocaleString()} F</strong></td>
      <td><button class="btn btn-sm btn-danger" onclick="modalOrderItems.splice(${idx}, 1); renderModalOrderItems();"><i class="fa-solid fa-trash"></i></button></td>
    `;
    tbody.appendChild(tr);
  });

  document.getElementById('orderTotalDisplay').innerText = Number(total).toLocaleString() + " FCFA";
  updateOrderBalance();
}

function updateOrderBalance() {
  let subtotal = 0;
  modalOrderItems.forEach(it => { subtotal += (it.prix_unitaire_ttc * it.quantite); });
  const discount = parseFloat(document.getElementById('orderDiscountInput').value) || 0;
  const netTotal = Math.max(0, subtotal - discount);
  const acompte = parseFloat(document.getElementById('orderAcompteInput').value) || 0;
  const balance = Math.max(0, netTotal - acompte);

  document.getElementById('orderTotalDisplay').innerText = Number(netTotal).toLocaleString() + " FCFA";
  document.getElementById('orderBalanceDisplay').innerText = Number(balance).toLocaleString() + " FCFA";
}

async function submitNewOrder() {
  if (modalOrderItems.length === 0) {
    showAppToast("Panier Vide", "Veuillez ajouter au moins un article à la commande.", "warning");
    return;
  }

  const clientId = document.getElementById('orderClientSelect').value;
  const clientObj = clientsList.find(c => c.id === clientId) || { name: "Client Particulier" };
  const type = document.querySelector('input[name="orderTypeRadio"]:checked')?.value || 'COMMANDE_APPRO_FOURNISSEUR';
  const supplierId = document.getElementById('orderSupplierSelect').value;
  const suppObj = suppliersList.find(s => s.id === supplierId) || { name: "Fournisseur Partenaire" };
  const delai = document.getElementById('orderDelaiInput').value;
  const discount = parseFloat(document.getElementById('orderDiscountInput').value) || 0;
  const acompte = parseFloat(document.getElementById('orderAcompteInput').value) || 0;
  const mode = document.getElementById('orderAcompteModeSelect').value;

  if (acompte <= 0) {
    showAppToast("Acompte Obligatoire", "Veuillez saisir le montant de l'acompte initial versé par le client.", "error");
    document.getElementById('orderAcompteInput').focus();
    return;
  }

  let totalGross = 0;
  modalOrderItems.forEach(it => { totalGross += (it.prix_vente_ttc || it.prix_unitaire_ttc) * it.quantite; });
  const netTotal = Math.max(0, totalGross - discount);
  const soldeRestant = Math.max(0, netTotal - acompte);

  const typeLabel = type === 'PLAN_EPARGNE_MENSUALITES'
    ? "Plan d'Épargne Mensualités"
    : "Approvisionnement Fournisseur";

  // Étape 1 : Confirmation avec récapitulatif
  showTransactionConfirmModal({
    title: "Confirmation d'Acompte / Nouvelle Commande",
    opBadge: typeLabel,
    amount: acompte,
    details: [
      { label: "Type d'opération", value: `<strong>${typeLabel}</strong>` },
      { label: "Client", value: `<strong>${clientObj.name}</strong> (${clientObj.phone || '-'})` },
      { label: "Nombre d'articles", value: `${modalOrderItems.length} référence(s)` },
      { label: "Fournisseur sollicité", value: suppObj.name },
      { label: "Total TTC Commande", value: `<strong>${netTotal.toLocaleString()} FCFA</strong>` },
      { label: "Canal Acompte", value: `<span class="status-pill blue">${mode.toUpperCase()}</span>` },
      { 
        label: "Solde restant dû après acompte", 
        value: soldeRestant === 0 ? "🎉 0 FCFA (Entièrement Réglé)" : `${soldeRestant.toLocaleString()} FCFA`, 
        fullWidth: true,
        highlight: soldeRestant === 0 ? 'green' : 'red' 
      }
    ],
    onConfirm: async () => {
      const payload = {
        client: clientObj,
        type_commande: type,
        items: modalOrderItems,
        remise_globale_fcfa: discount,
        motif_remise: discount > 0 ? "Déduction temporaire sur commande" : "",
        acompte_verse: acompte,
        acompte_mode: mode,
        supplier_id: supplierId,
        delai_jours: delai,
        observations: type === 'PLAN_EPARGNE_MENSUALITES' ? "Plan d'épargne mensualités (retrait à solde nul)" : "Commande réapprovisionnement fournisseur"
      };

      const res = await api('/api/orders', 'POST', payload);
      if (res.success && res.order) {
        closeNewOrderModal();
        await loadCustomerOrders();
        await loadDailyCash();

        // Toast in-app
        showAppToast(
          "Commande Enregistrée",
          `Commande ${res.order.order_number} créée. Acompte de ${acompte.toLocaleString()} FCFA validé.`,
          "success",
          5000
        );

        // Compte à rebours 3s avant impression du reçu / carnet d'épargne
        showReceiptCountdownModal({
          title: "✅ Acompte Enregistré avec Succès !",
          message: `
            Commande <strong>${res.order.order_number}</strong> enregistrée pour <strong>${clientObj.name}</strong>.<br>
            Acompte initial : <strong>${acompte.toLocaleString()} FCFA</strong> (${mode.toUpperCase()}) • Reste à payer : <strong style="color:#dc2626;">${res.order.solde_restant.toLocaleString()} FCFA</strong>.
          `,
          onPrint: () => {
            viewPrintReceipt('order_deposit', res.order);
          }
        });
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement de la commande.", "error");
      }
    }
  });
}

// Modal Enregistrer Mensualité / Avance Client
function openInstallmentModal(orderId) {
  const order = customerOrdersList.find(o => o.id === orderId);
  if (!order) return;

  activeOrderForInstallment = order;
  document.getElementById('instOrderNumber').innerText = `Commande ${order.order_number}`;
  document.getElementById('instClientName').innerText = `Client : ${order.client.name} • Tél: ${order.client.phone || '-'}`;
  document.getElementById('instTotalOrder').innerText = Number(order.total_ttc).toLocaleString() + " F";
  document.getElementById('instCumulPaid').innerText = Number(order.cumul_versements || order.acompte_verse).toLocaleString() + " F";
  document.getElementById('instBalanceRemaining').innerText = Number(order.solde_restant).toLocaleString() + " F";

  document.getElementById('instAmountInput').value = '';
  document.getElementById('instRefInput').value = '';
  document.getElementById('instPhoneInput').value = order.client.phone || '';
  document.getElementById('modalAddInstallment').style.display = 'flex';
}
function closeInstallmentModal() {
  document.getElementById('modalAddInstallment').style.display = 'none';
  activeOrderForInstallment = null;
}

async function submitInstallmentPayment() {
  if (!activeOrderForInstallment) return;

  const amount = parseFloat(document.getElementById('instAmountInput').value) || 0;
  const mode = document.getElementById('instModeSelect').value;
  const ref = document.getElementById('instRefInput').value.trim();
  const phone = document.getElementById('instPhoneInput').value.trim();
  const notes = document.getElementById('instNotesInput').value.trim();

  if (amount <= 0) {
    showAppToast("Montant Invalide", "Veuillez renseigner un montant de versement supérieur à 0 FCFA.", "error");
    document.getElementById('instAmountInput').focus();
    return;
  }

  const order = activeOrderForInstallment;
  if (amount > order.solde_restant) {
    showAppToast("Dépassement du solde", `Le montant saisi (${amount.toLocaleString()} FCFA) dépasse le solde restant dû (${order.solde_restant.toLocaleString()} FCFA).`, "warning");
    return;
  }

  const nouveauSolde = Math.max(0, order.solde_restant - amount);
  const trancheNum = (order.versements ? order.versements.length : 0) + 1;
  const isSolded = (nouveauSolde === 0);

  // Étape 1 : Confirmation avec petit récapitulatif
  showTransactionConfirmModal({
    title: "Confirmation du Paiement de Mensualité",
    opBadge: order.type_commande === 'PLAN_EPARGNE_MENSUALITES' ? "Plan d'Épargne Mensualités" : "Acompte Commande Fournisseur",
    amount: amount,
    details: [
      { label: "N° Commande", value: `<strong>${order.order_number}</strong>` },
      { label: "Client", value: `<strong>${order.client.name}</strong> (${order.client.phone || '-'})` },
      { label: "Tranche versée", value: `Tranche N°${trancheNum}` },
      { label: "Canal de règlement", value: `<span class="status-pill blue">${mode.toUpperCase()}</span> ${ref ? '(' + ref + ')' : ''}` },
      { label: "Cumul déjà versé", value: `${Number(order.cumul_versements || order.acompte_verse || 0).toLocaleString()} FCFA` },
      { 
        label: "Nouveau solde restant après paiement", 
        value: isSolded ? "🎉 0 FCFA (COMMANDE INTÉGRALEMENT SOLDÉE)" : `${nouveauSolde.toLocaleString()} FCFA`, 
        fullWidth: true,
        highlight: isSolded ? 'green' : 'red' 
      },
      ...(notes ? [{ label: "Notes / Justification", value: notes, fullWidth: true }] : [])
    ],
    onConfirm: async () => {
      const payload = {
        montant: amount,
        mode: mode,
        ref: ref,
        phone: phone,
        observations: notes
      };

      const res = await api(`/api/orders/${order.id}/add-installment`, 'POST', payload);
      if (res.success && res.order) {
        closeInstallmentModal();
        await loadCustomerOrders();
        await loadDailyCash();

        // Étape 2 : Toast in-app sur l'application (pas dans l'onglet du navigateur)
        showAppToast(
          isSolded ? "Commande Soldée !" : "Mensualité Enregistrée",
          `Versement de ${amount.toLocaleString()} FCFA enregistré pour ${order.client.name}.`,
          "success",
          5000
        );

        // Étape 3 : Délai de 3 secondes avant génération et impression du reçu officiel
        showReceiptCountdownModal({
          title: isSolded ? "🎉 Commande Intégralement Soldée !" : "✅ Versement Enregistré avec Succès !",
          message: `
            Le versement de <strong>${amount.toLocaleString()} FCFA</strong> a bien été comptabilisé en caisse.<br>
            Client : <strong>${order.client.name}</strong> • Reste à payer : <strong style="color:${isSolded ? '#059669' : '#dc2626'};">${res.order.solde_restant.toLocaleString()} FCFA</strong>.
          `,
          onPrint: () => {
            viewPrintReceipt('order_deposit', res.order);
          }
        });
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement de la mensualité.", "error");
      }
    }
  });
}

// Modal Réception Fournisseur
function openReceiveModal(orderId) {
  const order = customerOrdersList.find(o => o.id === orderId);
  if (!order) return;

  activeOrderForAction = order;
  document.getElementById('receiveOrderTitle').innerText = `Commande ${order.order_number} (${order.client.name})`;
  document.getElementById('receiveOrderSubtitle').innerText = `Fournisseur : ${order.supplier.name} • Total : ${order.total_ttc.toLocaleString()} FCFA`;
  document.getElementById('receiveSupplierBlInput').value = '';
  document.getElementById('receiveObservationsInput').value = '';
  document.getElementById('modalReceiveSupplier').style.display = 'flex';
}
function closeReceiveModal() {
  document.getElementById('modalReceiveSupplier').style.display = 'none';
  activeOrderForAction = null;
}

async function submitSupplierReception() {
  if (!activeOrderForAction) return;

  const bl = document.getElementById('receiveSupplierBlInput').value;
  const obs = document.getElementById('receiveObservationsInput').value;

  const res = await api(`/api/orders/${activeOrderForAction.id}/receive-supplier`, 'POST', {
    bl_fournisseur_ref: bl,
    observations: obs
  });

  if (res.success) {
    showAppToast("Réception effectuée", "La marchandise a été ajoutée à l'inventaire boutique. La commande est prête à être livrée au client.", "success", 5000);
    closeReceiveModal();
    loadCustomerOrders();
    loadStockInventory();
  } else {
    showAppToast("Erreur de réception", res.message || "Erreur lors de la réception fournisseur.", "error", 4500);
  }
}

// Modal Livraison Client
function openDeliverModal(orderId) {
  const order = customerOrdersList.find(o => o.id === orderId);
  if (!order) return;

  activeOrderForAction = order;
  document.getElementById('deliverOrderTitle').innerText = `Commande ${order.order_number}`;
  document.getElementById('deliverClientName').innerText = `Client : ${order.client.name} • Tél: ${order.client.phone || '-'}`;
  document.getElementById('deliverBalanceDue').innerText = Number(order.solde_restant).toLocaleString() + " FCFA";
  document.getElementById('deliverRefInput').value = '';
  document.getElementById('deliverCarrierInput').value = order.client.name;
  document.getElementById('modalDeliverClient').style.display = 'flex';
}
function closeDeliverModal() {
  document.getElementById('modalDeliverClient').style.display = 'none';
  activeOrderForAction = null;
}

async function submitClientDelivery() {
  if (!activeOrderForAction) return;

  const order = activeOrderForAction;
  const mode = document.getElementById('deliverPayModeSelect').value;
  const ref = document.getElementById('deliverRefInput').value;
  const carrier = document.getElementById('deliverCarrierInput').value;
  const soldeRestant = order.solde_restant || 0;

  showTransactionConfirmModal({
    title: "Confirmation Livraison & Règlement du Solde",
    opBadge: "Enlèvement Marchandise",
    amount: soldeRestant,
    details: [
      { label: "N° Commande", value: `<strong>${order.order_number}</strong>` },
      { label: "Client Destinataire", value: `<strong>${order.client.name}</strong>` },
      { label: "Réceptionnaire / Transporteur", value: carrier || order.client.name },
      { label: "Mode de règlement du solde", value: `<span class="status-pill blue">${mode.toUpperCase()}</span> ${ref ? '(' + ref + ')' : ''}` },
      { label: "Reste à payer encaissé", value: `<strong>${soldeRestant.toLocaleString()} FCFA</strong>`, highlight: 'green' },
      { label: "Action Stock", value: "Sortie définitive des articles du stock boutique", fullWidth: true }
    ],
    onConfirm: async () => {
      const res = await api(`/api/orders/${order.id}/deliver-client`, 'POST', {
        mode_reglement_solde: mode,
        solde_ref: ref,
        montant_solde_recu: soldeRestant,
        solde_regle_complet: true,
        observations: `Remis à ${carrier}`
      });

      if (res.success) {
        closeDeliverModal();
        await loadCustomerOrders();
        await loadStockInventory();
        await loadDailyCash();

        showAppToast(
          "Livraison Effectuée",
          `Facture ${res.invoiceNumber} générée. Stock déduit et solde de ${soldeRestant.toLocaleString()} FCFA encaissé.`,
          "success",
          5000
        );

        showReceiptCountdownModal({
          title: "📦 Commande Livrée & Soldée !",
          message: `
            Facture Finale : <strong>${res.invoiceNumber}</strong><br>
            Bon de Sortie : <strong>${res.exitNumber}</strong><br>
            Marchandise remise à <strong>${carrier || order.client.name}</strong>.
          `,
          onPrint: () => {
            viewPrintReceipt('final_invoice', order.id);
          }
        });
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de la livraison", "error");
      }
    }
  });
}

// ====================================================================
// 4. ÉCRAN 3 : STOCK, RÉCEPTIONS & CRÉATION ARTICLES (FORMULAIRES MODAUX)
// ====================================================================
async function loadStockInventory() {
  const res = await api('/api/products');
  if (res.success && res.products) {
    productsList = res.products;
    const badge = document.getElementById('stockCountBadge');
    if (badge) badge.innerText = `${productsList.length} articles référencés`;

    populateCategorySelects();
    applyStockOriginFilter();
    populateProductSelects();
    checkStockAlerts();
  }
}

async function loadStockMovements() {
  const res = await api('/api/stock/movements');
  if (res.success && res.movements) {
    stockMovementsList = res.movements;
    movementsTableCtrl.setData(stockMovementsList);
  }
}

async function loadSalesHistory() {
  const res = await api('/api/sales');
  if (res.success && res.sales) {
    completedSalesList = res.sales;
    salesTableCtrl.setData(completedSalesList);
  }
}

// FORMULAIRE MODAL D'ENTRÉE DE STOCK (Réception — Cartons/Pièces & Prix au m²/carton)
let entryQtyUnit = 'carton';
let entryPriceUnit = 'm2';

function openStockEntryModal() {
  entryQtyUnit = 'carton';
  entryPriceUnit = 'm2';
  document.getElementById('entryQuantityInput').value = '';
  document.getElementById('entryBlNumberInput').value = '';
  document.getElementById('entryObservationsInput').value = '';
  autoFillEntryPrice();
  document.getElementById('modalStockEntry').style.display = 'flex';
}

function openStockEntryForProduct(productId) {
  openStockEntryModal();
  document.getElementById('entryProductSelect').value = productId;
  autoFillEntryPrice();
}

function closeStockEntryModal() {
  document.getElementById('modalStockEntry').style.display = 'none';
}

function syncEntryToggleButtons() {
  document.querySelectorAll('#entryQtyUnitToggle .umt-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-val') === entryQtyUnit);
  });
  document.querySelectorAll('#entryPriceUnitToggle .umt-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-val') === entryPriceUnit);
  });
}

function setEntryQtyUnit(unit) {
  entryQtyUnit = unit === 'piece' ? 'piece' : 'carton';
  syncEntryToggleButtons();
  updatePumpPreview();
}

function setEntryPriceUnit(unit) {
  const nextUnit = unit === 'carton' ? 'carton' : 'm2';
  if (nextUnit !== entryPriceUnit) {
    const pId = document.getElementById('entryProductSelect')?.value;
    const prod = productsList.find(p => p.id === pId);
    const m2Factor = prod ? getProductM2PerCartonClient(prod) : 1;
    const priceInput = document.getElementById('entryPriceInput');
    const curVal = parseFloat(priceInput?.value) || 0;
    if (priceInput && curVal > 0 && m2Factor > 0) {
      priceInput.value = nextUnit === 'carton'
        ? Math.round(curVal * m2Factor)
        : Math.round(curVal / m2Factor);
    }
    entryPriceUnit = nextUnit;
  }
  syncEntryToggleButtons();
  updatePumpPreview();
}

function autoFillEntryPrice() {
  const pId = document.getElementById('entryProductSelect').value;
  const prod = productsList.find(p => p.id === pId);
  entryQtyUnit = 'carton';
  entryPriceUnit = 'm2';
  syncEntryToggleButtons();

  if (prod) {
    document.getElementById('entryPriceInput').value = prod.dernier_prix_achat || prod.prix_achat_ht || '';
    const depotSel = document.getElementById('entryDepotSelect');
    if (depotSel) {
      const resolvedDepot = (prod.depot_id && prod.depot_id !== 'DEP-BONABERI' && prod.depot_id !== 'DEP-NDOKOTI')
        ? prod.depot_id
        : getDefaultPhysicalSite();
      if ([...depotSel.options].some(o => o.value === resolvedDepot)) {
        depotSel.value = resolvedDepot;
      } else if (depotSel.options.length > 0) {
        depotSel.selectedIndex = 0;
      }
    }
    updatePumpPreview();
  }
}

function updatePumpPreview() {
  const pId = document.getElementById('entryProductSelect')?.value;
  const prod = productsList.find(p => p.id === pId);
  const box = document.getElementById('boxPumpPreview');
  if (!prod) return;

  const isTile = isTileProductClient(prod);
  const m2Factor = getProductM2PerCartonClient(prod);
  const pcsPerCtn = isTile ? (Number(prod.pieces_par_carton) || 0) : 0;

  const specHint = document.getElementById('entryTileSpecHint');
  const qtyToggle = document.getElementById('entryQtyUnitToggle');
  const priceToggle = document.getElementById('entryPriceUnitToggle');
  const qtyLabel = document.getElementById('entryQtyLabel');
  const priceLabel = document.getElementById('entryPriceLabel');
  const qtyConvEl = document.getElementById('entryQtyConvHint');
  const priceConvEl = document.getElementById('entryPriceConvHint');

  if (specHint) {
    if (isTile) {
      specHint.style.display = 'block';
      specHint.innerHTML = `<strong>Carreau :</strong> 1 carton = <strong>${formatM2Value(m2Factor)} m²</strong>${pcsPerCtn > 1 ? ` • <strong>${pcsPerCtn} pièces/carton</strong>` : ''} • Stock actuel : <strong>${formatProductStockQty(prod.stock_actuel || 0, prod)}</strong>`;
    } else {
      specHint.style.display = 'none';
    }
  }
  if (qtyToggle) qtyToggle.style.display = (isTile && pcsPerCtn > 1) ? 'inline-flex' : 'none';
  if (priceToggle) priceToggle.style.display = isTile ? 'inline-flex' : 'none';
  if (!isTile || pcsPerCtn <= 1) entryQtyUnit = 'carton';
  if (!isTile) entryPriceUnit = 'm2';
  syncEntryToggleButtons();

  if (qtyLabel) {
    qtyLabel.innerText = isTile
      ? (entryQtyUnit === 'piece' ? 'Quantité reçue (pièces) :' : 'Quantité reçue (cartons) :')
      : `Quantité reçue (${prod.unite_stock || 'unités'}) :`;
  }
  if (priceLabel) {
    priceLabel.innerText = isTile
      ? (entryPriceUnit === 'carton' ? 'Prix d\'Achat HT (FCFA / carton) :' : 'Prix d\'Achat HT (FCFA / m²) :')
      : `Prix d'Achat Unitaire HT (FCFA) :`;
  }

  const oldStock = Number(prod.stock_actuel) || 0;
  const oldPrice = Number(prod.prix_achat_ht) || 0;
  const rawQty = Number(document.getElementById('entryQuantityInput')?.value) || 0;
  const rawPrice = Number(document.getElementById('entryPriceInput')?.value) || 0;

  const isPieceQty = isTile && entryQtyUnit === 'piece' && pcsPerCtn > 1;
  const qtyCartons = isPieceQty
    ? Math.round((rawQty / pcsPerCtn) * 10000) / 10000
    : Math.round(rawQty * 10000) / 10000;
  const pricePerM2 = (isTile && entryPriceUnit === 'carton' && m2Factor > 0)
    ? Math.round(rawPrice / m2Factor)
    : Math.round(rawPrice);
  const lotSurfaceM2 = isTile ? Math.round(qtyCartons * m2Factor * 100) / 100 : 0;
  const lotTotalCost = Math.round(qtyCartons * (isTile ? m2Factor : 1) * pricePerM2);

  if (qtyConvEl) {
    if (isTile && rawQty > 0) {
      if (isPieceQty) {
        qtyConvEl.innerHTML = `= <strong>${formatM2Value(qtyCartons)} carton</strong> (${formatM2Value(lotSurfaceM2)} m² • ${pcsPerCtn} pcs/ctn)`;
      } else {
        qtyConvEl.innerHTML = `= <strong>${formatM2Value(lotSurfaceM2)} m²</strong>${pcsPerCtn > 1 ? ` (${Math.round(rawQty * pcsPerCtn)} pièces)` : ''}`;
      }
    } else {
      qtyConvEl.innerHTML = '';
    }
  }

  if (priceConvEl) {
    if (isTile && rawPrice > 0) {
      if (entryPriceUnit === 'carton') {
        priceConvEl.innerHTML = `→ Converti auto en <strong>${pricePerM2.toLocaleString()} FCFA / m²</strong> pour le PUMP`;
      } else {
        const ctnP = Math.round(pricePerM2 * m2Factor);
        const pceP = pcsPerCtn > 1 ? Math.round(ctnP / pcsPerCtn) : 0;
        priceConvEl.innerHTML = `≈ <strong>${ctnP.toLocaleString()} F / carton</strong>${pceP > 0 ? ` • ${pceP.toLocaleString()} F / pièce` : ''}`;
      }
    } else {
      priceConvEl.innerHTML = '';
    }
  }

  if (!box) return;
  if (rawQty <= 0 && rawPrice <= 0) {
    box.style.display = 'none';
    return;
  }

  box.style.display = 'block';
  const unitSuffix = isTile ? ' F/m²' : ' F';
  const oldM2Hint = (isTile && oldStock > 0) ? ` (${formatM2Value(oldStock * m2Factor)} m²)` : '';
  const newM2Hint = (isTile && qtyCartons > 0) ? ` (${formatM2Value(lotSurfaceM2)} m²)` : '';
  document.getElementById('pumpOldStock').innerText = `${formatProductStockQty(oldStock, prod, true)}${oldM2Hint}`;
  document.getElementById('pumpOldPrice').innerText = `${oldPrice.toLocaleString()}${unitSuffix}`;
  document.getElementById('pumpNewQty').innerText = `${formatProductStockQty(qtyCartons, prod, true)}${newM2Hint}`;
  document.getElementById('pumpNewPrice').innerText = `${pricePerM2.toLocaleString()}${unitSuffix}`;

  const lotTotalEl = document.getElementById('pumpLotTotal');
  if (lotTotalEl) {
    lotTotalEl.innerText = lotTotalCost > 0 ? `Coût total du lot : ${lotTotalCost.toLocaleString()} FCFA` : '';
  }

  const totalStock = oldStock + qtyCartons;
  let newPump = oldPrice;
  if (totalStock > 0 && pricePerM2 > 0) {
    newPump = Math.round(((Math.max(0, oldStock) * oldPrice) + (qtyCartons * pricePerM2)) / totalStock);
  } else if (pricePerM2 > 0) {
    newPump = pricePerM2;
  }

  const elResult = document.getElementById('pumpResult');
  if (elResult) {
    elResult.innerText = `${newPump.toLocaleString()} ${isTile ? 'FCFA/m²' : 'FCFA'}`;
    if (newPump > oldPrice && oldStock > 0) {
      elResult.title = `Hausse du coût moyen : +${(newPump - oldPrice).toLocaleString()} ${isTile ? 'FCFA/m²' : 'FCFA'}`;
    } else if (newPump < oldPrice && oldStock > 0) {
      elResult.title = `Baisse du coût moyen : ${(newPump - oldPrice).toLocaleString()} ${isTile ? 'FCFA/m²' : 'FCFA'}`;
    }
  }
  const elEquiv = document.getElementById('pumpResultEquiv');
  if (elEquiv) {
    elEquiv.innerText = (isTile && newPump > 0) ? `soit ${Math.round(newPump * m2Factor).toLocaleString()} F / carton` : '';
  }
}

async function submitStockEntryForm() {
  const pId = document.getElementById('entryProductSelect').value;
  const qty = parseFloat(document.getElementById('entryQuantityInput').value) || 0;
  const price = parseFloat(document.getElementById('entryPriceInput').value) || 0;
  const supplierId = document.getElementById('entrySupplierSelect').value;
  const blNumber = document.getElementById('entryBlNumberInput').value.trim();
  const depotId = (document.getElementById('entryDepotSelect')?.value || '').trim() || getDefaultPhysicalSite();
  const obs = document.getElementById('entryObservationsInput').value.trim();

  if (!pId || qty <= 0) {
    showAppToast("Quantité Requise", "Veuillez sélectionner un article et renseigner une quantité positive.", "warning");
    return;
  }

  const prod = productsList.find(p => p.id === pId);
  const isTile = prod && isTileProductClient(prod);
  const payload = {
    product_id: pId,
    quantite: qty,
    quantite_unite: isTile ? entryQtyUnit : 'carton',
    prix_achat_ht: price,
    prix_unite: isTile ? entryPriceUnit : 'unite',
    supplier_id: supplierId,
    num_bl_fournisseur: blNumber,
    depot_id: depotId,
    observations: obs
  };

  const res = await api('/api/stock/entry', 'POST', payload);
  if (res.success && res.product) {
    closeStockEntryModal();
    await loadStockInventory();
    await loadStockMovements();
    await loadPosCatalog();

    const pSuffix = res.is_tile_m2 ? 'FCFA/m²' : 'FCFA';
    const qtyTxt = (isTile && entryQtyUnit === 'piece') ? `${qty} pièce(s)` : `${qty} ${res.product.unite_stock || ''}`;
    showAppToast(
      "Réception Marchandise Enregistrée",
      `+${qtyTxt} reçus pour ${res.product.name}.\nNouveau PUMP : ${Number(res.new_pump || res.product.prix_achat_ht).toLocaleString()} ${pSuffix}.`,
      "success",
      5000
    );
  } else {
    showAppToast("Erreur", res.message || "Erreur lors de l'entrée en stock.", "error");
  }
}

let editingProductId = null;
let prodAutoCodePrefix = '';
let prodCodeManuallyEdited = false;
let prodBarcodeManuallyEdited = false;

function buildProductAutoPrefix(name, format) {
  const cleanLetters = String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase();
  if (cleanLetters.length < 2) return '';
  const namePart = cleanLetters.slice(0, 2);

  const rawFmt = String(format || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  let fmtPart = '';

  if (rawFmt) {
    // 1. Dimensions NNxNN (ex: 20x20 -> 22, 30x30cm -> 33, 40x40 -> 44, 60x60 -> 66, 30x60 -> 36)
    const dimMatch = rawFmt.match(/(\d+)\s*[X×\*]\s*(\d+)/);
    if (dimMatch) {
      const a = dimMatch[1];
      const b = dimMatch[2];
      if (a.length >= 2 && b.length >= 2 && a.endsWith('0') && b.endsWith('0')) {
        fmtPart = a.slice(0, -1) + b.slice(0, -1);
      } else if (a === b) {
        fmtPart = a;
      } else {
        fmtPart = (a + b).slice(0, 4);
      }
    } else {
      // 2. Épaisseur type 45/100 ou 35/100
      const gaugeMatch = rawFmt.match(/(\d+)\s*\/\s*100/);
      if (gaugeMatch) {
        fmtPart = gaugeMatch[1];
      } else {
        // 3. Valeur numérique + unité éventuelle (ex: 25kg -> 25K, 3m -> 3M, 70mm -> 70)
        const numMatch = rawFmt.match(/(\d+(?:[.,]\d+)?)\s*(KG|MM|CM|M|L|G)?/);
        if (numMatch) {
          const num = numMatch[1].replace(/[.,]0+$/, '').replace(/[.,]/g, '');
          const unit = numMatch[2] || '';
          const unitLetter = (unit === 'KG' || unit === 'L' || unit === 'M') ? unit.charAt(0) : '';
          fmtPart = (num + unitLetter).slice(0, 4);
        } else {
          // 4. Format purement textuel (ex: Grand -> GR, Petit -> PE)
          const txt = rawFmt.replace(/[^A-Z0-9]/g, '');
          fmtPart = txt.slice(0, 2);
        }
      }
    }
  }

  return `${namePart}${fmtPart}-`;
}

function syncProdDraftAutoState() {
  const codeVal = (document.getElementById('prodCodeInput')?.value || '').trim();
  const bcVal = (document.getElementById('prodBarcodeInput')?.value || '').trim();
  const nameVal = document.getElementById('prodNameInput')?.value || '';
  const fmtVal = document.getElementById('prodFormatInput')?.value || '';
  prodAutoCodePrefix = buildProductAutoPrefix(nameVal, fmtVal);
  prodCodeManuallyEdited = Boolean(codeVal && codeVal.toUpperCase() !== prodAutoCodePrefix);
  prodBarcodeManuallyEdited = Boolean(bcVal && bcVal.toUpperCase() !== codeVal.toUpperCase());
}

function onProductIdentityFieldInput() {
  if (editingProductId) {
    checkProductDuplicateLive();
    return;
  }
  const nameEl = document.getElementById('prodNameInput');
  const fmtEl = document.getElementById('prodFormatInput');
  const codeEl = document.getElementById('prodCodeInput');
  const bcEl = document.getElementById('prodBarcodeInput');
  if (!codeEl) return;

  const newPrefix = buildProductAutoPrefix(nameEl ? nameEl.value : '', fmtEl ? fmtEl.value : '');
  const curCode = codeEl.value || '';
  const curUpper = curCode.toUpperCase();

  if (!prodCodeManuallyEdited || !curCode.trim()) {
    codeEl.value = newPrefix;
    prodCodeManuallyEdited = false;
  } else if (prodAutoCodePrefix && curUpper.startsWith(prodAutoCodePrefix)) {
    const suffix = curCode.slice(prodAutoCodePrefix.length);
    codeEl.value = newPrefix + suffix;
  }
  prodAutoCodePrefix = newPrefix;

  if (bcEl && !bcEl.readOnly && !prodBarcodeManuallyEdited) {
    bcEl.value = codeEl.value;
    if (typeof updateProductBarcodePreview === 'function') updateProductBarcodePreview();
  }
  checkProductDuplicateLive();
}

function onProductCodeManualInput() {
  const codeEl = document.getElementById('prodCodeInput');
  const bcEl = document.getElementById('prodBarcodeInput');
  if (!codeEl) return;

  const val = codeEl.value || '';
  if (!editingProductId) {
    if (!val.trim()) {
      prodCodeManuallyEdited = false;
    } else if (val.toUpperCase() !== prodAutoCodePrefix) {
      prodCodeManuallyEdited = true;
    }
    if (bcEl && !bcEl.readOnly && !prodBarcodeManuallyEdited) {
      bcEl.value = val;
      if (typeof updateProductBarcodePreview === 'function') updateProductBarcodePreview();
    }
  }
  checkProductDuplicateLive();
}

function onProductBarcodeManualInput() {
  const codeEl = document.getElementById('prodCodeInput');
  const bcEl = document.getElementById('prodBarcodeInput');
  if (!editingProductId && bcEl) {
    const bcVal = (bcEl.value || '').trim();
    const codeVal = (codeEl ? codeEl.value : '').trim();
    if (!bcVal) {
      prodBarcodeManuallyEdited = false;
    } else if (bcVal.toUpperCase() !== codeVal.toUpperCase()) {
      prodBarcodeManuallyEdited = true;
    }
  }
  if (typeof updateProductBarcodePreview === 'function') updateProductBarcodePreview();
  checkProductDuplicateLive();
}

function onProductBarcodeRegenerated() {
  prodBarcodeManuallyEdited = false;
}

function findClientDuplicateProduct(code, barcode, excludeId = null) {
  const list = Array.isArray(productsList) ? productsList : [];
  const normCode = String(code || '').trim().toUpperCase();
  const normBc = String(barcode || '').trim().toUpperCase();
  const codeMatch = normCode
    ? list.find(p => p.id !== excludeId && String(p.code || '').trim().toUpperCase() === normCode)
    : null;
  const barcodeMatch = normBc
    ? list.find(p => p.id !== excludeId && String(p.barcode || '').trim().toUpperCase() === normBc)
    : null;
  if (!codeMatch && !barcodeMatch) return null;
  return { codeMatch, barcodeMatch, normCode, normBc };
}

function openExistingDuplicateProduct(prodId) {
  if (!prodId) return;
  closeNewProductModal();
  if (typeof openProductDetailPage === 'function') {
    openProductDetailPage(prodId);
  } else {
    openNewProductModal(prodId);
  }
}

function renderProductDuplicateAlert(conflict) {
  const box = document.getElementById('prodDuplicateAlertBox');
  const codeEl = document.getElementById('prodCodeInput');
  const bcEl = document.getElementById('prodBarcodeInput');
  const submitBtn = document.getElementById('btnSubmitNewProduct');

  if (!conflict) {
    if (box) { box.style.display = 'none'; box.innerHTML = ''; }
    if (codeEl) codeEl.classList.remove('prod-input-conflict');
    if (bcEl) bcEl.classList.remove('prod-input-conflict');
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.title = '';
    }
    return;
  }

  const { codeMatch, barcodeMatch } = conflict;
  if (codeEl) codeEl.classList.toggle('prod-input-conflict', Boolean(codeMatch));
  if (bcEl) bcEl.classList.toggle('prod-input-conflict', Boolean(barcodeMatch));

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.title = 'Enregistrement bloqué : cet article existe déjà (référence ou code-barres en doublon).';
  }

  if (!box) return;
  const items = [];
  if (codeMatch && barcodeMatch && codeMatch.id === barcodeMatch.id) {
    items.push({ product: codeMatch, reason: 'Référence interne & Code-barres identiques' });
  } else {
    if (codeMatch) items.push({ product: codeMatch, reason: 'Code / Référence interne déjà utilisé' });
    if (barcodeMatch) items.push({ product: barcodeMatch, reason: 'Code-barres déjà utilisé' });
  }

  const cardsHtml = items.map(({ product: p, reason }) => {
    const catName = (typeof getCategoryName === 'function') ? getCategoryName(p.category_id) : (p.category_id || '—');
    const fmt = p.format || p.epaisseur || '—';
    const stock = Number(p.stock_actuel) || 0;
    const unit = p.unite_stock || '';
    const detailPrice = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
    const grosPrice = Number(p.prix_vente_gros_ttc) || 0;
    return `
      <div class="prod-duplicate-card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
          <div>
            <span class="status-pill red" style="font-size:10.5px; margin-right:6px;">${escapeDialogHtml(reason)}</span>
            <strong style="color:#0f172a; font-size:13px;">${escapeDialogHtml(p.name || 'Sans nom')}</strong>
          </div>
          ${p.id ? `<button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 8px; font-size:11px;" onclick="openExistingDuplicateProduct('${escapeDialogHtml(p.id)}')">
            <i class="fa-solid fa-up-right-from-square"></i> Voir la fiche existante
          </button>` : ''}
        </div>
        <div class="prod-duplicate-meta">
          <span>Réf. : <strong>${escapeDialogHtml(p.code || '—')}</strong></span>
          <span>Code-barres : <strong>${escapeDialogHtml(p.barcode || '—')}</strong></span>
          <span>Catégorie : <strong>${escapeDialogHtml(catName)}</strong></span>
          <span>Format : <strong>${escapeDialogHtml(fmt)}</strong></span>
          <span>Stock : <strong>${stock} ${escapeDialogHtml(unit)}</strong></span>
          <span>Prix Détail : <strong>${detailPrice > 0 ? detailPrice.toLocaleString() + ' FCFA' : '—'}</strong></span>
          ${grosPrice > 0 ? `<span>Prix Gros : <strong>${grosPrice.toLocaleString()} FCFA</strong></span>` : ''}
        </div>
      </div>
    `;
  }).join('');

  box.innerHTML = `
    <div class="prod-duplicate-alert-head">
      <div class="prod-duplicate-alert-title">
        <i class="fa-solid fa-triangle-exclamation"></i>
        Cet article existe déjà — Enregistrement bloqué
      </div>
      <span style="font-size:11.5px; color:#991b1b; font-weight:600;">Modifiez la référence / le code-barres ou ouvrez l'article existant.</span>
    </div>
    ${cardsHtml}
  `;
  box.style.display = 'block';
}

function checkProductDuplicateLive() {
  const code = document.getElementById('prodCodeInput')?.value || '';
  const barcode = document.getElementById('prodBarcodeInput')?.value || '';
  const conflict = findClientDuplicateProduct(code, barcode, editingProductId);
  renderProductDuplicateAlert(conflict);
  return conflict;
}

// FORMULAIRE MODAL DE CRÉATION ET MODIFICATION D'ARTICLE
function openNewProductModal(prodId = null) {
  editingProductId = prodId;
  const isEdit = !!prodId;
  const bcInput = document.getElementById('prodBarcodeInput');
  const lockBadge = document.getElementById('prodBarcodeLockBadge');
  const btnScan = document.getElementById('btnScanProdBarcode');
  const btnRegen = document.getElementById('btnRegenProdBarcode');
  const btnUnlock = document.getElementById('btnUnlockProdBarcode');
  const unlockFlag = document.getElementById('prodBarcodeUnlockedFlag');
  if (unlockFlag) unlockFlag.value = '0';

  if (isEdit) {
    const p = productsList.find(pr => pr.id === prodId);
    if (!p) return;
    prodAutoCodePrefix = '';
    prodCodeManuallyEdited = true;
    prodBarcodeManuallyEdited = true;
    document.getElementById('prodNameInput').value = p.name || '';
    document.getElementById('prodCodeInput').value = p.code || '';
    if (bcInput) {
      bcInput.value = p.barcode || p.code || '';
      bcInput.readOnly = true;
      bcInput.style.background = '#f1f5f9';
    }
    if (lockBadge) lockBadge.style.display = 'inline';
    if (btnScan) btnScan.style.display = 'none';
    if (btnRegen) btnRegen.style.display = 'none';
    if (btnUnlock) btnUnlock.style.display = isPartnerOrHigherUser() ? 'inline-flex' : 'none';

    document.getElementById('prodCategorySelect').value = p.category_id || 'cat_carreaux_sol';
    document.getElementById('prodUniteSelect').value = p.unite_stock || 'carton';
    document.getElementById('prodFormatInput').value = p.format || p.epaisseur || '';
    document.getElementById('prodSurfaceM2Input').value = p.surface_par_carton_m2 || 1.44;
    document.getElementById('prodPiecesInput').value = p.pieces_par_carton || 4;

    const buyPrice = Number(p.prix_achat_ht) || 0;
    const detailTtc = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
    const grosTtc = Number(p.prix_vente_gros_ttc) || (detailTtc > 0 ? Math.round((detailTtc * 0.88) / 25) * 25 : 0);

    document.getElementById('prodBuyPriceInput').value = buyPrice > 0 ? buyPrice : '';
    document.getElementById('prodSellDetailTtcInput').value = detailTtc > 0 ? detailTtc : '';
    document.getElementById('prodSellGrosTtcInput').value = grosTtc > 0 ? grosTtc : '';
    document.getElementById('prodInitialStockInput').value = Number(p.stock_actuel) > 0 ? p.stock_actuel : '';
    document.getElementById('prodMinStockInput').value = Number(p.stock_mini) > 0 ? p.stock_mini : '';
    document.getElementById('prodNuanceInput').value = p.nuance || '';
    const originSel = document.getElementById('prodTileOriginSelect');
    if (originSel) originSel.value = p.tile_origin || '';
    const depotSel = document.getElementById('prodDepotSelect');
    if (depotSel) {
      const targetDepot = (p.depot_id && p.depot_id !== 'DEP-BONABERI' && p.depot_id !== 'DEP-NDOKOTI')
        ? p.depot_id
        : getDefaultPhysicalSite();
      if ([...depotSel.options].some(o => o.value === targetDepot)) {
        depotSel.value = targetDepot;
      } else if (depotSel.options.length > 0) {
        depotSel.selectedIndex = 0;
      }
    }
    setProductPhotoPreview(p.photo_url || '');
    prodModalSelectedSupplierIds = new Set(getProductSupplierIds(p));
  } else {
    prodAutoCodePrefix = '';
    prodCodeManuallyEdited = false;
    prodBarcodeManuallyEdited = false;
    document.getElementById('prodNameInput').value = '';
    document.getElementById('prodFormatInput').value = '';
    document.getElementById('prodCodeInput').value = '';
    if (bcInput) {
      bcInput.value = '';
      bcInput.readOnly = false;
      bcInput.style.background = '#ffffff';
    }
    if (lockBadge) lockBadge.style.display = 'none';
    if (btnScan) btnScan.style.display = 'inline-flex';
    if (btnRegen) btnRegen.style.display = 'inline-flex';
    if (btnUnlock) btnUnlock.style.display = 'none';

    document.getElementById('prodBuyPriceInput').value = '';
    document.getElementById('prodSellDetailTtcInput').value = '';
    document.getElementById('prodSellGrosTtcInput').value = '';
    document.getElementById('prodInitialStockInput').value = '0';
    document.getElementById('prodMinStockInput').value = '10';
    document.getElementById('prodNuanceInput').value = '';
    const originSel = document.getElementById('prodTileOriginSelect');
    if (originSel) originSel.value = '';
    const depotSel = document.getElementById('prodDepotSelect');
    if (depotSel && depotSel.options.length > 0) depotSel.selectedIndex = 0;
    setProductPhotoPreview('');
    prodModalSelectedSupplierIds = new Set();
  }

  const psSearch = document.getElementById('prodSuppliersSearchInput');
  if (psSearch) psSearch.value = '';
  renderProdSuppliersChecklist();

  toggleProdTypeFields();
  calculateSellMargins();
  if (typeof updateProductBarcodePreview === 'function') updateProductBarcodePreview();
  checkProductDuplicateLive();
  document.getElementById('modalNewProduct').style.display = 'flex';
  if (!isEdit) {
    FormDraftManager.check('new_product');
  } else {
    FormDraftManager.hideBanner('new_product');
  }
}

function closeNewProductModal() {
  if (!editingProductId) FormDraftManager.saveNow('new_product');
  document.getElementById('modalNewProduct').style.display = 'none';
  editingProductId = null;
}

function isTileCategoryValue(catId) {
  const c = String(catId || '').toLowerCase();
  if (c.includes('carreau') || c.includes('faience') || c.includes('carrelage')) return true;
  const obj = (categoriesList || []).find(item => item.id === catId);
  if (obj) {
    const t = String(obj.type || '').toLowerCase();
    const n = String(obj.name || '').toLowerCase();
    if (t === 'carreau' || n.includes('carreau') || n.includes('faïence') || n.includes('faience')) return true;
  }
  return false;
}

function toggleProdTypeFields() {
  const cat = document.getElementById('prodCategorySelect')?.value || '';
  const isTile = isTileCategoryValue(cat);
  const fSurf = document.getElementById('fieldSurfaceCarton');
  const fPieces = document.getElementById('fieldPiecesCarton');
  const fOrigin = document.getElementById('fieldTileOriginWrap');
  if (fSurf) fSurf.style.display = isTile ? 'block' : 'none';
  if (fPieces) fPieces.style.display = isTile ? 'block' : 'none';
  if (fOrigin) fOrigin.style.display = isTile ? 'block' : 'none';

  const lblHead = document.getElementById('lblProdPricingHeading');
  const lblBuy = document.getElementById('lblProdBuyPrice');
  const lblDet = document.getElementById('lblProdSellDetail');
  const lblGros = document.getElementById('lblProdSellGros');
  const lblStock = document.getElementById('lblProdInitialStock');
  if (lblHead) lblHead.innerText = isTile ? 'Tarification au m² (Détail & Gros) & Marge' : 'Tarification (Détail & Gros) & Marge Commerciale';
  if (lblBuy) lblBuy.innerText = isTile ? "Prix d'Achat (FCFA / m²) :" : "Prix d'Achat unitaire (FCFA) :";
  if (lblDet) lblDet.innerHTML = isTile ? 'Prix Vente Détail (FCFA / m²) <span class="text-danger">*</span> :' : 'Prix Vente Détail Réf. (FCFA) <span class="text-danger">*</span> :';
  if (lblGros) lblGros.innerHTML = isTile ? 'Prix Vente Gros (FCFA / m²) <span class="text-danger">*</span> :' : 'Prix Vente Gros Réf. (FCFA) <span class="text-danger">*</span> :';
  if (lblStock) lblStock.innerText = isTile ? 'Stock Initial en Boutique (cartons) :' : 'Stock Initial en Boutique :';
  calculateSellMargins();
}

/* Compression ultra-légère côté client (WebP / JPEG <= 35 Ko) pour photos produits */
function setProductPhotoPreview(dataUrl, hintText = '') {
  const hidden = document.getElementById('prodPhotoDataUrlInput');
  const img = document.getElementById('prodPhotoPreviewImg');
  const btnRem = document.getElementById('btnRemoveProdPhoto');
  const hint = document.getElementById('prodPhotoSizeHint');
  const fileIn = document.getElementById('prodPhotoFileInput');

  if (hidden) hidden.value = dataUrl || '';
  if (fileIn && !dataUrl) fileIn.value = '';
  if (img) {
    if (dataUrl) {
      img.src = dataUrl;
      img.style.display = 'block';
    } else {
      img.src = '';
      img.style.display = 'none';
    }
  }
  if (btnRem) btnRem.style.display = dataUrl ? 'inline-flex' : 'none';
  if (hint) {
    if (hintText) {
      hint.innerText = hintText;
    } else if (dataUrl) {
      const kb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
      hint.innerText = `✓ Photo optimisée (${kb} Ko)`;
    } else {
      hint.innerText = '';
    }
  }
}

function clearProductPhotoInput() {
  setProductPhotoPreview('', '');
}

function compressProductImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Lecture image impossible'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format image non supporté'));
      img.onload = () => {
        const tryEncode = (maxDim, quality) => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, w);
          canvas.height = Math.max(1, h);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          let dataUrl = canvas.toDataURL('image/webp', quality);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
          return dataUrl;
        };

        // Escalier d'optimisation : vise <= 35 Ko pour un stockage D1 ultra-léger
        let out = tryEncode(480, 0.62);
        if (out.length > 52000) out = tryEncode(420, 0.50);
        if (out.length > 48000) out = tryEncode(360, 0.42);
        if (out.length > 48000) out = tryEncode(320, 0.35);
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function handleProductPhotoSelected(inputEl) {
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!file) return;
  const origKb = Math.max(1, Math.round(file.size / 1024));
  const hint = document.getElementById('prodPhotoSizeHint');
  if (hint) hint.innerText = 'Compression en cours...';

  try {
    const dataUrl = await compressProductImageFile(file);
    const finalKb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
    const savedPct = origKb > finalKb ? Math.round(((origKb - finalKb) / origKb) * 100) : 0;
    const fmt = dataUrl.startsWith('data:image/webp') ? 'WebP' : 'JPEG';
    setProductPhotoPreview(dataUrl, `✓ ${fmt} optimisé : ${origKb >= 1024 ? (origKb/1024).toFixed(1) + ' Mo' : origKb + ' Ko'} → ${finalKb} Ko${savedPct > 0 ? ` (-${savedPct}%)` : ''}`);
  } catch (err) {
    showAppToast('Erreur photo', err.message || 'Impossible de compresser cette image.', 'error');
    clearProductPhotoInput();
  }
}

function openProductPhotoLightbox(src, title = 'Photo Article') {
  if (!src) return;
  let box = document.getElementById('modalProductPhotoLightbox');
  if (!box) {
    box = document.createElement('div');
    box.id = 'modalProductPhotoLightbox';
    box.className = 'modal-backdrop';
    box.style.zIndex = '99995';
    box.onclick = (e) => { if (e.target === box) box.style.display = 'none'; };
    box.innerHTML = `
      <div class="modal-content" style="max-width:520px;">
        <div class="modal-header">
          <div class="modal-title" id="photoLightboxTitle">Photo</div>
          <button type="button" class="btn btn-sm btn-secondary" onclick="document.getElementById('modalProductPhotoLightbox').style.display='none'"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="modal-body" style="text-align:center; padding:16px;">
          <img id="photoLightboxImg" src="" alt="" style="max-width:100%; max-height:65vh; border-radius:12px; box-shadow:0 8px 24px rgba(15,23,42,0.18);">
        </div>
      </div>
    `;
    document.body.appendChild(box);
  }
  document.getElementById('photoLightboxTitle').innerText = title || 'Photo Article';
  document.getElementById('photoLightboxImg').src = src;
  box.style.display = 'flex';
}

function calculateSellMargins() {
  const cat = document.getElementById('prodCategorySelect')?.value || '';
  const isTile = isTileCategoryValue(cat);
  const surf = isTile ? (parseFloat(document.getElementById('prodSurfaceM2Input')?.value) || 1) : 1;
  const buyPrice = Number(document.getElementById('prodBuyPriceInput')?.value) || 0;
  const sellDetail = Number(document.getElementById('prodSellDetailTtcInput')?.value) || 0;
  const sellGros = Number(document.getElementById('prodSellGrosTtcInput')?.value) || 0;

  // Marge commerciale directe = Prix de vente − Prix d'achat (clair, sans déduction TVA cachée)
  const marginDetail = sellDetail > 0 ? Math.round(sellDetail - buyPrice) : 0;
  const marginGros = sellGros > 0 ? Math.round(sellGros - buyPrice) : 0;

  const pctDetail = (buyPrice > 0 && sellDetail > 0) ? Math.round((marginDetail / buyPrice) * 100) : 0;
  const pctGros = (buyPrice > 0 && sellGros > 0) ? Math.round((marginGros / buyPrice) * 100) : 0;

  const elDetail = document.getElementById('marginDetailDisplay');
  const elGros = document.getElementById('marginGrosDisplay');

  if (elDetail) {
    const signD = marginDetail > 0 ? '+' : '';
    const ctnExtra = (isTile && sellDetail > 0)
      ? ` • 1 ctn (${formatM2Value(surf)} m²) = ${Math.round(sellDetail * surf).toLocaleString()} F (marge ${signD}${Math.round(marginDetail * surf).toLocaleString()} F/ctn)`
      : '';
    elDetail.innerText = sellDetail > 0 ? `${signD}${marginDetail.toLocaleString()} F${isTile ? '/m²' : ''} (${signD}${pctDetail}%)${ctnExtra}` : '—';
    elDetail.style.color = marginDetail >= 0 ? '#15803d' : '#dc2626';
  }
  if (elGros) {
    const signG = marginGros > 0 ? '+' : '';
    const ctnExtra = (isTile && sellGros > 0)
      ? ` • 1 ctn = ${Math.round(sellGros * surf).toLocaleString()} F (marge ${signG}${Math.round(marginGros * surf).toLocaleString()} F/ctn)`
      : '';
    elGros.innerText = sellGros > 0 ? `${signG}${marginGros.toLocaleString()} F${isTile ? '/m²' : ''} (${signG}${pctGros}%)${ctnExtra}` : '—';
    elGros.style.color = marginGros >= 0 ? '#0f766e' : '#dc2626';
  }
}

async function submitNewProductForm() {
  const name = document.getElementById('prodNameInput').value.trim();
  const cat = document.getElementById('prodCategorySelect').value;
  const code = document.getElementById('prodCodeInput').value.trim();
  const barcode = document.getElementById('prodBarcodeInput').value.trim();
  const unite = document.getElementById('prodUniteSelect').value;
  const format = document.getElementById('prodFormatInput').value.trim();
  const surface = parseFloat(document.getElementById('prodSurfaceM2Input').value) || 1;
  const pieces = parseInt(document.getElementById('prodPiecesInput').value) || 4;
  const buyHt = parseFloat(document.getElementById('prodBuyPriceInput').value) || 0;
  const sellDetailTtc = parseFloat(document.getElementById('prodSellDetailTtcInput').value) || 0;
  const sellGrosTtc = parseFloat(document.getElementById('prodSellGrosTtcInput').value) || Math.round((sellDetailTtc * 0.88) / 25) * 25;
  const sellHt = Math.round(sellDetailTtc / 1.1925);
  const stockInit = parseFloat(document.getElementById('prodInitialStockInput').value) || 0;
  const stockMiniRaw = document.getElementById('prodMinStockInput').value;
  const stockMini = stockMiniRaw !== '' ? (parseFloat(stockMiniRaw) || 0) : 0;
  const nuance = document.getElementById('prodNuanceInput').value.trim();
  const tileOrigin = isTileCategoryValue(cat) ? (document.getElementById('prodTileOriginSelect')?.value || '').trim() : '';
  const photoUrl = (document.getElementById('prodPhotoDataUrlInput')?.value || '').trim();
  const depotId = (document.getElementById('prodDepotSelect')?.value || '').trim() || getDefaultPhysicalSite();

  if (!name || sellDetailTtc <= 0) {
    showAppToast("Champs Incomplets", "Veuillez renseigner au moins la désignation et le prix de vente détail.", "warning");
    return;
  }

  // Contrôle strict des doublons avant envoi (code référence ou code-barres)
  const effectiveBarcode = barcode || code;
  const dupConflict = findClientDuplicateProduct(code, effectiveBarcode, editingProductId);
  if (dupConflict) {
    renderProductDuplicateAlert(dupConflict);
    const alertBox = document.getElementById('prodDuplicateAlertBox');
    if (alertBox) alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showAppToast("Doublon Détecté", "Cet article existe déjà (référence ou code-barres identique). Enregistrement bloqué.", "error", 5000);
    return;
  }

  const payload = {
    name,
    category_id: cat,
    code,
    barcode: effectiveBarcode,
    force_unlock_barcode: (document.getElementById('prodBarcodeUnlockedFlag')?.value === '1'),
    unite_stock: unite,
    unite_vente: unite,
    format,
    surface_par_carton_m2: surface,
    pieces_par_carton: pieces,
    prix_achat_ht: buyHt,
    dernier_prix_achat: buyHt,
    prix_vente_ht: sellHt,
    prix_vente_ttc: sellDetailTtc,
    prix_vente_detail_ttc: sellDetailTtc,
    prix_vente_gros_ttc: sellGrosTtc,
    stock_actuel: stockInit,
    stock_mini: stockMini,
    depot_id: depotId,
    nuance,
    tile_origin: tileOrigin,
    supplier_ids: Array.from(prodModalSelectedSupplierIds),
    photo_url: photoUrl
  };

  let res;
  if (editingProductId) {
    res = await api(`/api/products/${editingProductId}`, 'PUT', payload);
  } else {
    res = await api('/api/products', 'POST', payload);
  }

  if (res.success) {
    const wasCreate = !editingProductId;
    const savedId = (res.product && res.product.id) || editingProductId;
    closeNewProductModal();
    if (wasCreate) FormDraftManager.clear('new_product');
    await loadStockInventory();
    await loadPosCatalog();
    renderSuppliersTable(suppliersList);
    if (!wasCreate && activeDetailProductId && activeDetailProductId === savedId) {
      const detailView = document.getElementById('viewStockProductDetail');
      if (detailView && detailView.style.display !== 'none') {
        openProductDetailPage(savedId, false);
      }
    }
    showAppToast(
      wasCreate ? "Article Créé avec Succès" : "Article Mis à Jour",
      `L'article ${name} a été enregistré dans le catalogue (Détail: ${sellDetailTtc.toLocaleString()} F, Gros: ${sellGrosTtc.toLocaleString()} F).`,
      "success"
    );
  } else {
    if (res && res.duplicate && res.existing) {
      const serverConflict = {
        codeMatch: (res.field === 'code' || res.field === 'both') ? res.existing : null,
        barcodeMatch: (res.field === 'barcode' || res.field === 'both') ? res.existing : null
      };
      renderProductDuplicateAlert(serverConflict);
      const alertBox = document.getElementById('prodDuplicateAlertBox');
      if (alertBox) alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    showAppToast("Enregistrement Bloqué", res.message || "Erreur lors de l'enregistrement de l'article.", "error", 5000);
  }
}

// Modal Casse / Avarie
function openLossModal() {
  document.getElementById('lossQtyInput').value = '1';
  document.getElementById('lossMotifInput').value = '';
  const unitSel = document.getElementById('lossQtyUnitSelect');
  if (unitSel) unitSel.value = 'carton';
  updateLossUnitUI();
  document.getElementById('modalLoss').style.display = 'flex';
}
function updateLossUnitUI() {
  const pId = document.getElementById('lossProductSelect')?.value;
  const prod = productsList.find(p => p.id === pId);
  const unitSel = document.getElementById('lossQtyUnitSelect');
  const hintEl = document.getElementById('lossQtyHint');
  const isTile = prod && isTileProductClient(prod);
  const pcs = isTile ? (Number(prod.pieces_par_carton) || 0) : 0;
  if (unitSel) unitSel.style.display = (isTile && pcs > 1) ? 'inline-block' : 'none';
  if (hintEl) {
    if (isTile && pcs > 1) {
      const qty = parseFloat(document.getElementById('lossQtyInput')?.value) || 0;
      const mode = unitSel ? unitSel.value : 'carton';
      hintEl.innerText = mode === 'piece'
        ? `Stock : ${formatProductStockQty(prod.stock_actuel || 0, prod)} • ${qty} pcs = ${formatM2Value(qty / pcs)} carton`
        : `Stock : ${formatProductStockQty(prod.stock_actuel || 0, prod)} (${pcs} pcs/carton)`;
    } else if (prod) {
      hintEl.innerText = `Stock actuel : ${prod.stock_actuel || 0} ${prod.unite_stock || ''}`;
    } else {
      hintEl.innerText = '';
    }
  }
}
function closeLossModal() {
  document.getElementById('modalLoss').style.display = 'none';
}
async function submitLossRecord() {
  const pId = document.getElementById('lossProductSelect').value;
  const qty = parseFloat(document.getElementById('lossQtyInput').value) || 0;
  const type = document.getElementById('lossTypeSelect').value;
  const motif = document.getElementById('lossMotifInput').value.trim();
  const unitSel = document.getElementById('lossQtyUnitSelect');
  const prod = productsList.find(p => p.id === pId);
  const isTile = prod && isTileProductClient(prod) && (Number(prod.pieces_par_carton) || 0) > 1;
  const quantite_unite = (isTile && unitSel) ? unitSel.value : 'carton';

  if (qty <= 0 || !motif) {
    showAppToast("Champs requis", "Veuillez renseigner une quantité positive et un motif explicite.", "warning");
    return;
  }

  const res = await api('/api/exits/exceptional-loss', 'POST', {
    product_id: pId,
    quantite: qty,
    quantite_unite,
    type_sortie: type,
    motif: motif
  });

  if (res.success) {
    showAppToast("Sortie enregistrée", "Sortie pour casse/avarie enregistrée avec succès.", "success", 4000);
    closeLossModal();
    loadStockInventory();
    loadStockMovements();
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer la sortie.", "error", 4500);
  }
}

// ====================================================================
// 5. ÉCRAN 4 : CAISSE & AVOIRS CLIENTS (GESCOM p. 16)
// ====================================================================
let lastDailyCashSummary = null;
let caisseSummaryPrivacyHidden = false;

function applyCaisseRoleLayout() {
  const stack = document.getElementById('caisseMainStack');
  if (!stack) return;
  const role = typeof getEffectiveViewRole === 'function' ? getEffectiveViewRole() : (currentUser ? currentUser.role : 'employe');
  const isEmployeView = (role === 'employe');
  stack.classList.toggle('caisse-role-employe', isEmployeView);
  stack.classList.toggle('caisse-role-manager', !isEmployeView);
}

function toggleCaisseSummaryPrivacy() {
  caisseSummaryPrivacyHidden = !caisseSummaryPrivacyHidden;
  const btn = document.getElementById('btnToggleCaisseSummaryEye');
  const lbl = document.getElementById('caisseSummaryEyeLabel');
  if (btn) {
    const ic = btn.querySelector('i');
    if (ic) ic.className = caisseSummaryPrivacyHidden ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
  }
  if (lbl) lbl.innerText = caisseSummaryPrivacyHidden ? 'Afficher marge' : 'Masquer marge';
  if (lastDailyCashSummary) renderDailyCashSummary(lastDailyCashSummary);
}

let activeCaisseDetailTab = 'receipts';

function switchCaisseDetailTab(tabKey) {
  activeCaisseDetailTab = tabKey || 'receipts';
  const map = {
    receipts: { btn: 'caisseTabBtnReceipts', panel: 'caissePanelReceipts' },
    pending:  { btn: 'caisseTabBtnPending',  panel: 'caissePanelPending' },
    treasury: { btn: 'caisseTabBtnTreasury', panel: 'caissePanelTreasury' }
  };
  Object.entries(map).forEach(([k, ids]) => {
    const b = document.getElementById(ids.btn);
    const p = document.getElementById(ids.panel);
    if (b) b.classList.toggle('active', k === activeCaisseDetailTab);
    if (p) p.style.display = (k === activeCaisseDetailTab) ? 'block' : 'none';
  });
}

function togglePosAdvancedOptions() {
  const wrap = document.getElementById('posAdvancedOptionsWrap');
  const icon = document.getElementById('iconPosAdvOpts');
  if (!wrap) return;
  const isOpen = wrap.style.display !== 'none';
  wrap.style.display = isOpen ? 'none' : 'block';
  if (icon) icon.className = isOpen ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
}

function scrollToCaissePendingBalances() {
  switchCaisseDetailTab('pending');
  const card = document.getElementById('caisseDetailsTabsContainer') || document.getElementById('caissePendingBalancesCard');
  if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderDailyCashSummary(s) {
  if (!s) return;
  lastDailyCashSummary = s;

  const dateBadge = document.getElementById('caisseSummaryDateBadge');
  if (dateBadge) {
    try {
      const d = s.date ? new Date(s.date + 'T12:00:00') : new Date();
      dateBadge.innerText = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
    } catch (_) {
      dateBadge.innerText = s.date || "Aujourd'hui";
    }
  }

  const ventes = Number(s.ventes_jour_ttc) || 0;
  const nbVentes = Number(s.nb_ventes_jour) || 0;
  const encaisseVentes = Number(s.encaisse_ventes_jour) || 0;
  const encaisseMensualites = Number(s.encaisse_mensualites_jour) || 0;
  const encaisseRelances = Number(s.encaisse_relances_jour) || 0;
  const encaisseTotal = Number(s.encaisse_total_jour) || (encaisseVentes + encaisseMensualites + encaisseRelances);
  const resteClientJour = Number(s.reste_client_jour) || 0;
  const resteVentesTotal = Number(s.reste_a_solder_ventes_total) || 0;
  const resteVentesCount = Number(s.reste_a_solder_ventes_count) || 0;
  const resteMensTotal = Number(s.reste_a_solder_mensualites_total) || 0;
  const resteMensCount = Number(s.reste_a_solder_mensualites_count) || 0;
  const resteGlobal = Number(s.reste_a_solder_global) || (resteVentesTotal + resteMensTotal);

  const partSupOrders = Number(s.part_commandes_fournisseurs) || 0;
  const nbSupOrders = Number(s.nb_commandes_fournisseurs_jour) || 0;
  const verseFourn = Number(s.verse_fournisseurs_jour) || 0;
  const achatStock = Number(s.cout_achat_stock_vendu) || 0;
  const achatTotal = Number(s.cout_achat_materiel_vendu) || 0;
  const transport = Number(s.frais_transport_jour) || 0;
  const depenses = Number(s.depenses_boutique_jour) || 0;
  const margeNetteJour = Number(s.marge_nette_ventes_jour !== undefined ? s.marge_nette_ventes_jour : s.reste_potentiel_caisse) || 0;
  const netReelCaisse = Number(s.net_reel_caisse_jour) || 0;

  const elEnc = document.getElementById('caisseSumEncaisse');
  const elEncSub = document.getElementById('caisseSumEncaisseSub');
  const elSales = document.getElementById('caisseSumSales');
  const elSalesSub = document.getElementById('caisseSumSalesSub');
  const elSup = document.getElementById('caisseSumSupOrders');
  const elSupSub = document.getElementById('caisseSumSupOrdersSub');
  const elMat = document.getElementById('caisseSumMatCost');
  const elMatSub = document.getElementById('caisseSumMatCostSub');
  const elRec = document.getElementById('caisseSumReceivables');
  const elRecSub = document.getElementById('caisseSumReceivablesSub');
  const elCash = document.getElementById('caisseSumPotentialCash');
  const elCashSub = document.getElementById('caisseSumPotentialCashSub');
  const elMarginBadge = document.getElementById('caisseSumMarginBadge');

  if (elEnc) elEnc.innerText = `${encaisseTotal.toLocaleString()} FCFA`;
  if (elEncSub) {
    elEncSub.innerText = `Ventes : ${encaisseVentes.toLocaleString()} F • Mensualités : ${encaisseMensualites.toLocaleString()} F • Crédits : ${encaisseRelances.toLocaleString()} F`;
  }

  if (elSales) elSales.innerText = `${ventes.toLocaleString()} FCFA`;
  if (elSalesSub) {
    const parts = [`${nbVentes} vente(s)`, `Payé : ${encaisseVentes.toLocaleString()} F`];
    if (resteClientJour > 0) parts.push(`Reste jour : ${resteClientJour.toLocaleString()} F`);
    elSalesSub.innerText = parts.join(' • ');
  }

  if (elSup) elSup.innerText = `${(partSupOrders + transport).toLocaleString()} FCFA`;
  if (elSupSub) {
    elSupSub.innerText = `${nbSupOrders} cmd (${partSupOrders.toLocaleString()} F) • Versé : ${verseFourn.toLocaleString()} F • Transport : ${transport.toLocaleString()} F`;
  }

  if (elMat) elMat.innerText = `${achatTotal.toLocaleString()} FCFA`;
  if (elMatSub) {
    elMatSub.innerText = `Stock boutique : ${achatStock.toLocaleString()} F • Fournisseurs : ${partSupOrders.toLocaleString()} F`;
  }

  if (elRec) elRec.innerText = `${resteGlobal.toLocaleString()} FCFA`;
  if (elRecSub) {
    const parts = [];
    parts.push(`${resteVentesCount} facture(s) : ${resteVentesTotal.toLocaleString()} F${resteClientJour > 0 ? ` (jour : ${resteClientJour.toLocaleString()} F)` : ''}`);
    if (resteMensCount > 0) parts.push(`${resteMensCount} mensualité(s) : ${resteMensTotal.toLocaleString()} F`);
    elRecSub.innerText = parts.join(' • ');
  }

  // Carte 6 : Flux réel en caisse aujourd'hui (Encaissé - Versé fourn. - Transport - Dépenses)
  // + Badge séparé clairement intitulé "Marge nette ventes jour" (Vendu - Achat matériel stock & usine - Transport - Dépenses)
  if (elCash) {
    const sign = netReelCaisse > 0 ? '+' : '';
    elCash.innerText = `${sign}${netReelCaisse.toLocaleString()} FCFA`;
    elCash.style.color = netReelCaisse >= 0 ? '#0f766e' : '#dc2626';
  }
  if (elCashSub) {
    const parts = [`Encaissé ${encaisseTotal.toLocaleString()}`];
    if (verseFourn > 0) parts.push(`Fourn. -${verseFourn.toLocaleString()}`);
    if (transport > 0) parts.push(`Transp. -${transport.toLocaleString()}`);
    if (depenses > 0) parts.push(`Dép. -${depenses.toLocaleString()}`);
    elCashSub.innerText = parts.join(' • ');
  }
  if (elMarginBadge) {
    if (caisseSummaryPrivacyHidden) {
      elMarginBadge.innerHTML = 'Marge nette ventes jour : <strong>••••••</strong>';
    } else {
      const mSign = margeNetteJour >= 0 ? '+' : '';
      elMarginBadge.innerHTML = `Marge nette ventes jour : <strong style="color:${margeNetteJour >= 0 ? '#0f766e' : '#dc2626'};">${mSign}${margeNetteJour.toLocaleString()} F</strong>`;
    }
  }

  // Barre visuelle proportionnelle des encaissements / ventes du jour
  const wrap = document.getElementById('caisseSummaryBreakdownWrap');
  const segMat = document.getElementById('csbSegMat');
  const segTr = document.getElementById('csbSegTr');
  const segNet = document.getElementById('csbSegNet');
  const legend = document.getElementById('caisseSummaryLegend');
  if (wrap && segMat && segTr && segNet && legend) {
    if (encaisseTotal > 0 || ventes > 0) {
      wrap.style.display = 'block';
      const baseRef = Math.max(encaisseTotal, ventes);
      const costTrAndExp = transport + depenses;
      const posCash = Math.max(0, netReelCaisse);
      const denom = Math.max(baseRef, verseFourn + costTrAndExp + posCash);
      const pctFourn = Math.round((verseFourn / denom) * 100);
      const pctTr = Math.round((costTrAndExp / denom) * 100);
      const pctCash = Math.max(0, 100 - pctFourn - pctTr);
      segMat.style.width = `${pctFourn}%`;
      segTr.style.width = `${pctTr}%`;
      segNet.style.width = `${pctCash}%`;

      const marginTxt = caisseSummaryPrivacyHidden ? '••••••' : `${margeNetteJour >= 0 ? '+' : ''}${margeNetteJour.toLocaleString()} F`;
      legend.innerHTML = `
        <span class="caisse-summary-legend-item"><span class="caisse-summary-dot" style="background:#7c3aed;"></span> Versé fournisseurs : <strong>${verseFourn.toLocaleString()} F (${pctFourn}%)</strong></span>
        <span class="caisse-summary-legend-item"><span class="caisse-summary-dot" style="background:#ea580c;"></span> Transport &amp; dépenses : <strong>${costTrAndExp.toLocaleString()} F (${pctTr}%)</strong></span>
        <span class="caisse-summary-legend-item"><span class="caisse-summary-dot" style="background:#0f766e;"></span> Reste en caisse : <strong>${netReelCaisse.toLocaleString()} F (${pctCash}%)</strong></span>
        <span class="caisse-summary-legend-item" style="color:#0f766e;"><i class="fa-solid fa-chart-line"></i> Marge nette ventes (après coût stock ${achatStock.toLocaleString()} F) : <strong>${marginTxt}</strong></span>
      `;
    } else {
      wrap.style.display = 'none';
    }
  }
}

function renderCaissePendingBalances(list) {
  const tbody = document.getElementById('tbodyCaissePendingBalances');
  const badge = document.getElementById('caissePendingCountBadge');
  const tabBadge = document.getElementById('caisseTabPendingBadge');
  const items = Array.isArray(list) ? list : [];
  if (badge) {
    const totalReste = items.reduce((s, it) => s + (Number(it.reste) || 0), 0);
    badge.innerText = `${items.length} dossier(s) • ${totalReste.toLocaleString()} FCFA`;
  }
  if (tabBadge) {
    tabBadge.innerText = String(items.length);
  }
  if (!tbody) return;
  if (items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:14px; color:#059669;"><i class="fa-solid fa-circle-check"></i> Aucun client en attente de règlement — tous les comptes sont soldés !</td></tr>';
    return;
  }

  tbody.innerHTML = items.map(it => {
    const isSale = it.kind === 'sale';
    const isMens = it.kind === 'mensualite';
    const refHtml = isSale
      ? renderSaleLink(it.id, it.ref)
      : (it.sale_id ? renderSaleLink(it.sale_id, it.ref) : `<strong>${escapeDialogHtml(it.ref)}</strong>`);
    const typeBadge = isMens
      ? '<span class="status-pill purple" style="font-size:10.5px;">Plan Mensualités</span>'
      : '<span class="status-pill amber" style="font-size:10.5px;">Facture / Avance</span>';
    const todayPill = it.is_today ? ' <span class="status-pill blue" style="font-size:9.5px; padding:1px 5px;">Aujourd\'hui</span>' : '';
    const dateStr = it.date ? new Date(it.date).toLocaleDateString('fr-FR') : '-';

    const actionHtml = isSale
      ? `<button type="button" class="btn btn-sm btn-success" style="padding:2px 7px; font-size:11px; margin-right:3px;" onclick="navigateTo('sale-detail', { id: '${escapeDialogHtml(it.id)}' })" title="Ouvrir la vente pour encaisser le reste">
           <i class="fa-solid fa-hand-holding-dollar"></i> Encaisser
         </button>
         <button type="button" class="btn btn-sm" style="padding:2px 6px; font-size:11px; background:#16a34a; color:#fff;" onclick="sendSaleWhatsAppReminder('payment', '${escapeDialogHtml(it.id)}')" title="Envoyer un rappel WhatsApp au client">
           <i class="fa-brands fa-whatsapp"></i>
         </button>`
      : (isMens
          ? `<button type="button" class="btn btn-sm btn-primary" style="padding:2px 7px; font-size:11px;" onclick="navigateTo('mensualites')" title="Encaisser une tranche de mensualité">
               <i class="fa-solid fa-piggy-bank"></i> Encaisser tranche
             </button>`
          : `<button type="button" class="btn btn-sm btn-success" style="padding:2px 7px; font-size:11px;" onclick="navigateTo('credits')" title="Ouvrir le suivi des crédits">
               <i class="fa-solid fa-hand-holding-dollar"></i> Encaisser
             </button>`);

    return `
      <tr class="clickable-detail-row" ondblclick="${isSale ? `navigateTo('sale-detail', { id: '${escapeDialogHtml(it.id)}' })` : (isMens ? `navigateTo('mensualites')` : `navigateTo('credits')`)}">
        <td>
          ${refHtml}${todayPill}
          <div style="font-size:10.5px; color:#64748b;">${dateStr}${it.echeance ? ` • Éch. ${escapeDialogHtml(it.echeance)}` : ''}</div>
        </td>
        <td>
          ${renderClientLink(it.client_id, it.client_name)}
          ${it.client_phone ? `<div style="font-size:10.5px; color:#64748b;">${escapeDialogHtml(it.client_phone)}</div>` : ''}
        </td>
        <td>${typeBadge}</td>
        <td style="text-align:right;">${Number(it.total || 0).toLocaleString()} F</td>
        <td style="text-align:right; color:#059669; font-weight:600;">${Number(it.paye || 0).toLocaleString()} F</td>
        <td style="text-align:right;"><strong style="color:#dc2626;">${Number(it.reste || 0).toLocaleString()} FCFA</strong></td>
        <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">${actionHtml}</td>
      </tr>
    `;
  }).join('');
}

async function loadDailyCash() {
  applyCaisseRoleLayout();
  const res = await api('/api/cash/status');
  if (res.success) {
    if (res.todaySummary) {
      renderDailyCashSummary(res.todaySummary);
    }
    renderCaissePendingBalances(res.pendingClientBalances || []);
    const active = res.activeSession;
    if (active) {
      document.getElementById('caisseSoldeOuverture').innerText = Number(active.solde_ouverture).toLocaleString() + " FCFA";
      document.getElementById('caisseTotalEspeces').innerText = Number(active.encaissements_par_mode.especes || 0).toLocaleString() + " FCFA";
      document.getElementById('caisseTotalDepenses').innerText = Number(active.total_depenses || 0).toLocaleString() + " FCFA";

      const theo = (active.solde_ouverture || 0) + (active.encaissements_par_mode.especes || 0) - (active.total_depenses || 0);
      document.getElementById('caisseSoldeTheorique').innerText = Number(theo).toLocaleString() + " FCFA";

      document.getElementById('caisseMomoDisplay').innerText = Number(active.encaissements_par_mode.momo || 0).toLocaleString() + " FCFA";
      document.getElementById('caisseOmDisplay').innerText = Number(active.encaissements_par_mode.orange_money || 0).toLocaleString() + " FCFA";
    }

    let lastDailyExpensesCache = [];
    const tbody = document.getElementById('tbodyDailyExpenses');
    if (tbody) {
      tbody.innerHTML = '';
      window._dailyExpensesCache = Array.isArray(res.todayExpenses) ? res.todayExpenses : [];
      if (!res.todayExpenses || res.todayExpenses.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:12px; color:#64748b;">Aucune dépense de fonctionnement enregistrée aujourd\'hui.</td></tr>';
      } else {
        const canEditExp = isDirectorOrHigherUser();
        res.todayExpenses.forEach(e => {
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td>${new Date(e.date).toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' })}</td>
            <td><strong>${escapeDialogHtml(e.motif)}</strong></td>
            <td>${escapeDialogHtml(e.beneficiaire)}</td>
            <td style="white-space:nowrap;">
              <strong style="color:#dc2626;">-${Number(e.montant).toLocaleString()} F</strong>
              ${canEditExp ? `
                <button type="button" class="btn btn-sm btn-outline-primary" style="padding:1px 5px; font-size:10px; margin-left:6px;" onclick="editDailyExpense('${escapeHtmlAttr(e.id)}')" title="Modifier cette dépense (Directeur+)"><i class="fa-solid fa-pen"></i></button>
                <button type="button" class="btn btn-sm btn-outline-danger" style="padding:1px 5px; font-size:10px;" onclick="deleteDailyExpense('${escapeHtmlAttr(e.id)}')" title="Supprimer cette dépense (Directeur+)"><i class="fa-solid fa-trash"></i></button>
              ` : ''}
            </td>
          `;
          tbody.appendChild(tr);
        });
      }
    }

    // Remplir les règlements & encaissements de la journée
    const tabRecBadge = document.getElementById('caisseTabReceiptsBadge');
    if (tabRecBadge) tabRecBadge.innerText = String(Array.isArray(res.todayReceipts) ? res.todayReceipts.length : 0);
    const tbodyReceipts = document.getElementById('tbodyDailyReceipts');
    if (tbodyReceipts) {
      tbodyReceipts.innerHTML = '';
      if (!res.todayReceipts || res.todayReceipts.length === 0) {
        tbodyReceipts.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:16px; color:#64748b;">Aucun encaissement enregistré aujourd\'hui pour le moment.</td></tr>';
      } else {
        res.todayReceipts.forEach(r => {
          const modeBadge = r.mode_paiement === 'especes' 
            ? '<span class="status-pill green">Espèces</span>' 
            : (r.mode_paiement.includes('momo') || r.mode_paiement.includes('orange') 
                ? '<span class="status-pill amber">Mobile Money</span>' 
                : `<span class="status-pill purple">${r.mode_paiement}</span>`);

          const isMensReceipt = r.kind === 'mensualite';
          const tr = document.createElement('tr');
          tr.className = 'clickable-detail-row';
          tr.title = isMensReceipt ? 'Double-cliquer pour ouvrir les Plans Mensualités' : 'Double-cliquer pour ouvrir la fiche complète de la vente';
          tr.ondblclick = () => isMensReceipt ? navigateTo('mensualites') : navigateTo('sale-detail', { id: r.id || r.invoice_number });
          tr.innerHTML = `
            <td>${r.date ? new Date(r.date).toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'}) : '-'}</td>
            <td>${isMensReceipt ? `<a href="/mensualites" class="entity-inline-link" onclick="event.stopPropagation(); navigateTo('mensualites'); return false;">${escapeDialogHtml(r.invoice_number)}</a>` : renderSaleLink(r.id || r.invoice_number, r.invoice_number)}</td>
            <td>${renderClientLink(r.client_id, r.client_name || 'Client Comptoir')}</td>
            <td>${modeBadge}</td>
            <td style="text-align:right;"><strong style="color:#059669;">+${Number(r.montant_paye).toLocaleString()} FCFA</strong></td>
            <td style="text-align:center;"><span style="font-size:11px; color:#64748b;">${escapeDialogHtml(r.type_vente || '')}</span></td>
            <td style="text-align:center;">
              ${renderUserLink(null, r.vendeur_name || r.vendeuse || 'Boutique', r.vendeur_code || computeClientUserAcronym(r.vendeur_name || r.vendeuse || 'OP'))}
            </td>
          `;
          tbodyReceipts.appendChild(tr);
        });
      }
    }
  }
}

function openExpenseModal() {
  openUnifiedExpenseModal();
}

function openUnifiedExpenseModal() {
  openNewAccountingEntryModal('SORTIE', { unifiedExpenseMode: true });
}
function closeExpenseModal() {
  document.getElementById('modalExpense').style.display = 'none';
}
async function submitExpenseRecord() {
  const amount = parseFloat(document.getElementById('expAmountInput').value) || 0;
  const cat = document.getElementById('expCategorySelect').value;
  const benef = document.getElementById('expBeneficiaryInput').value.trim();
  const motif = document.getElementById('expMotifInput').value.trim();

  if (amount <= 0 || !motif) {
    showAppToast("Champs Requis", "Veuillez renseigner un montant valide et le motif de la dépense.", "warning");
    return;
  }

  showTransactionConfirmModal({
    title: "Confirmation de Décaissement de Caisse",
    opBadge: "Dépense de Fonctionnement",
    amount: amount,
    details: [
      { label: "Catégorie Dépense", value: `<span class="status-pill amber">${cat}</span>` },
      { label: "Bénéficiaire", value: benef || "Personnel / Boutique" },
      { label: "Motif / Justificatif", value: motif, fullWidth: true },
      { label: "Impact Caisse", value: `-${amount.toLocaleString()} FCFA du solde d'espèces`, highlight: 'red', fullWidth: true }
    ],
    onConfirm: async () => {
      const res = await api('/api/cash/expenses', 'POST', {
        montant: amount,
        categorie: cat,
        beneficiaire: benef,
        motif: motif
      });

      if (res.success) {
        closeExpenseModal();
        await loadDailyCash();
        if (document.getElementById('tab-depenses')?.classList.contains('active')) {
          await loadExpensesTab();
        }
        showAppToast(
          "Dépense Enregistrée",
          `Décaissement de ${amount.toLocaleString()} FCFA validé (${motif}).`,
          "success",
          4000
        );
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement de la dépense.", "error");
      }
    }
  });
}

// Avoirs Clients (GESCOM p. 16)
function openNewCreditModal() {
  document.getElementById('creditAmountInput').value = '';
  document.getElementById('creditInvoiceRefInput').value = '';
  document.getElementById('creditMotifInput').value = '';
  document.getElementById('modalNewCredit').style.display = 'flex';
}
function closeCreditModal() {
  document.getElementById('modalNewCredit').style.display = 'none';
}
function submitNewCredit() {
  const cId = document.getElementById('creditClientSelect').value;
  const clientObj = clientsList.find(c => c.id === cId);
  const amount = parseFloat(document.getElementById('creditAmountInput').value) || 0;
  const inv = document.getElementById('creditInvoiceRefInput').value.trim();
  const motif = document.getElementById('creditMotifInput').value.trim();

  if (!cId || amount <= 0 || !motif) {
    showAppToast("Champs Requis", "Veuillez renseigner un client, un montant valide et le motif de l'avoir.", "warning");
    return;
  }

  showTransactionConfirmModal({
    title: "Confirmation d'Avoir Client (Retour Marchandise)",
    opBadge: "Avoir / Crédit Client",
    amount: amount,
    details: [
      { label: "Client Bénéficiaire", value: `<strong>${clientObj ? clientObj.name : 'Client'}</strong>` },
      { label: "Réf. Facture d'origine", value: inv || 'Facture comptoir' },
      { label: "Motif du Retour", value: motif, fullWidth: true },
      { label: "Effet Financier", value: `Crédit de +${amount.toLocaleString()} FCFA sur le compte client`, highlight: 'green', fullWidth: true }
    ],
    onConfirm: async () => {
      closeCreditModal();
      showAppToast(
        "Avoir Client Émis",
        `Avoir de ${amount.toLocaleString()} FCFA crédité pour ${clientObj ? clientObj.name : 'le client'}.`,
        "success",
        5000
      );
    }
  });
}

// Billetage FCFA Clôture
function openCloseCashModal() {
  updateBilletage();
  document.getElementById('modalCloseCash').style.display = 'flex';
}
function closeCloseCashModal() {
  document.getElementById('modalCloseCash').style.display = 'none';
}
function updateBilletage() {
  const b10 = parseFloat(document.getElementById('bill10000').value) || 0;
  const b5 = parseFloat(document.getElementById('bill5000').value) || 0;
  const b2 = parseFloat(document.getElementById('bill2000').value) || 0;
  const b1 = parseFloat(document.getElementById('bill1000').value) || 0;
  const b500 = parseFloat(document.getElementById('bill500').value) || 0;
  const p500 = parseFloat(document.getElementById('coin500').value) || 0;
  const p100 = parseFloat(document.getElementById('coin100').value) || 0;
  const p50 = parseFloat(document.getElementById('coin50').value) || 0;
  const p25 = parseFloat(document.getElementById('coin25').value) || 0;

  const total = (b10 * 10000) + (b5 * 5000) + (b2 * 2000) + (b1 * 1000) + (b500 * 500) +
                (p500 * 500) + (p100 * 100) + (p50 * 50) + (p25 * 25);

  document.getElementById('billetageCounted').innerText = Number(total).toLocaleString() + " FCFA";

  const theoText = document.getElementById('caisseSoldeTheorique').innerText.replace(/[^0-9]/g, '');
  const theo = parseFloat(theoText) || 0;
  const diff = total - theo;

  const diffEl = document.getElementById('billetageDiff');
  if (diff === 0) {
    diffEl.innerText = "Écart : 0 FCFA (Conforme)";
    diffEl.style.color = "#34d399";
  } else if (diff > 0) {
    diffEl.innerText = `Excédent : +${Number(diff).toLocaleString()} F`;
    diffEl.style.color = "#38bdf8";
  } else {
    diffEl.innerText = `Manquant : ${Number(diff).toLocaleString()} F`;
    diffEl.style.color = "#f87171";
  }
}
async function submitCashClose() {
  const billetage = {
    b10000: parseFloat(document.getElementById('bill10000').value) || 0,
    b5000: parseFloat(document.getElementById('bill5000').value) || 0,
    b2000: parseFloat(document.getElementById('bill2000').value) || 0,
    b1000: parseFloat(document.getElementById('bill1000').value) || 0,
    b500: parseFloat(document.getElementById('bill500').value) || 0
  };

  const totalCompté = (billetage.b10000 * 10000) + (billetage.b5000 * 5000) + (billetage.b2000 * 2000) + (billetage.b1000 * 1000) + (billetage.b500 * 500);

  showTransactionConfirmModal({
    title: "Confirmation de Clôture Définitive de Caisse",
    opBadge: "Arrêté Journalier de Caisse",
    amount: totalCompté,
    details: [
      { label: "Espèces physiques comptées", value: `<strong>${totalCompté.toLocaleString()} FCFA</strong>` },
      { label: "Caissière / Vendeuse", value: currentUser ? currentUser.name : "Employée" },
      { label: "Avertissement", value: "La session sera verrouillée et archivée pour la supervision direction.", highlight: 'red', fullWidth: true }
    ],
    onConfirm: async () => {
      const res = await api('/api/cash/close', 'POST', { billetage });
      if (res.success) {
        closeCloseCashModal();
        await loadDailyCash();
        showAppToast("Caisse Clôturée", "La caisse du jour a été clôturée avec succès.", "success", 4000);
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de la clôture de caisse.", "error");
      }
    }
  });
}

// ====================================================================
// 6. ÉCRAN 5 : TABLEAU DE BORD ASSOCIÉS & PILOTAGE FINANCIER HOLISTIQUE
// ====================================================================
let activeDashboardPeriod = 'all';
let activeDashboardFrom = '';
let activeDashboardTo = '';

function setDashboardPeriod(period) {
  activeDashboardPeriod = period || 'all';
  if (activeDashboardPeriod !== 'custom') {
    activeDashboardFrom = '';
    activeDashboardTo = '';
  }
  document.querySelectorAll('#dashPeriodPills .dash-period-pill').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-period') === activeDashboardPeriod);
  });
  loadDashboard();
}

function applyDashboardCustomDates() {
  const fromEl = document.getElementById('dashCustomFrom');
  const toEl = document.getElementById('dashCustomTo');
  const f = fromEl ? fromEl.value : '';
  const t = toEl ? toEl.value : '';
  if (!f && !t) {
    setDashboardPeriod('all');
    return;
  }
  activeDashboardPeriod = 'custom';
  activeDashboardFrom = f;
  activeDashboardTo = t;
  document.querySelectorAll('#dashPeriodPills .dash-period-pill').forEach(btn => btn.classList.remove('active'));
  loadDashboard();
}

async function loadDashboard() {
  const qs = new URLSearchParams();
  qs.set('period', activeDashboardPeriod || 'all');
  if (activeDashboardPeriod === 'custom') {
    if (activeDashboardFrom) qs.set('from', activeDashboardFrom);
    if (activeDashboardTo) qs.set('to', activeDashboardTo);
  }
  const res = await api(`/api/dashboard/kpis?${qs.toString()}`);
  if (!res.success || !res.kpis) return;

  const k = res.kpis;
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };

  setTxt('kpiCaJour', Number(k.ca_jour_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiCaMois', Number(k.ca_mois_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiAcomptesEnCours', Number(k.total_acomptes_en_cours || 0).toLocaleString() + ' FCFA');
  setTxt('dashPeriodBadge', k.period_label || 'Cumul Global');

  // 1. Total Vendu
  setTxt('kpiDashVendu', Number(k.total_vendu_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiDashVenduSub', `${k.ventes_periode_count || 0} vente(s) • Encaissé : ${Number(k.total_encaisse_ventes_fcfa || 0).toLocaleString()} F • Reste : ${Number(k.total_reste_clients_periode_fcfa || 0).toLocaleString()} F`);

  // 2. Coût Marchandises & Transport
  setTxt('kpiDashCout', Number(k.cout_total_ventes_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiDashCoutSub', `Stock : ${Number(k.cout_achat_stock_fcfa || 0).toLocaleString()} F • Fourn. : ${Number(k.cout_achat_commandes_fcfa || 0).toLocaleString()} F • Transp. : ${Number(k.frais_transport_fcfa || 0).toLocaleString()} F`);

  // 3. Marge Brute
  const margeBrute = Number(k.marge_brute_fcfa || 0);
  const elMarge = document.getElementById('kpiDashMarge');
  if (elMarge) {
    elMarge.innerText = `${margeBrute >= 0 ? '+' : ''}${margeBrute.toLocaleString()} FCFA`;
    elMarge.style.color = margeBrute >= 0 ? '#0f766e' : '#dc2626';
  }
  setTxt('kpiDashMargeSub', `Taux : ${Number(k.marge_taux_pct || 0).toLocaleString('fr-FR')}% • Matérialisée (soldées) : ${Number(k.marge_materialisee_fcfa || 0).toLocaleString()} F`);

  // 4. Dépenses & Charges
  setTxt('kpiDashDepenses', Number(k.total_depenses_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiDashDepensesSub', `Exploit. : ${Number(k.depenses_exploitation_fcfa || 0).toLocaleString()} F • Caisse : ${Number(k.depenses_caisse_fcfa || 0).toLocaleString()} F • Comm. ventes : ${Number(k.commissions_ventes_fcfa || 0).toLocaleString()} F`);

  // 5. Résultat Net d'Exploitation
  const resNet = Number(k.resultat_net_fcfa || 0);
  const elResNet = document.getElementById('kpiDashResultatNet');
  if (elResNet) {
    elResNet.innerText = `${resNet >= 0 ? '+' : ''}${resNet.toLocaleString()} FCFA`;
    elResNet.style.color = resNet >= 0 ? '#15803d' : '#dc2626';
  }
  setTxt('kpiDashResultatNetSub', resNet >= 0 ? 'Bénéfice net (Marge − Charges − Comm.)' : 'Déficit sur la période (Marge − Charges)');

  // 6. Position Globale Actuelle (Stock & Créances)
  setTxt('kpiValeurStock', Number(k.valeur_stock_achat_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiDashPositionSub', `Créances clients : ${Number(k.total_creances_clients_fcfa || 0).toLocaleString()} F • Dettes fourn. : ${Number(k.total_dettes_fournisseurs_fcfa || 0).toLocaleString()} F`);

  // Tableau 1 : Encaissements par canal
  const tbodyPay = document.getElementById('tbodyDashboardPayments');
  if (tbodyPay) {
    tbodyPay.innerHTML = '';
    const modes = [
      { key: 'especes', label: 'Espèces (Caisse boutique)' },
      { key: 'momo', label: 'MTN Mobile Money' },
      { key: 'orange_money', label: 'Orange Money' },
      { key: 'virement', label: 'Virement Bancaire' },
      { key: 'cheque', label: 'Chèque' },
      { key: 'credit', label: 'Reste à solder clients (Crédits/Avances)' }
    ];
    const totalAll = Object.values(k.encaissements_par_mode || {}).reduce((a, b) => a + (Number(b) || 0), 0) || 1;
    modes.forEach(m => {
      const val = Number((k.encaissements_par_mode && k.encaissements_par_mode[m.key]) || 0);
      if (val === 0 && (m.key === 'cheque' || m.key === 'virement')) return;
      const part = Math.round((val / totalAll) * 100);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${m.label}</strong></td>
        <td style="text-align:right; font-weight:700; color:${m.key === 'credit' && val > 0 ? '#dc2626' : '#0f172a'};">${val.toLocaleString()} FCFA</td>
        <td style="text-align:right;">${part}%</td>
      `;
      tbodyPay.appendChild(tr);
    });
  }

  // Tableau 2 : Dépenses par catégorie
  const tbodyExp = document.getElementById('tbodyDashboardExpenses');
  if (tbodyExp) {
    const expRows = Array.isArray(k.depenses_par_categorie) ? k.depenses_par_categorie : [];
    if (expRows.length === 0) {
      tbodyExp.innerHTML = '<tr><td colspan="3" style="text-align:center; padding:18px; color:#64748b;">Aucune dépense ou charge enregistrée sur cette période.</td></tr>';
    } else {
      tbodyExp.innerHTML = expRows.map(r => `
        <tr>
          <td><strong>${escapeDialogHtml(r.label || r.categorie)}</strong></td>
          <td style="text-align:center;"><span class="status-pill gray">${r.count || 0}</span></td>
          <td style="text-align:right; font-weight:700; color:#dc2626;">${Number(r.montant || 0).toLocaleString()} F</td>
        </tr>
      `).join('');
    }
  }

  // Tableau 3 : Top Articles (CA & Marge)
  const tbodyTop = document.getElementById('tbodyDashboardTopProducts');
  if (tbodyTop) {
    const topRows = Array.isArray(k.top_products) ? k.top_products : [];
    if (topRows.length === 0) {
      tbodyTop.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:18px; color:#64748b;">Aucune vente d\'article sur cette période.</td></tr>';
    } else {
      tbodyTop.innerHTML = topRows.map(p => {
        const qtyStr = p.is_tile_m2 && p.surface_m2 > 0
          ? `${p.quantite} ctn <div style="font-size:10px; color:#64748b;">(${formatM2Value(p.surface_m2)} m²)</div>`
          : `${p.quantite} ${escapeDialogHtml(p.unite || '')}`;
        return `
          <tr>
            <td>
              ${p.product_id ? renderProductLink(p.product_id, p.name) : `<strong>${escapeDialogHtml(p.name)}</strong>`}
              ${p.format ? `<div style="font-size:10px; color:#64748b;">${escapeDialogHtml(p.format)}</div>` : ''}
            </td>
            <td style="text-align:center;">${qtyStr}</td>
            <td style="text-align:right; font-weight:700;">${Number(p.ca_fcfa || 0).toLocaleString()} F</td>
            <td style="text-align:right; font-weight:700; color:${Number(p.marge_fcfa) >= 0 ? '#0f766e' : '#dc2626'};">${Number(p.marge_fcfa) >= 0 ? '+' : ''}${Number(p.marge_fcfa || 0).toLocaleString()} F</td>
          </tr>
        `;
      }).join('');
    }
  }

  // Tableau 4 : Dernières Ventes & Marges de la période
  const tbodySales = document.getElementById('tbodyDashboardRecentSales');
  if (tbodySales) {
    const sRows = Array.isArray(k.recent_sales) ? k.recent_sales : [];
    if (sRows.length === 0) {
      tbodySales.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:18px; color:#64748b;">Aucune vente sur cette période.</td></tr>';
    } else {
      tbodySales.innerHTML = sRows.map(s => `
        <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${s.id}' })" title="Double-cliquer pour ouvrir la fiche vente">
          <td>
            ${renderSaleLink(s.id, s.invoice_number)}
            <div style="font-size:10.5px; color:#64748b;">${escapeDialogHtml(s.client_name || 'Client Comptoir')} • ${s.date ? new Date(s.date).toLocaleDateString('fr-FR') : ''}</div>
          </td>
          <td style="text-align:right; font-weight:700;">${Number(s.total_ttc || 0).toLocaleString()} F</td>
          <td style="text-align:right; color:#64748b;">${Number(s.cout_total || 0).toLocaleString()} F</td>
          <td style="text-align:right; font-weight:700; color:${Number(s.marge_fcfa) >= 0 ? '#0f766e' : '#dc2626'};">${Number(s.marge_fcfa) >= 0 ? '+' : ''}${Number(s.marge_fcfa || 0).toLocaleString()} F</td>
        </tr>
      `).join('');
    }
  }
}

// ====================================================================
// 7. MODULE DEVIS & FACTURES PROFORMAS (ACCESSIBLE À TOUS LES EMPLOYÉS)
// ====================================================================
let modalQuoteItems = [];

async function loadQuotes() {
  const res = await api('/api/quotes');
  if (res.success && res.quotes) {
    quotesList = res.quotes;
    quotesTableCtrl.setData(quotesList);
  }
}

function openNewQuoteModal() {
  // Unifié avec l'écran Vente & Comptoir (mode Devis) pour éviter toute duplication de formulaire
  startQuoteInPos();
}

function closeNewQuoteModal() {
  document.getElementById('modalNewQuote').style.display = 'none';
}

function onQuoteClientChange() {
  const selId = document.getElementById('quoteClientSelect').value;
  if (!selId) return;
  const c = resolveSelectedBuyerObject(selId);
  if (c) {
    document.getElementById('quoteClientName').value = c.name;
    document.getElementById('quoteClientPhone').value = c.phone || '';
    document.getElementById('quoteClientCity').value = c.city || 'Douala';
  }
}

function onQuoteProductSelectChange() {
  const pId = document.getElementById('quoteProductSelect').value;
  if (!pId) return;

  if (pId === 'SRV-TRANSPORT') {
    document.getElementById('quoteProductPrice').value = 15000;
    return;
  }
  if (pId === 'SRV-DECOUPE') {
    document.getElementById('quoteProductPrice').value = 5000;
    return;
  }

  const p = productsList.find(pr => pr.id === pId);
  if (p) {
    document.getElementById('quoteProductPrice').value = p.prix_vente_ht || Math.round(p.prix_vente_ttc / 1.1925);
  }
}

function addQuoteItemLine() {
  const pId = document.getElementById('quoteProductSelect').value;
  const qty = Number(document.getElementById('quoteProductQty').value) || 0;
  const puHt = Number(document.getElementById('quoteProductPrice').value) || 0;

  if (!pId) {
    showAppToast("Article requis", "Veuillez sélectionner un article ou une prestation.", "warning");
    return;
  }
  if (qty <= 0) {
    showAppToast("Quantité invalide", "Veuillez indiquer une quantité valide supérieure à 0.", "warning");
    return;
  }
  if (puHt < 0) {
    showAppToast("Prix invalide", "Le prix unitaire ne peut pas être négatif.", "warning");
    return;
  }

  let item = null;
  if (pId === 'SRV-TRANSPORT') {
    item = {
      product_id: 'SRV-TRANSPORT',
      name: 'Transport & Livraison Chantier (Camion/Tricycle)',
      format: 'Prestation',
      code: 'SRV-TR',
      quantite: qty,
      prix_unitaire_ht: puHt,
      unite_vente: 'course'
    };
  } else if (pId === 'SRV-DECOUPE') {
    item = {
      product_id: 'SRV-DECOUPE',
      name: 'Découpe et Façonnage Tôles / Carreaux',
      format: 'Prestation',
      code: 'SRV-DEC',
      quantite: qty,
      prix_unitaire_ht: puHt,
      unite_vente: 'forfait'
    };
  } else {
    const p = productsList.find(pr => pr.id === pId);
    if (!p) return;
    item = {
      product_id: p.id,
      name: p.name,
      format: p.format || p.epaisseur || p.code,
      code: p.code,
      quantite: qty,
      prix_unitaire_ht: puHt,
      unite_vente: p.unite_vente || 'unité'
    };
  }

  modalQuoteItems.push(item);

  // Reset fields for next item
  document.getElementById('quoteProductSelect').value = '';
  document.getElementById('quoteProductQty').value = '1';
  document.getElementById('quoteProductPrice').value = '';

  renderQuoteItemsTable();
  recalcQuoteTotals();
}

function removeQuoteItemLine(idx) {
  modalQuoteItems.splice(idx, 1);
  renderQuoteItemsTable();
  recalcQuoteTotals();
}

function renderQuoteItemsTable() {
  const tbody = document.getElementById('tbodyQuoteItems');
  tbody.innerHTML = '';

  if (modalQuoteItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#94a3b8; padding:16px;">Aucun article ajouté au devis. Utilisez la barre verte ci-dessus pour ajouter des matériaux.</td></tr>`;
    return;
  }

  modalQuoteItems.forEach((it, idx) => {
    const tr = document.createElement('tr');
    const lineTotal = Number(it.prix_unitaire_ht) * Number(it.quantite);
    tr.innerHTML = `
      <td><strong>${escapeDialogHtml(it.name)}</strong>${renderProductRefBadge(getProductRefCode(it))}</td>
      <td>${it.format || '-'}</td>
      <td>${it.quantite} ${it.unite_vente || ''}</td>
      <td style="text-align:right;">${Number(it.prix_unitaire_ht).toLocaleString()} F</td>
      <td style="text-align:right;"><strong>${lineTotal.toLocaleString()} F</strong></td>
      <td>
        <button class="btn btn-sm btn-danger" onclick="removeQuoteItemLine(${idx})">
          <i class="fa-solid fa-trash"></i>
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function recalcQuoteTotals() {
  let totalHt = 0;
  modalQuoteItems.forEach(it => {
    totalHt += (Number(it.prix_unitaire_ht) * Number(it.quantite));
  });

  const remise = Number(document.getElementById('quoteDiscountInput').value) || 0;
  const netHt = Math.max(0, totalHt - remise);
  const tvaRate = companySettings && companySettings.tva_active ? (companySettings.tva_rate || 19.25) : 0;
  const tvaMontant = Math.round(netHt * (tvaRate / 100));
  const totalTtc = netHt + tvaMontant;
  document.getElementById('quoteTotalHt').innerText = totalHt.toLocaleString() + ' FCFA';
  document.getElementById('quoteDiscountDisplay').innerText = '- ' + remise.toLocaleString() + ' FCFA';
  document.getElementById('quoteTvaDisplay').innerText = tvaMontant.toLocaleString() + ' FCFA';
  document.getElementById('quoteTotalTtc').innerText = totalTtc.toLocaleString() + ' FCFA';
}

async function submitNewQuote() {
  if (modalQuoteItems.length === 0) {
    showAppToast("Devis vide", "Veuillez ajouter au moins un article ou une prestation au devis.", "warning");
    return;
  }

  let clientName = document.getElementById('quoteClientName').value.trim();
  if (!clientName) {
    clientName = "Client Comptoir Particulier";
  }
  const clientPhone = document.getElementById('quoteClientPhone').value.trim();
  const clientCity = document.getElementById('quoteClientCity').value.trim();
  const validityDays = Number(document.getElementById('quoteValiditySelect').value) || 15;
  const remise = Number(document.getElementById('quoteDiscountInput').value) || 0;
  const motifRemise = document.getElementById('quoteDiscountMotif').value.trim();
  const notes = document.getElementById('quoteNotesInput').value.trim();

  if (remise > 0 && !motifRemise) {
    showAppToast("Motif requis", "Veuillez indiquer le motif de la réduction accordée sur ce devis.", "warning");
    return;
  }

  const payload = {
    client: {
      name: clientName,
      phone: clientPhone,
      city: clientCity
    },
    items: modalQuoteItems,
    remise_globale_fcfa: remise,
    motif_remise: motifRemise,
    observations: notes,
    validite_jours: validityDays
  };

  const res = await api('/api/quotes', 'POST', payload);
  if (res.success && res.quote) {
    closeNewQuoteModal();
    await loadQuotes();
    viewPrintReceipt('quote', res.quote);
  } else {
    showAppToast("Erreur devis", res.message || "Erreur lors de la création du devis.", "error", 4500);
  }
}

async function convertQuoteToSale(quoteId) {
  const quote = quotesList.find(q => q.id === quoteId || q.quote_number === quoteId);
  if (!quote) return;

  const ok = await openAppConfirmDialog({
    title: `Charger le devis ${quote.quote_number}`,
    message: `Voulez-vous charger les articles du devis ${quote.quote_number} dans la Vente Directe au comptoir ?`,
    confirmText: 'Charger dans la Caisse',
    variant: 'primary',
    icon: 'fa-cart-arrow-down'
  });
  if (!ok) return;

  // Clear current POS cart and load quote items
  currentPosCart = [];
  quote.items.forEach(it => {
    currentPosCart.push({
      product_id: it.product_id,
      name: it.name || it.designation,
      format: it.format || it.code || '',
      prix_unitaire_ht: it.prix_unitaire_ht,
      prix_unitaire_ttc: Math.round(it.prix_unitaire_ht * 1.1925),
      quantite: it.quantite,
      unite_vente: it.unite_vente || 'unité'
    });
  });

  // Switch to POS screen
  switchTab('tab-pos');
  renderCart();
  if (quote.remise_fcfa > 0) {
    document.getElementById('posDiscountInput').value = quote.remise_fcfa;
    document.getElementById('posDiscountMotif').value = quote.motif_remise || 'Remise transférée du devis ' + quote.quote_number;
    updateCartTotals();
  }
  showAppToast("Devis transféré", `Articles du devis ${quote.quote_number} chargés avec succès dans la Vente Directe.`, "success", 4000);
}

async function convertQuoteToOrder(quoteId) {
  const quote = quotesList.find(q => q.id === quoteId || q.quote_number === quoteId);
  if (!quote) return;

  // Switch to orders tab and open order modal with prefilled data
  switchTab('tab-orders');
  openNewOrderModal();

  // Prefill order items from quote
  modalOrderItems = quote.items.map(it => ({
    product_id: it.product_id,
    designation: it.name || it.designation,
    format: it.format || '',
    quantite: it.quantite,
    prix_unitaire_ht: it.prix_unitaire_ht,
    prix_unitaire_ttc: Math.round(it.prix_unitaire_ht * 1.1925)
  }));
  renderModalOrderItems();
  recalcOrderTotals();

  if (quote.remise_fcfa > 0) {
    document.getElementById('orderDiscountInput').value = quote.remise_fcfa;
    document.getElementById('orderDiscountMotif').value = quote.motif_remise || 'Remise issue du devis ' + quote.quote_number;
    recalcOrderTotals();
  }
  document.getElementById('orderNotes').value = `Converti depuis le devis ${quote.quote_number}. ${quote.observations || ''}`;
}

// ====================================================================
// 8. MODULE COMPTABILITÉ & GRAND LIVRE DE TRÉSORERIE (ENTRÉES & SORTIES)
// ====================================================================
let accountingEntriesList = [];

async function refreshFinanceViews() {
  const tasks = [];
  if (document.getElementById('tab-entrees')?.classList.contains('active')) tasks.push(loadEntreesTab());
  if (document.getElementById('tab-depenses')?.classList.contains('active')) tasks.push(loadExpensesTab());
  if (isPartnerOrHigherUser()) {
    tasks.push(loadActionnariatTab(), loadAccounting());
    if (!document.getElementById('tab-depenses')?.classList.contains('active')) tasks.push(loadExpensesTab());
  }
  if (tasks.length) await Promise.all(tasks);
}

async function loadAccounting() {
  const scopeFilter = document.getElementById('filterAccScope')?.value || 'general';
  const typeFilter = document.getElementById('filterAccType')?.value || '';
  const compteFilter = document.getElementById('filterAccCompte')?.value || '';
  const searchFilter = document.getElementById('searchAccountingInput')?.value || '';

  let query = [`scope=${encodeURIComponent(scopeFilter)}`];
  if (typeFilter) query.push(`type=${encodeURIComponent(typeFilter)}`);
  if (compteFilter) query.push(`compte=${encodeURIComponent(compteFilter)}`);
  if (searchFilter) query.push(`search=${encodeURIComponent(searchFilter)}`);
  const qs = query.length ? '?' + query.join('&') : '';

  const [resEntries, resSummary] = await Promise.all([
    api(`/api/accounting/entries${qs}`),
    api('/api/accounting/summary')
  ]);

  if (resSummary.success) {
    const isConsolidated = scopeFilter === 'all';
    const entreesFcfa = isConsolidated ? resSummary.total_entrees_fcfa : resSummary.general_entrees_fcfa;
    const entreesEur = isConsolidated ? resSummary.total_entrees_eur : resSummary.general_entrees_eur;
    const sortiesFcfa = isConsolidated ? resSummary.total_sorties_fcfa : resSummary.general_sorties_fcfa;
    const sortiesEur = isConsolidated ? resSummary.total_sorties_eur : resSummary.general_sorties_eur;

    const elEnt = document.getElementById('kpiAccTotalEntrees');
    const elEntEur = document.getElementById('kpiAccTotalEntreesEur');
    const elSor = document.getElementById('kpiAccTotalSorties');
    const elSorEur = document.getElementById('kpiAccTotalSortiesEur');
    if (elEnt) elEnt.innerText = Number(entreesFcfa || 0).toLocaleString() + ' FCFA';
    if (elEntEur) elEntEur.innerText = Number(entreesEur || 0).toLocaleString() + ' €';
    if (elSor) elSor.innerText = Number(sortiesFcfa || 0).toLocaleString() + ' FCFA';
    if (elSorEur) elSorEur.innerText = Number(sortiesEur || 0).toLocaleString() + ' €';

    const tresoLiquide = Number(resSummary.tresorerie_liquide_fcfa || 0);
    const elSolde = document.getElementById('kpiAccSoldeNet');
    if (elSolde) {
      elSolde.innerText = tresoLiquide.toLocaleString() + ' FCFA';
      elSolde.style.color = tresoLiquide >= 0 ? '#059669' : '#dc2626';
    }
    const elSoldeEur = document.getElementById('kpiAccSoldeNetEur');
    if (elSoldeEur) elSoldeEur.innerText = Number(resSummary.tresorerie_liquide_eur || 0).toLocaleString() + ' €';

    // Soldes par compte de trésorerie (Comptabilité Générale)
    const cp = resSummary.soldes_par_compte || {};
    const compBox = document.getElementById('kpiAccComptesDetails');
    if (compBox) {
      compBox.innerHTML = `
        <div>💵 Caisse Espèces : <strong>${(cp.caisse_especes || 0).toLocaleString()} F</strong></div>
        <div>📱 MTN MoMo : <strong>${(cp.momo || 0).toLocaleString()} F</strong></div>
        <div>🟠 Orange Money : <strong>${(cp.orange_money || 0).toLocaleString()} F</strong></div>
        <div>🏦 Afriland First Bank : <strong>${(cp.banque_afriland || 0).toLocaleString()} F</strong></div>
        <div>🏦 Banque BICEC : <strong>${(cp.banque_bicec || 0).toLocaleString()} F</strong></div>
      `;
    }
  }

  if (resEntries.success && resEntries.entries) {
    accountingEntriesList = resEntries.entries;
    accountingTableCtrl.setData(accountingEntriesList);
  }

  // S'assurer que les partenaires sont chargés pour les sélecteurs modaux
  if (!partnersAccountingData) {
    await loadPartnersAccounting();
  }
}

async function loadActionnariatTab() {
  await loadPartnersAccounting();
  await loadShareholdersLedger();
}

async function loadShareholdersLedger() {
  const partnerId = document.getElementById('filterShPartner')?.value || '';
  const typeFilter = document.getElementById('filterShType')?.value || '';

  const query = ['scope=shareholders'];
  if (partnerId) query.push(`partner_id=${encodeURIComponent(partnerId)}`);
  if (typeFilter) query.push(`type=${encodeURIComponent(typeFilter)}`);

  const res = await api(`/api/accounting/entries?${query.join('&')}`);
  if (!res.success) return;

  const entries = res.entries || [];
  const badge = document.getElementById('shareholderLedgerCountBadge');
  if (badge) badge.innerText = `${entries.length} mouvement(s)`;

  const tbody = document.getElementById('tbodyShareholderMovements');
  if (!tbody) return;

  const partners = (partnersAccountingData && partnersAccountingData.partners) ? partnersAccountingData.partners : [];
  const eurRate = companySettings ? (Number(companySettings.eur_rate) || 655.957) : 655.957;
  const isSuperAdmin = isPlatformAdminUser();

  if (entries.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:18px; color:#64748b;">Aucun mouvement actionnaire enregistré pour ce filtre.</td></tr>';
    return;
  }

  tbody.innerHTML = entries.map(e => {
    const isAnnule = e.statut === 'ANNULE';
    const isRemb = e.categorie === 'REMBOURSEMENT_ASSOCIE';
    const isDirect = e.type === 'SORTIE' && !isRemb;
    const matchedPartner = partners.find(p => p.id === e.partner_id || (p.cca_account && p.cca_account === e.compte));
    const partnerLabel = matchedPartner ? matchedPartner.name : (e.tiers || 'Actionnaire');

    const natureBadge = isAnnule
      ? '<span class="status-pill red">Annulé</span>'
      : (isRemb
        ? '<span class="status-pill amber">↩️ Remboursement CCA</span>'
        : (isDirect
          ? '<span class="status-pill purple">🧾 Dépense Directe CCA</span>'
          : '<span class="status-pill green">💰 Apport Trésorerie (+)</span>'));

    const montant = Number(e.montant || 0);
    const safeLib = String(e.libelle || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');

    return `
      <tr>
        <td><small>${e.date ? new Date(e.date).toLocaleDateString('fr-FR') : '-'}</small></td>
        <td><strong style="color:#0b2545;">${e.numero_ecriture || '-'}</strong></td>
        <td><strong>${partnerLabel}</strong></td>
        <td>${natureBadge}</td>
        <td>
          <strong style="${isAnnule ? 'text-decoration:line-through; color:#94a3b8;' : ''}">${e.libelle || '-'}</strong>
          ${e.reference_piece ? `<br><small style="color:#64748b;">Réf: ${e.reference_piece}</small>` : ''}
        </td>
        <td><small>${e.compte_label || e.compte || '-'}</small></td>
        <td style="text-align:right; font-weight:800; color:${isAnnule ? '#94a3b8' : (isRemb ? '#dc2626' : '#059669')};">
          ${isRemb ? '-' : '+'}${montant.toLocaleString()} F
        </td>
        <td style="text-align:center;">
          ${!isAnnule && isSuperAdmin ? `
            <div style="display:flex; gap:4px; justify-content:center;">
              <button type="button" class="btn btn-sm btn-primary" style="padding:2px 7px; font-size:10.5px;" onclick="editPartnerContributionAmount('${e.id}', ${montant}, '${safeLib}')" title="Modifier le montant (Super Admin)">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button type="button" class="btn btn-sm btn-secondary" style="padding:2px 7px; font-size:10.5px;" onclick="deleteAccountingEntry('${e.id}')" title="Annuler cette écriture">
                <i class="fa-solid fa-ban text-danger"></i>
              </button>
            </div>
          ` : (isAnnule ? '<span class="status-pill red">Annulé</span>' : '<span style="font-size:11px; color:#94a3b8;" title="Lecture seule"><i class="fa-solid fa-lock"></i></span>')}
        </td>
      </tr>
    `;
  }).join('');
}

let activeEntreesPeriod = 'all';
let activeEntreesFrom = '';
let activeEntreesTo = '';

function setEntreesPeriod(period) {
  activeEntreesPeriod = period || 'all';
  if (activeEntreesPeriod !== 'custom') {
    activeEntreesFrom = '';
    activeEntreesTo = '';
  }
  document.querySelectorAll('#entreesPeriodPills .dash-period-pill').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-period') === activeEntreesPeriod);
  });
  loadEntreesTab();
}

function applyEntreesCustomDates() {
  const f = document.getElementById('entreesCustomFrom')?.value || '';
  const t = document.getElementById('entreesCustomTo')?.value || '';
  if (!f && !t) { setEntreesPeriod('all'); return; }
  activeEntreesPeriod = 'custom';
  activeEntreesFrom = f;
  activeEntreesTo = t;
  document.querySelectorAll('#entreesPeriodPills .dash-period-pill').forEach(btn => btn.classList.remove('active'));
  loadEntreesTab();
}

async function loadEntreesTab() {
  const btnOtherIn = document.getElementById('btnNewOtherInflow');
  if (btnOtherIn) btnOtherIn.style.display = hasPermission('accounting.view') ? 'inline-flex' : 'none';

  const search = document.getElementById('searchEntreesInput')?.value || '';
  const source = document.getElementById('filterEntreesSource')?.value || '';
  const mode = document.getElementById('filterEntreesMode')?.value || '';

  const qs = new URLSearchParams();
  qs.set('period', activeEntreesPeriod || 'all');
  if (activeEntreesPeriod === 'custom') {
    if (activeEntreesFrom) qs.set('from', activeEntreesFrom);
    if (activeEntreesTo) qs.set('to', activeEntreesTo);
  }
  if (source) qs.set('source', source);
  if (mode) qs.set('mode', mode);
  if (search) qs.set('search', search);

  const res = await api(`/api/cashflow/entrees?${qs.toString()}`);
  if (!res || !res.success) return;

  const s = res.summary || {};
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setTxt('kpiEntreesTotal', Number(s.total_entrees_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiEntreesTotalSub', `${s.count || 0} encaissement(s) • ${res.period_label || ''}`);
  setTxt('kpiEntreesVentes', Number(s.ventes_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiEntreesVentesSub', `${s.ventes_count || 0} encaissement(s) vente/avance`);
  setTxt('kpiEntreesCredits', Number(s.credits_mensualites_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiEntreesAutres', Number(s.autres_recettes_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiEntreesResteSub', `Reste à encaisser ventes : ${Number(s.reste_a_encaisser_periode_fcfa || 0).toLocaleString()} F`);

  const items = res.items || [];
  entreesAllItems = items;
  entreesCurrentPage = 1;
  setTxt('entreesCountBadge', `${items.length} entrée(s) • ${Number(s.filtered_total_fcfa || 0).toLocaleString()} F`);
  renderEntreesPage();
}

let entreesAllItems = [];
let entreesCurrentPage = 1;
let entreesPageSize = 25;

function onEntreesPageSizeChange() {
  entreesPageSize = parseInt(document.getElementById('pageSizeEntreesSelect')?.value || '25', 10) || 25;
  entreesCurrentPage = 1;
  renderEntreesPage();
}

function goToEntreesPage(p) {
  const totalPages = Math.max(1, Math.ceil(entreesAllItems.length / entreesPageSize));
  entreesCurrentPage = Math.max(1, Math.min(totalPages, p));
  renderEntreesPage();
}

function renderCashflowPaginationBar(infoId, btnsId, total, page, pageSize, goFnName, unitLabel) {
  const infoEl = document.getElementById(infoId);
  const btnsEl = document.getElementById(btnsId);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  if (infoEl) infoEl.innerText = `Affichage ${start} à ${end} sur ${total} ${unitLabel}`;
  if (!btnsEl) return;
  if (totalPages <= 1) {
    btnsEl.innerHTML = '';
    return;
  }
  const btns = [];
  btns.push(`<button type="button" class="btn btn-sm btn-secondary" ${page <= 1 ? 'disabled' : ''} onclick="${goFnName}(${page - 1})"><i class="fa-solid fa-chevron-left"></i></button>`);
  const windowStart = Math.max(1, page - 2);
  const windowEnd = Math.min(totalPages, page + 2);
  if (windowStart > 1) {
    btns.push(`<button type="button" class="btn btn-sm btn-secondary" onclick="${goFnName}(1)">1</button>`);
    if (windowStart > 2) btns.push(`<span style="padding:0 4px; color:#64748b;">…</span>`);
  }
  for (let i = windowStart; i <= windowEnd; i++) {
    btns.push(`<button type="button" class="btn btn-sm ${i === page ? 'btn-primary' : 'btn-secondary'}" onclick="${goFnName}(${i})">${i}</button>`);
  }
  if (windowEnd < totalPages) {
    if (windowEnd < totalPages - 1) btns.push(`<span style="padding:0 4px; color:#64748b;">…</span>`);
    btns.push(`<button type="button" class="btn btn-sm btn-secondary" onclick="${goFnName}(${totalPages})">${totalPages}</button>`);
  }
  btns.push(`<button type="button" class="btn btn-sm btn-secondary" ${page >= totalPages ? 'disabled' : ''} onclick="${goFnName}(${page + 1})"><i class="fa-solid fa-chevron-right"></i></button>`);
  btnsEl.innerHTML = btns.join('');
}

function renderEntreesPage() {
  const tbody = document.getElementById('tbodyEntreesList');
  if (!tbody) return;
  const total = entreesAllItems.length;
  renderCashflowPaginationBar('paginationEntreesInfo', 'paginationEntreesBtns', total, entreesCurrentPage, entreesPageSize, 'goToEntreesPage', 'paiement(s)');
  if (total === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:22px; color:#64748b;">Aucune entrée enregistrée pour cette période / ce filtre.</td></tr>';
    return;
  }
  const startIdx = (entreesCurrentPage - 1) * entreesPageSize;
  const pageItems = entreesAllItems.slice(startIdx, startIdx + entreesPageSize);

  tbody.innerHTML = pageItems.map(it => {
    const dt = it.date ? new Date(it.date).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
    const pillColor = it.source === 'VENTE' ? 'green' : (it.source === 'AUTRE_RECETTE' ? 'purple' : 'blue');
    const refHtml = it.sale_id ? renderSaleLink(it.sale_id, it.reference) : `<strong>${escapeDialogHtml(it.reference || '-')}</strong>`;
    const tiersHtml = it.client_id ? renderClientLink(it.client_id, it.tiers) : renderEntityTiersLink(it.tiers);
    const rowClick = it.sale_id ? `class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${escapeHtmlAttr(it.sale_id)}' })" title="Double-cliquer pour ouvrir la fiche vente"` : '';
    return `
      <tr ${rowClick}>
        <td><small>${dt}</small></td>
        <td><span class="status-pill ${pillColor}">${escapeDialogHtml(it.source_label || 'Entrée')}</span></td>
        <td>${refHtml}</td>
        <td>${tiersHtml}</td>
        <td>
          <span>${escapeDialogHtml(it.libelle || '-')}</span>
          ${it.reste_facture > 0 ? `<div style="font-size:10.5px; color:#b45309;">Reste client : ${Number(it.reste_facture).toLocaleString()} F</div>` : ''}
        </td>
        <td><small><strong>${escapeDialogHtml(it.mode_label || 'Espèces')}</strong></small></td>
        <td style="text-align:right; font-weight:800; color:#15803d; white-space:nowrap;">+ ${Number(it.montant || 0).toLocaleString()} F</td>
        <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">
          ${it.sale_id ? `
            <button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px; margin-right:2px;" onclick="navigateTo('sale-detail', { id: '${escapeHtmlAttr(it.sale_id)}' })" title="Ouvrir la Fiche Vente">
              <i class="fa-solid fa-eye"></i>
            </button>
            <button type="button" class="btn btn-sm btn-outline-secondary" style="padding:2px 6px; font-size:11px;" onclick="printSaleById('${escapeHtmlAttr(it.sale_id)}')" title="Imprimer le reçu">
              <i class="fa-solid fa-receipt"></i>
            </button>
          ` : (it.entry_id && isDirectorOrHigherUser() ? `
            <button type="button" class="btn btn-sm btn-secondary" style="padding:2px 6px; font-size:11px;" onclick="deleteAccountingEntry('${escapeHtmlAttr(it.entry_id)}')" title="Annuler cette écriture">
              <i class="fa-solid fa-ban text-danger"></i>
            </button>
          ` : '<span style="color:#94a3b8; font-size:11px;">—</span>')}
        </td>
      </tr>
    `;
  }).join('');
}

let activeSortiesPeriod = 'all';
let activeSortiesFrom = '';
let activeSortiesTo = '';

function setSortiesPeriod(period) {
  activeSortiesPeriod = period || 'all';
  if (activeSortiesPeriod !== 'custom') {
    activeSortiesFrom = '';
    activeSortiesTo = '';
  }
  document.querySelectorAll('#sortiesPeriodPills .dash-period-pill').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-period') === activeSortiesPeriod);
  });
  loadExpensesTab();
}

function applySortiesCustomDates() {
  const f = document.getElementById('sortiesCustomFrom')?.value || '';
  const t = document.getElementById('sortiesCustomTo')?.value || '';
  if (!f && !t) { setSortiesPeriod('all'); return; }
  activeSortiesPeriod = 'custom';
  activeSortiesFrom = f;
  activeSortiesTo = t;
  document.querySelectorAll('#sortiesPeriodPills .dash-period-pill').forEach(btn => btn.classList.remove('active'));
  loadExpensesTab();
}

async function loadExpensesTab() {
  const btnUnifExp = document.getElementById('btnNewUnifiedExpense');
  if (btnUnifExp) {
    const canAddExp = isDirectorOrHigherUser() || isPartnerOrHigherUser() || hasPermission('accounting.view') || hasPermission('caisse.manage') || hasPermission('pos.sell');
    btnUnifExp.style.display = canAddExp ? 'inline-flex' : 'none';
  }

  const search = document.getElementById('searchExpensesInput')?.value || '';
  const source = document.getElementById('filterExpSource')?.value || '';
  const mode = document.getElementById('filterExpCompte')?.value || '';

  const qs = new URLSearchParams();
  qs.set('period', activeSortiesPeriod || 'all');
  if (activeSortiesPeriod === 'custom') {
    if (activeSortiesFrom) qs.set('from', activeSortiesFrom);
    if (activeSortiesTo) qs.set('to', activeSortiesTo);
  }
  if (source) qs.set('source', source);
  if (mode) qs.set('mode', mode);
  if (search) qs.set('search', search);

  const res = await api(`/api/cashflow/sorties?${qs.toString()}`);
  if (!res || !res.success) return;

  const s = res.summary || {};
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setTxt('kpiExpTotal', Number(s.total_sorties_fcfa || 0).toLocaleString() + ' FCFA');
  setTxt('kpiExpTotalSub', `${s.count || 0} sortie(s) • ${res.period_label || ''}`);
  setTxt('kpiExpFournTransp', Number(s.fournisseurs_transport_fcfa || 0).toLocaleString() + ' FCFA');
  const chargesEtCaisse = (Number(s.charges_exploitation_fcfa) || 0) + (Number(s.depenses_caisse_fcfa) || 0);
  setTxt('kpiExpChargesCaisse', chargesEtCaisse.toLocaleString() + ' FCFA');
  setTxt('kpiExpChargesSub', `Exploit. : ${Number(s.charges_exploitation_fcfa || 0).toLocaleString()} F • Caisse : ${Number(s.depenses_caisse_fcfa || 0).toLocaleString()} F`);
  setTxt('kpiExpCommissions', Number(s.commissions_fcfa || 0).toLocaleString() + ' FCFA');

  const items = res.items || [];
  sortiesAllItems = items;
  sortiesCurrentPage = 1;
  window._sortiesExpensesCache = items
    .filter(it => it && it.cash_expense_id)
    .map(it => ({
      id: it.cash_expense_id,
      montant: it.montant,
      motif: it.libelle,
      beneficiaire: it.tiers,
      categorie: it.categorie
    }));
  setTxt('expensesCountBadge', `${items.length} sortie(s) • ${Number(s.filtered_total_fcfa || 0).toLocaleString()} F`);
  renderSortiesPage();
}

let sortiesAllItems = [];
let sortiesCurrentPage = 1;
let sortiesPageSize = 25;

function onSortiesPageSizeChange() {
  sortiesPageSize = parseInt(document.getElementById('pageSizeSortiesSelect')?.value || '25', 10) || 25;
  sortiesCurrentPage = 1;
  renderSortiesPage();
}

function goToSortiesPage(p) {
  const totalPages = Math.max(1, Math.ceil(sortiesAllItems.length / sortiesPageSize));
  sortiesCurrentPage = Math.max(1, Math.min(totalPages, p));
  renderSortiesPage();
}

function renderSortiesPage() {
  const tbody = document.getElementById('tbodyExpensesList');
  if (!tbody) return;
  const total = sortiesAllItems.length;
  renderCashflowPaginationBar('paginationSortiesInfo', 'paginationSortiesBtns', total, sortiesCurrentPage, sortiesPageSize, 'goToSortiesPage', 'sortie(s)');
  if (total === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding:22px; color:#64748b;">Aucune sortie enregistrée pour cette période / ce filtre.</td></tr>';
    return;
  }

  const startIdx = (sortiesCurrentPage - 1) * sortiesPageSize;
  const pageItems = sortiesAllItems.slice(startIdx, startIdx + sortiesPageSize);
  const isDirPlus = isDirectorOrHigherUser();
  tbody.innerHTML = pageItems.map(it => {
    const dt = it.date ? new Date(it.date).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
    const pillColor = (it.source === 'FOURNISSEUR' || it.source === 'TRANSPORT')
      ? 'amber'
      : (it.source === 'COMMISSION' ? 'purple' : (it.source === 'DEPENSE_CAISSE' ? 'blue' : 'red'));
    const tiersHtml = it.supplier_id ? renderSupplierLink(it.supplier_id, it.tiers) : renderEntityTiersLink(it.tiers);
    let photoBtnHtml = '';
    if (it.receipt_photo_url) {
      window._receiptPhotosById = window._receiptPhotosById || {};
      const pKey = it.entry_id || it.id;
      window._receiptPhotosById[pKey] = it.receipt_photo_url;
      photoBtnHtml = `<button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px; margin-right:2px;" onclick="openStoredReceiptPhoto('${escapeHtmlAttr(pKey)}', '${escapeHtmlAttr(it.libelle || it.reference || 'Reçu')}')" title="Voir la photo du reçu"><i class="fa-solid fa-camera"></i></button>`;
    }
    let actionHtml = photoBtnHtml || '<span style="color:#94a3b8; font-size:11px;">—</span>';
    if (it.entry_id && isDirPlus) {
      actionHtml = `${photoBtnHtml}<button type="button" class="btn btn-sm btn-secondary" style="padding:2px 6px; font-size:11px;" onclick="deleteAccountingEntry('${escapeHtmlAttr(it.entry_id)}')" title="Annuler cette écriture"><i class="fa-solid fa-ban text-danger"></i></button>`;
    } else if (it.cash_expense_id && isDirPlus) {
      actionHtml = `
        ${photoBtnHtml}
        <button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px; margin-right:2px;" onclick="editDailyExpense('${escapeHtmlAttr(it.cash_expense_id)}')" title="Modifier cette dépense"><i class="fa-solid fa-pen"></i></button>
        <button type="button" class="btn btn-sm btn-outline-danger" style="padding:2px 6px; font-size:11px;" onclick="deleteDailyExpense('${escapeHtmlAttr(it.cash_expense_id)}')" title="Supprimer cette dépense"><i class="fa-solid fa-trash"></i></button>
      `;
    } else if (it.sale_id) {
      actionHtml = `${photoBtnHtml}<button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px;" onclick="navigateTo('sale-detail', { id: '${escapeHtmlAttr(it.sale_id)}' })" title="Ouvrir la vente liée"><i class="fa-solid fa-eye"></i></button>`;
    }
    return `
      <tr>
        <td><small>${dt}</small></td>
        <td><span class="status-pill ${pillColor}">${escapeDialogHtml(it.source_label || 'Sortie')}</span></td>
        <td><strong>${escapeDialogHtml(it.reference || '-')}</strong></td>
        <td>${tiersHtml}</td>
        <td>
          <span>${escapeDialogHtml(it.libelle || '-')}</span>
          ${it.notes ? `<div style="font-size:10.5px; color:#64748b;">${escapeDialogHtml(it.notes)}</div>` : ''}
        </td>
        <td><small><strong>${escapeDialogHtml(it.mode_label || 'Espèces')}</strong></small></td>
        <td style="text-align:right; font-weight:800; color:#dc2626; white-space:nowrap;">− ${Number(it.montant || 0).toLocaleString()} F</td>
        <td style="text-align:center; white-space:nowrap;">${actionHtml}</td>
      </tr>
    `;
  }).join('');
}

let partnersAccountingData = null;
let activeHistoryPartnerId = null;
let dynamicSharesDraft = [];

function populateDynamicPartnerSelects(partners) {
  const list = partners || [];

  // 1. Sélecteur dans le modal Contribution / Dépense Partenaire
  const peSel = document.getElementById('pePartnerSelect');
  if (peSel) {
    const prev = peSel.value;
    peSel.innerHTML = list.map(p => `<option value="${p.id}">🤝 ${p.name} (${p.share_percent}%)</option>`).join('');
    if (prev && list.some(p => p.id === prev)) peSel.value = prev;
  }

  // 2. Sélecteur Partenaire optionnel dans le modal Écriture Comptable
  const accPartnerSel = document.getElementById('accPartnerSelect');
  if (accPartnerSel) {
    const prev = accPartnerSel.value;
    accPartnerSel.innerHTML = '<option value="">-- Aucun partenaire spécifique (opération courante) --</option>' +
      list.map(p => `<option value="${p.id}">🤝 ${p.name} (${p.share_percent}%)</option>`).join('');
    if (prev && list.some(p => p.id === prev)) accPartnerSel.value = prev;
  }

  // 3. Filtre par actionnaire dans l'onglet Actionnariat (#filterShPartner) et rétro-compat #filterAccPartner
  ['filterShPartner', 'filterAccPartner'].forEach(selId => {
    const filterPartnerSel = document.getElementById(selId);
    if (filterPartnerSel) {
      const prev = filterPartnerSel.value;
      filterPartnerSel.innerHTML = '<option value="">Tous les actionnaires</option>' +
        list.map(p => `<option value="${p.id}">🤝 ${p.name}</option>`).join('');
      if (prev && list.some(p => p.id === prev)) filterPartnerSel.value = prev;
    }
  });

  // 4. Comptes dans #filterAccCompte et #accCompteSelect
  const baseComptesFilter = `
    <option value="">Tous les comptes</option>
    <option value="caisse_especes">💵 Caisse Espèces Boutique</option>
    <option value="momo">📱 MTN MoMo</option>
    <option value="orange_money">🟠 Orange Money</option>
    <option value="banque_afriland">🏦 Afriland First Bank</option>
    <option value="banque_bicec">🏦 Banque BICEC</option>
  `;
  const ccaOptions = list.map(p => `<option value="${p.cca_account}">🤝 CCA — ${p.name}</option>`).join('');

  const filterCompteSel = document.getElementById('filterAccCompte');
  if (filterCompteSel) {
    const prev = filterCompteSel.value;
    filterCompteSel.innerHTML = baseComptesFilter + ccaOptions;
    if (prev) filterCompteSel.value = prev;
  }

  const accCompteSel = document.getElementById('accCompteSelect');
  if (accCompteSel) {
    const prev = accCompteSel.value;
    accCompteSel.innerHTML = `
      <option value="caisse_especes">💵 Caisse Espèces Boutique</option>
      <option value="momo">📱 MTN Mobile Money (Marchand)</option>
      <option value="orange_money">🟠 Orange Money (Marchand)</option>
      <option value="banque_afriland">🏦 Compte Afriland First Bank</option>
      <option value="banque_bicec">🏦 Compte Banque BICEC</option>
    `;
    if (prev) accCompteSel.value = prev;
  }
}

async function loadPartnersAccounting() {
  const res = await api('/api/accounting/partners');
  if (!res.success) return;
  partnersAccountingData = res;
  const partners = res.partners || [];

  const elCountBadge = document.getElementById('partnerCountBadge');
  const elContribDisplay = document.getElementById('partnerTotalContribDisplay');
  const elCcaDisplay = document.getElementById('partnerTotalCcaDisplay');
  const elRembDisplay = document.getElementById('partnerTotalRembDisplay');

  const totalCcaFcfa = partners.reduce((s, p) => s + (Number(p.solde_cca_fcfa) || 0), 0);
  const totalRembFcfa = partners.reduce((s, p) => s + (Number(p.total_remboursements_fcfa) || 0), 0);

  if (elCountBadge) elCountBadge.innerText = `${partners.length} actionnaire(s)`;
  if (elContribDisplay) elContribDisplay.innerText = Number(res.total_contribue_all_fcfa || 0).toLocaleString() + ' FCFA';
  if (elCcaDisplay) elCcaDisplay.innerText = totalCcaFcfa.toLocaleString() + ' FCFA';
  if (elRembDisplay) elRembDisplay.innerText = totalRembFcfa.toLocaleString() + ' FCFA';

  populateDynamicPartnerSelects(partners);
  updatePartnerGovernanceButtons();

  const container = document.getElementById('partnersCardsContainer');
  if (!container) return;

  const isSuperAdmin = isPlatformAdminUser();
  const palette = ['#2563eb', '#4f46e5', '#059669', '#9333ea', '#0891b2', '#d97706'];

  container.innerHTML = partners.map((p, idx) => {
    const cardBorder = palette[idx % palette.length];
    const contribPct = Number(p.contribution_percent || 0);
    const finalPct = Number(p.share_percent || 0);
    const diffPct = Math.round((finalPct - contribPct) * 10) / 10;
    const diffSign = diffPct > 0 ? `+${diffPct}%` : (diffPct < 0 ? `${diffPct}%` : 'Aligné (0%)');
    const diffBg = diffPct > 0 ? '#dcfce7' : (diffPct < 0 ? '#fef3c7' : '#f3f4f6');
    const diffColor = diffPct > 0 ? '#166534' : (diffPct < 0 ? '#92400e' : '#374151');

    return `
      <div class="card" style="padding:18px; border-radius:16px; border:1px solid #f3f4f6; border-top:4px solid ${cardBorder}; background:#ffffff; box-shadow:0 10px 15px -3px rgba(0,0,0,0.08), 0 4px 6px -4px rgba(0,0,0,0.05);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:12px;">
          <div style="min-width:0;">
            <div style="font-weight:800; font-size:15px; color:#1f2937; display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
              <i class="fa-solid fa-handshake" style="color:${cardBorder};"></i>
              <span>${p.name}</span>
            </div>
            <div style="font-size:11.5px; color:#6b7280; margin-top:2px;">
              ${p.role || 'Partenaire / Actionnaire'}${p.phone ? ' • ' + p.phone : ''}
            </div>
            <div style="margin-top:5px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              ${p.linked_user ? `
                <a href="/utilisateur/${encodeURIComponent(p.linked_user.id)}" class="status-pill blue" style="font-size:10px; padding:2px 8px; text-decoration:none;" onclick="event.preventDefault(); navigateTo('user-detail', { id: '${escapeHtmlAttr(p.linked_user.id)}' });" title="Ouvrir la fiche profil & parrainage">
                  <i class="fa-solid fa-key"></i> ${escapeDialogHtml(p.linked_user.username)} (${(p.linked_user.roles || [p.linked_user.role]).map(r => getRoleDisplayMeta(r).shortTag).join(' + ')})
                </a>
              ` : `
                <span class="status-pill gray" style="font-size:10px; padding:2px 8px;">
                  <i class="fa-solid fa-user-slash"></i> Sans compte d'accès
                </span>
              `}
              ${p.code_promo ? `
                <code style="font-size:10.5px; background:#f1f5f9; color:#0f172a; padding:2px 6px; border-radius:4px; font-weight:700; cursor:pointer;" onclick="copyPromoCodeText('${escapeHtmlAttr(p.code_promo)}')" title="Cliquer pour copier le code parrainage">${escapeDialogHtml(p.code_promo)}</code>
              ` : ''}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:5px; flex-shrink:0;">
            ${isSuperAdmin ? `
              <button type="button" class="btn btn-sm btn-outline-primary" style="padding:4px 9px; font-size:11px; border-radius:8px;" onclick="openAddPartnerModal('${p.id}')" title="Modifier l'actionnaire, son % final ou son compte lié (Super Admin)">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button type="button" class="btn btn-sm btn-danger" style="padding:4px 9px; font-size:11px; border-radius:8px;" onclick="deletePartner('${p.id}', '${String(p.name || '').replace(/'/g, "\\'")}')" title="Supprimer cet actionnaire (aucun compte utilisateur supprimé)">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : ''}
          </div>
        </div>

        <!-- DISTINCTION VISUELLE DES 2 POURCENTAGES (Pastel LanguageFlow) -->
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:10px;">
          <div style="background:#dbeafe; padding:10px 12px; border-radius:12px;">
            <div style="font-size:10.5px; font-weight:700; color:#2563eb;">
              <i class="fa-solid fa-coins"></i> % Argent Donné
            </div>
            <div style="font-size:20px; font-weight:800; color:#1e40af; margin-top:2px;">
              ${contribPct}%
            </div>
            <div style="font-size:10px; color:#1d4ed8;">Calculé sur l'apport réel</div>
          </div>
          <div style="background:#f3e8ff; padding:10px 12px; border-radius:12px;">
            <div style="font-size:10.5px; font-weight:700; color:#9333ea;">
              <i class="fa-solid fa-scale-balanced"></i> % Final Attribué
            </div>
            <div style="font-size:20px; font-weight:800; color:#6b21a8; margin-top:2px;">
              ${finalPct}%
            </div>
            <div style="font-size:10px; color:#7e22ce;">Droits finaux (actionnariat)</div>
          </div>
        </div>

        <!-- Écart / Bonus Droits / Travail -->
        <div style="background:${diffBg}; color:${diffColor}; padding:6px 10px; border-radius:6px; font-size:11px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <span><strong>Écart Droits / Travail :</strong> ${diffSign}</span>
          ${p.motif_ajustement ? `<span style="font-style:italic;">« ${p.motif_ajustement} »</span>` : `<span style="opacity:0.8;">${diffPct !== 0 ? 'Droits ajustés par le Super Admin' : 'Proportionnel au montant donné'}</span>`}
        </div>

        <!-- Montant Total Contribué -->
        <div style="background:#f8fafc; border:1px solid #e2e8f0; padding:8px 10px; border-radius:6px; margin-bottom:8px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:11px; font-weight:700; color:#334155;">Montant Total Contribué :</span>
            <span style="font-size:14px; font-weight:900; color:#0b2545;">${Number(p.total_contribue_fcfa || 0).toLocaleString()} FCFA</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:10.5px; color:#64748b; margin-top:2px;">
            <span>Apports: <strong>${Number(p.total_apports_cca_fcfa || 0).toLocaleString()} F</strong> • Dépenses: <strong>${Number(p.total_depenses_directes_fcfa || 0).toLocaleString()} F</strong></span>
          </div>
        </div>

        <div style="background:#f0fdf4; border:1px solid #bbf7d0; padding:7px 10px; border-radius:6px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center;">
          <span style="font-size:11px; font-weight:700; color:#166534;">Solde Net CCA (dû) :</span>
          <span style="font-size:12.5px; font-weight:800; color:#15803d;">
            ${Number(p.solde_cca_fcfa || 0).toLocaleString()} FCFA
          </span>
        </div>

        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${isSuperAdmin ? `
            <button class="btn btn-sm btn-success" style="flex:1; font-size:11px; padding:5px 8px;" onclick="openPartnerExpenseModal('${p.id}', 'APPORT_CASH')">
              <i class="fa-solid fa-plus"></i> Contribution
            </button>
            <button class="btn btn-sm btn-primary" style="flex:1; font-size:11px; padding:5px 8px;" onclick="openPartnerExpenseModal('${p.id}', 'DEPENSE_DIRECTE')">
              <i class="fa-solid fa-receipt"></i> Dépense
            </button>
          ` : ''}
          <button class="btn btn-sm btn-secondary" style="${isSuperAdmin ? '' : 'width:100%;'} font-size:11px; padding:5px 8px;" onclick="openPartnerHistoryPanel('${p.id}')" title="Voir tout l'historique détaillé de ce partenaire">
            <i class="fa-solid fa-list"></i> Suivi & Historique (${p.entries_count || 0})
          </button>
        </div>
      </div>
    `;
  }).join('');

  if (activeHistoryPartnerId) {
    openPartnerHistoryPanel(activeHistoryPartnerId);
  }
}

function openPartnerHistoryPanel(partnerId) {
  if (!partnersAccountingData || !partnersAccountingData.partners) return;
  const p = partnersAccountingData.partners.find(it => it.id === partnerId);
  if (!p) return;

  activeHistoryPartnerId = p.id;
  const isSuperAdmin = isPlatformAdminUser();
  const panel = document.getElementById('partnerHistoryPanel');
  const titleEl = document.getElementById('partnerHistoryTitle');
  const sumEl = document.getElementById('partnerHistorySummary');
  const tbody = document.getElementById('tbodyPartnerHistory');
  const btnAdd = document.getElementById('btnPartnerHistoryAddContrib');

  if (titleEl) {
    titleEl.innerHTML = `<i class="fa-solid fa-handshake text-primary"></i> Suivi détaillé : ${p.name} — <strong>% Argent Donné : ${p.contribution_percent || 0}%</strong> | <strong>% Final Attribué : ${p.share_percent || 0}%</strong>`;
  }
  if (sumEl) {
    sumEl.innerHTML = `Total contribué : <strong>${Number(p.total_contribue_fcfa || 0).toLocaleString()} FCFA</strong> • Remboursé : <strong>${Number(p.total_remboursements_fcfa || 0).toLocaleString()} F</strong> • Solde CCA : <strong style="color:#15803d;">${Number(p.solde_cca_fcfa || 0).toLocaleString()} FCFA</strong>${p.motif_ajustement ? ` • Motif droits : <em>${p.motif_ajustement}</em>` : ''}`;
  }
  if (btnAdd) {
    btnAdd.style.display = isSuperAdmin ? 'inline-flex' : 'none';
    btnAdd.onclick = () => openPartnerExpenseModal(p.id, 'APPORT_CASH');
  }

  if (tbody) {
    if (!p.entries || p.entries.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:16px; color:#64748b;">Aucune contribution ou écriture enregistrée pour ce partenaire pour le moment.</td></tr>';
    } else {
      tbody.innerHTML = p.entries.map(e => {
        const isRemb = e.categorie === 'REMBOURSEMENT_ASSOCIE';
        const isDirect = e.type === 'SORTIE' && !isRemb;
        const badge = isRemb
          ? '<span class="status-pill gray">↩️ Remboursement</span>'
          : (isDirect ? '<span class="status-pill amber">🧾 Dépense Directe</span>' : '<span class="status-pill green">💰 Apport Trésorerie</span>');
        const safeLib = String(e.libelle || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
        return `
          <tr>
            <td><strong>${e.numero_ecriture || '-'}</strong></td>
            <td><small>${e.date ? new Date(e.date).toLocaleDateString('fr-FR') : '-'}</small></td>
            <td>${badge}</td>
            <td><strong>${e.libelle}</strong>${e.reference_piece ? `<br><small style="color:#64748b;">Réf: ${e.reference_piece}</small>` : ''}</td>
            <td><small>${e.compte_label || e.compte}</small></td>
            <td style="text-align:right; font-weight:800; color:${isRemb ? '#dc2626' : '#059669'};">${isRemb ? '-' : '+'}${Number(e.montant || 0).toLocaleString()} F</td>
            <td style="text-align:center;">
              ${isSuperAdmin ? `
                <button type="button" class="btn btn-sm btn-primary" style="padding:2px 7px; font-size:10.5px;" onclick="editPartnerContributionAmount('${e.id}', ${Number(e.montant || 0)}, '${safeLib}')" title="Modifier ce montant (Super Admin uniquement)">
                  <i class="fa-solid fa-pen"></i> Montant
                </button>
              ` : '<span style="font-size:10.5px; color:#94a3b8;"><i class="fa-solid fa-lock"></i></span>'}
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  if (panel) {
    panel.style.display = 'block';
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

async function editPartnerContributionAmount(entryId, currentAmount, currentLibelle) {
  if (!isPlatformAdminUser()) {
    showAppToast("Accès Super Admin Requis", "Seul l'Administrateur de Plateforme peut modifier les montants.", "error");
    return;
  }
  const form = await openAppFormDialog({
    title: 'Modifier le montant de la contribution',
    message: `Écriture : « ${currentLibelle} »\nMontant actuel : ${Number(currentAmount).toLocaleString()} FCFA`,
    confirmText: 'Mettre à jour',
    icon: 'fa-coins',
    fields: [
      {
        name: 'montant',
        label: 'Nouveau montant (FCFA)',
        type: 'number',
        required: true,
        min: 1,
        step: 1,
        value: String(currentAmount),
        placeholder: 'Ex: 500000'
      }
    ],
    validate: (vals) => {
      const n = Number(String(vals.montant || '').replace(/\s+/g, ''));
      if (!n || n <= 0) return 'Veuillez saisir un montant numérique supérieur à 0 FCFA.';
      return null;
    }
  });
  if (!form) return;
  const nextAmount = Number(String(form.montant).replace(/\s+/g, ''));

  const res = await api(`/api/accounting/entries/${entryId}`, 'PUT', { montant: nextAmount });
  if (res.success) {
    await refreshFinanceViews();
    showAppToast("Montant Modifié", res.message, "success", 4000);
  } else {
    showAppToast("Modification refusée", res.message || "Erreur lors de la modification.", "error");
  }
}

function closePartnerHistoryPanel() {
  activeHistoryPartnerId = null;
  const panel = document.getElementById('partnerHistoryPanel');
  if (panel) panel.style.display = 'none';
}

/* ==========================================================================
   AJOUT & ÉDITION D'UN ACTIONNAIRE / PARTENAIRE (COMPTE UTILISATEUR OPTIONNEL)
   ========================================================================== */
function onPartnerAccountModeChange() {
  const mode = document.getElementById('addPartnerAccountMode')?.value || 'none';
  const existingWrap = document.getElementById('addPartnerExistingUserWrap');
  const createWrap = document.getElementById('addPartnerCreateUserWrap');
  if (existingWrap) existingWrap.style.display = mode === 'existing' ? 'block' : 'none';
  if (createWrap) createWrap.style.display = mode === 'create' ? 'block' : 'none';
}

function checkMatchingUsersForPartner() {
  const banner = document.getElementById('partnerUserMatchBanner');
  if (!banner) return;
  const nameVal = (document.getElementById('addPartnerNameInput')?.value || '').trim().toLowerCase();
  const phoneVal = (document.getElementById('addPartnerPhoneInput')?.value || '').replace(/\s+/g, '');
  const mode = document.getElementById('addPartnerAccountMode')?.value || 'none';

  if (mode === 'existing' || (nameVal.length < 2 && phoneVal.length < 4)) {
    banner.style.display = 'none';
    return;
  }

  const activeUsers = (usersList || []).filter(u => u.active !== false);
  const matches = activeUsers.filter(u => {
    const uName = (u.name || '').toLowerCase();
    const uUser = (u.username || '').toLowerCase();
    const uPhone = (u.phone || '').replace(/\s+/g, '');
    const nameMatch = nameVal.length >= 2 && (uName.includes(nameVal) || nameVal.includes(uName) || uUser.includes(nameVal));
    const phoneMatch = phoneVal.length >= 4 && uPhone && uPhone.includes(phoneVal);
    return nameMatch || phoneMatch;
  });

  if (matches.length === 0) {
    banner.style.display = 'none';
    return;
  }

  banner.innerHTML = `
    <div style="font-weight:800; margin-bottom:6px;">
      <i class="fa-solid fa-lightbulb"></i> Utilisateur(s) existant(s) trouvé(s) dans le système :
    </div>
    <div style="display:flex; flex-direction:column; gap:6px;">
      ${matches.slice(0, 3).map(u => {
        const rolesTxt = getUserRolesArray(u).map(r => getRoleDisplayMeta(r).shortTag).join(' + ');
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; background:#ffffff; padding:6px 10px; border-radius:8px; border:1px solid #fde68a; flex-wrap:wrap;">
            <div>
              <strong style="color:#1f2937;">${u.name}</strong>
              <code style="font-size:11px; margin-left:4px;">${u.username}</code>
              <span class="status-pill blue" style="font-size:10px; margin-left:4px;">${rolesTxt}</span>
            </div>
            <button type="button" class="btn btn-sm btn-primary" style="padding:3px 10px; font-size:11px;" onclick="linkMatchedUserToPartner('${u.id}')">
              <i class="fa-solid fa-link"></i> Lier cet utilisateur
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
  banner.style.display = 'block';
}

function linkMatchedUserToPartner(userId) {
  const u = (usersList || []).find(it => it.id === userId);
  if (!u) return;
  populatePartnerLinkedUserOptions(u.id);
  const modeSel = document.getElementById('addPartnerAccountMode');
  if (modeSel) modeSel.value = 'existing';
  onPartnerAccountModeChange();
  const phoneEl = document.getElementById('addPartnerPhoneInput');
  if (phoneEl && !phoneEl.value.trim() && u.phone) phoneEl.value = u.phone;
  const banner = document.getElementById('partnerUserMatchBanner');
  if (banner) banner.style.display = 'none';
  showAppToast("Utilisateur lié", `Cet actionnaire sera associé au compte "${u.name}" (${u.username}) en cumulant le rôle Actionnaire.`, "info", 4000);
}

async function deletePartner(partnerId, partnerName) {
  if (!isPlatformAdminUser()) {
    showAppToast("Accès Super Admin Requis", "Seul l'Administrateur de Plateforme peut supprimer un actionnaire.", "error");
    return;
  }
  const ok = await openAppConfirmDialog({
    title: "Supprimer l'actionnaire",
    message: `Voulez-vous vraiment supprimer l'actionnaire « ${partnerName} » ?\n\nLe compte utilisateur éventuel ne sera PAS supprimé. La suppression n'est autorisée que s'il n'existe aucune écriture comptable active rattachée.`,
    confirmText: 'Supprimer',
    variant: 'danger',
    icon: 'fa-user-minus'
  });
  if (!ok) return;
  const res = await api(`/api/accounting/partners/${partnerId}`, 'DELETE');
  if (res.success) {
    if (activeHistoryPartnerId === partnerId) closePartnerHistoryPanel();
    await Promise.all([refreshFinanceViews(), loadUsers(), loadCompany()]);
    showAppToast("Actionnaire Supprimé", res.message, "success", 4500);
  } else {
    showAppToast("Suppression impossible", res.message || "Erreur lors de la suppression.", "error", 5000);
  }
}

function populatePartnerLinkedUserOptions(selectedUserId = '') {
  const sel = document.getElementById('addPartnerLinkedUserSelect');
  if (!sel) return;
  const activeUsers = (usersList || []).filter(u => u.active !== false);
  sel.innerHTML = activeUsers.map(u => {
    const rolesTxt = getUserRolesArray(u).map(r => getRoleDisplayMeta(r).shortTag).join(' + ');
    return `<option value="${u.id}">${u.name} (${u.username}) — ${rolesTxt}</option>`;
  }).join('');
  if (selectedUserId && activeUsers.some(u => u.id === selectedUserId)) {
    sel.value = selectedUserId;
  }
}

function openAddPartnerModal(partnerId = null) {
  const modal = document.getElementById('modalAddPartner');
  const title = document.getElementById('modalAddPartnerTitle');
  const initBox = document.getElementById('addPartnerInitialContribBox');
  const modeSel = document.getElementById('addPartnerAccountMode');
  const accUserEl = document.getElementById('addPartnerAccUsernameInput');
  const accPassEl = document.getElementById('addPartnerAccPasswordInput');
  if (!modal) return;

  if (accUserEl) accUserEl.value = '';
  if (accPassEl) accPassEl.value = '';
  const matchBanner = document.getElementById('partnerUserMatchBanner');
  if (matchBanner) matchBanner.style.display = 'none';

  if (partnerId && partnersAccountingData && partnersAccountingData.partners) {
    const p = partnersAccountingData.partners.find(it => it.id === partnerId);
    if (!p) return;
    document.getElementById('editPartnerId').value = p.id;
    document.getElementById('addPartnerNameInput').value = p.name || '';
    document.getElementById('addPartnerRoleInput').value = p.role || 'Partenaire / Actionnaire';
    document.getElementById('addPartnerPhoneInput').value = p.phone || '';
    document.getElementById('addPartnerEmailInput').value = p.email || '';
    document.getElementById('addPartnerShareInput').value = p.share_percent || 0;
    const motifEl = document.getElementById('addPartnerMotifInput');
    if (motifEl) motifEl.value = p.motif_ajustement || '';

    const linkedId = (p.linked_user && p.linked_user.id) ? p.linked_user.id : (p.user_id || '');
    populatePartnerLinkedUserOptions(linkedId);
    if (modeSel) modeSel.value = linkedId ? 'existing' : 'none';
    onPartnerAccountModeChange();

    if (title) title.innerHTML = `<i class="fa-solid fa-pen text-primary"></i> Modifier l'Actionnaire : ${p.name}`;
    if (initBox) initBox.style.display = 'none';
  } else {
    document.getElementById('editPartnerId').value = '';
    document.getElementById('addPartnerNameInput').value = '';
    document.getElementById('addPartnerRoleInput').value = 'Partenaire / Actionnaire';
    document.getElementById('addPartnerPhoneInput').value = '';
    document.getElementById('addPartnerEmailInput').value = '';
    document.getElementById('addPartnerShareInput').value = '0';
    const motifEl = document.getElementById('addPartnerMotifInput');
    if (motifEl) motifEl.value = '';
    document.getElementById('addPartnerInitAmountInput').value = '';
    document.getElementById('addPartnerInitCompteSelect').value = 'banque_afriland';
    document.getElementById('addPartnerInitRefInput').value = '';
    populatePartnerLinkedUserOptions();
    if (modeSel) modeSel.value = 'none';
    onPartnerAccountModeChange();
    updateAddPartnerInitEur();
    if (title) title.innerHTML = `<i class="fa-solid fa-user-plus text-primary"></i> Ajouter un Actionnaire / Partenaire`;
    if (initBox) initBox.style.display = 'block';
  }

  modal.style.display = 'flex';
  if (!partnerId) {
    FormDraftManager.check('add_partner');
  } else {
    FormDraftManager.hideBanner('add_partner');
  }
}

function closeAddPartnerModal() {
  if (!(document.getElementById('editPartnerId')?.value || '').trim()) {
    FormDraftManager.saveNow('add_partner');
  }
  const modal = document.getElementById('modalAddPartner');
  if (modal) modal.style.display = 'none';
}

function updateAddPartnerInitEur() {
  const amt = Number(document.getElementById('addPartnerInitAmountInput')?.value) || 0;
  const eurRate = companySettings ? (companySettings.eur_rate || 655.957) : 655.957;
  const el = document.getElementById('addPartnerInitEurPreview');
  if (el) el.innerText = (Math.round((amt / eurRate) * 100) / 100).toLocaleString() + ' €';
}

async function savePartnerForm() {
  const editId = document.getElementById('editPartnerId').value.trim();
  const name = document.getElementById('addPartnerNameInput').value.trim();
  const role = document.getElementById('addPartnerRoleInput').value.trim() || 'Partenaire / Actionnaire';
  const phone = document.getElementById('addPartnerPhoneInput').value.trim();
  const email = document.getElementById('addPartnerEmailInput').value.trim();
  const share_percent = parseFloat(document.getElementById('addPartnerShareInput').value) || 0;
  const motif_ajustement = (document.getElementById('addPartnerMotifInput')?.value || '').trim();
  const account_mode = document.getElementById('addPartnerAccountMode')?.value || 'none';
  const linked_user_id = document.getElementById('addPartnerLinkedUserSelect')?.value || '';
  const account_username = (document.getElementById('addPartnerAccUsernameInput')?.value || '').trim();
  const account_password = (document.getElementById('addPartnerAccPasswordInput')?.value || '').trim();

  if (!name) {
    showAppToast("Nom requis", "Veuillez renseigner le nom complet de l'actionnaire.", "warning");
    return;
  }
  if (account_mode === 'create' && account_password.length < 6) {
    showAppToast("Mot de passe requis", "Veuillez saisir un mot de passe d'au moins 6 caractères pour le nouveau compte.", "warning");
    return;
  }

  let res;
  if (editId) {
    res = await api(`/api/accounting/partners/${editId}`, 'PUT', {
      name,
      role,
      phone,
      email,
      share_percent,
      motif_ajustement,
      account_mode,
      linked_user_id,
      account_username,
      account_password
    });
  } else {
    const initial_contribution_fcfa = parseFloat(document.getElementById('addPartnerInitAmountInput').value) || 0;
    const initial_contribution_compte = document.getElementById('addPartnerInitCompteSelect').value;
    const initial_contribution_ref = document.getElementById('addPartnerInitRefInput').value.trim();
    res = await api('/api/accounting/partners', 'POST', {
      name,
      role,
      phone,
      email,
      share_percent,
      motif_ajustement,
      account_mode,
      linked_user_id,
      account_username,
      account_password,
      initial_contribution_fcfa,
      initial_contribution_compte,
      initial_contribution_ref
    });
  }

  if (res.success) {
    closeAddPartnerModal();
    if (!editId) FormDraftManager.clear('add_partner');
    await Promise.all([refreshFinanceViews(), loadUsers()]);
    showAppToast("Actionnaire Enregistré", res.message, "success", 6000);
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer cet actionnaire.", "error");
  }
}

/* ==========================================================================
   ENREGISTREMENT UNIFIÉ : CONTRIBUTION / DÉPENSE DIRECTE / REMBOURSEMENT PARTENAIRE
   ========================================================================== */
function openPartnerExpenseModal(partnerId = '', opType = 'APPORT_CASH') {
  const partners = (partnersAccountingData && partnersAccountingData.partners) ? partnersAccountingData.partners : [];
  populateDynamicPartnerSelects(partners);

  const peSel = document.getElementById('pePartnerSelect');
  if (peSel && partnerId && partners.some(p => p.id === partnerId)) {
    peSel.value = partnerId;
  }
  const opSel = document.getElementById('peOperationTypeSelect');
  if (opSel) opSel.value = opType || 'APPORT_CASH';

  document.getElementById('peCategorySelect').value = 'LOYER_BOUTIQUE';
  document.getElementById('peLibelleInput').value = '';
  document.getElementById('peMontantInput').value = '';
  document.getElementById('peTiersInput').value = '';
  document.getElementById('peRefPieceInput').value = '';
  document.getElementById('peDateInput').value = new Date().toISOString().slice(0, 10);
  document.getElementById('peNotesInput').value = '';
  onPartnerOpTypeChanged();
  updatePartnerExpenseEurConversion();

  document.getElementById('modalPartnerExpense').style.display = 'flex';
  FormDraftManager.check('partner_expense');
}

function closePartnerExpenseModal() {
  FormDraftManager.saveNow('partner_expense');
  document.getElementById('modalPartnerExpense').style.display = 'none';
}

function onPartnerOpTypeChanged() {
  const opType = document.getElementById('peOperationTypeSelect')?.value || 'APPORT_CASH';
  const compteWrap = document.getElementById('peCompteWrapper');
  const compteLabel = document.getElementById('peCompteLabel');
  const catWrap = document.getElementById('peCategoryWrapper');
  const titleEl = document.getElementById('modalPartnerOpTitle');
  const btnEl = document.getElementById('btnSubmitPartnerOp');
  const libInput = document.getElementById('peLibelleInput');

  if (opType === 'DEPENSE_DIRECTE') {
    if (compteWrap) compteWrap.style.display = 'none';
    if (catWrap) catWrap.style.display = 'block';
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-receipt text-primary"></i> Dépense Payée Directement par un Partenaire`;
    if (btnEl) { btnEl.className = 'btn btn-primary'; btnEl.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Enregistrer la Dépense Partenaire'; }
    onPartnerExpenseCategoryChange();
  } else if (opType === 'REMBOURSEMENT') {
    if (compteWrap) compteWrap.style.display = 'block';
    if (compteLabel) compteLabel.innerText = 'Compte qui verse le remboursement :';
    if (catWrap) catWrap.style.display = 'none';
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-rotate-left text-warning"></i> Rembourser un Partenaire (CCA)`;
    if (btnEl) { btnEl.className = 'btn btn-warning'; btnEl.innerHTML = '<i class="fa-solid fa-check"></i> Valider le Remboursement'; }
    if (libInput && !libInput.value) libInput.placeholder = 'Ex: Remboursement partiel compte courant partenaire';
  } else {
    if (compteWrap) compteWrap.style.display = 'block';
    if (compteLabel) compteLabel.innerText = 'Compte qui reçoit la contribution :';
    if (catWrap) catWrap.style.display = 'none';
    if (titleEl) titleEl.innerHTML = `<i class="fa-solid fa-hand-holding-dollar text-success"></i> Enregistrer une Contribution Partenaire`;
    if (btnEl) { btnEl.className = 'btn btn-success'; btnEl.innerHTML = '<i class="fa-solid fa-circle-check"></i> Enregistrer la Contribution'; }
    if (libInput && !libInput.value) libInput.placeholder = 'Ex: Contribution fonds démarrage, Apport stock tôles/carreaux...';
  }
}

function onPartnerExpenseCategoryChange() {
  const opType = document.getElementById('peOperationTypeSelect')?.value || 'APPORT_CASH';
  if (opType !== 'DEPENSE_DIRECTE') return;
  const cat = document.getElementById('peCategorySelect').value;
  const libelleInput = document.getElementById('peLibelleInput');
  const tiersInput = document.getElementById('peTiersInput');
  const refInput = document.getElementById('peRefPieceInput');

  if (cat === 'LOYER_BOUTIQUE') {
    if (!libelleInput.value) libelleInput.value = 'Loyer boutique et dépôt (Avance + caution)';
    if (!tiersInput.value) tiersInput.value = 'Bailleur boutique';
  } else if (cat === 'FONDS_COMMERCE') {
    if (!libelleInput.value) libelleInput.value = 'Rachat du fonds de commerce & droit au bail';
    if (!tiersInput.value) tiersInput.value = 'Cédant du fonds';
  } else if (cat === 'ECHANTILLONS_FOURNISSEUR') {
    if (!libelleInput.value) libelleInput.value = 'Échantillons tôles bac alu & accessoires usine';
    if (!tiersInput.value) tiersInput.value = 'KING STEEL CAMEROON CO.LTD';
    if (!refInput.value) refInput.value = 'PF19619';
  } else if (cat === 'AMENAGEMENT_BOUTIQUE') {
    if (!libelleInput.value) libelleInput.value = 'Aménagement showroom, étagères et peinture';
  } else if (cat === 'FRAIS_ETABLISSEMENT') {
    if (!libelleInput.value) libelleInput.value = 'Frais notaire, RCCM, NIU & statuts société';
  }
}

function updatePartnerExpenseEurConversion() {
  // Tout est désormais affiché uniquement en FCFA
}

async function submitPartnerExpense() {
  const partnerId = document.getElementById('pePartnerSelect').value;
  const partners = (partnersAccountingData && partnersAccountingData.partners) ? partnersAccountingData.partners : [];
  const partnerObj = partners.find(p => p.id === partnerId);
  const partnerName = partnerObj ? partnerObj.name : 'Partenaire';

  const opType = document.getElementById('peOperationTypeSelect')?.value || 'APPORT_CASH';
  const compte = document.getElementById('peCompteSelect')?.value || 'banque_afriland';
  const categorieDep = document.getElementById('peCategorySelect')?.value || 'FRAIS_DIVERS';
  const libelle = document.getElementById('peLibelleInput').value.trim();
  const montant = Number(document.getElementById('peMontantInput').value) || 0;
  const tiers = document.getElementById('peTiersInput').value.trim();
  const refPiece = document.getElementById('peRefPieceInput').value.trim();
  const date = document.getElementById('peDateInput').value;
  const notes = document.getElementById('peNotesInput').value.trim();

  if (!partnerId) {
    showAppToast("Partenaire requis", "Veuillez sélectionner un partenaire.", "warning");
    return;
  }
  if (!libelle) {
    showAppToast("Libellé Requis", "Veuillez renseigner un libellé clair pour cette opération.", "warning");
    return;
  }
  if (montant <= 0) {
    showAppToast("Montant Invalide", "Veuillez renseigner un montant valide supérieur à 0 FCFA.", "warning");
    return;
  }

  let confirmTitle = "Confirmation de Contribution Partenaire";
  let opBadge = "APPORT PARTENAIRE -> TRÉSORERIE + CCA";
  let impactTxt = "+ Contribution enregistrée & Trésorerie créditée";
  let payload = {
    type: 'ENTREE',
    libelle: `${libelle} (Contribution ${partnerName})`,
    montant,
    compte,
    categorie: 'APPORT_ASSOCIE',
    financement_mode: 'TRESORERIE_SOCIETE',
    partner_id: partnerId,
    tiers: tiers || partnerName,
    reference_piece: refPiece,
    date,
    notes
  };

  if (opType === 'DEPENSE_DIRECTE') {
    confirmTitle = "Validation Dépense Payée par un Partenaire";
    opBadge = "FONDS PROPRES PARTENAIRE -> CCA";
    impactTxt = "+ Contribution directe créditée sur le CCA du partenaire";
    payload = {
      type: 'SORTIE',
      libelle: `${libelle} (Payé par ${partnerName})`,
      montant,
      categorie: categorieDep,
      financement_mode: 'FONDS_PROPRES_ASSOCIE',
      partner_id: partnerId,
      tiers: tiers || 'Fournisseur / Bailleur',
      reference_piece: refPiece,
      date,
      notes
    };
  } else if (opType === 'REMBOURSEMENT') {
    confirmTitle = "Confirmation de Remboursement Partenaire";
    opBadge = "REMBOURSEMENT COMPTE COURANT PARTENAIRE";
    impactTxt = "- Déduction du solde CCA dû au partenaire";
    payload = {
      type: 'SORTIE',
      libelle: `${libelle} (Remboursement ${partnerName})`,
      montant,
      compte,
      categorie: 'REMBOURSEMENT_ASSOCIE',
      financement_mode: 'TRESORERIE_SOCIETE',
      partner_id: partnerId,
      tiers: tiers || partnerName,
      reference_piece: refPiece,
      date,
      notes
    };
  }

  showTransactionConfirmModal({
    title: confirmTitle,
    opBadge: opBadge,
    amount: montant,
    details: [
      { label: "Partenaire / Actionnaire", value: `<strong>${partnerName}</strong>` },
      { label: "Libellé", value: libelle, fullWidth: true },
      { label: "Réf. Justificatif", value: refPiece || 'N/A' },
      { label: "Impact Comptable", value: impactTxt, highlight: opType === 'REMBOURSEMENT' ? 'red' : 'green' }
    ],
    onConfirm: async () => {
      const res = await api('/api/accounting/entries', 'POST', payload);
      if (res.success && res.entry) {
        closePartnerExpenseModal();
        FormDraftManager.clear('partner_expense');
        await refreshFinanceViews();
        showAppToast(
          "Opération Partenaire Validée",
          `Écriture ${res.entry.numero_ecriture} enregistrée pour ${partnerName} (${montant.toLocaleString()} FCFA).`,
          "success",
          4500
        );
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement.", "error");
      }
    }
  });
}

/* ==========================================================================
   GESTION DYNAMIQUE DU CAPITAL & DES PARTS POUR N PARTENAIRES
   ========================================================================== */
function openPartnerSharesModal() {
  const existing = (partnersAccountingData && partnersAccountingData.partners) ? partnersAccountingData.partners : [];
  dynamicSharesDraft = existing.map(p => ({
    id: p.id,
    name: p.name,
    role: p.role || 'Partenaire / Actionnaire',
    phone: p.phone || '',
    email: p.email || '',
    share_percent: Number(p.share_percent) || 0,
    contribution_percent: Number(p.contribution_percent) || 0,
    motif_ajustement: p.motif_ajustement || '',
    cca_account: p.cca_account,
    total_contribue_fcfa: Number(p.total_contribue_fcfa) || 0,
    entries_count: Number(p.entries_count) || 0
  }));

  renderDynamicSharesRows();
  document.getElementById('modalPartnerShares').style.display = 'flex';
}

function closePartnerSharesModal() {
  document.getElementById('modalPartnerShares').style.display = 'none';
}

function renderDynamicSharesRows() {
  const listEl = document.getElementById('psPartnersDynamicList');
  if (!listEl) return;

  listEl.innerHTML = dynamicSharesDraft.map((p, idx) => {
    const contribPct = Number(p.contribution_percent || 0);
    const finalPct = Number(p.share_percent || 0);
    const diff = Math.round((finalPct - contribPct) * 10) / 10;
    const diffStr = diff > 0 ? `+${diff}%` : (diff < 0 ? `${diff}%` : '0%');
    return `
    <div class="card" style="padding:10px 12px; background:#f8fcff; border:1px solid #bae6fd;">
      <div style="display:grid; grid-template-columns: 1.5fr 0.85fr 0.9fr 1fr auto; gap:8px; align-items:end;">
        <div>
          <label class="form-label" style="font-size:10px;">Nom du Partenaire :</label>
          <input type="text" class="form-control" style="font-size:12px; font-weight:700;" value="${p.name.replace(/"/g, '&quot;')}" oninput="dynamicSharesDraft[${idx}].name = this.value">
        </div>
        <div>
          <label class="form-label" style="font-size:10px; color:#2563eb;">% Argent Donné :</label>
          <input type="text" class="form-control" readonly style="font-size:12px; background:#dbeafe; color:#1e40af; font-weight:800; text-align:center;" value="${contribPct}%">
        </div>
        <div>
          <label class="form-label" style="font-size:10px; color:#7e22ce;">% Final Attribué :</label>
          <input type="number" class="form-control" style="font-size:12px; font-weight:900; text-align:right; border-color:#c084fc;" value="${finalPct}" min="0" max="100" step="0.1" oninput="dynamicSharesDraft[${idx}].share_percent = parseFloat(this.value) || 0; recalcDynamicSharesUI();">
        </div>
        <div>
          <label class="form-label" style="font-size:10px;">Quote-part (% Final) :</label>
          <input type="text" id="psDynAmt_${idx}" class="form-control" readonly style="font-size:11.5px; background:#f1f5f9; font-weight:700; text-align:right;">
        </div>
        <div>
          <button type="button" class="btn btn-sm btn-danger" style="padding:6px 9px;" onclick="removePartnerRowInSharesModal(${idx})" title="${p.entries_count > 0 ? 'Partenaire avec écritures comptables' : 'Supprimer ce partenaire'}">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </div>
      <div style="display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap; margin-top:6px;">
        <div style="font-size:10.5px; color:#475569;">
          Apport réel : <strong>${Number(p.total_contribue_fcfa || 0).toLocaleString()} F</strong>
          • Écart Droits/Travail : <strong id="psDynDiff_${idx}" style="color:${diff > 0 ? '#059669' : (diff < 0 ? '#d97706' : '#64748b')};">${diffStr}</strong>
        </div>
        <input type="text" class="form-control" style="flex:1; min-width:200px; font-size:11px; padding:4px 8px;" placeholder="Motif droits octroyés (ex: +15% travail / gestion)..." value="${(p.motif_ajustement || '').replace(/"/g, '&quot;')}" oninput="dynamicSharesDraft[${idx}].motif_ajustement = this.value">
      </div>
    </div>
  `;
  }).join('');

  recalcDynamicSharesUI();
}

function addPartnerRowInSharesModal() {
  const newId = 'partner_' + Date.now();
  dynamicSharesDraft.push({
    id: newId,
    name: `Partenaire ${dynamicSharesDraft.length + 1}`,
    role: 'Partenaire / Actionnaire',
    phone: '',
    email: '',
    share_percent: 0,
    contribution_percent: 0,
    motif_ajustement: '',
    cca_account: `cca_${newId}`,
    total_contribue_fcfa: 0,
    entries_count: 0
  });
  renderDynamicSharesRows();
}

async function removePartnerRowInSharesModal(idx) {
  const p = dynamicSharesDraft[idx];
  if (!p) return;
  if (dynamicSharesDraft.length <= 1) {
    showAppToast("Impossible", "Il doit rester au moins un partenaire.", "warning");
    return;
  }
  if (p.entries_count > 0) {
    showAppToast("Suppression bloquée", `"${p.name}" possède ${p.entries_count} écriture(s) comptable(s). Mettez ses parts à 0% ou conservez sa fiche.`, "warning", 4500);
    return;
  }
  dynamicSharesDraft.splice(idx, 1);
  renderDynamicSharesRows();
}

function autoBalanceSharesByContribution() {
  const totalContrib = dynamicSharesDraft.reduce((s, p) => s + (Number(p.total_contribue_fcfa) || 0), 0);
  if (totalContrib <= 0) {
    // Si aucune contribution encore enregistrée, partager équitablement
    const equal = Math.floor((100 / dynamicSharesDraft.length) * 10) / 10;
    let rem = 100;
    dynamicSharesDraft.forEach((p, idx) => {
      if (idx === dynamicSharesDraft.length - 1) {
        p.share_percent = Math.round(rem * 10) / 10;
      } else {
        p.share_percent = equal;
        rem -= equal;
      }
    });
  } else {
    let rem = 100;
    dynamicSharesDraft.forEach((p, idx) => {
      if (idx === dynamicSharesDraft.length - 1) {
        p.share_percent = Math.max(0, Math.round(rem * 10) / 10);
      } else {
        const pct = Math.round(((Number(p.total_contribue_fcfa) || 0) / totalContrib) * 1000) / 10;
        p.share_percent = pct;
        rem -= pct;
      }
    });
  }
  renderDynamicSharesRows();
}

function recalcDynamicSharesUI() {
  const total = dynamicSharesDraft.reduce((s, p) => s + (Number(p.total_contribue_fcfa) || 0), 0);
  const totalDisplay = document.getElementById('psTotalContribDisplay');
  if (totalDisplay) totalDisplay.innerText = total.toLocaleString() + ' FCFA';

  let sumPct = 0;
  dynamicSharesDraft.forEach((p, idx) => {
    const pct = Number(p.share_percent) || 0;
    const contribPct = Number(p.contribution_percent) || 0;
    const diff = Math.round((pct - contribPct) * 10) / 10;
    sumPct += pct;
    const amtEl = document.getElementById(`psDynAmt_${idx}`);
    if (amtEl) amtEl.value = Math.round(total * (pct / 100)).toLocaleString() + ' FCFA';
    const diffEl = document.getElementById(`psDynDiff_${idx}`);
    if (diffEl) {
      diffEl.innerText = diff > 0 ? `+${diff}%` : (diff < 0 ? `${diff}%` : '0%');
      diffEl.style.color = diff > 0 ? '#059669' : (diff < 0 ? '#d97706' : '#64748b');
    }
  });
  sumPct = Math.round(sumPct * 100) / 100;

  const alertEl = document.getElementById('psPercentAlert');
  if (!alertEl) return;
  if (Math.abs(sumPct - 100) < 0.01) {
    alertEl.innerText = `✅ Total Répartition : 100% (Capital contribué cumulé : ${total.toLocaleString()} FCFA • ${dynamicSharesDraft.length} actionnaires)`;
    alertEl.style.background = '#f0fdf4';
    alertEl.style.color = '#15803d';
  } else {
    alertEl.innerText = `⚠️ Attention : Le total fait ${sumPct}% au lieu de 100% !`;
    alertEl.style.background = '#fef2f2';
    alertEl.style.color = '#dc2626';
  }
}

async function savePartnerShares() {
  const total = dynamicSharesDraft.reduce((s, p) => s + (Number(p.total_contribue_fcfa) || 0), 0);
  const sumPct = Math.round(dynamicSharesDraft.reduce((s, p) => s + (Number(p.share_percent) || 0), 0) * 100) / 100;

  if (Math.abs(sumPct - 100) >= 0.01) {
    showAppToast("Pourcentage Invalide", `La somme des pourcentages fait ${sumPct}% et doit être égale à 100%.`, "warning");
    return;
  }

  const partnersPayload = dynamicSharesDraft.map((p, idx) => ({
    id: p.id,
    name: (p.name || `Partenaire ${idx + 1}`).trim(),
    role: p.role || 'Partenaire / Actionnaire',
    phone: p.phone || '',
    email: p.email || '',
    share_percent: Number(p.share_percent) || 0,
    motif_ajustement: (p.motif_ajustement || '').trim(),
    cca_account: p.cca_account || `cca_${p.id}`
  }));

  const res = await api('/api/accounting/partners/shares', 'PUT', {
    partners: partnersPayload
  });

  if (res.success) {
    closePartnerSharesModal();
    await refreshFinanceViews();
    showAppToast("Actionnariat Mis à Jour", `Répartition enregistrée sur ${partnersPayload.length} actionnaire(s) (Capital contribué cumulé : ${total.toLocaleString()} FCFA).`, "success");
  } else {
    showAppToast("Erreur", res.message || "Erreur lors de la mise à jour.", "error");
  }
}

function openStoredReceiptPhoto(photoKey, title = 'Photo du reçu') {
  const src = window._receiptPhotosById && window._receiptPhotosById[photoKey];
  if (!src) return;
  openProductPhotoLightbox(src, title);
}

async function handleAccReceiptPhotoSelected(inputEl) {
  const file = inputEl && inputEl.files && inputEl.files[0];
  if (!file) return;
  const origKb = Math.max(1, Math.round(file.size / 1024));
  const hint = document.getElementById('accReceiptPhotoSizeHint');
  if (hint) hint.innerText = 'Compression en cours...';

  try {
    // Compression optimisée pour reçus (lisible jusqu'à 1200px, léger pour D1)
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Format d\'image non reconnu.'));
        img.onload = () => {
          const maxDim = 1100;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL('image/jpeg', 0.72);
          if (out.length > 480000) out = canvas.toDataURL('image/jpeg', 0.52);
          resolve(out);
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });

    const finalKb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
    const dataInput = document.getElementById('accReceiptPhotoData');
    const prevWrap = document.getElementById('accReceiptPhotoPreviewWrap');
    const prevImg = document.getElementById('accReceiptPhotoPreviewImg');
    const clearBtn = document.getElementById('btnClearAccReceiptPhoto');
    if (dataInput) dataInput.value = dataUrl;
    if (prevImg) prevImg.src = dataUrl;
    if (prevWrap) prevWrap.style.display = 'block';
    if (clearBtn) clearBtn.style.display = 'inline-flex';
    if (hint) hint.innerText = `✓ Photo prête (${origKb >= 1024 ? (origKb / 1024).toFixed(1) + ' Mo' : origKb + ' Ko'} → ${finalKb} Ko)`;
  } catch (err) {
    showAppToast('Erreur photo', err.message || 'Impossible de charger la photo du reçu.', 'error');
    clearAccReceiptPhoto();
  }
}

function clearAccReceiptPhoto() {
  const dataInput = document.getElementById('accReceiptPhotoData');
  const camInput = document.getElementById('accReceiptPhotoCamera');
  const fileInput = document.getElementById('accReceiptPhotoFile');
  const prevWrap = document.getElementById('accReceiptPhotoPreviewWrap');
  const prevImg = document.getElementById('accReceiptPhotoPreviewImg');
  const clearBtn = document.getElementById('btnClearAccReceiptPhoto');
  const hint = document.getElementById('accReceiptPhotoSizeHint');
  if (dataInput) dataInput.value = '';
  if (camInput) camInput.value = '';
  if (fileInput) fileInput.value = '';
  if (prevImg) prevImg.src = '';
  if (prevWrap) prevWrap.style.display = 'none';
  if (clearBtn) clearBtn.style.display = 'none';
  if (hint) hint.innerText = '';
}

let isUnifiedExpenseModalMode = false;

function openNewAccountingEntryModal(defaultType = 'SORTIE', opts = {}) {
  isUnifiedExpenseModalMode = Boolean(opts && opts.unifiedExpenseMode);
  const canEnterIncome = isPartnerOrHigherUser() || hasPermission('accounting.view');
  const radioRow = document.getElementById('accTypeRadioRow');
  if (radioRow) {
    radioRow.style.display = (isUnifiedExpenseModalMode || !canEnterIncome) ? 'none' : 'flex';
  }
  if (!isUnifiedExpenseModalMode && defaultType === 'ENTREE' && canEnterIncome) {
    document.getElementById('accTypeRadioEntree').checked = true;
  } else {
    document.getElementById('accTypeRadioSortie').checked = true;
  }
  onAccTypeChanged();

  const accPartnerSel = document.getElementById('accPartnerSelect');
  if (accPartnerSel) accPartnerSel.value = '';
  const accPartnerWrap = document.getElementById('accPartnerSelectWrap');
  if (accPartnerWrap) accPartnerWrap.style.display = 'none';

  document.getElementById('accLibelleInput').value = '';
  document.getElementById('accMontantInput').value = '';
  document.getElementById('accTiersInput').value = '';
  document.getElementById('accRefPieceInput').value = '';
  document.getElementById('accDateInput').value = new Date().toISOString().slice(0, 10);
  document.getElementById('accNotesInput').value = '';
  clearAccReceiptPhoto();
  updateAccEurConversion();

  document.getElementById('modalAccountingEntry').style.display = 'flex';
  FormDraftManager.check('accounting_entry');
}

function closeAccountingModal() {
  FormDraftManager.saveNow('accounting_entry');
  document.getElementById('modalAccountingEntry').style.display = 'none';
}

function onAccTypeChanged() {
  const isEntree = document.getElementById('accTypeRadioEntree').checked;
  const selCat = document.getElementById('accCategorieSelect');
  selCat.innerHTML = '';

  const modalTitle = document.getElementById('modalAccTitle');
  const btnSubmit = document.getElementById('btnSubmitAccounting');

  if (isEntree) {
    modalTitle.innerHTML = `<i class="fa-solid fa-arrow-down text-success"></i> Saisir une Entrée de Trésorerie (Exploitation)`;
    btnSubmit.className = 'btn btn-success';
    btnSubmit.innerHTML = `<i class="fa-solid fa-circle-check"></i> Enregistrer l'Entrée de Fonds`;

    const entreesCategories = getAppReferentielList('accounting_income_categories');
    entreesCategories.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.value;
      opt.innerText = c.label;
      selCat.appendChild(opt);
    });
  } else {
    modalTitle.innerHTML = `<i class="fa-solid fa-receipt text-danger"></i> Nouvelle Dépense`;
    btnSubmit.className = 'btn btn-danger';
    btnSubmit.innerHTML = `<i class="fa-solid fa-circle-check"></i> Enregistrer la Dépense`;

    const sortiesCategories = getAppReferentielList('accounting_expense_categories');
    sortiesCategories.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.value;
      opt.innerText = c.label;
      selCat.appendChild(opt);
    });
    // Par défaut : 📌 Frais Divers Boutique (et non Achat Stock)
    if ([...selCat.options].some(o => o.value === 'FRAIS_DIVERS')) {
      selCat.value = 'FRAIS_DIVERS';
    } else {
      const fallbackDivers = [...selCat.options].find(o => /frais\s+divers/i.test(o.textContent || ''));
      if (fallbackDivers) selCat.value = fallbackDivers.value;
    }
  }
}

function updateAccEurConversion() {
  // Tout est désormais affiché uniquement en FCFA
}

async function submitAccountingEntry() {
  const isEntree = document.getElementById('accTypeRadioEntree').checked;
  const type = isEntree ? 'ENTREE' : 'SORTIE';
  const libelle = document.getElementById('accLibelleInput').value.trim();
  const montant = Number(document.getElementById('accMontantInput').value) || 0;
  const compte = document.getElementById('accCompteSelect').value;
  const partnerId = document.getElementById('accPartnerSelect')?.value || null;
  const categorie = document.getElementById('accCategorieSelect').value;
  const tiers = document.getElementById('accTiersInput').value.trim();
  const refPiece = document.getElementById('accRefPieceInput').value.trim();
  const date = document.getElementById('accDateInput').value;
  const notes = document.getElementById('accNotesInput').value.trim();
  const receiptPhoto = (document.getElementById('accReceiptPhotoData')?.value || '').trim();

  if (!libelle) {
    showAppToast("Libellé Requis", "Veuillez renseigner un libellé clair décrivant l'opération.", "warning");
    return;
  }
  if (montant <= 0) {
    showAppToast("Montant Invalide", "Veuillez renseigner un montant valide supérieur à 0 FCFA.", "warning");
    return;
  }

  showTransactionConfirmModal({
    title: isEntree ? "Confirmation d'Entrée Comptable (Recette)" : "Confirmation — Nouvelle Dépense",
    opBadge: isEntree ? "RECETTE / ENTRÉE TRÉSORERIE" : "DÉPENSE COMPTABLE",
    amount: montant,
    details: [
      { label: "Libellé", value: `<strong>${escapeDialogHtml(libelle)}</strong>`, fullWidth: true },
      { label: "Compte / Moyen", value: `<span class="status-pill blue">${escapeDialogHtml(compte)}</span>` },
      { label: "Catégorie", value: escapeDialogHtml(categorie) },
      { label: "Tiers / Bénéficiaire", value: escapeDialogHtml(tiers || '-') },
      { label: "Réf. / Justificatif", value: `${escapeDialogHtml(refPiece || '-')}${receiptPhoto ? ' • 📷 Photo jointe' : ''}` },
      { label: "Imputation", value: isEntree ? "+ Recette comptable" : "Comptabilité (non déduite de la caisse)", highlight: isEntree ? 'green' : 'red' }
    ],
    onConfirm: async () => {
      const payload = {
        type,
        libelle,
        montant,
        compte,
        partner_id: partnerId,
        categorie,
        tiers,
        reference_piece: refPiece,
        date,
        notes,
        receipt_photo_url: receiptPhoto
      };

      const res = await api('/api/accounting/entries', 'POST', payload);
      if (res.success && res.entry) {
        clearAccReceiptPhoto();
        closeAccountingModal();
        FormDraftManager.clear('accounting_entry');
        await refreshFinanceViews();
        showAppToast(
          isEntree ? "Recette enregistrée" : "Dépense enregistrée",
          `${res.entry.numero_ecriture} — ${libelle} (${montant.toLocaleString()} FCFA)${receiptPhoto ? ' avec photo du reçu' : ''}.`,
          "success",
          4000
        );
      } else {
        showAppToast("Erreur", res.message || "Erreur lors de l'enregistrement.", "error");
      }
    }
  });
}

async function deleteAccountingEntry(id) {
  const ok = await openAppConfirmDialog({
    title: "Annuler l'écriture comptable",
    message: "Voulez-vous vraiment annuler cette écriture comptable ?\nCette action sera tracée dans le journal d'audit.",
    confirmText: "Annuler l'écriture",
    variant: 'danger',
    icon: 'fa-file-circle-xmark'
  });
  if (!ok) return;
  const res = await api(`/api/accounting/entries/${id}`, 'DELETE');
  if (res.success) {
    await refreshFinanceViews();
    showAppToast("Écriture annulée", "L'écriture comptable a été annulée et journalisée.", "info", 3500);
  } else {
    showAppToast("Erreur d'annulation", res.message || "Erreur lors de l'annulation.", "error", 4500);
  }
}

// ====================================================================
// 9. ÉCRAN AUDIT & CONTRÔLE (ASSOCIÉ À L'ÉTRANGER)
// ====================================================================
async function loadAuditLogs() {
  const res = await api('/api/audit/logs');
  if (res.success && res.logs) {
    auditTableCtrl.setData(res.logs);
  }
}

// ====================================================================
// 9. DOCUMENTS IMPRIMABLES — STANDARD INTERNATIONAL & OHADA
//    (Code opérateur interne par acronyme, jamais le nom complet sur le reçu client)
// ====================================================================
function computeClientUserAcronym(name) {
  const cleaned = String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/(?:^|\s)(M\.|MR\.?|MME\.?|MLLE\.?|DR\.?|PR\.?|ETS\.?|STE\.?)(?=\s|$)/gi, ' ')
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 3).map(w => w[0]).join('').toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  return 'OP';
}

function resolveDocumentSellerCode(doc) {
  if (!doc || typeof doc !== 'object') return 'OP';
  if (doc.vendeur_code && String(doc.vendeur_code).trim()) {
    return String(doc.vendeur_code).trim().toUpperCase();
  }
  if (doc.caissier_code && String(doc.caissier_code).trim()) {
    return String(doc.caissier_code).trim().toUpperCase();
  }
  const allUsers = Array.isArray(usersList) ? usersList : [];
  if (doc.vendeur_id) {
    const byId = allUsers.find(u => u.id === doc.vendeur_id);
    if (byId) return (byId.acronym || computeClientUserAcronym(byId.name)).toUpperCase();
  }
  const rawName = doc.vendeur_name || doc.caissier_name || doc.created_by || '';
  if (rawName) {
    const byName = allUsers.find(u => u.name && u.name.trim().toLowerCase() === String(rawName).trim().toLowerCase());
    if (byName) return (byName.acronym || computeClientUserAcronym(byName.name)).toUpperCase();
    return computeClientUserAcronym(rawName);
  }
  if (currentUser) {
    return (currentUser.acronym || computeClientUserAcronym(currentUser.name)).toUpperCase();
  }
  return 'OP';
}

function numberToFrenchWords(num) {
  const n = Math.round(Math.abs(Number(num) || 0));
  if (n === 0) return 'zéro';

  const units = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
    'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const tens = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

  const under100 = (val) => {
    if (val < 20) return units[val];
    const t = Math.floor(val / 10);
    const u = val % 10;
    if (t === 7 || t === 9) {
      const rem = u + 10;
      if (t === 7 && u === 1) return 'soixante et onze';
      return `${tens[t]}-${units[rem]}`;
    }
    if (t === 8) {
      if (u === 0) return 'quatre-vingts';
      return `quatre-vingt-${units[u]}`;
    }
    if (u === 0) return tens[t];
    if (u === 1) return `${tens[t]} et un`;
    return `${tens[t]}-${units[u]}`;
  };

  const under1000 = (val) => {
    const h = Math.floor(val / 100);
    const rem = val % 100;
    let out = '';
    if (h > 0) {
      out = h === 1 ? 'cent' : `${units[h]} cent${rem === 0 ? 's' : ''}`;
    }
    if (rem > 0) {
      out = out ? `${out} ${under100(rem)}` : under100(rem);
    }
    return out;
  };

  const parts = [];
  const billions = Math.floor(n / 1000000000);
  const millions = Math.floor((n % 1000000000) / 1000000);
  const thousands = Math.floor((n % 1000000) / 1000);
  const rest = n % 1000;

  if (billions > 0) {
    parts.push(`${under1000(billions)} milliard${billions > 1 ? 's' : ''}`);
  }
  if (millions > 0) {
    parts.push(`${under1000(millions)} million${millions > 1 ? 's' : ''}`);
  }
  if (thousands > 0) {
    parts.push(thousands === 1 ? 'mille' : `${under1000(thousands).replace(/quatre-vingts$/, 'quatre-vingt').replace(/cents$/, 'cent')} mille`);
  }
  if (rest > 0) {
    parts.push(under1000(rest));
  }
  return parts.join(' ').trim();
}

function formatPaymentModeLabel(mode) {
  const m = String(mode || 'especes').toLowerCase();
  if (m === 'especes' || m === 'cash') return 'Espèces';
  if (m.includes('momo')) return 'MTN Mobile Money';
  if (m.includes('orange')) return 'Orange Money';
  if (m.includes('virement')) return 'Virement Bancaire';
  if (m.includes('cheque')) return 'Chèque';
  if (m.includes('credit')) return 'Vente à Crédit';
  return mode ? String(mode).toUpperCase() : 'Espèces';
}

function getInvoiceLogoHtml(isWatermark = false) {
  return `<img src="/img/logo-grund.png" alt="GRUND MATERIALS"${isWatermark ? ' aria-hidden="true"' : ''}>`;
}

function renderInvoiceBrandHeader({ comp, docBadge, docNumber, docDateStr, sellerCode, extraMetaHtml = '' }) {
  const compName = escapeDialogHtml(comp.name || 'GRUND MATERIALS');
  const slogan = escapeDialogHtml(comp.slogan || 'Matériaux de Construction, Carrelage & Couverture');
  const site = escapeDialogHtml(comp.physical_site || (typeof getDefaultPhysicalSite === 'function' ? getDefaultPhysicalSite() : '') || '');
  const address = escapeDialogHtml(comp.address || 'Douala, Cameroun');
  const fullLoc = site && !address.toLowerCase().includes(site.toLowerCase()) ? `${site} • ${address}` : (site || address);
  const phone = escapeDialogHtml(comp.phone || '');
  const email = escapeDialogHtml(comp.email || '');
  const fiscalParts = [];
  if (comp.niu) fiscalParts.push(`<strong>NIU :</strong> ${escapeDialogHtml(comp.niu)}`);
  if (comp.rccm) fiscalParts.push(`<strong>RCCM :</strong> ${escapeDialogHtml(comp.rccm)}`);

  return `
    <div class="inv-top-header">
      <div class="inv-brand-block">
        <div class="inv-brand-emblem">${getInvoiceLogoHtml(false)}</div>
        <div>
          <h2 class="inv-brand-name">${compName}</h2>
          <div class="inv-brand-slogan">${slogan}</div>
          <div class="inv-brand-contact">
            <div>${fullLoc}</div>
            <div>
              ${phone ? `Tél. : <strong>${phone}</strong>` : ''}
              ${phone && email ? ' &nbsp;|&nbsp; ' : ''}
              ${email ? `E-mail : ${email}` : ''}
            </div>
            ${fiscalParts.length > 0 ? `<div style="margin-top:2px;">${fiscalParts.join(' &nbsp;•&nbsp; ')}</div>` : ''}
          </div>
        </div>
      </div>
      <div class="inv-doc-meta">
        <div class="inv-doc-pill">${escapeDialogHtml(docBadge)}</div>
        <div class="inv-doc-number">N° ${escapeDialogHtml(docNumber || '---')}</div>
        <div class="inv-doc-date">Date : <strong>${escapeDialogHtml(docDateStr)}</strong></div>
        <div class="inv-operator-chip" title="Code opérateur interne">Réf. Vendeur : ${escapeDialogHtml(sellerCode)}</div>
        ${extraMetaHtml}
      </div>
    </div>
  `;
}

let activePrintAutoStampKey = 'PAYE_LIVRE';

function buildInvoiceStampHtml(stampKey, compName) {
  const companyLabel = escapeDialogHtml((compName || 'GRUND MATERIALS').toUpperCase());
  const resolvedKey = stampKey === 'auto' ? activePrintAutoStampKey : stampKey;
  const testStampHtml = (String(appEnvironment || '').toLowerCase() === 'test')
    ? `
      <div class="inv-stamp stamp-test-specimen">
        <div class="inv-stamp-company">ENVIRONNEMENT TEST</div>
        <div class="inv-stamp-label">SPÉCIMEN • TEST</div>
      </div>
    `
    : '';
  if (!resolvedKey || resolvedKey === 'NONE') return testStampHtml;

  const map = {
    NON_LIVRE: { label: 'NON LIVRÉ', cls: '' },
    LIVRE: { label: 'LIVRÉ', cls: 'stamp-green' },
    PAYE_LIVRE: { label: 'PAYÉ & LIVRÉ', cls: 'stamp-green' },
    PARTIEL: { label: 'PAIEMENT PARTIEL', cls: 'stamp-amber' }
  };
  const cfg = map[resolvedKey] || map.NON_LIVRE;
  return `
    <div class="inv-stamp ${cfg.cls}">
      <div class="inv-stamp-company">${companyLabel}</div>
      <div class="inv-stamp-label">${cfg.label}</div>
    </div>
    ${testStampHtml}
  `;
}

function updatePrintDocStamp(val) {
  const zone = document.getElementById('invDynamicStampZone');
  if (!zone) return;
  const comp = companySettings || {};
  zone.innerHTML = buildInvoiceStampHtml(val || 'auto', comp.name || 'GRUND MATERIALS');
}

function viewPrintReceipt(type, dataOrId) {
  const container = document.getElementById('printContent');
  const comp = companySettings || {};
  const stampCtrlWrap = document.getElementById('printStampControlWrap');
  const stampSel = document.getElementById('printStampSelect');

  if (stampCtrlWrap) stampCtrlWrap.style.display = (type === 'invoice' || type === 'order_deposit' || type === 'final_invoice') ? 'inline-flex' : 'none';
  if (stampSel) stampSel.value = 'auto';

  if (type === 'invoice') {
    const sale = dataOrId;
    const sellerCode = resolveDocumentSellerCode(sale);
    const items = Array.isArray(sale.items) ? sale.items : [];
    const grossTotal = items.reduce((acc, it) => {
      const m2F = getStoredSaleItemM2Factor(it);
      const lineT = Number(it.total_ttc) || Math.round((Number(it.prix_unitaire_ttc) || 0) * (Number(it.quantite) || 0) * m2F);
      return acc + lineT;
    }, 0);
    const remise = Number(sale.remise_fcfa) || 0;
    const totalNet = Number(sale.total_ttc) || Math.max(0, grossTotal - remise);
    const reg = sale.reglement || {};
    const montantPaye = reg.montant_paye !== undefined ? Number(reg.montant_paye) : totalNet;
    const resteAPayer = reg.montant_credit !== undefined ? Number(reg.montant_credit) : Math.max(0, totalNet - montantPaye);
    const reliquat = Number(reg.reliquat_monnaie) || 0;

    const isUnDelivered = Boolean(sale.has_backorder || Number(sale.total_a_commander) > 0);
    activePrintAutoStampKey = isUnDelivered
      ? 'NON_LIVRE'
      : (resteAPayer > 0 ? 'PARTIEL' : 'PAYE_LIVRE');

    const dateObj = sale.date ? new Date(sale.date) : new Date();
    const dateStr = `${dateObj.toLocaleDateString('fr-FR')} • ${dateObj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    const fillerCount = Math.max(0, 4 - items.length);
    const fillerRows = Array.from({ length: fillerCount }).map(() => '<tr class="inv-filler-row"><td></td><td></td><td></td><td></td></tr>').join('');

    const clientName = (sale.client && sale.client.name) || 'Client Comptoir Particulier';
    const clientPhone = (sale.client && sale.client.phone) || '';
    const clientAddr = [sale.client && sale.client.address, sale.client && sale.client.city].filter(Boolean).join(', ');
    const legalFooter = escapeDialogHtml(comp.ticket_footer || 'Les marchandises vendues et livrées ne sont ni reprises ni échangées après contrôle à la sortie. Nous déclinons toute responsabilité pour les dommages survenus lors du transport assuré par le client.');

    container.innerHTML = `
      <div class="inv-doc">
        ${renderInvoiceBrandHeader({
          comp,
          docBadge: 'FACTURE',
          docNumber: sale.invoice_number || sale.id,
          docDateStr: dateStr,
          sellerCode
        })}

        <div class="inv-client-bar">
          <div class="inv-client-left">
            <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.5px; color:#64748b; font-weight:700;">DOIT / CLIENT</div>
            <div style="font-size:15px; font-weight:800; color:#0f172a; margin-top:2px;">${escapeDialogHtml(clientName)}</div>
            <div style="font-size:12px; color:#334155; margin-top:2px;">
              ${clientPhone ? `Tél. : <strong>${escapeDialogHtml(clientPhone)}</strong>` : ''}
              ${clientPhone && clientAddr ? ' &nbsp;•&nbsp; ' : ''}
              ${clientAddr ? escapeDialogHtml(clientAddr) : ''}
            </div>
          </div>
          <div class="inv-client-right">
            <div>Règlement : <strong>${escapeDialogHtml(formatPaymentModeLabel(reg.mode))}</strong></div>
            ${sale.bon_sortie_id ? `<div>Bon de sortie : <strong>${escapeDialogHtml(sale.bon_sortie_id)}</strong></div>` : ''}
            ${reg.date_echeance ? `<div style="color:#dc2626;">Échéance solde : <strong>${escapeDialogHtml(reg.date_echeance)}</strong></div>` : ''}
          </div>
        </div>

        <div class="inv-table-wrap">
          <div class="inv-watermark">
            ${getInvoiceLogoHtml(true)}
            <div class="inv-watermark-text">${escapeDialogHtml(comp.name || 'GRUND MATERIALS')}</div>
          </div>
          <table class="inv-table">
            <thead>
              <tr>
                <th style="text-align:left; width:48%;">Désignations</th>
                <th style="text-align:center; width:14%;">Qté</th>
                <th style="text-align:right; width:18%;">P.U (FCFA)</th>
                <th style="text-align:right; width:20%;">P. Total (FCFA)</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(it => {
                const qty = Number(it.quantite) || 0;
                const pu = Number(it.prix_unitaire_ttc) || 0;
                const isTileM2 = it.is_tile_m2 === true;
                const m2F = getStoredSaleItemM2Factor(it);
                const surfTot = isTileM2 ? Math.round(qty * m2F * 100) / 100 : 0;
                const lineTotal = Number(it.total_ttc) || Math.round(pu * qty * m2F);
                const refCode = getProductRefCode(it);
                const subInfo = [it.format, isTileM2 ? `${formatM2Value(m2F)} m²/ctn` : ''].filter(Boolean).join(' • ');
                const backorderNote = (Number(it.quantite_a_commander) > 0)
                  ? `<div style="font-size:10.5px; color:#1d4ed8; font-weight:700; margin-top:2px;">À livrer / Commande : ${Number(it.quantite_a_commander)} ${escapeDialogHtml(it.unite_vente || '')}</div>`
                  : '';
                return `
                  <tr>
                    <td>
                      <strong>${escapeDialogHtml(it.name || '')}</strong>${refCode ? ` <span style="font-family:monospace; font-size:10.5px; color:#475569; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:3px; padding:0 4px; margin-left:4px;">${escapeDialogHtml(refCode)}</span>` : ''}
                      ${subInfo ? `<div style="font-size:11px; color:#475569;">${escapeDialogHtml(subInfo)}</div>` : ''}
                      ${backorderNote}
                    </td>
                    <td style="text-align:center; font-weight:700;">
                      ${qty} ${escapeDialogHtml(it.unite_vente || (isTileM2 ? 'carton' : ''))}
                      ${isTileM2 ? `<div style="font-size:10px; font-weight:500; color:#475569;">(${formatM2Value(surfTot)} m²)</div>` : ''}
                    </td>
                    <td style="text-align:right;">${pu.toLocaleString('fr-FR')}${isTileM2 ? '<span style="font-size:10px; color:#475569;"> /m²</span>' : ''}</td>
                    <td style="text-align:right;"><strong>${lineTotal.toLocaleString('fr-FR')}</strong></td>
                  </tr>
                `;
              }).join('')}
              ${fillerRows}
            </tbody>
          </table>
        </div>

        <div class="inv-summary-row">
          <div class="inv-stamp-zone" id="invDynamicStampZone">
            ${buildInvoiceStampHtml('auto', comp.name || 'GRUND MATERIALS')}
          </div>
          <div class="inv-totals-box">
            ${remise > 0 ? `
              <div class="inv-total-line">
                <span>Sous-total Brut</span>
                <strong>${grossTotal.toLocaleString('fr-FR')} FCFA</strong>
              </div>
              <div class="inv-total-line" style="color:#b45309;">
                <span>Remise${sale.motif_remise ? ` (${escapeDialogHtml(sale.motif_remise)})` : ''}</span>
                <strong>− ${remise.toLocaleString('fr-FR')} FCFA</strong>
              </div>
            ` : ''}
            <div class="inv-total-line grand">
              <span>TOTAL NET</span>
              <span>${totalNet.toLocaleString('fr-FR')} FCFA</span>
            </div>
            <div class="inv-total-line paid">
              <span>Avance / Montant Versé (Av.)</span>
              <span>${montantPaye.toLocaleString('fr-FR')} FCFA</span>
            </div>
            ${resteAPayer > 0 ? `
              <div class="inv-total-line due">
                <span>Reste à Payer (R.)</span>
                <span>${resteAPayer.toLocaleString('fr-FR')} FCFA</span>
              </div>
            ` : ''}
            ${reliquat > 0 ? `
              <div class="inv-total-line">
                <span>Monnaie rendue</span>
                <strong>${reliquat.toLocaleString('fr-FR')} FCFA</strong>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="inv-legal-notes">
          ${legalFooter}
          ${(comp.momo_merchant || comp.om_merchant) ? `<div style="margin-top:3px; color:#334155;"><strong>Paiements Mobile :</strong> ${comp.momo_merchant ? `MTN MoMo : ${escapeDialogHtml(comp.momo_merchant)}` : ''}${comp.momo_merchant && comp.om_merchant ? ' • ' : ''}${comp.om_merchant ? `Orange Money : ${escapeDialogHtml(comp.om_merchant)}` : ''}</div>` : ''}
        </div>

        <div class="inv-signatures">
          <div class="inv-sig-col">
            <div class="inv-sig-title">Le Client</div>
            <div class="inv-sig-sub">Lu et approuvé</div>
          </div>
          <div class="inv-sig-col">
            <div class="inv-sig-title">Le Vendeur / Cachet</div>
            <div class="inv-sig-sub">Code opérateur : <strong>${escapeDialogHtml(sellerCode)}</strong></div>
          </div>
        </div>
      </div>
    `;
  }
  else if (type === 'order_deposit') {
    const order = (typeof dataOrId === 'object' && dataOrId !== null)
      ? dataOrId
      : customerOrdersList.find(o => o.id === dataOrId);
    if (!order) return;

    const sellerCode = resolveDocumentSellerCode(order);
    const isLayaway = (order.type_commande === 'PLAN_EPARGNE_MENSUALITES');
    const versements = (order.versements && order.versements.length > 0) ? order.versements : [
      {
        numero_tranche: 1,
        date: order.date_commande || new Date().toISOString(),
        montant: order.acompte_verse || 0,
        mode: order.acompte_reglement?.mode || 'especes',
        motif: 'Acompte initial de réservation'
      }
    ];
    const totalOrder = Number(order.total_ttc) || 0;
    const totalPaid = Number(order.cumul_versements || order.acompte_verse) || 0;
    const remaining = Number(order.solde_restant) || Math.max(0, totalOrder - totalPaid);
    activePrintAutoStampKey = remaining === 0 ? 'PAYE_LIVRE' : 'NON_LIVRE';

    container.innerHTML = `
      <div class="inv-doc">
        ${renderInvoiceBrandHeader({
          comp,
          docBadge: isLayaway ? "CARNET MENSUALITÉS" : "REÇU D'ACOMPTE",
          docNumber: order.order_number,
          docDateStr: new Date(order.date_commande || Date.now()).toLocaleDateString('fr-FR'),
          sellerCode
        })}

        <div class="inv-client-bar">
          <div class="inv-client-left">
            <div style="font-size:11px; text-transform:uppercase; color:#64748b; font-weight:700;">DOIT / CLIENT</div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">${escapeDialogHtml(order.client?.name || '')}</div>
            ${order.client?.phone ? `<div style="font-size:12px;">Tél. : <strong>${escapeDialogHtml(order.client.phone)}</strong></div>` : ''}
          </div>
          <div class="inv-client-right">
            ${isLayaway
              ? `<div style="color:#b45309; font-weight:700;">Paiement par mensualités</div><div>Enlèvement à solde nul</div>`
              : `<div>Délai estimé : <strong>${order.delai_estime_jours || 2} jours</strong></div>`}
          </div>
        </div>

        <div class="inv-table-wrap">
          <div class="inv-watermark">
            ${getInvoiceLogoHtml(true)}
            <div class="inv-watermark-text">${escapeDialogHtml(comp.name || 'GRUND MATERIALS')}</div>
          </div>
          <table class="inv-table">
            <thead>
              <tr>
                <th style="text-align:left;">Désignations</th>
                <th style="text-align:center;">Qté</th>
                <th style="text-align:right;">P.U (FCFA)</th>
                <th style="text-align:right;">P. Total (FCFA)</th>
              </tr>
            </thead>
            <tbody>
              ${(order.items || []).map(it => {
                const refCode = getProductRefCode(it);
                return `
                <tr>
                  <td><strong>${escapeDialogHtml(it.name || '')}</strong>${refCode ? ` <span style="font-family:monospace; font-size:10.5px; color:#475569; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:3px; padding:0 4px; margin-left:4px;">${escapeDialogHtml(refCode)}</span>` : ''} ${it.format ? `<span style="color:#475569;">(${escapeDialogHtml(it.format)})</span>` : ''}</td>
                  <td style="text-align:center; font-weight:700;">${it.quantite} ${escapeDialogHtml(it.unite_vente || '')}</td>
                  <td style="text-align:right;">${Number(it.prix_unitaire_ttc).toLocaleString('fr-FR')}</td>
                  <td style="text-align:right;"><strong>${Number(it.prix_unitaire_ttc * it.quantite).toLocaleString('fr-FR')}</strong></td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div style="margin:12px 0;">
          <div style="font-size:11.5px; font-weight:800; color:#1e3a8a; margin-bottom:5px; text-transform:uppercase;">Historique des Versements Reçus</div>
          <table class="print-table" style="font-size:11.5px; margin:0;">
            <thead><tr><th>Tranche</th><th>Date & Heure</th><th style="text-align:right;">Montant Versé</th><th>Mode</th><th>Réf / Motif</th></tr></thead>
            <tbody>
              ${versements.map((v, idx, arr) => {
                const isLatest = (idx === arr.length - 1);
                return `
                  <tr style="${isLatest ? 'background:#ecfdf5; font-weight:700;' : ''}">
                    <td>Tranche N°${v.numero_tranche || (idx + 1)}</td>
                    <td>${new Date(v.date).toLocaleString('fr-FR')}</td>
                    <td style="font-weight:800; color:#15803d; text-align:right;">+${Number(v.montant).toLocaleString('fr-FR')} FCFA</td>
                    <td>${escapeDialogHtml(formatPaymentModeLabel(v.mode))}</td>
                    <td>${escapeDialogHtml(v.motif || v.ref || '-')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="inv-summary-row">
          <div class="inv-stamp-zone" id="invDynamicStampZone">
            ${buildInvoiceStampHtml('auto', comp.name || 'GRUND MATERIALS')}
          </div>
          <div class="inv-totals-box">
            <div class="inv-total-line grand">
              <span>TOTAL COMMANDE</span>
              <span>${totalOrder.toLocaleString('fr-FR')} FCFA</span>
            </div>
            <div class="inv-total-line paid">
              <span>Avances Reçues (Av.)</span>
              <span>${totalPaid.toLocaleString('fr-FR')} FCFA</span>
            </div>
            <div class="inv-total-line ${remaining > 0 ? 'due' : 'paid'}">
              <span>Reste à Payer (R.)</span>
              <span>${remaining.toLocaleString('fr-FR')} FCFA</span>
            </div>
          </div>
        </div>

        <div class="inv-signatures">
          <div class="inv-sig-col">
            <div class="inv-sig-title">Le Client</div>
          </div>
          <div class="inv-sig-col">
            <div class="inv-sig-title">Le Vendeur / Cachet</div>
            <div class="inv-sig-sub">Code opérateur : <strong>${escapeDialogHtml(sellerCode)}</strong></div>
          </div>
        </div>
      </div>
    `;
  }
  else if (type === 'final_invoice') {
    const order = typeof dataOrId === 'string' ? customerOrdersList.find(o => o.id === dataOrId) : dataOrId;
    if (!order) return;

    const sellerCode = resolveDocumentSellerCode(order);
    const totalOrder = Number(order.total_ttc) || 0;
    const totalPaid = Number(order.cumul_versements || totalOrder) || totalOrder;
    activePrintAutoStampKey = 'PAYE_LIVRE';

    container.innerHTML = `
      <div class="inv-doc">
        ${renderInvoiceBrandHeader({
          comp,
          docBadge: 'FACTURE SOLDÉE',
          docNumber: order.facture_numero || 'FAC-FINAL',
          docDateStr: new Date().toLocaleDateString('fr-FR'),
          sellerCode,
          extraMetaHtml: `<div style="font-size:11px; color:#475569; margin-top:2px;">Commande : <strong>${escapeDialogHtml(order.order_number || '')}</strong></div>`
        })}

        <div class="inv-client-bar">
          <div class="inv-client-left">
            <div style="font-size:11px; text-transform:uppercase; color:#64748b; font-weight:700;">DOIT / CLIENT</div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">${escapeDialogHtml(order.client?.name || '')}</div>
            ${order.client?.phone ? `<div style="font-size:12px;">Tél. : <strong>${escapeDialogHtml(order.client.phone)}</strong></div>` : ''}
          </div>
          <div class="inv-client-right">
            <div style="color:#15803d; font-weight:800;">SOLDE INTÉGRALEMENT PAYÉ</div>
          </div>
        </div>

        <div class="inv-table-wrap">
          <div class="inv-watermark">
            ${getInvoiceLogoHtml(true)}
            <div class="inv-watermark-text">${escapeDialogHtml(comp.name || 'GRUND MATERIALS')}</div>
          </div>
          <table class="inv-table">
            <thead>
              <tr>
                <th style="text-align:left;">Désignations</th>
                <th style="text-align:center;">Qté</th>
                <th style="text-align:right;">P.U (FCFA)</th>
                <th style="text-align:right;">P. Total (FCFA)</th>
              </tr>
            </thead>
            <tbody>
              ${(order.items || []).map(it => {
                const refCode = getProductRefCode(it);
                return `
                <tr>
                  <td><strong>${escapeDialogHtml(it.name || '')}</strong>${refCode ? ` <span style="font-family:monospace; font-size:10.5px; color:#475569; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:3px; padding:0 4px; margin-left:4px;">${escapeDialogHtml(refCode)}</span>` : ''}</td>
                  <td style="text-align:center; font-weight:700;">${it.quantite} ${escapeDialogHtml(it.unite_vente || '')}</td>
                  <td style="text-align:right;">${Number(it.prix_unitaire_ttc).toLocaleString('fr-FR')}</td>
                  <td style="text-align:right;"><strong>${Number(it.prix_unitaire_ttc * it.quantite).toLocaleString('fr-FR')}</strong></td>
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="inv-summary-row">
          <div class="inv-stamp-zone" id="invDynamicStampZone">
            ${buildInvoiceStampHtml('auto', comp.name || 'GRUND MATERIALS')}
          </div>
          <div class="inv-totals-box">
            <div class="inv-total-line grand">
              <span>TOTAL FACTURE</span>
              <span>${totalOrder.toLocaleString('fr-FR')} FCFA</span>
            </div>
            <div class="inv-total-line paid">
              <span>Montant Réglé</span>
              <span>${totalPaid.toLocaleString('fr-FR')} FCFA</span>
            </div>
            <div class="inv-total-line paid">
              <span>Reste à Payer</span>
              <span>0 FCFA</span>
            </div>
          </div>
        </div>

        <div class="inv-signatures">
          <div class="inv-sig-col">
            <div class="inv-sig-title">Le Client</div>
          </div>
          <div class="inv-sig-col">
            <div class="inv-sig-title">Le Vendeur / Cachet</div>
            <div class="inv-sig-sub">Code opérateur : <strong>${escapeDialogHtml(sellerCode)}</strong></div>
          </div>
        </div>
      </div>
    `;
  }
  else if (type === 'quote') {
    const quote = typeof dataOrId === 'string' ? quotesList.find(q => q.id === dataOrId || q.quote_number === dataOrId) : dataOrId;
    if (!quote) return;

    const sellerCode = resolveDocumentSellerCode(quote);
    const totalNet = Number(quote.total_ttc) || 0;
    const remise = Number(quote.remise_fcfa) || 0;

    container.innerHTML = `
      <div class="inv-doc">
        ${renderInvoiceBrandHeader({
          comp,
          docBadge: 'FACTURE PROFORMA',
          docNumber: quote.quote_number,
          docDateStr: new Date(quote.date).toLocaleDateString('fr-FR'),
          sellerCode,
          extraMetaHtml: `<div style="font-size:11px; color:#b45309; font-weight:700; margin-top:3px;">Validité : ${quote.validite_jours || 15} jours</div>`
        })}

        <div class="inv-client-bar">
          <div class="inv-client-left">
            <div style="font-size:11px; text-transform:uppercase; color:#64748b; font-weight:700;">DESTINATAIRE / CLIENT</div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">${escapeDialogHtml(quote.client?.name || '')}</div>
            <div style="font-size:12px; color:#334155;">
              ${quote.client?.phone ? `Tél. : <strong>${escapeDialogHtml(quote.client.phone)}</strong>` : ''}
              ${quote.client?.phone && quote.client?.city ? ' • ' : ''}
              ${quote.client?.city ? escapeDialogHtml(quote.client.city) : ''}
            </div>
          </div>
          <div class="inv-client-right">
            ${comp.momo_merchant ? `<div>MTN MoMo : <strong>${escapeDialogHtml(comp.momo_merchant)}</strong></div>` : ''}
            ${comp.om_merchant ? `<div>Orange Money : <strong>${escapeDialogHtml(comp.om_merchant)}</strong></div>` : ''}
          </div>
        </div>

        <div class="inv-table-wrap">
          <div class="inv-watermark">
            ${getInvoiceLogoHtml(true)}
            <div class="inv-watermark-text">${escapeDialogHtml(comp.name || 'GRUND MATERIALS')}</div>
          </div>
          <table class="inv-table">
            <thead>
              <tr>
                <th style="text-align:left;">Désignations</th>
                <th style="text-align:center;">Qté</th>
                <th style="text-align:right;">P.U TTC (FCFA)</th>
                <th style="text-align:right;">P. Total (FCFA)</th>
              </tr>
            </thead>
            <tbody>
              ${(quote.items || []).map(it => {
                const pu = Number(it.prix_unitaire_ttc || Math.round((Number(it.prix_unitaire_ht) || 0) * 1.1925));
                const qty = Number(it.quantite) || 0;
                const refCode = getProductRefCode(it);
                return `
                  <tr>
                    <td>
                      <strong>${escapeDialogHtml(it.name || it.designation || '')}</strong>${refCode ? ` <span style="font-family:monospace; font-size:10.5px; color:#475569; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:3px; padding:0 4px; margin-left:4px;">${escapeDialogHtml(refCode)}</span>` : ''}
                      ${it.format ? `<div style="font-size:11px; color:#475569;">${escapeDialogHtml(it.format)}</div>` : ''}
                    </td>
                    <td style="text-align:center; font-weight:700;">${qty} ${escapeDialogHtml(it.unite_vente || '')}</td>
                    <td style="text-align:right;">${pu.toLocaleString('fr-FR')}</td>
                    <td style="text-align:right;"><strong>${Math.round(pu * qty).toLocaleString('fr-FR')}</strong></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="inv-summary-row">
          <div style="flex:1; min-width:220px; font-size:11.5px; color:#475569;">
            ${quote.observations ? `<div><strong>Observations :</strong> ${escapeDialogHtml(quote.observations)}</div>` : ''}
            <div style="margin-top:4px;"><em>Offre valable ${quote.validite_jours || 15} jours à compter de la date d'émission, sous réserve de disponibilité des stocks.</em></div>
          </div>
          <div class="inv-totals-box">
            ${remise > 0 ? `
              <div class="inv-total-line" style="color:#b45309;">
                <span>Remise accordée</span>
                <strong>− ${remise.toLocaleString('fr-FR')} FCFA</strong>
              </div>
            ` : ''}
            <div class="inv-total-line grand">
              <span>TOTAL NET PROFORMA</span>
              <span>${totalNet.toLocaleString('fr-FR')} FCFA</span>
            </div>
          </div>
        </div>

        <div class="inv-signatures">
          <div class="inv-sig-col">
            <div class="inv-sig-title">Bon pour accord (Client)</div>
          </div>
          <div class="inv-sig-col">
            <div class="inv-sig-title">La Direction / Cachet</div>
            <div class="inv-sig-sub">Code opérateur : <strong>${escapeDialogHtml(sellerCode)}</strong></div>
          </div>
        </div>
      </div>
    `;
  }

  document.getElementById('modalPrint').style.display = 'flex';
}

function closePrintModal() {
  document.getElementById('modalPrint').style.display = 'none';
}

async function exportData(type) {
  try {
    const res = await fetch(`/api/export/csv/${encodeURIComponent(type)}`, {
      method: 'GET',
      credentials: 'same-origin'
    });
    if (!res.ok) {
      let errMsg = `Impossible d'exporter les données (HTTP ${res.status}).`;
      try {
        const j = await res.json();
        if (j && j.message) errMsg = j.message;
      } catch (_) {}
      showAppToast("Export Excel impossible", errMsg, "error", 4500);
      return;
    }

    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : `GRUND_MATERIALS_${type}_${new Date().toISOString().slice(0, 10)}.csv`;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 1000);

    showAppToast("Export Excel téléchargé", `Fichier « ${filename} » prêt à être ouvert dans Excel.`, "success", 3500);
  } catch (err) {
    console.error('exportData error:', err);
    showAppToast("Erreur export", "Erreur réseau lors du téléchargement du fichier Excel.", "error", 4000);
  }
}

const DEFAULT_PHYSICAL_SITE_CLIENT = "Commissariat Barrière avant station Green Oil";

const DEFAULT_REFERENTIELS_CLIENT = {
  storage_locations: [
    { value: DEFAULT_PHYSICAL_SITE_CLIENT, label: DEFAULT_PHYSICAL_SITE_CLIENT }
  ],
  tile_origins: [
    { value: "Camerounais", label: "🇨🇲 Carreaux Camerounais" },
    { value: "Italien", label: "🇮🇹 Carreaux Italiens" },
    { value: "Chinois", label: "🇨🇳 Carreaux Chinois" },
    { value: "Espagnol", label: "🇪🇸 Carreaux Espagnols" },
    { value: "Indien", label: "🇮🇳 Carreaux Indiens" },
    { value: "Turc", label: "🇹🇷 Carreaux Turcs" },
    { value: "Autre", label: "Autre provenance" }
  ],
  product_units: [
    { value: "carton", label: "Carton" },
    { value: "feuille", label: "Feuille (Tôle)" },
    { value: "sac", label: "Sac (Colle/Joint)" },
    { value: "paquet", label: "Paquet (Vis/Pointes)" },
    { value: "piece", label: "Pièce" },
    { value: "mètre linéaire", label: "Mètre Linéaire" }
  ],
  loss_types: [
    { value: "CASSE_CARREAUX", label: "Casse / Bris de carreaux" },
    { value: "AVARIE_TOLE", label: "Tôle pliée / rayée / déformée" },
    { value: "USAGE_BOUTIQUE", label: "Échantillon showroom / Usage boutique" }
  ],
  tile_calc_formats: [
    { value: "1.44", label: "60x60 cm (1.44 m²/ctn - 4 pcs)" },
    { value: "1.60", label: "40x40 cm (1.60 m²/ctn - 10 pcs)" },
    { value: "1.44_faience", label: "30x60 cm Faïence (1.44 m²/ctn)" },
    { value: "1.00", label: "30x30 cm Sol (1.00 m²/ctn)" }
  ],
  payment_modes: [
    { value: "especes", label: "Espèces (Caisse boutique)" },
    { value: "momo", label: "MTN Mobile Money" },
    { value: "orange_money", label: "Orange Money" },
    { value: "virement", label: "Virement Bancaire" }
  ],
  treasury_accounts: [
    { value: "caisse_especes", label: "💵 Caisse Espèces Boutique" },
    { value: "momo", label: "📱 MTN Mobile Money" },
    { value: "orange_money", label: "🟠 Orange Money" },
    { value: "banque_afriland", label: "🏦 Afriland First Bank" },
    { value: "banque_bicec", label: "🏦 Banque BICEC" }
  ],
  cash_expense_categories: [
    { value: "Dockers / Manutention", label: "Dockers / Manutentionnaires" },
    { value: "Carburant Groupe", label: "Carburant Groupe Électrogène" },
    { value: "Transport / Logistique", label: "Transport & Déplacement" },
    { value: "Divers Boutique", label: "Fournitures / Divers Boutique" }
  ],
  accounting_income_categories: [
    { value: "VENTE_MARCHANDISES", label: "Recette Vente Marchandises (Carreaux / Tôles)" },
    { value: "RECOUVREMENT_CREANCE", label: "Recouvrement Créance / Règlement Client Antérieur" },
    { value: "REMBOURSEMENT_FOURNISSEUR", label: "Remboursement ou Avoir Fournisseur" },
    { value: "AUTRE_RECETTE", label: "Autre Recette d'Exploitation" }
  ],
  accounting_expense_categories: [
    { value: "ACHAT_STOCK", label: "📦 Achat Stock & Approvisionnement" },
    { value: "LOYER_BOUTIQUE", label: "🏢 Loyer Boutique & Dépôt" },
    { value: "FONDS_COMMERCE", label: "📜 Rachat Fonds de Commerce & Droit au Bail" },
    { value: "ECHANTILLONS_FOURNISSEUR", label: "🏗️ Échantillons & Présentoirs Usine" },
    { value: "AMENAGEMENT_BOUTIQUE", label: "🛠️ Aménagement Showroom, Rayonnage & Peinture" },
    { value: "FRAIS_ETABLISSEMENT", label: "⚖️ Frais Notaire, Statuts, RCCM & Légalisation" },
    { value: "ENERGIE_EAU", label: "⚡ Énergie / Eau (ENEO / Camwater)" },
    { value: "TRANSPORT_LOGISTIQUE", label: "🚚 Transport, Fret & Dockers" },
    { value: "SALAIRES_AVANCES", label: "👥 Salaires & Avances" },
    { value: "COMMISSIONS_APPORTEURS", label: "🤝 Commissions Apporteurs" },
    { value: "IMPOTS_TAXES", label: "🏛️ Impôts & Taxes" },
    { value: "COMMUNICATION_INTERNET", label: "📶 Communication & Internet" },
    { value: "FRAIS_DIVERS", label: "📌 Frais Divers Boutique" }
  ],
  partner_expense_categories: [
    { value: "LOYER_BOUTIQUE", label: "🏢 Loyer Boutique / Dépôt & Caution" },
    { value: "FONDS_COMMERCE", label: "📜 Rachat Fonds de Commerce & Droit au Bail" },
    { value: "ECHANTILLONS_FOURNISSEUR", label: "🏗️ Échantillons & Présentoirs Usine" },
    { value: "AMENAGEMENT_BOUTIQUE", label: "🛠️ Aménagement Showroom, Rayonnage & Peinture" },
    { value: "FRAIS_ETABLISSEMENT", label: "⚖️ Frais Juridiques, Notaire & Statuts SARL" },
    { value: "ACHAT_STOCK", label: "📦 Achat Stock & Approvisionnement Initial" },
    { value: "TRANSPORT_LOGISTIQUE", label: "🚚 Fret, Transport Camion & Manutention" },
    { value: "FRAIS_DIVERS", label: "📌 Autre Frais Partenaire" }
  ],
  quote_validities: [
    { value: "15", label: "15 jours (Standard Cameroun)" },
    { value: "30", label: "30 jours (Un mois)" },
    { value: "7", label: "7 jours (Offre promotionnelle)" }
  ]
};

const REFERENTIELS_SCHEMA = [
  {
    key: 'storage_locations',
    domain: 'stock',
    domainLabel: '📦 Produits, Stock & Lieux de Stockage',
    title: 'Lieux de stockage / Dépôts',
    desc: 'Le 1er lieu est le site physique principal utilisé par défaut dans toute l\'application.',
    placeholder: 'Ex: Dépôt annexe Ndokoti...',
    isPrimaryFirst: true,
    valueMode: 'exact'
  },
  {
    key: 'tile_origins',
    domain: 'stock',
    domainLabel: '📦 Produits, Stock & Lieux de Stockage',
    title: 'Provenance / Dénomination des Carreaux',
    desc: 'Affiché sur la fiche article (catégorie carreaux) et dans le filtre catalogue WhatsApp.',
    placeholder: 'Ex: Brésilien, Portugais...',
    valueMode: 'exact'
  },
  {
    key: 'product_units',
    domain: 'stock',
    domainLabel: '📦 Produits, Stock & Lieux de Stockage',
    title: 'Unités de vente & conditionnement',
    desc: 'Unités proposées lors de la création ou modification d\'un article.',
    placeholder: 'Ex: Rouleau, Pot, Palette...',
    valueMode: 'exact'
  },
  {
    key: 'loss_types',
    domain: 'stock',
    domainLabel: '📦 Produits, Stock & Lieux de Stockage',
    title: 'Motifs de Casse / Avarie / Sortie exceptionnelle',
    desc: 'Options du menu déroulant lors d\'une déclaration de casse ou déclassement.',
    placeholder: 'Ex: Vol / Écart d\'inventaire...',
    valueMode: 'slug_upper'
  },
  {
    key: 'tile_calc_formats',
    domain: 'stock',
    domainLabel: '📦 Produits, Stock & Lieux de Stockage',
    title: 'Formats Carreaux (Calculatrice m² → Cartons)',
    desc: 'Indiquez la surface en m²/carton dans le libellé (ex: 80x80 cm (1.92 m²/ctn)).',
    placeholder: 'Ex: 80x80 cm (1.92 m²/ctn)',
    valueMode: 'numeric_m2'
  },
  {
    key: 'payment_modes',
    domain: 'finance',
    domainLabel: '💵 Caisse, Trésorerie & Comptabilité',
    title: 'Modes de règlement clients',
    desc: 'Proposés à la caisse, sur les acomptes, livraisons et recouvrements de crédits.',
    placeholder: 'Ex: Chèque Certifié, Carte Bancaire...',
    valueMode: 'slug_lower'
  },
  {
    key: 'treasury_accounts',
    domain: 'finance',
    domainLabel: '💵 Caisse, Trésorerie & Comptabilité',
    title: 'Comptes de trésorerie & Banques',
    desc: 'Comptes utilisés dans les dépenses, la comptabilité et les contributions partenaires.',
    placeholder: 'Ex: 🏦 UBA Cameroun, 💵 Coffre Direction...',
    valueMode: 'slug_lower'
  },
  {
    key: 'cash_expense_categories',
    domain: 'finance',
    domainLabel: '💵 Caisse, Trésorerie & Comptabilité',
    title: 'Catégories de petites dépenses de caisse',
    desc: 'Proposées lors d\'une sortie de caisse journalière (dockers, carburant...).',
    placeholder: 'Ex: Nettoyage & Entretien...',
    valueMode: 'exact'
  },
  {
    key: 'accounting_income_categories',
    domain: 'finance',
    domainLabel: '💵 Caisse, Trésorerie & Comptabilité',
    title: 'Catégories de recettes comptables',
    desc: 'Proposées en comptabilité lors d\'une saisie d\'entrée de trésorerie.',
    placeholder: 'Ex: Subvention / Produit exceptionnel...',
    valueMode: 'slug_upper'
  },
  {
    key: 'accounting_expense_categories',
    domain: 'finance',
    domainLabel: '💵 Caisse, Trésorerie & Comptabilité',
    title: 'Catégories de charges & dépenses d\'exploitation',
    desc: 'Utilisées dans le journal des dépenses, les filtres et les écritures comptables.',
    placeholder: 'Ex: 📣 Publicité & Marketing...',
    valueMode: 'slug_upper'
  },
  {
    key: 'partner_expense_categories',
    domain: 'finance',
    domainLabel: '💵 Caisse, Trésorerie & Comptabilité',
    title: 'Catégories de frais & apports partenaires',
    desc: 'Utilisées dans l\'onglet Actionnariat lors de l\'enregistrement d\'un frais partenaire.',
    placeholder: 'Ex: 🚚 Dédouanement Conteneur...',
    valueMode: 'slug_upper'
  },
  {
    key: 'quote_validities',
    domain: 'sales',
    domainLabel: '📜 Ventes & Devis',
    title: 'Durées de validité des devis (jours)',
    desc: 'Saisissez un nombre de jours (ex: 45 jours — Chantier BTP).',
    placeholder: 'Ex: 45 jours (Chantier BTP)',
    valueMode: 'days'
  }
];

let appReferentiels = JSON.parse(JSON.stringify(DEFAULT_REFERENTIELS_CLIENT));
let activeRefDomainFilter = 'all';

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDepotLabel(depotId) {
  const raw = String(depotId || '').trim();
  if (!raw || raw === 'BOUTIQUE' || raw === 'DEP-BONABERI' || raw === 'DEP-NDOKOTI') {
    return getDefaultPhysicalSite();
  }
  return raw;
}

function getDefaultPhysicalSite() {
  const fromComp = companySettings && companySettings.physical_site ? String(companySettings.physical_site).trim() : '';
  if (fromComp) return fromComp;
  const locs = getAppReferentielList('storage_locations');
  if (locs.length > 0) return locs[0].label || locs[0].value || DEFAULT_PHYSICAL_SITE_CLIENT;
  return DEFAULT_PHYSICAL_SITE_CLIENT;
}

function syncReferentielsFromCompany() {
  const saved = (companySettings && companySettings.referentiels && typeof companySettings.referentiels === 'object')
    ? companySettings.referentiels
    : {};
  const next = {};
  Object.keys(DEFAULT_REFERENTIELS_CLIENT).forEach(key => {
    if (Array.isArray(saved[key]) && saved[key].length > 0) {
      next[key] = saved[key].map(it => ({
        value: String(it.value !== undefined ? it.value : it.label || '').trim(),
        label: String(it.label || it.value || '').trim()
      })).filter(it => it.value && it.label);
    }
    if (!next[key] || next[key].length === 0) {
      next[key] = JSON.parse(JSON.stringify(DEFAULT_REFERENTIELS_CLIENT[key]));
    }
  });
  appReferentiels = next;
}

function getAppReferentielList(key) {
  if (appReferentiels && Array.isArray(appReferentiels[key]) && appReferentiels[key].length > 0) {
    return appReferentiels[key];
  }
  return DEFAULT_REFERENTIELS_CLIENT[key] || [];
}

function populateSelectFromList(selectId, items, opts = {}) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const prevValue = sel.value;
  sel.innerHTML = '';

  if (opts.prepend && Array.isArray(opts.prepend)) {
    opts.prepend.forEach(p => {
      const o = document.createElement('option');
      o.value = p.value;
      o.textContent = p.label;
      sel.appendChild(o);
    });
  }

  (items || []).forEach(it => {
    const o = document.createElement('option');
    o.value = it.value;
    o.textContent = it.label;
    sel.appendChild(o);
  });

  if (opts.append && Array.isArray(opts.append)) {
    opts.append.forEach(a => {
      const o = document.createElement('option');
      o.value = a.value;
      o.textContent = a.label;
      sel.appendChild(o);
    });
  }

  if (prevValue && [...sel.options].some(o => o.value === prevValue)) {
    sel.value = prevValue;
  } else if (sel.options.length > 0) {
    sel.selectedIndex = 0;
  }
}

function applyReferentielsToAllDropdowns() {
  const locs = getAppReferentielList('storage_locations');
  const tileOrigins = getAppReferentielList('tile_origins');
  const units = getAppReferentielList('product_units');
  const lossTypes = getAppReferentielList('loss_types');
  const calcFormats = getAppReferentielList('tile_calc_formats');
  const payModes = getAppReferentielList('payment_modes');
  const accounts = getAppReferentielList('treasury_accounts');
  const cashExpCats = getAppReferentielList('cash_expense_categories');
  const accExpCats = getAppReferentielList('accounting_expense_categories');
  const partnerExpCats = getAppReferentielList('partner_expense_categories');
  const quoteValidities = getAppReferentielList('quote_validities');

  // 1. Lieux de stockage
  populateSelectFromList('prodDepotSelect', locs);
  populateSelectFromList('entryDepotSelect', locs);

  // 2. Provenances carreaux
  populateSelectFromList('prodTileOriginSelect', tileOrigins, {
    prepend: [{ value: '', label: '-- Non précisée --' }]
  });
  populateSelectFromList('waProductOriginFilter', tileOrigins, {
    prepend: [{ value: 'all', label: 'Toutes provenances (carreaux)' }]
  });

  // 3. Unités de vente
  populateSelectFromList('prodUniteSelect', units);

  // 4. Motifs de casse / avarie
  populateSelectFromList('lossTypeSelect', lossTypes);

  // 5. Formats calculatrice carreaux
  populateSelectFromList('calcFormatSelect', calcFormats);

  // 6. Modes de règlement
  populateSelectFromList('instModeSelect', payModes);
  populateSelectFromList('orderAcompteModeSelect', payModes);
  populateSelectFromList('deliverPayModeSelect', payModes);
  populateSelectFromList('payCreditModeSelect', payModes);

  // 7. Comptes de trésorerie
  populateSelectFromList('filterExpCompte', accounts, {
    prepend: [{ value: '', label: 'Tous les comptes' }]
  });
  populateSelectFromList('filterAccCompte', accounts, {
    prepend: [{ value: '', label: 'Tous les comptes' }]
  });
  populateSelectFromList('accCompteSelect', accounts);
  populateSelectFromList('peCompteSelect', accounts);
  populateSelectFromList('addPartnerInitCompteSelect', accounts, {
    append: [{ value: 'FONDS_PROPRES_DIRECT', label: '🧾 Dépense payée directement par le partenaire' }]
  });
  populateSelectFromList('payCommModeSelect', accounts, {
    append: [
      { value: 'avoir_boutique', label: '🎁 Avoir Boutique (Bon d\'Achat Client)' },
      { value: 'deduction_credit', label: '📉 Déduction sur Crédit Client en Cours' }
    ]
  });

  // 8. Catégories de dépenses / charges
  populateSelectFromList('expCategorySelect', cashExpCats);
  populateSelectFromList('filterExpCategory', accExpCats, {
    prepend: [{ value: '', label: 'Toutes catégories de charges' }]
  });
  populateSelectFromList('peCategorySelect', partnerExpCats);

  // 9. Validités devis
  populateSelectFromList('quoteValiditySelect', quoteValidities);

  // 10. Catégories comptables dynamiques si le modal est déjà initialisé
  if (document.getElementById('accTypeRadioEntree')) {
    onAccTypeChanged();
  }
}

function buildReferentielItemFromInput(schema, rawText) {
  const label = String(rawText || '').trim();
  if (!label) return null;
  let value = label;
  if (schema.valueMode === 'slug_upper') {
    value = label
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase() || ('ITEM_' + Date.now());
  } else if (schema.valueMode === 'slug_lower') {
    value = label
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase() || ('item_' + Date.now());
  } else if (schema.valueMode === 'days') {
    const m = label.match(/(\d+)/);
    value = m ? m[1] : '15';
  } else if (schema.valueMode === 'numeric_m2') {
    const m = label.match(/(\d+(?:[.,]\d+)?)\s*m/i) || label.match(/(\d+[.,]\d+)/);
    value = m ? m[1].replace(',', '.') : '1.44';
  }
  return { value, label };
}

function filterReferentielsDomain(domain, btnEl = null) {
  activeRefDomainFilter = domain || 'all';
  document.querySelectorAll('#refDomainFilterBar .ref-domain-btn').forEach(b => {
    const isAct = b.dataset.domain === activeRefDomainFilter;
    b.className = `btn btn-sm ${isAct ? 'btn-primary active' : 'btn-outline-primary'} ref-domain-btn`;
  });
  renderReferentielsSettingsPage();
}

function renderReferentielsSettingsPage() {
  const container = document.getElementById('referentielsEditorContainer');
  if (!container) return;

  const domainOrder = ['stock', 'finance', 'sales'];
  const domainTitles = {
    stock: '📦 Produits, Stock & Lieux de Stockage',
    finance: '💵 Caisse, Trésorerie & Comptabilité',
    sales: '📜 Ventes & Devis'
  };

  let html = '';
  domainOrder.forEach(dom => {
    if (activeRefDomainFilter !== 'all' && activeRefDomainFilter !== dom) return;
    const schemas = REFERENTIELS_SCHEMA.filter(s => s.domain === dom);
    if (!schemas.length) return;

    html += `<div class="ref-domain-section">
      <div class="ref-domain-header">${domainTitles[dom]}</div>
      <div class="ref-cards-grid">`;

    schemas.forEach(sc => {
      const list = getAppReferentielList(sc.key);
      const rowsHtml = list.map((item, idx) => `
        <div class="ref-item-row ${sc.isPrimaryFirst && idx === 0 ? 'is-primary' : ''}">
          <input type="text" class="ref-item-label-input" value="${escapeHtmlAttr(item.label)}"
                 onchange="updateReferentielItemLabel('${sc.key}', ${idx}, this.value)"
                 title="Cliquez pour renommer cette option">
          ${sc.isPrimaryFirst && idx === 0 ? '<span class="ref-item-badge">Par défaut</span>' : ''}
          <button type="button" class="btn btn-sm btn-secondary" style="padding:3px 6px;" title="Monter" ${idx === 0 ? 'disabled' : ''} onclick="moveReferentielItem('${sc.key}', ${idx}, -1)">
            <i class="fa-solid fa-arrow-up"></i>
          </button>
          <button type="button" class="btn btn-sm btn-danger" style="padding:3px 7px;" title="Supprimer" ${list.length <= 1 ? 'disabled' : ''} onclick="removeReferentielItem('${sc.key}', ${idx})">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      `).join('');

      html += `
        <div class="ref-list-card">
          <div class="ref-list-card-head">
            <div>
              <div class="ref-list-card-title">${escapeHtml(sc.title)}</div>
              <div class="ref-list-card-desc">${escapeHtml(sc.desc)}</div>
            </div>
            <span class="status-pill blue" style="font-size:10.5px;">${list.length}</span>
          </div>
          <div class="ref-items-list">${rowsHtml}</div>
          <div class="ref-add-row">
            <input type="text" id="refAddInput_${sc.key}" class="form-control" placeholder="${escapeHtmlAttr(sc.placeholder)}"
                   onkeydown="if(event.key==='Enter'){ event.preventDefault(); addReferentielItem('${sc.key}'); }">
            <button type="button" class="btn btn-sm btn-primary" onclick="addReferentielItem('${sc.key}')">
              <i class="fa-solid fa-plus"></i> Ajouter
            </button>
          </div>
        </div>
      `;
    });

    html += `</div></div>`;
  });

  container.innerHTML = html;
}

function addReferentielItem(key) {
  const schema = REFERENTIELS_SCHEMA.find(s => s.key === key);
  const input = document.getElementById(`refAddInput_${key}`);
  if (!schema || !input) return;
  const raw = input.value.trim();
  if (!raw) {
    showAppToast("Champ vide", "Saisissez le libellé de l'élément à ajouter.", "warning", 2500);
    return;
  }
  const built = buildReferentielItemFromInput(schema, raw);
  if (!built) return;
  const list = [...getAppReferentielList(key)];
  if (list.some(it => it.label.toLowerCase() === built.label.toLowerCase() || it.value.toLowerCase() === built.value.toLowerCase())) {
    showAppToast("Déjà présent", `« ${built.label} » existe déjà dans cette liste.`, "warning", 3000);
    return;
  }
  list.push(built);
  appReferentiels[key] = list;
  input.value = '';
  renderReferentielsSettingsPage();
  applyReferentielsToAllDropdowns();
}

function updateReferentielItemLabel(key, idx, newLabel) {
  const schema = REFERENTIELS_SCHEMA.find(s => s.key === key);
  const clean = String(newLabel || '').trim();
  if (!schema || !clean) {
    renderReferentielsSettingsPage();
    return;
  }
  const list = [...getAppReferentielList(key)];
  if (!list[idx]) return;
  const updated = { ...list[idx], label: clean };
  if (schema.valueMode === 'exact') {
    updated.value = clean;
  } else if (schema.valueMode === 'days') {
    const m = clean.match(/(\d+)/);
    if (m) updated.value = m[1];
  } else if (schema.valueMode === 'numeric_m2') {
    const m = clean.match(/(\d+(?:[.,]\d+)?)\s*m/i) || clean.match(/(\d+[.,]\d+)/);
    if (m) updated.value = m[1].replace(',', '.');
  }
  list[idx] = updated;
  appReferentiels[key] = list;
  applyReferentielsToAllDropdowns();
}

function moveReferentielItem(key, idx, delta) {
  const list = [...getAppReferentielList(key)];
  const target = idx + delta;
  if (target < 0 || target >= list.length) return;
  const [moved] = list.splice(idx, 1);
  list.splice(target, 0, moved);
  appReferentiels[key] = list;
  renderReferentielsSettingsPage();
  applyReferentielsToAllDropdowns();
}

function removeReferentielItem(key, idx) {
  const list = [...getAppReferentielList(key)];
  if (list.length <= 1) {
    showAppToast("Action impossible", "Chaque liste doit conserver au moins une valeur.", "warning", 2500);
    return;
  }
  list.splice(idx, 1);
  appReferentiels[key] = list;
  renderReferentielsSettingsPage();
  applyReferentielsToAllDropdowns();
}

async function saveReferentielsToServer() {
  const res = await api('/api/referentiels', 'PUT', { referentiels: appReferentiels });
  if (res.success) {
    if (res.company) companySettings = res.company;
    syncReferentielsFromCompany();
    applyReferentielsToAllDropdowns();
    populateSettingsForm();
    renderReferentielsSettingsPage();
    renderSettingsHub();
    showAppToast("Listes enregistrées", "Toutes les listes déroulantes et lieux de stockage ont été enregistrés et mis à jour partout.", "success", 4000);
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer les listes.", "error");
  }
}

async function resetReferentielsToDefaults() {
  const confirmed = await showAppConfirm({
    title: "Réinitialiser les listes par défaut ?",
    message: "Toutes les listes déroulantes et lieux de stockage reviendront aux valeurs initiales recommandées (site principal : Commissariat Barrière avant station Green Oil). Vous pourrez ensuite enregistrer.",
    confirmText: "Réinitialiser",
    cancelText: "Annuler",
    tone: "warning"
  });
  if (!confirmed) return;
  appReferentiels = JSON.parse(JSON.stringify(DEFAULT_REFERENTIELS_CLIENT));
  renderReferentielsSettingsPage();
  applyReferentielsToAllDropdowns();
  showAppToast("Valeurs par défaut chargées", "Cliquez sur « Enregistrer toutes les listes » pour sauvegarder en base.", "info", 3500);
}

function populateSettingsForm() {
  if (!companySettings) return;
  document.getElementById('setCompanyName').value = companySettings.name || '';
  document.getElementById('setCompanySlogan').value = companySettings.slogan || '';
  document.getElementById('setCompanyNiu').value = companySettings.niu || '';
  document.getElementById('setCompanyRccm').value = companySettings.rccm || '';
  document.getElementById('setCompanyCentreImpots').value = companySettings.centre_impots || '';
  document.getElementById('setCompanyPhone').value = companySettings.phone || '';
  const elEmail = document.getElementById('setCompanyEmail');
  if (elEmail) elEmail.value = companySettings.email || '';
  const elSite = document.getElementById('setCompanyPhysicalSite');
  if (elSite) elSite.value = companySettings.physical_site || getDefaultPhysicalSite();
  document.getElementById('setCompanyMomo').value = companySettings.momo_merchant || '';
  document.getElementById('setCompanyOm').value = companySettings.om_merchant || '';
  document.getElementById('setCompanyAddress').value = companySettings.address || '';
}

async function saveCompanySettings() {
  const updated = {
    name: document.getElementById('setCompanyName').value,
    slogan: document.getElementById('setCompanySlogan').value,
    niu: document.getElementById('setCompanyNiu').value,
    rccm: document.getElementById('setCompanyRccm').value,
    centre_impots: document.getElementById('setCompanyCentreImpots').value,
    phone: document.getElementById('setCompanyPhone').value,
    email: document.getElementById('setCompanyEmail')?.value || '',
    physical_site: (document.getElementById('setCompanyPhysicalSite')?.value || '').trim() || DEFAULT_PHYSICAL_SITE_CLIENT,
    momo_merchant: document.getElementById('setCompanyMomo').value,
    om_merchant: document.getElementById('setCompanyOm').value,
    address: document.getElementById('setCompanyAddress').value
  };

  const res = await api('/api/company', 'PUT', updated);
  if (res.success) {
    companySettings = res.company;
    syncReferentielsFromCompany();
    applyCompanyBranding(companySettings);
    populateSettingsForm();
    applyReferentielsToAllDropdowns();
    renderSettingsHub();
    showAppToast("Paramètres sauvegardés", `Le nom « ${getCompanyDisplayName()} », le site physique et les paramètres société ont été appliqués partout.`, "success");
  }
}

/* ==========================================================================
   GESTION DES CATÉGORIES DANS LES PARAMÈTRES
   ========================================================================== */

async function loadCategoriesSettings() {
  const tbody = document.getElementById('tbodyCategoriesSettings');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:15px; color:#64748b;"><i class="fa-solid fa-spinner fa-spin"></i> Chargement des catégories...</td></tr>';

  try {
    const res = await api('/api/categories');
    if (!res.success || !res.categories) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#ef4444;">Erreur lors du chargement des catégories.</td></tr>';
      return;
    }
    categoriesList = res.categories;
    populateCategorySelects();
    const catCountEl = document.getElementById('categoriesPageCountBadge');
    if (catCountEl) catCountEl.innerText = `${categoriesList.length} catégorie(s)`;
    const hubCatEl = document.getElementById('hubCategoriesCountBadge');
    if (hubCatEl) hubCatEl.innerText = `${categoriesList.length} catégorie(s)`;

    if (categoriesList.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#64748b;">Aucune catégorie enregistrée.</td></tr>';
      return;
    }

    const typeLabels = {
      carreau: '<span class="badge" style="background:#e0f2fe; color:#0369a1;"><i class="fa-solid fa-shapes"></i> Carreau</span>',
      tole: '<span class="badge" style="background:#fef3c7; color:#b45309;"><i class="fa-solid fa-layer-group"></i> Tôle</span>',
      accessoire: '<span class="badge" style="background:#f3e8ff; color:#7e22ce;"><i class="fa-solid fa-wrench"></i> Accessoire</span>',
      autre: '<span class="badge" style="background:#f1f5f9; color:#475569;"><i class="fa-solid fa-box"></i> Autre</span>'
    };

    tbody.innerHTML = categoriesList.map(cat => `
      <tr>
        <td>
          <strong>${cat.name}</strong>
          ${cat.description ? `<div style="font-size:11px; color:#64748b;">${cat.description}</div>` : ''}
          <div style="font-size:10px; color:#94a3b8; font-family:monospace;">ID: ${cat.id}</div>
        </td>
        <td>${typeLabels[cat.type] || typeLabels.autre}</td>
        <td style="text-align:center;">
          <span class="badge" style="background:#e2e8f0; color:#1e293b; font-weight:700;">
            ${cat.product_count || 0} article(s)
          </span>
        </td>
        <td style="text-align:center; white-space:nowrap;">
          <button class="btn btn-sm btn-outline-primary" style="padding:3px 8px; font-size:11px; margin-right:4px;" onclick="openCategoryEditModal('${cat.id}')" title="Modifier cette catégorie">
            <i class="fa-solid fa-pen-to-square"></i> Modifier
          </button>
          <button class="btn btn-sm btn-outline-danger" style="padding:3px 8px; font-size:11px;" onclick="deleteCategory('${cat.id}')" title="Supprimer cette catégorie">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    console.error("loadCategoriesSettings error:", err);
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color:#ef4444;">Erreur serveur.</td></tr>';
  }
}

function openCategoryEditModal(catId = null) {
  const modal = document.getElementById('modalCategoryEdit');
  const title = document.getElementById('modalCategoryEditTitle');
  const idInput = document.getElementById('editCatId');
  const nameInput = document.getElementById('editCatName');
  const typeInput = document.getElementById('editCatType');
  const descInput = document.getElementById('editCatDesc');

  if (!modal) return;

  if (catId) {
    const cat = categoriesList.find(c => c.id === catId);
    if (!cat) return;
    title.innerHTML = `<i class="fa-solid fa-pen-to-square text-primary"></i> Modifier la Catégorie : ${cat.name}`;
    idInput.value = cat.id;
    nameInput.value = cat.name || '';
    typeInput.value = cat.type || 'autre';
    descInput.value = cat.description || '';
  } else {
    title.innerHTML = `<i class="fa-solid fa-plus text-primary"></i> Nouvelle Catégorie de Matériaux`;
    idInput.value = '';
    nameInput.value = '';
    typeInput.value = 'tole';
    descInput.value = '';
  }

  modal.style.display = 'flex';
  if (!catId) {
    FormDraftManager.check('new_category');
  } else {
    FormDraftManager.hideBanner('new_category');
  }
  setTimeout(() => nameInput.focus(), 100);
}

function closeCategoryEditModal() {
  if (!(document.getElementById('editCatId')?.value || '').trim()) {
    FormDraftManager.saveNow('new_category');
  }
  const modal = document.getElementById('modalCategoryEdit');
  if (modal) modal.style.display = 'none';
}

async function submitCategoryEdit() {
  const id = document.getElementById('editCatId').value;
  const name = document.getElementById('editCatName').value.trim();
  const type = document.getElementById('editCatType').value;
  const description = document.getElementById('editCatDesc').value.trim();

  if (!name) {
    showAppToast("Champ requis", "Veuillez saisir le nom de la catégorie.", "warning");
    return;
  }

  const payload = { name, type, description };
  let res;
  if (id) {
    res = await api(`/api/categories/${id}`, 'PUT', payload);
  } else {
    res = await api('/api/categories', 'POST', payload);
  }

  if (res.success) {
    closeCategoryEditModal();
    if (!id) FormDraftManager.clear('new_category');
    await loadCategories();
    await loadCategoriesSettings();
    showAppToast("Catégorie Enregistrée", id ? "La catégorie a été mise à jour avec succès." : "Nouvelle catégorie créée avec succès !", "success");
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer la catégorie.", "error", 4500);
  }
}

async function deleteCategory(catId) {
  const cat = categoriesList.find(c => c.id === catId);
  const name = cat ? cat.name : catId;

  if (cat && cat.product_count > 0) {
    showAppToast("Suppression impossible", `La catégorie « ${name} » contient actuellement ${cat.product_count} article(s). Veuillez d'abord réaffecter ces articles.`, "warning", 5000);
    return;
  }

  const ok = await openAppConfirmDialog({
    title: 'Supprimer la catégorie',
    message: `Êtes-vous certain de vouloir supprimer définitivement la catégorie « ${name} » ?`,
    confirmText: 'Supprimer',
    variant: 'danger',
    icon: 'fa-trash'
  });
  if (!ok) return;

  const res = await api(`/api/categories/${catId}`, 'DELETE');
  if (res.success) {
    showAppToast("Catégorie Supprimée", `La catégorie "${name}" a été supprimée avec succès.`, "info");
    await loadCategories();
    await loadCategoriesSettings();
  } else {
    showAppToast("Suppression impossible", res.message || "Impossible de supprimer la catégorie.", "error", 4500);
  }
}

function populateCategorySelects() {
  // 1. Sélecteur de catégorie sur la fiche article (modalNewProduct)
  const prodCat = document.getElementById('prodCategorySelect');
  if (prodCat && categoriesList.length > 0) {
    const curVal = prodCat.value;
    prodCat.innerHTML = categoriesList.map(c => `
      <option value="${c.id}" data-search="${escapeDialogHtml((c.name || '') + ' ' + (c.type || ''))}">${escapeDialogHtml(c.name)}</option>
    `).join('');
    if (curVal && categoriesList.some(c => c.id === curVal)) {
      prodCat.value = curVal;
    }
  }

  // 2. Sélecteur "Toutes catégories" sur la page Vendre (#posCatSelect)
  const posCat = document.getElementById('posCatSelect');
  if (posCat) {
    const curVal = posCat.value || 'all';
    const catMap = new Map();
    (categoriesList || []).forEach(c => {
      if (c && c.id) catMap.set(c.id, { id: c.id, name: c.name || c.id, type: c.type || '' });
    });
    // Inclure aussi toute catégorie présente sur les articles en stock même si absente de categoriesList
    (productsList || []).forEach(p => {
      if (p && p.category_id && !catMap.has(p.category_id)) {
        catMap.set(p.category_id, { id: p.category_id, name: p.category_id, type: p.type || '' });
      }
    });

    const opts = ['<option value="all" data-search="toutes categories all">Toutes catégories</option>'];
    catMap.forEach(c => {
      opts.push(`<option value="${escapeDialogHtml(c.id)}" data-search="${escapeDialogHtml(c.name + ' ' + c.type + ' ' + c.id)}">${escapeDialogHtml(c.name)}</option>`);
    });
    posCat.innerHTML = opts.join('');
    if (curVal && Array.from(posCat.options).some(o => o.value === curVal)) {
      posCat.value = curVal;
    } else {
      posCat.value = 'all';
    }
  }

  // 3. Sélecteur "Toutes catégories" sur la page Gestion des stocks (#stockCategoryFilterSelect)
  const stockCat = document.getElementById('stockCategoryFilterSelect');
  if (stockCat) {
    const curVal = stockCategoryFilter || stockCat.value || 'all';
    const catMap = new Map();
    const countByCat = new Map();
    (categoriesList || []).forEach(c => {
      if (c && c.id) catMap.set(c.id, { id: c.id, name: c.name || c.id, type: c.type || '' });
    });
    (productsList || []).forEach(p => {
      if (p && p.category_id) {
        countByCat.set(p.category_id, (countByCat.get(p.category_id) || 0) + 1);
        if (!catMap.has(p.category_id)) {
          catMap.set(p.category_id, { id: p.category_id, name: p.category_id, type: p.type || '' });
        }
      }
    });

    const totalCount = (productsList || []).length;
    const opts = [`<option value="all" data-search="toutes categories all">Toutes catégories (${totalCount})</option>`];
    catMap.forEach(c => {
      const cnt = countByCat.get(c.id) || 0;
      opts.push(`<option value="${escapeDialogHtml(c.id)}" data-search="${escapeDialogHtml(c.name + ' ' + c.type + ' ' + c.id)}">${escapeDialogHtml(c.name)} (${cnt})</option>`);
    });
    stockCat.innerHTML = opts.join('');
    if (curVal && Array.from(stockCat.options).some(o => o.value === curVal)) {
      stockCat.value = curVal;
      stockCategoryFilter = curVal;
    } else {
      stockCat.value = 'all';
      stockCategoryFilter = 'all';
    }
  }
}

/* ==========================================================================
   DICTIONNAIRE PÉDAGOGIQUE & MODAL UNIVERSEL GUIDE & EXPLICATION
   ========================================================================== */

const FEATURE_GUIDES = {
  pos: {
    title: "Vendre — Caisse, Panier & Prix Négociés",
    icon: "fa-cash-register",
    summary: "Encaissement rapide au comptoir, avances, paiements différés, commissions par article et commandes fournisseurs.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Objectif :</strong> Servir rapidement un ou plusieurs clients en parallèle (Client 1, Client 2…), gérer les prix négociés et déclencher les commandes usine sans friction.
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-tags"></i> 1. Ajout Rapide & Prix Négocié (Détail / Gros)</h4>
      <p>Directement sur la ligne de chaque article (sur PC comme sur mobile où la liste affiche une fenêtre déroulante compacte) :</p>
      <ul style="margin:4px 0 10px 20px;">
        <li>Le prix est pré-rempli au <strong>Prix Détail</strong>, avec les raccourcis <em>Détail</em> et <em>Gros</em> juste en dessous, et reste 100 % modifiable au prix négocié.</li>
        <li>Cliquez sur <strong>+ Panier</strong> tout en restant sur la liste pour sélectionner les autres articles du client.</li>
      </ul>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-cart-shopping"></i> 2. Panier Encadré, Client & Options Commerciales</h4>
      <ul style="margin:4px 0 10px 20px;">
        <li>Sélectionnez le client en tête du panier (recherche par nom ou téléphone parmi Clients, Fournisseurs et Commerciaux) ou cliquez sur <strong>+ Nouveau Client</strong> directement dans la liste déroulante.</li>
        <li>Dans <strong>Options (Code promo / Remise)</strong>, saisissez un code apporteur ou le code promo d'un client parrain : un champ <strong>Comm./u (F)</strong> apparaît sur chaque article du panier pour fixer sa commission en FCFA par unité.</li>
        <li>L'œil Revolut permet d'afficher ou masquer discrètement la <strong>marge potentielle</strong> devant le client.</li>
      </ul>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-truck-fast"></i> 3. Règlement, Avances & Commande Usine Immédiate</h4>
      <p>Saisissez le montant reçu : le bouton s'adapte automatiquement (<em>Encaisser et Facturer</em>, <em>Enregistrer l'Avance</em> ou <em>Payer plus tard</em>). Si le stock boutique ne couvre pas un article, l'écran suivant propose directement de commander la quantité complète chez le fournisseur choisi (avec frais de transport) sans subdiviser l'article.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-file-invoice"></i> 4. Mode Devis & Calculatrice Carreaux</h4>
      <p>Transformez votre panier en devis proforma en 1 clic, et dépliez la <strong>Calculatrice Carreaux (m² → Cartons)</strong> dès qu'un client vous donne sa surface.</p>
    `
  },
  orders: {
    title: "Commandes Fournisseurs, Transport & Livraisons Clients",
    icon: "fa-truck-moving",
    summary: "Approvisionnement complet chez les usines, suivi du transport, réception PUMP et livraison client.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Chaîne complète de la vente jusqu'à la livraison :</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-truck-ramp-box"></i> 1. Commande Fournisseur Complète (Sans Subdivision)</h4>
      <p>Lorsqu'un article vendu n'est pas en quantité suffisante en stock, l'application commande l'intégralité de la quantité vendue chez le fournisseur sélectionné juste après l'enregistrement de la vente, afin de garder une commande propre et un suivi sans ambiguïté.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-van-shuttle"></i> 2. Frais de Transport & Réception Usine</h4>
      <p>Chaque commande fournisseur enregistre le prix d'achat, le montant versé au fournisseur et les <strong>frais de transport</strong>. À réception, les quantités et le PUMP sont mis à jour automatiquement, puis vous pouvez notifier le client par WhatsApp et marquer la commande livrée.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-pen-to-square"></i> 3. Modification & Contrôle Direction</h4>
      <p>Le Directeur et les rôles supérieurs peuvent modifier ou annuler une commande fournisseur directement depuis le tableau ou la fiche commande.</p>
    `
  },
  stock: {
    title: "Gestion des Stocks, PUMP & Archivage d'Articles",
    icon: "fa-boxes-stacked",
    summary: "Catalogue, photos compressées, contrôle anti-doublons, réceptions PUMP et archivage d'articles.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Standard de Gestion : PUMP (SYSCOHADA), Contrôle Doublons & Archivage Propre</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-square-root-variable"></i> 1. Réception Fournisseur & Calcul Automatique du PUMP</h4>
      <div style="background:#0f172a; color:#38bdf8; padding:10px 14px; border-radius:6px; font-family:monospace; margin:8px 0;">
        Nouveau PUMP = [(Stock Existant × Ancien PUMP) + (Qté Reçue × Prix Achat)] ÷ (Stock Existant + Qté Reçue)
      </div>
      <p>La marge unitaire affichée correspond directement à <strong>Prix de Vente − Prix d'Achat</strong> (pour le Détail et pour le Gros).</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-barcode"></i> 2. Références Pré-remplies, Photos & Anti-Doublons</h4>
      <p>Lors de la création d'un article, le code-barres et la référence interne sont pré-remplis automatiquement selon le nom et le format, tout en bloquant tout doublon existant. Vous pouvez ajouter une photo compressée, la provenance des carreaux et lier plusieurs fournisseurs.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-box-archive"></i> 3. Archiver / Restaurer un Article (Direction+)</h4>
      <p>Un article obsolète peut être <strong>archivé</strong> : il disparaît de l'écran Vendre et du stock actif tout en restant intact dans les anciennes ventes et historiques. Utilisez le filtre <em>Actifs / Archivés / Tous</em> pour le consulter ou le restaurer.</p>
    `
  },
  quotes: {
    title: "Devis & Factures Proformas",
    icon: "fa-file-invoice",
    summary: "Émission de devis pour maîtres d'ouvrage, entreprises BTP et particuliers.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Tout employé autorisé peut émettre des devis professionnels aux normes camerounaises.</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-plus-circle"></i> Deux méthodes pour créer un devis :</h4>
      <ol style="margin:4px 0 10px 20px;">
        <li><strong>Depuis la page Vente :</strong> Remplissez le panier, puis cliquez sur <em>[ 💾 En Devis ]</em>.</li>
        <li><strong>Depuis cet écran Devis :</strong> Cliquez sur le bouton <em>[ + Nouveau Devis / Facture Proforma ]</em> pour composer votre devis ligne par ligne.</li>
      </ol>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-arrow-right-arrow-left"></i> Conversion sans ressaisie :</h4>
      <p>Lorsqu'un client accepte un devis, un simple clic sur <strong>[ Transformer en Vente Directe ]</strong> ou <strong>[ Transformer en Commande avec Acompte ]</strong> recharge automatiquement tous les articles, quantités et prix convenus.</p>
    `
  },
  comptabilite: {
    title: "Module Comptabilité, Dépenses & Comptes Associés",
    icon: "fa-book-journal-whills",
    summary: "Journalisation de toutes les recettes, charges d'exploitation et apports des fondateurs.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Gestion Complète de la Phase Pré-Démarrage et d'Exploitation :</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-hand-holding-dollar"></i> 1. Financement par les Partenaires (Cameroun & Europe)</h4>
      <p>Avant même l'ouverture officielle au public, les partenaires engagent des frais :</p>
      <ul style="margin:4px 0 10px 20px;">
        <li><strong>Partenaire Cameroun :</strong> Règlement du loyer commercial, caution, achat du pas-de-porte / fonds de commerce, aménagement de la boutique.</li>
        <li><strong>Partenaire Europe :</strong> Achat des échantillons d'exposition chez les fabricants, frais de transit, douane ou équipement informatique.</li>
      </ul>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-scale-balanced"></i> Quelle est la meilleure pratique recommandée ?</h4>
      <p>La règle d'or SYSCOHADA : <strong>Enregistrer chaque apport en Compte Courant d'Associé (CCA)</strong> ou en dotation de capital, puis enregistrer immédiatement la dépense avec son libellé exact et la pièce justificative rattachée au partenaire qui a payé.</p>
      <p>Le module permet de savoir au centime près qui a financé quoi, le total investi par chaque associé, et la quote-part réelle de participation.</p>
    `
  },
  partners: {
    title: "Clients, Codes Promo, Crédits & Mensualités",
    icon: "fa-users-gear",
    summary: "Répertoire clients avec code promo personnel automatique, suivi des crédits et plans mensualités.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Chaque client dispose de sa fiche dédiée et de son code promo personnel :</strong>
      </div>
      <ul style="margin:4px 0 10px 20px;">
        <li>Double-cliquez sur un client (ou cliquez sur son nom n'importe où dans l'app) pour ouvrir sa fiche complète : achats, crédits, avoir et code promo <code>PAR-...</code>.</li>
        <li>Tout client nominatif peut recommander de nouveaux acheteurs avec son code promo et percevoir une <strong>commission négociée par article (FCFA/unité)</strong>.</li>
        <li>Suivez et encaissez les <strong>Crédits Clients</strong> et <strong>Mensualités</strong> en 1 clic (automatiquement inclus dans l'Encaissé du Jour).</li>
      </ul>
    `
  },
  caisse: {
    title: "Caisse du Jour — Synthèse Financière & Clôture",
    icon: "fa-vault",
    summary: "Tableau de bord journalier (encaissé, vendu, fournisseurs, transport, restes à solder) et clôture.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Vision immédiate de la journée dès la connexion :</strong>
      </div>
      <ul style="margin:4px 0 10px 20px;">
        <li><strong>6 indicateurs synthétiques :</strong> Encaissé Aujourd'hui (ventes + mensualités + règlements crédits), Vendu Aujourd'hui, Commandes Fournisseurs & Transport, Achat Matériel Vendu, Reste à Solder Clients et Reste en Caisse (+ Marge nette masquable via l'œil).</li>
        <li><strong>3 onglets compacts :</strong> <em>Encaissements du jour</em>, <em>Restes à solder clients</em> (encaissement en 1 clic) et <em>Trésorerie & Dépenses</em> (espèces, MTN MoMo, Orange Money et petites dépenses modifiables par le Directeur+).</li>
        <li>En fin de journée, effectuez le comptage physique pour générer le <strong>Procès-Verbal de Clôture</strong> horodaté.</li>
      </ul>
    `
  },
  settings: {
    title: "Paramètres Société & Gestion des Catégories",
    icon: "fa-sliders",
    summary: "Configuration légale de l'entreprise et gestion personnalisée des familles d'articles.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Personnalisation intégrale de votre environnement de vente :</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-shapes"></i> 1. Gestion Dynamique des Catégories</h4>
      <p>Vous pouvez ajouter de nouvelles familles de matériaux (ex: <em>Tôles Ondulées Zinc, Faïence Murale 20x40, Gouttières PVC & Alu</em>), modifier leurs libellés ou supprimer les catégories inutilisées.</p>
      <p>La suppression est automatiquement sécurisée : le système refuse la suppression si des articles sont actuellement rattachés à la catégorie pour protéger l'intégrité de vos stocks.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-building"></i> 2. Mentions Légales & Fiscalité Camerounaise</h4>
      <p>Configurez le Nom commercial, NIU, RCCM, Centre des Impôts et numéros marchands MTN MoMo / Orange Money. Ces données apparaissent automatiquement sur tous vos devis et tickets imprimés.</p>
    `
  },
  dashboard: {
    title: "Tableau de Bord & Indicateurs Clés de Performance",
    icon: "fa-chart-pie",
    summary: "Vision synthétique en temps réel de la santé financière et logistique de la société.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Pilotage Stratégique pour les Dirigeants et Associés :</strong>
      </div>
      <p>Consultez d'un coup d'œil :</p>
      <ul style="margin:4px 0 10px 20px;">
        <li><strong>Chiffre d'Affaires du Jour et du Mois :</strong> Ventes comptoir + encaissements de commandes.</li>
        <li><strong>Marge Brute Réelle :</strong> Calculée à partir des PUMP exacts de chaque lot vendu.</li>
        <li><strong>Valeur Globale du Stock :</strong> Capital immobilisé en magasin évalué au coût d'achat moyen pondéré.</li>
        <li><strong>Acomptes & Créances en Cours :</strong> Sommes restant à percevoir sur les commandes et plans d'épargne.</li>
      </ul>
    `
  },
  audit: {
    title: "Piste d'Audit & Journal de Sécurité",
    icon: "fa-shield-halved",
    summary: "Enregistrement inviolable de chaque mouvement financier et d'inventaire.",
    content: `
      <p>Chaque encaissement, modification de prix, entrée de lot, suppression ou remise accordée est tracé avec l'identifiant de l'employé connecté, la date, l'heure et l'empreinte de la transaction pour garantir une transparence irréprochable.</p>
    `
  }
};

FEATURE_GUIDES['sales-history'] = {
  title: "Historique des Ventes, Fiches Vente & Commissions Post-Vente",
  icon: "fa-clock-rotate-left",
  summary: "Consultation détaillée des ventes, réimpression de reçus, ajout de commercial après-vente et modification Direction.",
  content: `
    <p>Double-cliquez sur une vente (ou cliquez sur le n° de facture) pour ouvrir sa <strong>Fiche Vente complète</strong> : articles vendus, paiements reçus, reste à payer, commandes fournisseurs liées et marge matérialisée.</p>
    <p>Depuis la Fiche Vente, vous pouvez aussi <strong>ajouter ou ajuster un code commercial et sa commission par article (FCFA/unité) après la vente</strong>, imprimer le reçu (avec logo et code interne vendeur), ou modifier/supprimer la vente si vous êtes Directeur ou supérieur.</p>
  `
};

FEATURE_GUIDES['stock-history'] = {
  title: "Historique des Mouvements de Stock",
  icon: "fa-boxes-packing",
  summary: "Traçabilité des entrées réceptions, sorties comptoir et ajustements d'inventaire.",
  content: `
    <p>Chaque entrée de marchandise usine ou sortie boutique est répertoriée avec son lot, son prix fournisseur, le calcul du nouveau PUMP et la référence du Bon de Livraison (BL).</p>
  `
};

function openFeatureGuideModal(featureKey) {
  const normKey = (featureKey || '').toLowerCase();
  const guide = FEATURE_GUIDES[normKey] || FEATURE_GUIDES[normKey.replace(/-/g, '_')] || FEATURE_GUIDES.pos;

  const titleEl = document.getElementById('guideModalTitle');
  const bodyEl = document.getElementById('guideModalBody');
  const modal = document.getElementById('modalFeatureGuide');

  if (!modal || !titleEl || !bodyEl) return;

  titleEl.innerHTML = `<i class="fa-solid ${guide.icon || 'fa-circle-question'} text-primary"></i> ${guide.title}`;
  bodyEl.innerHTML = `
    ${guide.summary ? `<div style="font-size:14px; font-weight:600; color:#1e293b; margin-bottom:12px;">${guide.summary}</div>` : ''}
    ${guide.content}
  `;

  modal.style.display = 'flex';
}

function closeFeatureGuideModal() {
  const modal = document.getElementById('modalFeatureGuide');
  if (modal) modal.style.display = 'none';
}

/* ==========================================================================
   MODULE 1 : COMMANDES FOURNISSEURS & APPROVISIONNEMENTS
   ========================================================================== */
let supplierOrdersList = [];
let pendingBackordersList = [];

async function loadSupplierOrders() {
  try {
    const res = await api('/api/supplier-orders');
    if (res.success) {
      supplierOrdersList = res.orders || [];
      pendingBackordersList = res.pending_backorders || [];
      renderSupplierOrdersTable();
      renderPendingBackordersTable();
    }
  } catch (err) {
    console.error("loadSupplierOrders error:", err);
  }
}

function renderPendingBackordersTable() {
  const tbody = document.getElementById('tbodyPendingBackorders');
  const countBadge = document.getElementById('badgePendingBackordersCount');
  if (!tbody) return;

  if (countBadge) {
    countBadge.innerText = `${pendingBackordersList.length} article(s) en attente`;
  }

  if (pendingBackordersList.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:15px; color:#64748b;">Aucun reliquat client en attente d\'approvisionnement fournisseur.</td></tr>';
    return;
  }

  tbody.innerHTML = pendingBackordersList.map(b => `
    <tr class="${b.sale_id ? 'clickable-detail-row' : ''}" ${b.sale_id ? `ondblclick="navigateTo('sale-detail', { id: '${b.sale_id}' })" title="Double-cliquer pour ouvrir la fiche vente"` : ''}>
      <td>${b.date ? new Date(b.date).toLocaleDateString('fr-FR') : '-'}</td>
      <td>
        ${renderClientLink(b.client_id, b.client_name)}
        ${b.client_phone ? `<div style="font-size:11px; color:#64748b;">${escapeDialogHtml(b.client_phone)}</div>` : ''}
      </td>
      <td>${renderProductLink(b.product_id, b.product_name)}</td>
      <td style="text-align:center;">
        <span class="badge" style="background:#fee2e2; color:#b91c1c; font-weight:700;">
          ${b.quantite} ${escapeDialogHtml(b.unite || '')}
        </span>
      </td>
      <td>${b.sale_id ? renderSaleLink(b.sale_id, b.invoice_number) : `<span style="font-family:monospace; font-size:11px;">${escapeDialogHtml(b.invoice_number || b.order_number || '-')}</span>`}</td>
      <td>
        <span class="status-pill ${b.statut === 'PRET_POUR_LIVRAISON' ? 'green' : (b.statut === 'COMMANDE_CHEZ_FOURNISSEUR' ? 'blue' : 'orange')}">
          ${b.statut === 'PRET_POUR_LIVRAISON' ? '📦 Prêt en magasin' : (b.statut === 'COMMANDE_CHEZ_FOURNISSEUR' ? '⏳ Commandé usine' : '⚠️ À commander')}
        </span>
      </td>
      <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">
        ${b.sale_id && b.statut === 'EN_ATTENTE_COMMANDE_FOURNISSEUR' ? `
          <button class="btn btn-sm btn-primary" style="padding:2px 8px; font-size:11px;" onclick="openPostSaleSupplierDispatchModal('${b.sale_id}')">
            <i class="fa-solid fa-truck-fast"></i> Commander
          </button>
        ` : (b.sale_id ? `
          <button class="btn btn-sm btn-outline-primary" style="padding:2px 8px; font-size:11px;" onclick="navigateTo('sale-detail', { id: '${b.sale_id}' })">
            <i class="fa-solid fa-eye"></i> Suivre
          </button>
        ` : `
          <button class="btn btn-sm btn-outline-primary" style="padding:2px 8px; font-size:11px;" onclick="addBackorderToSupplierOrder('${b.product_id}', '${(b.product_name || '').replace(/'/g, "\\'")}', ${b.quantite})">
            <i class="fa-solid fa-cart-plus"></i> Commander
          </button>
        `)}
      </td>
    </tr>
  `).join('');
}

function renderSupplierOrdersTable() {
  const tbody = document.getElementById('tbodySupplierOrdersList');
  if (!tbody) return;

  const search = (document.getElementById('searchSupplierOrdersInput')?.value || '').toLowerCase();
  const filtered = supplierOrdersList.filter(o => 
    (o.order_number && o.order_number.toLowerCase().includes(search)) ||
    (o.supplier_name && o.supplier_name.toLowerCase().includes(search)) ||
    (o.client_name && o.client_name.toLowerCase().includes(search)) ||
    (o.invoice_number && o.invoice_number.toLowerCase().includes(search)) ||
    (o.motif && o.motif.toLowerCase().includes(search))
  );

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:20px; color:#64748b;">Aucun bon de commande fournisseur enregistré.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(o => {
    const isClosed = Boolean(o.cloture || o.statut_livraison_client === 'LIVRE_CLOTURE');
    const isRecu = (o.statut === 'RECU');
    const supRec = findSupplierRecord(o.supplier_id, o.supplier_name);
    const dblAttr = o.sale_id
      ? `class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${o.sale_id}' })" title="Double-cliquer pour ouvrir la vente liée"`
      : (supRec ? `class="clickable-detail-row" ondblclick="navigateTo('fournisseur-detail', { id: '${supRec.id}' })" title="Double-cliquer pour ouvrir la fiche fournisseur"` : '');

    const totalAchat = Number(o.total_ht) || 0;
    const transportFourn = Number(o.frais_transport) || 0;
    const avanceFourn = Number(o.montant_avance_verse) || 0;
    const salePayHtml = o.invoice_number
      ? (o.linked_sale_remaining > 0
          ? `<span class="status-pill amber" style="font-size:10px; margin-top:2px;">Vente : Reste ${Number(o.linked_sale_remaining).toLocaleString()} F</span>`
          : `<span class="status-pill green" style="font-size:10px; margin-top:2px;">Vente : Soldée</span>`)
      : '';

    const statusBadge = isClosed
      ? '<span class="status-pill green">✓ Livré &amp; Clôturé</span>'
      : (isRecu
          ? '<span class="status-pill blue">📦 Réceptionné (Prêt client)</span>'
          : '<span class="status-pill amber">⏳ Commandé usine</span>');

    const articlesHtml = (o.articles || []).map(a =>
      `${renderProductLink(a.product_id, a.name)} <span style="color:#64748b;">(×${a.quantite})</span>`
    ).join(', ');

    return `
      <tr ${dblAttr}>
        <td>
          <strong>${escapeDialogHtml(o.order_number)}</strong>
          <div style="font-size:11px; color:#64748b;">${o.date_commande ? new Date(o.date_commande).toLocaleDateString('fr-FR') : '-'}</div>
        </td>
        <td>${renderSupplierLink(o.supplier_id, o.supplier_name)}</td>
        <td>
          ${o.invoice_number ? `<div>${renderSaleLink(o.sale_id || o.invoice_number, o.invoice_number)}</div>` : '<span style="color:#94a3b8; font-size:11px;">Réappro stock</span>'}
          ${o.client_name ? `<div style="font-size:11.5px;">${renderClientLink(o.client_id, o.client_name)}</div>` : ''}
          ${salePayHtml}
        </td>
        <td>
          <div style="font-size:12px;">${articlesHtml || '-'}</div>
        </td>
        <td style="text-align:right; white-space:nowrap;">
          <div><strong>${(totalAchat + transportFourn).toLocaleString()} F</strong></div>
          ${transportFourn > 0 ? `<div style="font-size:10.5px; color:#b45309;"><i class="fa-solid fa-truck"></i> dont Transport : ${transportFourn.toLocaleString()} F</div>` : ''}
          <div style="font-size:11px; color:${avanceFourn > 0 ? '#0f766e' : '#64748b'};">Versé : ${avanceFourn.toLocaleString()} F</div>
        </td>
        <td style="text-align:center;">
          ${statusBadge}
          ${o.livraison_prevue && !isClosed ? `<div style="font-size:10.5px; color:#64748b; margin-top:2px;">Prév. ${escapeDialogHtml(o.livraison_prevue)}</div>` : ''}
        </td>
        <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">
          <div style="display:flex; gap:4px; justify-content:center; flex-wrap:wrap;">
            ${!isRecu && !isClosed ? `
              <button class="btn btn-sm btn-primary" style="padding:3px 7px; font-size:11px;" onclick="receiveSupplierOrder('${o.id}')" title="Marquer réceptionné de l'usine (prêt pour le client)">
                <i class="fa-solid fa-box-open"></i> Réceptionner
              </button>
            ` : ''}
            ${!isClosed && o.sale_id ? `
              <button class="btn btn-sm btn-success" style="padding:3px 7px; font-size:11px;" onclick="deliverSupplierOrderToClient('${o.id}')" title="Le client a récupéré : marquer livré & clôturer">
                <i class="fa-solid fa-check-double"></i> Livré client
              </button>
            ` : ''}
            ${!isClosed ? `
              <button class="btn btn-sm btn-outline-warning" style="padding:3px 7px; font-size:11px;" onclick="openSupplierOrderPaymentModal('${o.id}')" title="Enregistrer un versement au fournisseur">
                <i class="fa-solid fa-money-bill-transfer"></i>
              </button>
            ` : ''}
            ${o.sale_id && isRecu && !isClosed ? `
              <button class="btn btn-sm" style="padding:3px 7px; font-size:11px; background:#16a34a; color:#fff;" onclick="sendSaleWhatsAppReminder('ready', '${o.sale_id}')" title="Informer le client par WhatsApp que sa commande est prête">
                <i class="fa-brands fa-whatsapp"></i>
              </button>
            ` : ''}
            ${isDirectorOrHigherUser() ? `
              <button class="btn btn-sm btn-outline-primary" style="padding:3px 7px; font-size:11px;" onclick="openEditSupplierOrderModal('${o.id}')" title="Modifier cette commande (Directeur+)">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button class="btn btn-sm btn-outline-danger" style="padding:3px 7px; font-size:11px;" onclick="deleteSupplierOrder('${o.id}', '${escapeHtmlAttr(o.order_number || o.id)}')" title="Supprimer cette commande (Directeur+)">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

let newSupOrderItems = [];

function openNewSupplierOrderModal() {
  const modal = document.getElementById('modalNewSupplierOrder');
  if (!modal) return;

  const sel = document.getElementById('supOrderSupplierSelect');
  if (sel) {
    sel.innerHTML = suppliersList.map(s => `<option value="${s.id}">${s.name} (${s.specialite || 'Matériaux'})</option>`).join('');
  }

  document.getElementById('supOrderMotif').value = '';
  document.getElementById('supOrderDeliveryDate').value = '';
  const trEl = document.getElementById('supOrderTransportCost');
  if (trEl) trEl.value = 0;
  newSupOrderItems = [];
  addSupOrderItemRow();
  modal.style.display = 'flex';
}

function closeNewSupplierOrderModal() {
  const modal = document.getElementById('modalNewSupplierOrder');
  if (modal) modal.style.display = 'none';
}

function addBackorderToSupplierOrder(productId, prodName, qty) {
  openNewSupplierOrderModal();
  const prod = (productsList || []).find(p => p.id === productId);
  const unitBuy = prod ? (Number(prod.dernier_prix_achat) || Number(prod.prix_achat_ht) || Number(prod.pump) || 0) : 0;
  newSupOrderItems = [{
    product_id: productId,
    name: prodName,
    quantite: Number(qty) > 0 ? Number(qty) : 1,
    prix_achat_unitaire: unitBuy
  }];
  renderSupOrderItemsTable();
}

function onSupOrderSupplierChange() {}

function addSupOrderItemRow() {
  const activeProds = getActiveProducts();
  const defaultProd = activeProds[0] || productsList[0] || {};
  newSupOrderItems.push({
    product_id: defaultProd.id || '',
    name: defaultProd.name || '',
    quantite: 10,
    prix_achat_unitaire: defaultProd.dernier_prix_achat || defaultProd.prix_achat_ht || 3500
  });
  renderSupOrderItemsTable();
}

function renderSupOrderItemsTable() {
  const tbody = document.getElementById('tbodySupOrderItems');
  if (!tbody) return;
  const activeProds = getActiveProducts();

  tbody.innerHTML = newSupOrderItems.map((item, idx) => {
    const prodObj = productsList.find(p => p.id === item.product_id);
    const isTile = prodObj && isTileProductClient(prodObj);
    const m2F = isTile ? getProductM2PerCartonClient(prodObj) : 1;
    const totalLine = Math.round((Number(item.quantite) || 0) * m2F * (Number(item.prix_achat_unitaire) || 0));
    const selectableProds = activeProds.some(p => p.id === item.product_id)
      ? activeProds
      : [...activeProds, ...productsList.filter(p => p.id === item.product_id)];
    return `
      <tr>
        <td>
          <select class="form-control" style="font-size:12px;" onchange="onSupOrderItemProdChange(${idx}, this.value)">
            ${selectableProds.map(p => {
              const pt = isTileProductClient(p);
              return `<option value="${p.id}" ${p.id === item.product_id ? 'selected' : ''}>${p.name}${p.code ? ` [${p.code}]` : ''} (PUMP: ${p.pump || p.prix_achat_ht || 0} F${pt ? '/m²' : ''})</option>`;
            }).join('')}
          </select>
        </td>
        <td>
          <input type="number" class="form-control" style="width:90px;" min="1" step="any" value="${item.quantite}" oninput="onSupOrderItemQtyChange(${idx}, this.value)">
          ${isTile ? `<div style="font-size:10px; color:#64748b; margin-top:2px;">cartons (${formatM2Value((Number(item.quantite) || 0) * m2F)} m²)</div>` : ''}
        </td>
        <td style="text-align:right;">
          <input type="number" class="form-control" style="width:110px; text-align:right;" value="${item.prix_achat_unitaire}" oninput="onSupOrderItemPriceChange(${idx}, this.value)">
          ${isTile ? `<div style="font-size:10px; color:#64748b; margin-top:2px;">FCFA / m²</div>` : ''}
        </td>
        <td style="text-align:right; font-weight:700;" id="supOrderLineTot_${idx}">
          ${Number(totalLine).toLocaleString()} F
        </td>
        <td style="text-align:center;">
          <button type="button" class="btn btn-sm btn-danger" style="padding:2px 6px;" onclick="removeSupOrderItemRow(${idx})">
            <i class="fa-solid fa-trash"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');

  updateSupOrderTotalDisplay();
}

function onSupOrderItemProdChange(idx, prodId) {
  const prod = productsList.find(p => p.id === prodId);
  if (!prod || !newSupOrderItems[idx]) return;
  newSupOrderItems[idx].product_id = prod.id;
  newSupOrderItems[idx].name = prod.name;
  newSupOrderItems[idx].prix_achat_unitaire = prod.dernier_prix_achat || prod.pump || prod.prix_achat_ht || 3500;
  renderSupOrderItemsTable();
}

function onSupOrderItemQtyChange(idx, qty) {
  if (newSupOrderItems[idx]) {
    newSupOrderItems[idx].quantite = parseFloat(qty) || 0;
    const prodObj = productsList.find(p => p.id === newSupOrderItems[idx].product_id);
    const m2F = (prodObj && isTileProductClient(prodObj)) ? getProductM2PerCartonClient(prodObj) : 1;
    const lineEl = document.getElementById(`supOrderLineTot_${idx}`);
    if (lineEl) lineEl.innerText = `${Math.round(newSupOrderItems[idx].quantite * m2F * (Number(newSupOrderItems[idx].prix_achat_unitaire) || 0)).toLocaleString()} F`;
    updateSupOrderTotalDisplay();
  }
}

function onSupOrderItemPriceChange(idx, price) {
  if (newSupOrderItems[idx]) {
    newSupOrderItems[idx].prix_achat_unitaire = parseFloat(price) || 0;
    const prodObj = productsList.find(p => p.id === newSupOrderItems[idx].product_id);
    const m2F = (prodObj && isTileProductClient(prodObj)) ? getProductM2PerCartonClient(prodObj) : 1;
    const lineEl = document.getElementById(`supOrderLineTot_${idx}`);
    if (lineEl) lineEl.innerText = `${Math.round((Number(newSupOrderItems[idx].quantite) || 0) * m2F * newSupOrderItems[idx].prix_achat_unitaire).toLocaleString()} F`;
    updateSupOrderTotalDisplay();
  }
}

function removeSupOrderItemRow(idx) {
  newSupOrderItems.splice(idx, 1);
  renderSupOrderItemsTable();
}

function updateSupOrderTotalDisplay() {
  let total = 0;
  newSupOrderItems.forEach(it => {
    const prodObj = productsList.find(p => p.id === it.product_id);
    const m2F = (prodObj && isTileProductClient(prodObj)) ? getProductM2PerCartonClient(prodObj) : 1;
    total += Math.round((Number(it.quantite) || 0) * m2F * (Number(it.prix_achat_unitaire) || 0));
  });
  const transport = Math.max(0, Math.round(parseFloat(document.getElementById('supOrderTransportCost')?.value) || 0));
  const grandTotal = Math.round(total) + transport;
  const el = document.getElementById('supOrderTotalDisplay');
  if (el) {
    el.innerText = transport > 0
      ? `${grandTotal.toLocaleString()} FCFA (Achat ${Math.round(total).toLocaleString()} + Transport ${transport.toLocaleString()})`
      : `${grandTotal.toLocaleString()} FCFA`;
  }
}

async function submitNewSupplierOrder() {
  if (newSupOrderItems.length === 0) {
    showAppToast("Commande vide", "Veuillez ajouter au moins un article.", "warning");
    return;
  }

  const supplierId = document.getElementById('supOrderSupplierSelect').value;
  const supplierObj = suppliersList.find(s => s.id === supplierId);
  const motif = document.getElementById('supOrderMotif').value.trim();
  const deliveryDate = document.getElementById('supOrderDeliveryDate').value;
  const transportCost = Math.max(0, Math.round(parseFloat(document.getElementById('supOrderTransportCost')?.value) || 0));

  const payload = {
    supplier_id: supplierId,
    supplier_name: supplierObj ? supplierObj.name : "Fournisseur Usine",
    articles: newSupOrderItems,
    motif: motif,
    livraison_prevue: deliveryDate,
    frais_transport: transportCost,
    besoins_inclus: newSupOrderItems.map(i => i.product_id)
  };

  const res = await api('/api/supplier-orders', 'POST', payload);
  if (res.success) {
    closeNewSupplierOrderModal();
    showAppToast("Bon de Commande Créé", `Commande ${res.order.order_number} enregistrée auprès de ${res.order.supplier_name}.`, "success");
    await loadSupplierOrders();
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer la commande.", "error", 4500);
  }
}

async function receiveSupplierOrder(orderId) {
  const order = supplierOrdersList.find(o => o.id === orderId) || activeDetailSaleLinkedOrders.find(o => o.id === orderId);
  if (!order) return;

  const ok = await openAppConfirmDialog({
    title: `Réceptionner ${order.order_number}`,
    message: `Confirmez-vous la réception physique du stock pour le bon de commande ${order.order_number} (${order.supplier_name}) ?\n\nCette action va :\n1. Incrémenter les stocks en boutique\n2. Recalculer le PUMP de chaque lot\n3. Passer les articles liés en statut « Prêt à récupérer » pour le client.`,
    confirmText: 'Confirmer la réception',
    variant: 'success',
    icon: 'fa-truck-ramp-box'
  });
  if (!ok) return;

  const res = await api(`/api/supplier-orders/${orderId}/receive`, 'POST');
  if (res.success) {
    showAppToast("Stock Réceptionné", res.message, "success", 5000);
    await Promise.all([loadSupplierOrders(), loadSalesHistory(), loadPosCatalog(), loadStockInventory()]);
    if (activeDetailSaleId && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
      await openSaleDetailPage(activeDetailSaleId, false);
    }
  } else {
    showAppToast("Erreur de réception", res.message || "Erreur de réception.", "error", 4500);
  }
}

/* ==========================================================================
   MODULE 2 : COMMERCIAUX & APPORTEURS D'AFFAIRES
   ========================================================================== */
let commerciauxList = [];
let promoDirectoryList = [];

async function loadCommerciaux() {
  try {
    const res = await api('/api/commerciaux');
    if (res.success) {
      commerciauxList = res.commerciaux || [];
      if (Array.isArray(res.promo_directory)) {
        promoDirectoryList = res.promo_directory;
      }
      populateClientSelects();
      if (currentUser && getEffectiveViewRole() === 'commercial') {
        renderCommercialPersonalDashboard();
      } else {
        renderCommerciauxTable();
        updateCommerciauxKpis();
      }
    }
  } catch (err) {
    console.error("loadCommerciaux error:", err);
  }
}

function copyPromoCodeText(code) {
  const clean = String(code || '').trim();
  if (!clean || clean === '—') return;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(clean).then(() => {
      showAppToast("Code copié", `Code parrainage ${clean} copié dans le presse-papiers.`, "success", 2500);
    }).catch(() => {
      showAppToast("Code parrainage", clean, "info", 3000);
    });
  } else {
    showAppToast("Code parrainage", clean, "info", 3000);
  }
}

function computeEntityReferralStats({ code_promo = '', client_id = null, supplier_id = null, user_id = null, commercial_id = null } = {}) {
  const codeClean = String(code_promo || '').trim().toUpperCase();
  const linkedComm = (commerciauxList || []).find(cm =>
    (commercial_id && cm.id === commercial_id) ||
    (client_id && cm.client_id === client_id) ||
    (supplier_id && cm.supplier_id === supplier_id) ||
    (user_id && cm.user_id === user_id) ||
    (codeClean && cm.code_promo && cm.code_promo.trim().toUpperCase() === codeClean)
  ) || null;

  const effectiveCode = codeClean || (linkedComm && linkedComm.code_promo ? linkedComm.code_promo.trim().toUpperCase() : '');
  const matchedSales = (completedSalesList || []).filter(s => {
    if (!s || !s.commercial) return false;
    const scCode = String(s.commercial.commercial_code || '').trim().toUpperCase();
    const scId = s.commercial.commercial_id || '';
    return (effectiveCode && scCode === effectiveCode) || (linkedComm && scId === linkedComm.id);
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const salesCount = matchedSales.length > 0 ? matchedSales.length : Number((linkedComm && linkedComm.nombre_ventes) || 0);
  const totalCA = matchedSales.length > 0
    ? matchedSales.reduce((acc, s) => acc + (Number(s.total_ttc) || 0), 0)
    : Number((linkedComm && linkedComm.total_ca_fcfa) || 0);
  const totalComm = matchedSales.length > 0
    ? matchedSales.reduce((acc, s) => acc + (Number(s.commercial && s.commercial.montant_commission_fcfa) || 0), 0)
    : Number((linkedComm && linkedComm.total_commissions_fcfa) || 0);
  const paidComm = Number((linkedComm && linkedComm.commissions_payees_fcfa) || 0);
  const dueComm = Math.max(0, totalComm - paidComm);

  return {
    code: effectiveCode,
    linkedComm,
    sales: matchedSales,
    salesCount,
    totalCA,
    totalComm,
    paidComm,
    dueComm
  };
}

function renderEntityReferralSection(mountId, opts = {}) {
  const mount = document.getElementById(mountId);
  if (!mount) return;
  const stats = computeEntityReferralStats(opts);
  if (!stats.code && stats.salesCount === 0) {
    mount.innerHTML = '';
    return;
  }

  const safeCode = escapeHtmlAttr(stats.code);
  const cardPayload = escapeHtmlAttr(JSON.stringify({
    name: opts.name || '',
    phone: opts.phone || '',
    profession: opts.profession || 'Parrain / Apporteur',
    code_promo: stats.code
  }));
  const canPay = stats.linkedComm && stats.dueComm > 0 && hasPermission('caisse.manage');

  let bodyHtml = '';
  if (stats.sales.length > 0) {
    bodyHtml = `
      <div class="table-responsive" style="max-height:240px; overflow-y:auto;">
        <table class="data-table">
          <thead>
            <tr>
              <th>N° Facture</th>
              <th>Date</th>
              <th>Client Référé</th>
              <th style="text-align:right;">Total Vente</th>
              <th style="text-align:right;">Commission</th>
            </tr>
          </thead>
          <tbody>
            ${stats.sales.map(s => `
              <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${escapeHtmlAttr(s.id)}' })">
                <td>${renderSaleLink(s, s.invoice_number)}</td>
                <td><small>${s.date ? new Date(s.date).toLocaleDateString('fr-FR') : '-'}</small></td>
                <td>${renderClientLink(s.client, s.client ? s.client.name : 'Client Comptoir')}</td>
                <td style="text-align:right;">${Number(s.total_ttc || 0).toLocaleString()} FCFA</td>
                <td style="text-align:right; font-weight:700; color:#0f172a;">${Number((s.commercial && s.commercial.montant_commission_fcfa) || 0).toLocaleString()} FCFA</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else {
    bodyHtml = `
      <div style="padding:10px 14px; font-size:12px; color:#64748b;">
        Aucune vente référée avec le code <code style="background:#f1f5f9; padding:1px 5px; border-radius:4px; color:#0f172a; font-weight:700;">${escapeDialogHtml(stats.code)}</code> pour le moment.
      </div>
    `;
  }

  mount.innerHTML = `
    <div class="card" style="padding:0; overflow:hidden;">
      <div class="card-header" style="padding:10px 14px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="card-title" style="font-size:13.5px; margin:0;">
            <i class="fa-solid fa-handshake" style="color:#475569;"></i> Parrainage &amp; Commissions
          </span>
          ${stats.code ? `
            <code style="background:#f1f5f9; padding:1px 6px; border-radius:4px; color:#0f172a; font-size:11.5px; font-weight:700;">${escapeDialogHtml(stats.code)}</code>
            <button type="button" class="btn btn-xs btn-outline-secondary" style="padding:1px 6px; font-size:10.5px;" onclick="copyPromoCodeText('${safeCode}')" title="Copier le code promo">
              <i class="fa-regular fa-copy"></i>
            </button>
          ` : ''}
        </div>
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:12px; color:#475569;">
          <span>${stats.salesCount} vente(s)</span>
          <span>•</span>
          <span>Comm. : <strong style="color:#0f172a;">${Math.round(stats.totalComm).toLocaleString()} F</strong></span>
          <span>•</span>
          <span>Dû : <strong style="color:${stats.dueComm > 0 ? '#dc2626' : '#0f172a'};">${Math.round(stats.dueComm).toLocaleString()} F</strong></span>
          ${canPay ? `
            <button type="button" class="btn btn-xs btn-outline-primary" style="padding:2px 8px; font-size:11px;" onclick="openPayCommissionModal('${escapeHtmlAttr(stats.linkedComm.id)}')">
              Verser
            </button>
          ` : ''}
          ${stats.code ? `
            <button type="button" class="btn btn-xs btn-outline-secondary" style="padding:2px 8px; font-size:11px;" onclick='openBusinessCardModal(${cardPayload})'>
              <i class="fa-solid fa-id-card"></i> Carte QR
            </button>
          ` : ''}
        </div>
      </div>
      ${bodyHtml}
    </div>
  `;
}

function renderCommercialPersonalDashboard() {
  if (!currentUser || getEffectiveViewRole() !== 'commercial') return;

  let comm = (commerciauxList || []).find(c =>
    c.id === currentUser.commercial_id ||
    (c.code_promo && currentUser.code_promo && c.code_promo.toUpperCase() === currentUser.code_promo.toUpperCase())
  );
  if (!comm && isPreviewingRole() && commerciauxList && commerciauxList.length > 0) {
    comm = commerciauxList[0];
  }
  if (!comm) {
    comm = {
      name: isPreviewingRole() ? `${currentUser.name} (Aperçu Commercial)` : currentUser.name,
      code_promo: currentUser.code_promo || 'APERCU-PROMO',
      profession: isPreviewingRole() ? 'Aperçu Vue Commercial / Apporteur' : (currentUser.roleLabel || 'Commercial Partenaire BTP'),
      taux_commission: 0,
      nombre_ventes: 0,
      total_ca_fcfa: 0,
      total_commissions_fcfa: 0,
      commissions_payees_fcfa: 0,
      commissions_dues_fcfa: 0,
      ventes: [],
      reglements: []
    };
  }

  // Header personnel
  const elWelcome = document.getElementById('commPersonalWelcome');
  if (elWelcome) elWelcome.innerText = `Bienvenue, ${comm.name} !`;

  const elProf = document.getElementById('commPersonalProfession');
  if (elProf) elProf.innerText = comm.profession || 'Partenaire Commercial';

  const elCode = document.getElementById('commPersonalCode');
  if (elCode) elCode.innerText = comm.code_promo || '---';

  const elTaux = document.getElementById('commPersonalTaux');
  if (elTaux) elTaux.innerText = `Commission négociée par article (FCFA / unité)`;

  // Micro-KPIs personnels
  const elVentesCount = document.getElementById('commPersonalVentesCount');
  if (elVentesCount) elVentesCount.innerText = comm.ventes ? comm.ventes.length : 0;

  const elCA = document.getElementById('commPersonalTotalCA');
  if (elCA) elCA.innerText = Number(comm.total_ca_fcfa || 0).toLocaleString() + ' F';

  const elCommTot = document.getElementById('commPersonalTotalCommissions');
  if (elCommTot) elCommTot.innerText = Number(comm.total_commissions_fcfa || 0).toLocaleString() + ' F';

  const elPayees = document.getElementById('commPersonalPayees');
  if (elPayees) elPayees.innerText = Number(comm.commissions_payees_fcfa || 0).toLocaleString() + ' F';

  const elDues = document.getElementById('commPersonalDues');
  if (elDues) elDues.innerText = Number(comm.commissions_dues_fcfa || 0).toLocaleString() + ' F';

  // Table des ventes : STRICTEMENT ANONYMISÉE POUR LE COMMERCIAL
  // L'artisan voit l'ID client (ex: CLI-002) et le numéro de facture, SANS aucun nom ni détail client.
  const tbodySales = document.getElementById('tbodyCommercialPersonalSales');
  if (tbodySales) {
    if (!comm.ventes || comm.ventes.length === 0) {
      tbodySales.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:18px; color:#64748b;">Aucune vente enregistrée avec votre code parrainage pour le moment. Partagez votre carte de visite avec vos clients chantiers !</td></tr>';
    } else {
      tbodySales.innerHTML = comm.ventes.map(v => `
        <tr>
          <td><strong>${v.invoice_number}</strong></td>
          <td>${v.date ? new Date(v.date).toLocaleDateString('fr-FR') : '-'}</td>
          <td>
            <span class="badge" style="background:#e0f2fe; color:#0369a1; font-weight:800; font-family:monospace; padding:3px 8px;">
              <i class="fa-solid fa-user-shield"></i> ${v.client_id || 'CLI-' + v.id.slice(-4)}
            </span>
          </td>
          <td style="text-align:right;"><strong>${Number(v.total_ttc || 0).toLocaleString()} FCFA</strong></td>
          <td style="text-align:right; font-weight:800; color:#0284c7;">+${Number(v.commission_fcfa || 0).toLocaleString()} FCFA</td>
          <td style="text-align:center;"><span class="status-pill green">Validée</span></td>
        </tr>
      `).join('');
    }
  }

  // Table des règlements de commissions perçus
  const tbodyPayouts = document.getElementById('tbodyCommercialPersonalPayouts');
  if (tbodyPayouts) {
    if (!comm.reglements || comm.reglements.length === 0) {
      tbodyPayouts.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:18px; color:#64748b;">Aucun versement de commission perçu à ce jour.</td></tr>';
    } else {
      tbodyPayouts.innerHTML = comm.reglements.map(r => `
        <tr>
          <td><strong>${r.numero_ecriture || '-'}</strong></td>
          <td>${r.date ? new Date(r.date).toLocaleDateString('fr-FR') : '-'}</td>
          <td style="text-align:right; font-weight:800; color:#059669;">+${Number(r.montant || 0).toLocaleString()} FCFA</td>
          <td><span class="status-pill purple">${r.mode_reglement || 'Espèces Caisse'}</span></td>
          <td><span style="font-family:monospace; font-size:11px; color:#64748b;">${r.reference_piece || '-'}</span></td>
        </tr>
      `).join('');
    }
  }
}

function updateCommerciauxKpis() {
  const activeCount = commerciauxList.filter(c => c.statut !== 'inactif').length;
  const totalVentes = commerciauxList.reduce((acc, c) => acc + (c.nombre_ventes || 0), 0);
  const totalCA = commerciauxList.reduce((acc, c) => acc + (c.total_ca_fcfa || 0), 0);
  const totalComm = commerciauxList.reduce((acc, c) => acc + (c.total_commissions_fcfa || 0), 0);
  const payees = commerciauxList.reduce((acc, c) => acc + (c.commissions_payees_fcfa || 0), 0);
  const dues = commerciauxList.reduce((acc, c) => acc + (c.commissions_dues_fcfa || 0), 0);

  const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.innerText = val; };
  setTxt('kpiCommTotal', activeCount);
  setTxt('kpiCommVentesCount', totalVentes);
  setTxt('kpiCommTotalCA', Number(totalCA).toLocaleString() + ' F');
  setTxt('kpiCommTotalCommissions', Number(totalComm).toLocaleString() + ' F');
  setTxt('kpiCommPayees', Number(payees).toLocaleString() + ' F');
  setTxt('kpiCommDues', Number(dues).toLocaleString() + ' F');

  const badge = document.getElementById('badgeCommerciauxCount');
  if (badge) badge.innerText = activeCount;
}

function renderCommerciauxTable() {
  const tbody = document.getElementById('tbodyCommerciauxList');
  if (!tbody) return;

  const search = (document.getElementById('searchCommerciauxInput')?.value || '').toLowerCase();
  const filtered = commerciauxList.filter(c => 
    (c.name && c.name.toLowerCase().includes(search)) ||
    (c.code_promo && c.code_promo.toLowerCase().includes(search)) ||
    (c.profession && c.profession.toLowerCase().includes(search))
  );

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding:20px; color:#64748b;">Aucun commercial ou apporteur d\'affaires enregistré.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(c => `
    <tr class="clickable-detail-row" ondblclick="navigateTo('commercial-detail', { id: '${c.id}' })" title="Double-cliquer pour ouvrir la fiche du commercial">
      <td>
        <span class="badge" style="background:#e0f2fe; color:#0369a1; font-weight:800; font-family:monospace; font-size:12px;">
          ${c.code_promo}
        </span>
      </td>
      <td>
        ${renderCommercialLink(c, c.name)}
        ${c.type_apporteur === 'CLIENT_PARRAIN'
          ? `<span class="badge" style="background:#fef3c7; color:#b45309; border:1px solid #f59e0b; font-size:9.5px; margin-left:4px;">⭐ Client Parrain</span>`
          : `<span class="badge" style="background:#e0f2fe; color:#0369a1; font-size:9.5px; margin-left:4px;">Pro / Artisan</span>`}
        ${c.client_id ? `<div><a href="/client/${encodeURIComponent(c.client_id)}" onclick="event.preventDefault(); navigateTo('client-detail', { id: '${c.client_id}' });" style="font-size:10.5px; color:#2563eb; text-decoration:underline;">Voir sa fiche client</a></div>` : ''}
        ${c.notes ? `<div style="font-size:11px; color:#64748b;">${c.notes}</div>` : ''}
      </td>
      <td>${c.profession || 'Artisan / Prescripteur'}</td>
      <td>${c.phone || '-'}</td>
      <td style="text-align:center;"><span class="status-pill gray" style="font-size:10.5px;">Par article (F/u)</span></td>
      <td style="text-align:center;">
        <span class="badge" style="background:#f1f5f9; color:#1e293b; font-weight:700;">
          ${c.nombre_ventes || 0}
        </span>
      </td>
      <td style="text-align:right;"><strong>${Number(c.total_ca_fcfa || 0).toLocaleString()} F</strong></td>
      <td style="text-align:right; font-weight:700; color:#1e3a8a;">${Number(c.total_commissions_fcfa || 0).toLocaleString()} F</td>
      <td style="text-align:right; color:#059669;">${Number(c.commissions_payees_fcfa || 0).toLocaleString()} F</td>
      <td style="text-align:right; font-weight:800; color:${(c.commissions_dues_fcfa || 0) > 0 ? '#dc2626' : '#64748b'};">
        ${Number(c.commissions_dues_fcfa || 0).toLocaleString()} F
      </td>
      <td style="text-align:center; white-space:nowrap;">
        <button class="btn btn-sm btn-outline-info" style="padding:2px 7px; font-size:11px; margin-right:3px; background:#f0f9ff; color:#0369a1; border-color:#bae6fd;" onclick="openBusinessCardModal('${c.id}')" title="Générer et télécharger la Carte de Visite Recto-Verso avec QR Code">
          <i class="fa-solid fa-id-card"></i> Carte
        </button>
        <button class="btn btn-sm btn-outline-primary" style="padding:2px 7px; font-size:11px; margin-right:3px;" onclick="openCommercialDetailModal('${c.id}')" title="Voir l'historique et les ventes">
          <i class="fa-solid fa-eye"></i> Fiche
        </button>
        ${(c.commissions_dues_fcfa || 0) > 0 ? `
          <button class="btn btn-sm btn-success" style="padding:2px 7px; font-size:11px; margin-right:3px;" onclick="openPayCommissionModal('${c.id}')" title="Payer la commission dûe">
            <i class="fa-solid fa-hand-holding-dollar"></i> Payer
          </button>
        ` : ''}
        <button class="btn btn-sm btn-outline-secondary" style="padding:2px 6px; font-size:11px;" onclick="openCommercialEditModal('${c.id}')" title="Modifier">
          <i class="fa-solid fa-pen"></i>
        </button>
      </td>
    </tr>
  `).join('');
}

function openCommercialEditModal(commId = null) {
  const modal = document.getElementById('modalCommercialEdit');
  const title = document.getElementById('modalCommercialEditTitle');
  if (!modal) return;

  if (commId) {
    const c = commerciauxList.find(it => it.id === commId);
    if (!c) return;
    title.innerHTML = `<i class="fa-solid fa-pen text-primary"></i> Modifier l'Apporteur : ${c.name}`;
    document.getElementById('editCommId').value = c.id;
    document.getElementById('editCommName').value = c.name || '';
    document.getElementById('editCommPhone').value = c.phone || '';
    document.getElementById('editCommProfession').value = c.profession || '';
    document.getElementById('editCommCode').value = c.code_promo || '';
    const elTauxEdit = document.getElementById('editCommTaux');
    if (elTauxEdit) elTauxEdit.value = 0;
    document.getElementById('editCommStatut').value = c.statut || 'actif';
    document.getElementById('editCommNotes').value = c.notes || '';
  } else {
    title.innerHTML = `<i class="fa-solid fa-user-plus text-primary"></i> Nouvel Apporteur d'Affaires / Prescripteur`;
    document.getElementById('editCommId').value = '';
    document.getElementById('editCommName').value = '';
    document.getElementById('editCommPhone').value = '';
    document.getElementById('editCommProfession').value = '';
    document.getElementById('editCommCode').value = '';
    const elTauxNew = document.getElementById('editCommTaux');
    if (elTauxNew) elTauxNew.value = 0;
    document.getElementById('editCommStatut').value = 'actif';
    document.getElementById('editCommNotes').value = '';
  }

  modal.style.display = 'flex';
  if (!commId) {
    FormDraftManager.check('new_commercial');
  } else {
    FormDraftManager.hideBanner('new_commercial');
  }
}

function closeCommercialEditModal() {
  if (!(document.getElementById('editCommId')?.value || '').trim()) {
    FormDraftManager.saveNow('new_commercial');
  }
  const modal = document.getElementById('modalCommercialEdit');
  if (modal) modal.style.display = 'none';
}

async function submitCommercialEdit() {
  const id = document.getElementById('editCommId').value;
  const name = document.getElementById('editCommName').value.trim();
  const phone = document.getElementById('editCommPhone').value.trim();
  const profession = document.getElementById('editCommProfession').value.trim();
  const code_promo = document.getElementById('editCommCode').value.trim().toUpperCase();
  const taux = 0;
  const statut = document.getElementById('editCommStatut').value;
  const notes = document.getElementById('editCommNotes').value.trim();

  if (!name || !code_promo) {
    showAppToast("Champs requis", "Veuillez renseigner au moins le nom et le code promo.", "warning");
    return;
  }

  const payload = { name, phone, profession, code_promo, taux_commission: taux, statut, notes };
  const res = id
    ? await apiWithDuplicateConfirm(`/api/commerciaux/${id}`, 'PUT', payload, `le commercial « ${name} »`)
    : await apiWithDuplicateConfirm('/api/commerciaux', 'POST', payload, `le commercial « ${name} »`);
  if (res.cancelled) return;

  if (res.success) {
    closeCommercialEditModal();
    if (!id) FormDraftManager.clear('new_commercial');
    showAppToast("Enregistré", id ? "Apporteur mis à jour." : "Nouvel apporteur créé avec succès !", "success");
    await loadCommerciaux();
  } else {
    showAppToast("Erreur", res.message || "Impossible d'enregistrer l'apporteur.", "error", 4500);
  }
}

let activeDetailCommercialId = null;

function showCommerciauxGlobalList() {
  const globalHeader = document.getElementById('commerciauxGlobalHeader');
  const globalKpis = document.getElementById('commerciauxGlobalKpis');
  const globalTable = document.getElementById('commerciauxGlobalTableCard');
  const personalView = document.getElementById('commercialPersonalView');
  const detailView = document.getElementById('viewCommercialDetail');

  if (currentUser && getEffectiveViewRole() === 'commercial') {
    if (globalHeader) globalHeader.style.display = 'none';
    if (globalKpis) globalKpis.style.display = 'none';
    if (globalTable) globalTable.style.display = 'none';
    if (personalView) personalView.style.display = 'block';
    if (detailView) detailView.style.display = 'none';
    renderCommercialPersonalDashboard();
    return;
  }

  if (globalHeader) globalHeader.style.display = 'flex';
  if (globalKpis) globalKpis.style.display = 'grid';
  if (globalTable) globalTable.style.display = 'block';
  if (personalView) personalView.style.display = 'none';
  if (detailView) detailView.style.display = 'none';
  renderCommerciauxTable();
  updateCommerciauxKpis();
}

function openCommercialDetailPage(commId, pushHash = true) {
  const c = (commerciauxList || []).find(it => it.id === commId);
  if (!c) {
    showAppToast("Commercial introuvable", "Impossible de trouver la fiche de cet apporteur.", "warning");
    return;
  }

  activeDetailCommercialId = c.id;

  // S'assurer qu'on est sur l'écran tab-commerciaux sans écraser l'URL de la fiche détail
  switchTab('tab-commerciaux', true);

  // Masquer la vue liste / kpis globaux
  const globalHeader = document.getElementById('commerciauxGlobalHeader');
  const globalKpis = document.getElementById('commerciauxGlobalKpis');
  const globalTable = document.getElementById('commerciauxGlobalTableCard');
  const personalView = document.getElementById('commercialPersonalView');
  const detailView = document.getElementById('viewCommercialDetail');

  if (globalHeader) globalHeader.style.display = 'none';
  if (globalKpis) globalKpis.style.display = 'none';
  if (globalTable) globalTable.style.display = 'none';
  if (personalView) personalView.style.display = 'none';
  if (detailView) detailView.style.display = 'flex';

  // Remplir les informations d'en-tête & le tableau
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setT('pageCommDetailName', c.name);
  setT('pageCommDetailCode', c.code_promo || '---');
  setT('pageCommDetailProfession', c.profession || 'Apporteur / Parrain');
  setT('pageCommInfoFullName', c.name || '---');
  setT('pageCommInfoProfession', c.profession || 'Apporteur / Parrain');
  setT('pageCommInfoCode', c.code_promo || '—');
  setT('pageCommDetailTaux', 'Par article (FCFA / unité)');
  setT('pageCommDetailPhone', c.phone || '—');

  const linkedEl = document.getElementById('pageCommLinkedEntityDisplay');
  if (linkedEl) {
    const parts = [];
    if (c.client_id) {
      const cli = (clientsList || []).find(x => x.id === c.client_id);
      if (cli) parts.push(`Client : ${renderClientLink(cli, cli.name)}`);
    }
    if (c.supplier_id) {
      const sup = (suppliersList || []).find(x => x.id === c.supplier_id);
      if (sup) parts.push(`Fournisseur : ${renderSupplierLink(sup, sup.name)}`);
    }
    if (c.user_id) {
      const usr = (usersList || []).find(x => x.id === c.user_id);
      if (usr) parts.push(`Équipe : ${renderUserLink(usr, usr.name)}`);
    }
    linkedEl.innerHTML = parts.length > 0 ? parts.join(' • ') : 'Apporteur indépendant';
  }

  // Remplir la barre synthétique compacte
  setT('pageCommVentesCount', `${c.nombre_ventes || 0}`);
  setT('pageCommTotalCA', `${Number(c.total_ca_fcfa || 0).toLocaleString()} FCFA`);
  setT('pageCommTotalCommissions', `${Number(c.total_commissions_fcfa || 0).toLocaleString()} FCFA`);
  setT('pageCommPayees', `${Number(c.commissions_payees_fcfa || 0).toLocaleString()} FCFA`);
  setT('pageCommDues', `${Number(c.commissions_dues_fcfa || 0).toLocaleString()} FCFA`);
  const dueWrap = document.getElementById('pageCommDueWrap');
  if (dueWrap) dueWrap.classList.toggle('has-due', Number(c.commissions_dues_fcfa || 0) > 0);

  // Bouton verser commission
  const btnPay = document.getElementById('btnPagePayCommission');
  if (btnPay) {
    btnPay.style.display = (c.commissions_dues_fcfa || 0) > 0 ? 'inline-flex' : 'none';
  }

  // Historique des ventes
  const tbodySales = document.getElementById('tbodyPageCommSalesHistory');
  const counterSales = document.getElementById('pageCommSalesCounter');
  if (tbodySales) {
    if (!c.ventes || c.ventes.length === 0) {
      tbodySales.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:15px; color:#64748b;">Aucune vente enregistrée avec ce code promo pour le moment.</td></tr>';
      if (counterSales) counterSales.innerText = '0 vente';
    } else {
      if (counterSales) counterSales.innerText = `${c.ventes.length} vente(s)`;
      tbodySales.innerHTML = c.ventes.map(v => `
        <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${v.id}' })" title="Double-cliquer pour ouvrir la fiche vente et voir/modifier les commissions par article">
          <td>${renderSaleLink(v.id, v.invoice_number)}</td>
          <td>${v.date ? new Date(v.date).toLocaleDateString('fr-FR') : '-'}</td>
          <td><strong>${v.client_name || 'Client anonymisé'}</strong></td>
          <td style="text-align:right;">${Number(v.total_ttc || 0).toLocaleString()} FCFA</td>
          <td style="text-align:right; font-weight:700; color:#059669;">+${Number(v.commission_fcfa || 0).toLocaleString()} FCFA</td>
          <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">
            <button class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px; margin-right:2px;" onclick="navigateTo('sale-detail', { id: '${v.id}' })" title="Ouvrir la fiche vente">
              <i class="fa-solid fa-eye"></i>
            </button>
            <button class="btn btn-sm btn-outline-secondary" style="padding:2px 6px; font-size:11px;" onclick="printSaleById('${v.id}')" title="Voir Facture">
              <i class="fa-solid fa-receipt"></i>
            </button>
          </td>
        </tr>
      `).join('');
    }
  }

  // Historique des règlements
  const tbodyPayouts = document.getElementById('tbodyPageCommPayoutsHistory');
  if (tbodyPayouts) {
    if (!c.reglements || c.reglements.length === 0) {
      tbodyPayouts.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:15px; color:#64748b;">Aucun versement de commission enregistré pour le moment.</td></tr>';
    } else {
      tbodyPayouts.innerHTML = c.reglements.map(r => `
        <tr>
          <td><strong>${r.numero_ecriture || '-'}</strong></td>
          <td>${r.date ? new Date(r.date).toLocaleDateString('fr-FR') : '-'}</td>
          <td style="text-align:right; font-weight:700; color:#059669;">${Number(r.montant || 0).toLocaleString()} FCFA</td>
          <td><span class="status-pill blue">${r.compte_label || r.compte || 'Caisse'}</span></td>
          <td>${r.reference_piece || '-'}</td>
        </tr>
      `).join('');
    }
  }

  if (pushHash) {
    pushAppPath(`/commercial/${encodeURIComponent(c.id)}`);
  }
}

function openCommercialDetailModal(commId) {
  openCommercialDetailPage(commId, true);
}

function closeCommercialDetailModal() {
  navigateTo('commerciaux');
}

function openPayCommissionFromDetail() {
  if (activeDetailCommercialId) {
    openPayCommissionModal(activeDetailCommercialId);
  }
}

function editActiveCommercialFromDetail() {
  if (activeDetailCommercialId && typeof openCommercialEditModal === 'function') {
    openCommercialEditModal(activeDetailCommercialId);
  }
}

/* ==========================================================================
   PAGES DÉDIÉES RÉELLES : FICHE CLIENT & FICHE FOURNISSEUR (SANS MODALE)
   ========================================================================== */
let activeDetailClientId = null;

function openClientDetailPage(clientId, pushHash = true) {
  const client = (clientsList || []).find(it => it.id === clientId);
  if (!client) {
    showAppToast("Client introuvable", "Impossible de charger la fiche de ce client.", "warning");
    return;
  }

  activeDetailClientId = client.id;

  // Basculer sur l'écran tab-partners sans écraser l'URL de la fiche client
  switchTab('tab-partners', true);

  // Masquer l'en-tête et les sous-onglets génériques (Crédits Clients / Mensualités) pour garder la fiche individuelle 100% épurée
  const listHeader = document.getElementById('partnersListScreenHeader');
  const subtabsBar = document.getElementById('partnersSubtabsBar');
  if (listHeader) listHeader.style.display = 'none';
  if (subtabsBar) subtabsBar.style.display = 'none';

  // Masquer les autres sous-vues partenaires
  const subViews = ['viewPartnersClients', 'viewPartnersCredits', 'viewPartnersLayaways', 'viewPartnersSuppliers', 'viewPartnersSupplierDetail'];
  subViews.forEach(v => {
    const el = document.getElementById(v);
    if (el) el.style.display = 'none';
  });

  const detailView = document.getElementById('viewPartnersClientDetail');
  if (detailView) detailView.style.display = 'flex';

  // Remplir l'en-tête & le tableau d'informations personnelles
  const clientTypeLabel = client.category_name || (client.niu ? 'Entreprise' : 'Particulier');
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  setT('pageClientDetailName', client.name);
  setT('pageClientDetailType', clientTypeLabel);
  setT('pageClientDetailId', client.id);
  setT('pageClientInfoFullName', client.name);
  setT('pageClientInfoType', clientTypeLabel);
  setT('pageClientInfoId', client.id);
  setT('pageClientDetailPhone', client.phone || '—');
  setT('pageClientCityDisplay', `${client.city || 'Douala'}${client.address ? ' — ' + client.address : ''}`);
  setT('pageClientNiuDisplay', client.niu || 'Particulier (Sans NIU)');

  const emailEl = document.getElementById('pageClientEmailDisplay');
  if (emailEl) {
    emailEl.innerHTML = client.email ? `<a href="mailto:${escapeHtmlAttr(client.email)}" style="color:#2563eb;">${escapeDialogHtml(client.email)}</a>` : '—';
  }

  // Calcul des ventes du client (source unique de vérité : Total acheté = Total versé + Reste total dû)
  const clientSales = (completedSalesList || []).filter(s => {
    return (s.client_id && s.client_id === client.id) ||
           (s.client && s.client.id === client.id) ||
           (s.client && s.client.name && s.client.name.toLowerCase() === client.name.toLowerCase());
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  let totalPurchases = 0;
  let totalPaidAll = 0;
  let totalRemainingAll = 0;
  let unpaidSalesCount = 0;

  clientSales.forEach(s => {
    const fin = computeSaleFinancialsClient(s);
    totalPurchases += fin.totalVente;
    totalPaidAll += fin.montantPayeClient;
    if (fin.resteClient > 0) {
      totalRemainingAll += fin.resteClient;
      unpaidSalesCount++;
    }
  });

  const elTotPurch = document.getElementById('pageClientTotalPurchasesDisplay');
  const elTotPaid = document.getElementById('pageClientTotalPaidDisplay');
  const credDisplay = document.getElementById('pageClientOutstandingCreditDisplay');
  const remWrap = document.getElementById('pageClientRemainingWrap');
  const unpaidCountEl = document.getElementById('pageClientUnpaidCountDisplay');
  if (elTotPurch) elTotPurch.innerText = `${Math.round(totalPurchases).toLocaleString()} FCFA`;
  if (elTotPaid) elTotPaid.innerText = `${Math.round(totalPaidAll).toLocaleString()} FCFA`;
  if (credDisplay) credDisplay.innerText = `${Math.round(totalRemainingAll).toLocaleString()} FCFA`;
  if (remWrap) remWrap.classList.toggle('has-due', totalRemainingAll > 0);
  if (unpaidCountEl) {
    unpaidCountEl.innerText = unpaidSalesCount > 0 ? `(sur ${unpaidSalesCount} vente${unpaidSalesCount > 1 ? 's' : ''})` : '';
  }

  // Bouton direct pour encaisser
  const btnPayCredit = document.getElementById('btnPageClientPayCredit');
  if (btnPayCredit) {
    btnPayCredit.style.display = totalRemainingAll > 0 ? 'inline-flex' : 'none';
  }

  // Réinitialiser la sélection multi-ventes
  selectedClientSalesForSettle = new Set();
  const selAllCb = document.getElementById('cbSelectAllClientUnpaidSales');
  if (selAllCb) {
    selAllCb.checked = false;
    selAllCb.disabled = unpaidSalesCount === 0;
  }

  // Tous les clients (y compris fournisseurs & partenaires) ont un code promo parrainage intégré
  const linkedComm = (commerciauxList || []).find(cm =>
    (cm.client_id && cm.client_id === client.id) ||
    (client.commercial_id && cm.id === client.commercial_id)
  );
  const isGenericClient = Boolean(client.is_default || client.id === 'CLI-001');
  const effectivePromoCode = (linkedComm && linkedComm.code_promo) || client.code_promo || '';
  const elCode = document.getElementById('pageClientPromoCodeDisplay');
  if (elCode) elCode.innerText = (!isGenericClient && effectivePromoCode) ? effectivePromoCode : '—';
  const btnCopyCliPromo = document.getElementById('btnCopyClientPromo');
  if (btnCopyCliPromo) btnCopyCliPromo.style.display = (!isGenericClient && effectivePromoCode) ? 'inline-flex' : 'none';
  const elAvoirInl = document.getElementById('pageClientAvoirInline');
  if (elAvoirInl) {
    const av = Number(client.avoir_disponible || 0);
    elAvoirInl.innerText = av > 0 ? `• Avoir : ${av.toLocaleString()} F` : '';
  }
  const btnCardShort = document.getElementById('btnPageClientCardShortcut');
  if (btnCardShort) btnCardShort.style.display = (!isGenericClient && effectivePromoCode) ? 'inline-flex' : 'none';

  // Bloc Parrainage & Commissions du client (compact, sans surcharge)
  if (!isGenericClient) {
    renderEntityReferralSection('clientReferralSectionMount', {
      code_promo: effectivePromoCode,
      name: client.name,
      phone: client.phone || '',
      profession: 'Client Parrain',
      client_id: client.id,
      commercial_id: client.commercial_id || (linkedComm && linkedComm.id) || null
    });
  } else {
    const mnt = document.getElementById('clientReferralSectionMount');
    if (mnt) mnt.innerHTML = '';
  }

  // SECTION 1 : Ventes spécifiques du client (avec checkbox multi-solde & bouton + Encaisser par vente)
  const tbodySales = document.getElementById('tbodyPageClientSales');
  const counterSales = document.getElementById('pageClientSalesCounter');
  const canCollect = hasPermission('credits.collect') || hasPermission('pos.sell');
  if (tbodySales) {
    if (clientSales.length === 0) {
      tbodySales.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:18px; color:#64748b;">Aucune vente enregistrée pour ce client pour le moment.</td></tr>';
      if (counterSales) counterSales.innerText = '0 vente';
    } else {
      if (counterSales) counterSales.innerText = `${clientSales.length} vente(s)${unpaidSalesCount > 0 ? ` • ${unpaidSalesCount} à solder` : ''}`;
      tbodySales.innerHTML = clientSales.map(s => {
        const fin = computeSaleFinancialsClient(s);
        const resteDu = fin.resteClient;
        const itemsTxt = (s.items || []).slice(0, 2).map(it => {
          const ref = getProductRefCode(it);
          return `${it.quantite}× ${escapeDialogHtml(it.name || 'Article')}${ref ? ` <span class="article-ref-tag">${escapeDialogHtml(ref)}</span>` : ''}`;
        }).join(', ') + ((s.items || []).length > 2 ? ` <small style="color:#64748b;">(+${s.items.length - 2})</small>` : '');
        const safeSaleId = escapeHtmlAttr(s.id);
        return `
          <tr class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${safeSaleId}' })" title="Double-cliquer pour ouvrir le détail de la vente">
            <td style="text-align:center;" onclick="event.stopPropagation()">
              ${resteDu > 0 && canCollect ? `<input type="checkbox" class="client-sale-settle-cb" data-sale-id="${safeSaleId}" data-remaining="${resteDu}" onchange="onClientSaleSettleCbChange()">` : '<span style="color:#cbd5e1;">—</span>'}
            </td>
            <td>${renderSaleLink(s, s.invoice_number)}</td>
            <td><small>${s.date ? new Date(s.date).toLocaleDateString('fr-FR') : '-'}</small></td>
            <td style="max-width:260px;"><small>${itemsTxt || '-'}</small></td>
            <td style="text-align:right; font-weight:600;">${fin.totalVente.toLocaleString()} F</td>
            <td style="text-align:right; color:#334155;">${fin.montantPayeClient.toLocaleString()} F</td>
            <td style="text-align:right; font-weight:700; color:${resteDu > 0 ? '#dc2626' : '#94a3b8'};">${resteDu > 0 ? resteDu.toLocaleString() + ' F' : '0 F'}</td>
            <td style="text-align:center;"><span class="status-pill ${resteDu > 0 ? 'amber' : 'green'}">${resteDu > 0 ? (fin.montantPayeClient > 0 ? 'Partiel' : 'Impayé') : 'Soldé'}</span></td>
            <td style="text-align:center; white-space:nowrap;" onclick="event.stopPropagation()">
              ${resteDu > 0 && canCollect ? `
                <button type="button" class="btn btn-sm btn-success" style="padding:2px 8px; font-size:11px; margin-right:3px;" onclick="openSingleSalePaymentModal('${safeSaleId}')" title="Encaisser un versement (partiel ou solde) spécifiquement sur cette vente">
                  <i class="fa-solid fa-plus"></i> Encaisser
                </button>
              ` : ''}
              <button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px; margin-right:2px;" onclick="navigateTo('sale-detail', { id: '${safeSaleId}' })" title="Ouvrir la fiche vente">
                <i class="fa-solid fa-eye"></i>
              </button>
              <button type="button" class="btn btn-sm btn-outline-secondary" style="padding:2px 6px; font-size:11px;" onclick="printSaleById('${safeSaleId}')" title="Imprimer / Voir Reçu">
                <i class="fa-solid fa-print"></i>
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }
  updateClientMultiSettleBar();

  // SECTION 2 : Historique exact et chronologique des Paiements reçus du client (clairement séparé des Ventes)
  const paymentRows = [];
  clientSales.forEach(s => {
    const fin = computeSaleFinancialsClient(s);
    const pArr = Array.isArray(s.paiements_client) ? s.paiements_client : [];
    if (pArr.length > 0) {
      pArr.forEach(p => {
        const amt = Math.round(Number(p.montant) || 0);
        if (amt <= 0) return;
        paymentRows.push({
          date: p.date || s.date,
          sale: s,
          montant: amt,
          mode: p.mode || (s.reglement && s.reglement.mode) || 'especes',
          motif: p.motif || 'Règlement client',
          reference_piece: p.reference_piece || '',
          batch_ref: p.batch_ref || '',
          user_name: p.user_name || s.vendeur_name || 'Boutique',
          user_code: p.user_code || ''
        });
      });
    } else if (fin.montantPayeClient > 0) {
      paymentRows.push({
        date: s.date,
        sale: s,
        montant: fin.montantPayeClient,
        mode: (s.reglement && s.reglement.mode) || 'especes',
        motif: fin.resteClient > 0 ? 'Avance initiale client' : 'Règlement intégral',
        reference_piece: '',
        batch_ref: '',
        user_name: s.vendeur_name || s.caissier_name || 'Boutique',
        user_code: s.vendeur_code || ''
      });
    }
  });
  paymentRows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const totalPaymentsHistorySum = paymentRows.reduce((sum, p) => sum + p.montant, 0);
  const tbodyPayments = document.getElementById('tbodyPageClientPayments');
  const counterPayments = document.getElementById('pageClientPaymentsCounter');
  if (counterPayments) {
    counterPayments.innerText = `${paymentRows.length} versement(s) • Total : ${totalPaymentsHistorySum.toLocaleString()} FCFA`;
  }
  if (tbodyPayments) {
    if (paymentRows.length === 0) {
      tbodyPayments.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:18px; color:#64748b;">Aucun paiement enregistré pour ce client.</td></tr>';
    } else {
      tbodyPayments.innerHTML = paymentRows.map(p => {
        const dt = p.date ? new Date(p.date).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
        const modeLabel = typeof formatPaymentModeLabel === 'function' ? formatPaymentModeLabel(p.mode) : String(p.mode || 'Espèces').toUpperCase();
        const batchPill = p.batch_ref ? `<span class="status-pill blue" style="font-size:9.5px; padding:1px 5px; margin-left:4px;" title="Règlement groupé ${escapeHtmlAttr(p.batch_ref)}">Lot groupé</span>` : '';
        return `
          <tr>
            <td><small>${dt}</small></td>
            <td>${renderSaleLink(p.sale, p.sale.invoice_number || p.sale.id)}</td>
            <td>
              <span>${escapeDialogHtml(p.motif)}</span>${batchPill}
              ${p.reference_piece ? `<div style="font-size:10.5px; color:#64748b; font-family:monospace;">Réf : ${escapeDialogHtml(p.reference_piece)}</div>` : ''}
            </td>
            <td><small><strong>${escapeDialogHtml(modeLabel)}</strong></small></td>
            <td><small>${escapeDialogHtml(p.user_name)}${p.user_code ? ` <span style="color:#64748b; font-family:monospace;">(${escapeDialogHtml(p.user_code)})</span>` : ''}</small></td>
            <td style="text-align:right; font-weight:700; color:#0f172a; white-space:nowrap;">${p.montant.toLocaleString()} FCFA</td>
          </tr>
        `;
      }).join('');
    }
  }

  if (pushHash) {
    pushAppPath(`/client/${encodeURIComponent(client.id)}`);
  }
}

let selectedClientSalesForSettle = new Set();
let activeBatchSettleSalesData = [];

function onClientSaleSettleCbChange() {
  selectedClientSalesForSettle = new Set();
  const cbs = Array.from(document.querySelectorAll('#tbodyPageClientSales .client-sale-settle-cb'));
  cbs.forEach(cb => {
    if (cb.checked) selectedClientSalesForSettle.add(cb.getAttribute('data-sale-id'));
  });
  const selAll = document.getElementById('cbSelectAllClientUnpaidSales');
  if (selAll && cbs.length > 0) {
    selAll.checked = cbs.every(cb => cb.checked);
  }
  updateClientMultiSettleBar();
}

function toggleAllClientUnpaidSales(checked) {
  const cbs = Array.from(document.querySelectorAll('#tbodyPageClientSales .client-sale-settle-cb'));
  cbs.forEach(cb => { cb.checked = Boolean(checked); });
  onClientSaleSettleCbChange();
}

function clearClientSalesSelection() {
  toggleAllClientUnpaidSales(false);
}

function updateClientMultiSettleBar() {
  const bar = document.getElementById('clientMultiSettleBar');
  if (!bar) return;
  const cbs = Array.from(document.querySelectorAll('#tbodyPageClientSales .client-sale-settle-cb:checked'));
  if (cbs.length === 0) {
    bar.style.display = 'none';
    return;
  }
  const totalExact = cbs.reduce((sum, cb) => sum + (Number(cb.getAttribute('data-remaining')) || 0), 0);
  const cntEl = document.getElementById('clientMultiSettleCount');
  const totEl = document.getElementById('clientMultiSettleTotal');
  if (cntEl) cntEl.innerText = `${cbs.length} vente${cbs.length > 1 ? 's' : ''} sélectionnée${cbs.length > 1 ? 's' : ''}`;
  if (totEl) totEl.innerText = `${Math.round(totalExact).toLocaleString()} FCFA`;
  bar.style.display = 'flex';
}

async function openSingleSalePaymentModal(saleId) {
  const sale = (completedSalesList || []).find(s => s.id === saleId);
  if (!sale) {
    showAppToast("Vente introuvable", "Impossible de trouver cette vente.", "warning");
    return;
  }
  const fin = computeSaleFinancialsClient(sale);
  if (fin.resteClient <= 0) {
    showAppToast("Vente déjà soldée", `La facture ${sale.invoice_number || sale.id} est déjà intégralement payée.`, "info");
    return;
  }

  const form = await openAppFormDialog({
    title: `Encaisser sur ${sale.invoice_number || sale.id}`,
    message: `Client : ${sale.client ? sale.client.name : 'Client'} • Total : ${fin.totalVente.toLocaleString()} F • Déjà payé : ${fin.montantPayeClient.toLocaleString()} F • Reste dû : ${fin.resteClient.toLocaleString()} FCFA (versement partiel ou solde complet autorisé).`,
    confirmText: 'Enregistrer ce paiement',
    icon: 'fa-hand-holding-dollar',
    fields: [
      { name: 'montant', label: `Montant versé (max ${fin.resteClient.toLocaleString()} FCFA)`, type: 'number', required: true, value: String(fin.resteClient) },
      {
        name: 'mode_reglement',
        label: 'Mode de règlement',
        type: 'select',
        value: 'especes',
        options: [
          { value: 'especes', label: 'Espèces (Caisse)' },
          { value: 'momo', label: 'MTN Mobile Money' },
          { value: 'orange_money', label: 'Orange Money' },
          { value: 'virement', label: 'Virement Bancaire' },
          { value: 'cheque', label: 'Chèque' }
        ]
      },
      { name: 'reference_piece', label: 'Référence transaction / reçu (optionnel)', placeholder: 'Ex: Réf MoMo, N° chèque...' },
      { name: 'motif', label: 'Motif (optionnel)', placeholder: `Complément ${sale.invoice_number || ''}` }
    ],
    validate: (v) => {
      const m = Math.round(Number(v.montant) || 0);
      if (m <= 0) return 'Veuillez saisir un montant strictement positif.';
      if (m > fin.resteClient) return `Le montant ne peut pas dépasser le reste dû sur cette vente (${fin.resteClient.toLocaleString()} FCFA).`;
      return null;
    }
  });
  if (!form) return;

  const res = await api(`/api/sales/${encodeURIComponent(sale.id)}/payment`, 'POST', {
    montant: Math.round(Number(form.montant)),
    mode_reglement: form.mode_reglement || 'especes',
    reference_piece: (form.reference_piece || '').trim(),
    motif: (form.motif || '').trim()
  });

  if (res && res.success) {
    showAppToast("Paiement enregistré", res.message || `Versement enregistré sur ${sale.invoice_number}.`, "success", 4500);
    await Promise.all([loadSalesHistory(), loadClientCredits(), loadClients(), loadDailyCash()]);
    if (activeDetailClientId) openClientDetailPage(activeDetailClientId, false);
    if (document.getElementById('tab-entrees')?.classList.contains('active')) await loadEntreesTab();
  } else {
    showAppToast("Erreur", (res && res.message) || "Impossible d'enregistrer ce paiement.", "error", 4500);
  }
}

function openBatchSettleSelectedSalesModal() {
  const cbs = Array.from(document.querySelectorAll('#tbodyPageClientSales .client-sale-settle-cb:checked'));
  if (cbs.length === 0) return;
  if (cbs.length === 1) {
    // Si 1 seule vente cochée, on peut aussi ouvrir le paiement individuel (ou solde exact)
    openSingleSalePaymentModal(cbs[0].getAttribute('data-sale-id'));
    return;
  }

  activeBatchSettleSalesData = cbs.map(cb => {
    const sid = cb.getAttribute('data-sale-id');
    const s = (completedSalesList || []).find(x => x.id === sid);
    const fin = s ? computeSaleFinancialsClient(s) : { totalVente: 0, montantPayeClient: 0, resteClient: Number(cb.getAttribute('data-remaining')) || 0 };
    return {
      id: sid,
      invoice_number: (s && s.invoice_number) || sid,
      date: s ? s.date : '',
      remaining: fin.resteClient
    };
  }).filter(x => x.remaining > 0);

  if (activeBatchSettleSalesData.length === 0) return;
  const exactTotal = activeBatchSettleSalesData.reduce((sum, x) => sum + x.remaining, 0);

  const listEl = document.getElementById('batchSettleSalesList');
  if (listEl) {
    listEl.innerHTML = activeBatchSettleSalesData.map(x => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 0; border-bottom:1px solid #e2e8f0; font-size:12.5px;">
        <span><strong>${escapeDialogHtml(x.invoice_number)}</strong> <small style="color:#64748b;">(${x.date ? new Date(x.date).toLocaleDateString('fr-FR') : '-'})</small></span>
        <strong style="color:#dc2626;">${x.remaining.toLocaleString()} FCFA</strong>
      </div>
    `).join('') + `
      <div style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; font-size:13.5px;">
        <strong>TOTAL EXACT (${activeBatchSettleSalesData.length} paiements générés)</strong>
        <strong style="color:#0f172a;">${exactTotal.toLocaleString()} FCFA</strong>
      </div>
    `;
  }

  const totDisp = document.getElementById('batchSettleExactTotalDisplay');
  if (totDisp) totDisp.value = `${exactTotal.toLocaleString()} FCFA`;
  const refEl = document.getElementById('batchSettleRefInput');
  const motEl = document.getElementById('batchSettleMotifInput');
  if (refEl) refEl.value = '';
  if (motEl) motEl.value = '';

  const modal = document.getElementById('modalBatchSettleSales');
  if (modal) modal.style.display = 'flex';
}

function closeBatchSettleSalesModal() {
  const modal = document.getElementById('modalBatchSettleSales');
  if (modal) modal.style.display = 'none';
}

async function submitBatchSettleSales(e) {
  if (e) e.preventDefault();
  if (!activeBatchSettleSalesData || activeBatchSettleSalesData.length === 0) return;
  const exactTotal = activeBatchSettleSalesData.reduce((sum, x) => sum + x.remaining, 0);
  const mode = document.getElementById('batchSettleModeSelect')?.value || 'especes';
  const ref = (document.getElementById('batchSettleRefInput')?.value || '').trim();
  const motif = (document.getElementById('batchSettleMotifInput')?.value || '').trim();
  const btn = document.getElementById('btnBatchSettleSubmit');

  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Validation...'; }
  try {
    const res = await api('/api/sales/batch-settle', 'POST', {
      sale_ids: activeBatchSettleSalesData.map(x => x.id),
      montant_total: exactTotal,
      mode_reglement: mode,
      reference_piece: ref,
      motif: motif
    });
    if (res && res.success) {
      closeBatchSettleSalesModal();
      showAppToast("Ventes soldées", res.message || `${activeBatchSettleSalesData.length} vente(s) soldée(s) intégralement.`, "success", 5000);
      await Promise.all([loadSalesHistory(), loadClientCredits(), loadClients(), loadDailyCash()]);
      if (activeDetailClientId) openClientDetailPage(activeDetailClientId, false);
      if (document.getElementById('tab-entrees')?.classList.contains('active')) await loadEntreesTab();
    } else {
      showAppToast("Erreur", (res && res.message) || "Impossible de solder la sélection.", "error", 5000);
    }
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-check-double"></i> Valider le Solde Exact'; }
  }
}

function editActiveClientFromDetail() {
  if (activeDetailClientId && typeof editClientQuick === 'function') {
    editClientQuick(activeDetailClientId);
  }
}

function openSaleForClientFromDetail() {
  if (activeDetailClientId) {
    serveClientAtPos(activeDetailClientId);
  } else {
    navigateTo('ventes');
  }
}

function openCreditPayForClientFromDetail() {
  if (!activeDetailClientId) return;
  const client = clientsList.find(c => c.id === activeDetailClientId);
  if (!client) return;
  const unpaidSales = (completedSalesList || []).filter(s => {
    const match = (s.client_id && s.client_id === client.id) ||
                  (s.client && s.client.id === client.id) ||
                  (s.client && s.client.name && s.client.name.toLowerCase() === client.name.toLowerCase());
    if (!match) return false;
    return computeSaleFinancialsClient(s).resteClient > 0;
  });
  if (unpaidSales.length === 0) {
    showAppToast("Aucun reste dû", "Toutes les ventes de ce client sont déjà soldées.", "info");
    return;
  }
  if (unpaidSales.length === 1) {
    openSingleSalePaymentModal(unpaidSales[0].id);
    return;
  }
  const sec = document.getElementById('cardPageClientSalesSection');
  if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showAppToast(
    `${unpaidSales.length} ventes avec reste dû`,
    "Cliquez sur « + Encaisser » sur une vente précise (paiement partiel ou total), ou cochez plusieurs ventes pour les solder exactement ensemble.",
    "info",
    5500
  );
}

function openQuoteForClientFromDetail() {
  navigateTo('quotes');
  if (activeDetailClientId) {
    setTimeout(() => {
      const sel = document.getElementById('quoteClientSelect');
      if (sel) sel.value = activeDetailClientId;
    }, 150);
  }
}

async function promoteActiveClientToCommercial() {
  if (!activeDetailClientId) return;
  const client = (clientsList || []).find(c => c.id === activeDetailClientId);
  if (!client) return;

  const res = await api(`/api/clients/${client.id}/promote-commercial`, 'POST', { taux_commission: 0 });
  if (res.success && res.commercial) {
    await Promise.all([loadClients(), loadCommerciaux(), loadUsers()]);
    openClientDetailPage(client.id, false);
    const pinTxt = (res.user && res.user.pin) ? ` | Code PIN Espace Commercial : ${res.user.pin}` : '';
    showAppToast(
      "Espace Commercial Activé",
      `${client.name} est activé comme Commercial / Parrain avec le code ${res.commercial.code_promo} (commission par article en FCFA)${pinTxt}. Vous pouvez lui envoyer sa carte QR Code sur WhatsApp !`,
      "success",
      7000
    );
  } else {
    showAppToast("Activation impossible", res.message || "Erreur lors de l'activation du compte commercial.", "error", 4500);
  }
}

function getLinkedCommercialForActiveClient() {
  if (!activeDetailClientId) return null;
  const client = (clientsList || []).find(c => c.id === activeDetailClientId);
  if (!client) return null;
  return (commerciauxList || []).find(cm =>
    (cm.client_id && cm.client_id === client.id) ||
    (client.commercial_id && cm.id === client.commercial_id)
  ) || null;
}

function openClientCommercialCardFromDetail() {
  const comm = getLinkedCommercialForActiveClient();
  if (comm) {
    openBusinessCardModal(comm.id);
    return;
  }
  const client = (clientsList || []).find(c => c.id === activeDetailClientId);
  if (client && client.code_promo) {
    openBusinessCardModal({
      name: client.name,
      phone: client.phone || '',
      profession: 'Client Parrain',
      code_promo: client.code_promo
    });
  }
}

function openClientCommercialPageFromDetail() {
  const comm = getLinkedCommercialForActiveClient();
  if (comm) {
    navigateTo('commercial-detail', { id: comm.id });
  }
}

let activeDetailSupplierId = null;

function openSupplierDetailPage(supplierId, pushHash = true) {
  const supplier = (suppliersList || []).find(it => it.id === supplierId);
  if (!supplier) {
    showAppToast("Fournisseur introuvable", "Impossible de charger la fiche de cette usine partenaire.", "warning");
    return;
  }

  activeDetailSupplierId = supplier.id;

  // Basculer sur la page dédiée Fournisseurs sans masquer la fiche détail
  switchTab('tab-suppliers', true);

  const supHeader = document.getElementById('suppliersListScreenHeader');
  if (supHeader) supHeader.style.display = 'none';
  const supListView = document.getElementById('viewPartnersSuppliers');
  if (supListView) supListView.style.display = 'none';

  const detailView = document.getElementById('viewPartnersSupplierDetail');
  if (detailView) detailView.style.display = 'flex';

  // Remplir l'en-tête & le tableau d'informations
  const setT = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  const specialty = supplier.category || 'Matériaux de construction';
  setT('pageSupplierDetailName', supplier.name);
  setT('pageSupplierDetailSpecialty', specialty);
  setT('pageSupplierDetailId', supplier.id);
  setT('pageSupplierDetailCity', supplier.city || 'Douala');
  setT('pageSupplierDetailPhone', supplier.phone || '—');
  setT('pageSupplierInfoFullName', supplier.name);
  setT('pageSupplierInfoSpecialty', specialty);
  setT('pageSupplierInfoId', supplier.id);
  setT('pageSupplierPhoneDisplay', supplier.phone || '—');
  setT('pageSupplierAddressDisplay', `${supplier.city || 'Douala'}${supplier.address ? ' — ' + supplier.address : ''}`);
  setT('pageSupplierNiuDisplay', supplier.contribuable || '—');

  const supPromo = supplier.code_promo || '';
  setT('pageSupplierPromoCodeDisplay', supPromo || '—');
  const btnCopySup = document.getElementById('btnCopySupplierPromo');
  if (btnCopySup) btnCopySup.style.display = supPromo ? 'inline-flex' : 'none';
  const btnSupCard = document.getElementById('btnPageSupplierCardShortcut');
  if (btnSupCard) btnSupCard.style.display = supPromo ? 'inline-flex' : 'none';

  // Articles fournis par ce fournisseur (relation N-N bidirectionnelle)
  const supplierProducts = getProductsLinkedToSupplier(supplier);
  setT('pageSupplierArticlesCounter', `${supplierProducts.length} article(s)`);
  setT('pageSupplierArticlesSummary', `${supplierProducts.length}`);

  const tbodyArticles = document.getElementById('tbodyPageSupplierArticles');
  if (tbodyArticles) {
    if (supplierProducts.length === 0) {
      tbodyArticles.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:15px; color:#64748b;">Aucun produit n\'est explicitement rattaché à ce fournisseur dans le catalogue.</td></tr>';
    } else {
      tbodyArticles.innerHTML = supplierProducts.map(p => `
        <tr class="clickable-detail-row" ondblclick="navigateTo('article-detail', { id: '${p.id}' })" title="Double-cliquer pour ouvrir la fiche de l'article">
          <td><strong style="color:#0284c7; font-family:monospace;">${p.code || p.id}</strong></td>
          <td>${renderProductLink(p, p.name, { showRef: false })}<br><small style="color:#64748b;">${p.matiere || p.type || 'Standard'} • ${p.epaisseur || ''}</small></td>
          <td><span class="badge" style="background:#f1f5f9; color:#334155;">${(p.unite_vente || 'ML').toUpperCase()}</span></td>
          <td style="text-align:right; font-weight:700; color:#1e3a8a;">${Number(p.prix_achat_ht || p.dernier_prix_achat || 0).toLocaleString()} FCFA</td>
          <td style="text-align:right; color:#0284c7; font-weight:700;">${Number(p.prix_vente_gros_ttc || (p.prix_vente_ht ? p.prix_vente_ht * 1.1 : 0)).toLocaleString()} FCFA</td>
          <td style="text-align:right; color:#059669; font-weight:700;">${Number(p.prix_vente_detail_ttc || p.prix_vente_ttc || 0).toLocaleString()} FCFA</td>
        </tr>
      `).join('');
    }
  }

  // Bons de commandes passés chez ce fournisseur
  const supplierOrders = (supplierOrdersList || []).filter(o => {
    return (o.supplier_id && o.supplier_id === supplier.id) ||
           (o.supplier_name && o.supplier_name.toLowerCase().includes(supplier.name.toLowerCase().split(' ')[0]));
  });

  setT('pageSupplierOrdersCountDisplay', `${supplierOrders.length}`);

  const totalOrdered = supplierOrders.reduce((sum, o) => sum + (Number(o.total_ttc) || Number(o.total_ht) || 0), 0);
  setT('pageSupplierTotalOrderedDisplay', `${Number(totalOrdered).toLocaleString()} FCFA`);

  // Parrainage & commissions du fournisseur
  const supRef = computeEntityReferralStats({
    code_promo: supPromo,
    supplier_id: supplier.id,
    commercial_id: supplier.commercial_id || null
  });
  setT('pageSupplierReferralSummary', supRef.dueComm > 0
    ? `${supRef.salesCount} vente(s) • ${Math.round(supRef.dueComm).toLocaleString()} F dû`
    : `${supRef.salesCount} vente(s)`);
  const supRefWrap = document.getElementById('pageSupplierReferralDueWrap');
  if (supRefWrap) supRefWrap.classList.toggle('has-due', supRef.dueComm > 0);
  renderEntityReferralSection('supplierReferralSectionMount', {
    code_promo: supPromo,
    name: supplier.name,
    phone: supplier.phone || '',
    profession: 'Fournisseur Partenaire',
    supplier_id: supplier.id,
    commercial_id: supplier.commercial_id || null
  });

  const tbodyOrders = document.getElementById('tbodyPageSupplierOrders');
  if (tbodyOrders) {
    if (supplierOrders.length === 0) {
      tbodyOrders.innerHTML = '<tr><td colspan="6" style="text-align:center; padding:15px; color:#64748b;">Aucun bon de commande usine émis pour ce fournisseur.</td></tr>';
    } else {
      tbodyOrders.innerHTML = supplierOrders.map(o => `
        <tr>
          <td><strong style="color:#1e3a8a;">${o.order_number || o.id}</strong></td>
          <td>${o.date ? new Date(o.date).toLocaleDateString('fr-FR') : '-'}</td>
          <td><small>${(o.items || o.articles || []).map(it => renderProductLink(it, it.name)).join(', ') || 'Articles de toiture'}</small></td>
          <td style="text-align:right; font-weight:700;">${Number(o.total_ttc || o.total_ht || 0).toLocaleString()} FCFA</td>
          <td style="text-align:center;"><span class="status-pill ${o.status === 'RECUS' ? 'green' : 'amber'}">${o.status || 'EN ATTENTE'}</span></td>
          <td style="text-align:center;">
            <button class="btn btn-sm btn-outline-secondary" style="padding:2px 6px; font-size:11px;" onclick="viewPrintOrder('${o.id}')" title="Voir Bon de Commande">
              <i class="fa-solid fa-file-invoice"></i>
            </button>
          </td>
        </tr>
      `).join('');
    }
  }

  if (pushHash) {
    pushAppPath(`/fournisseur/${encodeURIComponent(supplier.id)}`);
  }
}

function editActiveSupplierFromDetail() {
  if (activeDetailSupplierId && typeof editSupplierQuick === 'function') {
    editSupplierQuick(activeDetailSupplierId);
  }
}

function openSupplierCommercialCardFromDetail() {
  const sup = (suppliersList || []).find(s => s.id === activeDetailSupplierId);
  if (!sup || !sup.code_promo) return;
  openBusinessCardModal({
    name: sup.name,
    phone: sup.phone || '',
    profession: sup.category || 'Fournisseur Partenaire',
    code_promo: sup.code_promo
  });
}

function openOrderForSupplierFromDetail() {
  navigateTo('commandes');
  if (activeDetailSupplierId) {
    setTimeout(() => {
      const sel = document.getElementById('orderSupplierSelect');
      if (sel) sel.value = activeDetailSupplierId;
    }, 150);
  }
}

/* ==========================================================================
   RACCOURCIS ACTIONS RAPIDES DE CAISSE DU JOUR
   ========================================================================== */
function openQuickSaleFromCash() {
  navigateTo('ventes');
  setTimeout(() => {
    const searchInput = document.getElementById('posSearchInput');
    if (searchInput) {
      searchInput.focus();
      searchInput.select();
    }
  }, 120);
}

function openCreditPaymentFromCash() {
  navigateTo('credits');
}

function openPayCommissionModal(commId) {
  const c = commerciauxList.find(it => it.id === commId);
  if (!c) return;

  document.getElementById('payCommTargetId').value = c.id;
  document.getElementById('payCommTargetName').innerText = `${c.name} (${c.code_promo})`;
  document.getElementById('payCommTargetDue').innerText = Number(c.commissions_dues_fcfa || 0).toLocaleString() + " FCFA";
  document.getElementById('payCommAmountInput').value = c.commissions_dues_fcfa || 0;
  document.getElementById('payCommRefInput').value = `RECU-COMM-${c.code_promo}-${Date.now().toString().slice(-4)}`;
  document.getElementById('payCommNotesInput').value = `Règlement commission apporteur ${c.name}`;

  document.getElementById('modalPayCommission').style.display = 'flex';
}

function closePayCommissionModal() {
  const modal = document.getElementById('modalPayCommission');
  if (modal) modal.style.display = 'none';
}

async function submitPayCommission() {
  const id = document.getElementById('payCommTargetId').value;
  const montant = parseFloat(document.getElementById('payCommAmountInput').value) || 0;
  const mode = document.getElementById('payCommModeSelect').value;
  const ref = document.getElementById('payCommRefInput').value.trim();
  const notes = document.getElementById('payCommNotesInput').value.trim();

  if (montant <= 0) {
    showAppToast("Montant invalide", "Veuillez saisir un montant valide.", "warning");
    return;
  }

  const payload = {
    montant: montant,
    mode_reglement: mode,
    reference_piece: ref,
    notes: notes
  };

  const res = await api(`/api/commerciaux/${id}/pay-commission`, 'POST', payload);
  if (res.success) {
    closePayCommissionModal();
    showAppToast("Commission Payée", res.message, "success", 5000);
    await Promise.all([loadCommerciaux(), loadAccounting(), loadClients(), loadClientCredits()]);
    if (activeDetailCommercialId) {
      openCommercialDetailPage(activeDetailCommercialId, false);
    }
  } else {
    showAppToast("Paiement impossible", res.message || "Impossible de régler cette commission.", "error", 4500);
  }
}

/* ==========================================================================
   MODULE 3 : CRÉDITS CLIENTS & PLANS ÉPARGNE MENSUALITÉS
   ========================================================================== */
let clientCreditsList = [];
let clientLayawaysList = [];

async function loadClientCredits() {
  try {
    const res = await api('/api/client-credits');
    if (res.success) {
      clientCreditsList = res.credits || [];
      clientLayawaysList = res.layaways || [];
      renderCreditsTable();
      renderLayawaysTable();

      const credPending = clientCreditsList.filter(c => c.statut !== 'SOLDE').length;
      const layPending = clientLayawaysList.filter(l => l.statut !== 'SOLDE').length;

      const badgeC = document.getElementById('badgePartnersCreditsCount');
      if (badgeC) badgeC.innerText = credPending;

      const badgeL = document.getElementById('badgePartnersLayawaysCount');
      if (badgeL) badgeL.innerText = layPending;
    }
  } catch (err) {
    console.error("loadClientCredits error:", err);
  }
}

function switchPartnersSubtab(subtab, pushUrl = true) {
  if (subtab === 'suppliers') {
    switchTab('tab-suppliers');
    return;
  }

  // Réafficher l'en-tête et les sous-onglets génériques (Clients / Crédits / Mensualités)
  const listHeader = document.getElementById('partnersListScreenHeader');
  const subtabsBar = document.getElementById('partnersSubtabsBar');
  if (listHeader) listHeader.style.display = 'flex';
  if (subtabsBar) subtabsBar.style.display = 'flex';

  const views = [
    'viewPartnersClients',
    'viewPartnersCredits',
    'viewPartnersLayaways',
    'viewPartnersClientDetail'
  ];
  const btns = ['btnSubtabClients', 'btnSubtabCredits', 'btnSubtabLayaways'];

  views.forEach(v => {
    const el = document.getElementById(v);
    if (el) el.style.display = 'none';
  });

  btns.forEach(b => {
    const el = document.getElementById(b);
    if (el) {
      el.classList.remove('btn-primary');
      el.classList.add('btn-outline-primary');
    }
  });

  if (subtab === 'clients') {
    document.getElementById('viewPartnersClients').style.display = 'block';
    document.getElementById('btnSubtabClients').classList.replace('btn-outline-primary', 'btn-primary');
    if (pushUrl) pushAppPath('/clients');
  } else if (subtab === 'credits') {
    document.getElementById('viewPartnersCredits').style.display = 'block';
    document.getElementById('btnSubtabCredits').classList.replace('btn-outline-primary', 'btn-primary');
    renderCreditsTable();
    if (pushUrl) pushAppPath('/credits');
  } else if (subtab === 'layaways') {
    document.getElementById('viewPartnersLayaways').style.display = 'block';
    document.getElementById('btnSubtabLayaways').classList.replace('btn-outline-primary', 'btn-primary');
    renderLayawaysTable();
    if (pushUrl) pushAppPath('/mensualites');
  } else if (subtab === 'suppliers') {
    document.getElementById('viewPartnersSuppliers').style.display = 'block';
    document.getElementById('btnSubtabSuppliers').classList.replace('btn-outline-primary', 'btn-primary');
  }
}

function renderCreditsTable() {
  const tbody = document.getElementById('tbodyCreditsList');
  if (!tbody) return;

  const search = (document.getElementById('searchCreditsInput')?.value || '').toLowerCase();
  const filtered = clientCreditsList.filter(c => 
    (c.invoice_number && c.invoice_number.toLowerCase().includes(search)) ||
    (c.client_name && c.client_name.toLowerCase().includes(search)) ||
    (c.client_phone && c.client_phone.toLowerCase().includes(search))
  );

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:20px; color:#64748b;">Aucune vente à crédit enregistrée.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(c => {
    const isSolde = (c.statut === 'SOLDE');
    const cliRec = findClientRecord(c.client_id, c.client_name);
    const dblAttr = (c.sale_id || c.invoice_number)
      ? `class="clickable-detail-row" ondblclick="navigateTo('sale-detail', { id: '${c.sale_id || c.invoice_number}' })" title="Double-cliquer pour ouvrir la fiche complète de la vente"`
      : (cliRec ? `class="clickable-detail-row" ondblclick="navigateTo('client-detail', { id: '${cliRec.id}' })" title="Double-cliquer pour ouvrir la fiche client"` : '');
    return `
      <tr ${dblAttr}>
        <td>${c.invoice_number ? renderSaleLink(c.sale_id || c.invoice_number, c.invoice_number) : '-'}</td>
        <td>${c.date_vente ? new Date(c.date_vente).toLocaleDateString('fr-FR') : '-'}</td>
        <td>
          ${renderClientLink(c.client_id, c.client_name)}
          ${c.client_phone ? `<div style="font-size:11px; color:#64748b;">${c.client_phone}</div>` : ''}
        </td>
        <td style="text-align:right;"><strong>${Number(c.total_ttc || 0).toLocaleString()} F</strong></td>
        <td style="text-align:right; color:#059669;">${Number((c.montant_avance || 0) + (c.montant_solde || 0)).toLocaleString()} F</td>
        <td style="text-align:right; font-weight:800; color:${isSolde ? '#15803d' : '#dc2626'};">
          ${Number(c.solde_restant_du || 0).toLocaleString()} F
        </td>
        <td>${c.date_echeance || '-'}</td>
        <td style="text-align:center;">
          <span class="status-pill ${isSolde ? 'green' : 'red'}">
            ${isSolde ? '✓ Soldé' : '⏳ En cours'}
          </span>
        </td>
        <td style="text-align:center;">
          ${!isSolde ? `
            <button class="btn btn-sm btn-success" style="padding:2px 8px; font-size:11px;" onclick="openCreditPaymentModal('${c.id}')" title="Encaisser un versement sur ce crédit">
              <i class="fa-solid fa-money-bill-wave"></i> Encaisser
            </button>
          ` : `
            <span style="font-size:11px; color:#15803d; font-weight:700;">Terminé</span>
          `}
        </td>
      </tr>
    `;
  }).join('');
}

function renderLayawaysTable() {
  const tbody = document.getElementById('tbodyLayawaysList');
  if (!tbody) return;

  const search = (document.getElementById('searchLayawaysInput')?.value || '').toLowerCase();
  const filtered = clientLayawaysList.filter(l => 
    (l.order_number && l.order_number.toLowerCase().includes(search)) ||
    (l.client_name && l.client_name.toLowerCase().includes(search)) ||
    (l.client_phone && l.client_phone.toLowerCase().includes(search))
  );

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:20px; color:#64748b;">Aucun plan épargne mensualités en cours.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(l => {
    const isSolde = (l.statut === 'SOLDE' || l.solde_restant_du === 0);
    const cliRec = findClientRecord(l.client_id, l.client_name);
    const dblAttr = cliRec ? `class="clickable-detail-row" ondblclick="navigateTo('client-detail', { id: '${cliRec.id}' })" title="Double-cliquer pour ouvrir la fiche client"` : '';
    return `
      <tr ${dblAttr}>
        <td><strong>${l.order_number}</strong></td>
        <td>${l.date_commande ? new Date(l.date_commande).toLocaleDateString('fr-FR') : '-'}</td>
        <td>
          ${renderClientLink(l.client_id, l.client_name)}
          ${l.client_phone ? `<div style="font-size:11px; color:#64748b;">${l.client_phone}</div>` : ''}
        </td>
        <td style="text-align:right;"><strong>${Number(l.total_ttc || 0).toLocaleString()} F</strong></td>
        <td style="text-align:right; font-weight:700; color:#059669;">${Number(l.total_verse || 0).toLocaleString()} F</td>
        <td style="text-align:right; font-weight:800; color:${isSolde ? '#15803d' : '#ea580c'};">
          ${Number(l.solde_restant_du || 0).toLocaleString()} F
        </td>
        <td style="text-align:center;">
          <span class="badge" style="background:#f1f5f9; color:#1e293b;">${(l.versements || []).length} tranche(s)</span>
        </td>
        <td style="text-align:center;">
          <span class="status-pill ${isSolde ? 'green' : 'orange'}">
            ${isSolde ? '✓ Soldé (Prêt à livrer)' : '⏳ Épargne en cours'}
          </span>
        </td>
        <td style="text-align:center; white-space:nowrap;">
          ${!isSolde ? `
            <button class="btn btn-sm btn-success" style="padding:2px 8px; font-size:11px; margin-right:4px;" onclick="openCreditPaymentModal('${l.id}')" title="Encaisser une mensualité">
              <i class="fa-solid fa-plus-circle"></i> Mensualité
            </button>
          ` : `
            <span style="font-size:11px; color:#15803d; font-weight:700;">Prêt</span>
          `}
          <button class="btn btn-sm btn-outline-secondary" style="padding:2px 6px; font-size:11px;" onclick="viewPrintReceipt('order_deposit', '${l.order_id}')" title="Imprimer l'état des versements">
            <i class="fa-solid fa-print"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function openCreditPaymentModal(targetId) {
  let name = "";
  let refDoc = "";
  let due = 0;

  const cred = clientCreditsList.find(c => c.id === targetId);
  if (cred) {
    name = cred.client_name;
    refDoc = `Crédit Facture ${cred.invoice_number}`;
    due = cred.solde_restant_du || 0;
  } else {
    const lay = clientLayawaysList.find(l => l.id === targetId);
    if (lay) {
      name = lay.client_name;
      refDoc = `Plan Épargne ${lay.order_number}`;
      due = lay.solde_restant_du || 0;
    }
  }

  document.getElementById('payCreditTargetId').value = targetId;
  document.getElementById('payCreditClientName').innerText = name;
  document.getElementById('payCreditDocRef').innerText = refDoc;
  document.getElementById('payCreditDueAmount').innerText = Number(due).toLocaleString() + " FCFA";
  document.getElementById('payCreditAmountInput').value = due;
  document.getElementById('payCreditRefInput').value = '';
  document.getElementById('payCreditMotifInput').value = `Règlement ${refDoc}`;

  document.getElementById('modalCreditPayment').style.display = 'flex';
}

function closeCreditPaymentModal() {
  const modal = document.getElementById('modalCreditPayment');
  if (modal) modal.style.display = 'none';
}

async function submitCreditPayment() {
  const id = document.getElementById('payCreditTargetId').value;
  const montant = parseFloat(document.getElementById('payCreditAmountInput').value) || 0;
  const mode = document.getElementById('payCreditModeSelect').value;
  const ref = document.getElementById('payCreditRefInput').value.trim();
  const motif = document.getElementById('payCreditMotifInput').value.trim();

  if (montant <= 0) {
    showAppToast("Montant invalide", "Veuillez saisir un montant supérieur à zéro.", "warning");
    return;
  }

  const payload = {
    montant: montant,
    mode_reglement: mode,
    reference_piece: ref,
    motif: motif
  };

  const res = await api(`/api/client-credits/${id}/payment`, 'POST', payload);
  if (res.success) {
    closeCreditPaymentModal();
    showAppToast("Versement Enregistré", res.message, "success", 4000);
    await loadClientCredits();
    await loadDailyCash();
    await loadClients();
  } else {
    showAppToast("Paiement impossible", res.message || "Impossible d'enregistrer ce versement.", "error", 4500);
  }
}

/* Guides Pédagogiques enrichis */
if (typeof FEATURE_GUIDES !== 'undefined') {
  FEATURE_GUIDES['commerciaux'] = {
    title: "Commerciaux, Apporteurs & Clients Parrains",
    icon: "fa-user-tie",
    summary: "Codes promo automatiques, commissions négociées en FCFA par article/unité (pendant ou après la vente) et règlements.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Fonctionnement adapté au marché camerounais (sans pourcentage fixe) :</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-handshake"></i> 1. Code Promo pour Commerciaux & Tous les Clients</h4>
      <p>Chaque artisan prescripteur (charpentier, carreleur, architecte) dispose de son code promo (ex: <code>TCHOUA-TOLE</code>), et <strong>chaque client nominatif</strong> reçoit aussi automatiquement un code promo personnel (<code>PAR-...</code>) lui permettant de parrainer des ventes comme commercial.</p>
      
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-cash-register"></i> 2. Commission Négociée par Article (FCFA / Unité)</h4>
      <p>Lorsqu'un code promo est renseigné dans le panier (<em>Options → Code promo</em>), une case <strong>Comm./u (F)</strong> s'affiche sur chaque ligne d'article pour saisir le montant négocié par unité (ex: <code>200 F / carton</code>). Le montant reste discret en caisse et est automatiquement crédité au compte du commercial.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-clock-rotate-left"></i> 3. Ajout ou Ajustement Après la Vente</h4>
      <p>Même si le client est déjà parti avec son reçu, ouvrez la <strong>Fiche Vente</strong> (depuis Caisse ou Historique Ventes) pour attribuer un code commercial/parrain et saisir ses commissions par article sur toute la commande.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-scale-balanced"></i> 4. Compte Individuel, Carte QR & Règlements</h4>
      <p>Chaque apporteur possède sa fiche dédiée (ventes apportées, commissions générées, versées et dues) et sa carte de visite QR. Chaque paiement de commission génère automatiquement une écriture en <strong>Charge d'Exploitation (Commissions Apporteurs)</strong> dans la comptabilité.</p>
    `
  };

  FEATURE_GUIDES['orders'] = {
    title: "Commandes Fournisseurs, Transport & Livraisons",
    icon: "fa-truck-moving",
    summary: "Approvisionnement complet chez les usines (sans subdivision), frais de transport, réception PUMP et livraison.",
    content: `
      <div style="margin-bottom:12px; background:#f8fafc; border-left:4px solid #1e3a8a; padding:10px 14px; border-radius:4px;">
        <strong>Gestion de la Chaîne d'Approvisionnement :</strong>
      </div>
      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-truck-fast"></i> 1. Dispatch Immédiat Après Vente (Sans Subdivision)</h4>
      <p>Lorsqu'une vente porte sur un article en stock insuffisant, l'écran suivant propose directement de commander la quantité complète chez le fournisseur choisi (en indiquant le prix d'achat, l'avance fournisseur et les <strong>frais de transport</strong>).</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-box-open"></i> 2. Réception Magasin, PUMP & Livraison Client</h4>
      <p>À réception du lot, cliquez sur <strong>[ Réceptionner ]</strong> pour intégrer le stock et mettre à jour le PUMP, puis prévenez le client sur WhatsApp et marquez la commande livrée une fois récupérée.</p>

      <h4 style="font-size:14px; color:#1e3a8a; margin:12px 0 6px;"><i class="fa-solid fa-pen-to-square"></i> 3. Modification Direction</h4>
      <p>Les Directeurs et rôles supérieurs peuvent modifier les quantités, prix d'achat, frais de transport ou montants versés d'une commande fournisseur à tout moment.</p>
    `
  };
}

/* ==========================================================================
   CARTE DE VISITE DIGITALE RECTO-VERSO & QR CODE POUR LES COMMERCIAUX
   ========================================================================== */
let currentCardCommercial = null;

function openCurrentUserBusinessCard() {
  const popover = document.getElementById('profileDropdownPopover');
  if (popover) popover.style.display = 'none';

  if (!currentUser) return;
  let comm = null;
  if (currentUser.commercial_id && commerciauxList) {
    comm = commerciauxList.find(c => c.id === currentUser.commercial_id);
  }
  if (!comm && currentUser.code_promo && commerciauxList) {
    comm = commerciauxList.find(c => c.code_promo === currentUser.code_promo);
  }
  if (!comm) {
    comm = {
      name: currentUser.name,
      phone: currentUser.phone || '+237 671 22 33 44',
      profession: currentUser.roleLabel || 'Commercial Partenaire BTP',
      code_promo: currentUser.code_promo || 'GRUND-PROMO'
    };
  }
  openBusinessCardModal(comm);
}

function openBusinessCardModal(commOrId) {
  let comm = typeof commOrId === 'string' ? (commerciauxList || []).find(c => c.id === commOrId) : commOrId;
  if (!comm) {
    showAppToast("Introuvable", "Commercial introuvable.", "warning");
    return;
  }
  currentCardCommercial = comm;

  // Remplir les textes Recto
  const modalTitle = document.getElementById('cardModalTitle');
  if (modalTitle) modalTitle.innerText = `Carte Commerciale : ${comm.name}`;

  const elName = document.getElementById('cardCommercialName');
  if (elName) elName.innerText = comm.name || 'Commercial Partenaire';

  const elProf = document.getElementById('cardCommercialProfession');
  if (elProf) elProf.innerText = comm.profession || 'Partenaire Commercial BTP';

  const elPhone = document.getElementById('cardCommercialPhone');
  if (elPhone) elPhone.innerText = comm.phone || '+237 671 22 33 44';

  // Remplir les textes Verso
  const elCode = document.getElementById('cardPromoCode');
  if (elCode) elCode.innerText = comm.code_promo || 'CODE-PROMO';

  // Génération du QR Code officiel scannable
  const compName = getCompanyDisplayName();
  const compPhone = (companySettings && companySettings.phone) ? companySettings.phone.split('/')[0].trim() : '+237 699 00 11 22';
  const compAddr = (companySettings && (companySettings.physical_site || companySettings.address)) || 'Douala, Cameroun';
  const elCardAddr = document.getElementById('cardShowroomAddress');
  if (elCardAddr) elCardAddr.innerText = compAddr;
  const elCardPhone = document.getElementById('cardShowroomPhone');
  if (elCardPhone) elCardPhone.innerText = compPhone;
  const elCardWa = document.getElementById('cardShowroomWhatsapp');
  if (elCardWa) elCardWa.innerText = compPhone;
  const qrData = `${compName.toUpperCase()}-COMMERCIAL\nNom: ${comm.name}\nTel: ${comm.phone || ''}\nCode Promo: ${comm.code_promo}\nAvantage client en boutique ${compName} (${compPhone})`;
  const qrImg = document.getElementById('cardQrImage');
  if (qrImg) {
    qrImg.crossOrigin = "anonymous";
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(qrData)}&margin=4`;
    qrImg.onerror = () => {
      // Fallback si l'image distante échoue
      qrImg.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect width="200" height="200" fill="%23f8fafc"/><text x="100" y="95" font-family="sans-serif" font-size="11" font-weight="bold" fill="%230f172a" text-anchor="middle">' + encodeURIComponent(compName) + '</text><text x="100" y="115" font-family="monospace" font-size="14" font-weight="bold" fill="%230284c7" text-anchor="middle">' + encodeURIComponent(comm.code_promo) + '</text></svg>';
    };
  }

  const modal = document.getElementById('modalBusinessCard');
  if (modal) modal.style.display = 'flex';
}

function closeBusinessCardModal() {
  const modal = document.getElementById('modalBusinessCard');
  if (modal) modal.style.display = 'none';
}

function shareBusinessCardWhatsApp() {
  if (!currentCardCommercial) return;
  const comm = currentCardCommercial;
  const compName = getCompanyDisplayName();
  const compPhone = (companySettings && companySettings.phone) ? companySettings.phone.split('/')[0].trim() : '+237 699 00 11 22';
  const msg = `*${compName.toUpperCase()} - CARRELAGE GRAND FORMAT & TÔLES BAC ALU*\n\n` +
    `Bonjour ! Voici mes coordonnées et mon code parrainage exclusif :\n` +
    `👤 *${comm.name}* (${comm.profession || 'Partenaire Commercial BTP'})\n` +
    `📞 Contact direct : ${comm.phone || ''}\n\n` +
    `🎁 *VOTRE REMISE PRIVILÈGE EN BOUTIQUE* :\n` +
    `Indiquez mon code promo : *${comm.code_promo}* lors de votre commande chez ${compName} pour bénéficier de réductions immédiates sur les tôles et carrelages !\n\n` +
    `📍 Showroom & Dépôts : ${(companySettings && companySettings.address) || 'Ndokoti & Bonabéri, Douala'}\n` +
    `📲 Caisses & Commandes : ${compPhone}`;

  const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
  window.open(waUrl, '_blank');
}

function printBusinessCard() {
  window.print();
}

function downloadBusinessCardPNG() {
  if (!currentCardCommercial) return;
  const comm = currentCardCommercial;
  const canvas = document.getElementById('canvasBusinessCardExport');
  if (!canvas) return;

  // Résolution HD : 1200 x 540 pixels (Recto à gauche, Verso à droite)
  canvas.width = 1200;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');

  // Fond d'ensemble
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Fonction utilitaire pour rectangle arrondi
  function roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  // --- RECTO (Gauche : x=40, y=40, w=540, h=440) ---
  const rx = 40, ry = 40, rw = 540, rh = 440;
  roundRect(ctx, rx, ry, rw, rh, 24);
  const gradRecto = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
  gradRecto.addColorStop(0, '#0b1329');
  gradRecto.addColorStop(0.5, '#172554');
  gradRecto.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = gradRecto;
  ctx.fill();
  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Bandeau doré bas recto
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(rx + 25, ry + rh - 16, rw - 50, 5);

  // En-tête Recto
  const compName = getCompanyDisplayName();
  const compPhone = (companySettings && companySettings.phone) ? companySettings.phone : '+237 699 00 11 22 / 677 33 44 55';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 24px sans-serif';
  ctx.fillText(compName.toUpperCase(), rx + 35, ry + 55);

  ctx.fillStyle = '#93c5fd';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText(((companySettings && companySettings.slogan) || 'CARRELAGE GRAND FORMAT & TÔLES BAC ALU • DOUALA').toUpperCase().slice(0, 56), rx + 35, ry + 82);

  // Badge Partenaire Recto
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('PARTENAIRE AGRÉÉ', rx + rw - 35, ry + 55);

  // Corps Recto
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px sans-serif';
  ctx.fillText(comm.name || 'Commercial Partenaire', rx + 35, ry + 185);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(comm.profession || 'Partenaire Commercial BTP', rx + 35, ry + 225);

  // Pied Recto
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('📞 Tél Direct : ' + (comm.phone || '+237 671 22 33 44'), rx + 35, ry + 320);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '14px sans-serif';
  ctx.fillText('📍 Showroom & Dépôts : Ndokoti & Bonabéri, Douala', rx + 35, ry + 355);
  ctx.fillText('🏢 Standard Ventes : +237 699 00 11 22 / 677 33 44 55', rx + 35, ry + 385);

  // --- VERSO (Droite : x=620, y=40, w=540, h=440) ---
  const vx = 620, vy = 40, vw = 540, vh = 440;
  roundRect(ctx, vx, vy, vw, vh, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.stroke();

  // En-tête Verso
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1e3a8a';
  ctx.font = '900 20px sans-serif';
  ctx.fillText('REMISE SPÉCIALE CHANTIER & PROMOTION', vx + vw / 2, vy + 48);

  ctx.fillStyle = '#64748b';
  ctx.font = '12px sans-serif';
  ctx.fillText(`Présentez ce code ou scannez le QR en caisse ${compName}`, vx + vw / 2, vy + 72);

  // Boîte Code Promo
  ctx.fillStyle = '#fef3c7';
  roundRect(ctx, vx + 35, vy + 105, 260, 95, 14);
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('VOTRE CODE PROMO EXCLUSIF', vx + 165, vy + 135);

  ctx.fillStyle = '#b45309';
  ctx.font = '900 24px monospace';
  ctx.fillText(comm.code_promo || 'CODE-PROMO', vx + 165, vy + 172);

  // Textes avantages Verso
  ctx.textAlign = 'left';
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('✔ Remise immédiate sur Tôles Bac Alu', vx + 35, vy + 240);
  ctx.fillText('✔ Remise immédiate sur Carrelages & Faïences', vx + 35, vy + 270);
  ctx.fillText('✔ Attribution directe sur devis et commandes', vx + 35, vy + 300);
  ctx.fillText('✔ Garantie 1er Choix & Livraison chantier', vx + 35, vy + 330);

  // Dessin du QR Code
  const qrImg = document.getElementById('cardQrImage');
  if (qrImg && qrImg.complete && qrImg.naturalWidth > 0) {
    try {
      ctx.drawImage(qrImg, vx + 325, vy + 110, 180, 180);
    } catch (err) {
      drawFallbackQr(ctx, vx + 325, vy + 110, 180, 180);
    }
  } else {
    drawFallbackQr(ctx, vx + 325, vy + 110, 180, 180);
  }

  function drawFallbackQr(ctx, qx, qy, qw, qh) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(qx, qy, qw, qh);
    ctx.strokeStyle = '#cbd5e1';
    ctx.strokeRect(qx, qy, qw, qh);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SCANNEZ ICI', qx + qw / 2, qy + qh / 2);
  }

  // Pied Verso
  ctx.textAlign = 'center';
  ctx.fillStyle = '#059669';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('📲 WhatsApp Caisse : +237 699 00 11 22 | Matériaux Certifiés Cameroun', vx + vw / 2, vy + 400);

  // Téléchargement automatique de l'image PNG
  try {
    const link = document.createElement('a');
    const safeCompanySlug = compName.replace(/[^a-zA-Z0-9_-]/g, '-');
    link.download = `Carte-Visite-${safeCompanySlug}-${(comm.code_promo || 'COMMERCIAL').replace(/[^a-zA-Z0-9_-]/g, '')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showAppToast("Carte Téléchargée", "La carte de visite PNG haute résolution a été enregistrée.", "success", 4000);
  } catch (err) {
    showAppToast("Aperçu prêt", "Vous pouvez faire un clic-droit sur l'aperçu de la carte pour enregistrer l'image.", "info", 4500);
  }
}



/* ==========================================================================
   COMPLÉMENT CRUD COMPLET : PRODUITS, CLIENTS, FOURNISSEURS & DEVIS
   ========================================================================== */
async function deleteProduct(productId, productName) {
  const ok = await confirmCriticalDeleteWithDependencies('product', productId, {
    title: "Supprimer l'article",
    fallbackMessage: `Voulez-vous vraiment supprimer l'article « ${productName} » du catalogue ?`,
    confirmText: 'Supprimer définitivement',
    icon: 'fa-trash',
    onArchiveInstead: async () => {
      if (typeof toggleArchiveProduct === 'function') {
        await toggleArchiveProduct(productId, true, productName);
      }
    }
  });
  if (!ok) return;
  const res = await api(`/api/products/${productId}`, 'DELETE');
  if (res.success) {
    await Promise.all([loadPosCatalog(), loadStockInventory()]);
    showAppToast("Article Supprimé", res.message, "success", 3500);
  } else {
    showAppToast("Suppression refusée", res.message || "Erreur lors de la suppression.", "error", 5000);
  }
}

async function editClientQuick(clientId) {
  const c = (clientsList || []).find(it => it.id === clientId);
  if (!c) return;
  const form = await openAppFormDialog({
    title: 'Modifier la fiche client',
    message: `Fiche existante (${c.id}) — Mettez à jour les coordonnées du client « ${c.name || ''} ».`,
    confirmText: 'Enregistrer',
    icon: 'fa-user-pen',
    fields: [
      { name: 'name', label: 'Nom complet du client', required: true, value: c.name || '', placeholder: 'Ex: M. Jean Dupont' },
      { name: 'phone', label: 'Téléphone / WhatsApp', value: c.phone || '', placeholder: 'Ex: +237 6...' },
      { name: 'email', label: 'Adresse E-mail (Optionnel)', type: 'email', value: c.email || '', placeholder: 'Ex: client@exemple.com' },
      { name: 'city', label: 'Ville', value: c.city || 'Douala', placeholder: 'Ex: Douala' },
      { name: 'address', label: 'Adresse / Quartier', value: c.address || '', placeholder: 'Ex: Akwa, Bonapriso...' }
    ]
  });
  if (!form) return;

  const res = await apiWithDuplicateConfirm(`/api/clients/${clientId}`, 'PUT', {
    name: form.name.trim(),
    phone: form.phone.trim(),
    email: (form.email || '').trim().toLowerCase(),
    city: form.city.trim(),
    address: form.address.trim()
  }, `la fiche client « ${form.name.trim()} »`);
  if (res.cancelled) return;
  if (res.success) {
    await loadClients();
    showAppToast("Client Mis à Jour", res.message, "success", 3500);
  } else {
    showAppToast("Erreur", res.message || "Impossible de modifier ce client.", "error");
  }
}

async function deleteClient(clientId, clientName) {
  const ok = await confirmCriticalDeleteWithDependencies('client', clientId, {
    title: 'Supprimer le client',
    fallbackMessage: `Voulez-vous vraiment supprimer le client « ${clientName} » ?`,
    confirmText: 'Supprimer le client',
    icon: 'fa-user-xmark'
  });
  if (!ok) return;
  const res = await api(`/api/clients/${clientId}`, 'DELETE');
  if (res.success) {
    await Promise.all([loadClients(), loadClientCredits()]);
    showAppToast("Client Supprimé", res.message, "success", 3500);
  } else {
    showAppToast("Suppression refusée", res.message || "Impossible de supprimer ce client.", "error", 4500);
  }
}

async function editSupplierQuick(supplierId) {
  const s = (suppliersList || []).find(it => it.id === supplierId);
  if (!s) return;
  const form = await openAppFormDialog({
    title: 'Modifier le fournisseur',
    message: `Fiche existante (${s.id}) — Mettez à jour les informations du fournisseur « ${s.name || ''} ».`,
    confirmText: 'Enregistrer',
    icon: 'fa-industry',
    fields: [
      { name: 'name', label: 'Nom du fournisseur / usine', required: true, value: s.name || '', placeholder: 'Ex: King Steel Cameroun' },
      { name: 'phone', label: 'Téléphone', value: s.phone || '', placeholder: 'Ex: +237 6...' },
      { name: 'city', label: 'Ville', value: s.city || 'Douala', placeholder: 'Ex: Douala' },
      { name: 'category', label: 'Spécialité / Catégorie', value: s.category || 'Matériaux de construction', placeholder: 'Ex: Tôles, Carrelages...' }
    ]
  });
  if (!form) return;

  const res = await apiWithDuplicateConfirm(`/api/suppliers/${supplierId}`, 'PUT', {
    name: form.name.trim(),
    phone: form.phone.trim(),
    city: form.city.trim(),
    category: form.category.trim()
  }, `la fiche fournisseur « ${form.name.trim()} »`);
  if (res.cancelled) return;
  if (res.success) {
    await loadSuppliers();
    showAppToast("Fournisseur Mis à Jour", res.message, "success", 3500);
  } else {
    showAppToast("Erreur", res.message || "Impossible de modifier ce fournisseur.", "error");
  }
}

async function deleteSupplier(supplierId, supplierName) {
  const ok = await confirmCriticalDeleteWithDependencies('supplier', supplierId, {
    title: 'Supprimer le fournisseur',
    fallbackMessage: `Voulez-vous vraiment supprimer le fournisseur « ${supplierName} » ?`,
    confirmText: 'Supprimer le fournisseur',
    icon: 'fa-trash'
  });
  if (!ok) return;
  const res = await api(`/api/suppliers/${supplierId}`, 'DELETE');
  if (res.success) {
    await Promise.all([loadSuppliers(), loadStockInventory()]);
    showAppToast("Fournisseur Supprimé", res.message, "success", 3500);
  } else {
    showAppToast("Suppression refusée", res.message || "Impossible de supprimer ce fournisseur.", "error", 4500);
  }
}

async function deleteQuote(quoteId, quoteNumber) {
  const ok = await openAppConfirmDialog({
    title: 'Supprimer le devis',
    message: `Voulez-vous vraiment supprimer le devis ${quoteNumber} ?`,
    confirmText: 'Supprimer',
    variant: 'danger',
    icon: 'fa-file-excel'
  });
  if (!ok) return;
  const res = await api(`/api/quotes/${quoteId}`, 'DELETE');
  if (res.success) {
    await loadQuotes();
    showAppToast("Devis Supprimé", res.message, "success", 3500);
  } else {
    showAppToast("Suppression refusée", res.message || "Impossible de supprimer ce devis.", "error");
  }
}

/* ==========================================================================
   MODULE WHATSAPP & CAMPAGNES COMMERCIALES (CATALOGUE, MODÈLES, PUB / MAIL)
   ========================================================================== */
const waSelectedProductIds = new Set();
const waCampaignSentKeys = new Set();
const waCampaignSelectedKeys = new Set();
let waCampaignAudienceLastKey = null;
let waCampaignMessageInitialized = false;
let waBatchQueue = [];
let waBatchQueueIndex = 0;

const DEFAULT_WA_CONFIG_CLIENT = {
  catalog_intro: "Bonjour {CLIENT} 👋,\nVoici notre sélection disponible chez *{ENTREPRISE}* ({SITE}) :",
  catalog_footer: "💬 Répondez-nous directement ici pour négocier votre commande ou recevoir un devis !\n— *{ENTREPRISE}* • {TELEPHONE}",
  campaign_subject: "🔥 Offre Spéciale Matériaux de Construction — {ENTREPRISE}",
  campaign_body: "Bonjour {CLIENT} 👋,\n\n🔥 NOUVEL ARRIVAGE & PROMOTION chez *{ENTREPRISE}* ({SITE}) !\nProfitez de nos meilleurs tarifs sur nos Carreaux (Camerounais, Italiens, Chinois), Tôles Bac Alu et Accessoires de toiture.\n\n📍 Passez en boutique ou répondez directement à ce message pour votre devis personnalisé.\nÀ très vite !",
  templates: [
    {
      id: 'welcome',
      icon: '👋',
      title: 'Bienvenue & Présentation',
      desc: 'Présenter la boutique et nos gammes de matériaux.',
      subject: 'Bienvenue chez {ENTREPRISE}',
      body: 'Bonjour {CLIENT} 👋,\n\nMerci de votre intérêt pour *{ENTREPRISE}* ({SITE}) !\nNous proposons des *Carreaux* (Camerounais, Italiens, Chinois, Espagnols), des *Tôles Bac Alu / Ondulées / Tuiles* et tous les *Accessoires de pose & toiture*.\n\nDites-nous ce dont vous avez besoin pour votre chantier, nous vous répondons immédiatement.'
    },
    {
      id: 'availability',
      icon: '✅',
      title: 'Article Disponible en Boutique',
      desc: 'Confirmer la disponibilité et inviter le client.',
      subject: 'Disponibilité de vos matériaux — {ENTREPRISE}',
      body: 'Bonjour {CLIENT} ✅,\n\nBonne nouvelle ! Les matériaux que vous recherchez sont actuellement *disponibles* chez *{ENTREPRISE}* ({SITE}).\n\nNous pouvons vous réserver votre quantité dès maintenant ou vous établir une facture proforma.\nQuand souhaitez-vous passer en boutique ?'
    },
    {
      id: 'delivery',
      icon: '🚚',
      title: 'Commande Prête / Livraison',
      desc: 'Informer que la commande est prête ou en route.',
      subject: 'Votre commande est prête — {ENTREPRISE}',
      body: 'Bonjour {CLIENT} 🚚,\n\nVotre commande chez *{ENTREPRISE}* ({SITE}) est prête pour le retrait / la livraison sur chantier.\n\nMerci de nous confirmer votre disponibilité ou la localisation précise du chantier.\nCordialement,\n*{ENTREPRISE}* ({TELEPHONE})'
    },
    {
      id: 'credit_reminder',
      icon: '💳',
      title: 'Rappel Courtois Échéance',
      desc: 'Relancer en douceur un crédit ou une mensualité.',
      subject: 'Rappel d\'échéance — {ENTREPRISE}',
      body: 'Bonjour {CLIENT},\n\nNous espérons que votre chantier avance bien ! 🏗️\nSauf erreur de notre part, une échéance arrive à terme sur votre compte chez *{ENTREPRISE}*.\n\nVous pouvez régler en boutique ({SITE}), par MTN MoMo ou Orange Money.\nMerci pour votre confiance !'
    },
    {
      id: 'promo_arrival',
      icon: '🔥',
      title: 'Promo & Nouvel Arrivage',
      desc: 'Annoncer un arrivage de carreaux ou tôles en promo.',
      subject: '🔥 Nouvel Arrivage & Promo — {ENTREPRISE}',
      body: 'Bonjour {CLIENT} 🔥,\n\n*NOUVEL ARRIVAGE* chez *{ENTREPRISE}* ({SITE}) !\n🧱 Nouveaux carreaux 60x60, 40x40 & faïences (Camerounais, Italiens, Chinois)\n🏗️ Tôles Bac Alu & Accessoires toiture à prix usine\n\nProfitez de nos tarifs promotionnels cette semaine. Répondez à ce message pour recevoir les photos et prix !'
    },
    {
      id: 'thanks_referral',
      icon: '🙏',
      title: 'Merci & Parrainage',
      desc: 'Remercier après achat et présenter le parrainage par code promo.',
      subject: 'Merci pour votre achat — {ENTREPRISE}',
      body: 'Bonjour {CLIENT} 🙏,\n\nMerci beaucoup pour votre achat chez *{ENTREPRISE}* !\n💡 *Astuce :* Recommandez un proche ou un chantier avec votre code promo personnel : chaque commande apportée vous donne droit à une *commission négociée par article* (en espèces ou avoir boutique).\n\nBon chantier et à très bientôt !'
    }
  ]
};

let waConfig = JSON.parse(JSON.stringify(DEFAULT_WA_CONFIG_CLIENT));

function syncWhatsappConfigFromCompany() {
  const saved = (companySettings && companySettings.whatsapp_config && typeof companySettings.whatsapp_config === 'object')
    ? companySettings.whatsapp_config
    : {};
  waConfig = {
    catalog_intro: saved.catalog_intro || DEFAULT_WA_CONFIG_CLIENT.catalog_intro,
    catalog_footer: saved.catalog_footer || DEFAULT_WA_CONFIG_CLIENT.catalog_footer,
    campaign_subject: saved.campaign_subject || DEFAULT_WA_CONFIG_CLIENT.campaign_subject,
    campaign_body: saved.campaign_body || DEFAULT_WA_CONFIG_CLIENT.campaign_body,
    templates: (Array.isArray(saved.templates) && saved.templates.length > 0)
      ? saved.templates.map(t => ({ ...t }))
      : JSON.parse(JSON.stringify(DEFAULT_WA_CONFIG_CLIENT.templates))
  };
  applyWaCampaignDefaultsIfPristine(false);
}

function applyWaCampaignDefaultsIfPristine(force = false) {
  const subjEl = document.getElementById('waCampaignSubjectInput');
  const bodyEl = document.getElementById('waCampaignMessageBox');
  if (!subjEl || !bodyEl) return;
  if (force || !waCampaignMessageInitialized || !bodyEl.value.trim()) {
    subjEl.value = resolveWaVariables(waConfig.campaign_subject, '');
    bodyEl.value = waConfig.campaign_body;
    waCampaignMessageInitialized = true;
  }
}

function openWhatsappDefaultsFromSettings() {
  navigateTo('whatsapp');
  setTimeout(() => switchWhatsappSubtab('config'), 60);
}

function formatWhatsappPhoneNumber(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  // Numéro camerounais à 9 chiffres (ex: 6XXXXXXXX ou 2XXXXXXXX) -> préfixe 237
  if (digits.length === 9 && /^[62]/.test(digits)) {
    digits = '237' + digits;
  }
  return digits;
}

function openWhatsappUrl(rawPhone, text) {
  const cleanPhone = formatWhatsappPhoneNumber(rawPhone);
  const normalizedText = String(text || '').normalize('NFC');
  const encoded = encodeURIComponent(normalizedText);
  // Utiliser api.whatsapp.com/send au lieu de wa.me pour éviter la corruption UTF-8 des emojis lors de la redirection 302 de wa.me
  const url = cleanPhone
    ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`
    : `https://api.whatsapp.com/send?text=${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function openMailtoUrl(email, subject, body, bccList = []) {
  const to = String(email || '').trim();
  const params = [];
  if (bccList && bccList.length > 0) params.push(`bcc=${encodeURIComponent(bccList.join(','))}`);
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (body) params.push(`body=${encodeURIComponent(body)}`);
  const query = params.length ? `?${params.join('&')}` : '';
  window.location.href = `mailto:${encodeURIComponent(to)}${query}`;
}

async function copyTextToClipboard(text, successMsg = 'Copié dans le presse-papiers !') {
  const content = String(text || '').trim();
  if (!content) {
    showAppToast('Rien à copier', 'Le texte est vide.', 'warning');
    return;
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(content);
    } else {
      const ta = document.createElement('textarea');
      ta.value = content;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    showAppToast('Copié', successMsg, 'success', 2800);
  } catch (_) {
    showAppToast('Copie impossible', 'Veuillez sélectionner et copier le texte manuellement.', 'warning');
  }
}

function getAllWhatsappContactsList() {
  const contacts = [];
  (clientsList || []).forEach(c => {
    if (c.is_default || c.id === 'CLI-001') return;
    contacts.push({
      key: 'CLI:' + c.id,
      type: 'Client',
      id: c.id,
      name: c.name || 'Client',
      phone: c.phone || '',
      email: c.email || '',
      city: c.city || ''
    });
  });
  (suppliersList || []).forEach(s => {
    contacts.push({
      key: 'SUP:' + s.id,
      type: 'Fournisseur',
      id: s.id,
      name: s.name || 'Fournisseur',
      phone: s.phone || '',
      email: s.email || '',
      city: s.city || ''
    });
  });
  (commerciauxList || []).forEach(cm => {
    contacts.push({
      key: 'COM:' + cm.id,
      type: 'Commercial',
      id: cm.id,
      name: cm.name || 'Commercial',
      phone: cm.phone || '',
      email: cm.email || '',
      city: cm.city || ''
    });
  });
  return contacts;
}

function populateWhatsappContactSelects() {
  const allContacts = getAllWhatsappContactsList();
  ['waCatalogContactSelect', 'waQuickContactSelect'].forEach(selId => {
    const el = document.getElementById(selId);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = '<option value="">-- Numéro / E-mail libre ci-dessous --</option>';

    const groups = [
      { type: 'Client', label: '👥 Clients' },
      { type: 'Commercial', label: '🤝 Commerciaux & Apporteurs' },
      { type: 'Fournisseur', label: '🏭 Fournisseurs & Usines' }
    ];
    groups.forEach(g => {
      const items = allContacts.filter(c => c.type === g.type);
      if (!items.length) return;
      const og = document.createElement('optgroup');
      og.label = g.label;
      items.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.key;
        const contactParts = [c.phone, c.email].filter(Boolean).join(' • ');
        opt.innerText = `${c.name}${contactParts ? ' — ' + contactParts : ''}`;
        const digits = String(c.phone || '').replace(/\D/g, '');
        opt.dataset.search = `${c.name} ${c.phone} ${digits} ${c.email} ${c.city} ${c.type}`;
        og.appendChild(opt);
      });
      el.appendChild(og);
    });

    if (prev && Array.from(el.options).some(o => o.value === prev)) {
      el.value = prev;
    }
  });
}

function populateWhatsappCategoryFilter() {
  const sel = document.getElementById('waProductCatFilter');
  if (!sel) return;
  const prev = sel.value || 'all';
  const opts = ['<option value="all">Toutes catégories</option>'];
  const seen = new Set();
  (categoriesList || []).forEach(c => {
    if (c && c.id && !seen.has(c.id)) {
      seen.add(c.id);
      opts.push(`<option value="${escapeDialogHtml(c.id)}">${escapeDialogHtml(c.name || c.id)}</option>`);
    }
  });
  (productsList || []).forEach(p => {
    if (p && p.category_id && !seen.has(p.category_id)) {
      seen.add(p.category_id);
      opts.push(`<option value="${escapeDialogHtml(p.category_id)}">${escapeDialogHtml(p.category_id)}</option>`);
    }
  });
  sel.innerHTML = opts.join('');
  if (prev && Array.from(sel.options).some(o => o.value === prev)) sel.value = prev;
}

function switchWhatsappSubtab(sub) {
  const views = { catalog: 'viewWaCatalog', quick: 'viewWaQuick', campaign: 'viewWaCampaign', config: 'viewWaConfig' };
  const btns = { catalog: 'btnWaSubtabCatalog', quick: 'btnWaSubtabQuick', campaign: 'btnWaSubtabCampaign', config: 'btnWaSubtabConfig' };
  Object.keys(views).forEach(k => {
    const v = document.getElementById(views[k]);
    const b = document.getElementById(btns[k]);
    if (v) v.style.display = (k === sub) ? 'block' : 'none';
    if (b) {
      b.classList.toggle('btn-primary', k === sub);
      b.classList.toggle('btn-outline-primary', k !== sub);
    }
  });
  if (sub === 'catalog') renderWaProductsPicker();
  if (sub === 'quick') renderWaTemplatesGrid();
  if (sub === 'campaign') { applyWaCampaignDefaultsIfPristine(false); renderWaCampaignRecipients(false); }
  if (sub === 'config') renderWaConfigEditor();
}

function refreshWhatsappHub() {
  populateWhatsappContactSelects();
  populateWhatsappCategoryFilter();
  applyWaCampaignDefaultsIfPristine(false);
  renderWaProductsPicker();
  renderWaTemplatesGrid();
  renderWaCampaignRecipients(false);
  renderWaConfigEditor();
}

function getProductFamilyKey(p) {
  const cat = String(p.category_id || '').toLowerCase();
  const name = String(p.name || '').toLowerCase();
  const type = String(p.type || '').toLowerCase();
  if (isTileCategoryValue(p.category_id) || type === 'carreau' || name.includes('carreau') || name.includes('faïence') || name.includes('faience')) {
    return 'carreaux';
  }
  if (cat.includes('tole') || cat.includes('tuile') || type === 'tole' || name.includes('tôle') || name.includes('tole') || name.includes('metrobonde') || name.includes('faîtière') || name.includes('faitiere') || name.includes('gouttière') || name.includes('gouttiere')) {
    return 'toles';
  }
  return 'accessoires';
}

function getFilteredWaProducts() {
  const q = (document.getElementById('waProductSearchInput')?.value || '').toLowerCase().trim();
  const cat = document.getElementById('waProductCatFilter')?.value || 'all';
  const origin = document.getElementById('waProductOriginFilter')?.value || 'all';

  return (productsList || []).filter(p => {
    if (cat !== 'all' && p.category_id !== cat) return false;
    if (origin !== 'all') {
      const pOrig = String(p.tile_origin || p.origine || '').toLowerCase();
      if (!pOrig.includes(origin.toLowerCase())) return false;
    }
    if (q) {
      const hay = `${p.name || ''} ${p.code || ''} ${p.format || ''} ${p.tile_origin || ''} ${p.origine || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderWaProductsPicker() {
  const container = document.getElementById('waProductsPickerList');
  if (!container) return;
  const list = getFilteredWaProducts();

  if (list.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:18px; color:#64748b; font-size:12.5px;">Aucun article ne correspond à ces filtres.</div>';
  } else {
    container.innerHTML = list.map(p => {
      const checked = waSelectedProductIds.has(p.id);
      const detailTtc = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
      const grosTtc = Number(p.prix_vente_gros_ttc) || 0;
      const stockQty = Number(p.stock_actuel) || 0;
      return `
        <label class="wa-item-row ${checked ? 'is-checked' : ''}">
          <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleWaProductSelection('${p.id}', this.checked)">
          ${p.photo_url ? `<img src="${p.photo_url}" class="prod-thumb-sm" alt="">` : ''}
          <div style="flex:1; min-width:0;">
            <div style="font-weight:700; font-size:12.5px; color:#0f172a; line-height:1.25;">
              ${escapeDialogHtml(p.name)}
              ${p.tile_origin ? `<span style="font-size:10px; background:#eff6ff; color:#1d4ed8; padding:1px 5px; border-radius:999px; margin-left:4px;">${escapeDialogHtml(p.tile_origin)}</span>` : ''}
            </div>
            <div style="font-size:11px; color:#64748b; margin-top:2px;">
              ${escapeDialogHtml(p.code || '')}${p.format ? ' • ' + escapeDialogHtml(p.format) : ''}
              ${detailTtc > 0 ? ` • <strong style="color:#1e3a8a;">Dét: ${detailTtc.toLocaleString()} F</strong>` : ''}
              ${grosTtc > 0 ? ` • <strong style="color:#15803d;">Gros: ${grosTtc.toLocaleString()} F</strong>` : ''}
              • Stock: <strong>${stockQty}</strong>
            </div>
          </div>
        </label>
      `;
    }).join('');
  }

  updateWaSelectionBadges();
  rebuildWaCatalogMessage();
}

function toggleWaProductSelection(productId, isChecked) {
  if (isChecked) waSelectedProductIds.add(productId);
  else waSelectedProductIds.delete(productId);
  renderWaProductsPicker();
}

function waQuickSelectProducts(mode) {
  if (mode === 'none') {
    waSelectedProductIds.clear();
  } else if (mode === 'all') {
    getFilteredWaProducts().forEach(p => waSelectedProductIds.add(p.id));
  } else if (mode === 'instock') {
    waSelectedProductIds.clear();
    (productsList || []).filter(p => Number(p.stock_actuel) > 0).forEach(p => waSelectedProductIds.add(p.id));
  } else if (mode === 'carreaux' || mode === 'toles' || mode === 'accessoires') {
    waSelectedProductIds.clear();
    (productsList || []).filter(p => getProductFamilyKey(p) === mode).forEach(p => waSelectedProductIds.add(p.id));
  }
  renderWaProductsPicker();
}

function updateWaSelectionBadges() {
  const selected = (productsList || []).filter(p => waSelectedProductIds.has(p.id));
  const badge = document.getElementById('waSelectedProductsBadge');
  if (badge) badge.innerText = `${selected.length} sélectionné(s)`;
  const photoSpan = document.getElementById('waSelectedPhotosCount');
  if (photoSpan) photoSpan.innerText = selected.filter(p => Boolean(p.photo_url)).length;
}

function resolveWaVariables(templateStr, contactName = '') {
  const compName = getCompanyDisplayName();
  const compPhone = (companySettings && companySettings.phone) ? companySettings.phone : '';
  const compCity = (companySettings && companySettings.address) ? companySettings.address : 'Douala, Cameroun';
  const compSite = getDefaultPhysicalSite();
  return String(templateStr || '')
    .replace(/\{CLIENT\}/g, contactName || 'cher client')
    .replace(/\{ENTREPRISE\}/g, compName)
    .replace(/\{SITE\}/g, compSite)
    .replace(/\{TELEPHONE\}/g, compPhone || 'notre boutique')
    .replace(/\{VILLE\}/g, compCity);
}

function onWaCatalogContactChange() {
  const key = document.getElementById('waCatalogContactSelect')?.value || '';
  const c = getAllWhatsappContactsList().find(x => x.key === key);
  if (c) {
    const ph = document.getElementById('waCatalogPhoneInput');
    const em = document.getElementById('waCatalogEmailInput');
    if (ph) ph.value = c.phone || '';
    if (em) em.value = c.email || '';
  }
  rebuildWaCatalogMessage();
}

function buildWaCatalogText(selectedProducts, contactName = '') {
  if (!selectedProducts || selectedProducts.length === 0) return '';
  const incDetail = document.getElementById('waOptIncludeDetail')?.checked !== false;
  const incGros = document.getElementById('waOptIncludeGros')?.checked !== false;
  const incStock = document.getElementById('waOptIncludeStock')?.checked !== false;
  const compName = getCompanyDisplayName();
  const compPhone = (companySettings && companySettings.phone) ? ` • Tél: ${companySettings.phone}` : '';

  const grouped = new Map();
  selectedProducts.forEach(p => {
    const catObj = (categoriesList || []).find(c => c.id === p.category_id);
    const catName = catObj ? catObj.name : (p.category_id || 'Autres articles');
    if (!grouped.has(catName)) grouped.set(catName, []);
    grouped.get(catName).push(p);
  });

  const lines = [];
  const introText = resolveWaVariables(waConfig.catalog_intro || DEFAULT_WA_CONFIG_CLIENT.catalog_intro, contactName);
  if (introText.trim()) {
    lines.push(introText.trim());
    lines.push('');
  }

  grouped.forEach((items, catName) => {
    lines.push(`📌 *${catName.toUpperCase()}*`);
    items.forEach(p => {
      const originTxt = p.tile_origin ? ` (${p.tile_origin})` : '';
      const fmtTxt = p.format ? ` — ${p.format}` : '';
      const parts = [];
      const det = Number(p.prix_vente_detail_ttc || p.prix_vente_ttc) || 0;
      const gros = Number(p.prix_vente_gros_ttc) || 0;
      if (incDetail && det > 0) parts.push(`Détail: ${det.toLocaleString()} F`);
      if (incGros && gros > 0) parts.push(`Gros: ${gros.toLocaleString()} F`);
      if (incStock) {
        const q = Number(p.stock_actuel) || 0;
        parts.push(q > 0 ? `Dispo (${q} ${p.unite_vente || ''})`.trim() : 'Sur commande');
      }
      const refPart = p.code ? ` [${p.code}]` : '';
      lines.push(`• *${p.name}*${refPart}${originTxt}${fmtTxt}${parts.length ? ' | ' + parts.join(' • ') : ''}`);
    });
    lines.push('');
  });

  const footerText = resolveWaVariables(waConfig.catalog_footer || DEFAULT_WA_CONFIG_CLIENT.catalog_footer, contactName);
  if (footerText.trim()) {
    lines.push(footerText.trim());
  }
  return lines.join('\n');
}

function rebuildWaCatalogMessage() {
  const box = document.getElementById('waCatalogMessageBox');
  if (!box) return;
  const selected = (productsList || []).filter(p => waSelectedProductIds.has(p.id));
  const key = document.getElementById('waCatalogContactSelect')?.value || '';
  const contact = getAllWhatsappContactsList().find(x => x.key === key);
  box.value = buildWaCatalogText(selected, contact ? contact.name : '');
}

function sendWaCatalogViaWhatsapp() {
  const text = (document.getElementById('waCatalogMessageBox')?.value || '').trim();
  const phone = (document.getElementById('waCatalogPhoneInput')?.value || '').trim();
  if (!text) {
    showAppToast('Catalogue vide', 'Cochez au moins un article à gauche ou saisissez un message.', 'warning');
    return;
  }
  openWhatsappUrl(phone, text);
}

function sendWaCatalogViaEmail() {
  const text = (document.getElementById('waCatalogMessageBox')?.value || '').trim();
  const email = (document.getElementById('waCatalogEmailInput')?.value || '').trim();
  if (!text) {
    showAppToast('Catalogue vide', 'Cochez au moins un article avant d\'envoyer par e-mail.', 'warning');
    return;
  }
  openMailtoUrl(email, `Catalogue Matériaux — ${getCompanyDisplayName()}`, text);
}

async function dataUrlToFile(dataUrl, filename) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type || 'image/webp' });
}

async function shareWaCatalogWithPhotos() {
  const text = (document.getElementById('waCatalogMessageBox')?.value || '').trim();
  const selectedWithPhotos = (productsList || []).filter(p => waSelectedProductIds.has(p.id) && p.photo_url);

  if (selectedWithPhotos.length === 0) {
    showAppToast('Aucune photo', 'Aucun des articles sélectionnés ne dispose encore d\'une photo. Ajoutez des photos depuis la fiche article dans Gestion des stocks.', 'info', 4500);
    return;
  }

  try {
    const files = [];
    for (let i = 0; i < Math.min(selectedWithPhotos.length, 10); i++) {
      const p = selectedWithPhotos[i];
      const ext = p.photo_url.startsWith('data:image/webp') ? 'webp' : 'jpg';
      const safeName = String(p.code || p.name || `article_${i + 1}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
      files.push(await dataUrlToFile(p.photo_url, `${safeName}.${ext}`));
    }

    if (navigator.canShare && navigator.canShare({ files })) {
      await navigator.share({
        title: `Catalogue ${getCompanyDisplayName()}`,
        text: text,
        files: files
      });
      return;
    }

    // Fallback PC : copier le texte + télécharger les photos prêtes à glisser dans WhatsApp Web
    await copyTextToClipboard(text, 'Texte du catalogue copié ! Téléchargement des photos en cours pour WhatsApp Web...');
    files.forEach(file => {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    });
  } catch (err) {
    if (err && err.name !== 'AbortError') {
      showAppToast('Partage interrompu', err.message || 'Impossible de partager les photos.', 'warning');
    }
  }
}

/* --- VUE 2 : MODÈLES PRÉCONFIGURÉS --- */
let activeWaTemplateId = null;

function renderWaTemplatesGrid() {
  const grid = document.getElementById('waTemplatesGrid');
  if (!grid) return;
  const list = (waConfig && Array.isArray(waConfig.templates) && waConfig.templates.length > 0)
    ? waConfig.templates
    : DEFAULT_WA_CONFIG_CLIENT.templates;
  grid.innerHTML = list.map(t => `
    <button type="button" class="wa-template-card" onclick="applyWaTemplate('${escapeHtmlAttr(t.id)}')">
      <h4>${escapeDialogHtml(t.icon || '💬')} ${escapeDialogHtml(t.title)}</h4>
      <p>${escapeDialogHtml(t.desc || '')}</p>
    </button>
  `).join('');
}

function applyWaTemplate(templateId) {
  const list = (waConfig && Array.isArray(waConfig.templates)) ? waConfig.templates : DEFAULT_WA_CONFIG_CLIENT.templates;
  const tpl = list.find(t => t.id === templateId);
  if (!tpl) return;
  activeWaTemplateId = tpl.id;
  const key = document.getElementById('waQuickContactSelect')?.value || '';
  const contact = getAllWhatsappContactsList().find(x => x.key === key);
  const subj = document.getElementById('waQuickSubjectInput');
  const box = document.getElementById('waQuickMessageBox');
  if (subj) subj.value = resolveWaVariables(tpl.subject, contact ? contact.name : '');
  if (box) box.value = resolveWaVariables(tpl.body, contact ? contact.name : '');
}

function onWaQuickContactChange() {
  const key = document.getElementById('waQuickContactSelect')?.value || '';
  const c = getAllWhatsappContactsList().find(x => x.key === key);
  if (c) {
    const ph = document.getElementById('waQuickPhoneInput');
    const em = document.getElementById('waQuickEmailInput');
    if (ph) ph.value = c.phone || '';
    if (em) em.value = c.email || '';
  }
  if (activeWaTemplateId) applyWaTemplate(activeWaTemplateId);
}

function sendWaQuickViaWhatsapp() {
  const phone = (document.getElementById('waQuickPhoneInput')?.value || '').trim();
  const msg = (document.getElementById('waQuickMessageBox')?.value || '').trim();
  if (!msg) {
    showAppToast('Message requis', 'Choisissez un modèle ou écrivez un message avant d\'envoyer.', 'warning');
    return;
  }
  openWhatsappUrl(phone, msg);
}

function sendWaQuickViaEmail() {
  const email = (document.getElementById('waQuickEmailInput')?.value || '').trim();
  const subj = (document.getElementById('waQuickSubjectInput')?.value || '').trim() || `Message — ${getCompanyDisplayName()}`;
  const msg = (document.getElementById('waQuickMessageBox')?.value || '').trim();
  if (!msg) {
    showAppToast('Message requis', 'Choisissez un modèle ou écrivez un message avant d\'envoyer.', 'warning');
    return;
  }
  openMailtoUrl(email, subj, msg);
}

/* --- VUE 3 : CAMPAGNES PUB & PROMO (SÉLECTION MULTIPLE + FILE D'ENVOI GUIDÉE) --- */
function getWaCampaignRecipients(applySearch = true) {
  const audience = document.getElementById('waCampaignAudienceSelect')?.value || 'clients_all';
  const all = getAllWhatsappContactsList();
  const creditClientIds = new Set(
    (clientCreditsList || [])
      .filter(cr => cr.statut !== 'SOLDE' && Number(cr.solde_restant_du || 0) > 0)
      .map(cr => cr.client_id)
      .filter(Boolean)
  );

  let base = all;
  if (audience === 'clients_all') base = all.filter(c => c.type === 'Client');
  else if (audience === 'clients_wa') base = all.filter(c => c.type === 'Client' && formatWhatsappPhoneNumber(c.phone));
  else if (audience === 'clients_email') base = all.filter(c => c.type === 'Client' && c.email && c.email.includes('@'));
  else if (audience === 'clients_credit') base = all.filter(c => c.type === 'Client' && creditClientIds.has(c.id));
  else if (audience === 'commerciaux') base = all.filter(c => c.type === 'Commercial');
  else if (audience === 'suppliers') base = all.filter(c => c.type === 'Fournisseur');

  if (applySearch) {
    const q = (document.getElementById('waCampaignSearchInput')?.value || '').toLowerCase().trim();
    if (q) {
      base = base.filter(c => `${c.name} ${c.phone} ${c.email} ${c.type} ${c.city}`.toLowerCase().includes(q));
    }
  }
  return base;
}

function getSelectedWaCampaignContacts() {
  const audienceList = getWaCampaignRecipients(false);
  return audienceList.filter(r => waCampaignSelectedKeys.has(r.key));
}

function updateWaCampaignSelectionCounters() {
  const audienceList = getWaCampaignRecipients(false);
  const selected = audienceList.filter(r => waCampaignSelectedKeys.has(r.key));
  const selectedWa = selected.filter(r => formatWhatsappPhoneNumber(r.phone));
  const badge = document.getElementById('waCampaignStatsBadge');
  if (badge) {
    badge.innerText = `${selected.length} sélectionné(s) / ${audienceList.length} • ${selectedWa.length} WA`;
  }
  const btnSpan = document.getElementById('waSelectedBtnCount');
  if (btnSpan) btnSpan.innerText = selectedWa.length;
}

function renderWaCampaignRecipients(resetSelectionOnAudienceChange = true) {
  const listEl = document.getElementById('waCampaignRecipientsList');
  if (!listEl) return;

  const audienceKey = document.getElementById('waCampaignAudienceSelect')?.value || 'clients_all';
  const fullAudience = getWaCampaignRecipients(false);

  if (resetSelectionOnAudienceChange && waCampaignAudienceLastKey !== audienceKey) {
    waCampaignSelectedKeys.clear();
    fullAudience.forEach(r => waCampaignSelectedKeys.add(r.key));
    waCampaignAudienceLastKey = audienceKey;
    stopWaQueue(false);
  } else if (waCampaignAudienceLastKey === null) {
    waCampaignSelectedKeys.clear();
    fullAudience.forEach(r => waCampaignSelectedKeys.add(r.key));
    waCampaignAudienceLastKey = audienceKey;
  }

  const recipients = getWaCampaignRecipients(true);
  updateWaCampaignSelectionCounters();

  if (recipients.length === 0) {
    listEl.innerHTML = '<div style="text-align:center; padding:18px; color:#64748b; font-size:12.5px;">Aucun destinataire ne correspond à cette audience / recherche.</div>';
    return;
  }

  listEl.innerHTML = recipients.map(r => {
    const hasWa = Boolean(formatWhatsappPhoneNumber(r.phone));
    const hasEmail = Boolean(r.email && r.email.includes('@'));
    const sent = waCampaignSentKeys.has(r.key);
    const checked = waCampaignSelectedKeys.has(r.key);
    return `
      <div class="wa-item-row ${checked ? 'is-checked' : ''}" style="justify-content:space-between; flex-wrap:wrap;">
        <label style="display:flex; align-items:center; gap:9px; flex:1; min-width:170px; cursor:pointer; margin:0;">
          <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleWaCampaignContact('${escapeHtmlAttr(r.key)}', this.checked)">
          <div style="flex:1; min-width:0;">
            <div style="font-weight:700; font-size:12.5px; color:#0f172a;">
              ${escapeDialogHtml(r.name)}
              <span class="status-pill gray" style="font-size:9.5px; padding:1px 5px; margin-left:4px;">${r.type}</span>
              ${sent ? '<span class="status-pill green" style="font-size:9.5px; padding:1px 5px; margin-left:4px;">✓ Envoyé</span>' : ''}
            </div>
            <div style="font-size:11px; color:#64748b; margin-top:2px;">
              ${r.phone ? `📞 ${escapeDialogHtml(r.phone)}` : 'Sans téléphone'}
              ${r.email ? ` • ✉️ ${escapeDialogHtml(r.email)}` : ''}
            </div>
          </div>
        </label>
        <div style="display:flex; gap:5px; flex-shrink:0;">
          <button type="button" class="btn btn-sm btn-success" style="padding:4px 8px; font-size:11px;" ${hasWa ? '' : 'disabled title="Aucun numéro WhatsApp"'} onclick="sendWaCampaignToOne('${escapeHtmlAttr(r.key)}')">
            <i class="fa-brands fa-whatsapp"></i> WhatsApp
          </button>
          <button type="button" class="btn btn-sm btn-outline-primary" style="padding:4px 8px; font-size:11px;" ${hasEmail ? '' : 'disabled title="Aucune adresse e-mail"'} onclick="sendEmailCampaignToOne('${escapeHtmlAttr(r.key)}')">
            <i class="fa-solid fa-envelope"></i> Mail
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function toggleWaCampaignContact(contactKey, isChecked) {
  if (isChecked) waCampaignSelectedKeys.add(contactKey);
  else waCampaignSelectedKeys.delete(contactKey);
  renderWaCampaignRecipients(false);
}

function waCampaignSelectMode(mode) {
  const visible = getWaCampaignRecipients(true);
  if (mode === 'none') {
    visible.forEach(r => waCampaignSelectedKeys.delete(r.key));
  } else if (mode === 'all') {
    visible.forEach(r => waCampaignSelectedKeys.add(r.key));
  } else if (mode === 'all_wa') {
    waCampaignSelectedKeys.clear();
    visible.filter(r => formatWhatsappPhoneNumber(r.phone)).forEach(r => waCampaignSelectedKeys.add(r.key));
  }
  renderWaCampaignRecipients(false);
}

function waCampaignResetSent() {
  waCampaignSentKeys.clear();
  stopWaQueue(false);
  renderWaCampaignRecipients(false);
  showAppToast('Statuts réinitialisés', 'Vous pouvez relancer une nouvelle vague d\'envoi.', 'info', 2500);
}

function updateWaQueueBannerUI() {
  const bar = document.getElementById('waCampaignQueueBar');
  const titleEl = document.getElementById('waQueueProgressTitle');
  const infoEl = document.getElementById('waQueueNextInfo');
  const btnNext = document.getElementById('btnWaQueueNext');
  if (!bar) return;

  if (!waBatchQueue || waBatchQueue.length === 0) {
    bar.style.display = 'none';
    return;
  }

  bar.style.display = 'block';
  const total = waBatchQueue.length;
  if (waBatchQueueIndex >= total) {
    if (titleEl) titleEl.innerText = `✅ Envoi terminé (${total} / ${total} contacts ouverts dans WhatsApp) !`;
    if (infoEl) infoEl.innerText = 'Tous les destinataires sélectionnés ont été traités.';
    if (btnNext) btnNext.style.display = 'none';
    return;
  }

  const nextContact = waBatchQueue[waBatchQueueIndex];
  if (titleEl) titleEl.innerText = `🚀 Envoi multi-contacts : ${waBatchQueueIndex} envoyé(s) sur ${total}`;
  if (infoEl) infoEl.innerText = `Suivant (${waBatchQueueIndex + 1}/${total}) : ${nextContact.name} (${nextContact.phone})`;
  if (btnNext) {
    btnNext.style.display = 'inline-flex';
    btnNext.innerHTML = `<i class="fa-brands fa-whatsapp"></i> Ouvrir suivant (${waBatchQueueIndex + 1}/${total}) — ${escapeDialogHtml(nextContact.name)}`;
  }
}

function startWaSelectedBatchQueue() {
  const rawMsg = (document.getElementById('waCampaignMessageBox')?.value || '').trim();
  if (!rawMsg) {
    showAppToast('Message vide', 'Veuillez rédiger votre texte de campagne avant de lancer l\'envoi.', 'warning');
    return;
  }
  const selectedWithWa = getSelectedWaCampaignContacts().filter(r => formatWhatsappPhoneNumber(r.phone));
  if (selectedWithWa.length === 0) {
    showAppToast('Aucun contact WhatsApp coché', 'Cochez au moins un contact disposant d\'un numéro WhatsApp dans la liste à droite.', 'warning', 4000);
    return;
  }
  waBatchQueue = selectedWithWa;
  waBatchQueueIndex = 0;
  sendNextInWaQueue();
}

function sendNextInWaQueue() {
  if (!waBatchQueue || waBatchQueueIndex >= waBatchQueue.length) {
    updateWaQueueBannerUI();
    return;
  }
  const rawMsg = (document.getElementById('waCampaignMessageBox')?.value || '').trim();
  const contact = waBatchQueue[waBatchQueueIndex];
  waBatchQueueIndex += 1;
  waCampaignSentKeys.add(contact.key);
  renderWaCampaignRecipients(false);
  updateWaQueueBannerUI();
  openWhatsappUrl(contact.phone, resolveWaVariables(rawMsg, contact.name));
}

function skipNextInWaQueue() {
  if (!waBatchQueue || waBatchQueueIndex >= waBatchQueue.length) return;
  waBatchQueueIndex += 1;
  updateWaQueueBannerUI();
}

function stopWaQueue(notify = true) {
  waBatchQueue = [];
  waBatchQueueIndex = 0;
  updateWaQueueBannerUI();
  if (notify) showAppToast('File arrêtée', 'L\'envoi groupé guidé a été arrêté.', 'info', 2500);
}

async function shareWaCampaignNative() {
  const rawMsg = (document.getElementById('waCampaignMessageBox')?.value || '').trim();
  if (!rawMsg) {
    showAppToast('Message vide', 'Veuillez rédiger votre texte de campagne.', 'warning');
    return;
  }
  const text = resolveWaVariables(rawMsg, '');
  if (navigator.share) {
    try {
      await navigator.share({
        title: document.getElementById('waCampaignSubjectInput')?.value || getCompanyDisplayName(),
        text
      });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  // Fallback PC : ouvrir WhatsApp sans destinataire (permet de choisir plusieurs contacts/groupes dans WhatsApp)
  openWhatsappUrl('', text);
}

function copyWaSelectedPhones() {
  const selected = getSelectedWaCampaignContacts().filter(r => formatWhatsappPhoneNumber(r.phone));
  if (selected.length === 0) {
    showAppToast('Aucun numéro coché', 'Cochez d\'abord des contacts ayant un numéro WhatsApp.', 'warning');
    return;
  }
  const lines = selected.map(r => `${r.name} : +${formatWhatsappPhoneNumber(r.phone)}`).join('\n');
  copyTextToClipboard(lines, `${selected.length} numéro(s) WhatsApp copié(s) !`);
}

function appendSelectedCatalogToCampaign() {
  const selected = (productsList || []).filter(p => waSelectedProductIds.has(p.id));
  if (selected.length === 0) {
    showAppToast('Aucun article coché', 'Cochez d\'abord des articles dans l\'onglet « Envoi Catalogue Produits ».', 'info', 4000);
    return;
  }
  const box = document.getElementById('waCampaignMessageBox');
  if (!box) return;
  const catalogBlock = buildWaCatalogText(selected, '');
  box.value = (box.value.trim() ? box.value.trim() + '\n\n' : '') + catalogBlock;
  showAppToast('Articles insérés', `${selected.length} article(s) ajouté(s) au message de campagne.`, 'success', 3000);
}

function sendWaCampaignToOne(contactKey) {
  const contact = getAllWhatsappContactsList().find(c => c.key === contactKey);
  if (!contact || !contact.phone) return;
  const rawMsg = (document.getElementById('waCampaignMessageBox')?.value || '').trim();
  if (!rawMsg) {
    showAppToast('Message vide', 'Veuillez rédiger votre texte de campagne.', 'warning');
    return;
  }
  const personalized = resolveWaVariables(rawMsg, contact.name);
  waCampaignSentKeys.add(contactKey);
  renderWaCampaignRecipients(false);
  openWhatsappUrl(contact.phone, personalized);
}

function sendEmailCampaignToOne(contactKey) {
  const contact = getAllWhatsappContactsList().find(c => c.key === contactKey);
  if (!contact || !contact.email) return;
  const subj = resolveWaVariables(document.getElementById('waCampaignSubjectInput')?.value || '', contact.name);
  const body = resolveWaVariables(document.getElementById('waCampaignMessageBox')?.value || '', contact.name);
  waCampaignSentKeys.add(contactKey);
  renderWaCampaignRecipients(false);
  openMailtoUrl(contact.email, subj, body);
}

function launchWaCampaignBulkEmail() {
  const selected = getSelectedWaCampaignContacts().filter(r => r.email && r.email.includes('@'));
  if (selected.length === 0) {
    showAppToast('Aucune adresse e-mail cochée', 'Aucun contact coché ne possède encore d\'adresse e-mail.', 'warning', 4000);
    return;
  }
  const emails = [...new Set(selected.map(r => r.email.trim().toLowerCase()))];
  const subj = resolveWaVariables(document.getElementById('waCampaignSubjectInput')?.value || '', '');
  const body = resolveWaVariables(document.getElementById('waCampaignMessageBox')?.value || '', '');
  openMailtoUrl('', subj, body, emails);
}

function copyWaCampaignEmails() {
  const selected = getSelectedWaCampaignContacts().filter(r => r.email && r.email.includes('@'));
  if (selected.length === 0) {
    showAppToast('Aucune adresse e-mail cochée', 'Aucun contact coché ne possède d\'adresse e-mail.', 'warning');
    return;
  }
  const emails = [...new Set(selected.map(r => r.email.trim().toLowerCase()))].join(', ');
  copyTextToClipboard(emails, `${emails.split(', ').length} adresse(s) e-mail copiée(s) !`);
}

/* --- VUE 4 : ÉDITEUR DES MESSAGES PAR DÉFAUT & MODÈLES WHATSAPP --- */
function renderWaConfigEditor() {
  const introEl = document.getElementById('waCfgCatalogIntro');
  const footerEl = document.getElementById('waCfgCatalogFooter');
  const campSubjEl = document.getElementById('waCfgCampaignSubject');
  const campBodyEl = document.getElementById('waCfgCampaignBody');
  const gridEl = document.getElementById('waConfigTemplatesEditor');
  if (!introEl || !gridEl) return;

  introEl.value = waConfig.catalog_intro || DEFAULT_WA_CONFIG_CLIENT.catalog_intro;
  footerEl.value = waConfig.catalog_footer || DEFAULT_WA_CONFIG_CLIENT.catalog_footer;
  campSubjEl.value = waConfig.campaign_subject || DEFAULT_WA_CONFIG_CLIENT.campaign_subject;
  campBodyEl.value = waConfig.campaign_body || DEFAULT_WA_CONFIG_CLIENT.campaign_body;

  const list = Array.isArray(waConfig.templates) ? waConfig.templates : [];
  gridEl.innerHTML = list.map((tpl, idx) => `
    <div class="wa-cfg-tpl-card">
      <div style="display:flex; gap:6px; align-items:center;">
        <input type="text" class="form-control" style="width:52px; text-align:center;" value="${escapeHtmlAttr(tpl.icon || '💬')}" onchange="updateWaTemplateField(${idx}, 'icon', this.value)" title="Icône">
        <input type="text" class="form-control" style="flex:1; font-weight:700;" value="${escapeHtmlAttr(tpl.title || '')}" placeholder="Titre du modèle" onchange="updateWaTemplateField(${idx}, 'title', this.value)">
        <button type="button" class="btn btn-sm btn-danger" style="padding:5px 8px;" ${list.length <= 1 ? 'disabled' : ''} onclick="removeWaTemplateRow(${idx})" title="Supprimer ce modèle">
          <i class="fa-solid fa-trash"></i>
        </button>
      </div>
      <input type="text" class="form-control" style="font-size:12px;" value="${escapeHtmlAttr(tpl.desc || '')}" placeholder="Courte description (affichée sur la carte)" onchange="updateWaTemplateField(${idx}, 'desc', this.value)">
      <input type="text" class="form-control" style="font-size:12px;" value="${escapeHtmlAttr(tpl.subject || '')}" placeholder="Objet E-mail par défaut" onchange="updateWaTemplateField(${idx}, 'subject', this.value)">
      <textarea class="form-control wa-preview-textarea" rows="5" placeholder="Corps du message par défaut..." onchange="updateWaTemplateField(${idx}, 'body', this.value)">${escapeHtml(tpl.body || '')}</textarea>
    </div>
  `).join('');
}

function updateWaTemplateField(idx, field, val) {
  if (!waConfig.templates || !waConfig.templates[idx]) return;
  waConfig.templates[idx][field] = val;
}

function addNewWaTemplateRow() {
  if (!Array.isArray(waConfig.templates)) waConfig.templates = [];
  waConfig.templates.push({
    id: 'tpl_' + Date.now(),
    icon: '💬',
    title: 'Nouveau Modèle WhatsApp',
    desc: 'Description courte du modèle.',
    subject: 'Information — {ENTREPRISE}',
    body: 'Bonjour {CLIENT} 👋,\n\nVotre message par défaut ici...\n— *{ENTREPRISE}* ({SITE})'
  });
  renderWaConfigEditor();
}

function removeWaTemplateRow(idx) {
  if (!Array.isArray(waConfig.templates) || waConfig.templates.length <= 1) return;
  waConfig.templates.splice(idx, 1);
  renderWaConfigEditor();
}

async function saveWaConfigToServer() {
  waConfig.catalog_intro = (document.getElementById('waCfgCatalogIntro')?.value || '').trim() || DEFAULT_WA_CONFIG_CLIENT.catalog_intro;
  waConfig.catalog_footer = (document.getElementById('waCfgCatalogFooter')?.value || '').trim() || DEFAULT_WA_CONFIG_CLIENT.catalog_footer;
  waConfig.campaign_subject = (document.getElementById('waCfgCampaignSubject')?.value || '').trim() || DEFAULT_WA_CONFIG_CLIENT.campaign_subject;
  waConfig.campaign_body = (document.getElementById('waCfgCampaignBody')?.value || '').trim() || DEFAULT_WA_CONFIG_CLIENT.campaign_body;

  const res = await api('/api/whatsapp/config', 'PUT', { whatsapp_config: waConfig });
  if (res.success) {
    if (res.company) companySettings = res.company;
    syncWhatsappConfigFromCompany();
    applyWaCampaignDefaultsIfPristine(true);
    renderWaTemplatesGrid();
    rebuildWaCatalogMessage();
    renderWaConfigEditor();
    showAppToast('Messages par défaut enregistrés', 'Vos messages par défaut et modèles WhatsApp sont sauvegardés en base et actifs immédiatement.', 'success', 4000);
  } else {
    showAppToast('Erreur', res.message || 'Impossible d\'enregistrer les modèles WhatsApp.', 'error');
  }
}

async function resetWaConfigToDefaults() {
  const confirmed = await showAppConfirm({
    title: 'Réinitialiser les messages WhatsApp par défaut ?',
    message: 'Tous les textes par défaut (Catalogue, Campagne et les 6 modèles) seront rétablis. Cliquez ensuite sur « Enregistrer » pour sauvegarder.',
    confirmText: 'Réinitialiser',
    cancelText: 'Annuler',
    tone: 'warning'
  });
  if (!confirmed) return;
  waConfig = JSON.parse(JSON.stringify(DEFAULT_WA_CONFIG_CLIENT));
  renderWaConfigEditor();
  renderWaTemplatesGrid();
  rebuildWaCatalogMessage();
  applyWaCampaignDefaultsIfPristine(true);
  showAppToast('Textes réinitialisés', 'Cliquez sur « Enregistrer les messages par défaut » pour confirmer en base.', 'info', 3500);
}

/* ==========================================================================
   GUIDE INTERACTIF : VISITE A→Z, CENTRE « COMMENT FAIRE… ? » & HOTSPOTS
   ========================================================================== */
let userGuideState = {
  completed_onboarding: false,
  dismissed_onboarding: false,
  last_step_index: 0,
  completed_guides: [],
  show_hotspots: true
};
let guidePostponedThisSession = false;
let activeTourMode = null; // 'onboarding' | guideId
let activeTourSteps = [];
let activeTourIndex = 0;

const GUIDE_ROLE_RANK = {
  commercial: 1,
  employe: 2,
  directeur: 3,
  partenaire: 4,
  admin: 4,
  super_admin: 5
};

function getCurrentGuideRoleRank() {
  const effRole = getEffectiveViewRole();
  return GUIDE_ROLE_RANK[effRole] || 2;
}

function canUserSeeGuideItem(item) {
  if (!item) return false;
  const rank = getCurrentGuideRoleRank();
  const minRank = item.minRole ? (GUIDE_ROLE_RANK[item.minRole] || 1) : 1;
  if (rank < minRank) return false;
  // Le Super Admin (hors mode aperçu) a accès à TOUTES les étapes de tous les rôles + les siennes
  if (rank >= 5) return true;
  if (item.tab && !canAccessTab(item.tab)) return false;
  if (item.requiredTab && !canAccessTab(item.requiredTab)) return false;
  return true;
}

// 1. Étapes de la Visite Complète A→Z (hiérarchie cumulative : Super Admin > Partenaire > Directeur > Employé > Commercial)
const FULL_ONBOARDING_STEPS = [
  {
    minRole: 'commercial',
    selector: '#btnOpenHelpCenter',
    title: 'Bienvenue dans votre espace de travail',
    body: 'Ce bouton « Guide & Aide » reste toujours accessible en haut de l\'écran pour relancer la visite ou consulter un mini-guide « Comment faire… ? ». La navigation latérale regroupe vos écrans essentiels avec des sous-onglets contextuels en haut de page.',
    tip: 'Vous pouvez avancer à votre rythme, passer une étape ou fermer le guide : votre préférence est mémorisée.'
  },
  {
    minRole: 'employe',
    tab: 'tab-caisse',
    selector: '#caisseDailySummaryCard',
    title: 'Caisse du Jour — Tableau de Bord Synthétique (Accueil)',
    body: 'Dès la connexion, cet écran résume votre journée en 6 cartes : Encaissé Aujourd\'hui (ventes + mensualités + crédits), Vendu Aujourd\'hui, Commandes Fournisseurs & Transport, Achat Matériel Vendu, Reste à Solder Clients et Reste en Caisse (+ Marge nette masquable via l\'œil).',
    tip: 'Les employés disposent aussi de raccourcis rapides au-dessus, et les managers accèdent directement à la synthèse.'
  },
  {
    minRole: 'employe',
    tab: 'tab-caisse',
    selector: '#caisseDetailsTabsContainer',
    title: 'Encaissements, Restes à Solder & Trésorerie',
    body: 'Basculez entre 3 onglets clairs : Encaissements du jour (double-cliquez pour ouvrir la Fiche Vente), Restes à solder clients (encaissement en 1 clic) et Trésorerie & Dépenses (espèces, MTN MoMo, Orange Money et sorties journalières).',
    tip: 'En fin de journée, effectuez votre clôture de caisse pour vérifier l\'écart réel vs théorique.'
  },
  {
    minRole: 'employe',
    tab: 'tab-pos',
    selector: '#posCatalogStickyHeader',
    title: 'Vendre — Barre persistante « Article & Format »',
    body: 'Sur l\'écran Vendre, cette barre reste collée en haut pour chercher par nom, format, catégorie ou code-barres. Sur mobile, la liste d\'articles reste dans une fenêtre compacte (4 articles visibles avec défilement) pour accéder facilement au panier en dessous.',
    tip: 'Tapez un mot-clé (ex: 60x60, Bac Alu) ou cliquez sur le nom noir souligné en pointillés d\'un article pour voir sa fiche.'
  },
  {
    minRole: 'employe',
    tab: 'tab-pos',
    selector: '#btnToggleCalc',
    title: 'Calculatrice Carreaux (m² → Cartons)',
    body: 'Quand un client donne la surface de sa pièce en m², dépliez cette calculatrice : elle calcule automatiquement le nombre exact de cartons nécessaires (marge de coupe incluse).',
    tip: 'Idéal au comptoir pour convertir immédiatement une surface de chantier en cartons.'
  },
  {
    minRole: 'employe',
    tab: 'tab-pos',
    selector: '#tablePosCatalog',
    title: 'Ajouter au panier directement sur la ligne',
    body: 'Sans ouvrir de fenêtre pop-up : ajustez la Quantité (− / +) et le Prix négocié (pré-rempli au Prix de Détail, avec les raccourcis Détail et Gros juste en dessous), puis cliquez sur « + Panier ».',
    tip: 'Vous restez sur la liste « Article & Format » pour continuer à ajouter d\'autres articles sans vous perdre !'
  },
  {
    minRole: 'employe',
    tab: 'tab-pos',
    selector: '#btnTopbarPosCart',
    title: 'Icône Panier 🛒 en haut à droite',
    body: 'Le compteur en haut à droite indique en temps réel combien d\'articles sont dans le panier. Une fois tous les articles du client sélectionnés, cliquez dessus pour descendre directement au panier encadré.',
    tip: 'Chaque article déjà dans le panier affiche aussi un petit badge 🛒 avec sa quantité.'
  },
  {
    minRole: 'employe',
    tab: 'tab-pos',
    selector: '#posCartCardSection',
    title: 'Panier Encadré : Client, Multi-Paniers & Encaissement',
    body: 'Commencez par choisir le client en tête du panier (recherche par nom/téléphone parmi Clients, Fournisseurs et Commerciaux, ou « + Nouveau Client » directement dans la liste). Gérez plusieurs clients en parallèle (Client 1, Client 2…), choisissez le mode de règlement compact puis encaissez, enregistrez une avance ou choisissez « Payer plus tard ».',
    tip: 'Dans « Options (Code promo / Remise) », saisissez un code commercial ou client parrain pour indiquer une commission en FCFA par unité sur chaque article.'
  },
  {
    minRole: 'employe',
    tab: 'tab-orders',
    selector: '#tab-orders .screen-header',
    title: 'Commandes Fournisseurs, Transport & Livraisons',
    body: 'Si le stock boutique ne couvre pas une vente, l\'application propose immédiatement de commander la quantité complète chez l\'usine choisie (sans subdiviser l\'article) avec ses frais de transport. Suivez ici la réception (PUMP) et la livraison client.',
    tip: 'Le Directeur et les rôles supérieurs peuvent modifier ou supprimer une commande fournisseur si nécessaire.'
  },
  {
    minRole: 'employe',
    tab: 'tab-quotes',
    selector: '#tab-quotes .screen-header',
    title: 'Devis & Factures Proformas',
    body: 'Créez vos devis depuis le même écran Vendre (avec prix négociés), imprimez-les et convertissez-les en vente réelle en un clic dès que le client confirme.',
    tip: 'Un devis converti génère automatiquement la facture sans rien ressaisir.'
  },
  {
    minRole: 'employe',
    tab: 'tab-stock',
    selector: '#searchStockInput',
    title: 'Gestion des stocks, Doublons & Archivage',
    body: 'Filtrez par catégorie, par origine (Manuels / Initiaux) ou par statut (Actifs / Archivés). Les codes-barres et références sont pré-remplis automatiquement avec contrôle anti-doublons, photo compressée, provenance des carreaux et liaison multi-fournisseurs.',
    tip: 'Double-cliquez sur une ligne pour ouvrir la fiche article ; les Directeurs+ peuvent archiver un article sans perdre son historique.'
  },
  {
    minRole: 'employe',
    tab: 'tab-partners',
    selector: '#searchClientsInput',
    title: 'Clients, Code Promo Automatique & Crédits',
    body: 'Chaque client nominatif reçoit automatiquement un code promo personnel (PAR-...) lui permettant aussi de parrainer des ventes. Retrouvez ici leurs achats, crédits en cours et plans mensualités.',
    tip: 'Double-cliquez sur un client pour ouvrir sa fiche complète, sa carte QR de parrainage ou encaisser un reliquat.'
  },
  {
    minRole: 'commercial',
    tab: 'tab-commerciaux',
    selector: '#tab-commerciaux .screen-header',
    title: 'Commerciaux, Apporteurs & Commissions par Article',
    body: 'Suivez les apporteurs d\'affaires et clients parrains : les commissions sont négociées en FCFA par unité et par article (jamais un pourcentage fixe), saisissables pendant la vente ou après la vente depuis la Fiche Vente.',
    tip: 'Double-cliquez sur un commercial pour consulter ses ventes référées, sa carte QR ou régler ses commissions dues.'
  },
  {
    minRole: 'employe',
    tab: 'tab-suppliers',
    selector: '#searchSuppliersInput',
    title: 'Fournisseurs & Usines partenaires',
    body: 'Page dédiée aux fournisseurs et usines (King Steel, Socatral…) avec alerte automatique anti-doublons et liaison multi-articles. Double-cliquez sur un fournisseur pour voir ses articles et commandes.',
    tip: 'Vous pouvez lier plusieurs articles à un fournisseur et plusieurs fournisseurs à un même article.'
  },
  {
    minRole: 'employe',
    tab: 'tab-whatsapp',
    selector: '#waProductsPickerList',
    title: 'WhatsApp & Campagnes Commerciales',
    body: 'Cochez vos carreaux, tôles ou accessoires, envoyez le catalogue (+ photos) en 2 clics, lancez une campagne promo sur plusieurs contacts cochés et personnalisez vos messages par défaut.',
    tip: 'Tous vos textes par défaut sont modifiables durablement dans l\'onglet « Modèles & Messages par Défaut ».'
  },
  {
    minRole: 'directeur',
    tab: 'tab-dashboard',
    selector: '#tab-dashboard .screen-header',
    title: 'Tableau de Bord & Pilotage (Direction)',
    body: 'Suivez le chiffre d\'affaires, les marges, les top articles et la performance globale en FCFA. En tant que Directeur+, vous pouvez aussi modifier ou supprimer des ventes, commandes fournisseurs et dépenses de caisse, ainsi qu\'archiver des articles.',
    tip: 'Toutes les modifications sensibles sont enregistrées automatiquement dans le Journal d\'Audit.'
  },
  {
    minRole: 'directeur',
    tab: 'tab-settings',
    selector: '#hubCardReferentielsLink',
    title: 'Paramètres Société, Site Physique & Listes Déroulantes',
    body: 'Configurez l\'identité de la boutique, le logo, l\'e-mail, le site physique principal (lieu de stockage par défaut) et les 12 listes déroulantes configurables (dépôts, provenances carreaux, unités, comptes, modes de règlement…).',
    tip: 'Aucune liste n\'est figée : toute modification se répercute immédiatement partout.'
  },
  {
    minRole: 'partenaire',
    tab: 'tab-actionnariat',
    selector: '#tab-actionnariat .screen-header',
    title: 'Actionnariat & Contributions (Partenaires)',
    body: 'Suivez les apports de chaque actionnaire, le capital contribué cumulé, la répartition réelle vs attribuée et liez un actionnaire à un compte utilisateur existant si nécessaire.',
    tip: 'Un actionnaire non lié à un compte utilisateur actif ne peut pas se connecter.'
  },
  {
    minRole: 'partenaire',
    tab: 'tab-comptabilite',
    selector: '#tab-comptabilite .screen-header',
    title: 'Comptabilité Générale & Trésorerie (Partenaires)',
    body: 'Consultez les soldes par compte (Caisse, MTN MoMo, Orange Money, Banques), le grand livre des recettes/dépenses et exportez vos écritures en Excel.',
    tip: 'Basculez entre Comptabilité Générale et Vue Consolidée (avec apports actionnaires).'
  },
  {
    minRole: 'partenaire',
    tab: 'tab-audit',
    selector: '#tab-audit .screen-header',
    title: 'Journal d\'Audit & Traçabilité (Partenaires)',
    body: 'Consultez l\'historique horodaté de toutes les opérations critiques : connexions, ventes, modifications de stock, commandes, commissions, fournisseurs, clients, paramètres et comptes.',
    tip: 'Garantit une transparence totale entre associés.'
  },
  {
    minRole: 'partenaire',
    tab: 'tab-settings',
    selector: '#hubCardUsersLink',
    title: 'Gestion des Comptes Utilisateurs & Multi-Rôles',
    body: 'Créez, modifiez, désactivez ou réinitialisez les mots de passe des utilisateurs. Un même compte peut cumuler plusieurs rôles (ex. Actionnaire + Directeur) et dispose d\'un code acronyme vendeur discret pour les reçus.',
    tip: 'Double-cliquez sur un utilisateur dans la liste pour consulter son profil complet.'
  },
  {
    minRole: 'super_admin',
    tab: 'tab-settings',
    selector: '#hubCardPermissionsLink',
    title: 'Droits d\'Accès par Rôle (Super Admin uniquement)',
    body: 'En tant qu\'Administrateur Plateforme, cochez ou décochez précisément les permissions de chaque rôle (création/modification/suppression d\'articles, ventes, commandes, caisse, comptabilité, paramètres…).',
    tip: 'Toute modification s\'applique immédiatement aux utilisateurs concernés.'
  },
  {
    minRole: 'super_admin',
    tab: 'tab-caisse',
    selector: '#btnProfileAvatar',
    title: 'Prévisualiser une vue par rôle (Super Admin uniquement)',
    body: 'Cliquez sur votre avatar en haut à droite pour simuler la vue d\'un Directeur, Actionnaire, Employé ou Commercial tout en conservant votre compte Super Admin, puis revenez en 1 clic à votre Vue Globale.',
    tip: 'La visite complète est terminée ! Vous disposez de la maîtrise totale de la plateforme.'
  }
];

// 2. Catalogue des Mini-Guides Interactifs « Comment faire… ? » (filtrés par hiérarchie de rôles)
const HOWTO_INTERACTIVE_GUIDES = [
  {
    id: 'sell_negotiated',
    minRole: 'employe',
    category: 'Ventes & Comptoir',
    icon: 'fa-cart-shopping',
    title: 'Enregistrer une vente (panier, client & prix négocié)',
    desc: 'Ajouter des articles depuis la liste compacte, choisir ou créer un client et encaisser ou noter une avance.',
    keywords: 'vente vendre panier prix negocie detail gros encaisser facture client nouveau avance payer plus tard quantite',
    requiredTab: 'tab-pos',
    steps: [
      {
        tab: 'tab-pos',
        selector: '#posCatalogStickyHeader',
        title: 'Étape 1 : Rechercher dans « Article & Format »',
        body: 'Utilisez cette barre collante pour trouver vos articles par nom, format, catégorie ou scan code-barres. Sur mobile, la liste reste compacte (4 articles visibles) pour atteindre rapidement le panier.'
      },
      {
        tab: 'tab-pos',
        selector: '#tablePosCatalog',
        title: 'Étape 2 : Quantité + Prix (Détail/Gros) puis « + Panier »',
        body: 'Directement sur la ligne : ajustez la quantité (− / +), gardez le Prix Détail ou cliquez sur le raccourci Gros juste en dessous (ou tapez un prix négocié), puis cliquez sur « + Panier ».',
        tip: 'Vous restez sur la liste pour sélectionner d\'autres articles sans être coupé !'
      },
      {
        tab: 'tab-pos',
        selector: '#btnTopbarPosCart',
        title: 'Étape 3 : Descendre au Panier Encadré',
        body: 'Le compteur en haut à droite indique le nombre d\'articles dans le panier. Cliquez dessus une fois votre sélection terminée.'
      },
      {
        tab: 'tab-pos',
        selector: '#posCartCardSection',
        title: 'Étape 4 : Client (ou + Nouveau Client), Règlement & Validation',
        body: 'Choisissez le client en tête du panier — vous pouvez aussi cliquer sur « + Nouveau Client » directement dans la liste déroulante ! Choisissez le mode de règlement compact, saisissez le montant reçu (Encaisser / Enregistrer l\'Avance / Payer plus tard) et validez.'
      }
    ]
  },
  {
    id: 'commercial_commission',
    minRole: 'employe',
    category: 'Commerciaux & Parrainage',
    icon: 'fa-user-tie',
    title: 'Attribuer une commission par article (pendant ou après la vente)',
    desc: 'Utiliser un code promo commercial ou client parrain et fixer la commission en FCFA/unité par article.',
    keywords: 'commercial commission par article fcfa unite code promo parrain apres vente fiche vente payer apporteur',
    requiredTab: 'tab-pos',
    steps: [
      {
        tab: 'tab-pos',
        selector: '#btnTogglePosAdvancedOpts',
        beforeStep: () => {
          const wrap = document.getElementById('posAdvancedOptionsWrap');
          if (wrap && wrap.style.display === 'none' && typeof togglePosAdvancedOptions === 'function') {
            togglePosAdvancedOptions();
          }
        },
        title: 'Étape 1 : Ouvrir « Options (Code promo / Remise) »',
        body: 'En bas du panier, dépliez ce bloc discret pour saisir un code commercial ou sélectionner un client parrain (tous les clients nominatifs ont un code promo PAR-...).'
      },
      {
        tab: 'tab-pos',
        selector: '#posAdvancedOptionsWrap',
        beforeStep: () => {
          const wrap = document.getElementById('posAdvancedOptionsWrap');
          if (wrap && wrap.style.display === 'none' && typeof togglePosAdvancedOptions === 'function') {
            togglePosAdvancedOptions();
          }
        },
        title: 'Étape 2 : Saisir la commission en FCFA par unité sur chaque article',
        body: 'Dès qu\'un code promo est reconnu, une case discrète « Comm./u (F) » apparaît sur chaque ligne d\'article du panier (ex: 200 F / carton). Aucun pourcentage fixe : vous saisissez le montant négocié par article.',
        tip: 'Aucun résumé nominatif ne s\'affiche dans le panier pour rester discret devant le client.'
      },
      {
        tab: 'tab-sales-history',
        selector: '#tab-sales-history .screen-header',
        title: 'Étape 3 : Ajouter ou modifier la commission APRÈS la vente',
        body: 'Si le client est déjà parti avec son reçu, ouvrez la Fiche Vente (double-clic depuis Caisse ou Historique Ventes) et utilisez le bloc « Commercial / Commission par article » pour rattacher le code promo et les montants par article.'
      },
      {
        tab: 'tab-commerciaux',
        selector: '#tab-commerciaux .screen-header',
        title: 'Étape 4 : Suivre et payer les commissions dues',
        body: 'Sur la page Commerciaux & Apporteurs, retrouvez le cumul des commissions générées, payées et dues, puis cliquez sur « Payer » pour enregistrer le versement en comptabilité.'
      }
    ]
  },
  {
    id: 'supplier_order_transport',
    minRole: 'employe',
    category: 'Ventes & Commandes',
    icon: 'fa-truck-moving',
    title: 'Enregistrer une avance & commander chez le fournisseur (+ transport)',
    desc: 'Gérer une vente hors-stock, envoyer la commande complète à l\'usine avec transport et suivre la livraison.',
    keywords: 'avance commande fournisseur usine transport rupture stock reception livrer marge',
    requiredTab: 'tab-orders',
    steps: [
      {
        tab: 'tab-pos',
        selector: '#posCartCardSection',
        title: 'Étape 1 : Enregistrer la vente ou l\'avance du client',
        body: 'Composez le panier du client, saisissez le montant de son avance (le bouton passe automatiquement à « Enregistrer l\'Avance », ou « Payer plus tard » si 0 F). L\'œil Revolut permet de vérifier votre marge potentielle en toute discrétion.'
      },
      {
        tab: 'tab-orders',
        selector: '#tab-orders .screen-header',
        title: 'Étape 2 : Dispatch Fournisseur + Transport (sans subdiviser)',
        body: 'Si un article manque en stock, l\'écran suivant propose de commander la quantité complète chez le fournisseur choisi (sans diviser la ligne), en saisissant le prix d\'achat, l\'avance versée et les frais de transport.',
        tip: 'Vous pouvez aussi créer ou modifier une commande fournisseur directement depuis cette page Commandes.'
      },
      {
        tab: 'tab-orders',
        selector: '#tbodySupplierOrdersList',
        title: 'Étape 3 : Réceptionner, notifier sur WhatsApp et livrer',
        body: 'À l\'arrivée de la marchandise, réceptionnez la commande pour mettre à jour le stock et le PUMP, prévenez le client en 1 clic sur WhatsApp puis marquez la vente comme livrée.'
      }
    ]
  },
  {
    id: 'tile_calculator',
    category: 'Ventes & Comptoir',
    icon: 'fa-calculator',
    title: 'Calculer la surface d\'un carreau (m² → cartons)',
    desc: 'Convertir instantanément la surface d\'une pièce en nombre exact de cartons.',
    keywords: 'calculatrice calcul surface carreau carreaux m2 metre carre carton cartons format',
    requiredTab: 'tab-pos',
    steps: [
      {
        tab: 'tab-pos',
        selector: '#btnToggleCalc',
        beforeStep: () => {
          const box = document.getElementById('boxTileCalculator');
          if (box && box.style.display === 'none' && typeof toggleTileCalculator === 'function') {
            toggleTileCalculator();
          }
        },
        title: 'Étape 1 : Ouvrir la Calculatrice Carreaux',
        body: 'Depuis la page Vendre, cliquez sur ce bouton « Calculatrice Carreaux (m² → Cartons) » pour déplier l\'outil.'
      },
      {
        tab: 'tab-pos',
        selector: '#calcSurfaceM2',
        beforeStep: () => {
          const box = document.getElementById('boxTileCalculator');
          if (box && box.style.display === 'none' && typeof toggleTileCalculator === 'function') {
            toggleTileCalculator();
          }
        },
        title: 'Étape 2 : Saisir la surface du client (en m²)',
        body: 'Entrez la surface totale demandée par le client ou le maçon (ex: 45 m² pour un salon).'
      },
      {
        tab: 'tab-pos',
        selector: '#calcFormatSelect',
        title: 'Étape 3 : Choisir le format du carreau',
        body: 'Sélectionnez le format choisi (60x60, 40x40, 30x60 faïence, 30x30…). Vous pouvez ajouter d\'autres formats dans Paramètres → Listes & Référentiels.'
      },
      {
        tab: 'tab-pos',
        selector: '#calcResultDisplay',
        title: 'Étape 4 : Lire le nombre de cartons à vendre',
        body: 'Le résultat affiche immédiatement le nombre exact de cartons à prévoir (marge de coupe incluse) que vous pouvez reporter directement dans le panier !'
      }
    ]
  },
  {
    id: 'create_quote',
    category: 'Ventes & Comptoir',
    icon: 'fa-file-invoice',
    title: 'Créer un devis proforma (et le convertir en vente)',
    desc: 'Préparer une proforma depuis l\'écran Vendre puis la suivre dans Devis.',
    keywords: 'devis proforma offre prix negocie convertir transformer vente',
    requiredTab: 'tab-quotes',
    steps: [
      {
        tab: 'tab-quotes',
        selector: '#tab-quotes .screen-header',
        title: 'Étape 1 : Lancer la création de devis',
        body: 'Depuis l\'onglet Devis, cliquez sur « + Nouveau Devis » : vous êtes redirigé directement sur l\'écran Vendre en « Mode Création de Devis ».'
      },
      {
        tab: 'tab-pos',
        selector: '#tablePosCart',
        title: 'Étape 2 : Composer le devis comme une vente',
        body: 'Ajoutez vos articles, choisissez le client, saisissez les prix négociés puis cliquez sur « Enregistrer en Devis » en bas du panier.'
      },
      {
        tab: 'tab-quotes',
        selector: '#tableQuotes',
        title: 'Étape 3 : Imprimer ou convertir en vente',
        body: 'Votre devis apparaît ici. Vous pouvez l\'imprimer/partager au client et, dès qu\'il valide, cliquer sur le bouton de conversion pour le transformer en vente réelle sans rien ressaisir !'
      }
    ]
  },
  {
    id: 'add_product',
    category: 'Stock & Catalogue',
    icon: 'fa-cube',
    title: 'Ajouter un nouvel article (photo, provenance & anti-doublons)',
    desc: 'Créer un produit avec code pré-rempli, photo compressée, provenance carreaux et fournisseurs liés.',
    keywords: 'ajouter article produit creer stock photo image carreau provenance camerounais italien chinois code barre reference doublon',
    requiredTab: 'tab-stock',
    steps: [
      {
        tab: 'tab-stock',
        selector: '#tab-stock [onclick*="openNewProductModal"]',
        title: 'Étape 1 : Cliquer sur « + Nouvel Article »',
        body: 'Sur la page Gestion des stocks, cliquez sur ce bouton pour ouvrir la fiche de création d\'article.'
      },
      {
        tab: 'tab-stock',
        selector: '#stockCategoryFilterSelect',
        title: 'Étape 2 : Remplir la fiche (Format, Code auto, Photo & Provenance)',
        body: 'Saisissez le nom et le format : le code-barres et la référence interne se pré-remplissent automatiquement (modifiables, avec blocage en cas de doublon). Ajoutez la photo compressée, la provenance (si carreaux), les fournisseurs et vos prix.',
        tip: 'La marge (Vente − Achat) s\'affiche automatiquement pendant votre saisie.'
      },
      {
        tab: 'tab-stock',
        selector: '#tableStockInventory',
        title: 'Étape 3 : Consulter la fiche complète ou filtrer',
        body: 'Votre article est filtrable par Catégorie, Origine (Manuels / Initiaux) et Statut (Actifs / Archivés). Double-cliquez sur sa ligne pour ouvrir sa fiche complète.'
      }
    ]
  },
  {
    id: 'stock_entry',
    category: 'Stock & Catalogue',
    icon: 'fa-boxes-packing',
    title: 'Enregistrer une entrée de stock (BL fournisseur)',
    desc: 'Réceptionner une livraison fournisseur avec recalcul automatique du PUMP.',
    keywords: 'entree stock reception approvisionnement bl bon livraison fournisseur pump prix achat',
    requiredTab: 'tab-stock',
    steps: [
      {
        tab: 'tab-stock',
        selector: '#tab-stock [onclick*="openStockEntryModal"]',
        title: 'Étape 1 : Ouvrir « Entrée de Stock »',
        body: 'Cliquez sur ce bouton vert dès qu\'un camion ou un fournisseur livre de la marchandise en boutique ou au dépôt.'
      },
      {
        tab: 'tab-stock',
        selector: '#tableStockInventory',
        title: 'Étape 2 : Renseigner l\'article, la quantité et le prix BL',
        body: 'Choisissez l\'article, la quantité reçue, le prix d\'achat unitaire sur le BL, le fournisseur et le lieu de stockage. L\'application simule et met à jour automatiquement votre coût moyen (PUMP) et votre stock !'
      }
    ]
  },
  {
    id: 'archive_and_edit',
    minRole: 'directeur',
    category: 'Stock & Direction',
    icon: 'fa-box-archive',
    title: 'Archiver un article ou modifier une vente / commande (Direction+)',
    desc: 'Retirer un article du catalogue actif sans casser les historiques, et corriger une vente, commande ou dépense.',
    keywords: 'archiver restaurer article modifier supprimer vente commande depense directeur correction',
    requiredTab: 'tab-stock',
    steps: [
      {
        tab: 'tab-stock',
        selector: '#stockArchiveFilterSelect',
        title: 'Étape 1 : Archiver ou restaurer un article',
        body: 'Depuis le tableau de stock ou la fiche d\'un article, cliquez sur « Archiver » : l\'article disparaît de Vendre et du stock actif tout en restant intact dans les anciennes factures. Utilisez ce filtre « Actifs / Archivés / Tous » pour le retrouver ou le restaurer.'
      },
      {
        tab: 'tab-sales-history',
        selector: '#tab-sales-history .screen-header',
        title: 'Étape 2 : Modifier ou supprimer une vente / commande / dépense',
        body: 'En tant que Directeur ou rôle supérieur, ouvrez une Fiche Vente, une commande fournisseur ou l\'onglet Trésorerie & Dépenses de la Caisse pour corriger les montants, quantités, frais de transport ou supprimer une saisie erronée (chaque action est auditée).'
      }
    ]
  },
  {
    id: 'add_supplier',
    category: 'Tiers & Partenaires',
    icon: 'fa-industry',
    title: 'Ajouter un fournisseur et ouvrir sa fiche',
    desc: 'Enregistrer une usine ou un fournisseur avec contrôle automatique des doublons.',
    keywords: 'fournisseur usine ajouter creer doublon fiche king steel socatral',
    requiredTab: 'tab-suppliers',
    steps: [
      {
        tab: 'tab-suppliers',
        selector: '#tab-suppliers [onclick*="openQuickSupplierModal"]',
        title: 'Étape 1 : Créer un nouveau fournisseur',
        body: 'Sur la page Fournisseurs & Usines, cliquez sur ce bouton. Remplissez le nom, la spécialité, le téléphone et la ville.',
        tip: 'Si un fournisseur avec le même nom ou téléphone existe déjà, une alerte vous prévient avant d\'enregistrer.'
      },
      {
        tab: 'tab-suppliers',
        selector: '#tableSuppliers',
        title: 'Étape 2 : Ouvrir la fiche fournisseur',
        body: 'Double-cliquez sur une ligne (ou cliquez sur le nom du fournisseur n\'importe où dans l\'app) pour ouvrir sa fiche dédiée avec ses articles et commandes.'
      }
    ]
  },
  {
    id: 'add_client_credit',
    category: 'Tiers & Partenaires',
    icon: 'fa-users',
    title: 'Ajouter un client, voir son code promo et gérer ses crédits',
    desc: 'Créer un client (téléphone + e-mail optionnel), consulter sa fiche, son code promo auto et ses crédits.',
    keywords: 'client ajouter creer email credit mensualite remboursement fiche parrainage code promo',
    requiredTab: 'tab-partners',
    steps: [
      {
        tab: 'tab-partners',
        selector: '#tab-partners [onclick*="openQuickClientModal"]',
        title: 'Étape 1 : Ajouter un client (avec code promo automatique)',
        body: 'Cliquez ici pour enregistrer un nouveau client (ou directement via « + Nouveau Client » dans le menu déroulant de la page Vendre). Un code promo personnel PAR-... lui est généré automatiquement.'
      },
      {
        tab: 'tab-partners',
        selector: '#tableClients',
        title: 'Étape 2 : Consulter la fiche détaillée du client',
        body: 'Double-cliquez sur une ligne client pour voir toutes ses ventes, ses crédits en cours, son code promo personnel, sa carte QR de parrainage et ses coordonnées.'
      },
      {
        tab: 'tab-partners',
        selector: '#btnSubtabCredits',
        title: 'Étape 3 : Suivre et encaisser les crédits & mensualités',
        body: 'Basculez sur « Crédits Clients » ou « Mensualités » pour voir qui doit régler et enregistrer un encaissement en 1 clic (automatiquement comptabilisé dans l\'Encaissé du Jour).'
      }
    ]
  },
  {
    id: 'daily_cash',
    category: 'Caisse & Trésorerie',
    icon: 'fa-cash-register',
    title: 'Piloter la Caisse du Jour, les restes à solder et les dépenses',
    desc: 'Lire le tableau synthétique 6 KPI, encaisser un reste à solder et saisir une dépense ou la clôture.',
    keywords: 'caisse ouvrir cloturer depense docker carburant especes momo orange money solde reste a solder encaisse vendu',
    requiredTab: 'tab-caisse',
    steps: [
      {
        tab: 'tab-caisse',
        selector: '#caisseDailySummaryCard',
        title: 'Étape 1 : Lire la synthèse financière du jour',
        body: 'Ces 6 cartes affichent en direct ce qui est Encaissé Aujourd\'hui (ventes + mensualités + crédits), Vendu Aujourd\'hui, Commandes Fournisseurs & Transport, Achat Matériel Vendu, Reste à Solder Clients et Reste en Caisse (+ Marge masquable).'
      },
      {
        tab: 'tab-caisse',
        selector: '#caisseTabBtnPending',
        beforeStep: () => { if (typeof switchCaisseDetailTab === 'function') switchCaisseDetailTab('pending'); },
        title: 'Étape 2 : Suivre les Restes à Solder Clients',
        body: 'Cet onglet regroupe toutes les factures en attente de solde ou avances clients pour encaisser un complément ou relancer le client sur WhatsApp en 1 clic.'
      },
      {
        tab: 'tab-caisse',
        selector: '#caisseTabBtnTreasury',
        beforeStep: () => { if (typeof switchCaisseDetailTab === 'function') switchCaisseDetailTab('treasury'); },
        title: 'Étape 3 : Contrôler Espèces / MoMo / OM, Dépenses & Clôture',
        body: 'Vérifiez ici le tiroir espèces, MTN MoMo, Orange Money et vos petites dépenses journalières (dockers, carburant, transport…), puis effectuez la clôture en fin de journée.'
      }
    ]
  },
  {
    id: 'whatsapp_catalog',
    category: 'Communication WhatsApp',
    icon: 'fa-comments',
    title: 'Envoyer un catalogue ou une campagne promo WhatsApp',
    desc: 'Sélectionner des carreaux/tôles, joindre les photos ou lancer un envoi multi-contacts.',
    keywords: 'whatsapp catalogue photo carreaux toles campagne promo pub message modele envoyer',
    requiredTab: 'tab-whatsapp',
    steps: [
      {
        tab: 'tab-whatsapp',
        selector: '#waProductsPickerList',
        beforeStep: () => { if (typeof switchWhatsappSubtab === 'function') switchWhatsappSubtab('catalog'); },
        title: 'Étape 1 : Cocher les produits à proposer',
        body: 'Utilisez les boutons rapides (« Tous les Carreaux », « Toutes les Tôles », « En stock ») et le filtre de provenance pour sélectionner exactement les articles demandés par le client.'
      },
      {
        tab: 'tab-whatsapp',
        selector: '#waCatalogMessageBox',
        title: 'Étape 2 : Vérifier le message et envoyer (+ Photos)',
        body: 'Le message WhatsApp est prêt ! Sélectionnez le client au-dessus puis cliquez sur « Envoyer sur WhatsApp » ou « Partager + Photos ».'
      },
      {
        tab: 'tab-whatsapp',
        selector: '#btnWaSubtabCampaign',
        title: 'Étape 3 : Campagnes Pub & Promo multi-contacts',
        body: 'Dans l\'onglet « Campagnes Pub & Promo », cochez plusieurs destinataires puis cliquez sur « Lancer l\'envoi WhatsApp aux sélectionnés » pour les enchaîner en 1 clic.'
      },
      {
        tab: 'tab-whatsapp',
        selector: '#btnWaSubtabConfig',
        title: 'Étape 4 : Personnaliser vos textes par défaut',
        body: 'Ici vous pouvez modifier et sauvegarder en base tous vos messages par défaut (en-tête catalogue, campagnes et modèles rapides).'
      }
    ]
  },
  {
    id: 'settings_lists',
    minRole: 'directeur',
    category: 'Paramètres & Configuration',
    icon: 'fa-sliders',
    title: 'Modifier le site physique et les listes déroulantes',
    desc: 'Adapter les dépôts, provenances de carreaux, unités, comptes et modes de règlement.',
    keywords: 'parametres site physique depot stockage liste deroulante referentiel unite provenance compte',
    requiredTab: 'tab-settings',
    steps: [
      {
        tab: 'tab-settings',
        selector: '#tab-settings a[href="/parametres-societe"]',
        title: 'Étape 1 : Identité, Logo, E-mail & Site Physique',
        body: 'Ouvrez « Identité Société & Fiscalité » pour renseigner le nom, le logo, le téléphone, l\'e-mail et le site physique principal (utilisé par défaut pour le stock et les reçus).'
      },
      {
        tab: 'tab-settings',
        selector: '#hubCardReferentielsLink',
        title: 'Étape 2 : Listes, Dépôts & Référentiels centralisés',
        body: 'Ouvrez cette page pour ajouter, renommer ou supprimer n\'importe quelle option des 12 menus déroulants de l\'application (lieux de stockage, provenances carreaux, unités, comptes, motifs…).'
      }
    ]
  },
  {
    id: 'finance_partners',
    minRole: 'partenaire',
    category: 'Direction & Actionnariat',
    icon: 'fa-handshake',
    title: 'Suivre l\'Actionnariat, la Comptabilité et l\'Audit',
    desc: 'Gérer les contributions des partenaires, les comptes de trésorerie, les utilisateurs et le journal d\'audit.',
    keywords: 'actionnaire partenaire part sociale comptabilite tresorerie banque audit utilisateur role',
    requiredTab: 'tab-actionnariat',
    steps: [
      {
        tab: 'tab-actionnariat',
        selector: '#tab-actionnariat .screen-header',
        title: 'Étape 1 : Actionnaires & Contributions',
        body: 'Ajoutez ou modifiez les actionnaires (liés ou non à un compte utilisateur) et suivez le capital contribué cumulé ainsi que les parts.'
      },
      {
        tab: 'tab-comptabilite',
        selector: '#tab-comptabilite .screen-header',
        title: 'Étape 2 : Comptabilité & Soldes de trésorerie',
        body: 'Vérifiez l\'état des comptes (Caisse, MTN MoMo, Orange Money, Banques) et enregistrez vos opérations de charges ou recettes.'
      },
      {
        tab: 'tab-audit',
        selector: '#tab-audit .screen-header',
        title: 'Étape 3 : Contrôle dans le Journal d\'Audit',
        body: 'Retrouvez ici la trace horodatée de chaque action sensible effectuée par les utilisateurs.'
      }
    ]
  },
  {
    id: 'admin_permissions_preview',
    minRole: 'super_admin',
    category: 'Administration Plateforme (Super Admin)',
    icon: 'fa-user-lock',
    title: 'Configurer les Droits d\'Accès & Prévisualiser les rôles',
    desc: 'Définir les permissions de chaque rôle et tester l\'interface vue par un Directeur, Actionnaire ou Employé.',
    keywords: 'super admin droit acces permission matrice role previsualiser basculer vue profil',
    requiredTab: 'tab-settings',
    steps: [
      {
        tab: 'tab-settings',
        selector: '#hubCardPermissionsLink',
        title: 'Étape 1 : Matrice des Droits d\'Accès par Rôle',
        body: 'Ouvrez cette page (réservée au Super Admin) pour cocher ou décocher exactement ce que chaque rôle peut voir, créer, modifier ou supprimer.'
      },
      {
        tab: 'tab-caisse',
        selector: '#btnProfileAvatar',
        title: 'Étape 2 : Prévisualiser la vue d\'un autre rôle',
        body: 'Cliquez sur votre avatar en haut à droite → « Prévisualiser une vue par rôle » pour voir l\'application comme un Directeur, un Actionnaire ou un Employé sans quitter votre compte Super Admin.'
      }
    ]
  }
];

// 3. Hotspots discrets (points pulsants contextuels)
const INTERACTIVE_HOTSPOTS_DEF = [
  {
    id: 'hs_calc',
    anchorSelector: '#btnToggleCalc',
    mode: 'after',
    title: 'Astuce : Calculatrice m² → Cartons',
    text: 'Un client vous donne une surface en m² ? Cliquez ici pour calculer instantanément le nombre de cartons de carreaux nécessaires.',
    guideId: 'tile_calculator'
  },
  {
    id: 'hs_pos_client',
    anchorSelector: '#tab-pos label[for="posClientSelect"], #tab-pos .pos-client-label-anchor',
    fallbackSelector: '#posClientSelect',
    mode: 'after',
    title: 'Astuce : Recherche multi-tiers & + Nouveau Client',
    text: 'Tapez un nom ou un téléphone parmi Clients, Fournisseurs et Commerciaux, ou créez un « + Nouveau Client » directement depuis la liste déroulante.',
    guideId: 'sell_negotiated'
  },
  {
    id: 'hs_pos_comm',
    anchorSelector: '#btnTogglePosAdvancedOpts',
    mode: 'after',
    title: 'Astuce : Commission par article (FCFA/unité)',
    text: 'Dépliez ce bloc pour saisir un code promo commercial ou client parrain et indiquer la commission par article (également modifiable après la vente sur la Fiche Vente).',
    guideId: 'commercial_commission'
  },
  {
    id: 'hs_stock_dblclick',
    anchorSelector: '#stockArchiveFilterSelect',
    mode: 'after',
    title: 'Astuce : Fiche Article & Archivage',
    text: 'Double-cliquez sur une ligne pour ouvrir la fiche article (photo, mouvements, fournisseurs). Les Directeurs+ peuvent archiver un article sans perdre son historique.',
    guideId: 'add_product'
  },
  {
    id: 'hs_wa_catalog',
    anchorSelector: '#waSelectedProductsBadge',
    mode: 'after',
    title: 'Astuce : Envoi Catalogue 2 clics',
    text: 'Utilisez les boutons de famille (« Tous les Carreaux », « Toutes les Tôles ») et le filtre de provenance, puis cliquez sur « Partager + Photos ».',
    guideId: 'whatsapp_catalog'
  },
  {
    id: 'hs_ref_lists',
    anchorSelector: '#hubReferentielsCountBadge',
    mode: 'after',
    title: 'Astuce : Listes 100 % configurables',
    text: 'Aucune valeur n\'est figée : vous pouvez modifier ici les lieux de stockage, provenances de carreaux, unités, modes de règlement et comptes.',
    guideId: 'settings_lists'
  }
];

function getGuideLocalKey(uid) {
  return `gm_guide_state_${uid || 'anon'}`;
}

function getGuideSessionPostponeKey(uid) {
  return `gm_guide_postponed_${uid || 'anon'}`;
}

function readLocalGuideState(uid) {
  try {
    const raw = localStorage.getItem(getGuideLocalKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeLocalGuideState(uid, stateObj) {
  try {
    localStorage.setItem(getGuideLocalKey(uid), JSON.stringify(stateObj));
  } catch (_) {}
}

function isGuidePostponedInBrowserSession(uid) {
  try {
    return sessionStorage.getItem(getGuideSessionPostponeKey(uid)) === '1';
  } catch (_) {
    return false;
  }
}

function markGuidePostponedInBrowserSession(uid) {
  guidePostponedThisSession = true;
  try {
    sessionStorage.setItem(getGuideSessionPostponeKey(uid), '1');
  } catch (_) {}
}

function initInteractiveGuideForCurrentUser() {
  if (!currentUser) return;
  const uid = currentUser.id || currentUser.username || 'user';
  const dbGs = (currentUser.guide_state && typeof currentUser.guide_state === 'object') ? currentUser.guide_state : {};
  const locGs = readLocalGuideState(uid) || {};

  // Fusionner DB + localStorage : si l'un des deux indique terminé/masqué, on ne réaffiche plus automatiquement
  userGuideState = {
    completed_onboarding: Boolean(dbGs.completed_onboarding || locGs.completed_onboarding),
    dismissed_onboarding: Boolean(dbGs.dismissed_onboarding || locGs.dismissed_onboarding),
    last_step_index: Math.max(parseInt(dbGs.last_step_index, 10) || 0, parseInt(locGs.last_step_index, 10) || 0),
    completed_guides: [...new Set([
      ...(Array.isArray(dbGs.completed_guides) ? dbGs.completed_guides : []),
      ...(Array.isArray(locGs.completed_guides) ? locGs.completed_guides : [])
    ])],
    show_hotspots: (dbGs.show_hotspots === false || locGs.show_hotspots === false) ? false : true
  };
  writeLocalGuideState(uid, userGuideState);

  applyHotspotsVisibilityClass();
  installInteractiveHotspots();

  const postponed = guidePostponedThisSession || isGuidePostponedInBrowserSession(uid);

  // Afficher l'écran d'accueil uniquement à la 1re connexion (jamais après "Plus tard", "Ne plus afficher", visite déjà commencée/terminée, ou aperçu Super Admin)
  if (
    !userGuideState.completed_onboarding &&
    !userGuideState.dismissed_onboarding &&
    !postponed &&
    userGuideState.last_step_index === 0 &&
    !isPreviewingRole()
  ) {
    setTimeout(() => {
      if (!currentUser || document.body.classList.contains('auth-locked')) return;
      if (isGuidePostponedInBrowserSession(uid)) return;
      openGuideWelcomeModal();
    }, 650);
  }
}

async function persistGuideStatePatch(patch) {
  userGuideState = { ...userGuideState, ...patch };
  const uid = (currentUser && (currentUser.id || currentUser.username)) || 'user';
  writeLocalGuideState(uid, userGuideState);
  if (currentUser) {
    currentUser.guide_state = { ...userGuideState };
  }
  try {
    await api('/api/auth/guide-state', 'PUT', userGuideState);
  } catch (err) {
    console.warn('Guide state save warning:', err);
  }
}

function openGuideWelcomeModal() {
  const modal = document.getElementById('modalGuideWelcome');
  if (!modal) return;
  const titleEl = document.getElementById('guideWelcomeTitle');
  const subEl = document.getElementById('guideWelcomeSubtitle');
  const firstName = (currentUser && currentUser.name) ? currentUser.name.split(' ')[0] : '';
  if (titleEl) titleEl.innerText = `Bienvenue${firstName ? ' ' + firstName : ''} sur ${getCompanyDisplayName()} !`;
  if (subEl) {
    const roleMeta = getRoleDisplayMeta(getEffectiveViewRole());
    subEl.innerHTML = `Pour faciliter votre prise en main en tant que <strong>${escapeHtml(roleMeta.label)}</strong>, une <strong>visite interactive pas-à-pas</strong> vous présente les écrans utiles à votre poste.`;
  }
  modal.style.display = 'flex';
}

function postponeOnboardingTour() {
  const uid = (currentUser && (currentUser.id || currentUser.username)) || 'user';
  markGuidePostponedInBrowserSession(uid);
  const modal = document.getElementById('modalGuideWelcome');
  if (modal) modal.style.display = 'none';
}

async function dismissOnboardingTourForever() {
  const uid = (currentUser && (currentUser.id || currentUser.username)) || 'user';
  markGuidePostponedInBrowserSession(uid);
  const modal = document.getElementById('modalGuideWelcome');
  if (modal) modal.style.display = 'none';
  await persistGuideStatePatch({ dismissed_onboarding: true });
  showAppToast('Guide masqué', 'Vous pourrez toujours relancer la visite ou un mini-guide via le bouton « Guide & Aide » en haut.', 'info', 4000);
}

function getAccessibleOnboardingSteps() {
  return FULL_ONBOARDING_STEPS.filter(step => canUserSeeGuideItem(step));
}

function startFullOnboardingTour(startIndex = 0) {
  const welcomeModal = document.getElementById('modalGuideWelcome');
  if (welcomeModal) welcomeModal.style.display = 'none';
  closeInteractiveHelpCenter();
  closeHotspotPopover();

  const steps = getAccessibleOnboardingSteps();
  if (!steps.length) {
    showAppToast('Visite indisponible', 'Aucune étape n\'est accessible pour ce rôle.', 'info');
    return;
  }
  activeTourMode = 'onboarding';
  activeTourSteps = steps;
  activeTourIndex = Math.max(0, Math.min(startIndex, steps.length - 1));
  renderActiveSpotlightStep();
}

function resumeOnboardingTour() {
  startFullOnboardingTour(userGuideState.last_step_index || 0);
}

function startHowToGuide(guideId) {
  const guide = HOWTO_INTERACTIVE_GUIDES.find(g => g.id === guideId);
  if (!guide) return;
  if (!canUserSeeGuideItem(guide)) {
    showAppToast('Accès restreint', 'Votre rôle actuel ne dispose pas de l\'accès à cette section.', 'warning');
    return;
  }
  closeInteractiveHelpCenter();
  closeHotspotPopover();
  const steps = (guide.steps || []).filter(s => canUserSeeGuideItem(s));
  if (!steps.length) return;
  activeTourMode = guide.id;
  activeTourSteps = steps;
  activeTourIndex = 0;
  renderActiveSpotlightStep();
}

function renderActiveSpotlightStep() {
  const layer = document.getElementById('guideSpotlightLayer');
  if (!layer || !activeTourSteps.length) return;
  const step = activeTourSteps[activeTourIndex];
  if (!step) {
    finishSpotlightTour();
    return;
  }

  // Naviguer automatiquement sur le bon écran si nécessaire
  if (step.tab) {
    const activePane = document.querySelector('.tab-pane.active');
    if (!activePane || activePane.id !== step.tab) {
      switchTab(step.tab);
    }
  }
  if (typeof step.beforeStep === 'function') {
    try { step.beforeStep(); } catch (_) {}
  }

  layer.style.display = 'block';

  // Mettre à jour le texte de la bulle
  const total = activeTourSteps.length;
  const stepNum = activeTourIndex + 1;
  document.getElementById('guideStepBadge').innerText = `Étape ${stepNum} / ${total}`;
  document.getElementById('guideProgressFill').style.width = `${Math.round((stepNum / total) * 100)}%`;
  document.getElementById('guideStepTitle').innerText = step.title || '';
  document.getElementById('guideStepBody').innerText = step.body || '';

  const tipEl = document.getElementById('guideStepTip');
  if (tipEl) {
    if (step.tip) {
      tipEl.innerHTML = `<i class="fa-solid fa-lightbulb" style="color:#0284c7; margin-right:5px;"></i> ${escapeHtml(step.tip)}`;
      tipEl.style.display = 'block';
    } else {
      tipEl.style.display = 'none';
    }
  }

  const btnPrev = document.getElementById('btnGuidePrev');
  const btnSkip = document.getElementById('btnGuideSkipStep');
  const btnNext = document.getElementById('btnGuideNext');
  if (btnPrev) btnPrev.disabled = (activeTourIndex === 0);
  if (btnSkip) btnSkip.style.display = (activeTourIndex >= total - 1) ? 'none' : 'inline-flex';
  if (btnNext) {
    btnNext.innerHTML = (activeTourIndex >= total - 1)
      ? '<i class="fa-solid fa-check"></i> Terminer'
      : 'J\'ai compris · Suivant <i class="fa-solid fa-arrow-right"></i>';
  }

  // Sauvegarder la position en cours pour reprise si visite A→Z
  if (activeTourMode === 'onboarding') {
    userGuideState.last_step_index = activeTourIndex;
  }

  // Laisser le DOM se stabiliser après switchTab puis positionner le spotlight
  setTimeout(() => positionSpotlightOnTarget(step.selector), 140);
}

function positionSpotlightOnTarget(selector) {
  const hl = document.getElementById('guideSpotlightHighlight');
  const pop = document.getElementById('guideSpotlightPopover');
  if (!hl || !pop) return;

  let targetEl = null;
  if (selector) {
    try { targetEl = document.querySelector(selector); } catch (_) {}
  }
  // Si le champ est un <select> remplacé par SearchableSelectManager, cibler son wrapper visible
  if (targetEl && targetEl.tagName === 'SELECT') {
    const rTest = targetEl.getBoundingClientRect();
    if (rTest.width === 0 || rTest.height === 0) {
      const wrap = targetEl.closest('.ss-wrapper') || targetEl.parentElement?.querySelector('.ss-wrapper') || targetEl.parentElement;
      if (wrap) targetEl = wrap;
    }
  }

  // Vérifier si l'élément est réellement visible à l'écran
  let rect = null;
  if (targetEl) {
    const r = targetEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      rect = targetEl.getBoundingClientRect();
    }
  }

  const applyPositions = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popRect = pop.getBoundingClientRect();
    const popW = popRect.width || Math.min(390, vw - 24);
    const popH = popRect.height || 230;

    if (targetEl) {
      const r2 = targetEl.getBoundingClientRect();
      if (r2.width > 0 && r2.height > 0) rect = r2;
    }

    if (!rect) {
      hl.classList.add('is-centered');
      pop.style.left = `${Math.max(12, Math.round((vw - popW) / 2))}px`;
      pop.style.top = `${Math.max(16, Math.round((vh - popH) / 2))}px`;
      return;
    }

    hl.classList.remove('is-centered');
    const pad = 6;
    const top = Math.max(4, rect.top - pad);
    const left = Math.max(4, rect.left - pad);
    const width = Math.min(vw - 8, rect.width + pad * 2);
    const height = Math.min(vh - 8, rect.height + pad * 2);

    hl.style.top = `${top}px`;
    hl.style.left = `${left}px`;
    hl.style.width = `${width}px`;
    hl.style.height = `${height}px`;

    // Position intelligente de la bulle (en dessous, sinon au-dessus, sinon en bas de l'écran)
    let popLeft = Math.max(12, Math.min(left, vw - popW - 12));
    let popTop;
    const spaceBelow = vh - (top + height);
    const spaceAbove = top;

    if (spaceBelow >= popH + 18) {
      popTop = top + height + 14;
    } else if (spaceAbove >= popH + 18) {
      popTop = top - popH - 14;
    } else {
      popTop = Math.max(12, vh - popH - 14);
      popLeft = Math.max(12, Math.round((vw - popW) / 2));
    }

    pop.style.left = `${Math.round(popLeft)}px`;
    pop.style.top = `${Math.round(popTop)}px`;
  };

  applyPositions();
  setTimeout(applyPositions, 260);
}

function nextSpotlightStep(isSkipped = false) {
  if (activeTourIndex + 1 >= activeTourSteps.length) {
    finishSpotlightTour();
    return;
  }
  activeTourIndex += 1;
  renderActiveSpotlightStep();
}

function prevSpotlightStep() {
  if (activeTourIndex <= 0) return;
  activeTourIndex -= 1;
  renderActiveSpotlightStep();
}

async function finishSpotlightTour() {
  const finishedMode = activeTourMode;
  closeSpotlightTour(false);

  if (finishedMode === 'onboarding') {
    await persistGuideStatePatch({ completed_onboarding: true, last_step_index: 0 });
    showAppToast('Visite guidée terminée', 'Vous connaissez maintenant l\'essentiel de l\'application. Le bouton « Guide & Aide » reste disponible à tout moment.', 'success', 4500);
  } else if (finishedMode) {
    const nextDone = [...new Set([...(userGuideState.completed_guides || []), finishedMode])];
    await persistGuideStatePatch({ completed_guides: nextDone });
    showAppToast('Guide terminé', 'Vous pouvez retrouver tous les autres mini-guides dans « Guide & Aide ».', 'success', 3500);
  }
}

function closeSpotlightTour(saveResume = true) {
  const layer = document.getElementById('guideSpotlightLayer');
  if (layer) layer.style.display = 'none';
  const uid = (currentUser && (currentUser.id || currentUser.username)) || 'user';
  if (saveResume && activeTourMode === 'onboarding') {
    markGuidePostponedInBrowserSession(uid);
    persistGuideStatePatch({ last_step_index: Math.max(1, activeTourIndex) });
  }
  activeTourMode = null;
  activeTourSteps = [];
  activeTourIndex = 0;
}

// Navigation clavier pendant la visite Spotlight
document.addEventListener('keydown', (e) => {
  const layer = document.getElementById('guideSpotlightLayer');
  if (!layer || layer.style.display === 'none') return;
  if (e.key === 'Escape') closeSpotlightTour(true);
  else if (e.key === 'ArrowRight') nextSpotlightStep(false);
  else if (e.key === 'ArrowLeft') prevSpotlightStep();
});

window.addEventListener('resize', () => {
  const layer = document.getElementById('guideSpotlightLayer');
  if (layer && layer.style.display !== 'none' && activeTourSteps[activeTourIndex]) {
    positionSpotlightOnTarget(activeTourSteps[activeTourIndex].selector);
  }
});

/* --- CENTRE D'AIDE « COMMENT FAIRE… ? » --- */
function openInteractiveHelpCenter() {
  closeHotspotPopover();
  const modal = document.getElementById('modalInteractiveHelpCenter');
  if (!modal) return;

  const toggleEl = document.getElementById('helpHotspotsToggle');
  if (toggleEl) toggleEl.checked = userGuideState.show_hotspots !== false;

  const statusEl = document.getElementById('helpCenterOnboardingStatus');
  const resumeBtn = document.getElementById('btnHelpResumeTour');
  const totalSteps = getAccessibleOnboardingSteps().length;

  if (userGuideState.completed_onboarding) {
    if (statusEl) statusEl.innerText = '✓ Vous avez déjà effectué la visite complète — vous pouvez la relancer quand vous voulez.';
    if (resumeBtn) resumeBtn.style.display = 'none';
  } else if (userGuideState.last_step_index > 0 && userGuideState.last_step_index < totalSteps) {
    if (statusEl) statusEl.innerText = `En pause à l'étape ${userGuideState.last_step_index + 1} sur ${totalSteps}.`;
    if (resumeBtn) {
      resumeBtn.style.display = 'inline-flex';
      resumeBtn.innerHTML = `<i class="fa-solid fa-play"></i> Reprendre (étape ${userGuideState.last_step_index + 1})`;
    }
  } else {
    if (statusEl) statusEl.innerText = `Visite guidée adaptée à votre rôle (${totalSteps} étapes clés).`;
    if (resumeBtn) resumeBtn.style.display = 'none';
  }

  const searchInput = document.getElementById('helpCenterSearchInput');
  if (searchInput) searchInput.value = '';
  renderHelpCenterGuidesList();
  modal.style.display = 'flex';
}

function closeInteractiveHelpCenter() {
  const modal = document.getElementById('modalInteractiveHelpCenter');
  if (modal) modal.style.display = 'none';
}

function renderHelpCenterGuidesList() {
  const grid = document.getElementById('helpCenterGuidesGrid');
  if (!grid) return;

  const q = (document.getElementById('helpCenterSearchInput')?.value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim();

  const visible = HOWTO_INTERACTIVE_GUIDES.filter(g => {
    if (!canUserSeeGuideItem(g)) return false;
    if (!q) return true;
    const hay = `${g.title} ${g.desc} ${g.category} ${g.keywords}`
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return hay.includes(q);
  });

  if (!visible.length) {
    grid.innerHTML = '<div style="grid-column:1/-1; text-align:center; padding:22px; color:#64748b; font-size:13px;">Aucun guide trouvé pour cette recherche. Essayez « carreaux », « article », « vente », « fournisseur » ou « WhatsApp ».</div>';
    return;
  }

  const doneSet = new Set(userGuideState.completed_guides || []);
  grid.innerHTML = visible.map(g => {
    const isDone = doneSet.has(g.id);
    return `
      <button type="button" class="help-guide-card" onclick="startHowToGuide('${escapeHtmlAttr(g.id)}')">
        <div class="help-guide-icon">
          <i class="fa-solid ${escapeHtmlAttr(g.icon)}"></i>
        </div>
        <div style="flex:1; min-width:0;">
          <div class="help-guide-card-title">
            <span>${escapeHtml(g.title)}</span>
            ${isDone ? '<span class="status-pill green" style="font-size:9.5px; padding:1px 6px;">✓ Vu</span>' : ''}
          </div>
          <div class="help-guide-card-desc">${escapeHtml(g.desc)}</div>
          <div style="font-size:10.5px; color:#2563eb; font-weight:700; margin-top:5px;">
            ${escapeHtml(g.category)} · ${g.steps.length} étapes <i class="fa-solid fa-arrow-right"></i>
          </div>
        </div>
      </button>
    `;
  }).join('');
}

/* --- HOTSPOTS CONTEXTUELS DISCRETS --- */
function applyHotspotsVisibilityClass() {
  document.body.classList.toggle('guide-hotspots-hidden', userGuideState.show_hotspots === false);
}

async function toggleInteractiveHotspotsPreference(enabled) {
  const show = Boolean(enabled);
  const toggleEl = document.getElementById('helpHotspotsToggle');
  if (toggleEl) toggleEl.checked = show;
  if (!show) closeHotspotPopover();
  await persistGuideStatePatch({ show_hotspots: show });
  applyHotspotsVisibilityClass();
  showAppToast(
    show ? 'Points d\'astuce activés' : 'Points d\'astuce masqués',
    show ? 'Les petits points bleus d\'astuce sont visibles sur les zones clés.' : 'Vous pouvez les réactiver à tout moment depuis « Guide & Aide ».',
    'info',
    2800
  );
}

function installInteractiveHotspots() {
  INTERACTIVE_HOTSPOTS_DEF.forEach(hs => {
    if (document.querySelector(`.guide-hotspot-dot[data-hs-id="${hs.id}"]`)) return;
    let anchor = document.querySelector(hs.anchorSelector);
    if (!anchor && hs.fallbackSelector) anchor = document.querySelector(hs.fallbackSelector);
    if (!anchor || !anchor.parentNode) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'guide-hotspot-dot';
    btn.dataset.hsId = hs.id;
    btn.title = hs.title;
    btn.setAttribute('aria-label', hs.title);
    btn.textContent = '?';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openHotspotPopover(hs, btn);
    });

    if (hs.mode === 'after') {
      anchor.parentNode.insertBefore(btn, anchor.nextSibling);
    } else {
      anchor.appendChild(btn);
    }
  });
}

function openHotspotPopover(hs, triggerEl) {
  const pop = document.getElementById('guideHotspotPopover');
  if (!pop) return;
  document.getElementById('guideHotspotTitle').innerText = hs.title;
  document.getElementById('guideHotspotText').innerText = hs.text;
  const btnLaunch = document.getElementById('btnHotspotLaunchGuide');
  if (btnLaunch) {
    if (hs.guideId) {
      btnLaunch.style.display = 'inline-flex';
      btnLaunch.onclick = () => startHowToGuide(hs.guideId);
    } else {
      btnLaunch.style.display = 'none';
    }
  }
  pop.style.display = 'block';

  const r = triggerEl.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(12, Math.min(r.left - 20, vw - popRect.width - 12));
  const top = (r.bottom + popRect.height + 16 <= vh)
    ? r.bottom + 8
    : Math.max(60, r.top - popRect.height - 8);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function closeHotspotPopover() {
  const pop = document.getElementById('guideHotspotPopover');
  if (pop) pop.style.display = 'none';
}

document.addEventListener('click', (e) => {
  const pop = document.getElementById('guideHotspotPopover');
  if (!pop || pop.style.display === 'none') return;
  if (e.target.closest('#guideHotspotPopover') || e.target.closest('.guide-hotspot-dot')) return;
  closeHotspotPopover();
});

/* ==========================================================================
   LIAISONS BIDIRECTIONNELLES ARTICLES ↔ FOURNISSEURS (RELATION MANY-TO-MANY)
   ========================================================================== */
let prodModalSelectedSupplierIds = new Set();
let supModalSelectedProductIds = new Set();
let manageLinksState = { mode: null, entityId: null, selectedIds: new Set() };

function getProductSupplierIds(prod) {
  if (!prod || typeof prod !== 'object') return [];
  const ids = [];
  const add = (v) => {
    const clean = String(v || '').trim();
    if (clean && !ids.includes(clean)) ids.push(clean);
  };
  if (Array.isArray(prod.supplier_ids)) prod.supplier_ids.forEach(add);
  add(prod.fournisseur_id);
  return ids;
}

function getProductsLinkedToSupplier(supplier) {
  if (!supplier || !supplier.id) return [];
  const supFirstWord = String(supplier.name || '').toLowerCase().trim().split(' ')[0];
  return (productsList || []).filter(p => {
    const explicitIds = getProductSupplierIds(p);
    if (explicitIds.includes(supplier.id)) return true;
    // Rétro-compatibilité douce : si aucun fournisseur explicite n'est encore défini sur l'article, regarder le texte origine
    if (explicitIds.length === 0 && supFirstWord && supFirstWord.length >= 4 && p.origine && String(p.origine).toLowerCase().includes(supFirstWord)) {
      return true;
    }
    return false;
  });
}

function renderProdSuppliersChecklist() {
  const box = document.getElementById('prodSuppliersChecklist');
  const badge = document.getElementById('prodSuppliersSelectedBadge');
  if (!box) return;
  const q = (document.getElementById('prodSuppliersSearchInput')?.value || '').toLowerCase().trim();
  const list = (suppliersList || []).filter(s => {
    if (!q) return true;
    return `${s.name || ''} ${s.city || ''} ${s.category || ''} ${s.phone || ''}`.toLowerCase().includes(q);
  });

  if (badge) badge.innerText = `${prodModalSelectedSupplierIds.size} sélectionné(s)`;
  if (!list.length) {
    box.innerHTML = '<div style="font-size:12px; color:#64748b; text-align:center; padding:10px;">Aucun fournisseur disponible. Cliquez sur « + Nouveau Fournisseur » ci-dessus.</div>';
    return;
  }

  box.innerHTML = list.map(s => {
    const checked = prodModalSelectedSupplierIds.has(s.id);
    return `
      <label class="link-picker-item ${checked ? 'is-checked' : ''}">
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleProdModalSupplier('${escapeHtmlAttr(s.id)}', this.checked)">
        <div style="flex:1; min-width:0;">
          <div style="font-weight:700; font-size:12.5px; color:#0f172a;">${escapeHtml(s.name)}</div>
          <div style="font-size:11px; color:#64748b;">${escapeHtml(s.category || 'Matériaux')} • ${escapeHtml(s.city || 'Douala')}${s.phone ? ' • ' + escapeHtml(s.phone) : ''}</div>
        </div>
      </label>
    `;
  }).join('');
}

function toggleProdModalSupplier(supplierId, isChecked) {
  if (isChecked) prodModalSelectedSupplierIds.add(supplierId);
  else prodModalSelectedSupplierIds.delete(supplierId);
  renderProdSuppliersChecklist();
}

function renderSupProductsChecklist() {
  const box = document.getElementById('supProductsChecklist');
  const badge = document.getElementById('supProductsSelectedBadge');
  if (!box) return;
  const q = (document.getElementById('supProductsSearchInput')?.value || '').toLowerCase().trim();
  const list = (productsList || []).filter(p => {
    if (!q) return true;
    return `${p.name || ''} ${p.code || ''} ${p.format || ''} ${p.epaisseur || ''}`.toLowerCase().includes(q);
  });

  if (badge) badge.innerText = `${supModalSelectedProductIds.size} sélectionné(s)`;
  if (!list.length) {
    box.innerHTML = '<div style="font-size:12px; color:#64748b; text-align:center; padding:10px;">Aucun article trouvé.</div>';
    return;
  }

  box.innerHTML = list.map(p => {
    const checked = supModalSelectedProductIds.has(p.id);
    return `
      <label class="link-picker-item ${checked ? 'is-checked' : ''}">
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleSupModalProduct('${escapeHtmlAttr(p.id)}', this.checked)">
        <div style="flex:1; min-width:0;">
          <div style="font-weight:700; font-size:12px; color:#0f172a;">${escapeHtml(p.name)}</div>
          <div style="font-size:10.5px; color:#64748b;">${escapeHtml(p.code || p.id)}${p.format || p.epaisseur ? ' • ' + escapeHtml(p.format || p.epaisseur) : ''}</div>
        </div>
      </label>
    `;
  }).join('');
}

function toggleSupModalProduct(productId, isChecked) {
  if (isChecked) supModalSelectedProductIds.add(productId);
  else supModalSelectedProductIds.delete(productId);
  renderSupProductsChecklist();
}

/* --- MODALE RAPIDE BIDIRECTIONNELLE DEPUIS FICHE ARTICLE OU FICHE FOURNISSEUR --- */
function openManageProductSuppliersModal() {
  if (!activeDetailProductId) return;
  const prod = (productsList || []).find(p => p.id === activeDetailProductId);
  if (!prod) return;

  manageLinksState = {
    mode: 'product_suppliers',
    entityId: prod.id,
    selectedIds: new Set(getProductSupplierIds(prod))
  };
  document.getElementById('manageLinksModalTitle').innerHTML = `<i class="fa-solid fa-industry text-primary"></i> Fournisseurs liés à l'article`;
  document.getElementById('manageLinksModalSubtitle').innerHTML = `Cochez un ou plusieurs fournisseurs pour <strong>${escapeHtml(prod.name)}</strong> (${escapeHtml(prod.code || prod.id)}).`;
  const searchEl = document.getElementById('manageLinksSearchInput');
  if (searchEl) {
    searchEl.value = '';
    searchEl.placeholder = '🔍 Rechercher un fournisseur par nom, ville, spécialité...';
  }
  renderManageEntityLinksList();
  document.getElementById('modalManageEntityLinks').style.display = 'flex';
}

function openManageSupplierProductsModal() {
  if (!activeDetailSupplierId) return;
  const sup = (suppliersList || []).find(s => s.id === activeDetailSupplierId);
  if (!sup) return;

  const currentlyLinked = getProductsLinkedToSupplier(sup).map(p => p.id);
  manageLinksState = {
    mode: 'supplier_products',
    entityId: sup.id,
    selectedIds: new Set(currentlyLinked)
  };
  document.getElementById('manageLinksModalTitle').innerHTML = `<i class="fa-solid fa-boxes-stacked text-primary"></i> Articles fournis par ${escapeHtml(sup.name)}`;
  document.getElementById('manageLinksModalSubtitle').innerHTML = `Cochez un ou plusieurs articles du catalogue fournis par <strong>${escapeHtml(sup.name)}</strong>.`;
  const searchEl = document.getElementById('manageLinksSearchInput');
  if (searchEl) {
    searchEl.value = '';
    searchEl.placeholder = '🔍 Rechercher un article par nom, code ou format...';
  }
  renderManageEntityLinksList();
  document.getElementById('modalManageEntityLinks').style.display = 'flex';
}

function closeManageEntityLinksModal() {
  const modal = document.getElementById('modalManageEntityLinks');
  if (modal) modal.style.display = 'none';
}

function renderManageEntityLinksList() {
  const box = document.getElementById('manageLinksChecklist');
  const badge = document.getElementById('manageLinksSelectedBadge');
  if (!box) return;
  const q = (document.getElementById('manageLinksSearchInput')?.value || '').toLowerCase().trim();
  if (badge) badge.innerText = `${manageLinksState.selectedIds.size} sélectionné(s)`;

  if (manageLinksState.mode === 'product_suppliers') {
    const list = (suppliersList || []).filter(s => !q || `${s.name || ''} ${s.city || ''} ${s.category || ''} ${s.phone || ''}`.toLowerCase().includes(q));
    if (!list.length) {
      box.innerHTML = '<div style="text-align:center; padding:16px; color:#64748b; font-size:12.5px;">Aucun fournisseur trouvé.</div>';
      return;
    }
    box.innerHTML = list.map(s => {
      const checked = manageLinksState.selectedIds.has(s.id);
      return `
        <label class="link-picker-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleManageEntityLinkItem('${escapeHtmlAttr(s.id)}', this.checked)">
          <div style="flex:1; min-width:0;">
            <div style="font-weight:700; font-size:13px; color:#0f172a;">${escapeHtml(s.name)}</div>
            <div style="font-size:11px; color:#64748b;">${escapeHtml(s.category || 'Matériaux')} • ${escapeHtml(s.city || 'Douala')}${s.phone ? ' • ' + escapeHtml(s.phone) : ''}</div>
          </div>
        </label>
      `;
    }).join('');
  } else if (manageLinksState.mode === 'supplier_products') {
    const list = (productsList || []).filter(p => !q || `${p.name || ''} ${p.code || ''} ${p.format || ''} ${p.epaisseur || ''}`.toLowerCase().includes(q));
    if (!list.length) {
      box.innerHTML = '<div style="text-align:center; padding:16px; color:#64748b; font-size:12.5px;">Aucun article trouvé.</div>';
      return;
    }
    box.innerHTML = list.map(p => {
      const checked = manageLinksState.selectedIds.has(p.id);
      return `
        <label class="link-picker-item ${checked ? 'is-checked' : ''}">
          <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleManageEntityLinkItem('${escapeHtmlAttr(p.id)}', this.checked)">
          <div style="flex:1; min-width:0;">
            <div style="font-weight:700; font-size:12.5px; color:#0f172a;">${escapeHtml(p.name)}</div>
            <div style="font-size:11px; color:#64748b;">${escapeHtml(p.code || p.id)}${p.format || p.epaisseur ? ' • ' + escapeHtml(p.format || p.epaisseur) : ''}</div>
          </div>
        </label>
      `;
    }).join('');
  }
}

function toggleManageEntityLinkItem(id, isChecked) {
  if (isChecked) manageLinksState.selectedIds.add(id);
  else manageLinksState.selectedIds.delete(id);
  renderManageEntityLinksList();
}

async function saveManageEntityLinks() {
  const ids = Array.from(manageLinksState.selectedIds);
  if (manageLinksState.mode === 'product_suppliers' && manageLinksState.entityId) {
    const res = await api(`/api/products/${manageLinksState.entityId}/suppliers`, 'PUT', { supplier_ids: ids });
    if (res.success) {
      closeManageEntityLinksModal();
      await loadStockInventory();
      renderSuppliersTable(suppliersList);
      openProductDetailPage(manageLinksState.entityId, false);
      showAppToast('Liaisons enregistrées', res.message || 'Fournisseurs associés mis à jour.', 'success', 3500);
    } else {
      showAppToast('Erreur', res.message || 'Impossible de mettre à jour les fournisseurs liés.', 'error');
    }
  } else if (manageLinksState.mode === 'supplier_products' && manageLinksState.entityId) {
    const res = await api(`/api/suppliers/${manageLinksState.entityId}/products`, 'PUT', { product_ids: ids });
    if (res.success) {
      closeManageEntityLinksModal();
      await loadStockInventory();
      renderSuppliersTable(suppliersList);
      openSupplierDetailPage(manageLinksState.entityId, false);
      showAppToast('Liaisons enregistrées', res.message || 'Articles associés mis à jour.', 'success', 3500);
    } else {
      showAppToast('Erreur', res.message || 'Impossible de mettre à jour les articles liés.', 'error');
    }
  }
}

/* ==========================================================================
   FICHE DÉTAIL VENTE (#sale-detail) + DISPATCH MULTI-FOURNISSEURS + LIVRAISONS
   + VERSEMENTS CLIENT / FOURNISSEUR + RAPPELS WHATSAPP
   ========================================================================== */
let activeDetailSaleId = null;
let activeDetailSaleObj = null;
let activeDetailSaleLinkedOrders = [];
let dispatchSaleContext = null;
let dispatchRowState = [];
let dispatchAdvanceBySup = {};
let dispatchTransportBySup = {};

async function openSaleDetailPage(saleIdOrInv, pushHash = true) {
  if (!saleIdOrInv) return;

  // Charger les données à jour depuis le serveur
  const [saleRes] = await Promise.all([
    api(`/api/sales/${encodeURIComponent(saleIdOrInv)}`),
    (!Array.isArray(suppliersList) || suppliersList.length === 0) ? loadSuppliers() : Promise.resolve(),
    (!Array.isArray(productsList) || productsList.length === 0) ? loadStockInventory() : Promise.resolve()
  ]);

  let sale = (saleRes && saleRes.success && saleRes.sale) ? saleRes.sale : findSaleRecord(saleIdOrInv);
  if (!sale) {
    showAppToast('Vente introuvable', 'Impossible de charger les détails de cette vente.', 'warning');
    return;
  }

  activeDetailSaleId = sale.id;
  activeDetailSaleObj = sale;
  activeDetailSaleLinkedOrders = (saleRes && Array.isArray(saleRes.linked_supplier_orders))
    ? saleRes.linked_supplier_orders
    : (supplierOrdersList || []).filter(o => o.sale_id === sale.id || o.invoice_number === sale.invoice_number);

  switchTab('tab-sales-history', true);
  const listWrap = document.getElementById('viewSalesHistoryList');
  const detailView = document.getElementById('viewSaleDetail');
  if (listWrap) listWrap.style.display = 'none';
  if (detailView) detailView.style.display = 'block';

  renderSaleDetailPage(sale, activeDetailSaleLinkedOrders);

  if (pushHash) {
    pushAppPath(`/vente/${encodeURIComponent(sale.id)}`);
  }
}

function renderSaleDetailPage(sale, linkedOrders = []) {
  if (!sale) return;
  const fin = computeSaleFinancialsClient(sale, linkedOrders);

  const numEl = document.getElementById('saleDetailInvoiceNum');
  if (numEl) numEl.innerText = sale.invoice_number || sale.id;

  const payBadge = document.getElementById('saleDetailPayBadge');
  if (payBadge) {
    if (fin.resteClient <= 0) {
      payBadge.className = 'status-pill green';
      payBadge.innerText = '✓ SOLDÉ';
    } else if (fin.montantPayeClient > 0) {
      payBadge.className = 'status-pill amber';
      payBadge.innerText = `AVANCE — Reste ${fin.resteClient.toLocaleString()} F`;
    } else {
      payBadge.className = 'status-pill red';
      payBadge.innerText = `À PAYER (${fin.resteClient.toLocaleString()} F)`;
    }
  }

  const delivBadge = document.getElementById('saleDetailDeliveryBadge');
  if (delivBadge) {
    if (fin.totalItems > 0 && fin.deliveredCount === fin.totalItems) {
      delivBadge.className = 'status-pill green';
      delivBadge.innerText = `✓ LIVRÉ (${fin.deliveredCount}/${fin.totalItems})`;
    } else if (fin.readyCount > 0 && fin.toOrderCount === 0 && fin.orderedCount === 0) {
      delivBadge.className = 'status-pill blue';
      delivBadge.innerText = `📦 PRÊT À RÉCUPÉRER (${fin.deliveredCount}/${fin.totalItems})`;
    } else if (fin.orderedCount > 0) {
      delivBadge.className = 'status-pill amber';
      delivBadge.innerText = `⏳ COMMANDÉ USINE (${fin.deliveredCount}/${fin.totalItems})`;
    } else {
      delivBadge.className = 'status-pill red';
      delivBadge.innerText = `⚠️ À COMMANDER (${fin.deliveredCount}/${fin.totalItems})`;
    }
  }

  const dateStr = sale.date ? new Date(sale.date).toLocaleString('fr-FR') : '-';
  const cliPhone = sale.client && sale.client.phone ? ` (${escapeDialogHtml(sale.client.phone)})` : '';
  const dateTopEl = document.getElementById('saleDetailDateTop');
  if (dateTopEl) dateTopEl.innerText = dateStr;

  const infoClient = document.getElementById('saleDetailInfoClient');
  if (infoClient) infoClient.innerHTML = `${renderClientLink(sale.client, sale.client ? sale.client.name : 'Client Comptoir')}${cliPhone}`;
  const infoDate = document.getElementById('saleDetailInfoDate');
  if (infoDate) infoDate.innerText = dateStr;
  const infoSeller = document.getElementById('saleDetailInfoSeller');
  if (infoSeller) infoSeller.innerHTML = renderUserLink(sale.vendeur_id, sale.vendeur_name || 'Boutique', sale.vendeur_code || computeClientUserAcronym(sale.vendeur_name || 'OP'));
  const infoMode = document.getElementById('saleDetailInfoMode');
  if (infoMode) {
    const mParts = [formatPaymentModeLabel(sale.reglement && sale.reglement.mode)];
    if (Number(sale.remise_fcfa) > 0) mParts.push(`Remise -${Number(sale.remise_fcfa).toLocaleString()} F`);
    if (sale.bon_sortie_id) mParts.push(`BS : ${sale.bon_sortie_id}`);
    infoMode.innerText = mParts.join(' • ');
  }
  const infoComm = document.getElementById('saleDetailInfoCommercial');
  if (infoComm) {
    if (sale.commercial && sale.commercial.commercial_name) {
      const cCode = sale.commercial.commercial_code || '';
      const cAmt = Number(sale.commercial.montant_commission_fcfa || 0);
      infoComm.innerHTML = `
        ${renderCommercialLink(sale.commercial.commercial_id, sale.commercial.commercial_name)}
        ${cCode ? ` <code style="background:#f1f5f9; padding:1px 6px; border-radius:4px; font-size:11.5px; font-weight:700;">${escapeDialogHtml(cCode)}</code>` : ''}
        <span style="color:#475569; margin-left:6px;">• Commission : <strong>${cAmt.toLocaleString()} FCFA</strong></span>
        <button type="button" class="btn btn-xs btn-outline-secondary" style="padding:1px 7px; font-size:10.5px; margin-left:8px;" onclick="openSaleCommercialCommissionModal(activeDetailSaleId)">Modifier</button>
      `;
    } else {
      infoComm.innerHTML = `
        <span style="color:#64748b;">Aucun parrain attribué</span>
        <button type="button" class="btn btn-xs btn-outline-secondary" style="padding:1px 7px; font-size:10.5px; margin-left:8px;" onclick="openSaleCommercialCommissionModal(activeDetailSaleId)">+ Attribuer un parrain</button>
      `;
    }
  }

  // Boutons contextuels
  const btnRecPay = document.getElementById('btnSaleDetailRecordPay');
  const btnWaPay = document.getElementById('btnSaleDetailWaPay');
  const btnDeliverAll = document.getElementById('btnSaleDetailDeliverAll');
  const btnEditSale = document.getElementById('btnSaleDetailEdit');
  const btnDelSale = document.getElementById('btnSaleDetailDelete');
  if (btnRecPay) btnRecPay.style.display = fin.resteClient > 0 ? 'inline-flex' : 'none';
  if (btnWaPay) btnWaPay.style.display = fin.resteClient > 0 ? 'inline-flex' : 'none';
  if (btnDeliverAll) btnDeliverAll.style.display = (fin.deliveredCount < fin.totalItems) ? 'inline-flex' : 'none';
  const isDirPlus = isDirectorOrHigherUser();
  if (btnEditSale) btnEditSale.style.display = isDirPlus ? 'inline-flex' : 'none';
  if (btnDelSale) btnDelSale.style.display = isDirPlus ? 'inline-flex' : 'none';

  // Barre synthétique compacte
  const elTot = document.getElementById('saleDetailTotalVente');
  const elRem = document.getElementById('saleDetailRemiseHint');
  const elPaid = document.getElementById('saleDetailClientPaid');
  const elDue = document.getElementById('saleDetailClientDue');
  const elDueWrap = document.getElementById('saleDetailClientDueWrap');
  const elBuy = document.getElementById('saleDetailPurchaseCost');
  const elSupPaid = document.getElementById('saleDetailSupplierPaid');
  const elMargin = document.getElementById('saleDetailPotentialMargin');
  const elNetCash = document.getElementById('saleDetailNetCash');

  if (elTot) elTot.innerText = `${fin.totalVente.toLocaleString()} FCFA`;
  if (elRem) elRem.innerText = Number(sale.remise_fcfa) > 0 ? `(-${Number(sale.remise_fcfa).toLocaleString()} F)` : '';
  if (elPaid) elPaid.innerText = `${fin.montantPayeClient.toLocaleString()} FCFA`;
  if (elDue) {
    elDue.innerText = `${fin.resteClient.toLocaleString()} FCFA`;
    elDue.style.color = '';
  }
  if (elDueWrap) elDueWrap.classList.toggle('has-due', fin.resteClient > 0);
  if (elBuy) elBuy.innerText = `${(fin.coutAchatAvecTransport || fin.coutAchat).toLocaleString()} FCFA`;
  if (elSupPaid) {
    const parts = [];
    if (fin.verseFournisseurs > 0) parts.push(`versé ${fin.verseFournisseurs.toLocaleString()} F`);
    if (fin.fraisTransport > 0) parts.push(`transp. ${fin.fraisTransport.toLocaleString()} F`);
    elSupPaid.innerText = parts.length > 0 ? `(${parts.join(' • ')})` : '';
  }
  if (elMargin) {
    if (marginPrivacyHidden) {
      elMargin.innerText = '••••••';
      elMargin.style.color = '';
    } else {
      const sign = fin.margePotentielle >= 0 ? '+' : '';
      elMargin.innerText = `${sign}${fin.margePotentielle.toLocaleString()} FCFA`;
      elMargin.style.color = fin.margePotentielle < 0 ? '#dc2626' : '';
    }
  }
  if (elNetCash) {
    if (fin.resteClient <= 0) {
      const matVal = fin.margeMaterialisee !== null ? fin.margeMaterialisee : fin.margePotentielle;
      const matSign = matVal >= 0 ? '+' : '';
      elNetCash.innerText = marginPrivacyHidden ? '' : `(mat. ${matSign}${matVal.toLocaleString()} F)`;
    } else {
      elNetCash.innerText = marginPrivacyHidden ? '' : `(caisse ${fin.netEnCaisse.toLocaleString()} F)`;
    }
  }
  updateMarginPrivacyEyeIcons();

  // Bloc 1 : Articles de la vente
  const items = Array.isArray(sale.items) ? sale.items : [];
  const itemsCounter = document.getElementById('saleDetailItemsCounter');
  if (itemsCounter) itemsCounter.innerText = `${items.length} article(s) • ${fin.deliveredCount} livré(s)`;
  const selAllCb = document.getElementById('saleDetailSelectAllItems');
  if (selAllCb) selAllCb.checked = false;

  const tbodyItems = document.getElementById('tbodySaleDetailItems');
  if (tbodyItems) {
    tbodyItems.innerHTML = items.map((it, idx) => {
      const qty = Number(it.quantite) || 0;
      const unitBuy = getItemUnitPurchaseCost(it);
      const unitSell = Number(it.prix_unitaire_ttc) || 0;
      const isTileM2 = it.is_tile_m2 === true;
      const m2F = getStoredSaleItemM2Factor(it);
      const surfTot = isTileM2 ? Math.round(qty * m2F * 100) / 100 : 0;
      const lineBuy = (it.cout_achat_total !== undefined && Number(it.cout_achat_total) > 0)
        ? Math.round(Number(it.cout_achat_total))
        : Math.round(unitBuy * qty * m2F);
      const lineSell = Number(it.total_ttc) || Math.round(unitSell * qty * m2F);
      const lineMargin = lineSell - lineBuy;
      const st = String(it.statut_livraison || ((it.is_prestation || Number(it.quantite_a_commander || 0) === 0) ? 'LIVRE' : 'A_COMMANDER')).toUpperCase();
      const isDelivered = st === 'LIVRE';
      const supHtml = it.supplier_name || it.supplier_id
        ? `${renderSupplierLink(it.supplier_id, it.supplier_name || '')}${it.supplier_order_number ? `<div style="font-size:10.5px; color:#64748b; font-family:monospace;">${escapeDialogHtml(it.supplier_order_number)}</div>` : ''}`
        : '<span style="color:#94a3b8; font-size:11px;">—</span>';

      return `
        <tr>
          <td style="text-align:center;">
            <input type="checkbox" class="sale-detail-item-cb" value="${idx}" ${isDelivered ? 'disabled' : ''}>
          </td>
          <td>
            ${renderProductLink(it, it.name)}
            ${(it.format || isTileM2) ? `<div style="font-size:11px; color:#64748b;">${escapeDialogHtml([it.format, isTileM2 ? `${formatM2Value(m2F)} m²/ctn` : ''].filter(Boolean).join(' • '))}</div>` : ''}
          </td>
          <td style="text-align:center;">
            ${it.sell_mode === 'piece' && Number(it.quantite_pieces) > 0
              ? `<strong>${it.quantite_pieces}</strong> pcs <div style="font-size:10px; color:#64748b;">(${formatM2Value(qty)} ctn)</div>`
              : `<strong>${qty}</strong> ${escapeDialogHtml(it.unite_vente || (isTileM2 ? 'carton' : ''))}`}
            ${isTileM2 ? `<div style="font-size:10px; color:#0f766e;">(${formatM2Value(surfTot)} m²)</div>` : ''}
          </td>
          <td style="text-align:right;">
            ${unitBuy > 0 ? unitBuy.toLocaleString() + (isTileM2 ? ' F/m²' : ' F') : '—'}
            ${isTileM2 && unitBuy > 0 ? `<div style="font-size:10px; color:#64748b;">Tot: ${lineBuy.toLocaleString()} F</div>` : ''}
          </td>
          <td style="text-align:right;"><strong>${unitSell.toLocaleString()} F${isTileM2 ? '/m²' : ''}</strong><div style="font-size:10.5px; color:#64748b;">Tot: ${lineSell.toLocaleString()} F</div></td>
          <td style="text-align:right; font-weight:700; color:${lineMargin >= 0 ? '#0f766e' : '#dc2626'};">${unitBuy > 0 ? (marginPrivacyHidden ? '<span class="revolut-dots" style="font-size:11.5px;">••••••</span>' : ((lineMargin >= 0 ? '+' : '') + lineMargin.toLocaleString() + ' F')) : '—'}</td>
          <td>${supHtml}</td>
          <td style="text-align:center;">
            ${getItemDeliveryBadgeHtml(st)}
            ${it.date_livraison ? `<div style="font-size:10px; color:#64748b; margin-top:2px;">${new Date(it.date_livraison).toLocaleDateString('fr-FR')}</div>` : ''}
          </td>
          <td style="text-align:center; white-space:nowrap;">
            ${!isDelivered ? `
              ${st !== 'PRET_A_LIVRER' ? `
                <button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:10.5px; margin-right:3px;" onclick="markSingleSaleItemStatus(${idx}, 'PRET_A_LIVRER')" title="Marquer réceptionné & prêt pour retrait client">
                  Prêt
                </button>
              ` : ''}
              <button type="button" class="btn btn-sm btn-success" style="padding:2px 7px; font-size:10.5px;" onclick="markSingleSaleItemStatus(${idx}, 'LIVRE')" title="Marquer cet article livré au client">
                <i class="fa-solid fa-check"></i> Livré
              </button>
            ` : '<span style="color:#15803d; font-size:11px; font-weight:700;">Clôturé</span>'}
          </td>
        </tr>
      `;
    }).join('');
  }

  // Bloc 2 : Commandes Fournisseurs liées
  const ordersCounter = document.getElementById('saleDetailOrdersCounter');
  if (ordersCounter) ordersCounter.innerText = `${linkedOrders.length} commande(s)`;
  const tbodyOrders = document.getElementById('tbodySaleDetailLinkedOrders');
  if (tbodyOrders) {
    if (linkedOrders.length === 0) {
      tbodyOrders.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:16px; color:#64748b;">Aucune commande fournisseur encore passée pour cette vente. Cliquez sur « + Commander chez Fournisseur(s) » ci-dessus si nécessaire.</td></tr>';
    } else {
      tbodyOrders.innerHTML = linkedOrders.map(o => {
        const isClosed = Boolean(o.cloture || o.statut_livraison_client === 'LIVRE_CLOTURE');
        const isRecu = o.statut === 'RECU';
        const stBadge = isClosed
          ? '<span class="status-pill green">✓ Livré &amp; Clôturé</span>'
          : (isRecu ? '<span class="status-pill blue">📦 Réceptionné (Prêt)</span>' : '<span class="status-pill amber">⏳ Commandé</span>');
        const arts = (o.articles || []).map(a => `${renderProductLink(a.product_id, a.name)} (×${a.quantite})`).join(', ');
        const trCost = Number(o.frais_transport) || 0;
        const totWithTr = (Number(o.total_ht) || 0) + trCost;
        return `
          <tr>
            <td><strong>${escapeDialogHtml(o.order_number)}</strong><div style="font-size:10.5px; color:#64748b;">${o.date_commande ? new Date(o.date_commande).toLocaleDateString('fr-FR') : ''}</div></td>
            <td>${renderSupplierLink(o.supplier_id, o.supplier_name)}</td>
            <td style="font-size:12px;">${arts}</td>
            <td style="text-align:right;">
              <strong>${totWithTr.toLocaleString()} F</strong>
              ${trCost > 0 ? `<div style="font-size:10.5px; color:#b45309;"><i class="fa-solid fa-truck"></i> Transport : ${trCost.toLocaleString()} F</div>` : ''}
            </td>
            <td style="text-align:right; color:#0f766e; font-weight:700;">${Number(o.montant_avance_verse || 0).toLocaleString()} F</td>
            <td style="text-align:center;">${stBadge}</td>
            <td style="text-align:center; white-space:nowrap;">
              ${!isRecu && !isClosed ? `<button type="button" class="btn btn-sm btn-primary" style="padding:2px 7px; font-size:11px; margin-right:3px;" onclick="receiveSupplierOrder('${o.id}')">Réceptionner</button>` : ''}
              ${!isClosed ? `<button type="button" class="btn btn-sm btn-success" style="padding:2px 7px; font-size:11px; margin-right:3px;" onclick="deliverSupplierOrderToClient('${o.id}')">Livré client</button>` : ''}
              ${!isClosed ? `<button type="button" class="btn btn-sm btn-outline-warning" style="padding:2px 6px; font-size:11px; margin-right:3px;" onclick="openSupplierOrderPaymentModal('${o.id}')" title="Verser au fournisseur"><i class="fa-solid fa-money-bill-transfer"></i></button>` : ''}
              ${isDirectorOrHigherUser() ? `<button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:11px; margin-right:3px;" onclick="openEditSupplierOrderModal('${o.id}')" title="Modifier cette commande (Directeur+)"><i class="fa-solid fa-pen"></i></button><button type="button" class="btn btn-sm btn-outline-danger" style="padding:2px 6px; font-size:11px;" onclick="deleteSupplierOrder('${o.id}', '${escapeHtmlAttr(o.order_number || o.id)}')" title="Supprimer cette commande (Directeur+)"><i class="fa-solid fa-trash"></i></button>` : ''}
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // Bloc 3 : Historique des versements client
  const tbodyPay = document.getElementById('tbodySaleDetailPayments');
  if (tbodyPay) {
    let payments = Array.isArray(sale.paiements_client) ? sale.paiements_client : [];
    if (payments.length === 0 && fin.montantPayeClient > 0) {
      payments = [{
        numero: 1,
        date: sale.date,
        montant: fin.montantPayeClient,
        mode: (sale.reglement && sale.reglement.mode) || 'especes',
        motif: fin.resteClient > 0 ? 'Avance initiale client' : 'Règlement intégral',
        user_id: sale.vendeur_id,
        user_name: sale.vendeur_name || 'Boutique',
        user_code: sale.vendeur_code || computeClientUserAcronym(sale.vendeur_name || 'OP')
      }];
    }
    if (payments.length === 0) {
      tbodyPay.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:14px; color:#64748b;">Aucun versement encaissé pour le moment (Paiement différé / Payer plus tard).</td></tr>';
    } else {
      const canEditPay = isDirectorOrHigherUser();
      const safeSaleId = escapeHtmlAttr(sale.id);
      tbodyPay.innerHTML = payments.map((p, i) => `
        <tr>
          <td><strong>#${p.numero || (i + 1)}</strong></td>
          <td><small>${p.date ? new Date(p.date).toLocaleString('fr-FR') : '-'}</small></td>
          <td style="text-align:right;"><strong style="color:#15803d;">+${Number(p.montant || 0).toLocaleString()} FCFA</strong></td>
          <td><span class="status-pill gray">${escapeDialogHtml(formatPaymentModeLabel(p.mode))}</span></td>
          <td>${escapeDialogHtml(p.motif || '-')}${p.reference_piece ? ` <small style="color:#64748b;">(${escapeDialogHtml(p.reference_piece)})</small>` : ''}</td>
          <td>${renderUserLink(p.user_id, p.user_name || 'Boutique', p.user_code || '')}</td>
          <td style="text-align:center; white-space:nowrap;">
            ${canEditPay ? `
              <button type="button" class="btn btn-sm btn-outline-primary" style="padding:2px 6px; font-size:10.5px; margin-right:2px;" onclick="editSaleClientPayment('${safeSaleId}', ${i})" title="Modifier ce versement (Directeur+)"><i class="fa-solid fa-pen"></i></button>
              <button type="button" class="btn btn-sm btn-outline-danger" style="padding:2px 6px; font-size:10.5px;" onclick="deleteSaleClientPayment('${safeSaleId}', ${i})" title="Supprimer ce versement erroné (Directeur+)"><i class="fa-solid fa-trash"></i></button>
            ` : '<span style="color:#94a3b8; font-size:11px;">—</span>'}
          </td>
        </tr>
      `).join('');
    }
  }
}

async function editSaleClientPayment(saleId, paymentIdx) {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Modification d'un versement réservée au Directeur et aux profils supérieurs.", "warning");
    return;
  }
  const sale = activeDetailSaleObj && activeDetailSaleObj.id === saleId
    ? activeDetailSaleObj
    : (completedSalesList || []).find(s => s.id === saleId);
  if (!sale) return;
  const fin = computeSaleFinancialsClient(sale);
  const payments = Array.isArray(sale.paiements_client) && sale.paiements_client.length > 0
    ? sale.paiements_client
    : (fin.montantPayeClient > 0 ? [{ numero: 1, montant: fin.montantPayeClient, mode: (sale.reglement && sale.reglement.mode) || 'especes', motif: 'Règlement initial', reference_piece: '' }] : []);
  const p = payments[paymentIdx];
  if (!p) return;

  const otherPaid = payments.reduce((sum, x, idx) => idx === paymentIdx ? sum : sum + Math.round(Number(x.montant) || 0), 0);
  const maxAllowed = Math.max(0, fin.totalVente - otherPaid);

  const form = await openAppFormDialog({
    title: `Modifier le versement #${p.numero || (paymentIdx + 1)}`,
    message: `Facture ${sale.invoice_number || sale.id} (Total : ${fin.totalVente.toLocaleString()} FCFA • Max autorisé pour ce versement : ${maxAllowed.toLocaleString()} FCFA). Le reste dû et le crédit lié seront recalculés automatiquement.`,
    confirmText: 'Enregistrer la modification',
    icon: 'fa-pen-to-square',
    fields: [
      { name: 'montant', label: 'Montant versé (FCFA)', type: 'number', required: true, value: String(Math.round(Number(p.montant) || 0)) },
      {
        name: 'mode_reglement',
        label: 'Mode de règlement',
        type: 'select',
        value: p.mode || 'especes',
        options: [
          { value: 'especes', label: 'Espèces (Caisse)' },
          { value: 'momo', label: 'MTN Mobile Money' },
          { value: 'orange_money', label: 'Orange Money' },
          { value: 'virement', label: 'Virement Bancaire' },
          { value: 'cheque', label: 'Chèque' }
        ]
      },
      { name: 'motif', label: 'Motif', value: p.motif || '' },
      { name: 'reference_piece', label: 'Référence transaction (optionnel)', value: p.reference_piece || '' }
    ],
    validate: (v) => {
      const m = Math.round(Number(v.montant) || 0);
      if (m <= 0) return 'Veuillez saisir un montant strictement positif.';
      if (m > maxAllowed) return `Le montant dépasse le total de la facture (max ${maxAllowed.toLocaleString()} FCFA).`;
      return null;
    }
  });
  if (!form) return;

  const res = await api(`/api/sales/${encodeURIComponent(saleId)}/payments/${paymentIdx}`, 'PUT', {
    montant: Math.round(Number(form.montant)),
    mode_reglement: form.mode_reglement,
    motif: (form.motif || '').trim(),
    reference_piece: (form.reference_piece || '').trim()
  });
  if (res && res.success) {
    showAppToast("Versement modifié", res.message, "success", 4500);
    await Promise.all([loadSalesHistory(), loadClientCredits(), loadDailyCash()]);
    if (activeDetailSaleId === saleId) await openSaleDetailPage(saleId, false);
    if (document.getElementById('tab-entrees')?.classList.contains('active')) await loadEntreesTab();
  } else {
    showAppToast("Erreur", (res && res.message) || "Modification impossible.", "error", 4500);
  }
}

async function deleteSaleClientPayment(saleId, paymentIdx) {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Suppression d'un versement réservée au Directeur et aux profils supérieurs.", "warning");
    return;
  }
  const sale = activeDetailSaleObj && activeDetailSaleObj.id === saleId
    ? activeDetailSaleObj
    : (completedSalesList || []).find(s => s.id === saleId);
  if (!sale) return;
  const fin = computeSaleFinancialsClient(sale);
  const payments = Array.isArray(sale.paiements_client) && sale.paiements_client.length > 0
    ? sale.paiements_client
    : (fin.montantPayeClient > 0 ? [{ numero: 1, montant: fin.montantPayeClient, mode: (sale.reglement && sale.reglement.mode) || 'especes' }] : []);
  const p = payments[paymentIdx];
  if (!p) return;

  const amt = Math.round(Number(p.montant) || 0);
  const nextRemaining = Math.min(fin.totalVente, fin.resteClient + amt);
  const ok = await openAppConfirmDialog({
    title: `Supprimer le versement #${p.numero || (paymentIdx + 1)}`,
    message: `Action critique : vous allez supprimer le versement de ${amt.toLocaleString()} FCFA (${formatPaymentModeLabel(p.mode)}) sur la facture ${sale.invoice_number || sale.id}.\n\n⚠️ Impacts automatiques :\n• Le montant payé sera réduit de ${amt.toLocaleString()} FCFA.\n• Le nouveau reste dû client passera à ${nextRemaining.toLocaleString()} FCFA.\n• Le dossier crédit client lié sera resynchronisé et l'opération sera tracée dans l'Audit.`,
    confirmText: 'Supprimer ce versement',
    variant: 'danger',
    icon: 'fa-trash'
  });
  if (!ok) return;

  const res = await api(`/api/sales/${encodeURIComponent(saleId)}/payments/${paymentIdx}`, 'DELETE');
  if (res && res.success) {
    showAppToast("Versement supprimé", res.message, "success", 4500);
    await Promise.all([loadSalesHistory(), loadClientCredits(), loadDailyCash()]);
    if (activeDetailSaleId === saleId) await openSaleDetailPage(saleId, false);
    if (document.getElementById('tab-entrees')?.classList.contains('active')) await loadEntreesTab();
  } else {
    showAppToast("Erreur", (res && res.message) || "Suppression impossible.", "error", 4500);
  }
}

function printActiveSaleDetailReceipt() {
  if (activeDetailSaleObj) {
    viewPrintReceipt('invoice', activeDetailSaleObj);
  }
}

function toggleAllSaleDetailItemChecks(checked) {
  document.querySelectorAll('.sale-detail-item-cb:not(:disabled)').forEach(cb => { cb.checked = checked; });
}

async function markSingleSaleItemStatus(idx, nextStatus) {
  if (!activeDetailSaleId) return;
  const res = await api(`/api/sales/${encodeURIComponent(activeDetailSaleId)}/delivery`, 'PUT', {
    item_indices: [idx],
    statut: nextStatus
  });
  if (res.success) {
    showAppToast('Suivi livraison mis à jour', res.message, 'success', 3500);
    await Promise.all([loadSalesHistory(), loadSupplierOrders()]);
    await openSaleDetailPage(activeDetailSaleId, false);
  } else {
    showAppToast('Erreur', res.message || 'Impossible de mettre à jour cet article.', 'error');
  }
}

async function markSelectedSaleItemsDelivered() {
  if (!activeDetailSaleId) return;
  const selected = Array.from(document.querySelectorAll('.sale-detail-item-cb:checked')).map(cb => Number(cb.value));
  if (selected.length === 0) {
    showAppToast('Aucune sélection', 'Cochez au moins un article non livré dans le tableau.', 'warning');
    return;
  }
  const res = await api(`/api/sales/${encodeURIComponent(activeDetailSaleId)}/delivery`, 'PUT', {
    item_indices: selected,
    statut: 'LIVRE'
  });
  if (res.success) {
    showAppToast('Articles livrés', res.message, 'success', 3500);
    await Promise.all([loadSalesHistory(), loadSupplierOrders()]);
    await openSaleDetailPage(activeDetailSaleId, false);
  } else {
    showAppToast('Erreur', res.message || 'Impossible de clôturer la sélection.', 'error');
  }
}

async function markAllSaleItemsDelivered() {
  if (!activeDetailSaleId) return;
  const ok = await openAppConfirmDialog({
    title: 'Livrer tous les articles & clôturer',
    message: 'Confirmez-vous que le client a récupéré l\'ensemble des articles de cette vente ?\nLes commandes fournisseurs liées seront automatiquement clôturées.',
    confirmText: 'Tout marquer livré',
    variant: 'primary',
    icon: 'fa-box-open'
  });
  if (!ok) return;
  const res = await api(`/api/sales/${encodeURIComponent(activeDetailSaleId)}/delivery`, 'PUT', {
    item_indices: 'all',
    statut: 'LIVRE'
  });
  if (res.success) {
    showAppToast('Vente livrée & clôturée', res.message, 'success', 4000);
    await Promise.all([loadSalesHistory(), loadSupplierOrders()]);
    await openSaleDetailPage(activeDetailSaleId, false);
  } else {
    showAppToast('Erreur', res.message || 'Erreur lors de la clôture.', 'error');
  }
}

async function openSaleClientPaymentModal() {
  if (!activeDetailSaleObj) return;
  const fin = computeSaleFinancialsClient(activeDetailSaleObj, activeDetailSaleLinkedOrders);
  if (fin.resteClient <= 0) {
    showAppToast('Facture soldée', 'Cette vente est déjà intégralement payée.', 'info');
    return;
  }
  const form = await openAppFormDialog({
    title: `Encaisser un versement — ${activeDetailSaleObj.invoice_number}`,
    message: `Client : ${activeDetailSaleObj.client ? activeDetailSaleObj.client.name : ''} • Reste à payer : ${fin.resteClient.toLocaleString()} FCFA.`,
    confirmText: 'Enregistrer le versement',
    icon: 'fa-hand-holding-dollar',
    fields: [
      { name: 'montant', label: 'Montant versé par le client (FCFA)', type: 'number', required: true, value: String(fin.resteClient), placeholder: 'Ex: 144500' },
      { name: 'mode_reglement', label: 'Mode de règlement (especes / momo / orange_money / virement)', value: 'especes', placeholder: 'especes' },
      { name: 'reference_piece', label: 'Référence transaction (Optionnel)', value: '', placeholder: 'Ex: ID MoMo / OM' },
      { name: 'motif', label: 'Motif / Note (Optionnel)', value: 'Complément règlement client', placeholder: 'Solde final ou acompte' }
    ],
    validate: (vals) => {
      const m = Number(vals.montant);
      if (!m || m <= 0) return 'Veuillez saisir un montant supérieur à 0 FCFA.';
      return null;
    }
  });
  if (!form) return;

  const res = await api(`/api/sales/${encodeURIComponent(activeDetailSaleObj.id)}/payment`, 'POST', {
    montant: Number(form.montant),
    mode_reglement: (form.mode_reglement || 'especes').trim().toLowerCase(),
    reference_piece: (form.reference_piece || '').trim(),
    motif: (form.motif || '').trim()
  });
  if (res.success) {
    showAppToast('Versement enregistré', res.message, 'success', 4500);
    await Promise.all([loadSalesHistory(), loadDailyCash(), loadClientCredits(), loadClients()]);
    await openSaleDetailPage(activeDetailSaleObj.id, false);
  } else {
    showAppToast('Erreur', res.message || 'Impossible d\'enregistrer le versement.', 'error');
  }
}

async function openSupplierOrderPaymentModal(orderId) {
  const order = (supplierOrdersList || []).find(o => o.id === orderId) || activeDetailSaleLinkedOrders.find(o => o.id === orderId);
  if (!order) return;
  const totalBuy = Number(order.total_ht) || 0;
  const paidSoFar = Number(order.montant_avance_verse) || 0;
  const remaining = Math.max(0, totalBuy - paidSoFar);

  const form = await openAppFormDialog({
    title: `Versement Fournisseur — ${order.order_number}`,
    message: `Fournisseur : ${order.supplier_name} • Coût total : ${totalBuy.toLocaleString()} F • Déjà versé : ${paidSoFar.toLocaleString()} F.`,
    confirmText: 'Enregistrer le versement',
    icon: 'fa-money-bill-transfer',
    fields: [
      { name: 'montant', label: 'Montant versé au fournisseur (FCFA)', type: 'number', required: true, value: remaining > 0 ? String(remaining) : '', placeholder: 'Ex: 1300000' },
      { name: 'mode_reglement', label: 'Mode (especes / momo / orange_money / virement)', value: 'especes' },
      { name: 'motif', label: 'Motif (Optionnel)', value: `Avance / Règlement ${order.supplier_name}` }
    ],
    validate: (vals) => (Number(vals.montant) > 0 ? null : 'Veuillez saisir un montant valide.')
  });
  if (!form) return;

  const res = await api(`/api/supplier-orders/${encodeURIComponent(orderId)}/payment`, 'POST', {
    montant: Number(form.montant),
    mode_reglement: (form.mode_reglement || 'especes').trim(),
    motif: (form.motif || '').trim()
  });
  if (res.success) {
    showAppToast('Versement fournisseur enregistré', res.message, 'success', 3500);
    await loadSupplierOrders();
    if (activeDetailSaleId && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
      await openSaleDetailPage(activeDetailSaleId, false);
    }
  } else {
    showAppToast('Erreur', res.message || 'Impossible d\'enregistrer ce versement.', 'error');
  }
}

async function deliverSupplierOrderToClient(orderId) {
  const ok = await openAppConfirmDialog({
    title: 'Marquer livré au client & clôturer',
    message: 'Confirmez-vous que la marchandise de cette commande fournisseur a été remise au client ?\nLa commande sera clôturée et les articles correspondants sur la vente seront marqués Livrés.',
    confirmText: 'Confirmer Livré & Clôturer',
    variant: 'primary',
    icon: 'fa-check-double'
  });
  if (!ok) return;

  const res = await api(`/api/supplier-orders/${encodeURIComponent(orderId)}/deliver-client`, 'POST', {});
  if (res.success) {
    showAppToast('Commande clôturée', res.message, 'success', 4000);
    await Promise.all([loadSupplierOrders(), loadSalesHistory()]);
    if (activeDetailSaleId && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
      await openSaleDetailPage(activeDetailSaleId, false);
    }
  } else {
    showAppToast('Erreur', res.message || 'Impossible de clôturer cette commande.', 'error');
  }
}

async function sendSaleWhatsAppReminder(kind = 'payment', overrideSaleId = null) {
  let sale = activeDetailSaleObj;
  if (overrideSaleId) {
    sale = findSaleRecord(overrideSaleId);
    if (!sale) {
      const r = await api(`/api/sales/${encodeURIComponent(overrideSaleId)}`);
      if (r && r.success && r.sale) sale = r.sale;
    }
  }
  if (!sale) return;

  const clientName = (sale.client && sale.client.name) || 'Client';
  const rawPhone = (sale.client && sale.client.phone) || '';
  const cleanPhone = typeof sanitizeWaPhone === 'function'
    ? sanitizeWaPhone(rawPhone)
    : String(rawPhone || '').replace(/\D/g, '');
  const compName = (companySettings && companySettings.name) || 'GRUND MATERIALS';
  const site = (companySettings && companySettings.physical_site) || (typeof getDefaultPhysicalSite === 'function' ? getDefaultPhysicalSite() : 'Douala');
  const fin = computeSaleFinancialsClient(sale);

  let msg = '';
  if (kind === 'payment') {
    msg = `Bonjour ${clientName},\n\n` +
      `Nous revenons vers vous concernant votre facture *${sale.invoice_number}* chez *${compName}*.\n\n` +
      `• Total Facture : *${fin.totalVente.toLocaleString()} FCFA*\n` +
      `• Avance déjà versée : *${fin.montantPayeClient.toLocaleString()} FCFA*\n` +
      `• Reste à régler : *${fin.resteClient.toLocaleString()} FCFA*\n\n` +
      `Vous pouvez passer solder le reliquat quand vous le souhaitez à notre boutique (${site}) ou par Mobile Money.\n` +
      `Merci pour votre confiance !`;
  } else {
    const itemsList = (sale.items || []).map(it => {
    const ref = getProductRefCode(it);
    return `• ${it.name}${ref ? ` [${ref}]` : ''} (×${it.quantite} ${it.unite_vente || ''})`;
  }).join('\n');
    msg = `Bonjour ${clientName},\n\n` +
      `Bonne nouvelle ! Votre commande (Facture *${sale.invoice_number}*) est *PRÊTE* et disponible pour récupération chez *${compName}*.\n\n` +
      `${itemsList}\n\n` +
      (fin.resteClient > 0 ? `Pour rappel, le solde restant à régler est de *${fin.resteClient.toLocaleString()} FCFA*.\n\n` : '') +
      `Adresse : ${site}.\n` +
      `À très bientôt !`;
  }

  const url = cleanPhone
    ? `https://api.whatsapp.com/send?phone=${encodeURIComponent(cleanPhone)}&text=${encodeURIComponent(msg)}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

/* ==========================================================================
   MODAL POST-VENTE : DISPATCH COMMANDES MULTI-FOURNISSEURS
   ========================================================================== */
async function openPostSaleSupplierDispatchModal(saleOrId, opts = {}) {
  let sale = (saleOrId && typeof saleOrId === 'object') ? saleOrId : findSaleRecord(saleOrId);
  if (!sale && typeof saleOrId === 'string') {
    const r = await api(`/api/sales/${encodeURIComponent(saleOrId)}`);
    if (r && r.success && r.sale) sale = r.sale;
  }
  if (!sale) return;

  if (!Array.isArray(suppliersList) || suppliersList.length === 0) {
    await loadSuppliers();
  }

  // Par sécurité devant le client, toujours masquer la marge à l'ouverture (clic sur l'œil pour voir)
  marginPrivacyHidden = true;
  updateMarginPrivacyEyeIcons();

  dispatchSaleContext = sale;
  dispatchAdvanceBySup = {};
  dispatchTransportBySup = {};

  const items = Array.isArray(sale.items) ? sale.items : [];
  const hasAnyBackorder = items.some(it => {
    const st = String(it.statut_livraison || ((Number(it.quantite_a_commander) > 0) ? 'A_COMMANDER' : 'LIVRE'));
    return !it.is_prestation && st === 'A_COMMANDER';
  });

  dispatchRowState = items.map((it, idx) => {
    const prod = !it.is_prestation ? findProductRecord(it.product_id, it.name) : null;
    const linkedSupIds = prod && typeof getProductSupplierIds === 'function' ? getProductSupplierIds(prod) : [];
    const defaultSupId = it.supplier_id || linkedSupIds[0] || (suppliersList[0] ? suppliersList[0].id : '');
    const saleQty = Number(it.quantite) || Number(it.quantite_demandee) || 1;
    const qtyToOrder = Number(it.quantite_a_commander) > 0 ? Number(it.quantite_a_commander) : saleQty;
    const unitBuy = getItemUnitPurchaseCost(it, prod);
    const st = String(it.statut_livraison || ((Number(it.quantite_a_commander) > 0) ? 'A_COMMANDER' : 'LIVRE'));
    const alreadyOrdered = (st === 'COMMANDE' || st === 'PRET_A_LIVRER' || st === 'LIVRE') && Boolean(it.supplier_order_id);
    const defaultChecked = !it.is_prestation && !alreadyOrdered && (hasAnyBackorder ? st === 'A_COMMANDER' : true);

    const isTileM2 = it.is_tile_m2 === true;
    const m2F = getStoredSaleItemM2Factor(it);

    return {
      item_index: idx,
      product_id: it.product_id,
      name: it.name,
      format: it.format || '',
      unite: it.unite_vente || '',
      is_prestation: Boolean(it.is_prestation),
      is_tile_m2: isTileM2,
      surface_par_carton_m2: m2F,
      original_quantite: saleQty,
      linkedSupIds,
      checked: defaultChecked,
      alreadyOrdered,
      supplier_id: defaultSupId,
      quantite: qtyToOrder,
      prix_achat_unitaire: unitBuy,
      prix_vente_unitaire: Number(it.prix_unitaire_ttc) || 0
    };
  });

  const titleEl = document.getElementById('dispatchSaleInvoiceTitle');
  if (titleEl) titleEl.innerText = sale.invoice_number || sale.id;

  const successBanner = document.getElementById('dispatchSaleSuccessBanner');
  if (successBanner) {
    if (opts && opts.justCreatedSale) {
      successBanner.style.display = 'block';
      successBanner.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px; font-weight:800; color:#15803d;">
          <i class="fa-solid fa-circle-check" style="font-size:16px;"></i>
          <span>Vente ${escapeDialogHtml(sale.invoice_number || '')} enregistrée avec succès !</span>
        </div>
        <div style="font-size:12px; color:#166534; margin-top:3px;">
          Certains articles ne sont pas en stock : choisissez ci-dessous le fournisseur pour chaque article puis cliquez sur <strong>« Commander »</strong> pour envoyer directement dans <strong>Commandes</strong>.
        </div>
      `;
    } else {
      successBanner.style.display = 'none';
    }
  }

  const fin = computeSaleFinancialsClient(sale);
  const banner = document.getElementById('dispatchSaleContextBanner');
  if (banner) {
    banner.innerHTML = `
      <strong>Client :</strong> ${escapeDialogHtml(sale.client ? sale.client.name : 'Client Comptoir')}
      &nbsp;•&nbsp; <strong>Total Vente :</strong> ${fin.totalVente.toLocaleString()} FCFA
      &nbsp;•&nbsp; <strong>Avance Encaissée Client :</strong> <span style="color:#15803d; font-weight:800;">${fin.montantPayeClient.toLocaleString()} FCFA</span>
      ${fin.resteClient > 0 ? `&nbsp;•&nbsp; <strong>Reste Client :</strong> <span style="color:#dc2626; font-weight:800;">${fin.resteClient.toLocaleString()} FCFA</span>` : ''}
    `;
  }

  const delivEl = document.getElementById('dispatchDeliveryDateInput');
  if (delivEl) delivEl.value = '';
  const notesEl = document.getElementById('dispatchNotesInput');
  if (notesEl) notesEl.value = '';

  renderPostSaleDispatchRows();
  document.getElementById('modalPostSaleSupplierDispatch').style.display = 'flex';
}

function closePostSaleSupplierDispatchModal() {
  const m = document.getElementById('modalPostSaleSupplierDispatch');
  if (m) m.style.display = 'none';
}

function printDispatchSaleReceiptNow() {
  if (dispatchSaleContext) {
    viewPrintReceipt('invoice', dispatchSaleContext);
  }
}

function openDispatchSaleDetailNow() {
  const id = dispatchSaleContext && dispatchSaleContext.id;
  closePostSaleSupplierDispatchModal();
  if (id) navigateTo('sale-detail', { id });
}

function renderPostSaleDispatchRows() {
  const tbody = document.getElementById('tbodyDispatchOrderRows');
  if (!tbody) return;

  const supOpts = (suppliersList || []).map(s =>
    `<option value="${escapeDialogHtml(s.id)}">${escapeDialogHtml(s.name)}${s.city ? ' (' + escapeDialogHtml(s.city) + ')' : ''}</option>`
  ).join('');

  tbody.innerHTML = dispatchRowState.map((row, idx) => {
    const m2F = row.is_tile_m2 ? (Number(row.surface_par_carton_m2) || 1) : 1;
    const lineBuy = Math.round((Number(row.quantite) || 0) * m2F * (Number(row.prix_achat_unitaire) || 0));
    const surfTot = row.is_tile_m2 ? Math.round((Number(row.quantite) || 0) * m2F * 100) / 100 : 0;
    const linkedPills = (!row.alreadyOrdered && Array.isArray(row.linkedSupIds) && row.linkedSupIds.length > 0)
      ? `<div class="dispatch-sup-pills">${row.linkedSupIds.map(sid => {
          const sObj = (suppliersList || []).find(s => s.id === sid);
          if (!sObj) return '';
          const active = row.supplier_id === sid;
          return `<button type="button" class="dispatch-sup-pill ${active ? 'is-active' : ''}" onclick="selectDispatchRowSupplierPill(${idx}, '${escapeDialogHtml(sid)}')">
            <i class="fa-solid ${active ? 'fa-check-circle' : 'fa-circle'}"></i> ${escapeDialogHtml(sObj.name)}
          </button>`;
        }).join('')}</div>`
      : '';
    return `
      <tr style="${row.alreadyOrdered ? 'opacity:0.6; background:#f8fafc;' : ''}">
        <td style="text-align:center;">
          <input type="checkbox" ${row.checked ? 'checked' : ''} ${row.alreadyOrdered ? 'disabled' : ''} onchange="onDispatchRowToggle(${idx}, this.checked)">
        </td>
        <td>
          <strong>${escapeDialogHtml(row.name)}</strong>${renderProductRefBadge(getProductRefCode(row))}
          ${(row.format || row.is_tile_m2) ? `<div style="font-size:11px; color:#64748b;">${escapeDialogHtml([row.format, row.is_tile_m2 ? `${formatM2Value(m2F)} m²/ctn` : ''].filter(Boolean).join(' • '))}</div>` : ''}
          ${row.alreadyOrdered ? '<span class="status-pill blue" style="font-size:10px;">Déjà commandé</span>' : ''}
        </td>
        <td style="text-align:center;">
          <input type="number" class="form-control" style="width:86px; min-width:74px; margin:0 auto; padding:5px 6px; font-size:13px; font-weight:800; color:#0f172a; text-align:center;" value="${row.quantite}" min="0.1" step="any" ${row.alreadyOrdered ? 'disabled' : ''} oninput="onDispatchRowField(${idx}, 'quantite', this.value)">
          ${row.unite ? `<div style="font-size:10px; color:#64748b; margin-top:2px;">${escapeDialogHtml(row.unite)}${row.is_tile_m2 ? ` (${formatM2Value(surfTot)} m²)` : ''}</div>` : ''}
        </td>
        <td>
          ${linkedPills}
          <select class="form-control" style="padding:4px 6px; font-size:12px;" ${row.alreadyOrdered ? 'disabled' : ''} onchange="onDispatchRowField(${idx}, 'supplier_id', this.value)" id="dispatchSupSel_${idx}">
            <option value="">-- Choisir fournisseur --</option>
            ${supOpts}
          </select>
        </td>
        <td>
          <input type="number" class="form-control" style="padding:4px 6px; font-size:12px; text-align:right;" value="${row.prix_achat_unitaire}" min="0" ${row.alreadyOrdered ? 'disabled' : ''} oninput="onDispatchRowField(${idx}, 'prix_achat_unitaire', this.value)">
          ${row.is_tile_m2 ? `<div style="font-size:9.5px; color:#64748b; text-align:right; margin-top:2px;">FCFA / m²</div>` : ''}
        </td>
        <td style="text-align:right; font-weight:700;" id="dispatchLineTotal_${idx}">${lineBuy.toLocaleString()} F</td>
      </tr>
    `;
  }).join('');

  dispatchRowState.forEach((row, idx) => {
    const sel = document.getElementById(`dispatchSupSel_${idx}`);
    if (sel && row.supplier_id) sel.value = row.supplier_id;
  });

  recomputeDispatchModalSummary(true);
}

function selectDispatchRowSupplierPill(idx, supId) {
  if (!dispatchRowState[idx]) return;
  dispatchRowState[idx].supplier_id = supId;
  dispatchRowState[idx].checked = true;
  renderPostSaleDispatchRows();
}

function onDispatchRowToggle(idx, checked) {
  if (!dispatchRowState[idx]) return;
  dispatchRowState[idx].checked = checked;
  recomputeDispatchModalSummary(true);
}

function onDispatchRowField(idx, field, val) {
  if (!dispatchRowState[idx]) return;
  if (field === 'supplier_id') {
    dispatchRowState[idx].supplier_id = val;
    recomputeDispatchModalSummary(true);
    return;
  }
  dispatchRowState[idx][field] = parseFloat(val) || 0;
  const lineEl = document.getElementById(`dispatchLineTotal_${idx}`);
  if (lineEl) {
    const m2F = dispatchRowState[idx].is_tile_m2 ? (Number(dispatchRowState[idx].surface_par_carton_m2) || 1) : 1;
    const tot = Math.round((Number(dispatchRowState[idx].quantite) || 0) * m2F * (Number(dispatchRowState[idx].prix_achat_unitaire) || 0));
    lineEl.innerText = `${tot.toLocaleString()} F`;
  }
  recomputeDispatchModalSummary(true);
}

function onDispatchSupplierAdvanceInput(supKey, val) {
  dispatchAdvanceBySup[supKey] = Math.max(0, Math.round(parseFloat(val) || 0));
  recomputeDispatchModalSummary(false);
}

function onDispatchSupplierTransportInput(supKey, val) {
  dispatchTransportBySup[supKey] = Math.max(0, Math.round(parseFloat(val) || 0));
  recomputeDispatchModalSummary(false);
}

function recomputeDispatchModalSummary(rebuildAdvanceInputs = false) {
  if (!dispatchSaleContext) return;
  const fin = computeSaleFinancialsClient(dispatchSaleContext);
  const checkedRows = dispatchRowState.filter(r => r.checked && !r.alreadyOrdered);

  // Regrouper par fournisseur les lignes commandées
  const supGroups = new Map();
  let totalOrderPurchase = 0;
  checkedRows.forEach(r => {
    const key = r.supplier_id || 'UNASSIGNED';
    const sup = (suppliersList || []).find(s => s.id === r.supplier_id);
    const label = sup ? sup.name : 'Fournisseur non sélectionné';
    const m2F = r.is_tile_m2 ? (Number(r.surface_par_carton_m2) || 1) : 1;
    const lineBuy = Math.round((Number(r.quantite) || 0) * m2F * (Number(r.prix_achat_unitaire) || 0));
    totalOrderPurchase += lineBuy;
    if (!supGroups.has(key)) supGroups.set(key, { key, label, totalBuy: 0, count: 0 });
    const g = supGroups.get(key);
    g.totalBuy += lineBuy;
    g.count++;
  });

  // Coût d'achat GLOBAL sur TOUS les articles de la vente (articles commandés + articles déjà en stock)
  // -> garantit une marge potentielle 100% cohérente avec la page Vendre !
  let totalAllSaleItemsPurchase = 0;
  dispatchRowState.forEach(r => {
    if (r.is_prestation) return;
    const m2F = r.is_tile_m2 ? (Number(r.surface_par_carton_m2) || 1) : 1;
    const effectiveQty = (r.checked && !r.alreadyOrdered)
      ? (Number(r.quantite) || 0)
      : (Number(r.original_quantite) || Number(r.quantite) || 0);
    totalAllSaleItemsPurchase += Math.round(effectiveQty * m2F * (Number(r.prix_achat_unitaire) || 0));
  });

  if (rebuildAdvanceInputs) {
    const listEl = document.getElementById('dispatchSupplierAdvancesList');
    if (listEl) {
      if (supGroups.size === 0) {
        listEl.innerHTML = '<div style="font-size:12px; color:#64748b;">Cochez au moins un article ci-dessus pour préparer la commande fournisseur.</div>';
      } else {
        const singleGroup = supGroups.size === 1;
        listEl.innerHTML = Array.from(supGroups.values()).map(g => {
          if (dispatchAdvanceBySup[g.key] === undefined) {
            dispatchAdvanceBySup[g.key] = singleGroup ? Math.min(fin.montantPayeClient, g.totalBuy) : 0;
          }
          if (dispatchTransportBySup[g.key] === undefined) {
            dispatchTransportBySup[g.key] = 0;
          }
          const valAdv = dispatchAdvanceBySup[g.key];
          const valTr = dispatchTransportBySup[g.key];
          return `
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; background:#fff; padding:8px 10px; border-radius:6px; border:1px solid #fde68a;">
              <div style="font-size:12px;">
                <strong>${escapeDialogHtml(g.label)}</strong>
                <span style="color:#64748b;"> (${g.count} article(s) • Achat : ${g.totalBuy.toLocaleString()} F)</span>
              </div>
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <div style="display:flex; align-items:center; gap:5px;">
                  <label style="font-size:11px; color:#b45309; margin:0; font-weight:700; white-space:nowrap;"><i class="fa-solid fa-truck"></i> Transport (F) :</label>
                  <input type="number" class="form-control" style="width:115px; padding:4px 8px; font-size:12.5px; text-align:right; font-weight:700;" value="${valTr}" min="0" placeholder="0" oninput="onDispatchSupplierTransportInput('${escapeDialogHtml(g.key)}', this.value)">
                </div>
                <div style="display:flex; align-items:center; gap:5px;">
                  <label style="font-size:11px; color:#92400e; margin:0; font-weight:700; white-space:nowrap;">Avance reversée (F) :</label>
                  <input type="number" class="form-control" style="width:130px; padding:4px 8px; font-size:12.5px; text-align:right; font-weight:700;" value="${valAdv}" min="0" placeholder="0" oninput="onDispatchSupplierAdvanceInput('${escapeDialogHtml(g.key)}', this.value)">
                </div>
              </div>
            </div>
          `;
        }).join('');
      }
    }
  }

  let totalSupAdvances = 0;
  let totalTransport = 0;
  supGroups.forEach((_, key) => {
    totalSupAdvances += Number(dispatchAdvanceBySup[key]) || 0;
    totalTransport += Number(dispatchTransportBySup[key]) || 0;
  });

  // Inclure aussi les éventuels frais de transport déjà enregistrés sur d'autres commandes liées à cette vente
  const existingTransport = Number(fin.fraisTransport) || 0;
  const grandTotalCost = totalAllSaleItemsPurchase + totalTransport + existingTransport;
  const potentialMargin = fin.totalVente - grandTotalCost;
  const netCash = fin.montantPayeClient - totalSupAdvances - totalTransport;

  const elSale = document.getElementById('dispatchSumSale');
  const elBuy = document.getElementById('dispatchSumPurchase');
  const elMar = document.getElementById('dispatchSumMargin');
  const elNet = document.getElementById('dispatchSumNetCash');
  if (elSale) elSale.innerText = `${fin.totalVente.toLocaleString()} FCFA`;
  if (elBuy) {
    const trDisplay = totalTransport + existingTransport;
    elBuy.innerHTML = trDisplay > 0
      ? `${grandTotalCost.toLocaleString()} FCFA <span style="display:block; font-size:10.5px; color:#b45309; font-weight:600;">(dont ${trDisplay.toLocaleString()} F transport)</span>`
      : `${grandTotalCost.toLocaleString()} FCFA`;
  }
  if (elMar) {
    if (marginPrivacyHidden) {
      elMar.innerText = '••••••';
      elMar.style.color = '#0f766e';
    } else {
      elMar.innerText = `${potentialMargin >= 0 ? '+' : ''}${potentialMargin.toLocaleString()} FCFA`;
      elMar.style.color = potentialMargin >= 0 ? '#0f766e' : '#dc2626';
    }
  }
  if (elNet) {
    if (marginPrivacyHidden) {
      elNet.innerText = '••••••';
      elNet.style.color = '#15803d';
    } else {
      elNet.innerText = `${netCash.toLocaleString()} FCFA`;
      elNet.style.color = netCash >= 0 ? '#15803d' : '#dc2626';
    }
  }
  updateMarginPrivacyEyeIcons();
}

async function submitPostSaleSupplierDispatch() {
  if (!dispatchSaleContext) return;
  const selected = dispatchRowState.filter(r => r.checked && !r.alreadyOrdered);
  if (selected.length === 0) {
    showAppToast('Aucun article sélectionné', 'Cochez au moins un article à commander chez un fournisseur.', 'warning');
    return;
  }
  const missingSup = selected.find(r => !r.supplier_id);
  if (missingSup) {
    showAppToast('Fournisseur requis', `Veuillez sélectionner un fournisseur pour « ${missingSup.name} ».`, 'warning');
    return;
  }

  const assignments = selected.map(r => {
    const sup = (suppliersList || []).find(s => s.id === r.supplier_id);
    return {
      item_index: r.item_index,
      product_id: r.product_id,
      name: r.name,
      supplier_id: r.supplier_id,
      supplier_name: sup ? sup.name : 'Fournisseur Usine',
      is_tile_m2: Boolean(r.is_tile_m2),
      surface_par_carton_m2: r.is_tile_m2 ? (Number(r.surface_par_carton_m2) || 1) : 1,
      quantite: Number(r.quantite) || 1,
      prix_achat_unitaire: Number(r.prix_achat_unitaire) || 0
    };
  });

  const payload = {
    assignments,
    supplier_advances: dispatchAdvanceBySup,
    supplier_transports: dispatchTransportBySup,
    livraison_prevue: (document.getElementById('dispatchDeliveryDateInput')?.value || '').trim(),
    notes: (document.getElementById('dispatchNotesInput')?.value || '').trim()
  };

  const res = await api(`/api/sales/${encodeURIComponent(dispatchSaleContext.id)}/dispatch-supplier-orders`, 'POST', payload);
  if (res.success) {
    closePostSaleSupplierDispatchModal();
    await Promise.all([loadSalesHistory(), loadSupplierOrders()]);
    const orderNums = (res.created_orders || []).map(o => o.order_number).join(', ');
    showAppToast(
      'Commande(s) envoyée(s) dans Commandes',
      `${res.message || 'Commandes créées.'}${orderNums ? ` (${orderNums})` : ''}`,
      'success',
      5000
    );
    // Diriger directement vers Commandes Fournisseurs pour le suivi immédiat
    navigateTo('commandes');
  } else {
    showAppToast('Erreur', res.message || 'Impossible de générer les commandes fournisseurs.', 'error');
  }
}

/* ==========================================================================
   ÉDITION & SUPPRESSION RÉSERVÉES AU DIRECTEUR+ (VENTES, COMMANDES, DÉPENSES)
   ========================================================================== */
let editingSaleCtx = null;
let editingSaleRows = [];

async function openEditSaleModal(saleId) {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Modification réservée au Directeur et aux profils supérieurs.", "warning");
    return;
  }
  let sale = findSaleRecord(saleId) || activeDetailSaleObj;
  if (!sale || sale.id !== saleId) {
    const r = await api(`/api/sales/${encodeURIComponent(saleId)}`);
    if (r && r.success && r.sale) sale = r.sale;
  }
  if (!sale) {
    showAppToast("Vente introuvable", "Impossible de charger cette vente.", "error");
    return;
  }

  editingSaleCtx = sale;
  editingSaleRows = (sale.items || []).map((it, idx) => ({
    item_index: idx,
    product_id: it.product_id || '',
    name: it.name || 'Article',
    format: it.format || '',
    unite_vente: it.unite_vente || '',
    is_prestation: Boolean(it.is_prestation),
    is_tile_m2: it.is_tile_m2 === true,
    surface_par_carton_m2: getStoredSaleItemM2Factor(it),
    quantite: Number(it.quantite) || 1,
    prix_unitaire_ttc: Number(it.prix_unitaire_ttc) || 0,
    prix_achat_unitaire: getItemUnitPurchaseCost(it)
  }));

  const titleEl = document.getElementById('editSaleInvoiceTitle');
  if (titleEl) titleEl.innerText = sale.invoice_number || sale.id;

  const cliSel = document.getElementById('editSaleClientSelect');
  if (cliSel) {
    cliSel.innerHTML = (clientsList || []).map(c =>
      `<option value="${escapeHtmlAttr(c.id)}">${escapeDialogHtml(c.name)}${c.phone ? ' — ' + escapeDialogHtml(c.phone) : ''}</option>`
    ).join('');
    if (sale.client && sale.client.id && Array.from(cliSel.options).some(o => o.value === sale.client.id)) {
      cliSel.value = sale.client.id;
    }
    cliSel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const modeEl = document.getElementById('editSalePayMode');
  if (modeEl) modeEl.value = (sale.reglement && sale.reglement.mode) || 'especes';
  const discEl = document.getElementById('editSaleDiscountInput');
  if (discEl) discEl.value = Number(sale.remise_fcfa) || 0;
  const dueEl = document.getElementById('editSaleDueDateInput');
  if (dueEl) dueEl.value = (sale.reglement && sale.reglement.date_echeance) || '';
  const obsEl = document.getElementById('editSaleObsInput');
  if (obsEl) obsEl.value = sale.observations || '';

  renderEditSaleItems();
  document.getElementById('modalEditSale').style.display = 'flex';
}

function closeEditSaleModal() {
  const m = document.getElementById('modalEditSale');
  if (m) m.style.display = 'none';
  editingSaleCtx = null;
  editingSaleRows = [];
}

function renderEditSaleItems() {
  const tbody = document.getElementById('tbodyEditSaleItems');
  if (!tbody) return;
  tbody.innerHTML = editingSaleRows.map((r, idx) => {
    const m2F = r.is_tile_m2 ? (Number(r.surface_par_carton_m2) || 1) : 1;
    const lineTot = Math.round((Number(r.quantite) || 0) * m2F * (Number(r.prix_unitaire_ttc) || 0));
    return `
      <tr>
        <td>
          <strong>${escapeDialogHtml(r.name)}</strong>${renderProductRefBadge(getProductRefCode(r))}
          ${(r.format || r.is_tile_m2) ? `<div style="font-size:10.5px; color:#64748b;">${escapeDialogHtml([r.format, r.is_tile_m2 ? `${formatM2Value(m2F)} m²/ctn` : ''].filter(Boolean).join(' • '))}</div>` : ''}
        </td>
        <td style="text-align:center;">
          <input type="number" class="form-control" style="width:78px; padding:4px 6px; text-align:center; font-weight:700;" value="${r.quantite}" min="0.1" step="any" oninput="onEditSaleRowChange(${idx}, 'quantite', this.value)">
          ${r.is_tile_m2 ? `<div style="font-size:9.5px; color:#64748b;">ctn (${formatM2Value((Number(r.quantite) || 0) * m2F)} m²)</div>` : ''}
        </td>
        <td style="text-align:right;">
          <input type="number" class="form-control" style="width:108px; padding:4px 6px; text-align:right; font-weight:700;" value="${r.prix_unitaire_ttc}" min="0" oninput="onEditSaleRowChange(${idx}, 'prix_unitaire_ttc', this.value)">
          ${r.is_tile_m2 ? `<div style="font-size:9.5px; color:#64748b;">F/m²</div>` : ''}
        </td>
        <td style="text-align:right;">
          <input type="number" class="form-control" style="width:108px; padding:4px 6px; text-align:right;" value="${r.prix_achat_unitaire}" min="0" ${r.is_prestation ? 'disabled' : ''} oninput="onEditSaleRowChange(${idx}, 'prix_achat_unitaire', this.value)">
          ${r.is_tile_m2 ? `<div style="font-size:9.5px; color:#64748b;">F/m²</div>` : ''}
        </td>
        <td style="text-align:right; font-weight:700;" id="editSaleLineTot_${idx}">${lineTot.toLocaleString()} F</td>
        <td style="text-align:center;">
          ${editingSaleRows.length > 1 ? `<button type="button" class="btn btn-sm btn-outline-danger" style="padding:2px 6px;" onclick="removeEditSaleRow(${idx})" title="Retirer cette ligne"><i class="fa-solid fa-trash"></i></button>` : ''}
        </td>
      </tr>
    `;
  }).join('');
  recomputeEditSaleTotals();
}

function onEditSaleRowChange(idx, field, val) {
  if (!editingSaleRows[idx]) return;
  editingSaleRows[idx][field] = parseFloat(val) || 0;
  const el = document.getElementById(`editSaleLineTot_${idx}`);
  if (el) {
    const m2F = editingSaleRows[idx].is_tile_m2 ? (Number(editingSaleRows[idx].surface_par_carton_m2) || 1) : 1;
    const t = Math.round((Number(editingSaleRows[idx].quantite) || 0) * m2F * (Number(editingSaleRows[idx].prix_unitaire_ttc) || 0));
    el.innerText = `${t.toLocaleString()} F`;
  }
  recomputeEditSaleTotals();
}

function removeEditSaleRow(idx) {
  if (editingSaleRows.length <= 1) return;
  editingSaleRows.splice(idx, 1);
  renderEditSaleItems();
}

function recomputeEditSaleTotals() {
  if (!editingSaleCtx) return;
  const gross = editingSaleRows.reduce((s, r) => {
    const m2F = r.is_tile_m2 ? (Number(r.surface_par_carton_m2) || 1) : 1;
    return s + Math.round((Number(r.quantite) || 0) * m2F * (Number(r.prix_unitaire_ttc) || 0));
  }, 0);
  const disc = Math.max(0, Math.round(parseFloat(document.getElementById('editSaleDiscountInput')?.value) || 0));
  const nextTot = Math.max(0, gross - disc);
  const alreadyPaid = (editingSaleCtx.reglement && editingSaleCtx.reglement.montant_paye !== undefined)
    ? Number(editingSaleCtx.reglement.montant_paye)
    : Number(editingSaleCtx.total_ttc || 0);
  const nextDue = Math.max(0, nextTot - Math.min(nextTot, alreadyPaid));

  const elPaid = document.getElementById('editSaleAlreadyPaidDisplay');
  const elDue = document.getElementById('editSaleNextDueDisplay');
  const elTot = document.getElementById('editSaleNewTotalDisplay');
  if (elPaid) elPaid.innerText = `${Math.min(nextTot, alreadyPaid).toLocaleString()} FCFA`;
  if (elDue) elDue.innerText = `${nextDue.toLocaleString()} FCFA`;
  if (elTot) elTot.innerText = `${nextTot.toLocaleString()} FCFA`;
}

async function submitEditSale() {
  if (!editingSaleCtx || editingSaleRows.length === 0) return;
  const saleId = editingSaleCtx.id;
  const payload = {
    client_id: document.getElementById('editSaleClientSelect')?.value || '',
    mode_reglement: document.getElementById('editSalePayMode')?.value || 'especes',
    remise_globale_fcfa: Math.max(0, Math.round(parseFloat(document.getElementById('editSaleDiscountInput')?.value) || 0)),
    date_echeance: (document.getElementById('editSaleDueDateInput')?.value || '').trim(),
    observations: (document.getElementById('editSaleObsInput')?.value || '').trim(),
    items: editingSaleRows
  };

  const res = await api(`/api/sales/${encodeURIComponent(saleId)}`, 'PUT', payload);
  if (res.success) {
    closeEditSaleModal();
    showAppToast("Vente modifiée", res.message || "Modifications enregistrées.", "success", 4000);
    await Promise.all([loadSalesHistory(), loadDailyCash(), loadStockInventory(), loadClientCredits()]);
    if (activeDetailSaleId === saleId && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
      await openSaleDetailPage(saleId, false);
    }
  } else {
    showAppToast("Erreur", res.message || "Impossible de modifier cette vente.", "error", 4500);
  }
}

async function deleteSaleById(saleId, invoiceNum = '') {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Annulation réservée au Directeur et aux profils supérieurs.", "warning");
    return;
  }
  const ok = await confirmCriticalDeleteWithDependencies('sale', saleId, {
    title: `Annuler & supprimer ${invoiceNum || saleId}`,
    fallbackMessage: `Confirmez-vous l'annulation définitive de la vente ${invoiceNum || saleId} ?`,
    confirmText: 'Confirmer la suppression',
    icon: 'fa-trash'
  });
  if (!ok) return;

  const res = await api(`/api/sales/${encodeURIComponent(saleId)}`, 'DELETE');
  if (res.success) {
    showAppToast("Vente annulée", res.message || "Vente supprimée.", "success", 4500);
    await Promise.all([loadSalesHistory(), loadDailyCash(), loadStockInventory(), loadClientCredits(), loadSupplierOrders()]);
    if (activeDetailSaleId === saleId) {
      activeDetailSaleId = null;
      activeDetailSaleObj = null;
      navigateTo('sales-history');
    }
  } else {
    showAppToast("Erreur", res.message || "Impossible d'annuler cette vente.", "error", 4500);
  }
}

function deleteActiveSaleDetail() {
  if (!activeDetailSaleObj) return;
  deleteSaleById(activeDetailSaleObj.id, activeDetailSaleObj.invoice_number);
}

// --- MODIFICATION & SUPPRESSION COMMANDE FOURNISSEUR (DIRECTEUR+) ---
let editingSupOrderCtx = null;
let editingSupOrderRows = [];

function openEditSupplierOrderModal(orderId) {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Modification réservée au Directeur et aux profils supérieurs.", "warning");
    return;
  }
  const order = (supplierOrdersList || []).find(o => o.id === orderId) || (activeDetailSaleLinkedOrders || []).find(o => o.id === orderId);
  if (!order) {
    showAppToast("Commande introuvable", "Impossible de charger cette commande fournisseur.", "error");
    return;
  }

  editingSupOrderCtx = order;
  editingSupOrderRows = (order.articles || []).map(a => ({ ...a }));

  const titleEl = document.getElementById('editSupOrderNumberTitle');
  if (titleEl) titleEl.innerText = order.order_number || order.id;

  const supSel = document.getElementById('editSupOrderSupplierSelect');
  if (supSel) {
    supSel.innerHTML = (suppliersList || []).map(s =>
      `<option value="${escapeHtmlAttr(s.id)}">${escapeDialogHtml(s.name)}${s.city ? ' (' + escapeDialogHtml(s.city) + ')' : ''}</option>`
    ).join('');
    if (order.supplier_id) supSel.value = order.supplier_id;
    supSel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const stSel = document.getElementById('editSupOrderStatusSelect');
  if (stSel) {
    stSel.value = (order.cloture || order.statut_livraison_client === 'LIVRE_CLOTURE')
      ? 'LIVRE_CLOTURE'
      : (order.statut === 'RECU' ? 'RECU' : 'EN_COURS');
  }
  const trEl = document.getElementById('editSupOrderTransportInput');
  if (trEl) trEl.value = Number(order.frais_transport) || 0;
  const advEl = document.getElementById('editSupOrderAdvanceInput');
  if (advEl) advEl.value = Number(order.montant_avance_verse) || 0;
  const delEl = document.getElementById('editSupOrderDeliveryDateInput');
  if (delEl) delEl.value = order.livraison_prevue || '';
  const motEl = document.getElementById('editSupOrderMotifInput');
  if (motEl) motEl.value = order.motif || '';

  renderEditSupOrderItems();
  document.getElementById('modalEditSupplierOrder').style.display = 'flex';
}

function closeEditSupplierOrderModal() {
  const m = document.getElementById('modalEditSupplierOrder');
  if (m) m.style.display = 'none';
  editingSupOrderCtx = null;
  editingSupOrderRows = [];
}

function renderEditSupOrderItems() {
  const tbody = document.getElementById('tbodyEditSupOrderItems');
  if (!tbody) return;
  tbody.innerHTML = editingSupOrderRows.map((a, idx) => {
    const m2F = a.is_tile_m2 === true ? (Number(a.surface_par_carton_m2) || 1) : 1;
    const tot = Math.round((Number(a.quantite) || 0) * m2F * (Number(a.prix_achat_unitaire) || 0));
    return `
      <tr>
        <td>
          <strong>${escapeDialogHtml(a.name || 'Article')}</strong>${renderProductRefBadge(getProductRefCode(a))}
          ${a.is_tile_m2 ? `<div style="font-size:10px; color:#64748b;">${formatM2Value(m2F)} m²/ctn</div>` : ''}
        </td>
        <td style="text-align:center;">
          <input type="number" class="form-control" style="width:82px; padding:4px 6px; text-align:center; font-weight:700;" value="${a.quantite}" min="0.1" step="any" oninput="onEditSupOrderRowChange(${idx}, 'quantite', this.value)">
        </td>
        <td style="text-align:right;">
          <input type="number" class="form-control" style="width:115px; padding:4px 6px; text-align:right; font-weight:700;" value="${a.prix_achat_unitaire}" min="0" oninput="onEditSupOrderRowChange(${idx}, 'prix_achat_unitaire', this.value)">
          ${a.is_tile_m2 ? `<div style="font-size:9.5px; color:#64748b;">F/m²</div>` : ''}
        </td>
        <td style="text-align:right; font-weight:700;" id="editSupOrderLineTot_${idx}">${tot.toLocaleString()} F</td>
        <td style="text-align:center;">
          ${editingSupOrderRows.length > 1 ? `<button type="button" class="btn btn-sm btn-outline-danger" style="padding:2px 6px;" onclick="removeEditSupOrderRow(${idx})"><i class="fa-solid fa-trash"></i></button>` : ''}
        </td>
      </tr>
    `;
  }).join('');
  recomputeEditSupOrderTotals();
}

function onEditSupOrderRowChange(idx, field, val) {
  if (!editingSupOrderRows[idx]) return;
  editingSupOrderRows[idx][field] = parseFloat(val) || 0;
  const el = document.getElementById(`editSupOrderLineTot_${idx}`);
  if (el) {
    const m2F = editingSupOrderRows[idx].is_tile_m2 === true ? (Number(editingSupOrderRows[idx].surface_par_carton_m2) || 1) : 1;
    const t = Math.round((Number(editingSupOrderRows[idx].quantite) || 0) * m2F * (Number(editingSupOrderRows[idx].prix_achat_unitaire) || 0));
    el.innerText = `${t.toLocaleString()} F`;
  }
  recomputeEditSupOrderTotals();
}

function removeEditSupOrderRow(idx) {
  if (editingSupOrderRows.length <= 1) return;
  editingSupOrderRows.splice(idx, 1);
  renderEditSupOrderItems();
}

function recomputeEditSupOrderTotals() {
  const buyTot = editingSupOrderRows.reduce((s, a) => {
    const m2F = a.is_tile_m2 === true ? (Number(a.surface_par_carton_m2) || 1) : 1;
    return s + Math.round((Number(a.quantite) || 0) * m2F * (Number(a.prix_achat_unitaire) || 0));
  }, 0);
  const tr = Math.max(0, Math.round(parseFloat(document.getElementById('editSupOrderTransportInput')?.value) || 0));
  const el = document.getElementById('editSupOrderTotalDisplay');
  if (el) {
    el.innerText = tr > 0
      ? `${(buyTot + tr).toLocaleString()} FCFA (Achat ${buyTot.toLocaleString()} + Transport ${tr.toLocaleString()})`
      : `${buyTot.toLocaleString()} FCFA`;
  }
}

async function submitEditSupplierOrder() {
  if (!editingSupOrderCtx || editingSupOrderRows.length === 0) return;
  const orderId = editingSupOrderCtx.id;
  const supId = document.getElementById('editSupOrderSupplierSelect')?.value || '';
  const supObj = (suppliersList || []).find(s => s.id === supId);
  const payload = {
    supplier_id: supId,
    supplier_name: supObj ? supObj.name : editingSupOrderCtx.supplier_name,
    statut: document.getElementById('editSupOrderStatusSelect')?.value || 'EN_COURS',
    frais_transport: Math.max(0, Math.round(parseFloat(document.getElementById('editSupOrderTransportInput')?.value) || 0)),
    montant_avance_verse: Math.max(0, Math.round(parseFloat(document.getElementById('editSupOrderAdvanceInput')?.value) || 0)),
    livraison_prevue: (document.getElementById('editSupOrderDeliveryDateInput')?.value || '').trim(),
    motif: (document.getElementById('editSupOrderMotifInput')?.value || '').trim(),
    articles: editingSupOrderRows
  };

  const res = await api(`/api/supplier-orders/${encodeURIComponent(orderId)}`, 'PUT', payload);
  if (res.success) {
    closeEditSupplierOrderModal();
    showAppToast("Commande modifiée", res.message || "Commande mise à jour.", "success", 4000);
    await Promise.all([loadSupplierOrders(), loadSalesHistory(), loadDailyCash()]);
    if (activeDetailSaleId && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
      await openSaleDetailPage(activeDetailSaleId, false);
    }
  } else {
    showAppToast("Erreur", res.message || "Impossible de modifier cette commande.", "error", 4500);
  }
}

async function deleteSupplierOrder(orderId, orderNum = '') {
  if (!isDirectorOrHigherUser()) {
    showAppToast("Accès réservé", "Suppression réservée au Directeur et aux profils supérieurs.", "warning");
    return;
  }
  const ok = await confirmCriticalDeleteWithDependencies('supplier-order', orderId, {
    title: `Supprimer ${orderNum || orderId}`,
    fallbackMessage: `Confirmez-vous la suppression de la commande fournisseur ${orderNum || orderId} ?`,
    confirmText: 'Supprimer la commande',
    icon: 'fa-trash'
  });
  if (!ok) return;

  const res = await api(`/api/supplier-orders/${encodeURIComponent(orderId)}`, 'DELETE');
  if (res.success) {
    showAppToast("Commande supprimée", res.message || "Commande supprimée.", "success", 4500);
    await Promise.all([loadSupplierOrders(), loadSalesHistory(), loadDailyCash(), loadStockInventory()]);
    if (activeDetailSaleId && document.getElementById('viewSaleDetail')?.style.display !== 'none') {
      await openSaleDetailPage(activeDetailSaleId, false);
    }
  } else {
    showAppToast("Erreur", res.message || "Impossible de supprimer cette commande.", "error", 4500);
  }
}

// --- MODIFICATION & SUPPRESSION DÉPENSE CAISSE DU JOUR (DIRECTEUR+) ---
async function editDailyExpense(expId) {
  if (!isDirectorOrHigherUser()) return;
  const exp = (window._dailyExpensesCache || []).find(e => e.id === expId)
    || (window._sortiesExpensesCache || []).find(e => e.id === expId);
  if (!exp) return;
  const form = await openAppFormDialog({
    title: 'Modifier la dépense de caisse',
    message: 'Modifiez les informations de cette petite dépense (tracé dans le Journal d\'Audit).',
    confirmText: 'Enregistrer',
    icon: 'fa-pen-to-square',
    fields: [
      { name: 'montant', label: 'Montant (FCFA)', type: 'number', required: true, value: String(exp.montant || '') },
      { name: 'motif', label: 'Motif', required: true, value: exp.motif || '' },
      { name: 'beneficiaire', label: 'Bénéficiaire', value: exp.beneficiaire || '' },
      { name: 'categorie', label: 'Catégorie', value: exp.categorie || 'Manutention / Dockers' }
    ],
    validate: (v) => (Number(v.montant) > 0 && (v.motif || '').trim() ? null : 'Montant positif et motif obligatoires.')
  });
  if (!form) return;
  const res = await api(`/api/cash/expenses/${encodeURIComponent(expId)}`, 'PUT', {
    montant: Number(form.montant),
    motif: form.motif.trim(),
    beneficiaire: (form.beneficiaire || '').trim(),
    categorie: (form.categorie || '').trim()
  });
  if (res.success) {
    showAppToast("Dépense modifiée", res.message || "Dépense mise à jour.", "success");
    await loadDailyCash();
    if (document.getElementById('tab-depenses')?.classList.contains('active')) {
      await loadExpensesTab();
    }
  } else {
    showAppToast("Erreur", res.message || "Impossible de modifier cette dépense.", "error");
  }
}

async function deleteDailyExpense(expId) {
  if (!isDirectorOrHigherUser()) return;
  const ok = await openAppConfirmDialog({
    title: 'Supprimer cette dépense',
    message: 'Confirmez-vous la suppression de cette dépense de fonctionnement ? Le solde théorique de caisse sera réajusté automatiquement.',
    confirmText: 'Supprimer',
    variant: 'danger',
    icon: 'fa-trash'
  });
  if (!ok) return;
  const res = await api(`/api/cash/expenses/${encodeURIComponent(expId)}`, 'DELETE');
  if (res.success) {
    showAppToast("Dépense supprimée", res.message || "Dépense supprimée.", "success");
    await loadDailyCash();
    if (document.getElementById('tab-depenses')?.classList.contains('active')) {
      await loadExpensesTab();
    }
  } else {
    showAppToast("Erreur", res.message || "Impossible de supprimer cette dépense.", "error");
  }
}

/* ==========================================================================
   MODALE POST-VENTE : ATTRIBUTION COMMERCIAL / PARRAIN & COMMISSIONS PAR ARTICLE
   ========================================================================== */
let saleCommCtx = null;
let saleCommRows = [];

async function openSaleCommercialCommissionModal(saleId) {
  let sale = activeDetailSaleObj && activeDetailSaleObj.id === saleId ? activeDetailSaleObj : findSaleRecord(saleId);
  if (!sale && saleId) {
    const r = await api(`/api/sales/${encodeURIComponent(saleId)}`);
    if (r && r.success && r.sale) sale = r.sale;
  }
  if (!sale) {
    showAppToast("Vente introuvable", "Impossible de charger cette vente.", "error");
    return;
  }

  saleCommCtx = sale;
  const existingMap = new Map();
  if (sale.commercial && Array.isArray(sale.commercial.commissions_par_article)) {
    sale.commercial.commissions_par_article.forEach((c, i) => {
      existingMap.set(c.item_index !== undefined ? Number(c.item_index) : i, Number(c.commission_unitaire_fcfa) || 0);
    });
  }

  saleCommRows = (sale.items || []).map((it, idx) => ({
    item_index: idx,
    product_id: it.product_id || '',
    name: it.name || 'Article',
    format: it.format || '',
    unite_vente: it.unite_vente || '',
    quantite: Number(it.quantite) || 0,
    prix_unitaire_ttc: Number(it.prix_unitaire_ttc) || 0,
    commission_unitaire_fcfa: existingMap.has(idx) ? existingMap.get(idx) : Math.max(0, Math.round(Number(it.commission_unitaire_fcfa) || 0))
  }));

  const titleEl = document.getElementById('saleCommInvoiceTitle');
  if (titleEl) titleEl.innerText = sale.invoice_number || sale.id;

  const picker = document.getElementById('saleCommPickerSelect');
  const buyerId = sale.client ? (sale.client.id || '') : '';
  if (picker) {
    picker.innerHTML = buildPromoPickerOptionsHtml(buyerId);
    const curCode = sale.commercial && sale.commercial.commercial_code ? String(sale.commercial.commercial_code).toUpperCase() : '';
    if (curCode && Array.from(picker.options).some(o => o.value === curCode)) {
      picker.value = curCode;
    }
    picker.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const codeInput = document.getElementById('saleCommCodeInput');
  if (codeInput) codeInput.value = (sale.commercial && sale.commercial.commercial_code) || '';

  const rmBtn = document.getElementById('btnRemoveSaleComm');
  if (rmBtn) rmBtn.style.display = (sale.commercial && sale.commercial.commercial_code) ? 'inline-flex' : 'none';

  const fb = document.getElementById('saleCommStatusFeedback');
  if (fb) {
    fb.innerHTML = (sale.commercial && sale.commercial.commercial_name)
      ? `<span style="color:#059669; font-weight:700;"><i class="fa-solid fa-check-circle"></i> Actuellement attribué à : ${escapeDialogHtml(sale.commercial.commercial_name)} (${escapeDialogHtml(sale.commercial.commercial_code)})</span>`
      : '';
  }

  renderSaleCommModalRows();
  document.getElementById('modalSaleCommercialCommission').style.display = 'flex';
}

function closeSaleCommercialCommissionModal() {
  const m = document.getElementById('modalSaleCommercialCommission');
  if (m) m.style.display = 'none';
  saleCommCtx = null;
  saleCommRows = [];
}

function onSaleCommPickerChange(codeVal) {
  const code = String(codeVal || '').trim().toUpperCase();
  const input = document.getElementById('saleCommCodeInput');
  if (input) input.value = code;
  onSaleCommCodeManualInput();
}

async function onSaleCommCodeManualInput() {
  const code = (document.getElementById('saleCommCodeInput')?.value || '').trim().toUpperCase();
  const fb = document.getElementById('saleCommStatusFeedback');
  if (!fb) return;
  if (!code) { fb.innerHTML = ''; return; }
  const res = await api(`/api/commerciaux/check-code/${encodeURIComponent(code)}`);
  if (res.success && res.commercial) {
    fb.innerHTML = `<span style="color:#059669; font-weight:700;"><i class="fa-solid fa-check-circle"></i> ${escapeDialogHtml(res.commercial.name)} (${escapeDialogHtml(res.commercial.code_promo)})</span>`;
  } else {
    fb.innerHTML = `<span style="color:#dc2626; font-weight:700;"><i class="fa-solid fa-times-circle"></i> Code introuvable</span>`;
  }
}

function renderSaleCommModalRows() {
  const tbody = document.getElementById('tbodySaleCommItems');
  if (!tbody) return;
  tbody.innerHTML = saleCommRows.map((r, idx) => {
    const lineTot = Math.round((Number(r.commission_unitaire_fcfa) || 0) * (Number(r.quantite) || 0));
    return `
      <tr>
        <td>
          <strong>${escapeDialogHtml(r.name)}</strong>${renderProductRefBadge(getProductRefCode(r))}
          ${r.format ? `<div style="font-size:10.5px; color:#64748b;">${escapeDialogHtml(r.format)}</div>` : ''}
        </td>
        <td style="text-align:center;"><strong>${r.quantite}</strong> ${escapeDialogHtml(r.unite_vente || '')}</td>
        <td style="text-align:right;">${Number(r.prix_unitaire_ttc || 0).toLocaleString()} F</td>
        <td style="text-align:right;">
          <input type="number" class="form-control" style="width:112px; padding:4px 6px; text-align:right; font-weight:700;" min="0" step="1" value="${r.commission_unitaire_fcfa}" placeholder="0" oninput="onSaleCommUnitInput(${idx}, this.value)">
        </td>
        <td style="text-align:right; font-weight:800; color:#0f766e;" id="saleCommRowTotal_${idx}">${lineTot.toLocaleString()} F</td>
      </tr>
    `;
  }).join('');
  updateSaleCommGrandTotal();
}

function onSaleCommUnitInput(idx, val) {
  if (!saleCommRows[idx]) return;
  saleCommRows[idx].commission_unitaire_fcfa = Math.max(0, Math.round(parseFloat(val) || 0));
  const tot = Math.round(saleCommRows[idx].commission_unitaire_fcfa * (Number(saleCommRows[idx].quantite) || 0));
  const el = document.getElementById(`saleCommRowTotal_${idx}`);
  if (el) el.innerText = `${tot.toLocaleString()} F`;
  updateSaleCommGrandTotal();
}

function updateSaleCommGrandTotal() {
  const sum = saleCommRows.reduce((s, r) => s + Math.round((Number(r.commission_unitaire_fcfa) || 0) * (Number(r.quantite) || 0)), 0);
  const el = document.getElementById('saleCommGrandTotalDisplay');
  if (el) el.innerText = `${sum.toLocaleString()} FCFA`;
}

async function submitSaleCommercialCommission() {
  if (!saleCommCtx) return;
  const code = (document.getElementById('saleCommCodeInput')?.value || '').trim().toUpperCase();
  if (!code) {
    showAppToast("Code promo requis", "Veuillez sélectionner un commercial/client parrain ou saisir un code promo.", "warning");
    return;
  }
  const res = await api(`/api/sales/${encodeURIComponent(saleCommCtx.id)}/commission`, 'PUT', {
    commercial_code: code,
    item_commissions: saleCommRows.map(r => ({
      item_index: r.item_index,
      commission_unitaire_fcfa: Number(r.commission_unitaire_fcfa) || 0
    }))
  });
  if (res.success) {
    const sId = saleCommCtx.id;
    closeSaleCommercialCommissionModal();
    showAppToast("Commission enregistrée", res.message || "Commission commerciale attribuée.", "success", 4500);
    await Promise.all([loadSalesHistory(), loadCommerciaux(), loadClients()]);
    if (activeDetailSaleId === sId) await openSaleDetailPage(sId, false);
  } else {
    showAppToast("Erreur", res.message || "Impossible d'attribuer cette commission.", "error", 4500);
  }
}

async function clearSaleCommercialCommission() {
  if (!saleCommCtx) return;
  const ok = await openAppConfirmDialog({
    title: 'Retirer la commission commercial',
    message: `Retirer le commercial et les commissions de la vente ${saleCommCtx.invoice_number} ?`,
    confirmText: 'Retirer',
    variant: 'danger',
    icon: 'fa-trash'
  });
  if (!ok) return;
  const sId = saleCommCtx.id;
  const res = await api(`/api/sales/${encodeURIComponent(sId)}/commission`, 'PUT', { clear_commercial: true });
  if (res.success) {
    closeSaleCommercialCommissionModal();
    showAppToast("Commission retirée", res.message || "Commission retirée.", "success");
    await Promise.all([loadSalesHistory(), loadCommerciaux()]);
    if (activeDetailSaleId === sId) await openSaleDetailPage(sId, false);
  } else {
    showAppToast("Erreur", res.message || "Impossible de retirer cette commission.", "error");
  }
}

/* ==========================================================================
   PWA (PROGRESSIVE WEB APP) — SERVICE WORKER & BOUTON D'INSTALLATION SIDEBAR
   ========================================================================== */
const PWA_INSTALLED_STORAGE_KEY = 'gm_pwa_installed_v1';
let deferredPwaInstallPrompt = null;
let pwaRelatedAppInstalled = false;

function isPwaStandaloneMode() {
  try {
    if (window.navigator && window.navigator.standalone === true) return true;
    if (window.matchMedia && (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches
    )) {
      return true;
    }
    if (document.referrer && document.referrer.startsWith('android-app://')) return true;
  } catch (_) {}
  return false;
}

function isPwaInstalledFlagSet() {
  try {
    return localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function setPwaInstalledFlag(installed) {
  try {
    if (installed) {
      localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(PWA_INSTALLED_STORAGE_KEY);
    }
  } catch (_) {}
}

function updatePwaInstallButtonVisibility() {
  const btn = document.getElementById('btnPwaInstallSidebar');
  if (!btn) return;
  const alreadyInstalled = isPwaStandaloneMode() || pwaRelatedAppInstalled || (isPwaInstalledFlagSet() && !deferredPwaInstallPrompt);
  btn.style.display = alreadyInstalled ? 'none' : 'flex';
}

function isIosDevice() {
  const ua = (navigator.userAgent || '').toLowerCase();
  const isTouchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || isTouchMac;
}

function openPwaInstallGuideModal() {
  const modal = document.getElementById('modalPwaInstallGuide');
  const stepsEl = document.getElementById('pwaGuideStepsList');
  if (!modal || !stepsEl) return;

  const isIos = isIosDevice();
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');
  let steps = [];

  if (isIos) {
    steps = [
      `Dans <strong>Safari</strong>, touchez le bouton <strong>Partager</strong> <i class="fa-solid fa-arrow-up-from-bracket" style="color:#0284c7;"></i> en bas (ou en haut sur iPad) de votre écran.`,
      `Faites défiler le menu puis appuyez sur <strong>« Sur l'écran d'accueil »</strong> <i class="fa-regular fa-square-plus" style="color:#0284c7;"></i>.`,
      `Appuyez sur <strong>« Ajouter »</strong> en haut à droite : l'icône <strong>GRUND MATERIALS</strong> apparaît sur votre téléphone.`
    ];
  } else if (isMobile) {
    steps = [
      `Ouvrez le menu <strong>⋮</strong> (trois points en haut à droite) de votre navigateur Chrome / Edge.`,
      `Appuyez sur <strong>« Installer l'application »</strong> ou <strong>« Ajouter à l'écran d'accueil »</strong>.`,
      `Confirmez sur <strong>« Installer »</strong> : l'application s'ouvrira ensuite en plein écran depuis votre écran d'accueil.`
    ];
  } else {
    steps = [
      `Dans la barre d'adresse de <strong>Chrome</strong> ou <strong>Edge</strong> (en haut à droite), cliquez sur l'icône d'installation <i class="fa-solid fa-computer" style="color:#0284c7;"></i> / <i class="fa-solid fa-circle-plus" style="color:#0284c7;"></i>.`,
      `Ou ouvrez le menu <strong>⋮</strong> du navigateur → <strong>« Caster, enregistrer et partager »</strong> → <strong>« Installer GRUND MATERIALS »</strong>.`,
      `Confirmez pour créer un raccourci direct sur votre bureau et votre barre des tâches.`
    ];
  }

  stepsEl.innerHTML = steps.map((txt, idx) => `
    <div class="pwa-guide-step">
      <span class="pwa-guide-step-num">${idx + 1}</span>
      <div>${txt}</div>
    </div>
  `).join('');

  modal.style.display = 'flex';
}

function closePwaInstallGuideModal() {
  const modal = document.getElementById('modalPwaInstallGuide');
  if (modal) modal.style.display = 'none';
}

async function triggerPwaInstall() {
  if (typeof closeMobileSidebar === 'function') closeMobileSidebar();

  if (deferredPwaInstallPrompt) {
    try {
      deferredPwaInstallPrompt.prompt();
      const choice = await deferredPwaInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        setPwaInstalledFlag(true);
        deferredPwaInstallPrompt = null;
        updatePwaInstallButtonVisibility();
        showAppToast(
          "Installation lancée",
          "GRUND MATERIALS est en cours d'ajout sur votre appareil !",
          "success",
          4500
        );
      } else {
        deferredPwaInstallPrompt = null;
      }
      return;
    } catch (_) {
      // Fallback sur le guide d'installation intégré
    }
  }

  openPwaInstallGuideModal();
}

function initPwaSupport() {
  // 1. Enregistrement du Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    });
  }

  // 2. Capture de l'événement natif Chrome / Edge / Android
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaInstallPrompt = e;
    // Si le navigateur propose l'installation, l'app n'est pas (ou plus) installée
    pwaRelatedAppInstalled = false;
    setPwaInstalledFlag(false);
    updatePwaInstallButtonVisibility();
  });

  // 3. Masquage automatique dès que l'utilisateur a installé la PWA
  window.addEventListener('appinstalled', () => {
    deferredPwaInstallPrompt = null;
    pwaRelatedAppInstalled = true;
    setPwaInstalledFlag(true);
    updatePwaInstallButtonVisibility();
    closePwaInstallGuideModal();
    showAppToast(
      "Application installée",
      "GRUND MATERIALS est désormais installé sur votre appareil.",
      "success",
      4500
    );
  });

  // 4. Détection du passage en mode standalone
  if (window.matchMedia) {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', () => updatePwaInstallButtonVisibility());
    }
  }

  // 5. Détection des apps liées déjà installées (Android / Chrome)
  if (navigator && typeof navigator.getInstalledRelatedApps === 'function') {
    navigator.getInstalledRelatedApps().then((apps) => {
      if (Array.isArray(apps) && apps.length > 0) {
        pwaRelatedAppInstalled = true;
        setPwaInstalledFlag(true);
        updatePwaInstallButtonVisibility();
      }
    }).catch(() => {});
  }

  updatePwaInstallButtonVisibility();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPwaSupport);
} else {
  initPwaSupport();
}
