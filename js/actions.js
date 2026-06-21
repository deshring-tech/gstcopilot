/**
 * ActionsModule — Action Center Screen
 * Read-only prioritized action list generated from mismatch results
 * and compliance deadlines. Clickable cards navigate to relevant screens.
 */
const ActionsModule = {

  // ── State ─────────────────────────────────────────────────────────

  activeFilter: 'all',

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

  getDaysOverdue(dateStr) {
    return Math.abs(this.getDaysRemaining(dateStr));
  },

  _escHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  },

  // ── Action Generation ─────────────────────────────────────────────

  generateActions(businessId) {
    const actions = [];
    const deadlines = Store.getDeadlines(businessId) || [];
    const matchResults = Store.getMatchResults(businessId);
    const summary = matchResults ? matchResults.summary : null;

    // 1. From Deadlines (highest priority)
    deadlines.forEach(d => {
      if (d.status === 'filed') return;
      const days = this.getDaysRemaining(d.dueDate);

      if (d.status === 'overdue' || days < 0) {
        actions.push({
          priority: 'high', priorityOrder: 1,
          icon: '⚠️', type: 'deadline',
          title: `${d.returnType} Overdue`,
          desc: `${d.period} was due on ${this.formatDate(d.dueDate)}. File immediately to avoid penalties.`,
          meta: `Overdue by ${this.getDaysOverdue(d.dueDate)} days`,
          screen: 'compliance',
          itcAtRisk: 0
        });
      } else if (days <= 3) {
        actions.push({
          priority: 'high', priorityOrder: 1,
          icon: '⚠️', type: 'deadline',
          title: `${d.returnType} Due Soon`,
          desc: `${d.period} is due on ${this.formatDate(d.dueDate)}. File within ${days} day${days !== 1 ? 's' : ''}.`,
          meta: `${days} day${days !== 1 ? 's' : ''} remaining`,
          screen: 'compliance',
          itcAtRisk: 0
        });
      } else if (days <= 7) {
        actions.push({
          priority: 'medium', priorityOrder: 2,
          icon: '📅', type: 'deadline',
          title: `${d.returnType} Upcoming`,
          desc: `${d.period} is due on ${this.formatDate(d.dueDate)}.`,
          meta: `${days} days remaining`,
          screen: 'compliance',
          itcAtRisk: 0
        });
      }
    });

    // 2. From Mismatches (grouped by supplier)
    if (matchResults && matchResults.supplierSummary) {
      const sorted = [...matchResults.supplierSummary]
        .sort((a, b) => (b.itcAtRisk || 0) - (a.itcAtRisk || 0));

      sorted.forEach(s => {
        if (s.missing > 0) {
          const itc = s.itcAtRisk || 0;
          let priority = 'low', priorityOrder = 3;
          if (itc > 10000) { priority = 'high'; priorityOrder = 1; }
          else if (itc > 5000) { priority = 'medium'; priorityOrder = 2; }

          actions.push({
            priority, priorityOrder,
            icon: '📞', type: 'supplier',
            title: `Contact ${s.name || s.gstin}`,
            desc: `${s.missing} invoice${s.missing !== 1 ? 's' : ''} missing in GSTR-2B`,
            meta: `${this.formatCurrency(itc)} ITC affected`,
            screen: 'matcher',
            itcAtRisk: itc
          });
        }

        if (s.mismatched > 0) {
          actions.push({
            priority: 'medium', priorityOrder: 2,
            icon: '🔍', type: 'verify',
            title: `Verify invoices from ${s.name || s.gstin}`,
            desc: `${s.mismatched} invoice${s.mismatched !== 1 ? 's' : ''} have amount discrepancies`,
            meta: `${this.formatCurrency(s.itcAtRisk || 0)} at risk`,
            screen: 'matcher',
            itcAtRisk: s.itcAtRisk || 0
          });
        }
      });
    }

    // 3. From Missing in PR
    if (summary && summary.missingInPR > 0) {
      actions.push({
        priority: 'low', priorityOrder: 3,
        icon: '📋', type: 'review',
        title: 'Review unclaimed invoices',
        desc: `${summary.missingInPR} invoice${summary.missingInPR !== 1 ? 's' : ''} found in GSTR-2B but not in your Purchase Register. You may be missing ITC claims.`,
        meta: 'Potential ITC opportunity',
        screen: 'matcher',
        itcAtRisk: 0
      });
    }

    // Sort: priority order first, then ITC DESC (deadline actions with itcAtRisk=0 go first within same priority)
    actions.sort((a, b) => {
      if (a.priorityOrder !== b.priorityOrder) return a.priorityOrder - b.priorityOrder;
      // Within same priority: deadline actions first, then by ITC desc
      if (a.type === 'deadline' && b.type !== 'deadline') return -1;
      if (a.type !== 'deadline' && b.type === 'deadline') return 1;
      return (b.itcAtRisk || 0) - (a.itcAtRisk || 0);
    });

    return actions;
  },

  // ── Render Helpers ────────────────────────────────────────────────

  renderSummaryBar(actions) {
    const high = actions.filter(a => a.priority === 'high').length;
    const medium = actions.filter(a => a.priority === 'medium').length;
    const low = actions.filter(a => a.priority === 'low').length;
    const totalItc = actions.reduce((sum, a) => sum + (a.itcAtRisk || 0), 0);

    return `
      <div class="metrics-grid mb-16 fade-in">
        <div class="metric-card danger slide-up" style="animation-delay:0.05s">
          <div class="metric-icon">🔴</div>
          <div class="metric-value">${high}</div>
          <div class="metric-label">High Priority</div>
        </div>
        <div class="metric-card warning slide-up" style="animation-delay:0.1s">
          <div class="metric-icon">🟡</div>
          <div class="metric-value">${medium}</div>
          <div class="metric-label">Medium Priority</div>
        </div>
        <div class="metric-card success slide-up" style="animation-delay:0.15s">
          <div class="metric-icon">🟢</div>
          <div class="metric-value">${low}</div>
          <div class="metric-label">Low Priority</div>
        </div>
        <div class="metric-card info slide-up" style="animation-delay:0.2s">
          <div class="metric-icon">💰</div>
          <div class="metric-value">${this.formatCurrency(totalItc)}</div>
          <div class="metric-label">Total ITC at Risk</div>
        </div>
      </div>`;
  },

  renderActionCard(action, index) {
    const delay = 0.05 + (index * 0.04);
    return `
      <div class="action-card priority-${action.priority} slide-up"
           style="cursor:pointer;animation-delay:${delay}s;margin-bottom:10px;"
           onclick="App.navigate('${action.screen}')">
        <div class="action-icon" style="font-size:22px;">${action.icon}</div>
        <div class="action-content">
          <div class="action-title">${this._escHtml(action.title)}</div>
          <div class="action-desc">${this._escHtml(action.desc)}</div>
          <div class="action-meta text-muted">${this._escHtml(action.meta)}</div>
        </div>
      </div>`;
  },

  // ── Filter ────────────────────────────────────────────────────────

  setFilter(filter) {
    this.activeFilter = filter;
    this.render();
  },

  applyFilter(actions) {
    if (this.activeFilter === 'all') return actions;
    return actions.filter(a => a.priority === this.activeFilter);
  },

  // ── Main Render ───────────────────────────────────────────────────

  render() {
    const container = document.getElementById('screen-actions');
    if (!container) return;

    const businessId = Store.getActiveBusinessId();
    if (!businessId) {
      container.innerHTML = `
        <div class="empty-state fade-in">
          <div class="empty-state-icon">🏢</div>
          <div class="empty-state-title">No Business Selected</div>
          <div class="empty-state-text">Select a business to view actions.</div>
        </div>`;
      return;
    }

    const allActions = this.generateActions(businessId);
    const filteredActions = this.applyFilter(allActions);

    const filters = [
      { key: 'all', label: 'All' },
      { key: 'high', label: '🔴 High' },
      { key: 'medium', label: '🟡 Medium' },
      { key: 'low', label: '🟢 Low' }
    ];

    container.innerHTML = `
      <div class="fade-in">

        <!-- Summary Bar -->
        ${this.renderSummaryBar(allActions)}

        <!-- Filter Bar -->
        <div class="filter-bar mb-16">
          ${filters.map(f => `
            <button class="btn ${this.activeFilter === f.key ? 'btn-primary' : 'btn-outline'} btn-sm"
              onclick="ActionsModule.setFilter('${f.key}')">${f.label}</button>`).join('')}
        </div>

        <!-- Action Cards -->
        <div>
          ${filteredActions.length > 0
            ? filteredActions.map((a, i) => this.renderActionCard(a, i)).join('')
            : `
              <div class="empty-state fade-in" style="padding:48px 0;">
                <div class="empty-state-icon" style="font-size:48px;">🎉</div>
                <div class="empty-state-title">All Clear!</div>
                <div class="empty-state-text">No pending actions. Your compliance is up to date.</div>
              </div>`}
        </div>

      </div>`;
  }
};

// Register with the application
App.registerModule('actions', ActionsModule);
