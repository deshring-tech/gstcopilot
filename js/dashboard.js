/**
 * DashboardModule — Main Dashboard Screen
 * First screen users see. Visually stunning with animated counters,
 * hero metrics, upcoming deadlines, priority actions, and onboarding flow.
 */
const DashboardModule = {

  // ── Helpers ────────────────────────────────────────────────────────

  formatCurrency(amount) {
    const num = Number(amount) || 0;
    return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  },

  formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  },

  getDaysRemaining(dateStr) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const due = new Date(dateStr); due.setHours(0, 0, 0, 0);
    return Math.ceil((due - today) / (1000 * 60 * 60 * 24));
  },

  getComplianceHealth(deadlines) {
    if (!deadlines || deadlines.length === 0) return { label: 'No Data', color: 'info', icon: '🛡️' };
    const hasOverdue = deadlines.some(d => d.status === 'overdue');
    const hasDueSoon = deadlines.some(d => d.status === 'due-soon');
    if (hasOverdue) return { label: 'Critical', color: 'danger', icon: '🔴' };
    if (hasDueSoon) return { label: 'Attention', color: 'warning', icon: '🟡' };
    return { label: 'Good', color: 'success', icon: '🟢' };
  },

  /**
   * Generate top action items from match results and deadlines.
   * Returns up to `limit` items sorted by priority.
   */
  generateActions(matchResults, deadlines, limit) {
    const actions = [];

    // Deadline-based actions
    if (deadlines && deadlines.length) {
      deadlines.forEach(d => {
        if (d.status === 'filed') return;
        const days = this.getDaysRemaining(d.dueDate);
        if (d.status === 'overdue' || days < 0) {
          actions.push({
            priority: 1, icon: '⚠️', severity: 'high',
            title: `${d.returnType} Overdue`,
            desc: `${d.period} was due on ${this.formatDate(d.dueDate)}`,
            meta: `Overdue by ${Math.abs(days)} days`,
            screen: 'compliance', itcAtRisk: 0
          });
        } else if (days <= 3) {
          actions.push({
            priority: 1, icon: '⚠️', severity: 'high',
            title: `${d.returnType} Due Soon`,
            desc: `${d.period} due in ${days} day${days !== 1 ? 's' : ''}`,
            meta: `Due ${this.formatDate(d.dueDate)}`,
            screen: 'compliance', itcAtRisk: 0
          });
        } else if (days <= 7) {
          actions.push({
            priority: 2, icon: '📅', severity: 'medium',
            title: `${d.returnType} Upcoming`,
            desc: `${d.period} due on ${this.formatDate(d.dueDate)}`,
            meta: `${days} days remaining`,
            screen: 'compliance', itcAtRisk: 0
          });
        }
      });
    }

    // Mismatch-based actions
    if (matchResults && matchResults.supplierSummary) {
      const sorted = [...matchResults.supplierSummary]
        .sort((a, b) => (b.itcAtRisk || 0) - (a.itcAtRisk || 0));
      sorted.forEach(s => {
        if (s.missing > 0) {
          const itc = s.itcAtRisk || 0;
          let severity = 'low', priority = 3;
          if (itc > 10000) { severity = 'high'; priority = 1; }
          else if (itc > 5000) { severity = 'medium'; priority = 2; }
          actions.push({
            priority, icon: '📞', severity,
            title: `Contact ${s.name || s.gstin}`,
            desc: `${s.missing} invoices missing in GSTR-2B`,
            meta: this.formatCurrency(itc) + ' ITC affected',
            screen: 'matcher', itcAtRisk: itc
          });
        }
        if (s.mismatched > 0) {
          actions.push({
            priority: 2, icon: '🔍', severity: 'medium',
            title: `Verify invoices from ${s.name || s.gstin}`,
            desc: `${s.mismatched} invoices have discrepancies`,
            meta: this.formatCurrency(s.itcAtRisk || 0) + ' at risk',
            screen: 'matcher', itcAtRisk: s.itcAtRisk || 0
          });
        }
      });
    }

    actions.sort((a, b) => a.priority - b.priority || (b.itcAtRisk || 0) - (a.itcAtRisk || 0));
    return limit ? actions.slice(0, limit) : actions;
  },

  // ── Counter Animation ─────────────────────────────────────────────

  animateCounters() {
    const counters = document.querySelectorAll('#screen-dashboard [data-counter]');
    counters.forEach(el => {
      const target = parseFloat(el.dataset.counter);
      const isCurrency = el.dataset.currency === 'true';
      const isPercent = el.dataset.percent === 'true';
      const duration = 1200;
      const start = performance.now();

      const step = (now) => {
        const elapsed = now - start;
        const progress = Math.min(elapsed / duration, 1);
        // ease-out quad
        const eased = 1 - (1 - progress) * (1 - progress);
        const current = target * eased;

        if (isCurrency) {
          el.textContent = '₹' + Math.round(current).toLocaleString('en-IN');
        } else if (isPercent) {
          el.textContent = current.toFixed(1) + '%';
        } else {
          el.textContent = Math.round(current).toLocaleString('en-IN');
        }

        if (progress < 1) requestAnimationFrame(step);
        else {
          // Final precise value
          if (isCurrency) el.textContent = '₹' + target.toLocaleString('en-IN', { maximumFractionDigits: 2 });
          else if (isPercent) el.textContent = target.toFixed(1) + '%';
          else el.textContent = Math.round(target).toLocaleString('en-IN');
        }
      };
      requestAnimationFrame(step);
    });
  },

  // ── Render ────────────────────────────────────────────────────────

  render() {
    const container = document.getElementById('screen-dashboard');
    if (!container) return;

    const businessId = Store.getActiveBusinessId();
    const business = Store.getActiveBusiness();
    if (!business) {
      container.innerHTML = `
        <div class="empty-state fade-in">
          <div class="empty-state-icon">🏢</div>
          <div class="empty-state-title">No Business Selected</div>
          <div class="empty-state-text">Add a business to get started.</div>
        </div>`;
      return;
    }

    const uploads = Store.getUploads(businessId) || [];
    const matchResults = Store.getMatchResults(businessId);
    const deadlines = Store.getDeadlines(businessId) || [];
    const summary = matchResults ? matchResults.summary : null;
    const hasData = uploads.length > 0 || (summary && summary.total > 0) || deadlines.length > 0;

    // ── Onboarding state ──
    if (!hasData) {
      container.innerHTML = `
        <div class="fade-in">
          <div class="card card-glass" style="text-align:center;padding:48px 24px;background:linear-gradient(135deg,rgba(99,102,241,0.15),rgba(139,92,246,0.1));">
            <div style="font-size:48px;margin-bottom:16px;">🚀</div>
            <h2 style="margin:0 0 8px;font-size:24px;font-weight:700;">Welcome to GST Compliance Copilot</h2>
            <p class="text-muted" style="max-width:500px;margin:0 auto 32px;">
              Reconcile your GSTR-2B with Purchase Register in minutes. Follow the steps below to get started.
            </p>

            <div style="display:flex;flex-direction:column;gap:16px;max-width:420px;margin:0 auto 32px;text-align:left;">
              <div class="action-card" style="cursor:default;">
                <div class="action-icon" style="font-size:22px;">✅</div>
                <div class="action-content">
                  <div class="action-title">Step 1: Business Added</div>
                  <div class="action-desc text-success">${business.name} is set up and ready.</div>
                </div>
              </div>
              <div class="action-card" style="cursor:pointer;" onclick="App.navigate('upload')">
                <div class="action-icon" style="font-size:22px;">📂</div>
                <div class="action-content">
                  <div class="action-title">Step 2: Upload GST Files</div>
                  <div class="action-desc">Upload your GSTR-2B and Purchase Register files.</div>
                </div>
              </div>
              <div class="action-card" style="cursor:default;opacity:0.5;">
                <div class="action-icon" style="font-size:22px;">📊</div>
                <div class="action-content">
                  <div class="action-title">Step 3: View Reconciliation</div>
                  <div class="action-desc">Instantly see mismatches, ITC at risk, and actions.</div>
                </div>
              </div>
            </div>

            <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
              <button class="btn btn-primary btn-lg" onclick="DashboardModule.loadDemoData()">⚡ Load Demo Data</button>
              <button class="btn btn-outline btn-lg" onclick="App.navigate('upload')">📂 Upload Files</button>
            </div>
          </div>
        </div>`;
      return;
    }

    // ── Data-rich dashboard ──
    const totalInvoices = summary ? summary.total : 0;
    const matchRate = summary ? summary.matchRate : 0;
    const itcAtRisk = summary ? summary.itcAtRisk : 0;
    const mismatches = summary ? (summary.missingIn2B + summary.missingInPR + summary.amountMismatch) : 0;
    const health = this.getComplianceHealth(deadlines);

    // Match rate color
    let matchColor = 'success';
    if (matchRate < 70) matchColor = 'danger';
    else if (matchRate < 90) matchColor = 'warning';

    // Upcoming deadlines (next 3, sorted by date)
    const upcomingDeadlines = deadlines
      .filter(d => d.status !== 'filed')
      .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
      .slice(0, 3);

    // Actions (top 3)
    const topActions = this.generateActions(matchResults, deadlines, 3);

    // Recent uploads (last 5)
    const recentUploads = [...uploads]
      .sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt))
      .slice(0, 5);

    // Quick stats
    const suppliersWithIssues = matchResults && matchResults.supplierSummary
      ? matchResults.supplierSummary.filter(s => s.mismatched > 0 || s.missing > 0).length : 0;
    const missingInvoices = summary ? (summary.missingIn2B + summary.missingInPR) : 0;
    const upcomingFilings = deadlines.filter(d => d.status === 'upcoming' || d.status === 'due-soon').length;

    // Show demo button only if no uploads and no match results
    const showDemoBtn = uploads.length === 0 && (!summary || summary.total === 0);

    container.innerHTML = `
      <div class="fade-in">

        <!-- Welcome Banner -->
        <div class="card card-glass mb-16" style="background:linear-gradient(135deg,rgba(99,102,241,0.18),rgba(139,92,246,0.10));border:1px solid rgba(99,102,241,0.25);">
          <div class="card-body">
            <div class="flex-between" style="flex-wrap:wrap;gap:12px;">
              <div>
                <h2 style="margin:0 0 4px;font-size:22px;font-weight:700;">Welcome back, ${this._escHtml(business.name)} 👋</h2>
                <p class="text-muted" style="margin:0;">
                  ${totalInvoices > 0
                    ? `${totalInvoices.toLocaleString('en-IN')} invoices processed, ${mismatches} mismatches found`
                    : 'Upload your GST files to begin reconciliation'}
                </p>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${showDemoBtn ? '<button class="btn btn-outline btn-sm" onclick="DashboardModule.loadDemoData()">⚡ Load Demo Data</button>' : ''}
                <button class="btn btn-primary btn-sm" onclick="App.navigate('upload')">📂 Upload Files</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Hero Metrics -->
        <div class="metrics-grid mb-16">
          <div class="metric-card info slide-up" style="animation-delay:0.05s">
            <div class="metric-icon">📄</div>
            <div class="metric-value" data-counter="${totalInvoices}">0</div>
            <div class="metric-label">Total Invoices</div>
          </div>
          <div class="metric-card ${matchColor} slide-up" style="animation-delay:0.1s">
            <div class="metric-icon">✅</div>
            <div class="metric-value" data-counter="${matchRate}" data-percent="true">0%</div>
            <div class="metric-label">Match Rate</div>
          </div>
          <div class="metric-card danger slide-up" style="animation-delay:0.15s">
            <div class="metric-icon">⚠️</div>
            <div class="metric-value" data-counter="${itcAtRisk}" data-currency="true">₹0</div>
            <div class="metric-label">ITC at Risk</div>
          </div>
          <div class="metric-card ${health.color} slide-up" style="animation-delay:0.2s">
            <div class="metric-icon">${health.icon}</div>
            <div class="metric-value">${health.label}</div>
            <div class="metric-label">Compliance Health</div>
          </div>
        </div>

        <!-- Two-Column: Deadlines + Actions -->
        <div class="grid-2 gap-16 mb-16">

          <!-- Upcoming Deadlines -->
          <div class="card slide-up" style="animation-delay:0.25s">
            <div class="card-header flex-between">
              <div class="card-title">📅 Upcoming Deadlines</div>
              <button class="btn btn-outline btn-sm" onclick="App.navigate('compliance')">View All</button>
            </div>
            <div class="card-body">
              ${upcomingDeadlines.length > 0 ? upcomingDeadlines.map(d => {
                const days = this.getDaysRemaining(d.dueDate);
                let badgeClass = 'badge-success';
                let badgeText = `${days} days`;
                if (days < 0) { badgeClass = 'badge-danger'; badgeText = `${Math.abs(days)}d overdue`; }
                else if (days <= 3) { badgeClass = 'badge-danger'; badgeText = days === 0 ? 'Today!' : `${days}d left`; }
                else if (days <= 7) { badgeClass = 'badge-warning'; badgeText = `${days}d left`; }
                return `
                  <div class="flex-between" style="padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.06);">
                    <div>
                      <span class="badge badge-info" style="margin-right:8px;">${d.returnType}</span>
                      <span>${d.period}</span>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                      <span class="text-muted" style="font-size:13px;">${this.formatDate(d.dueDate)}</span>
                      <span class="badge ${badgeClass}">${badgeText}</span>
                    </div>
                  </div>`;
              }).join('') : `
                <div class="empty-state" style="padding:24px 0;">
                  <div class="empty-state-icon" style="font-size:28px;">📅</div>
                  <div class="empty-state-text">No upcoming deadlines</div>
                  <button class="btn btn-outline btn-sm mt-8" onclick="App.navigate('compliance')">Set up deadlines</button>
                </div>`}
            </div>
          </div>

          <!-- Priority Actions -->
          <div class="card slide-up" style="animation-delay:0.3s">
            <div class="card-header flex-between">
              <div class="card-title">🎯 Priority Actions</div>
              <button class="btn btn-outline btn-sm" onclick="App.navigate('actions')">View All</button>
            </div>
            <div class="card-body">
              ${topActions.length > 0 ? topActions.map(a => `
                <div class="action-card priority-${a.severity}" style="cursor:pointer;margin-bottom:8px;" onclick="App.navigate('${a.screen}')">
                  <div class="action-icon">${a.icon}</div>
                  <div class="action-content">
                    <div class="action-title">${this._escHtml(a.title)}</div>
                    <div class="action-desc">${this._escHtml(a.desc)}</div>
                    <div class="action-meta text-muted">${this._escHtml(a.meta)}</div>
                  </div>
                </div>`).join('') : `
                <div class="empty-state" style="padding:24px 0;">
                  <div class="empty-state-icon" style="font-size:28px;">✨</div>
                  <div class="empty-state-title">All Clear!</div>
                  <div class="empty-state-text">No pending actions right now.</div>
                </div>`}
            </div>
          </div>
        </div>

        <!-- Recent Uploads -->
        <div class="card slide-up mb-16" style="animation-delay:0.35s">
          <div class="card-header flex-between">
            <div class="card-title">📁 Recent Uploads</div>
            <button class="btn btn-primary btn-sm" onclick="App.navigate('upload')">📂 Upload New Files</button>
          </div>
          <div class="card-body">
            ${recentUploads.length > 0 ? `
              <div class="table-container">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>File Name</th>
                      <th>Type</th>
                      <th>Rows</th>
                      <th>Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${recentUploads.map(u => `
                      <tr>
                        <td>${this._escHtml(u.fileName)}</td>
                        <td><span class="badge ${u.fileType === '2B' ? 'badge-info' : 'badge-warning'}">${u.fileType}</span></td>
                        <td>${(u.rowCount || 0).toLocaleString('en-IN')}</td>
                        <td class="text-muted">${this.formatDate(u.uploadedAt)}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>` : `
              <div class="empty-state" style="padding:24px 0;">
                <div class="empty-state-icon" style="font-size:28px;">📂</div>
                <div class="empty-state-text">No files uploaded yet.</div>
                <button class="btn btn-primary btn-sm mt-8" onclick="App.navigate('upload')">Upload GST Files</button>
              </div>`}
          </div>
        </div>

        <!-- Quick Stats Bar -->
        <div class="card slide-up" style="animation-delay:0.4s">
          <div class="card-body">
            <div class="flex-between" style="flex-wrap:wrap;gap:16px;">
              <div style="text-align:center;flex:1;min-width:120px;">
                <div style="font-size:22px;font-weight:700;" class="text-warning">${suppliersWithIssues}</div>
                <div class="text-muted" style="font-size:13px;">Suppliers with Issues</div>
              </div>
              <div style="width:1px;background:rgba(255,255,255,0.1);align-self:stretch;"></div>
              <div style="text-align:center;flex:1;min-width:120px;">
                <div style="font-size:22px;font-weight:700;" class="text-danger">${missingInvoices}</div>
                <div class="text-muted" style="font-size:13px;">Missing Invoices</div>
              </div>
              <div style="width:1px;background:rgba(255,255,255,0.1);align-self:stretch;"></div>
              <div style="text-align:center;flex:1;min-width:120px;">
                <div style="font-size:22px;font-weight:700;" class="text-info">${upcomingFilings}</div>
                <div class="text-muted" style="font-size:13px;">Upcoming Filings</div>
              </div>
            </div>
          </div>
        </div>

      </div>`;

    // Animate counters after render
    requestAnimationFrame(() => this.animateCounters());
  },

  // ── Load Demo Data ────────────────────────────────────────────────

  loadDemoData() {
    const businessId = Store.getActiveBusinessId();
    if (!businessId) {
      App.showToast('Please select a business first.', 'warning');
      return;
    }
    try {
      MatcherModule.generateDemoData(businessId);
      App.showToast('Demo data loaded! Refreshing…', 'success');
      App.refreshCurrentScreen();
    } catch (e) {
      App.showToast('Failed to load demo data: ' + e.message, 'error');
    }
  },

  // ── Utilities ─────────────────────────────────────────────────────

  _escHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
};

// Register with the application
App.registerModule('dashboard', DashboardModule);
