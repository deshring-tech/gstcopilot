/* ═══════════════════════════════════════════════════════════════
   App — Main controller for GST Compliance Copilot
   ═══════════════════════════════════════════════════════════════ */

const App = {

  /* ---- Internal state ---- */
  _currentScreen: 'dashboard',
  _modules: {},   // screenId → { render, onActivate }

  /* ---- Screen → header title map ---- */
  _titles: {
    dashboard:  'Dashboard',
    upload:     'Upload Files',
    mismatch:   'Mismatch Report',
    compliance: 'Compliance Calendar',
    actions:    'Action Center',
    pdf:        'PDF Report'
  },

  /* ══════════════════════════════════════════════
     Initialisation
     ══════════════════════════════════════════════ */
  init() {
    // 1. Boot data layer
    Store.init();

    // 2. Wire sidebar navigation
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        const screen = item.dataset.screen;
        if (screen) {
          App.navigate(screen);
          // Close sidebar on mobile after tapping a nav item
          document.querySelector('.sidebar').classList.remove('open');
        }
      });
    });

    // 3. Mobile hamburger toggle
    const menuBtn = document.getElementById('mobile-menu-btn');
    if (menuBtn) {
      menuBtn.addEventListener('click', () => {
        document.querySelector('.sidebar').classList.toggle('open');
      });
    }

    // 4. Modal — close on backdrop click (not content)
    const overlay = document.getElementById('modal-overlay');
    if (overlay) {
      overlay.addEventListener('click', (e) => {
        if (e.target.id === 'modal-overlay') App.closeModal();
      });
    }

    // 5. Close modal on Escape key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') App.closeModal();
    });

    // 6. Initialise feature modules (order matters: clients first)
    const moduleOrder = [
      'ClientsModule',
      'UploadModule',
      'MatcherModule',
      'DashboardModule',
      'MismatchReportModule',
      'ComplianceModule',
      'ActionsModule',
      'PdfReportModule'
    ];

    moduleOrder.forEach(name => {
      if (window[name] && typeof window[name].init === 'function') {
        try {
          window[name].init();
        } catch (err) {
          console.error(`[App] ${name}.init() failed:`, err);
        }
      }
    });

    // 7. Land on dashboard
    this.navigate('dashboard');
  },

  /* ══════════════════════════════════════════════
     Navigation
     ══════════════════════════════════════════════ */

  /**
   * Switch the visible screen and update the UI to reflect it.
   * @param {string} screenId — one of the keys in _titles
   */
  navigate(screenId) {
    if (!screenId) return;
    this._currentScreen = screenId;

    // Hide all screens, show the target
    document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(`screen-${screenId}`);
    if (target) target.classList.add('active');

    // Update nav-item active class
    document.querySelectorAll('.nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.screen === screenId);
    });

    // Update page title
    const titleEl = document.getElementById('page-title');
    if (titleEl) titleEl.textContent = this._titles[screenId] || screenId;

    // Trigger the module's render if registered
    const mod = this._modules[screenId];
    if (mod) {
      if (typeof mod.onActivate === 'function') {
        try { mod.onActivate(); } catch (e) { console.error(`[App] onActivate(${screenId}):`, e); }
      }
      if (typeof mod.render === 'function') {
        try { mod.render(); } catch (e) { console.error(`[App] render(${screenId}):`, e); }
      }
    }
  },

  /* ══════════════════════════════════════════════
     Toast Notifications
     ══════════════════════════════════════════════ */

  /**
   * Show a temporary notification.
   * @param {string} message
   * @param {'success'|'error'|'warning'|'info'} type
   * @param {number} [duration=4000] ms before auto-dismiss
   */
  showToast(message, type = 'info', duration = 4000) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const icons = {
      success: '✓',
      error:   '✕',
      warning: '⚠',
      info:    'ℹ'
    };

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span class="toast-icon">${icons[type] || ''}</span><span>${message}</span>`;
    container.appendChild(toast);

    // Auto-remove with fade
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(100px)';
      toast.style.transition = 'all 0.4s ease';
      setTimeout(() => toast.remove(), 400);
    }, duration);
  },

  /* ══════════════════════════════════════════════
     Modal Dialog
     ══════════════════════════════════════════════ */

  /**
   * Open the global modal with arbitrary HTML content.
   * @param {string} htmlContent
   */
  showModal(htmlContent) {
    const overlay = document.getElementById('modal-overlay');
    const content = document.getElementById('modal-content');
    if (!overlay || !content) return;

    content.innerHTML = htmlContent;
    overlay.classList.remove('hidden');
    document.body.style.overflow = 'hidden'; // prevent background scroll
  },

  /** Close the global modal. */
  closeModal() {
    const overlay = document.getElementById('modal-overlay');
    if (!overlay) return;
    overlay.classList.add('hidden');
    document.body.style.overflow = '';
  },

  /* ══════════════════════════════════════════════
     Module Registry
     ══════════════════════════════════════════════ */

  /**
   * Register a screen module so App can call its render()/onActivate().
   * @param {string} screenId
   * @param {{ render: Function, onActivate?: Function }} mod
   */
  registerModule(screenId, mod) {
    if (!screenId || !mod) return;
    this._modules[screenId] = mod;
  },

  /** Force a re-render of the currently visible screen module. */
  refreshCurrentScreen() {
    const mod = this._modules[this._currentScreen];
    if (mod && typeof mod.render === 'function') {
      try { mod.render(); } catch (e) { console.error('[App] refreshCurrentScreen:', e); }
    }
  },

  /** Return the currently active screen ID. */
  getCurrentScreen() {
    return this._currentScreen;
  }
};

/* ════════════════════════════════════════════════════════════
   Boot
   ════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  App.init();
});
