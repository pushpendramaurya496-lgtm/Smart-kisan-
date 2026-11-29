import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, resilientApiFetch } from './apiConfig';
import { StorageService } from './storageService';

const getAuthHeaders = async () => {
  const token = await AsyncStorage.getItem('@chakki_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

export const CustomerApiService = {
  /**
   * 1. Get Customer Dashboard (पुराना इतिहास, कितना बाकी है, वजन व बिल)
   */
  async getCustomerDashboard(customerId, customerFallback = null) {
    try {
      const headers = await getAuthHeaders();
      const response = await resilientApiFetch(`/customers/${customerId}/dashboard`, {
        method: 'GET',
        headers,
      }, 3500);

      const json = await response.json();
      if (response.ok && json.data) {
        const bCust = json.data.customer;
        const isPlaceholder = !bCust || !bCust.name || bCust.name.startsWith('cust_') || bCust.name.startsWith('entry_') || bCust.name === customerId;
        if (!isPlaceholder && json.data.history && json.data.history.length > 0) {
          return json.data;
        }
      }
    } catch (err) {
      console.warn('[CustomerApiService] Using resilient local dashboard calculation:', err.message);
    }

    // Local fallback calculation strictly from real saved customer records
    const customers = await StorageService.getCustomers();
    const targetIdStr = String(customerId || customerFallback?.id || customerFallback?.customerId || '').toLowerCase();
    const targetNameStr = String(customerFallback?.name || customerFallback?.customerName || '').trim().toLowerCase();

    let found = customers.find((c) => {
      const cId = String(c.id || c._id || c.customerId || '').toLowerCase();
      const cName = String(c.name || c.customerName || '').trim().toLowerCase();
      return (targetIdStr && cId === targetIdStr) || (targetNameStr && cName && cName === targetNameStr);
    });

    if (!found && customerFallback) {
      found = customerFallback;
    } else if (found && customerFallback) {
      found = {
        ...customerFallback,
        ...found,
        name: (!found.name || found.name.startsWith('cust_')) ? customerFallback.name : found.name,
        village: found.village || customerFallback.village || '',
        phone: found.phone || customerFallback.phone || '',
        history: (found.history && found.history.length > 0) ? found.history : (customerFallback.history || []),
      };
    }

    const pending = Math.round((Number(found?.pendingBalance !== undefined ? found?.pendingBalance : found?.pending) || 0) * 100) / 100;

    const history = (found?.history || []).map((h, i) => {
      const isSettled = pending <= 0 || h.status === 'चुकाया' || h.paymentStatus === 'PAID' || h.paymentStatus === 'चुकाया';
      const hTotal = Math.round((Number(h.total || h.totalAmount) || 0) * 100) / 100;
      const hPending = isSettled ? 0 : Math.round((Number(h.pending || h.pendingAmount) || 0) * 100) / 100;
      const hPaid = isSettled ? (hTotal || Math.round((Number(h.amountPaid) || 0) * 100) / 100) : Math.round((Number(h.amountPaid) || 0) * 100) / 100;
      return {
        id: h.id || `h_${i}`,
        date: h.date || '',
        tokenNumber: h.tokenNumber || `#${i + 1}`,
        itemLabel: h.item || h.itemLabel || 'पिसाई',
        weightKg: Math.round((Number(h.weight || h.weightKg) || 0) * 100) / 100,
        ratePerKg: Number(h.rate || h.ratePerKg) || 0,
        totalAmount: hTotal,
        amountPaid: hPaid,
        pendingAmount: hPending,
        paymentStatus: hPending > 0 ? 'बाकी' : 'चुकाया',
        status: hPending > 0 ? 'बाकी' : 'चुकाया',
        isDelivered: h.isDelivered !== undefined ? h.isDelivered : true,
      };
    });

    let totalWeight = Math.round(history.reduce((sum, h) => sum + (Number(h.weightKg) || 0), 0) * 100) / 100;
    let totalBilled = Math.round(history.reduce((sum, h) => sum + (Number(h.totalAmount) || 0), 0) * 100) / 100;
    let totalPaid = Math.round(history.reduce((sum, h) => sum + (Number(h.amountPaid) || 0), 0) * 100) / 100;
    let totalOrdersCount = history.length;

    // Resilient fallback when customer has newly arrived or history array wasn't populated yet
    if (totalOrdersCount === 0 || totalBilled === 0) {
      const fallbackWt = Number(found?.totalWeightMilledKg || found?.weightKg || parseFloat(found?.weight) || 0);
      const fallbackPending = Number(found?.pendingBalance !== undefined ? found?.pendingBalance : found?.pending || 0);
      const fallbackPaid = Number(found?.paidAmount || found?.paid || found?.totalPaid || 0);
      const fallbackBill = Number(found?.totalBilled || found?.totalBill || found?.totalAmount || (fallbackPending + fallbackPaid));

      if (fallbackWt > 0 || fallbackBill > 0 || fallbackPending > 0) {
        totalWeight = fallbackWt;
        totalBilled = fallbackBill || fallbackPending;
        totalPaid = fallbackPaid;
        totalOrdersCount = Math.max(1, Number(found?.totalOrdersCount) || 1);

        if (history.length === 0) {
          history.push({
            id: `h_auto_1`,
            date: found?.date || 'आज',
            tokenNumber: '#1',
            itemLabel: found?.category || found?.lastItemMilled || 'गेहूं (पिसाई)',
            weightKg: totalWeight,
            ratePerKg: totalWeight > 0 ? Math.round((totalBilled / totalWeight) * 10) / 10 : 4,
            totalAmount: totalBilled,
            amountPaid: totalPaid,
            pendingAmount: fallbackPending,
            paymentStatus: fallbackPending > 0 ? 'बाकी' : 'चुकाया',
            isDelivered: true,
          });
        }
      }
    }

    return {
      customer: {
        id: found?.id || customerId,
        name: found?.name || found?.customerName || '',
        village: found?.village || '',
        phone: found?.phone || '',
        pendingBalance: pending,
        totalOrdersCount,
        totalWeightMilledKg: totalWeight,
        totalBilled,
        totalPaid,
      },
      financialSummary: {
        pendingBalance: pending,
        totalBilled,
        totalPaid,
        totalWeightMilledKg: totalWeight,
        totalOrdersCount,
      },
      history,
    };
  },

  /**
   * 2. Voice Search API (बोलकर ग्राहक खोजें)
   */
  async voiceSearch(spokenText) {
    try {
      const headers = await getAuthHeaders();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(`${API_BASE_URL}/customers/voice-search`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ spokenText }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const json = await response.json();
      if (response.ok && json.data) {
        return json.data;
      }
    } catch (e) {}

    // Resilient fallback voice parser
    const clean = spokenText.replace(/(का खाता|खाता|दिखाओ|की हिस्ट्री|कितना बाकी|गाँव|गांव|का|की|के)/gi, '').trim();
    const customers = await StorageService.getCustomers();
    const matches = customers.filter(
      (c) =>
        c.name.toLowerCase().includes(clean.toLowerCase()) ||
        (c.village && c.village.toLowerCase().includes(clean.toLowerCase()))
    );

    return {
      recognizedQuery: clean,
      totalFound: matches.length,
      customers: matches,
    };
  },

  /**
   * 3. Search / Match Existing Customers by Query & Village
   */
  async searchCustomers(query = '', village = '') {
    try {
      const headers = await getAuthHeaders();
      let url = `${API_BASE_URL}/customers?query=${encodeURIComponent(query)}`;
      if (village) url += `&village=${encodeURIComponent(village)}`;
      const response = await fetch(url, { headers });
      const json = await response.json();
      if (response.ok && json.data) {
        return json.data;
      }
    } catch (e) {}

    // Local fallback matching
    const customers = await StorageService.getCustomers();
    const cleanQ = query.trim().toLowerCase();
    const cleanV = village.trim().toLowerCase();
    return customers.filter((c) => {
      const matchName = cleanQ ? (c.name || '').toLowerCase().includes(cleanQ) : true;
      const matchVillage = cleanV ? (c.village || '').toLowerCase().includes(cleanV) : true;
      return matchName && matchVillage;
    });
  },

  /**
   * 4. Settle Debt / Pay Arrears
   */
  async recordDebtPayment(customerId, { amountPaid, paymentMethod = 'CASH', notes = '' }) {
    try {
      const headers = await getAuthHeaders();
      const response = await resilientApiFetch(`/customers/${customerId}/pay-debt`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ amountPaid, paymentMethod, notes }),
      }, 3500);

      const json = await response.json();
      if (response.ok && json.data) {
        return json.data;
      }
    } catch (e) {
      console.warn('[CustomerApiService] recordDebtPayment network warn:', e.message);
    }

    // Resilient local update
    const customers = await StorageService.getCustomers();
    let remainingBalance = 0;
    const updated = customers.map((c) => {
      if (c.id === customerId || c.name === customerId) {
        remainingBalance = Math.max(0, (Number(c.pendingBalance) || 0) - parseFloat(amountPaid));
        return {
          ...c,
          pendingBalance: remainingBalance,
        };
      }
      return c;
    });
    await StorageService.saveCustomers(updated);

    return {
      success: true,
      message: `₹${amountPaid} सफलतापूर्वक जमा किए गए`,
      pendingBalance: remainingBalance,
    };
  },
};

