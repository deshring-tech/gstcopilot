/* ═══════════════════════════════════════════════════════════════
   Store — LocalStorage data abstraction for GST Compliance Copilot
   ═══════════════════════════════════════════════════════════════ */

const Store = {

  /* ---- Storage Keys ---- */
  KEYS: {
    BUSINESSES:      'gst_businesses',
    ACTIVE_BUSINESS: 'gst_active_business',
    UPLOADS:         'gst_uploads',
    INVOICES_2B:     'gst_invoices_2b',
    INVOICES_PR:     'gst_invoices_pr',
    MATCH_RESULTS:   'gst_match_results',
    DEADLINES:       'gst_deadlines'
  },

  /* ──────────────────────────────────────────────
     Initialisation
     ────────────────────────────────────────────── */
  init() {
    try {
      // Seed a default business when the store is empty
      if (!this.getBusinesses().length) {
        this.addBusiness({
          name: 'My Business',
          gstin: '29ABCDE1234F1Z5',
          state: 'Karnataka',
          contact: 'admin@mybusiness.com'
        });
      }
    } catch (err) {
      console.error('[Store] init failed:', err);
    }
  },

  /* ──────────────────────────────────────────────
     Low-level helpers
     ────────────────────────────────────────────── */

  /**
   * Safely parse a JSON value from localStorage.
   * Returns `null` when the key is missing or the payload is invalid JSON.
   */
  _get(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      console.warn(`[Store] Failed to parse key "${key}":`, err);
      return null;
    }
  },

  /**
   * Serialise a value to localStorage.
   */
  _set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      console.error(`[Store] Failed to write key "${key}":`, err);
      // Quota errors surface here — callers can extend with UI feedback
    }
  },

  /**
   * Generate a short pseudo-UUID (sufficient for client-side IDs).
   */
  _uuid() {
    return 'xxxx-xxxx-xxxx'.replace(/x/g, () =>
      Math.floor(Math.random() * 16).toString(16)
    );
  },

  /* ══════════════════════════════════════════════
     BUSINESS METHODS
     ══════════════════════════════════════════════ */

  /** Return all businesses (always an array). */
  getBusinesses() {
    return this._get(this.KEYS.BUSINESSES) || [];
  },

  /** Return the currently active business object, or null. */
  getActiveBusiness() {
    const id = this.getActiveBusinessId();
    if (!id) return null;
    return this.getBusinesses().find(b => b.id === id) || null;
  },

  /** Return just the active business ID string. */
  getActiveBusinessId() {
    return this._get(this.KEYS.ACTIVE_BUSINESS);
  },

  /** Set the active business by ID. */
  setActiveBusiness(id) {
    this._set(this.KEYS.ACTIVE_BUSINESS, id);
  },

  /**
   * Add a new business entity.
   * @returns {string} The generated business ID.
   */
  addBusiness({ name, gstin, state, contact }) {
    const businesses = this.getBusinesses();
    const biz = {
      id: this._uuid(),
      name:    (name    || '').trim(),
      gstin:   (gstin   || '').trim().toUpperCase(),
      state:   (state   || '').trim(),
      contact: (contact || '').trim(),
      createdAt: new Date().toISOString()
    };
    businesses.push(biz);
    this._set(this.KEYS.BUSINESSES, businesses);

    // Auto-activate when this is the first business
    if (!this.getActiveBusinessId()) {
      this.setActiveBusiness(biz.id);
    }
    return biz.id;
  },

  /**
   * Merge partial data into an existing business record.
   */
  updateBusiness(id, data) {
    if (!id) return;
    const businesses = this.getBusinesses().map(b =>
      b.id === id ? { ...b, ...data } : b
    );
    this._set(this.KEYS.BUSINESSES, businesses);
  },

  /**
   * Remove a business and all its associated data.
   */
  deleteBusiness(id) {
    if (!id) return;
    const businesses = this.getBusinesses().filter(b => b.id !== id);
    this._set(this.KEYS.BUSINESSES, businesses);

    // Purge child data
    this._deleteBusinessData(id);

    // Reassign active business if the deleted one was selected
    if (this.getActiveBusinessId() === id) {
      this.setActiveBusiness(businesses.length ? businesses[0].id : null);
    }
  },

  /**
   * Internal: wipe all data namespaced under a specific businessId.
   */
  _deleteBusinessData(businessId) {
    // Uploads are stored in one flat array; filter this business out
    const uploads = this.getAllUploads().filter(u => u.businessId !== businessId);
    this._set(this.KEYS.UPLOADS, uploads);

    // Business-scoped keys
    const scopedKeys = [
      this.KEYS.INVOICES_2B,
      this.KEYS.INVOICES_PR,
      this.KEYS.MATCH_RESULTS,
      this.KEYS.DEADLINES
    ];
    scopedKeys.forEach(base => {
      try { localStorage.removeItem(`${base}_${businessId}`); }
      catch (_) { /* best-effort */ }
    });
  },

  /* ══════════════════════════════════════════════
     UPLOAD METHODS
     ══════════════════════════════════════════════ */

  /** All upload records across every business. */
  getAllUploads() {
    return this._get(this.KEYS.UPLOADS) || [];
  },

  /** Uploads scoped to a particular business. */
  getUploads(businessId) {
    if (!businessId) return [];
    return this.getAllUploads().filter(u => u.businessId === businessId);
  },

  /**
   * Record a new upload event.
   * @returns {string} The upload record ID.
   */
  addUpload({ businessId, fileType, fileName, rowCount }) {
    if (!businessId) {
      console.warn('[Store] addUpload called without businessId');
      return null;
    }
    const uploads = this.getAllUploads();
    const upload = {
      id:         this._uuid(),
      businessId,
      fileType:   (fileType || 'unknown'),
      fileName:   (fileName || 'untitled'),
      rowCount:   Number(rowCount) || 0,
      uploadedAt: new Date().toISOString()
    };
    uploads.push(upload);
    this._set(this.KEYS.UPLOADS, uploads);
    return upload.id;
  },

  /* ══════════════════════════════════════════════
     INVOICE METHODS
     ══════════════════════════════════════════════ */

  /** Get GSTR-2B invoices for a business. */
  getInvoices2B(businessId) {
    if (!businessId) return [];
    return this._get(`${this.KEYS.INVOICES_2B}_${businessId}`) || [];
  },

  /** Replace all GSTR-2B invoices for a business. */
  setInvoices2B(businessId, invoices) {
    if (!businessId) return;
    this._set(`${this.KEYS.INVOICES_2B}_${businessId}`, invoices);
  },

  /** Get Purchase Register invoices for a business. */
  getInvoicesPR(businessId) {
    if (!businessId) return [];
    return this._get(`${this.KEYS.INVOICES_PR}_${businessId}`) || [];
  },

  /** Replace all Purchase Register invoices for a business. */
  setInvoicesPR(businessId, invoices) {
    if (!businessId) return;
    this._set(`${this.KEYS.INVOICES_PR}_${businessId}`, invoices);
  },

  /* ══════════════════════════════════════════════
     MATCH RESULTS
     ══════════════════════════════════════════════ */

  /** Get the last reconciliation results for a business. */
  getMatchResults(businessId) {
    if (!businessId) return null;
    return this._get(`${this.KEYS.MATCH_RESULTS}_${businessId}`) || null;
  },

  /** Persist reconciliation results for a business. */
  setMatchResults(businessId, results) {
    if (!businessId) return;
    this._set(`${this.KEYS.MATCH_RESULTS}_${businessId}`, results);
  },

  /* ══════════════════════════════════════════════
     DEADLINES
     ══════════════════════════════════════════════ */

  /** Get compliance deadlines for a business. */
  getDeadlines(businessId) {
    if (!businessId) return [];
    return this._get(`${this.KEYS.DEADLINES}_${businessId}`) || [];
  },

  /** Replace all deadlines for a business. */
  setDeadlines(businessId, deadlines) {
    if (!businessId) return;
    this._set(`${this.KEYS.DEADLINES}_${businessId}`, deadlines);
  },

  /**
   * Update a single deadline's status (e.g. 'filed', 'overdue').
   */
  updateDeadlineStatus(businessId, deadlineId, status, filedDate) {
    if (!businessId || !deadlineId) return;
    const deadlines = this.getDeadlines(businessId).map(d =>
      d.id === deadlineId
        ? { ...d, status, filedDate: filedDate || d.filedDate }
        : d
    );
    this.setDeadlines(businessId, deadlines);
  },

  /* ══════════════════════════════════════════════
     UTILITY
     ══════════════════════════════════════════════ */

  /**
   * Export every GST-namespaced key for backup / debugging.
   * @returns {Object} key→raw-value map.
   */
  exportAll() {
    const data = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('gst_')) {
          data[key] = localStorage.getItem(key);
        }
      }
    } catch (err) {
      console.error('[Store] exportAll failed:', err);
    }
    return data;
  },

  /**
   * Purge all GST-namespaced keys from localStorage.
   */
  clearAll() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('gst_')) keys.push(key);
      }
      keys.forEach(k => localStorage.removeItem(k));
    } catch (err) {
      console.error('[Store] clearAll failed:', err);
    }
  }
};
