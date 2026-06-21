/* ============================================================
   UploadModule — File Upload, Parsing, Column Mapping & Import
   ============================================================ */
const UploadModule = (function () {
    'use strict';

    // ── State ────────────────────────────────────────────────
    let currentFileType = null;   // '2B' or 'PR'
    let currentFileName = null;
    let parsedHeaders = [];
    let parsedRows = [];
    let columnMap = {};           // fieldKey → colIndex | -1
    let statusUploaded = { '2B': null, 'PR': null };

    // ── Field definitions for column mapping ─────────────────
    const FIELDS = [
        { key: 'supplierGstin',  label: 'Supplier GSTIN',  required: true },
        { key: 'invoiceNumber',  label: 'Invoice Number',  required: true },
        { key: 'invoiceDate',    label: 'Invoice Date',    required: true },
        { key: 'taxableValue',   label: 'Taxable Value',   required: true },
        { key: 'igst',           label: 'IGST Amount',     required: false },
        { key: 'cgst',           label: 'CGST Amount',     required: false },
        { key: 'sgst',           label: 'SGST Amount',     required: false },
        { key: 'cess',           label: 'Cess Amount',     required: false },
        { key: 'supplierName',   label: 'Supplier Name',   required: false }
    ];

    // ── Fuzzy‑match keywords per field ───────────────────────
    const KEYWORDS = {
        supplierGstin: ['gstin', 'gst no', 'gst number', 'supplier gstin', 'party gst', 'gst_no'],
        invoiceNumber: ['invoice no', 'inv no', 'invoice number', 'bill no', 'bill number', 'inv_no', 'invoice_number'],
        invoiceDate:   ['invoice date', 'inv date', 'bill date', 'date', 'inv_date'],
        taxableValue:  ['taxable value', 'taxable amount', 'taxable_value', 'base amount', 'assessable value'],
        igst:          ['igst', 'igst amount', 'integrated tax'],
        cgst:          ['cgst', 'cgst amount', 'central tax'],
        sgst:          ['sgst', 'sgst amount', 'state tax', 'utgst'],
        cess:          ['cess', 'cess amount'],
        supplierName:  ['supplier name', 'party name', 'vendor name', 'supplier', 'name']
    };

    // ── Helpers ──────────────────────────────────────────────

    /** Normalize invoice number: trim → uppercase → strip spaces */
    function normalizeInvoiceNumber(val) {
        if (val == null) return '';
        return String(val).trim().toUpperCase().replace(/\s+/g, '');
    }

    /** Normalize GSTIN: trim → uppercase */
    function normalizeGstin(val) {
        if (val == null) return '';
        return String(val).trim().toUpperCase();
    }

    /** Parse an amount string to float (remove ₹, commas) */
    function parseAmount(val) {
        if (val == null || val === '') return 0;
        var n = parseFloat(String(val).replace(/[₹,\s]/g, ''));
        return isNaN(n) ? 0 : n;
    }

    /** Month name → zero-based index */
    const MONTH_MAP = {
        jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
        jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
    };

    /** Normalize date → YYYY-MM-DD */
    function normalizeDate(val) {
        if (val == null || val === '') return '';
        var s = String(val).trim();

        // Already YYYY-MM-DD
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

        // DD-MMM-YYYY  e.g. 15-Jan-2024
        var m = s.match(/^(\d{1,2})[-/]([A-Za-z]{3})[-/](\d{4})$/);
        if (m) {
            var mi = MONTH_MAP[m[2].toLowerCase()];
            if (mi !== undefined) {
                return m[3] + '-' + String(mi + 1).padStart(2, '0') + '-' + m[1].padStart(2, '0');
            }
        }

        // DD/MM/YYYY or DD-MM-YYYY
        m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
        if (m) {
            var day = parseInt(m[1], 10);
            var mon = parseInt(m[2], 10);
            // If day > 12 it's clearly DD/MM; otherwise assume DD/MM for Indian format
            if (day > 12 || mon <= 12) {
                return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
            }
            // Fallback — still treat as DD/MM
            return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
        }

        // DD/MM/YY
        m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/);
        if (m) {
            var yr = parseInt(m[3], 10);
            yr = yr >= 50 ? 1900 + yr : 2000 + yr;
            return yr + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
        }

        // MM/DD/YYYY — attempt parse via Date
        var d = new Date(s);
        if (!isNaN(d.getTime())) {
            return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        }

        return s; // return as-is if nothing matched
    }

    /** Format a date string for display */
    function formatDateDisplay(iso) {
        if (!iso) return '—';
        var d = new Date(iso);
        if (isNaN(d.getTime())) return iso;
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }

    /** Fuzzy match a header string against keyword list */
    function fuzzyMatch(header, keywords) {
        var h = header.toLowerCase().trim();
        for (var i = 0; i < keywords.length; i++) {
            if (h === keywords[i] || h.includes(keywords[i])) return true;
        }
        return false;
    }

    // ── Render ───────────────────────────────────────────────
    function render() {
        var container = document.getElementById('screen-upload');
        if (!container) return;

        container.innerHTML = '\
<div class="slide-up">\
    <div class="mb-24">\
        <h1 class="section-title">Upload GST Files</h1>\
        <p class="section-subtitle">Upload your GSTR-2B and Purchase Register to start reconciliation</p>\
    </div>\
\
    <div class="grid-2 mb-32">\
        <!-- GSTR-2B Card -->\
        <div class="card card-glass">\
            <div class="card-header flex-between">\
                <h3 class="card-title">GSTR-2B</h3>\
                <span class="badge badge-info">JSON / Excel</span>\
            </div>\
            <div class="card-body">\
                <div class="upload-zone" id="upload-zone-2b" tabindex="0" role="button" aria-label="Upload GSTR-2B file">\
                    <div class="upload-zone-icon">📥</div>\
                    <div class="upload-zone-text">Drag &amp; drop your GSTR-2B file here</div>\
                    <div class="upload-zone-subtext">or click to browse · JSON, Excel, CSV</div>\
                </div>\
                <input type="file" id="file-input-2b" accept=".json,.xlsx,.xls,.csv" style="display:none">\
                <div id="upload-status-2b" class="mt-16"></div>\
            </div>\
        </div>\
\
        <!-- Purchase Register Card -->\
        <div class="card card-glass">\
            <div class="card-header flex-between">\
                <h3 class="card-title">Purchase Register</h3>\
                <span class="badge badge-warning">Excel / CSV</span>\
            </div>\
            <div class="card-body">\
                <div class="upload-zone" id="upload-zone-pr" tabindex="0" role="button" aria-label="Upload Purchase Register file">\
                    <div class="upload-zone-icon">📥</div>\
                    <div class="upload-zone-text">Drag &amp; drop your Purchase Register here</div>\
                    <div class="upload-zone-subtext">or click to browse · Excel, CSV</div>\
                </div>\
                <input type="file" id="file-input-pr" accept=".xlsx,.xls,.csv" style="display:none">\
                <div id="upload-status-pr" class="mt-16"></div>\
            </div>\
        </div>\
    </div>\
\
    <!-- Column Mapping Area -->\
    <div id="column-mapping-area" class="card card-glass mb-32" style="display:none">\
        <div class="card-header flex-between">\
            <div>\
                <h3 class="card-title" id="mapping-title">Column Mapping</h3>\
                <p class="section-subtitle mt-8" id="mapping-subtitle"></p>\
            </div>\
        </div>\
        <div class="card-body">\
            <div id="mapping-rows"></div>\
            <div id="mapping-preview" class="mt-24"></div>\
            <div class="flex-between mt-24">\
                <button class="btn btn-outline" id="btn-reset-mapping">Reset Mapping</button>\
                <button class="btn btn-primary" id="btn-confirm-import">Confirm &amp; Import</button>\
            </div>\
        </div>\
    </div>\
\
    <!-- Upload History -->\
    <div class="card card-glass">\
        <div class="card-header">\
            <h3 class="card-title">Upload History</h3>\
        </div>\
        <div class="card-body" id="upload-history-body"></div>\
    </div>\
</div>';

        bindEvents();
        renderUploadHistory();
        refreshStatusAreas();
    }

    // ── Event binding ────────────────────────────────────────
    function bindEvents() {
        // 2B zone
        setupZone('upload-zone-2b', 'file-input-2b', '2B');
        // PR zone
        setupZone('upload-zone-pr', 'file-input-pr', 'PR');
        // Mapping buttons
        var btnReset = document.getElementById('btn-reset-mapping');
        if (btnReset) btnReset.addEventListener('click', resetMapping);
        var btnConfirm = document.getElementById('btn-confirm-import');
        if (btnConfirm) btnConfirm.addEventListener('click', confirmImport);
    }

    function setupZone(zoneId, inputId, fileType) {
        var zone = document.getElementById(zoneId);
        var input = document.getElementById(inputId);
        if (!zone || !input) return;

        // Click to upload
        zone.addEventListener('click', function () {
            input.click();
        });

        // Keyboard a11y
        zone.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                input.click();
            }
        });

        // Drag & drop
        zone.addEventListener('dragover', function (e) {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.add('dragover');
        });
        zone.addEventListener('dragenter', function (e) {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.add('dragover');
        });
        zone.addEventListener('dragleave', function (e) {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.remove('dragover');
        });
        zone.addEventListener('drop', function (e) {
            e.preventDefault();
            e.stopPropagation();
            zone.classList.remove('dragover');
            var files = e.dataTransfer.files;
            if (files.length > 0) processFile(files[0], fileType);
        });

        // File input change
        input.addEventListener('change', function () {
            if (input.files.length > 0) {
                processFile(input.files[0], fileType);
                input.value = ''; // allow re-upload of same file
            }
        });
    }

    // ── File processing entry point ──────────────────────────
    function processFile(file, fileType) {
        currentFileType = fileType;
        currentFileName = file.name;
        var ext = file.name.split('.').pop().toLowerCase();

        if (ext === 'json') {
            if (fileType !== '2B') {
                App.showToast('JSON files are only supported for GSTR-2B', 'error');
                return;
            }
            readJson(file);
        } else if (['xlsx', 'xls', 'csv'].indexOf(ext) !== -1) {
            readExcel(file);
        } else {
            App.showToast('Unsupported file format', 'error');
        }
    }

    // ── JSON parsing (GSTR-2B) ───────────────────────────────
    function readJson(file) {
        var reader = new FileReader();
        reader.onload = function (e) {
            try {
                var json = JSON.parse(e.target.result);
                var invoices = parseGstr2bJson(json);
                if (invoices.length === 0) {
                    App.showToast('No invoices found in the JSON file', 'warning');
                    return;
                }
                importDirectly(invoices, '2B', file.name);
            } catch (err) {
                App.showToast('Error parsing JSON: ' + err.message, 'error');
            }
        };
        reader.onerror = function () {
            App.showToast('Error reading file', 'error');
        };
        reader.readAsText(file);
    }

    /** Parse standard GSTR-2B JSON or flat array format */
    function parseGstr2bJson(json) {
        var invoices = [];

        // Standard GSTR-2B structure: data.docdata.b2b[]
        var b2b = null;
        try {
            if (json.data && json.data.docdata && json.data.docdata.b2b) {
                b2b = json.data.docdata.b2b;
            }
        } catch (_) { /* ignore */ }

        if (b2b && Array.isArray(b2b)) {
            for (var s = 0; s < b2b.length; s++) {
                var supplier = b2b[s];
                var ctin = normalizeGstin(supplier.ctin || '');
                var trdnm = (supplier.trdnm || '').trim();
                var invList = supplier.inv || [];

                for (var i = 0; i < invList.length; i++) {
                    var inv = invList[i];
                    var txval = 0, igst = 0, cgst = 0, sgst = 0, cess = 0;
                    var itms = inv.itms || [];
                    for (var t = 0; t < itms.length; t++) {
                        var det = itms[t].itm_det || {};
                        txval += parseAmount(det.txval);
                        igst  += parseAmount(det.igst);
                        cgst  += parseAmount(det.cgst);
                        sgst  += parseAmount(det.sgst);
                        cess  += parseAmount(det.cess);
                    }
                    invoices.push({
                        supplierGstin: ctin,
                        supplierName: trdnm,
                        invoiceNumber: normalizeInvoiceNumber(inv.inum || ''),
                        invoiceDate: normalizeDate(inv.dt || ''),
                        taxableValue: Math.round(txval * 100) / 100,
                        igst: Math.round(igst * 100) / 100,
                        cgst: Math.round(cgst * 100) / 100,
                        sgst: Math.round(sgst * 100) / 100,
                        cess: Math.round(cess * 100) / 100
                    });
                }
            }
            return invoices;
        }

        // Flat array format: array of objects with gstin/supplierGstin + invoiceNumber
        var arr = Array.isArray(json) ? json : null;
        if (!arr && json.invoices && Array.isArray(json.invoices)) arr = json.invoices;
        if (!arr && json.data && Array.isArray(json.data)) arr = json.data;

        if (arr && arr.length > 0) {
            var first = arr[0];
            if (first.gstin || first.supplierGstin || first.supplier_gstin ||
                first.invoiceNumber || first.invoice_number) {
                for (var j = 0; j < arr.length; j++) {
                    var row = arr[j];
                    invoices.push({
                        supplierGstin: normalizeGstin(row.gstin || row.supplierGstin || row.supplier_gstin || ''),
                        supplierName: (row.supplierName || row.supplier_name || row.trdnm || row.name || '').trim(),
                        invoiceNumber: normalizeInvoiceNumber(row.invoiceNumber || row.invoice_number || row.inum || ''),
                        invoiceDate: normalizeDate(row.invoiceDate || row.invoice_date || row.dt || row.date || ''),
                        taxableValue: parseAmount(row.taxableValue || row.taxable_value || row.val || 0),
                        igst: parseAmount(row.igst || 0),
                        cgst: parseAmount(row.cgst || 0),
                        sgst: parseAmount(row.sgst || 0),
                        cess: parseAmount(row.cess || 0)
                    });
                }
            }
        }

        return invoices;
    }

    // ── Excel / CSV parsing ──────────────────────────────────
    function readExcel(file) {
        var reader = new FileReader();
        reader.onload = function (e) {
            try {
                if (typeof XLSX === 'undefined') {
                    App.showToast('XLSX library not loaded', 'error');
                    return;
                }
                var data = new Uint8Array(e.target.result);
                var workbook = XLSX.read(data, { type: 'array' });
                var sheetName = workbook.SheetNames[0];
                var sheet = workbook.Sheets[sheetName];
                var raw = XLSX.utils.sheet_to_json(sheet, { header: 1 });

                if (raw.length < 2) {
                    App.showToast('File appears empty or has no data rows', 'warning');
                    return;
                }

                parsedHeaders = raw[0].map(function (h) { return String(h || '').trim(); });
                parsedRows = raw.slice(1).filter(function (row) {
                    // filter out completely empty rows
                    return row.some(function (cell) { return cell != null && String(cell).trim() !== ''; });
                });

                showColumnMapping();
            } catch (err) {
                App.showToast('Error reading file: ' + err.message, 'error');
            }
        };
        reader.onerror = function () {
            App.showToast('Error reading file', 'error');
        };
        reader.readAsArrayBuffer(file);
    }

    // ── Column Mapping UI ────────────────────────────────────
    function showColumnMapping() {
        var area = document.getElementById('column-mapping-area');
        if (!area) return;
        area.style.display = '';

        // Scroll into view
        area.scrollIntoView({ behavior: 'smooth', block: 'start' });

        // Title
        var title = document.getElementById('mapping-title');
        if (title) title.textContent = 'Column Mapping — ' + currentFileName;
        var subtitle = document.getElementById('mapping-subtitle');
        if (subtitle) subtitle.textContent = parsedHeaders.length + ' columns detected · Map them to standard fields';

        // Auto-detect columns
        autoDetectMapping();

        // Render rows
        renderMappingRows();
        renderPreviewTable();
    }

    function autoDetectMapping() {
        columnMap = {};
        for (var f = 0; f < FIELDS.length; f++) {
            var field = FIELDS[f];
            columnMap[field.key] = -1; // default skip

            var keywords = KEYWORDS[field.key] || [];
            for (var h = 0; h < parsedHeaders.length; h++) {
                if (fuzzyMatch(parsedHeaders[h], keywords)) {
                    columnMap[field.key] = h;
                    break;
                }
            }
        }
    }

    function renderMappingRows() {
        var container = document.getElementById('mapping-rows');
        if (!container) return;

        var html = '';
        for (var f = 0; f < FIELDS.length; f++) {
            var field = FIELDS[f];
            var mapped = columnMap[field.key];
            var autoMatched = mapped !== -1;

            html += '<div class="mapping-row">';
            html += '  <div class="mapping-source">';
            html += '    <span>' + field.label + '</span>';
            if (field.required) {
                html += ' <span class="badge badge-danger" style="font-size:0.65rem;margin-left:6px">Required</span>';
            }
            html += '  </div>';
            html += '  <div class="mapping-arrow">→</div>';
            html += '  <div class="mapping-target">';
            html += '    <select class="form-select" data-field="' + field.key + '" id="map-select-' + field.key + '">';
            html += '      <option value="-1"' + (mapped === -1 ? ' selected' : '') + '>-- Skip --</option>';
            for (var h = 0; h < parsedHeaders.length; h++) {
                html += '      <option value="' + h + '"' + (mapped === h ? ' selected' : '') + '>' + escapeHtml(parsedHeaders[h]) + '</option>';
            }
            html += '    </select>';
            if (autoMatched) {
                html += '    <span class="text-success" style="margin-left:8px;font-weight:600" title="Auto-detected">✓</span>';
            }
            html += '  </div>';
            html += '</div>';
        }
        container.innerHTML = html;

        // Bind change events
        var selects = container.querySelectorAll('select');
        for (var i = 0; i < selects.length; i++) {
            selects[i].addEventListener('change', function () {
                columnMap[this.getAttribute('data-field')] = parseInt(this.value, 10);
                renderPreviewTable();
            });
        }
    }

    function renderPreviewTable() {
        var container = document.getElementById('mapping-preview');
        if (!container) return;

        var previewRows = parsedRows.slice(0, 5);
        if (previewRows.length === 0) {
            container.innerHTML = '<p class="text-muted">No data to preview</p>';
            return;
        }

        var html = '<h4 class="section-subtitle mb-16">Preview (first 5 rows)</h4>';
        html += '<div class="table-container"><table class="preview-table data-table"><thead><tr>';

        // Headers from mapped fields
        for (var f = 0; f < FIELDS.length; f++) {
            if (columnMap[FIELDS[f].key] !== -1) {
                html += '<th>' + FIELDS[f].label + '</th>';
            }
        }
        html += '</tr></thead><tbody>';

        for (var r = 0; r < previewRows.length; r++) {
            html += '<tr>';
            for (var f2 = 0; f2 < FIELDS.length; f2++) {
                var idx = columnMap[FIELDS[f2].key];
                if (idx !== -1) {
                    var cellVal = previewRows[r][idx];
                    html += '<td>' + escapeHtml(cellVal != null ? String(cellVal) : '') + '</td>';
                }
            }
            html += '</tr>';
        }

        html += '</tbody></table></div>';
        container.innerHTML = html;
    }

    function resetMapping() {
        autoDetectMapping();
        renderMappingRows();
        renderPreviewTable();
        App.showToast('Column mapping reset to auto-detected values', 'info');
    }

    function confirmImport() {
        // Validate required fields
        var missing = [];
        for (var f = 0; f < FIELDS.length; f++) {
            if (FIELDS[f].required && columnMap[FIELDS[f].key] === -1) {
                missing.push(FIELDS[f].label);
            }
        }
        if (missing.length > 0) {
            App.showToast('Please map required fields: ' + missing.join(', '), 'error');
            return;
        }

        // Build invoices from mapped data
        var invoices = [];
        for (var r = 0; r < parsedRows.length; r++) {
            var row = parsedRows[r];
            var inv = {
                supplierGstin: normalizeGstin(getCellValue(row, 'supplierGstin')),
                supplierName: String(getCellValue(row, 'supplierName') || '').trim(),
                invoiceNumber: normalizeInvoiceNumber(getCellValue(row, 'invoiceNumber')),
                invoiceDate: normalizeDate(getCellValue(row, 'invoiceDate')),
                taxableValue: parseAmount(getCellValue(row, 'taxableValue')),
                igst: parseAmount(getCellValue(row, 'igst')),
                cgst: parseAmount(getCellValue(row, 'cgst')),
                sgst: parseAmount(getCellValue(row, 'sgst')),
                cess: parseAmount(getCellValue(row, 'cess'))
            };

            // Skip rows with no GSTIN and no invoice number (likely empty / totals)
            if (inv.supplierGstin || inv.invoiceNumber) {
                invoices.push(inv);
            }
        }

        if (invoices.length === 0) {
            App.showToast('No valid invoices found after mapping', 'warning');
            return;
        }

        importDirectly(invoices, currentFileType, currentFileName);

        // Hide mapping area
        var area = document.getElementById('column-mapping-area');
        if (area) area.style.display = 'none';
    }

    function getCellValue(row, fieldKey) {
        var idx = columnMap[fieldKey];
        if (idx === -1 || idx == null) return '';
        return row[idx] != null ? row[idx] : '';
    }

    // ── Import directly (for JSON or after mapping) ──────────
    function importDirectly(invoices, fileType, fileName) {
        var businessId = Store.getActiveBusinessId();
        if (!businessId) {
            App.showToast('No active business selected', 'error');
            return;
        }

        // Save invoices
        if (fileType === '2B') {
            Store.setInvoices2B(businessId, invoices);
        } else {
            Store.setInvoicesPR(businessId, invoices);
        }

        // Record upload
        Store.addUpload({
            businessId: businessId,
            fileType: fileType,
            fileName: fileName,
            rowCount: invoices.length
        });

        App.showToast(invoices.length + ' invoices imported from ' + fileName, 'success');

        // Update status
        statusUploaded[fileType] = { fileName: fileName, rowCount: invoices.length, uploadedAt: new Date().toISOString() };
        refreshStatusAreas();
        renderUploadHistory();

        // Check if both uploaded → run matching
        checkAutoMatch(businessId);
    }

    // ── Auto-match trigger ───────────────────────────────────
    function checkAutoMatch(businessId) {
        var inv2b = Store.getInvoices2B(businessId);
        var invPR = Store.getInvoicesPR(businessId);
        if (inv2b && inv2b.length > 0 && invPR && invPR.length > 0) {
            if (typeof MatcherModule !== 'undefined' && MatcherModule.runMatching) {
                MatcherModule.runMatching();
            }
        }
    }

    // ── Status areas ─────────────────────────────────────────
    function refreshStatusAreas() {
        updateStatusArea('2B');
        updateStatusArea('PR');
    }

    function updateStatusArea(fileType) {
        var id = fileType === '2B' ? 'upload-status-2b' : 'upload-status-pr';
        var el = document.getElementById(id);
        if (!el) return;

        // Check from Store first
        var businessId = Store.getActiveBusinessId();
        var info = statusUploaded[fileType];

        if (!info && businessId) {
            var uploads = Store.getUploads(businessId) || [];
            for (var i = uploads.length - 1; i >= 0; i--) {
                if (uploads[i].fileType === fileType) {
                    info = uploads[i];
                    break;
                }
            }
        }

        if (info) {
            el.innerHTML = '<div class="flex-center gap-8 fade-in" style="padding:12px;border-radius:8px;background:rgba(16,185,129,0.08)">' +
                '<span class="status-dot" style="background:var(--success-500,#10b981)"></span>' +
                '<span class="text-success" style="font-weight:600">✓ Uploaded</span>' +
                '<span class="text-muted" style="margin-left:8px">' + escapeHtml(info.fileName) + ' · ' + info.rowCount + ' rows</span>' +
                '</div>';
        } else {
            el.innerHTML = '';
        }
    }

    // ── Upload History ───────────────────────────────────────
    function renderUploadHistory() {
        var container = document.getElementById('upload-history-body');
        if (!container) return;

        var businessId = Store.getActiveBusinessId();
        var uploads = businessId ? (Store.getUploads(businessId) || []) : [];

        if (uploads.length === 0) {
            container.innerHTML = '\
                <div class="empty-state">\
                    <div class="empty-state-icon">📂</div>\
                    <h3 class="empty-state-title">No uploads yet</h3>\
                    <p class="empty-state-text">Upload your GSTR-2B and Purchase Register files above to get started</p>\
                </div>';
            return;
        }

        // Sort newest first
        var sorted = uploads.slice().sort(function (a, b) {
            return new Date(b.uploadedAt) - new Date(a.uploadedAt);
        });

        var html = '<div class="table-container"><table class="data-table">';
        html += '<thead><tr><th>File Name</th><th>Type</th><th>Rows</th><th>Uploaded At</th></tr></thead>';
        html += '<tbody>';

        for (var i = 0; i < sorted.length; i++) {
            var u = sorted[i];
            var typeBadge = u.fileType === '2B'
                ? '<span class="badge badge-info">GSTR-2B</span>'
                : '<span class="badge badge-warning">Purchase Register</span>';
            html += '<tr>';
            html += '<td>' + escapeHtml(u.fileName) + '</td>';
            html += '<td>' + typeBadge + '</td>';
            html += '<td>' + (u.rowCount || 0) + '</td>';
            html += '<td>' + formatDateDisplay(u.uploadedAt) + '</td>';
            html += '</tr>';
        }

        html += '</tbody></table></div>';
        container.innerHTML = html;
    }

    // ── onActivate ───────────────────────────────────────────
    function onActivate() {
        refreshStatusAreas();
        renderUploadHistory();
    }

    // ── Utility ──────────────────────────────────────────────
    function escapeHtml(str) {
        var div = document.createElement('div');
        div.appendChild(document.createTextNode(str));
        return div.innerHTML;
    }

    // ── Public API ───────────────────────────────────────────
    return {
        render: render,
        onActivate: onActivate
    };
})();

// Register with app
App.registerModule('upload', UploadModule);
