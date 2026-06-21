/* ==========================================================================
   Mismatch Report Module – GST Compliance
   Renders the reconciliation / mismatch report screen.
   ========================================================================== */

const MismatchReportModule = (function () {
    'use strict';

    // ── State ──────────────────────────────────────────────────────────────
    let matchData = null;       // cached result from Store.getMatchResults()
    let activeFilter = 'ALL';   // tab filter
    let searchQuery = '';       // free-text search

    // ── Helpers ────────────────────────────────────────────────────────────

    /**
     * Format a number as Indian-style currency string.
     * @param {number} amount
     * @returns {string}
     */
    function formatCurrency(amount) {
        if (amount === null || amount === undefined || isNaN(amount)) return '-';
        return '₹' + Number(amount).toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    /**
     * Format a number with Indian grouping (no currency symbol).
     * @param {number} num
     * @returns {string}
     */
    function formatNumber(num) {
        if (num === null || num === undefined || isNaN(num)) return '-';
        return Number(num).toLocaleString('en-IN');
    }

    /**
     * Animated count-up effect via requestAnimationFrame.
     * @param {HTMLElement} el   Target element whose textContent is updated.
     * @param {number} target    Final value.
     * @param {number} duration  Animation duration in ms (default 1500).
     */
    function countUp(el, target, duration) {
        duration = duration || 1500;
        var start = null;
        var from = 0;

        function step(timestamp) {
            if (!start) start = timestamp;
            var progress = Math.min((timestamp - start) / duration, 1);
            // ease-out quad
            var eased = 1 - (1 - progress) * (1 - progress);
            var current = Math.floor(from + (target - from) * eased);
            el.textContent = '₹' + current.toLocaleString('en-IN');
            if (progress < 1) {
                requestAnimationFrame(step);
            } else {
                el.textContent = formatCurrency(target);
            }
        }

        requestAnimationFrame(step);
    }

    /**
     * Return CSS class suffix for a badge by mismatch type.
     */
    function badgeClassForType(type) {
        switch (type) {
            case 'MATCHED':           return 'badge-success';
            case 'MISSING_IN_2B':     return 'badge-warning';
            case 'MISSING_IN_PR':     return 'badge-info';
            case 'AMOUNT_MISMATCH':   return 'badge-danger';
            case 'DATE_MISMATCH':     return 'badge-warning';
            case 'DUPLICATE':         return 'badge-danger';
            default:                  return 'badge-info';
        }
    }

    /**
     * Human label for mismatch type.
     */
    function labelForType(type) {
        switch (type) {
            case 'MATCHED':           return 'Matched';
            case 'MISSING_IN_2B':     return 'Missing in 2B';
            case 'MISSING_IN_PR':     return 'Missing in PR';
            case 'AMOUNT_MISMATCH':   return 'Amt Mismatch';
            case 'DATE_MISMATCH':     return 'Date Mismatch';
            case 'DUPLICATE':         return 'Duplicate';
            default:                  return type;
        }
    }

    /**
     * Left-border color for a detail row.
     */
    function borderColorForType(type) {
        switch (type) {
            case 'MATCHED':           return '#22c55e';
            case 'MISSING_IN_2B':
            case 'MISSING_IN_PR':     return '#eab308';
            case 'AMOUNT_MISMATCH':
            case 'DUPLICATE':         return '#ef4444';
            case 'DATE_MISMATCH':     return '#f97316';
            default:                  return '#94a3b8';
        }
    }

    /**
     * Return the filtered detail rows based on activeFilter + searchQuery.
     */
    function getFilteredDetails() {
        if (!matchData || !matchData.details) return [];
        var details = matchData.details;

        // Tab filter
        if (activeFilter !== 'ALL') {
            details = details.filter(function (d) { return d.type === activeFilter; });
        }

        // Search filter
        if (searchQuery) {
            var q = searchQuery.toLowerCase();
            details = details.filter(function (d) {
                return (
                    (d.supplierGstin  && d.supplierGstin.toLowerCase().indexOf(q) !== -1) ||
                    (d.supplierName   && d.supplierName.toLowerCase().indexOf(q) !== -1) ||
                    (d.invoiceNumber  && d.invoiceNumber.toLowerCase().indexOf(q) !== -1)
                );
            });
        }

        return details;
    }

    /**
     * Count details by type.
     */
    function countByType(type) {
        if (!matchData || !matchData.details) return 0;
        if (type === 'ALL') return matchData.details.length;
        return matchData.details.filter(function (d) { return d.type === type; }).length;
    }

    // ── Render helpers ─────────────────────────────────────────────────────

    /**
     * Build the pulse animation <style> block (injected once).
     */
    function buildStyleBlock() {
        return '<style>' +
            '@keyframes itcPulse {' +
                '0%   { transform: scale(1);    opacity: 1; }' +
                '50%  { transform: scale(1.04); opacity: .85; }' +
                '100% { transform: scale(1);    opacity: 1; }' +
            '}' +
            '.itc-pulse { animation: itcPulse 2s ease-in-out infinite; display: inline-block; }' +
            '.mismatch-hero { border-radius: 16px; padding: 32px; color: #fff; position: relative; overflow: hidden; }' +
            '.mismatch-hero::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle at 20% 50%, rgba(255,255,255,0.08) 0%, transparent 60%); pointer-events: none; }' +
            '.itc-big { font-size: 3rem; font-weight: 800; letter-spacing: -1px; }' +
            '.match-rate-label { font-size: 0.95rem; opacity: 0.85; margin-bottom: 4px; }' +
            '.hero-stat { text-align: center; }' +
            '.hero-stat-value { font-size: 1.5rem; font-weight: 700; }' +
            '.hero-stat-label { font-size: 0.8rem; opacity: 0.8; margin-top: 2px; }' +
            '.row-border-left { border-left: 4px solid transparent; }' +
            '.supplier-itc { font-weight: 700; font-size: 1.05rem; }' +
            '.search-input { padding: 8px 14px; border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; background: rgba(255,255,255,0.06); color: inherit; font-size: 0.9rem; min-width: 220px; outline: none; transition: border-color 0.2s; }' +
            '.search-input:focus { border-color: rgba(99,102,241,0.6); }' +
            '.search-input::placeholder { color: rgba(255,255,255,0.35); }' +
        '</style>';
    }

    /**
     * Hero ITC Risk Card.
     */
    function buildHeroCard(summary) {
        var itcAtRisk  = summary.itcAtRisk || 0;
        var matchRate  = summary.matchRate || 0;
        var total      = summary.total || 0;

        var isLowRisk = (matchRate >= 90 && itcAtRisk < 10000);

        var gradient = isLowRisk
            ? 'linear-gradient(135deg, #059669 0%, #10b981 40%, #34d399 100%)'
            : 'linear-gradient(135deg, #dc2626 0%, #ef4444 35%, #f97316 100%)';

        var progressColor = matchRate >= 90 ? 'success' : (matchRate >= 70 ? 'warning' : 'danger');

        return '' +
            '<div class="mismatch-hero fade-in" style="background: ' + gradient + ';">' +
                '<div class="flex-between" style="flex-wrap:wrap;gap:24px;">' +

                    /* Left – ITC at Risk */
                    '<div>' +
                        '<div style="font-size:0.85rem;opacity:0.8;margin-bottom:6px;">⚠️ ITC at Risk</div>' +
                        '<div class="itc-big itc-pulse" id="mismatch-itc-counter">₹0</div>' +
                    '</div>' +

                    /* Center – Match Rate */
                    '<div style="min-width:200px;flex:1;max-width:320px;">' +
                        '<div class="match-rate-label">Match Rate</div>' +
                        '<div style="font-size:1.8rem;font-weight:700;">' + matchRate.toFixed(1) + '%</div>' +
                        '<div class="progress-bar" style="margin-top:8px;background:rgba(255,255,255,0.15);">' +
                            '<div class="progress-bar-fill ' + progressColor + '" style="width:' + Math.min(matchRate, 100) + '%;"></div>' +
                        '</div>' +
                    '</div>' +

                    /* Right – Totals */
                    '<div style="display:flex;gap:24px;">' +
                        '<div class="hero-stat">' +
                            '<div class="hero-stat-value">' + formatNumber(total) + '</div>' +
                            '<div class="hero-stat-label">Total Invoices</div>' +
                        '</div>' +
                        '<div class="hero-stat">' +
                            '<div class="hero-stat-value">' + formatNumber(summary.totalPR || 0) + '</div>' +
                            '<div class="hero-stat-label">In Purchase Register</div>' +
                        '</div>' +
                        '<div class="hero-stat">' +
                            '<div class="hero-stat-value">' + formatNumber(summary.total2B || 0) + '</div>' +
                            '<div class="hero-stat-label">In GSTR-2B</div>' +
                        '</div>' +
                    '</div>' +

                '</div>' +
            '</div>';
    }

    /**
     * Summary metrics row.
     */
    function buildSummaryMetrics(summary) {
        var metrics = [
            { label: 'Matched',          value: summary.matched || 0,          icon: '🟢', cls: 'success' },
            { label: 'Missing in 2B',    value: summary.missingIn2B || 0,      icon: '🟡', cls: 'warning' },
            { label: 'Missing in PR',    value: summary.missingInPR || 0,      icon: '🔵', cls: 'info'    },
            { label: 'Amount Mismatch',  value: summary.amountMismatch || 0,   icon: '🔴', cls: 'danger'  },
            { label: 'Duplicates',       value: summary.duplicates || 0,       icon: '⚠️', cls: 'warning' }
        ];

        var html = '<div class="metrics-grid slide-up">';
        metrics.forEach(function (m) {
            html += '' +
                '<div class="metric-card ' + m.cls + '">' +
                    '<div class="metric-icon">' + m.icon + '</div>' +
                    '<div class="metric-value">' + formatNumber(m.value) + '</div>' +
                    '<div class="metric-label">' + m.label + '</div>' +
                '</div>';
        });
        html += '</div>';
        return html;
    }

    /**
     * Tab bar + search + export.
     */
    function buildFilterBar() {
        var tabs = [
            { key: 'ALL',              label: 'All' },
            { key: 'MATCHED',          label: 'Matched' },
            { key: 'MISSING_IN_2B',    label: 'Missing in 2B' },
            { key: 'MISSING_IN_PR',    label: 'Missing in PR' },
            { key: 'AMOUNT_MISMATCH',  label: 'Amount Mismatch' },
            { key: 'DUPLICATE',        label: 'Duplicates' }
        ];

        var tabsHtml = '<div class="tab-bar">';
        tabs.forEach(function (t) {
            var isActive = (activeFilter === t.key) ? ' active' : '';
            var count = countByType(t.key);
            tabsHtml += '<div class="tab-item' + isActive + '" data-filter="' + t.key + '">' +
                            t.label +
                            ' <span class="badge badge-info" style="margin-left:4px;">' + count + '</span>' +
                        '</div>';
        });
        tabsHtml += '</div>';

        var searchHtml =
            '<div class="flex-between mt-16" style="flex-wrap:wrap;gap:12px;">' +
                '<input type="text" class="search-input" id="mismatch-search" placeholder="Search GSTIN, supplier, invoice…" value="' + (searchQuery || '') + '" />' +
                '<button class="btn btn-outline btn-sm" id="mismatch-export-csv">📥 Export CSV</button>' +
            '</div>';

        return tabsHtml + searchHtml;
    }

    /**
     * Results data table.
     */
    function buildResultsTable() {
        var filtered = getFilteredDetails();

        if (filtered.length === 0) {
            return '' +
                '<div class="card card-glass mt-16 fade-in">' +
                    '<div class="card-body">' +
                        '<div class="empty-state">' +
                            '<div class="empty-state-icon">🔍</div>' +
                            '<div class="empty-state-title">No Matching Records</div>' +
                            '<div class="empty-state-text">Try adjusting your filters or search query.</div>' +
                        '</div>' +
                    '</div>' +
                '</div>';
        }

        var html = '' +
            '<div class="card card-glass mt-16 slide-up">' +
                '<div class="card-header"><div class="card-title">Invoice Details</div></div>' +
                '<div class="card-body" style="padding:0;">' +
                    '<div class="table-container">' +
                        '<table class="data-table">' +
                            '<thead><tr>' +
                                '<th>Status</th>' +
                                '<th>Supplier GSTIN</th>' +
                                '<th>Supplier Name</th>' +
                                '<th>Invoice No.</th>' +
                                '<th>Invoice Date</th>' +
                                '<th style="text-align:right;">Taxable (PR)</th>' +
                                '<th style="text-align:right;">Taxable (2B)</th>' +
                                '<th style="text-align:right;">Tax Diff</th>' +
                                '<th style="text-align:right;">ITC Impact</th>' +
                            '</tr></thead>' +
                            '<tbody>';

        filtered.forEach(function (row) {
            var borderColor = borderColorForType(row.type);
            var badgeCls    = badgeClassForType(row.type);

            var prValue  = row.invoicePR  && row.invoicePR.taxableValue  != null ? row.invoicePR.taxableValue  : null;
            var b2Value  = row.invoice2B  && row.invoice2B.taxableValue  != null ? row.invoice2B.taxableValue  : null;
            var taxDiff  = (prValue != null && b2Value != null) ? Math.abs(prValue - b2Value) : null;

            var itcImpact = row.itcImpact != null ? row.itcImpact : null;
            var itcClass  = (itcImpact != null && itcImpact > 0) ? ' text-danger' : '';
            var diffClass = (taxDiff   != null && taxDiff > 0)   ? ' text-danger' : '';

            html += '<tr class="row-border-left" style="border-left-color:' + borderColor + ';">' +
                '<td><span class="badge ' + badgeCls + '">' + labelForType(row.type) + '</span></td>' +
                '<td>' + (row.supplierGstin || '-') + '</td>' +
                '<td>' + (row.supplierName  || '-') + '</td>' +
                '<td>' + (row.invoiceNumber || '-') + '</td>' +
                '<td>' + (row.invoiceDate   || '-') + '</td>' +
                '<td style="text-align:right;">' + (prValue != null ? formatCurrency(prValue) : '-') + '</td>' +
                '<td style="text-align:right;">' + (b2Value != null ? formatCurrency(b2Value) : '-') + '</td>' +
                '<td style="text-align:right;" class="' + diffClass + '">' + (taxDiff != null ? formatCurrency(taxDiff) : '-') + '</td>' +
                '<td style="text-align:right;" class="' + itcClass + '">' + (itcImpact != null ? formatCurrency(itcImpact) : '-') + '</td>' +
            '</tr>';
        });

        html += '</tbody></table></div></div></div>';
        return html;
    }

    /**
     * Supplier summary cards.
     */
    function buildSupplierSummary(supplierSummary) {
        if (!supplierSummary || supplierSummary.length === 0) return '';

        // Sort by itcAtRisk descending
        var sorted = supplierSummary.slice().sort(function (a, b) {
            return (b.itcAtRisk || 0) - (a.itcAtRisk || 0);
        });

        var html = '' +
            '<div class="mt-32 slide-up">' +
                '<div class="section-title">Supplier Summary</div>' +
                '<div class="section-subtitle mb-16">Suppliers sorted by ITC risk exposure</div>';

        sorted.forEach(function (s) {
            var risk = s.itcAtRisk || 0;
            var priority = risk > 50000 ? 'priority-high' : (risk > 10000 ? 'priority-medium' : 'priority-low');

            html += '' +
                '<div class="action-card ' + priority + ' mb-16 fade-in">' +
                    '<div class="action-icon">' + (risk > 50000 ? '🔴' : (risk > 10000 ? '🟡' : '🟢')) + '</div>' +
                    '<div class="action-content" style="flex:1;">' +
                        '<div class="action-title">' + (s.name || 'Unknown Supplier') + '</div>' +
                        '<div class="action-desc">' + (s.gstin || '-') + '</div>' +
                        '<div class="action-meta mt-8" style="display:flex;gap:16px;flex-wrap:wrap;">' +
                            '<span>Total: <strong>' + formatNumber(s.totalInvoices || 0) + '</strong></span>' +
                            '<span class="text-success">Matched: <strong>' + formatNumber(s.matched || 0) + '</strong></span>' +
                            '<span class="text-warning">Mismatched: <strong>' + formatNumber(s.mismatched || 0) + '</strong></span>' +
                            '<span class="text-muted">Missing: <strong>' + formatNumber(s.missing || 0) + '</strong></span>' +
                        '</div>' +
                    '</div>' +
                    '<div style="text-align:right;min-width:130px;">' +
                        '<div class="supplier-itc text-danger">' + formatCurrency(risk) + '</div>' +
                        '<div class="text-muted" style="font-size:0.78rem;margin-top:2px;">ITC at Risk</div>' +
                    '</div>' +
                '</div>';
        });

        html += '</div>';
        return html;
    }

    /**
     * Build full empty state when no data is available at all.
     */
    function buildEmptyState() {
        return '' +
            '<div class="empty-state fade-in" style="padding:64px 24px;">' +
                '<div class="empty-state-icon">📊</div>' +
                '<div class="empty-state-title">No Reconciliation Data</div>' +
                '<div class="empty-state-text mb-16">' +
                    'Upload your purchase register and GSTR-2B data to start reconciliation and identify mismatches.' +
                '</div>' +
                '<button class="btn btn-primary" id="mismatch-go-upload">Upload Data</button>' +
            '</div>';
    }

    // ── CSV Export ──────────────────────────────────────────────────────────

    function exportCSV() {
        var filtered = getFilteredDetails();
        if (filtered.length === 0) {
            App.showToast('No data to export.', 'warning');
            return;
        }

        var headers = [
            'Status',
            'Supplier GSTIN',
            'Supplier Name',
            'Invoice Number',
            'Invoice Date',
            'Taxable Value (PR)',
            'Taxable Value (2B)',
            'Tax Difference',
            'ITC Impact'
        ];

        var rows = filtered.map(function (row) {
            var prVal  = row.invoicePR  && row.invoicePR.taxableValue  != null ? row.invoicePR.taxableValue  : '';
            var b2Val  = row.invoice2B  && row.invoice2B.taxableValue  != null ? row.invoice2B.taxableValue  : '';
            var diff   = (prVal !== '' && b2Val !== '') ? Math.abs(prVal - b2Val) : '';
            var impact = row.itcImpact != null ? row.itcImpact : '';

            return [
                labelForType(row.type),
                row.supplierGstin  || '',
                '"' + (row.supplierName || '').replace(/"/g, '""') + '"',
                row.invoiceNumber  || '',
                row.invoiceDate    || '',
                prVal,
                b2Val,
                diff,
                impact
            ].join(',');
        });

        var csv = headers.join(',') + '\n' + rows.join('\n');
        var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        var url  = URL.createObjectURL(blob);

        var today = new Date().toISOString().slice(0, 10);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'mismatch_report_' + today + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        App.showToast('CSV exported successfully!', 'success');
    }

    // ── Event binding ──────────────────────────────────────────────────────

    function bindEvents() {
        var container = document.getElementById('screen-mismatch');
        if (!container) return;

        // Tab clicks
        var tabItems = container.querySelectorAll('.tab-item');
        tabItems.forEach(function (tab) {
            tab.addEventListener('click', function () {
                activeFilter = this.getAttribute('data-filter') || 'ALL';
                renderTableAndTabs();
            });
        });

        // Search
        var searchInput = container.querySelector('#mismatch-search');
        if (searchInput) {
            searchInput.addEventListener('input', function () {
                searchQuery = this.value.trim();
                renderTableOnly();
            });
        }

        // Export CSV
        var exportBtn = container.querySelector('#mismatch-export-csv');
        if (exportBtn) {
            exportBtn.addEventListener('click', exportCSV);
        }

        // Empty-state upload button
        var uploadBtn = container.querySelector('#mismatch-go-upload');
        if (uploadBtn) {
            uploadBtn.addEventListener('click', function () {
                App.navigate('upload');
            });
        }

        // Trigger counter animation
        var counterEl = container.querySelector('#mismatch-itc-counter');
        if (counterEl && matchData && matchData.summary) {
            countUp(counterEl, matchData.summary.itcAtRisk || 0, 1500);
        }
    }

    /**
     * Re-render just the table section (for search filtering).
     */
    function renderTableOnly() {
        var tableWrapper = document.getElementById('mismatch-table-wrapper');
        if (tableWrapper) {
            tableWrapper.innerHTML = buildResultsTable();
        }
    }

    /**
     * Re-render filter bar + table (for tab switching).
     */
    function renderTableAndTabs() {
        var filterWrapper = document.getElementById('mismatch-filter-wrapper');
        var tableWrapper  = document.getElementById('mismatch-table-wrapper');

        if (filterWrapper) {
            filterWrapper.innerHTML = buildFilterBar();
        }
        if (tableWrapper) {
            tableWrapper.innerHTML = buildResultsTable();
        }

        // Re-bind tab + search events on the new DOM
        var container = document.getElementById('screen-mismatch');
        if (!container) return;

        var tabItems = container.querySelectorAll('.tab-item');
        tabItems.forEach(function (tab) {
            tab.addEventListener('click', function () {
                activeFilter = this.getAttribute('data-filter') || 'ALL';
                renderTableAndTabs();
            });
        });

        var searchInput = container.querySelector('#mismatch-search');
        if (searchInput) {
            searchInput.addEventListener('input', function () {
                searchQuery = this.value.trim();
                renderTableOnly();
            });
            // Keep focus and cursor position
            searchInput.focus();
            searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
        }

        var exportBtn = container.querySelector('#mismatch-export-csv');
        if (exportBtn) {
            exportBtn.addEventListener('click', exportCSV);
        }
    }

    // ── Main render ────────────────────────────────────────────────────────

    function render() {
        var container = document.getElementById('screen-mismatch');
        if (!container) return;

        var businessId = Store.getActiveBusinessId();
        if (!businessId) {
            container.innerHTML = buildStyleBlock() + buildEmptyState();
            bindEvents();
            return;
        }

        matchData = Store.getMatchResults(businessId);

        if (!matchData || !matchData.summary || !matchData.details || matchData.details.length === 0) {
            container.innerHTML = buildStyleBlock() + buildEmptyState();
            bindEvents();
            return;
        }

        var summary = matchData.summary;

        var html = buildStyleBlock();

        // 1. Hero ITC Risk Card
        html += buildHeroCard(summary);

        // 2. Summary Metrics
        html += '<div class="mt-24">' + buildSummaryMetrics(summary) + '</div>';

        // 3. Filter Bar (wrapped for partial re-render)
        html += '<div id="mismatch-filter-wrapper" class="mt-24">' + buildFilterBar() + '</div>';

        // 4. Results Table (wrapped for partial re-render)
        html += '<div id="mismatch-table-wrapper">' + buildResultsTable() + '</div>';

        // 5. Supplier Summary
        html += buildSupplierSummary(matchData.supplierSummary);

        container.innerHTML = html;
        bindEvents();
    }

    // ── Public interface ───────────────────────────────────────────────────

    function onActivate() {
        // Reset filters on screen activation
        activeFilter = 'ALL';
        searchQuery  = '';
        render();
    }

    return {
        render:      render,
        onActivate:  onActivate
    };
})();

// Register with the application
App.registerModule('mismatch', MismatchReportModule);
