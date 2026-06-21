/**
 * ClientsModule — GST Compliance Copilot
 * Manages business/client switching, health badge, and CRUD operations.
 * Initialized via ClientsModule.init() (NOT registered via App.registerModule).
 */
const ClientsModule = (() => {
  'use strict';

  /* ─── Indian State / UT Codes ─────────────────────────────────────── */
  const INDIAN_STATES = [
    { code: '01', name: 'Jammu & Kashmir' },
    { code: '02', name: 'Himachal Pradesh' },
    { code: '03', name: 'Punjab' },
    { code: '04', name: 'Chandigarh' },
    { code: '05', name: 'Uttarakhand' },
    { code: '06', name: 'Haryana' },
    { code: '07', name: 'Delhi' },
    { code: '08', name: 'Rajasthan' },
    { code: '09', name: 'Uttar Pradesh' },
    { code: '10', name: 'Bihar' },
    { code: '11', name: 'Sikkim' },
    { code: '12', name: 'Arunachal Pradesh' },
    { code: '13', name: 'Nagaland' },
    { code: '14', name: 'Manipur' },
    { code: '15', name: 'Mizoram' },
    { code: '16', name: 'Tripura' },
    { code: '17', name: 'Meghalaya' },
    { code: '18', name: 'Assam' },
    { code: '19', name: 'West Bengal' },
    { code: '20', name: 'Jharkhand' },
    { code: '21', name: 'Odisha' },
    { code: '22', name: 'Chhattisgarh' },
    { code: '23', name: 'Madhya Pradesh' },
    { code: '24', name: 'Gujarat' },
    { code: '25', name: 'Dadra & Nagar Haveli and Daman & Diu' },
    { code: '26', name: 'Dadra & Nagar Haveli (Legacy)' },
    { code: '27', name: 'Maharashtra' },
    { code: '28', name: 'Andhra Pradesh (Old)' },
    { code: '29', name: 'Karnataka' },
    { code: '30', name: 'Goa' },
    { code: '31', name: 'Lakshadweep' },
    { code: '32', name: 'Kerala' },
    { code: '33', name: 'Tamil Nadu' },
    { code: '34', name: 'Puducherry' },
    { code: '35', name: 'Andaman & Nicobar' },
    { code: '36', name: 'Telangana' },
    { code: '37', name: 'Andhra Pradesh (New)' },
    { code: '38', name: 'Ladakh' },
    { code: '97', name: 'Other Territory' }
  ];

  const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[0-9A-Z]{1}[Z]{1}[0-9A-Z]{1}$/;

  /* ─── Helpers ─────────────────────────────────────────────────────── */

  /**
   * Validate a GSTIN string against the standard 15-character pattern.
   * @param {string} gstin
   * @returns {boolean}
   */
  function validateGSTIN(gstin) {
    if (!gstin || typeof gstin !== 'string') return false;
    return GSTIN_REGEX.test(gstin.trim().toUpperCase());
  }

  /**
   * Escape HTML to prevent XSS in dynamic content.
   * @param {string} str
   * @returns {string}
   */
  function esc(str) {
    if (!str) return '';
    const el = document.createElement('span');
    el.textContent = str;
    return el.innerHTML;
  }

  /**
   * Build an <option> list for the Indian states dropdown.
   * @param {string} [selected] — currently selected state name
   * @returns {string} HTML option elements
   */
  function stateOptions(selected) {
    return '<option value="">Select State / UT</option>' +
      INDIAN_STATES.map(s =>
        `<option value="${esc(s.name)}"${s.name === selected ? ' selected' : ''}>${esc(s.code)} - ${esc(s.name)}</option>`
      ).join('');
  }

  /* ─── Switcher ────────────────────────────────────────────────────── */

  /**
   * Populate the #client-switcher <select> element with all businesses.
   */
  function renderSwitcher() {
    try {
      const switcher = document.getElementById('client-switcher');
      if (!switcher) return;

      const businesses = Store.getBusinesses() || [];
      const activeId = Store.getActiveBusinessId();

      if (businesses.length === 0) {
        switcher.innerHTML = '<option value="">No businesses</option>';
        return;
      }

      switcher.innerHTML = businesses.map(b =>
        `<option value="${esc(b.id)}"${b.id === activeId ? ' selected' : ''}>${esc(b.name)} (${esc(b.gstin)})</option>`
      ).join('');
    } catch (err) {
      console.error('[ClientsModule] renderSwitcher error:', err);
    }
  }

  /* ─── Health Badge ────────────────────────────────────────────────── */

  /**
   * Compute and apply the health badge status on #health-badge.
   *
   * Levels:
   *  • critical (red)   — any deadline with status 'overdue' or dueDate in the past & unfiled
   *  • attention (yellow) — deadline due within 3 days OR ITC at risk > ₹10,000
   *  • good (green)     — everything looks fine
   */
  function updateHealthBadge() {
    try {
      const badge = document.getElementById('health-badge');
      if (!badge) return;

      const businessId = Store.getActiveBusinessId();
      if (!businessId) {
        applyBadge(badge, 'good', 'No business selected');
        return;
      }

      const deadlines = Store.getDeadlines(businessId) || [];
      const matchResults = Store.getMatchResults(businessId);

      const now = new Date();
      const threeDaysMs = 3 * 24 * 60 * 60 * 1000;

      let level = 'good';
      let label = 'All Clear';

      // Check for critical — overdue deadlines
      const hasOverdue = deadlines.some(d => {
        if (d.status === 'overdue') return true;
        const due = new Date(d.dueDate);
        return due < now && d.status !== 'filed';
      });

      if (hasOverdue) {
        level = 'critical';
        label = 'Action Required';
      } else {
        // Check for attention — upcoming within 3 days or high ITC risk
        const upcomingSoon = deadlines.some(d => {
          const due = new Date(d.dueDate);
          const diff = due - now;
          return diff >= 0 && diff <= threeDaysMs;
        });

        const itcAtRisk = matchResults && matchResults.summary
          ? (matchResults.summary.itcAtRisk || 0)
          : 0;

        if (upcomingSoon || itcAtRisk > 10000) {
          level = 'attention';
          label = 'Needs Attention';
        }
      }

      applyBadge(badge, level, label);
    } catch (err) {
      console.error('[ClientsModule] updateHealthBadge error:', err);
    }
  }

  /**
   * Apply visual state to the health badge element.
   * @param {HTMLElement} badge
   * @param {'good'|'attention'|'critical'} level
   * @param {string} label
   */
  function applyBadge(badge, level, label) {
    badge.className = 'health-badge ' + level;

    const dotColorMap = { good: 'green', attention: 'yellow', critical: 'red' };
    badge.innerHTML =
      `<span class="status-dot ${dotColorMap[level]}"></span> ${esc(label)}`;
  }

  /* ─── Manage Modal ────────────────────────────────────────────────── */

  /**
   * Show the premium Manage Businesses modal.
   */
  function showManageModal() {
    try {
      const businesses = Store.getBusinesses() || [];
      const activeId = Store.getActiveBusinessId();

      const businessCards = businesses.length > 0
        ? businesses.map(b => buildBusinessCard(b, b.id === activeId)).join('')
        : `<div class="empty-state fade-in">
            <div class="empty-state-icon">🏢</div>
            <div class="empty-state-title">No Businesses Yet</div>
            <div class="empty-state-text">Add your first business below to get started.</div>
          </div>`;

      const html = `
        <div class="modal-header flex-between">
          <h2 class="modal-title">Manage Businesses</h2>
          <button class="modal-close btn btn-icon" onclick="App.closeModal()" aria-label="Close">&times;</button>
        </div>
        <div class="modal-body">
          <!-- Existing businesses -->
          <div id="cm-business-list" class="mb-32">
            ${businessCards}
          </div>

          <!-- Add Business Form -->
          <div class="card card-glass slide-up">
            <div class="card-header">
              <h3 class="card-title">Add New Business</h3>
            </div>
            <div class="card-body">
              <form id="cm-add-form" onsubmit="return false;">
                <div class="form-group">
                  <label class="form-label" for="cm-add-name">Business Name *</label>
                  <input class="form-input" id="cm-add-name" type="text" placeholder="e.g. Acme Pvt Ltd" required />
                </div>
                <div class="form-group">
                  <label class="form-label" for="cm-add-gstin">GSTIN *</label>
                  <input class="form-input" id="cm-add-gstin" type="text" maxlength="15"
                         placeholder="e.g. 27AABCU9603R1ZM" required style="text-transform:uppercase;" />
                  <span id="cm-add-gstin-err" class="text-danger" style="display:none;font-size:0.85em;"></span>
                </div>
                <div class="form-group">
                  <label class="form-label" for="cm-add-state">State / UT *</label>
                  <select class="form-select" id="cm-add-state" required>
                    ${stateOptions()}
                  </select>
                </div>
                <div class="form-group">
                  <label class="form-label" for="cm-add-contact">Contact Email</label>
                  <input class="form-input" id="cm-add-contact" type="email" placeholder="contact@example.com" />
                </div>
                <div class="flex-between mt-16">
                  <span></span>
                  <button type="button" class="btn btn-success" id="cm-add-btn">Add Business</button>
                </div>
              </form>
            </div>
          </div>
        </div>`;

      App.showModal(html);
      bindManageModalEvents();
    } catch (err) {
      console.error('[ClientsModule] showManageModal error:', err);
      App.showToast('Failed to open manage panel.', 'error');
    }
  }

  /**
   * Build a single business card for the manage modal.
   * @param {Object} biz
   * @param {boolean} isActive
   * @returns {string} HTML
   */
  function buildBusinessCard(biz, isActive) {
    return `
      <div class="card card-glass mb-16 fade-in" data-biz-id="${esc(biz.id)}">
        <div class="card-body">
          <div class="flex-between">
            <div>
              <strong>${esc(biz.name)}</strong>
              ${isActive ? '<span class="badge badge-info" style="margin-left:8px;">Active</span>' : ''}
            </div>
            <div class="flex-center gap-8">
              <button class="btn btn-outline btn-sm cm-edit-btn" data-id="${esc(biz.id)}">✏️ Edit</button>
              <button class="btn btn-danger btn-sm cm-del-btn" data-id="${esc(biz.id)}">🗑️ Delete</button>
            </div>
          </div>
          <div class="mt-8 text-muted" style="font-size:0.92em;">
            <span>GSTIN: <strong>${esc(biz.gstin)}</strong></span>
            ${biz.state ? ` · State: ${esc(biz.state)}` : ''}
            ${biz.contact ? ` · Contact: ${esc(biz.contact)}` : ''}
          </div>
          <!-- Inline edit area -->
          <div id="cm-edit-area-${esc(biz.id)}" style="display:none;" class="mt-16"></div>
        </div>
      </div>`;
  }

  /**
   * Bind click/event handlers inside the manage modal.
   */
  function bindManageModalEvents() {
    // Add business
    const addBtn = document.getElementById('cm-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', handleAddBusiness);
    }

    // Edit buttons
    document.querySelectorAll('.cm-edit-btn').forEach(btn => {
      btn.addEventListener('click', () => handleEditClick(btn.dataset.id));
    });

    // Delete buttons
    document.querySelectorAll('.cm-del-btn').forEach(btn => {
      btn.addEventListener('click', () => handleDeleteClick(btn.dataset.id));
    });
  }

  /* ─── Add Business ────────────────────────────────────────────────── */

  function handleAddBusiness() {
    try {
      const nameEl = document.getElementById('cm-add-name');
      const gstinEl = document.getElementById('cm-add-gstin');
      const stateEl = document.getElementById('cm-add-state');
      const contactEl = document.getElementById('cm-add-contact');
      const errEl = document.getElementById('cm-add-gstin-err');

      const name = (nameEl.value || '').trim();
      const gstin = (gstinEl.value || '').trim().toUpperCase();
      const state = (stateEl.value || '').trim();
      const contact = (contactEl.value || '').trim();

      // Reset error
      if (errEl) {
        errEl.style.display = 'none';
        errEl.textContent = '';
      }

      if (!name) {
        App.showToast('Business name is required.', 'error');
        nameEl.focus();
        return;
      }

      if (!gstin) {
        showFieldError(errEl, 'GSTIN is required.');
        gstinEl.focus();
        return;
      }

      if (!validateGSTIN(gstin)) {
        showFieldError(errEl, 'Invalid GSTIN format. Expected: 15 characters like 27AABCU9603R1ZM');
        gstinEl.focus();
        return;
      }

      if (!state) {
        App.showToast('Please select a state / UT.', 'error');
        stateEl.focus();
        return;
      }

      Store.addBusiness({ name, gstin, state, contact });

      renderSwitcher();
      updateHealthBadge();
      App.showToast('Business added successfully!', 'success');

      // Re-open modal so list is refreshed
      showManageModal();
    } catch (err) {
      console.error('[ClientsModule] handleAddBusiness error:', err);
      App.showToast('Failed to add business.', 'error');
    }
  }

  /* ─── Edit Business ───────────────────────────────────────────────── */

  function handleEditClick(id) {
    try {
      const businesses = Store.getBusinesses() || [];
      const biz = businesses.find(b => b.id === id);
      if (!biz) return;

      const area = document.getElementById('cm-edit-area-' + id);
      if (!area) return;

      // Toggle off if already open
      if (area.style.display !== 'none') {
        area.style.display = 'none';
        area.innerHTML = '';
        return;
      }

      area.style.display = 'block';
      area.innerHTML = `
        <div class="card slide-up" style="border:1px solid var(--border-color, #e2e8f0);border-radius:8px;padding:16px;">
          <div class="form-group">
            <label class="form-label">Business Name *</label>
            <input class="form-input cm-edit-name" type="text" value="${esc(biz.name)}" />
          </div>
          <div class="form-group">
            <label class="form-label">GSTIN *</label>
            <input class="form-input cm-edit-gstin" type="text" maxlength="15"
                   value="${esc(biz.gstin)}" style="text-transform:uppercase;" />
            <span class="cm-edit-gstin-err text-danger" style="display:none;font-size:0.85em;"></span>
          </div>
          <div class="form-group">
            <label class="form-label">State / UT *</label>
            <select class="form-select cm-edit-state">
              ${stateOptions(biz.state)}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Contact Email</label>
            <input class="form-input cm-edit-contact" type="email" value="${esc(biz.contact || '')}" />
          </div>
          <div class="flex-between mt-8">
            <button class="btn btn-secondary btn-sm cm-edit-cancel">Cancel</button>
            <button class="btn btn-primary btn-sm cm-edit-save">Save Changes</button>
          </div>
        </div>`;

      // Cancel
      area.querySelector('.cm-edit-cancel').addEventListener('click', () => {
        area.style.display = 'none';
        area.innerHTML = '';
      });

      // Save
      area.querySelector('.cm-edit-save').addEventListener('click', () => {
        handleSaveEdit(id, area);
      });
    } catch (err) {
      console.error('[ClientsModule] handleEditClick error:', err);
      App.showToast('Unable to open edit form.', 'error');
    }
  }

  function handleSaveEdit(id, area) {
    try {
      const name = (area.querySelector('.cm-edit-name').value || '').trim();
      const gstin = (area.querySelector('.cm-edit-gstin').value || '').trim().toUpperCase();
      const state = (area.querySelector('.cm-edit-state').value || '').trim();
      const contact = (area.querySelector('.cm-edit-contact').value || '').trim();
      const errEl = area.querySelector('.cm-edit-gstin-err');

      if (errEl) {
        errEl.style.display = 'none';
        errEl.textContent = '';
      }

      if (!name) {
        App.showToast('Business name is required.', 'error');
        return;
      }

      if (!gstin) {
        showFieldError(errEl, 'GSTIN is required.');
        return;
      }

      if (!validateGSTIN(gstin)) {
        showFieldError(errEl, 'Invalid GSTIN format. Expected: 15 characters like 27AABCU9603R1ZM');
        return;
      }

      if (!state) {
        App.showToast('Please select a state / UT.', 'error');
        return;
      }

      Store.updateBusiness(id, { name, gstin, state, contact });

      renderSwitcher();
      updateHealthBadge();
      App.showToast('Business updated successfully!', 'success');

      // Re-open modal to reflect changes
      showManageModal();
    } catch (err) {
      console.error('[ClientsModule] handleSaveEdit error:', err);
      App.showToast('Failed to save changes.', 'error');
    }
  }

  /* ─── Delete Business ─────────────────────────────────────────────── */

  function handleDeleteClick(id) {
    try {
      const businesses = Store.getBusinesses() || [];
      const biz = businesses.find(b => b.id === id);
      if (!biz) return;

      const confirmHtml = `
        <div class="modal-header flex-between">
          <h2 class="modal-title">Delete Business</h2>
          <button class="modal-close btn btn-icon" onclick="App.closeModal()" aria-label="Close">&times;</button>
        </div>
        <div class="modal-body">
          <div class="card card-glass mb-16" style="border-left:4px solid var(--color-danger, #ef4444);">
            <div class="card-body">
              <p><strong>⚠️ Warning:</strong> You are about to permanently delete <strong>${esc(biz.name)}</strong> (${esc(biz.gstin)}).</p>
              <p class="text-muted mt-8">All associated data including deadlines, filings, and match results will be removed. This action cannot be undone.</p>
            </div>
          </div>
        </div>
        <div class="modal-footer flex-between">
          <button class="btn btn-secondary" id="cm-del-cancel">Cancel</button>
          <button class="btn btn-danger" id="cm-del-confirm" data-id="${esc(id)}">Delete</button>
        </div>`;

      App.showModal(confirmHtml);

      // Bind confirmation buttons
      const cancelBtn = document.getElementById('cm-del-cancel');
      const confirmBtn = document.getElementById('cm-del-confirm');

      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
          // Go back to manage modal
          showManageModal();
        });
      }

      if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
          executeDelete(confirmBtn.dataset.id);
        });
      }
    } catch (err) {
      console.error('[ClientsModule] handleDeleteClick error:', err);
      App.showToast('Unable to open delete confirmation.', 'error');
    }
  }

  function executeDelete(id) {
    try {
      const activeId = Store.getActiveBusinessId();

      Store.deleteBusiness(id);

      // If deleted business was active, switch to first remaining
      if (activeId === id) {
        const remaining = Store.getBusinesses() || [];
        if (remaining.length > 0) {
          Store.setActiveBusiness(remaining[0].id);
        }
      }

      renderSwitcher();
      updateHealthBadge();
      App.showToast('Business deleted.', 'success');
      App.refreshCurrentScreen();

      // Re-open manage modal
      showManageModal();
    } catch (err) {
      console.error('[ClientsModule] executeDelete error:', err);
      App.showToast('Failed to delete business.', 'error');
    }
  }

  /* ─── Field Error Helper ──────────────────────────────────────────── */

  function showFieldError(el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'inline-block';
  }

  /* ─── Init ────────────────────────────────────────────────────────── */

  /**
   * Initialize the ClientsModule.
   * Binds the #client-switcher change event and #client-manage-btn click,
   * then renders the switcher and updates the health badge.
   */
  function init() {
    try {
      const switcher = document.getElementById('client-switcher');
      if (switcher) {
        switcher.addEventListener('change', (e) => {
          try {
            const selectedId = e.target.value;
            if (selectedId) {
              Store.setActiveBusiness(selectedId);
              renderSwitcher();
              updateHealthBadge();
              App.refreshCurrentScreen();
            }
          } catch (err) {
            console.error('[ClientsModule] switcher change error:', err);
            App.showToast('Failed to switch business.', 'error');
          }
        });
      }

      const manageBtn = document.getElementById('client-manage-btn');
      if (manageBtn) {
        manageBtn.addEventListener('click', () => {
          showManageModal();
        });
      }

      renderSwitcher();
      updateHealthBadge();
    } catch (err) {
      console.error('[ClientsModule] init error:', err);
    }
  }

  /* ─── Public API ──────────────────────────────────────────────────── */
  return {
    init,
    renderSwitcher,
    updateHealthBadge,
    showManageModal,
    validateGSTIN
  };
})();
