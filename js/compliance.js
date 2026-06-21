/**
 * ComplianceModule — Compliance Calendar Screen
 * Calendar and list view of GST filing deadlines with auto-generation,
 * status tracking, and beautiful calendar UI.
 */
const ComplianceModule = {

  // ── State ─────────────────────────────────────────────────────────

  currentView: 'calendar',
  currentMonth: new Date().getMonth(),
  currentYear: new Date().getFullYear(),
  activeFilter: 'all',

  // ── Helpers ────────────────────────────────────────────────────────

  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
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

  /**
   * Determine the current Indian financial year.
   * If month >= April (3), FY starts this calendar year; otherwise last year.
   * Returns { startYear, endYear } e.g. { startYear: 2026, endYear: 2027 }
   */
  getCurrentFY() {
    const now = new Date();
    const month = now.getMonth(); // 0-based
    const year = now.getFullYear();
    if (month >= 3) return { startYear: year, endYear: year + 1 };
    return { startYear: year - 1, endYear: year };
  },

  getPreviousFY() {
    const fy = this.getCurrentFY();
    return { startYear: fy.startYear - 1, endYear: fy.endYear - 1 };
  },

  // ── Deadline Generation ───────────────────────────────────────────

  generateDeadlines(businessId) {
    const deadlines = [];
    const fy = this.getCurrentFY(); // e.g. 2026-2027
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                        'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Generate monthly GSTR-1 and GSTR-3B for current FY (Apr to Mar)
    for (let i = 0; i < 12; i++) {
      const monthIndex = (3 + i) % 12; // Apr=3, May=4, ..., Mar=2
      const yearOfMonth = monthIndex >= 3 ? fy.startYear : fy.endYear;
      const period = `${monthNames[monthIndex]} ${yearOfMonth}`;

      // GSTR-1: 11th of next month
      const gstr1NextMonth = monthIndex + 1;
      const gstr1Year = gstr1NextMonth > 11 ? yearOfMonth + 1 : yearOfMonth;
      const gstr1Month = gstr1NextMonth > 11 ? 0 : gstr1NextMonth;
      const gstr1Due = `${gstr1Year}-${String(gstr1Month + 1).padStart(2, '0')}-11`;

      deadlines.push({
        id: this.generateId(),
        returnType: 'GSTR-1',
        period,
        dueDate: gstr1Due,
        status: 'upcoming',
        filedDate: null
      });

      // GSTR-3B: 20th of next month (default)
      const gstr3bDue = `${gstr1Year}-${String(gstr1Month + 1).padStart(2, '0')}-20`;

      deadlines.push({
        id: this.generateId(),
        returnType: 'GSTR-3B',
        period,
        dueDate: gstr3bDue,
        status: 'upcoming',
        filedDate: null
      });
    }

    // GSTR-9 for previous FY — due Dec 31 of current FY start year
    const prevFy = this.getPreviousFY();
    deadlines.push({
      id: this.generateId(),
      returnType: 'GSTR-9',
      period: `FY ${prevFy.startYear}-${String(prevFy.endYear).slice(2)}`,
      dueDate: `${fy.startYear}-12-31`,
      status: 'upcoming',
      filedDate: null
    });

    // Update statuses based on current date before saving
    this.updateStatuses(deadlines);
    Store.setDeadlines(businessId, deadlines);
    return deadlines;
  },

  // ── Status Updates ────────────────────────────────────────────────

  updateStatuses(deadlines) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let changed = false;

    deadlines.forEach(d => {
      if (d.status === 'filed') return;
      const due = new Date(d.dueDate); due.setHours(0, 0, 0, 0);
      const diff = Math.ceil((due - today) / (1000 * 60 * 60 * 24));

      if (diff < 0 && d.status !== 'overdue') {
        d.status = 'overdue';
        changed = true;
      } else if (diff >= 0 && diff <= 7 && d.status !== 'due-soon') {
        d.status = 'due-soon';
        changed = true;
      }
    });

    return changed;
  },

  // ── Mark / Unmark Filed ───────────────────────────────────────────

  markAsFiled(deadlineId) {
    const businessId = Store.getActiveBusinessId();
    const today = new Date().toISOString().split('T')[0];
    Store.updateDeadlineStatus(businessId, deadlineId, 'filed', today);
    try { ClientsModule.updateHealthBadge(); } catch (e) { /* ignore */ }
    App.showToast('Filing marked as completed!', 'success');
    this.render();
  },

  unmarkFiled(deadlineId) {
    const businessId = Store.getActiveBusinessId();
    const deadlines = Store.getDeadlines(businessId) || [];
    const d = deadlines.find(dl => dl.id === deadlineId);
    if (!d) return;

    const days = this.getDaysRemaining(d.dueDate);
    let newStatus = 'upcoming';
    if (days < 0) newStatus = 'overdue';
    else if (days <= 7) newStatus = 'due-soon';

    Store.updateDeadlineStatus(businessId, deadlineId, newStatus, null);
    try { ClientsModule.updateHealthBadge(); } catch (e) { /* ignore */ }
    App.showToast('Filing status reverted.', 'info');
    this.render();
  },

  // ── Health Score ──────────────────────────────────────────────────

  renderHealthScore(deadlines) {
    const total = deadlines.length;
    const filed = deadlines.filter(d => d.status === 'filed').length;
    const hasOverdue = deadlines.some(d => d.status === 'overdue');
    const hasDueSoon = deadlines.some(d => d.status === 'due-soon');

    let healthIcon = '🟢', healthLabel = 'Good', healthColor = 'success';
    if (hasOverdue) { healthIcon = '🔴'; healthLabel = 'Critical'; healthColor = 'danger'; }
    else if (hasDueSoon) { healthIcon = '🟡'; healthLabel = 'Attention Needed'; healthColor = 'warning'; }

    // Current quarter stats
    const now = new Date();
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const qStart = new Date(now.getFullYear(), qStartMonth, 1);
    const qEnd = new Date(now.getFullYear(), qStartMonth + 3, 0);
    const quarterDeadlines = deadlines.filter(d => {
      const dd = new Date(d.dueDate);
      return dd >= qStart && dd <= qEnd;
    });
    const quarterFiled = quarterDeadlines.filter(d => d.status === 'filed').length;
    const quarterTotal = quarterDeadlines.length;
    const completionRate = total > 0 ? Math.round((filed / total) * 100) : 0;

    let progressColor = 'success';
    if (completionRate < 50) progressColor = 'danger';
    else if (completionRate < 80) progressColor = 'warning';

    return `
      <div class="card card-glass mb-16 fade-in" style="background:linear-gradient(135deg,rgba(99,102,241,0.12),rgba(16,185,129,0.08));">
        <div class="card-body">
          <div class="flex-between" style="flex-wrap:wrap;gap:16px;">
            <div style="display:flex;align-items:center;gap:16px;">
              <div style="font-size:40px;">${healthIcon}</div>
              <div>
                <h3 style="margin:0 0 4px;font-size:20px;font-weight:700;">Compliance: ${healthLabel}</h3>
                <p class="text-muted" style="margin:0;">${quarterFiled} of ${quarterTotal} filings completed this quarter</p>
              </div>
            </div>
            <div style="min-width:200px;flex:0 0 200px;">
              <div class="flex-between mb-8">
                <span class="text-muted" style="font-size:12px;">Overall Progress</span>
                <span style="font-size:13px;font-weight:600;">${completionRate}%</span>
              </div>
              <div class="progress-bar">
                <div class="progress-bar-fill ${progressColor}" style="width:${completionRate}%;"></div>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  },

  // ── Calendar Rendering ────────────────────────────────────────────

  renderCalendar(deadlines) {
    const year = this.currentYear;
    const month = this.currentMonth;
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                        'July', 'August', 'September', 'October', 'November', 'December'];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // Map deadlines by date string
    const deadlineMap = {};
    deadlines.forEach(d => {
      if (!deadlineMap[d.dueDate]) deadlineMap[d.dueDate] = [];
      deadlineMap[d.dueDate].push(d);
    });

    // Build calendar cells
    let cells = '';

    // Previous month trailing days
    for (let i = firstDay - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i;
      cells += `<div class="calendar-day other-month"><span class="day-number">${day}</span></div>`;
    }

    // Current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isToday = dateStr === todayStr;
      const dayDeadlines = deadlineMap[dateStr] || [];
      const hasDeadline = dayDeadlines.length > 0;

      let deadlineClass = '';
      if (hasDeadline) {
        deadlineClass = 'has-deadline';
        // Use the most urgent status
        if (dayDeadlines.some(d => d.status === 'overdue')) deadlineClass += ' deadline-overdue';
        else if (dayDeadlines.some(d => d.status === 'due-soon')) deadlineClass += ' deadline-upcoming';
        else if (dayDeadlines.some(d => d.status === 'filed')) deadlineClass += ' deadline-filed';
        else deadlineClass += ' deadline-upcoming';
      }

      const todayClass = isToday ? ' today' : '';
      const clickAttr = hasDeadline
        ? `onclick="ComplianceModule.showDayDeadlines('${dateStr}')" style="cursor:pointer;"`
        : '';

      cells += `<div class="calendar-day${todayClass} ${deadlineClass}" ${clickAttr}>
        <span class="day-number">${day}</span>
        ${hasDeadline ? `<div class="deadline-dots">${dayDeadlines.map(d => {
          let dotColor = 'var(--warning)';
          if (d.status === 'filed') dotColor = 'var(--success, #22c55e)';
          else if (d.status === 'overdue') dotColor = 'var(--danger, #ef4444)';
          return `<span class="status-dot" style="background:${dotColor};width:6px;height:6px;" title="${d.returnType} — ${d.period}"></span>`;
        }).join('')}</div>` : ''}
      </div>`;
    }

    // Next month leading days
    const totalCells = firstDay + daysInMonth;
    const remaining = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
    for (let i = 1; i <= remaining; i++) {
      cells += `<div class="calendar-day other-month"><span class="day-number">${i}</span></div>`;
    }

    return `
      <div class="card fade-in">
        <div class="card-body">
          <!-- Month Nav -->
          <div class="flex-between mb-16">
            <button class="btn btn-outline btn-sm" onclick="ComplianceModule.prevMonth()">‹ Prev</button>
            <h3 style="margin:0;font-size:18px;font-weight:600;">${monthNames[month]} ${year}</h3>
            <button class="btn btn-outline btn-sm" onclick="ComplianceModule.nextMonth()">Next ›</button>
          </div>

          <!-- Day Headers -->
          <div class="calendar-grid">
            ${dayNames.map(d => `<div class="calendar-header">${d}</div>`).join('')}
            ${cells}
          </div>

          <!-- Legend -->
          <div class="flex-center gap-16 mt-16" style="font-size:13px;">
            <span><span class="status-dot green" style="display:inline-block;width:8px;height:8px;vertical-align:middle;margin-right:4px;"></span> Filed</span>
            <span><span class="status-dot yellow" style="display:inline-block;width:8px;height:8px;vertical-align:middle;margin-right:4px;"></span> Upcoming</span>
            <span><span class="status-dot red" style="display:inline-block;width:8px;height:8px;vertical-align:middle;margin-right:4px;"></span> Overdue</span>
          </div>
        </div>
      </div>`;
  },

  prevMonth() {
    this.currentMonth--;
    if (this.currentMonth < 0) { this.currentMonth = 11; this.currentYear--; }
    this.render();
  },

  nextMonth() {
    this.currentMonth++;
    if (this.currentMonth > 11) { this.currentMonth = 0; this.currentYear++; }
    this.render();
  },

  showDayDeadlines(dateStr) {
    const businessId = Store.getActiveBusinessId();
    const deadlines = Store.getDeadlines(businessId) || [];
    const dayDeadlines = deadlines.filter(d => d.dueDate === dateStr);
    if (!dayDeadlines.length) return;

    const html = `
      <div class="modal-header">
        <div class="modal-title">📅 Deadlines — ${this.formatDate(dateStr)}</div>
        <button class="modal-close" onclick="App.closeModal()">×</button>
      </div>
      <div class="modal-body">
        ${dayDeadlines.map(d => {
          const days = this.getDaysRemaining(d.dueDate);
          let statusBadge = '';
          if (d.status === 'filed') statusBadge = '<span class="badge badge-success">✓ Filed</span>';
          else if (d.status === 'overdue') statusBadge = `<span class="badge badge-danger">Overdue by ${Math.abs(days)}d</span>`;
          else if (d.status === 'due-soon') statusBadge = `<span class="badge badge-warning">Due in ${days}d</span>`;
          else statusBadge = `<span class="badge badge-info">${days}d remaining</span>`;

          const actionBtn = d.status === 'filed'
            ? `<button class="btn btn-outline btn-sm" onclick="ComplianceModule.unmarkFiled('${d.id}');App.closeModal();">Unmark</button>`
            : `<button class="btn btn-success btn-sm" onclick="ComplianceModule.markAsFiled('${d.id}');App.closeModal();">✓ Mark as Filed</button>`;

          return `
            <div style="padding:12px 0;border-bottom:1px solid rgba(255,255,255,0.08);">
              <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
                <div>
                  <span class="badge ${d.returnType === 'GSTR-1' ? 'badge-info' : d.returnType === 'GSTR-9' ? 'badge-warning' : ''}"
                    style="${d.returnType === 'GSTR-3B' ? 'background:rgba(139,92,246,0.25);color:#c4b5fd;' : ''}">${d.returnType}</span>
                  <span style="margin-left:8px;">${d.period}</span>
                </div>
                <div style="display:flex;gap:8px;align-items:center;">
                  ${statusBadge}
                  ${actionBtn}
                </div>
              </div>
              ${d.filedDate ? `<div class="text-muted mt-8" style="font-size:12px;">Filed on ${this.formatDate(d.filedDate)}</div>` : ''}
            </div>`;
        }).join('')}
      </div>`;

    App.showModal(html);
  },

  // ── List View Rendering ───────────────────────────────────────────

  renderListView(deadlines) {
    if (!deadlines.length) {
      return `
        <div class="empty-state fade-in" style="padding:48px 0;">
          <div class="empty-state-icon">📅</div>
          <div class="empty-state-title">No Deadlines</div>
          <div class="empty-state-text">No deadlines match the current filter.</div>
        </div>`;
    }

    // Group by month+year of due date
    const groups = {};
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
                        'July', 'August', 'September', 'October', 'November', 'December'];
    deadlines.forEach(d => {
      const dd = new Date(d.dueDate);
      const key = `${dd.getFullYear()}-${String(dd.getMonth()).padStart(2, '0')}`;
      const label = `${monthNames[dd.getMonth()]} ${dd.getFullYear()}`;
      if (!groups[key]) groups[key] = { label, items: [] };
      groups[key].items.push(d);
    });

    const sortedKeys = Object.keys(groups).sort();

    return sortedKeys.map(key => {
      const group = groups[key];
      return `
        <div class="mb-16 fade-in">
          <div class="section-subtitle mb-8" style="font-size:14px;font-weight:600;text-transform:uppercase;letter-spacing:1px;">${group.label}</div>
          ${group.items.map(d => {
            const days = this.getDaysRemaining(d.dueDate);
            const isFiled = d.status === 'filed';
            const fadedStyle = isFiled && days < 0 ? 'opacity:0.65;' : '';

            let statusBadge = '';
            if (isFiled) statusBadge = '<span class="badge badge-success">✓ Filed</span>';
            else if (d.status === 'overdue') statusBadge = `<span class="badge badge-danger">Overdue ${Math.abs(days)}d</span>`;
            else if (d.status === 'due-soon') statusBadge = `<span class="badge badge-warning">Due in ${days}d</span>`;
            else statusBadge = `<span class="badge badge-info">${days}d left</span>`;

            // Return type badge
            let typeBadgeStyle = '';
            if (d.returnType === 'GSTR-3B') typeBadgeStyle = 'background:rgba(139,92,246,0.25);color:#c4b5fd;';
            const typeBadgeClass = d.returnType === 'GSTR-1' ? 'badge-info' : d.returnType === 'GSTR-9' ? 'badge-warning' : '';

            const actionBtn = isFiled
              ? `<button class="btn btn-outline btn-sm" onclick="ComplianceModule.unmarkFiled('${d.id}')">Unmark</button>`
              : `<button class="btn btn-success btn-sm" onclick="ComplianceModule.markAsFiled('${d.id}')">✓ Mark as Filed</button>`;

            return `
              <div class="card mb-8" style="${fadedStyle}">
                <div class="card-body">
                  <div class="flex-between" style="flex-wrap:wrap;gap:8px;">
                    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                      <span class="badge ${typeBadgeClass}" style="${typeBadgeStyle}">${d.returnType}</span>
                      <span style="font-weight:500;">${d.period}</span>
                      <span class="text-muted" style="font-size:13px;">Due: ${this.formatDate(d.dueDate)}</span>
                      ${d.filedDate ? `<span class="text-muted" style="font-size:12px;">Filed: ${this.formatDate(d.filedDate)}</span>` : ''}
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                      ${statusBadge}
                      ${actionBtn}
                    </div>
                  </div>
                </div>
              </div>`;
          }).join('')}
        </div>`;
    }).join('');
  },

  // ── Filter Bar ────────────────────────────────────────────────────

  setFilter(filter) {
    this.activeFilter = filter;
    this.render();
  },

  setView(view) {
    this.currentView = view;
    this.render();
  },

  applyFilter(deadlines) {
    if (this.activeFilter === 'all') return deadlines;
    if (this.activeFilter === 'overdue') return deadlines.filter(d => d.status === 'overdue');
    return deadlines.filter(d => d.returnType === this.activeFilter);
  },

  // ── Main Render ───────────────────────────────────────────────────

  render() {
    const container = document.getElementById('screen-compliance');
    if (!container) return;

    const businessId = Store.getActiveBusinessId();
    if (!businessId) {
      container.innerHTML = `
        <div class="empty-state fade-in">
          <div class="empty-state-icon">🏢</div>
          <div class="empty-state-title">No Business Selected</div>
          <div class="empty-state-text">Select a business to view compliance deadlines.</div>
        </div>`;
      return;
    }

    // Auto-generate deadlines if none exist
    let deadlines = Store.getDeadlines(businessId) || [];
    if (deadlines.length === 0) {
      deadlines = this.generateDeadlines(businessId);
    }

    // Auto-update statuses
    const changed = this.updateStatuses(deadlines);
    if (changed) {
      Store.setDeadlines(businessId, deadlines);
    }

    // Apply filter
    const filteredDeadlines = this.applyFilter(deadlines);

    const filters = [
      { key: 'all', label: 'All' },
      { key: 'GSTR-1', label: 'GSTR-1' },
      { key: 'GSTR-3B', label: 'GSTR-3B' },
      { key: 'GSTR-9', label: 'GSTR-9' },
      { key: 'overdue', label: '🔴 Overdue' }
    ];

    container.innerHTML = `
      <div class="fade-in">

        <!-- Health Score -->
        ${this.renderHealthScore(deadlines)}

        <!-- View Toggle + Filter -->
        <div class="flex-between mb-16" style="flex-wrap:wrap;gap:12px;">
          <div class="tab-bar">
            <div class="tab-item ${this.currentView === 'calendar' ? 'active' : ''}" onclick="ComplianceModule.setView('calendar')">📅 Calendar</div>
            <div class="tab-item ${this.currentView === 'list' ? 'active' : ''}" onclick="ComplianceModule.setView('list')">📋 List</div>
          </div>
          <div class="filter-bar">
            ${filters.map(f => `
              <button class="btn ${this.activeFilter === f.key ? 'btn-primary' : 'btn-outline'} btn-sm"
                onclick="ComplianceModule.setFilter('${f.key}')">${f.label}</button>`).join('')}
          </div>
        </div>

        <!-- Content -->
        ${this.currentView === 'calendar'
          ? this.renderCalendar(filteredDeadlines)
          : this.renderListView(filteredDeadlines)}

      </div>`;
  }
};

// Register with the application
App.registerModule('compliance', ComplianceModule);
