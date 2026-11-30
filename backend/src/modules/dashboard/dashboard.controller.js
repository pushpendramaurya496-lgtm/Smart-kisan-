const mongoose = require('mongoose');
const Customer = require('../customer/customer.model');
const Entry = require('../entry/entry.model');
const ApiResponse = require('../../utils/apiResponse');
const asyncHandler = require('../../utils/asyncHandler');

const isDbConnected = () => mongoose.connection.readyState === 1;

/**
 * Robust IST (Indian Standard Time, UTC+5:30) Start-of-Day Helper
 * Guarantees accurate date boundary regardless of local OS or cloud server timezones.
 */
const getIstStartOfDay = (date = new Date()) => {
  const d = new Date(date);
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istTime = new Date(d.getTime() + istOffsetMs);
  const istYear = istTime.getUTCFullYear();
  const istMonth = istTime.getUTCMonth();
  const istDay = istTime.getUTCDate();
  return new Date(Date.UTC(istYear, istMonth, istDay) - istOffsetMs);
};

/**
 * Helper to build Date filter for periods
 */
const getDateFilter = (period = 'today', date) => {
  const match = {};
  const now = new Date();
  let dateLabel = 'आज की तारीख';

  if (date) {
    const d = new Date(date);
    if (!isNaN(d.getTime())) {
      const start = getIstStartOfDay(d);
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
      match.createdAt = { $gte: start, $lte: end };
      dateLabel = d.toLocaleDateString('hi-IN', { day: 'numeric', month: 'long', year: 'numeric' });
      return { match, dateLabel };
    }
  }

  if (period === 'today') {
    const start = getIstStartOfDay(now);
    match.createdAt = { $gte: start };
    dateLabel = now.toLocaleDateString('hi-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  } else if (period === 'yesterday') {
    const todayStart = getIstStartOfDay(now);
    const start = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
    const end = new Date(todayStart.getTime() - 1);
    match.createdAt = { $gte: start, $lte: end };
    dateLabel = start.toLocaleDateString('hi-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  } else if (period === 'week' || period === 'weekly') {
    const start = new Date(now);
    start.setDate(now.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    match.createdAt = { $gte: start };
    dateLabel = 'इस सप्ताह';
  } else if (period === 'month' || period === 'monthly') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    match.createdAt = { $gte: start };
    dateLabel = now.toLocaleDateString('hi-IN', { month: 'long', year: 'numeric' });
  } else if (period === 'total') {
    dateLabel = 'समग्र रिकॉर्ड (All-Time)';
  }
  return { match, dateLabel };
};

/**
 * Get Overall Dashboard Statistics
 * GET /api/v1/dashboard/stats
 */
const getDashboardStats = asyncHandler(async (req, res) => {
  const ownerId = req.user?._id;
  if (!ownerId) {
    return ApiResponse.success(res, 200, {
      todayPisaiKg: 0,
      totalCustomers: 0,
      pendingDebt: 0,
      totalExpense: 0,
      todayEarnings: 0,
      cashReceived: 0,
      onlineReceived: 0,
      growthPercent: 0,
      todayAdded: 0,
      todayEntries: 0,
    }, 'डैशबोर्ड आंकड़े');
  }

  const matchQuery = { ownerId };
  const startOfDay = getIstStartOfDay();

  let entriesToday = [];
  let totalCustCount = 0;
  let pendingDebt = 0;

  if (isDbConnected()) {
    try {
      const [entriesTodayRes, totalCustCountRes, pendingCusts] = await Promise.all([
        Entry.find({ ...matchQuery, createdAt: { $gte: startOfDay } }),
        Customer.countDocuments(matchQuery),
        Customer.find(matchQuery, { pendingBalance: 1 }),
      ]);
      entriesToday = entriesTodayRes || [];
      totalCustCount = totalCustCountRes || 0;
      pendingDebt = (pendingCusts || []).reduce((sum, c) => sum + (Number(c.pendingBalance) || 0), 0);
    } catch (e) {
      console.warn('DB stats query warning:', e.message);
    }
  }

  let todayPisaiKg = 0;
  let cashReceived = 0;
  let onlineReceived = 0;

  // Calculate purely from REAL entries
  if (entriesToday.length > 0) {
    todayPisaiKg = Math.round(entriesToday.reduce((sum, e) => sum + (Number(e.weightKg) || 0), 0) * 100) / 100;
    // Any money paid on entry that is not UPI is CASH received by owner (including partial deposits!)
    cashReceived = Math.round(entriesToday
      .filter((e) => (e.paymentMethod || 'CASH') !== 'UPI')
      .reduce((sum, e) => sum + (Number(e.amountPaid) || 0), 0) * 100) / 100;
    onlineReceived = Math.round(entriesToday
      .filter((e) => e.paymentMethod === 'UPI')
      .reduce((sum, e) => sum + (Number(e.amountPaid) || 0), 0) * 100) / 100;
  }

  // Map of customerId -> total entry amount paid today to prevent double counting
  const customerEntryPaidToday = {};
  for (const e of entriesToday) {
    const cId = e.customerId ? String(e.customerId) : (e.customerName || '').trim().toLowerCase();
    if (cId) {
      customerEntryPaidToday[cId] = (customerEntryPaidToday[cId] || 0) + (Number(e.amountPaid) || 0);
    }
  }

  // Also include debt settlement payments received today from customers for PRIOR entries or old debt
  let todayDebtCash = 0;
  let todayDebtOnline = 0;
  if (isDbConnected()) {
    try {
      const customersWithPayments = await Customer.find({
        ...matchQuery,
        'ledgerHistory.type': 'PAYMENT',
        'ledgerHistory.date': { $gte: startOfDay },
      });

      for (const cust of customersWithPayments) {
        const cId = String(cust._id);
        const cName = (cust.name || '').trim().toLowerCase();
        const entryPaid = (customerEntryPaidToday[cId] || 0) || (customerEntryPaidToday[cName] || 0);

        let custLedgerCash = 0;
        let custLedgerOnline = 0;
        for (const l of cust.ledgerHistory || []) {
          if (l.type === 'PAYMENT' && l.date && new Date(l.date) >= startOfDay) {
            const amt = Number(l.paidAmount) || 0;
            if (l.paymentMethod === 'UPI') {
              custLedgerOnline += amt;
            } else {
              custLedgerCash += amt;
            }
          }
        }
        const totalCustLedger = custLedgerCash + custLedgerOnline;
        const excess = Math.max(0, totalCustLedger - entryPaid);
        if (excess > 0) {
          const cashRatio = totalCustLedger > 0 ? (custLedgerCash / totalCustLedger) : 1;
          todayDebtCash += Math.round(excess * cashRatio * 100) / 100;
          todayDebtOnline += Math.round(excess * (1 - cashRatio) * 100) / 100;
        }
      }
    } catch (e) {
      console.warn('Debt payment aggregation warning:', e.message);
    }
  }

  cashReceived += todayDebtCash;
  onlineReceived += todayDebtOnline;
  // Today's total earnings = total cash + online money received today
  const todayEarnings = cashReceived + onlineReceived;

  // Count repeat customer entries today: when a customer visits/orders again today
  const todayCustKeySet = new Set();
  let todayRepeatVisits = 0;
  for (const e of entriesToday) {
    const k = e.customerId ? String(e.customerId) : (e.customerName || '').trim().toLowerCase();
    if (k && todayCustKeySet.has(k)) {
      todayRepeatVisits += 1;
    } else if (k) {
      todayCustKeySet.add(k);
    }
  }

  // Total customer count increments on every new customer registered and repeat customer visit
  const totalCustomers = Math.max(totalCustCount || 0, entriesToday.length || 0) + todayRepeatVisits;
  const totalExpense = 0;

  return ApiResponse.success(res, 200, {
    todayPisaiKg,
    totalCustomers,
    pendingDebt,
    totalExpense,
    todayEarnings,
    cashReceived,
    onlineReceived,
    growthPercent: 0,
    todayAdded: entriesToday.length,
    todayEntries: entriesToday.length,
  }, 'डैशबोर्ड आंकड़े सफलतापूर्वक लोड हुए');
});

/**
 * Get Real Earnings Breakdown for Today / Weekly / Monthly / Total / Custom Date
 * GET /api/v1/dashboard/earnings
 */
const getEarningsBreakdown = asyncHandler(async (req, res) => {
  const ownerId = req.user?._id;
  const { period = 'today', date } = req.query;

  const { match: matchQuery, dateLabel } = getDateFilter(period, date);

  let periodTitle = 'आज की कुल कमाई';
  if (period === 'weekly' || period === 'week') periodTitle = 'इस हफ्ते की कुल कमाई';
  else if (period === 'monthly' || period === 'month') periodTitle = 'इस महीने की कुल कमाई';
  else if (period === 'total') periodTitle = 'अब तक की कुल कमाई';
  else if (date) periodTitle = `${dateLabel} की कुल कमाई`;

  if (!ownerId) {
    return ApiResponse.success(res, 200, {
      periodTitle,
      totalEarnings: 0,
      totalPisaiKg: 0,
      totalReceived: 0,
      cashReceived: 0,
      onlineReceived: 0,
      totalPending: 0,
      customerCount: 0,
      breakdown: { atta: 0, oil: 0, masala: 0, darra: 0, besan: 0, other: 0 },
      categories: [],
      recentEntries: [],
    }, 'कमाई विवरण');
  }

  matchQuery.ownerId = ownerId;

  let entries = [];
  if (isDbConnected()) {
    try {
      entries = await Entry.find(matchQuery);
    } catch (dbErr) {
      console.warn('MongoDB query warning in dashboard:', dbErr.message);
    }
  }

  let totalEarnings = 0;
  let totalPisaiKg = 0;
  let cashReceived = 0;
  let onlineReceived = 0;
  let pendingDebt = 0;
  const customerSet = new Set();

  const catMap = {
    WHEAT: { id: 'atta', name: 'गेहूं आटा पिसाई', customers: new Set(), weightKg: 0, amount: 0, type: 'atta' },
    DARRA: { id: 'darra', name: 'दर्रा पिसाई', customers: new Set(), weightKg: 0, amount: 0, type: 'darra' },
    OIL: { id: 'oil', name: 'सरसों तेल पिराई', customers: new Set(), weightKg: 0, amount: 0, type: 'oil' },
    MASALA: { id: 'haldi', name: 'हल्दी / मसाला पिसाई', customers: new Set(), weightKg: 0, amount: 0, type: 'haldi' },
    DHANIYA: { id: 'dhaniya', name: 'धनिया पिसाई', customers: new Set(), weightKg: 0, amount: 0, type: 'dhaniya' },
    MATAR_BESAN: { id: 'matar_besan', name: 'मटर बेसन', customers: new Set(), weightKg: 0, amount: 0, type: 'matar_besan' },
    CHANA_BESAN: { id: 'chana_besan', name: 'चना बेसन', customers: new Set(), weightKg: 0, amount: 0, type: 'chana_besan' },
    MAKKA_AATA: { id: 'makka_aata', name: 'मक्का आटा', customers: new Set(), weightKg: 0, amount: 0, type: 'makka_aata' },
    CHAWAL: { id: 'chawal', name: 'चावल पिसाई', customers: new Set(), weightKg: 0, amount: 0, type: 'chawal' },
    OTHER: { id: 'other', name: 'अन्य पिसाई', customers: new Set(), weightKg: 0, amount: 0, type: 'other' },
  };

  // Calculate STRICTLY from real entries in database (No dummy fallback!)
  if (entries.length > 0) {
    for (const e of entries) {
      const amt = Number(e.totalAmount) || 0;
      const paid = Number(e.amountPaid) || 0;
      const pending = Number(e.pendingAmount) !== undefined ? Number(e.pendingAmount) : Math.max(0, amt - paid);
      const wt = Number(e.weightKg) || 0;

      totalEarnings += amt;
      totalPisaiKg += wt;
      pendingDebt += pending;

      if ((e.paymentMethod || 'CASH') === 'UPI') {
        onlineReceived += paid;
      } else {
        cashReceived += paid;
      }

      const custKey = e.customerId ? String(e.customerId) : e.customerName;
      if (custKey) customerSet.add(custKey);

      const rawType = (e.itemType || '').toString().toUpperCase();
      const label = ((e.itemType || '') + ' ' + (e.itemLabel || '') + ' ' + (e.notes || '') + ' ' + (e.cropType || '')).toLowerCase();
      let targetCat = catMap[rawType];
      if (!targetCat) {
        if (label.includes('धनिया') || label.includes('dhaniya')) targetCat = catMap.DHANIYA;
        else if (label.includes('मटर') || label.includes('matar')) targetCat = catMap.MATAR_BESAN;
        else if (label.includes('चना') || label.includes('chana') || label.includes('बेसन') || label.includes('besan')) targetCat = catMap.CHANA_BESAN;
        else if (label.includes('मक्का') || label.includes('makka')) targetCat = catMap.MAKKA_AATA;
        else if (label.includes('चावल') || label.includes('chawal')) targetCat = catMap.CHAWAL;
        else if (label.includes('दर्रा') || label.includes('दर्दा') || label.includes('दलिया') || label.includes('darra')) targetCat = catMap.DARRA;
        else if (label.includes('तेल') || label.includes('सरसों') || label.includes('mustard') || label.includes('oil')) targetCat = catMap.OIL;
        else if (label.includes('हल्दी') || label.includes('मिर्च') || label.includes('मसाला') || label.includes('masala')) targetCat = catMap.MASALA;
        else if (label.includes('गेहूं') || label.includes('आटा') || label.includes('wheat') || label.includes('atta')) targetCat = catMap.WHEAT;
        else targetCat = catMap.OTHER;
      }
      targetCat.amount += amt;
      targetCat.weightKg += wt;
      if (custKey) targetCat.customers.add(custKey);
    }
  }

  // Map of customerId -> total entry amount paid in this period to prevent double counting
  const customerEntryPaidInPeriod = {};
  for (const e of entries) {
    const cId = e.customerId ? String(e.customerId) : (e.customerName || '').trim().toLowerCase();
    if (cId) {
      customerEntryPaidInPeriod[cId] = (customerEntryPaidInPeriod[cId] || 0) + (Number(e.amountPaid) || 0);
    }
  }

  // Also include debt settlement payments received in this period for PRIOR entries or old debt
  if (isDbConnected()) {
    try {
      const ledgerDateQuery = matchQuery.createdAt || {};
      const customersWithPayments = await Customer.find({
        ...(ownerId ? { ownerId } : {}),
        'ledgerHistory.type': 'PAYMENT',
        ...(matchQuery.createdAt ? { 'ledgerHistory.date': matchQuery.createdAt } : {}),
      });

      for (const cust of customersWithPayments) {
        const cId = String(cust._id);
        const cName = (cust.name || '').trim().toLowerCase();
        const entryPaid = (customerEntryPaidInPeriod[cId] || 0) || (customerEntryPaidInPeriod[cName] || 0);

        let custLedgerCash = 0;
        let custLedgerOnline = 0;
        for (const l of cust.ledgerHistory || []) {
          if (l.type === 'PAYMENT' && l.date) {
            const lDate = new Date(l.date);
            let inPeriod = true;
            if (ledgerDateQuery.$gte && lDate < new Date(ledgerDateQuery.$gte)) inPeriod = false;
            if (ledgerDateQuery.$lte && lDate > new Date(ledgerDateQuery.$lte)) inPeriod = false;
            if (inPeriod) {
              const amt = Number(l.paidAmount) || 0;
              if (l.paymentMethod === 'UPI') {
                custLedgerOnline += amt;
              } else {
                custLedgerCash += amt;
              }
            }
          }
        }
        const totalCustLedger = custLedgerCash + custLedgerOnline;
        const excess = Math.max(0, totalCustLedger - entryPaid);
        if (excess > 0) {
          const cashRatio = totalCustLedger > 0 ? (custLedgerCash / totalCustLedger) : 1;
          const addCash = Math.round(excess * cashRatio * 100) / 100;
          const addOnline = Math.round(excess * (1 - cashRatio) * 100) / 100;
          cashReceived += addCash;
          onlineReceived += addOnline;
          totalEarnings += excess;
        }
      }
    } catch (err) {
      console.warn('Earnings debt aggregation warning:', err.message);
    }
  }

  const uniqueCustomers = customerSet.size;

  const services = Object.values(catMap).map((cat) => ({
    id: cat.id,
    name: cat.name,
    customers: `${cat.customers.size} ग्राहक`,
    weightKg: `${cat.weightKg % 1 === 0 ? cat.weightKg : cat.weightKg.toFixed(1)} KG`,
    amount: `₹${cat.amount.toLocaleString('en-IN')}`,
    type: cat.type,
    rawWeight: cat.weightKg,
    custCount: cat.customers.size,
  })).sort((a, b) => {
    const aActive = (a.rawWeight > 0 || a.custCount > 0);
    const bActive = (b.rawWeight > 0 || b.custCount > 0);
    if (aActive && !bActive) return -1;
    if (!aActive && bActive) return 1;
    return (b.rawWeight || 0) - (a.rawWeight || 0);
  });

  return ApiResponse.success(res, 200, {
    period,
    periodTitle,
    dateLabel,
    totalEarning: `₹${totalEarnings.toLocaleString('en-IN')}`,
    totalEarningRaw: totalEarnings,
    stats: {
      customers: `${uniqueCustomers}`,
      pisaiKg: `${totalPisaiKg.toLocaleString('en-IN')} KG`,
      cash: `₹${cashReceived.toLocaleString('en-IN')}`,
      cashReceived: `₹${cashReceived.toLocaleString('en-IN')}`,
      online: `₹${onlineReceived.toLocaleString('en-IN')}`,
      onlineReceived: `₹${onlineReceived.toLocaleString('en-IN')}`,
    },
    payment: {
      pending: `₹${pendingDebt.toLocaleString('en-IN')}`,
      total: `₹${totalEarnings.toLocaleString('en-IN')}`,
    },
    paymentSummary: {
      pending: `₹${pendingDebt.toLocaleString('en-IN')}`,
      total: `₹${totalEarnings.toLocaleString('en-IN')}`,
    },
    services,
  }, 'पिसाई अनुसार रियल कमाई लोड हुई');
});

/**
 * Get Real Milling Breakdown for Selected Period / Date
 * GET /api/v1/dashboard/milling
 */
const getMillingBreakdown = asyncHandler(async (req, res) => {
  const ownerId = req.user?._id;
  const { period = 'today', date } = req.query;

  const { match, dateLabel } = getDateFilter(period, date);

  let periodTitle = 'आज की कुल पिसाई';
  if (period === 'weekly' || period === 'week') periodTitle = 'इस हफ्ते की कुल पिसाई';
  else if (period === 'monthly' || period === 'month') periodTitle = 'इस महीने की कुल पिसाई';
  else if (period === 'total') periodTitle = 'अब तक की कुल पिसाई';
  else if (date) periodTitle = `${dateLabel} की कुल पिसाई`;

  if (!ownerId) {
    return ApiResponse.success(res, 200, {
      periodTitle,
      totalWeightKg: 0,
      totalEarnings: 0,
      totalReceived: 0,
      customerCount: 0,
      breakdown: {},
      categories: [],
      entries: [],
    }, 'पिसाई विवरण');
  }

  match.ownerId = ownerId;

  let entries = [];
  if (isDbConnected()) {
    try {
      entries = await Entry.find(match).sort({ createdAt: -1 });
    } catch (e) {
      console.warn('Milling query error:', e.message);
    }
  }

  let totalWeightKg = 0;
  let totalEarnings = 0;
  let totalReceived = 0;
  const custSet = new Set();

  const catMap = {
    WHEAT: { id: 'atta', name: 'गेहूं आटा पिसाई', customers: new Set(), weightKg: 0, amount: 0 },
    DARRA: { id: 'darra', name: 'दर्रा पिसाई', customers: new Set(), weightKg: 0, amount: 0 },
    OIL: { id: 'oil', name: 'सरसों तेल पिराई', customers: new Set(), weightKg: 0, amount: 0 },
    MASALA: { id: 'haldi', name: 'हल्दी / मसाला पिसाई', customers: new Set(), weightKg: 0, amount: 0 },
    DHANIYA: { id: 'dhaniya', name: 'धनिया पिसाई', customers: new Set(), weightKg: 0, amount: 0 },
    MATAR_BESAN: { id: 'matar_besan', name: 'मटर बेसन', customers: new Set(), weightKg: 0, amount: 0 },
    CHANA_BESAN: { id: 'chana_besan', name: 'चना बेसन', customers: new Set(), weightKg: 0, amount: 0 },
    MAKKA_AATA: { id: 'makka_aata', name: 'मक्का आटा', customers: new Set(), weightKg: 0, amount: 0 },
    CHAWAL: { id: 'chawal', name: 'चावल पिसाई', customers: new Set(), weightKg: 0, amount: 0 },
    OTHER: { id: 'other', name: 'अन्य पिसाई', customers: new Set(), weightKg: 0, amount: 0 },
  };

  if (entries.length > 0) {
    for (const e of entries) {
      const wt = Number(e.weightKg) || 0;
      const amt = Number(e.totalAmount) || 0;
      const paid = Number(e.amountPaid) || 0;

      totalWeightKg += wt;
      totalEarnings += amt;
      totalReceived += paid;

      const cName = e.customerId ? String(e.customerId) : e.customerName;
      if (cName) custSet.add(cName);

      const rawType = (e.itemType || '').toUpperCase();
      const label = (e.itemLabel || '').toLowerCase();
      let target = catMap[rawType];
      if (!target) {
        if (label.includes('धनिया') || label.includes('dhaniya')) target = catMap.DHANIYA;
        else if (label.includes('मटर') || label.includes('matar')) target = catMap.MATAR_BESAN;
        else if (label.includes('चना') || label.includes('chana') || label.includes('बेसन') || label.includes('besan')) target = catMap.CHANA_BESAN;
        else if (label.includes('मक्का') || label.includes('makka')) target = catMap.MAKKA_AATA;
        else if (label.includes('चावल') || label.includes('chawal')) target = catMap.CHAWAL;
        else if (label.includes('दर्रा') || label.includes('दलिया') || label.includes('darra')) target = catMap.DARRA;
        else if (label.includes('तेल') || label.includes('सरसों') || label.includes('mustard') || label.includes('oil')) target = catMap.OIL;
        else if (label.includes('हल्दी') || label.includes('मिर्च') || label.includes('मसाला') || label.includes('masala')) target = catMap.MASALA;
        else if (label.includes('गेहूं') || label.includes('आटा') || label.includes('wheat') || label.includes('atta')) target = catMap.WHEAT;
        else target = catMap.OTHER;
      }
      target.weightKg += wt;
      target.amount += amt;
      if (cName) target.customers.add(cName);
    }
  }

  // Also include debt settlement payments received in this period from customers
  if (isDbConnected()) {
    try {
      const ledgerMatch = { 'ledgerHistory.type': 'PAYMENT' };
      if (match.createdAt) {
        ledgerMatch['ledgerHistory.date'] = match.createdAt;
      }
      const debtAgg = await Customer.aggregate([
        { $match: { ownerId } },
        { $unwind: '$ledgerHistory' },
        { $match: ledgerMatch },
        {
          $group: {
            _id: null,
            total: { $sum: '$ledgerHistory.paidAmount' },
          },
        },
      ]);
      if (debtAgg.length > 0) {
        const debtPaid = Number(debtAgg[0].total) || 0;
        totalReceived += debtPaid;
      }
    } catch (e) {
      console.warn('Milling debt aggregation error:', e.message);
    }
  }

  const effectiveCustCount = Math.max(entries.length, custSet.size);

  const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;
  const formatMoney = (val) => {
    const n = roundMoney(val);
    return Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toFixed(2);
  };
  const roundWeight = (val) => Math.round((Number(val) || 0) * 10) / 10;

  totalWeightKg = roundWeight(totalWeightKg);
  totalEarnings = roundMoney(totalEarnings);
  totalReceived = roundMoney(totalReceived);

  const details = Object.values(catMap).map((cat) => ({
    id: cat.id,
    name: cat.name,
    customers: `${cat.customers.size} ग्राहक`,
    weight: `${roundWeight(cat.weightKg)} KG`,
    amount: `₹${formatMoney(cat.amount)}`,
    rawWeight: roundWeight(cat.weightKg),
    rawAmount: roundMoney(cat.amount),
    custCount: cat.customers.size,
  })).sort((a, b) => {
    const aActive = (a.rawWeight > 0 || a.custCount > 0 || a.rawAmount > 0);
    const bActive = (b.rawWeight > 0 || b.custCount > 0 || b.rawAmount > 0);
    if (aActive && !bActive) return -1;
    if (!aActive && bActive) return 1;
    return (b.rawWeight || 0) - (a.rawWeight || 0);
  });

  return ApiResponse.success(res, 200, {
    period,
    dateStr: dateLabel,
    totalPisai: `${totalWeightKg} KG`,
    totalWeightKg,
    totalCustomers: `${effectiveCustCount}`,
    totalEarnings: `₹${formatMoney(totalEarnings)}`,
    totalReceived: `₹${formatMoney(totalReceived)}`,
    details,
  }, 'पिसाई का रियल हिसाब लोड हुआ');
});

/**
 * Get Real Pending Dues / बाकी हिसाब Breakdown
 * GET /api/v1/dashboard/pending
 */
const getPendingBreakdown = asyncHandler(async (req, res) => {
  const ownerId = req.user?._id;
  if (!ownerId) {
    return ApiResponse.success(res, 200, {
      totalPendingAmount: 0,
      totalDebtorsCount: 0,
      todayPendingAmount: 0,
      todayDebtorsCount: 0,
      debtorsList: [],
    }, 'बकाया हिसाब विवरण');
  }

  const matchQuery = { ownerId };
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  let pendingEntries = [];
  let allPendingCustomers = [];

  if (isDbConnected()) {
    try {
      [pendingEntries, allPendingCustomers] = await Promise.all([
        Entry.find({
          ...matchQuery,
          $or: [
            { paymentStatus: { $in: ['UNPAID', 'PARTIAL'] } },
            { pendingAmount: { $gt: 0 } },
          ],
        }).sort({ createdAt: -1 }),
        Customer.find({
          ...matchQuery,
          pendingBalance: { $gt: 0 },
        }),
      ]);
    } catch (e) {
      console.warn('Pending breakdown query error:', e.message);
    }
  }

  // Calculate overall totals from unique customers
  let totalPendingAmount = 0;
  const pendingCustomerIds = new Set();
  const debtorsList = [];

  for (const c of allPendingCustomers) {
    const bal = Number(c.pendingBalance) || 0;
    if (bal > 0) {
      totalPendingAmount += bal;
      pendingCustomerIds.add(String(c._id));

      // Find customer's latest entry for preview details
      const latestEntry = pendingEntries.find((e) => String(e.customerId) === String(c._id));
      const entryDate = latestEntry ? new Date(latestEntry.createdAt) : new Date(c.lastVisitDate || Date.now());
      const isToday = entryDate >= startOfDay;
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      const isWeek = entryDate >= weekAgo;

      let periodKey = 'month';
      let dateLabel = entryDate.toLocaleDateString('hi-IN', { day: 'numeric', month: 'short' });
      if (isToday) {
        periodKey = 'today';
        dateLabel = 'आज';
      } else if (isWeek) {
        periodKey = 'week';
      }

      debtorsList.push({
        id: String(c._id),
        customerId: String(c._id),
        name: c.name,
        village: c.village,
        phone: c.phone || '',
        category: latestEntry ? latestEntry.itemLabel : (c.lastMilledItem || 'गेहूं पिसाई'),
        weight: latestEntry ? `${latestEntry.weightKg} KG` : `${c.totalWeightMilledKg || 0} KG`,
        weightKg: latestEntry ? latestEntry.weightKg : (c.totalWeightMilledKg || 0),
        totalWeightMilledKg: c.totalWeightMilledKg || 0,
        dateLabel,
        periodKey,
        totalBill: Number(c.totalBilledAmount) || bal,
        paid: Number(c.totalPaidAmount) || 0,
        pending: bal,
        totalOrdersCount: c.totalOrdersCount || 1,
      });
    }
  }

  // Calculate today's pending
  let todayPendingAmount = 0;
  const todayPendingCustIds = new Set();
  const todayEntries = pendingEntries.filter((e) => new Date(e.createdAt) >= startOfDay);
  for (const e of todayEntries) {
    const pAmt = Number(e.pendingAmount) !== undefined && Number(e.pendingAmount) > 0
      ? Number(e.pendingAmount)
      : Math.max(0, (Number(e.totalAmount) || 0) - (Number(e.amountPaid) || 0));
    todayPendingAmount += pAmt;
    const cId = e.customerId ? String(e.customerId) : e.customerName;
    if (cId) todayPendingCustIds.add(cId);
  }

  return ApiResponse.success(res, 200, {
    totalPendingAmount,
    totalPendingCustomers: pendingCustomerIds.size,
    todayPendingAmount,
    todayPendingCustomers: todayPendingCustIds.size,
    customers: debtorsList,
  }, 'बाकी हिसाब डेटा लोड हुआ');
});

/**
 * Get Real Customer Directory / Breakdown
 * GET /api/v1/dashboard/customers
 */
const getCustomersBreakdown = asyncHandler(async (req, res) => {
  const ownerId = req.user?._id;
  const { period = 'today', date } = req.query;

  const { match, dateLabel } = getDateFilter(period, date);

  if (!ownerId) {
    return ApiResponse.success(res, 200, {
      totalCustomers: 0,
      categories: {
        atta: 0,
        darra: 0,
        dhaniya: 0,
        chana_besan: 0,
        oil: 0,
        haldi: 0,
        matar_besan: 0,
        makka_aata: 0,
        chawal: 0,
      },
      customers: [],
      dateLabel: dateLabel || 'आज',
    }, 'ग्राहक विवरण');
  }

  match.ownerId = ownerId;

  let entries = [];
  let allCustomersCount = 0;

  if (isDbConnected()) {
    try {
      const custMatch = { ownerId };
      const isPickupQuery = req.query.filter === 'pickup' || req.query.type === 'pickup' || period === 'pickup';
      const query = isPickupQuery
        ? { ...custMatch, isDelivered: false }
        : { ...custMatch, ...match };

      [entries, allCustomersCount] = await Promise.all([
        Entry.find(query).sort({ createdAt: -1 }),
        Customer.countDocuments(custMatch),
      ]);
    } catch (e) {
      console.warn('Customer breakdown query error:', e.message);
    }
  }

  // Robust category resolver for all milling types
  const resolveMillingCategory = (itemType = '', itemLabel = '') => {
    const t = String(itemType || '').toUpperCase().trim();
    const l = String(itemLabel || '').toLowerCase().trim();

    if (t === 'DHANIYA' || l.includes('धनिया') || l.includes('dhaniya') || l.includes('coriander')) {
      return { categoryKey: 'dhaniya', categoryName: 'धनिया पिसाई' };
    }
    if (t === 'CHANA_BESAN' || l.includes('चना') || (l.includes('बेसन') && !l.includes('मटर')) || l.includes('chana') || l.includes('besan')) {
      return { categoryKey: 'chana_besan', categoryName: 'चना बेसन' };
    }
    if (t === 'MATAR_BESAN' || l.includes('मटर') || l.includes('matar')) {
      return { categoryKey: 'matar_besan', categoryName: 'मटर बेसन' };
    }
    if (t === 'MAKKA_AATA' || l.includes('मक्का') || l.includes('makka') || l.includes('maize')) {
      return { categoryKey: 'makka_aata', categoryName: 'मक्का आटा' };
    }
    if (t === 'CHAWAL' || l.includes('चावल') || l.includes('धान') || l.includes('chawal') || l.includes('rice')) {
      return { categoryKey: 'chawal', categoryName: 'चावल पिसाई' };
    }
    if (t === 'DARRA' || l.includes('दर्रा') || l.includes('दलिया') || l.includes('दर्दा') || l.includes('darra')) {
      return { categoryKey: 'darra', categoryName: 'दर्रा पिसाई' };
    }
    if (t === 'OIL' || l.includes('तेल') || l.includes('सरसों') || l.includes('oil') || l.includes('mustard')) {
      return { categoryKey: 'oil', categoryName: 'तेल पिराई' };
    }
    if (t === 'MASALA' || l.includes('हल्दी') || l.includes('मिर्च') || l.includes('मसाला') || l.includes('masala') || l.includes('haldi')) {
      return { categoryKey: 'haldi', categoryName: 'हल्दी पिसाई' };
    }
    return { categoryKey: 'atta', categoryName: 'आटा पिसाई' };
  };

  const categoryCounts = {
    atta: 0,
    darra: 0,
    dhaniya: 0,
    chana_besan: 0,
    oil: 0,
    haldi: 0,
    matar_besan: 0,
    makka_aata: 0,
    chawal: 0,
  };

  const customerMap = new Map();

  if (period === 'total') {
    const custMatch = { ownerId };
    let allCustomers = await Customer.find(custMatch).sort({ lastVisitDate: -1, createdAt: -1 });
    for (const c of allCustomers) {
      const { categoryKey, categoryName } = resolveMillingCategory(c.itemType, c.lastMilledItem || c.lastItemMilled);

      categoryCounts[categoryKey] = (categoryCounts[categoryKey] || 0) + 1;
      customerMap.set(String(c._id), {
        id: String(c._id),
        customerId: String(c._id),
        name: c.name,
        village: c.village,
        phone: c.phone || '',
        category: categoryName,
        categoryKey,
        itemType: c.itemType || categoryKey.toUpperCase(),
        itemLabel: c.lastMilledItem || c.lastItemMilled || categoryName,
        lastMilledItem: c.lastMilledItem || c.lastItemMilled || categoryName,
        weight: `${c.totalWeightMilledKg || 0} KG`,
        weightKg: Number(c.totalWeightMilledKg) || Number(c.lastMilledWeight) || 0,
        ratePerKg: (Number(c.lastMilledWeight) > 0 && Number(c.totalBilledAmount) > 0)
          ? Math.round((Number(c.totalBilledAmount) / Number(c.lastMilledWeight)) * 100) / 100
          : 0,
        rate: (Number(c.lastMilledWeight) > 0 && Number(c.totalBilledAmount) > 0)
          ? Math.round((Number(c.totalBilledAmount) / Number(c.lastMilledWeight)) * 100) / 100
          : 0,
        totalAmount: Number(c.totalBilledAmount) || 0,
        amountPaid: Number(c.totalPaidAmount) || 0,
        amount: (c.pendingBalance || 0) > 0 ? 'बाकी' : 'चुकाया',
        isPending: (c.pendingBalance || 0) > 0,
        pendingBalance: c.pendingBalance || 0,
        isDelivered: c.isDelivered || false,
        totalOrdersCount: c.totalOrdersCount || 1,
        createdAt: c.createdAt || c.lastVisitDate,
      });
    }
  } else {
    for (const e of entries) {
      const cleanPhone = (e.phone || '').toString().replace(/\D/g, '');
      const normName = (e.customerName || '').trim().toLowerCase().replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '');
      const normVill = (e.village || '').trim().toLowerCase().replace(/^(ग्राम|गाँव|village)\s*/i, '');
      const cId = cleanPhone.length >= 10
        ? `ph_${cleanPhone.slice(-10)}`
        : (normName ? `cust_${normName}_${normVill || 'default'}` : String(e.customerId || e._id));
      
      const { categoryKey, categoryName } = resolveMillingCategory(e.itemType, e.itemLabel);

      const pAmt = Number(e.pendingAmount) !== undefined && Number(e.pendingAmount) > 0
        ? Number(e.pendingAmount)
        : Math.max(0, (Number(e.totalAmount) || 0) - (Number(e.amountPaid) || 0));

      if (!customerMap.has(cId)) {
        categoryCounts[categoryKey] = (categoryCounts[categoryKey] || 0) + 1;
        const arrivalTime = e.time || (e.createdAt ? new Date(e.createdAt).toLocaleTimeString('hi-IN', { hour: '2-digit', minute: '2-digit' }) : '');
        customerMap.set(cId, {
          id: String(e.customerId || e._id),
          customerId: String(e.customerId || e._id),
          name: e.customerName || 'अज्ञात',
          village: e.village || 'ग्राम',
          phone: e.phone || '',
          category: categoryName,
          categoryKey,
          itemType: e.itemType || 'WHEAT',
          itemLabel: e.itemLabel || categoryName,
          lastMilledItem: e.itemLabel || categoryName,
          totalWeightKg: Number(e.weightKg) || 0,
          weightKg: Number(e.weightKg) || 0,
          weight: `${e.weightKg || 0} KG`,
          ratePerKg: Number(e.ratePerKg) || 0,
          rate: Number(e.ratePerKg) || 0,
          totalAmount: Number(e.totalAmount) || 0,
          amountPaid: Number(e.amountPaid) || 0,
          amount: pAmt > 0 ? 'बाकी' : 'चुकाया',
          isPending: pAmt > 0,
          pendingBalance: pAmt,
          isDelivered: e.isDelivered || false,
          totalOrdersCount: 1,
          createdAt: e.createdAt,
          firstCreatedAt: e.createdAt,
          timeStr: arrivalTime,
          time: e.time || arrivalTime,
          orderIndex: e.createdAt ? new Date(e.createdAt).getTime() : 0,
        });
      } else {
        const item = customerMap.get(cId);
        item.totalWeightKg += Number(e.weightKg) || 0;
        item.weightKg = item.totalWeightKg;
        item.weight = `${item.totalWeightKg} KG`;
        item.totalOrdersCount += 1;
        item.pendingBalance += pAmt;
        item.totalAmount = (item.totalAmount || 0) + (Number(e.totalAmount) || 0);
        item.amountPaid = (item.amountPaid || 0) + (Number(e.amountPaid) || 0);
        if (item.totalWeightKg > 0 && item.totalAmount > 0) {
          item.ratePerKg = Math.round((item.totalAmount / item.totalWeightKg) * 100) / 100;
          item.rate = item.ratePerKg;
        }
        if (item.pendingBalance > 0) {
          item.amount = 'बाकी';
          item.isPending = true;
        }
        if (e.createdAt) {
          if (!item.firstCreatedAt || new Date(e.createdAt) < new Date(item.firstCreatedAt)) {
            item.firstCreatedAt = e.createdAt;
          }
        }
      }
    }
  }

  const uniqueCustomerList = Array.from(customerMap.values());

  return ApiResponse.success(res, 200, {
    totalCustomers: period === 'total' ? (allCustomersCount || uniqueCustomerList.length) : uniqueCustomerList.length,
    activePeriodCustomers: uniqueCustomerList.length,
    dateStr: dateLabel,
    categories: categoryCounts,
    customers: uniqueCustomerList,
  }, 'ग्राहक लिस्ट रियल डेटा लोड हुआ');
});

/**
 * Get Delivery History Breakdown
 * GET /api/v1/dashboard/deliveries
 */
const getDeliveryHistory = asyncHandler(async (req, res) => {
  const ownerId = req.user?._id;
  const { period = 'today', date } = req.query;

  const { match, dateLabel } = getDateFilter(period, date);

  if (!ownerId) {
    return ApiResponse.success(res, 200, {
      totalDeliveries: 0,
      totalWeightKg: 0,
      totalAmountPaid: 0,
      periodTitle: dateLabel || 'आज',
      deliveries: [],
    }, 'डिलीवरी विवरण');
  }

  const custMatch = { ownerId };

  // For delivery history, query delivered entries
  const deliveryQuery = {
    ...custMatch,
    $or: [{ isDelivered: true }, { millingStatus: 'DELIVERED' }],
  };

  // If period date match:
  if (match.createdAt) {
    deliveryQuery.$and = [
      {
        $or: [
          { handoverDate: match.createdAt },
          { createdAt: match.createdAt },
        ],
      },
    ];
  }

  let entries = [];
  if (isDbConnected()) {
    try {
      entries = await Entry.find(deliveryQuery).sort({ handoverDate: -1, createdAt: -1 });
    } catch (e) {
      console.warn('Delivery history query error:', e.message);
    }
  }

  // Format delivery records
  const deliveryList = entries.map((e) => {
    const deliveryDate = new Date(e.handoverDate || e.updatedAt || e.createdAt);
    const timeFormatted = deliveryDate.toLocaleTimeString('hi-IN', { hour: '2-digit', minute: '2-digit' });
    const now = new Date();
    const isToday = deliveryDate.toDateString() === now.toDateString();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const isYesterday = deliveryDate.toDateString() === yesterday.toDateString();

    let timePrefix = deliveryDate.toLocaleDateString('hi-IN', { day: 'numeric', month: 'short' });
    if (isToday) timePrefix = 'आज';
    else if (isYesterday) timePrefix = 'कल';

    const timeStr = `${timePrefix}, ${timeFormatted}`;
    const pAmt = Number(e.pendingAmount) !== undefined && Number(e.pendingAmount) > 0
      ? Number(e.pendingAmount)
      : Math.max(0, (Number(e.totalAmount) || 0) - (Number(e.amountPaid) || 0));

    let cleanCustName = (e.customerName || '').trim();
    if (!cleanCustName || cleanCustName.startsWith('cust_') || cleanCustName.startsWith('id_') || /^\d+$/.test(cleanCustName)) {
      cleanCustName = 'किसान ग्राहक';
    }

    return {
      id: String(e._id),
      customerId: e.customerId ? String(e.customerId) : String(e._id),
      customerName: cleanCustName,
      village: e.village || 'ग्राम',
      phone: e.phone || '',
      itemLabel: e.itemLabel || 'गेहूं पिसाई',
      itemType: e.itemType || 'WHEAT',
      weightKg: Number(e.weightKg) || 0,
      ratePerKg: Number(e.ratePerKg) || 0,
      totalAmount: Number(e.totalAmount) || 0,
      amountPaid: Number(e.amountPaid) || 0,
      pendingAmount: pAmt,
      isPaid: pAmt === 0,
      status: 'ले जा चुके',
      deliveryTimeStr: timeStr,
      date: deliveryDate.toISOString(),
      handoverDate: e.handoverDate ? e.handoverDate.toISOString() : deliveryDate.toISOString(),
      createdAt: e.createdAt ? e.createdAt.toISOString() : deliveryDate.toISOString(),
      deliveryTimestamp: deliveryDate.getTime(),
      tokenNumber: e.tokenNumber || '1',
    };
  });

  return ApiResponse.success(res, 200, {
    totalDeliveries: deliveryList.length,
    dateStr: dateLabel,
    period,
    deliveries: deliveryList,
  }, 'डिलीवरी हिस्ट्री लोड हुई');
});

module.exports = {
  getDashboardStats,
  getEarningsBreakdown,
  getMillingBreakdown,
  getPendingBreakdown,
  getCustomersBreakdown,
  getDeliveryHistory,
};
