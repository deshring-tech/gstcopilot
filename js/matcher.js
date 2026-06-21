/**
 * MatcherModule — GST Invoice Reconciliation Engine
 *
 * Logic-only module (no screen rendering) that reconciles
 * GSTR-2B (auto-populated) invoices against Purchase Register (PR) invoices.
 *
 * Dependencies:
 *   - Store  (getActiveBusinessId, getInvoices2B, getInvoicesPR,
 *             setInvoices2B, setInvoicesPR, setMatchResults, getMatchResults)
 *   - App    (showToast)
 */
var MatcherModule = (function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Normalize an invoice number for comparison.
   * Upper-case and strip every character that is not A-Z or 0-9.
   */
  function normalizeInvoiceNumber(raw) {
    if (!raw) return '';
    return String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  /**
   * Build a lookup key: supplierGstin + '|' + normalizedInvoiceNumber
   */
  function buildKey(invoice) {
    var gstin = (invoice.supplierGstin || '').toUpperCase().trim();
    var norm  = normalizeInvoiceNumber(invoice.invoiceNumber);
    return gstin + '|' + norm;
  }

  /**
   * Parse a date string (YYYY-MM-DD) into a Date at midnight UTC.
   */
  function parseDate(str) {
    if (!str) return null;
    var parts = String(str).split('-');
    if (parts.length !== 3) return null;
    return new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2]));
  }

  /**
   * Absolute difference in calendar days between two date strings.
   */
  function dateDiffDays(d1, d2) {
    var a = parseDate(d1);
    var b = parseDate(d2);
    if (!a || !b) return Infinity;
    return Math.abs(Math.round((a - b) / 86400000));
  }

  /**
   * Total tax for an invoice (IGST + CGST + SGST + cess).
   */
  function totalTax(inv) {
    return (parseFloat(inv.igst) || 0) +
           (parseFloat(inv.cgst) || 0) +
           (parseFloat(inv.sgst) || 0) +
           (parseFloat(inv.cess) || 0);
  }

  /**
   * Generate a unique ID. Uses crypto.randomUUID when available,
   * otherwise falls back to a v4-style random string.
   */
  function uniqueId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    // Fallback
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      var v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  /**
   * Round a number to two decimal places.
   */
  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  // ---------------------------------------------------------------------------
  // Matching Algorithm
  // ---------------------------------------------------------------------------

  function runMatching(businessId) {
    businessId = businessId || Store.getActiveBusinessId();
    if (!businessId) {
      App.showToast('No active business selected.', 'error');
      return null;
    }

    var invoices2B = Store.getInvoices2B(businessId) || [];
    var invoicesPR = Store.getInvoicesPR(businessId) || [];

    // ---- Step 3 & 4: Build maps and track duplicates ----
    var map2B         = {};   // key → invoice
    var mapPR         = {};   // key → invoice
    var duplicates2B  = {};   // key → count
    var duplicatesPR  = {};   // key → count

    var i, key, inv;

    for (i = 0; i < invoices2B.length; i++) {
      inv = invoices2B[i];
      key = buildKey(inv);
      if (map2B[key]) {
        duplicates2B[key] = (duplicates2B[key] || 1) + 1;
      } else {
        map2B[key] = inv;
        duplicates2B[key] = 1;
      }
    }

    for (i = 0; i < invoicesPR.length; i++) {
      inv = invoicesPR[i];
      key = buildKey(inv);
      if (mapPR[key]) {
        duplicatesPR[key] = (duplicatesPR[key] || 1) + 1;
      } else {
        mapPR[key] = inv;
        duplicatesPR[key] = 1;
      }
    }

    // ---- Step 5-7: Match PR against 2B ----
    var used2B   = {};  // key → true
    var details  = [];

    // Counters
    var matched         = 0;
    var missingIn2B     = 0;
    var missingInPR     = 0;
    var amountMismatch  = 0;
    var dateMismatch    = 0;
    var duplicateCount  = 0;
    var itcAtRisk       = 0;

    // Supplier-level aggregation
    var supplierMap = {}; // gstin → { name, matched, missingIn2B, missingInPR, amountMismatch, dateMismatch, duplicates, itcAtRisk }

    function ensureSupplier(gstin, name) {
      if (!supplierMap[gstin]) {
        supplierMap[gstin] = {
          supplierGstin: gstin,
          supplierName: name || '',
          matched: 0,
          missingIn2B: 0,
          missingInPR: 0,
          amountMismatch: 0,
          dateMismatch: 0,
          duplicates: 0,
          itcAtRisk: 0
        };
      }
      if (name && !supplierMap[gstin].supplierName) {
        supplierMap[gstin].supplierName = name;
      }
    }

    // Step 6: For each PR invoice
    for (i = 0; i < invoicesPR.length; i++) {
      inv = invoicesPR[i];
      key = buildKey(inv);
      var gstin = (inv.supplierGstin || '').toUpperCase().trim();
      ensureSupplier(gstin, inv.supplierName);

      var counterpart = map2B[key];
      if (counterpart) {
        // Mark used
        used2B[key] = true;

        // Compare with tolerances
        var daysDiff   = dateDiffDays(inv.invoiceDate, counterpart.invoiceDate);
        var taxValDiff = Math.abs((parseFloat(inv.taxableValue) || 0) - (parseFloat(counterpart.taxableValue) || 0));
        var igstDiff   = Math.abs((parseFloat(inv.igst) || 0) - (parseFloat(counterpart.igst) || 0));
        var cgstDiff   = Math.abs((parseFloat(inv.cgst) || 0) - (parseFloat(counterpart.cgst) || 0));
        var sgstDiff   = Math.abs((parseFloat(inv.sgst) || 0) - (parseFloat(counterpart.sgst) || 0));

        var datesOk   = daysDiff <= 1;
        var amountsOk = taxValDiff <= 1 && igstDiff <= 1 && cgstDiff <= 1 && sgstDiff <= 1;

        if (datesOk && amountsOk) {
          // Perfect match
          details.push({
            id: uniqueId(),
            status: 'MATCHED',
            prInvoice: inv,
            twoBInvoice: counterpart,
            itcImpact: 0
          });
          matched++;
          supplierMap[gstin].matched++;
        } else if (!datesOk && amountsOk) {
          // Date mismatch only
          details.push({
            id: uniqueId(),
            status: 'DATE_MISMATCH',
            prInvoice: inv,
            twoBInvoice: counterpart,
            mismatchFields: ['invoiceDate'],
            itcImpact: 0
          });
          dateMismatch++;
          supplierMap[gstin].dateMismatch++;
        } else {
          // Amount mismatch (may also have date mismatch)
          var mismatchFields = [];
          if (!datesOk)       mismatchFields.push('invoiceDate');
          if (taxValDiff > 1) mismatchFields.push('taxableValue');
          if (igstDiff > 1)   mismatchFields.push('igst');
          if (cgstDiff > 1)   mismatchFields.push('cgst');
          if (sgstDiff > 1)   mismatchFields.push('sgst');

          var taxDiffTotal = Math.abs(totalTax(inv) - totalTax(counterpart));
          var impact       = round2(taxDiffTotal);

          details.push({
            id: uniqueId(),
            status: 'AMOUNT_MISMATCH',
            prInvoice: inv,
            twoBInvoice: counterpart,
            mismatchFields: mismatchFields,
            itcImpact: impact
          });
          amountMismatch++;
          itcAtRisk += impact;
          supplierMap[gstin].amountMismatch++;
          supplierMap[gstin].itcAtRisk += impact;
        }
      } else {
        // Missing in 2B
        var prTax  = round2(totalTax(inv));
        details.push({
          id: uniqueId(),
          status: 'MISSING_IN_2B',
          prInvoice: inv,
          twoBInvoice: null,
          itcImpact: prTax
        });
        missingIn2B++;
        itcAtRisk += prTax;
        supplierMap[gstin].missingIn2B++;
        supplierMap[gstin].itcAtRisk += prTax;
      }
    }

    // Step 7: Unused 2B → MISSING_IN_PR
    var keys2B = Object.keys(map2B);
    for (i = 0; i < keys2B.length; i++) {
      key = keys2B[i];
      if (!used2B[key]) {
        inv = map2B[key];
        var gst = (inv.supplierGstin || '').toUpperCase().trim();
        ensureSupplier(gst, inv.supplierName);

        details.push({
          id: uniqueId(),
          status: 'MISSING_IN_PR',
          prInvoice: null,
          twoBInvoice: inv,
          itcImpact: 0
        });
        missingInPR++;
        supplierMap[gst].missingInPR++;
      }
    }

    // Step 8: Duplicates
    var dupKeys, dk;

    // Duplicates in 2B
    dupKeys = Object.keys(duplicates2B);
    for (i = 0; i < dupKeys.length; i++) {
      dk = dupKeys[i];
      if (duplicates2B[dk] > 1) {
        inv = map2B[dk];
        var dupTax2B = round2(totalTax(inv));
        var gstDup2B = (inv.supplierGstin || '').toUpperCase().trim();
        ensureSupplier(gstDup2B, inv.supplierName);

        // Each extra occurrence is a duplicate entry
        for (var d = 1; d < duplicates2B[dk]; d++) {
          details.push({
            id: uniqueId(),
            status: 'DUPLICATE',
            source: '2B',
            prInvoice: null,
            twoBInvoice: inv,
            itcImpact: dupTax2B
          });
          duplicateCount++;
          itcAtRisk += dupTax2B;
          supplierMap[gstDup2B].duplicates++;
          supplierMap[gstDup2B].itcAtRisk += dupTax2B;
        }
      }
    }

    // Duplicates in PR
    dupKeys = Object.keys(duplicatesPR);
    for (i = 0; i < dupKeys.length; i++) {
      dk = dupKeys[i];
      if (duplicatesPR[dk] > 1) {
        inv = mapPR[dk];
        var dupTaxPR = round2(totalTax(inv));
        var gstDupPR = (inv.supplierGstin || '').toUpperCase().trim();
        ensureSupplier(gstDupPR, inv.supplierName);

        for (var e = 1; e < duplicatesPR[dk]; e++) {
          details.push({
            id: uniqueId(),
            status: 'DUPLICATE',
            source: 'PR',
            prInvoice: inv,
            twoBInvoice: null,
            itcImpact: dupTaxPR
          });
          duplicateCount++;
          itcAtRisk += dupTaxPR;
          supplierMap[gstDupPR].duplicates++;
          supplierMap[gstDupPR].itcAtRisk += dupTaxPR;
        }
      }
    }

    // ---- Step 9: Summary ----
    itcAtRisk = round2(itcAtRisk);

    var totalPR = invoicesPR.length;
    var total2B = invoices2B.length;
    var total   = details.length;
    var base    = Math.max(totalPR, total2B, 1);
    var matchRate = round2((matched / base) * 100);

    var summary = {
      total: total,
      totalPR: totalPR,
      total2B: total2B,
      matched: matched,
      missingIn2B: missingIn2B,
      missingInPR: missingInPR,
      amountMismatch: amountMismatch,
      dateMismatch: dateMismatch,
      duplicates: duplicateCount,
      itcAtRisk: itcAtRisk,
      matchRate: matchRate
    };

    // ---- Step 10: Supplier summary ----
    var supplierSummary = [];
    var sKeys = Object.keys(supplierMap);
    for (i = 0; i < sKeys.length; i++) {
      var entry = supplierMap[sKeys[i]];
      entry.itcAtRisk = round2(entry.itcAtRisk);
      supplierSummary.push(entry);
    }

    var results = {
      businessId: businessId,
      timestamp: new Date().toISOString(),
      summary: summary,
      supplierSummary: supplierSummary,
      details: details
    };

    // Persist
    Store.setMatchResults(businessId, results);

    // Toast
    App.showToast(
      'Reconciliation complete — ' + matched + '/' + base +
      ' matched (' + matchRate + '%). ITC at risk: ₹' +
      itcAtRisk.toLocaleString('en-IN'),
      'success'
    );

    return results;
  }

  // ---------------------------------------------------------------------------
  // getStats
  // ---------------------------------------------------------------------------

  function getStats(businessId) {
    businessId = businessId || Store.getActiveBusinessId();
    if (!businessId) return null;

    var results = Store.getMatchResults(businessId);
    if (!results || !results.summary) return null;

    return {
      summary: results.summary,
      supplierSummary: results.supplierSummary,
      timestamp: results.timestamp
    };
  }

  // ---------------------------------------------------------------------------
  // Demo Data
  // ---------------------------------------------------------------------------

  function generateDemoData(businessId) {
    businessId = businessId || Store.getActiveBusinessId();
    if (!businessId) {
      App.showToast('No active business selected.', 'error');
      return;
    }

    // 15 realistic suppliers with valid-format GSTINs
    var suppliers = [
      { gstin: '27AAACT2727Q1ZV', name: 'Tata Steel Ltd' },
      { gstin: '27AAACR5055K1Z0', name: 'Reliance Industries' },
      { gstin: '29AABCI1234F1ZP', name: 'Infosys Technologies' },
      { gstin: '29AABCW4830E1ZK', name: 'Wipro Limited' },
      { gstin: '06AAACH0836P1ZQ', name: 'HCL Tech Solutions' },
      { gstin: '27AABCM1234D1ZR', name: 'Mahindra & Mahindra' },
      { gstin: '27AABCL5678E1ZS', name: 'Larsen & Toubro' },
      { gstin: '27AABCB9012F1ZT', name: 'Bajaj Auto Ltd' },
      { gstin: '27AABCA3456G1ZU', name: 'Asian Paints Ltd' },
      { gstin: '27AABCG7890H1ZV', name: 'Godrej Industries' },
      { gstin: '33AABCI5678J1ZW', name: 'ITC Limited' },
      { gstin: '06AABCB1234K1ZX', name: 'Bharti Airtel Ltd' },
      { gstin: '27AABCS9012L1ZY', name: 'Sun Pharma Industries' },
      { gstin: '27AABCH3456M1ZZ', name: 'Hindustan Unilever' },
      { gstin: '24AABCA7890N1Z0', name: 'Adani Enterprises' }
    ];

    // Seeded random for repeatable but varied results
    var seed = 42;
    function seededRandom() {
      seed = (seed * 16807 + 0) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    function randomInt(min, max) {
      return Math.floor(seededRandom() * (max - min + 1)) + min;
    }

    function randomDate() {
      // FY 2025-26: April 2025 → June 2026 (wider range to cover full FY + buffer)
      var startMs = new Date(2025, 3, 1).getTime();   // 1 Apr 2025
      var endMs   = new Date(2026, 5, 30).getTime();   // 30 Jun 2026
      var d = new Date(startMs + seededRandom() * (endMs - startMs));
      var yyyy = d.getFullYear();
      var mm   = String(d.getMonth() + 1).padStart(2, '0');
      var dd   = String(d.getDate()).padStart(2, '0');
      return yyyy + '-' + mm + '-' + dd;
    }

    function makeInvoice(num, supplier, overrides) {
      var invNum = num;
      // Some invoices get GST/ prefix
      if (seededRandom() > 0.7) {
        invNum = 'GST/' + invNum;
      }

      var taxableValue = randomInt(5000, 200000);
      var isInterstate = seededRandom() > 0.5;
      var igst = 0, cgst = 0, sgst = 0;
      if (isInterstate) {
        igst = round2(taxableValue * 0.18);
      } else {
        cgst = round2(taxableValue * 0.09);
        sgst = round2(taxableValue * 0.09);
      }
      // Cess: 0 mostly, occasional 1-2%
      var cess = 0;
      if (seededRandom() > 0.85) {
        var cessRate = seededRandom() > 0.5 ? 0.02 : 0.01;
        cess = round2(taxableValue * cessRate);
      }

      var inv = {
        supplierGstin: supplier.gstin,
        supplierName: supplier.name,
        invoiceNumber: invNum,
        invoiceDate: randomDate(),
        taxableValue: taxableValue,
        igst: igst,
        cgst: cgst,
        sgst: sgst,
        cess: cess
      };

      if (overrides) {
        var oKeys = Object.keys(overrides);
        for (var k = 0; k < oKeys.length; k++) {
          inv[oKeys[k]] = overrides[oKeys[k]];
        }
      }
      return inv;
    }

    function cloneInvoice(inv) {
      return {
        supplierGstin: inv.supplierGstin,
        supplierName: inv.supplierName,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        taxableValue: inv.taxableValue,
        igst: inv.igst,
        cgst: inv.cgst,
        sgst: inv.sgst,
        cess: inv.cess
      };
    }

    var invoices2B = [];
    var invoicesPR = [];

    var invIndex = 1;

    function nextInvNum() {
      var n = 'INV-2024-' + String(invIndex).padStart(3, '0');
      invIndex++;
      return n;
    }

    function pickSupplier() {
      return suppliers[randomInt(0, suppliers.length - 1)];
    }

    // --- 35 perfectly matched (both 2B and PR identical) ---
    var m;
    for (m = 0; m < 35; m++) {
      var sup = pickSupplier();
      var inv = makeInvoice(nextInvNum(), sup);
      invoices2B.push(cloneInvoice(inv));
      invoicesPR.push(cloneInvoice(inv));
    }

    // --- 5 missing in 2B (PR only) ---
    for (m = 0; m < 5; m++) {
      var supMissing = pickSupplier();
      var invMissing = makeInvoice(nextInvNum(), supMissing);
      invoicesPR.push(cloneInvoice(invMissing));
    }

    // --- 3 missing in PR (2B only) ---
    for (m = 0; m < 3; m++) {
      var sup2BOnly = pickSupplier();
      var inv2BOnly = makeInvoice(nextInvNum(), sup2BOnly);
      invoices2B.push(cloneInvoice(inv2BOnly));
    }

    // --- 4 amount mismatches (small differences ±50-500) ---
    for (m = 0; m < 4; m++) {
      var supAm = pickSupplier();
      var invAm = makeInvoice(nextInvNum(), supAm);
      var prCopy = cloneInvoice(invAm);

      // Introduce a small difference in taxable value and recalculate tax
      var diff = randomInt(50, 500) * (seededRandom() > 0.5 ? 1 : -1);
      prCopy.taxableValue = Math.max(1000, prCopy.taxableValue + diff);
      if (prCopy.igst > 0) {
        prCopy.igst = round2(prCopy.taxableValue * 0.18);
      } else {
        prCopy.cgst = round2(prCopy.taxableValue * 0.09);
        prCopy.sgst = round2(prCopy.taxableValue * 0.09);
      }

      invoices2B.push(cloneInvoice(invAm));
      invoicesPR.push(prCopy);
    }

    // --- 3 duplicates in PR ---
    // Pick 3 already-added PR invoices and add them again
    for (m = 0; m < 3; m++) {
      var dupIdx = randomInt(0, Math.min(34, invoicesPR.length - 1));
      invoicesPR.push(cloneInvoice(invoicesPR[dupIdx]));
    }

    // Persist
    Store.setInvoices2B(businessId, invoices2B);
    Store.setInvoicesPR(businessId, invoicesPR);

    // Run matching
    this.runMatching(businessId);

    App.showToast(
      'Demo data generated — ' + invoices2B.length + ' 2B invoices, ' +
      invoicesPR.length + ' PR invoices.',
      'success'
    );
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  return {
    /** No-op initializer for consistent module API. */
    init: function () {},

    /**
     * Run the full reconciliation algorithm.
     * @param {string} [businessId] — defaults to Store.getActiveBusinessId()
     * @returns {Object|null} Match results (also persisted via Store)
     */
    runMatching: runMatching,

    /**
     * Return summary statistics from the last match run.
     * @param {string} [businessId]
     * @returns {Object|null}
     */
    getStats: getStats,

    /**
     * Generate realistic demo invoices and immediately run matching.
     * @param {string} [businessId]
     */
    generateDemoData: generateDemoData
  };
})();
