/* ═══════════════════════════════════════════════════════════════
   PDF Report Module
   ═══════════════════════════════════════════════════════════════ */

const PdfReportModule = (function() {

    // ── Internal State ────────────────────────────────────────────────────────

    let activeBusinessId = null;

    // ── Core Methods ──────────────────────────────────────────────────────────

    function render() {
        const container = document.getElementById('screen-pdf');
        if (!container) return;

        activeBusinessId = Store.getActiveBusinessId();
        const business = Store.getActiveBusiness();

        if (!activeBusinessId || !business) {
            container.innerHTML = `
                <div class="empty-state fade-in">
                    <div class="empty-state-icon">🏢</div>
                    <div class="empty-state-title">No Business Selected</div>
                    <div class="empty-state-text">Please select or add a business first.</div>
                </div>`;
            return;
        }

        const matchResults = Store.getMatchResults(activeBusinessId);
        const deadlines = Store.getDeadlines(activeBusinessId);

        if (!matchResults) {
            container.innerHTML = `
                <div class="empty-state fade-in">
                    <div class="empty-state-icon">📄</div>
                    <div class="empty-state-title">No Data to Report</div>
                    <div class="empty-state-text">Upload files and run reconciliation first to generate a report.</div>
                    <button class="btn btn-primary mt-16" onclick="App.navigate('upload')">Go to Upload</button>
                </div>`;
            return;
        }

        // We have data, render preview card
        const summary = matchResults.summary;
        const mismatches = summary.totalPR + summary.total2B - summary.matched * 2; // rough estimate
        const overdue = deadlines.filter(d => d.status === 'overdue').length;
        const pendingActions = overdue + (mismatches > 0 ? 1 : 0); // Simplified

        let html = `
            <div class="fade-in">
                <div class="section-title">PDF Report Generator</div>
                <div class="section-subtitle">Generate a comprehensive, client-ready compliance report</div>

                <div class="card card-glass mb-24" style="max-width: 600px; margin: 0 auto;">
                    <div class="card-header" style="flex-direction: column; align-items: center; border-bottom: none; margin-bottom: 0;">
                        <div style="font-size: 3rem; margin-bottom: 16px;">📊</div>
                        <h2 style="margin-bottom: 8px;">GST Compliance Report</h2>
                        <div class="text-muted">${business.name} (GSTIN: ${business.gstin})</div>
                        <div class="text-muted" style="margin-bottom: 24px;">Date: ${new Date().toLocaleDateString('en-IN')}</div>
                    </div>
                    
                    <div style="background: rgba(0,0,0,0.2); padding: 20px; border-radius: var(--radius-sm); margin-bottom: 24px;">
                        <h4 style="margin-bottom: 12px; color: var(--accent-primary);">Report Contents:</h4>
                        <ul style="list-style: none; padding: 0; margin: 0; line-height: 1.8;">
                            <li><span class="text-success mr-8">✓</span> Executive Summary</li>
                            <li><span class="text-success mr-8">✓</span> Mismatch Report (${summary.amountMismatch + summary.missingIn2B + summary.missingInPR} issues found)</li>
                            <li><span class="text-success mr-8">✓</span> ITC Risk Analysis (₹${summary.itcAtRisk.toLocaleString('en-IN')} at risk)</li>
                            <li><span class="text-success mr-8">✓</span> Compliance Status (${deadlines.filter(d => d.status === 'filed').length} of ${deadlines.length} filings done)</li>
                            <li><span class="text-success mr-8">✓</span> Upcoming Deadlines</li>
                        </ul>
                    </div>

                    <div style="display: flex; justify-content: center;">
                        <button id="btn-generate-pdf" class="btn btn-primary btn-lg" style="width: 100%;">
                            <span style="font-size: 1.2rem;">📄</span> Generate PDF Report
                        </button>
                    </div>
                </div>
            </div>
        `;

        container.innerHTML = html;
        bindEvents();
    }

    function bindEvents() {
        const btn = document.getElementById('btn-generate-pdf');
        if (btn) {
            btn.addEventListener('click', generatePDF);
        }
    }

    function formatCurrency(val) {
        if (!val) return 'Rs. 0.00';
        return 'Rs. ' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    // ── PDF Generation Logic ──────────────────────────────────────────────────

    function generatePDF() {
        if (!window.jspdf || !window.jspdf.jsPDF) {
            App.showToast('PDF library not loaded.', 'error');
            return;
        }

        const btn = document.getElementById('btn-generate-pdf');
        btn.innerHTML = 'Generating...';
        btn.disabled = true;

        setTimeout(() => {
            try {
                const doc = new window.jspdf.jsPDF();
                const business = Store.getActiveBusiness();
                const matchResults = Store.getMatchResults(activeBusinessId);
                const deadlines = Store.getDeadlines(activeBusinessId);
                const summary = matchResults.summary;

                // Colors
                const headerBg = [17, 24, 39];
                const primaryColor = [99, 102, 241];
                const dangerColor = [239, 68, 68];
                
                // Helper to draw section titles
                const drawSectionTitle = (title, y) => {
                    doc.setFontSize(14);
                    doc.setFont('helvetica', 'bold');
                    doc.setTextColor(headerBg[0], headerBg[1], headerBg[2]);
                    doc.text(title, 14, y);
                    // Underline
                    doc.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
                    doc.setLineWidth(0.5);
                    doc.line(14, y + 2, 80, y + 2);
                    return y + 10;
                };

                // --- PAGE 1: Cover & Executive Summary ---
                
                // Title
                doc.setFontSize(22);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
                doc.text('GST Compliance Report', 105, 30, { align: 'center' });

                // Business Info
                doc.setFontSize(12);
                doc.setTextColor(60, 60, 60);
                doc.text(`Business: ${business.name}`, 105, 40, { align: 'center' });
                doc.text(`GSTIN: ${business.gstin} | State: ${business.state}`, 105, 46, { align: 'center' });
                doc.text(`Report Date: ${new Date().toLocaleDateString('en-IN')}`, 105, 52, { align: 'center' });

                doc.setDrawColor(200, 200, 200);
                doc.line(14, 60, 196, 60);

                let startY = 70;
                startY = drawSectionTitle('Executive Summary', startY);

                // Summary boxes (simulated with text for now, could draw rects)
                doc.setFontSize(11);
                doc.setFont('helvetica', 'normal');
                
                const execData = [
                    ['Total Invoices Processed', summary.total.toString()],
                    ['Match Rate', summary.matchRate + '%'],
                    ['ITC at Risk', formatCurrency(summary.itcAtRisk)],
                    ['Missing in 2B', summary.missingIn2B.toString()],
                    ['Amount Mismatches', summary.amountMismatch.toString()]
                ];

                doc.autoTable({
                    startY: startY + 5,
                    body: execData,
                    theme: 'grid',
                    styles: { fontSize: 11, cellPadding: 6 },
                    columnStyles: {
                        0: { fontStyle: 'bold', fillColor: [248, 250, 252] },
                        1: { halign: 'right' }
                    },
                    margin: { left: 14, right: 100 } // Half width
                });

                // --- PAGE 2: Mismatch Summary ---
                doc.addPage();
                startY = 20;
                startY = drawSectionTitle('Invoice Reconciliation Summary', startY);

                const mismatchData = [
                    ['Matched', summary.matched, '-'],
                    ['Missing in GSTR-2B', summary.missingIn2B, 'High (Full ITC Risk)'],
                    ['Missing in Purchase Reg', summary.missingInPR, 'Review'],
                    ['Amount Mismatch', summary.amountMismatch, 'Partial Risk'],
                    ['Duplicates', summary.duplicates, 'Warning']
                ];

                doc.autoTable({
                    startY: startY + 5,
                    head: [['Status', 'Count', 'Impact']],
                    body: mismatchData,
                    theme: 'grid',
                    headStyles: { fillColor: headerBg, textColor: [255, 255, 255] },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    styles: { cellPadding: 4 }
                });

                startY = doc.lastAutoTable.finalY + 15;
                startY = drawSectionTitle('Top Mismatched Suppliers', startY);

                // Top 10 suppliers by ITC Risk
                const topSuppliers = (matchResults.supplierSummary || [])
                    .filter(s => s.itcAtRisk > 0 || s.missing > 0 || s.mismatched > 0)
                    .sort((a, b) => b.itcAtRisk - a.itcAtRisk)
                    .slice(0, 10)
                    .map(s => [
                        s.name || 'Unknown',
                        s.gstin,
                        s.missing,
                        s.mismatched,
                        formatCurrency(s.itcAtRisk)
                    ]);

                if (topSuppliers.length > 0) {
                    doc.autoTable({
                        startY: startY + 5,
                        head: [['Supplier Name', 'GSTIN', 'Missing', 'Mismatches', 'ITC at Risk']],
                        body: topSuppliers,
                        theme: 'grid',
                        headStyles: { fillColor: headerBg },
                        alternateRowStyles: { fillColor: [248, 250, 252] },
                        columnStyles: { 4: { halign: 'right', fontStyle: 'bold', textColor: dangerColor } }
                    });
                } else {
                    doc.setFontSize(10);
                    doc.setFont('helvetica', 'italic');
                    doc.text('No supplier mismatches found.', 14, startY + 10);
                }

                // --- PAGE 3: Compliance Status ---
                doc.addPage();
                startY = 20;
                startY = drawSectionTitle('Compliance Calendar Status', startY);

                const deadlineData = deadlines.map(d => [
                    d.returnType,
                    d.period,
                    d.dueDate,
                    d.status.toUpperCase()
                ]);

                doc.autoTable({
                    startY: startY + 5,
                    head: [['Return Type', 'Period', 'Due Date', 'Status']],
                    body: deadlineData,
                    theme: 'grid',
                    headStyles: { fillColor: headerBg },
                    alternateRowStyles: { fillColor: [248, 250, 252] },
                    didParseCell: function(data) {
                        if (data.section === 'body' && data.column.index === 3) {
                            if (data.cell.raw === 'FILED') data.cell.styles.textColor = [16, 185, 129];
                            else if (data.cell.raw === 'OVERDUE') data.cell.styles.textColor = dangerColor;
                            else if (data.cell.raw === 'DUE-SOON') data.cell.styles.textColor = [245, 158, 11];
                        }
                    }
                });

                // Add footer to all pages
                const pageCount = doc.internal.getNumberOfPages();
                for (let i = 1; i <= pageCount; i++) {
                    doc.setPage(i);
                    doc.setFontSize(8);
                    doc.setTextColor(150);
                    doc.text(`Generated by GST Compliance Copilot | Page ${i} of ${pageCount}`, 105, 290, { align: 'center' });
                }

                // Save
                const safeName = business.name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
                const dateStr = new Date().toISOString().split('T')[0];
                doc.save(`GST_Report_${safeName}_${dateStr}.pdf`);

                App.showToast('PDF generated successfully!', 'success');

            } catch (err) {
                console.error('PDF Generation failed:', err);
                App.showToast('Failed to generate PDF. See console.', 'error');
            } finally {
                // Reset button
                btn.innerHTML = '<span style="font-size: 1.2rem;">📄</span> Generate PDF Report';
                btn.disabled = false;
            }
        }, 100); // small delay to allow UI to update to "Generating..."
    }

    // ── Public Interface ──────────────────────────────────────────────────────

    return {
        init: function() {},
        render: render,
        onActivate: function() { render(); }
    };

})();

App.registerModule('pdf', PdfReportModule);
