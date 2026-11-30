import AsyncStorage from '@react-native-async-storage/async-storage';

let currentActiveUser = '';

const BASE_KEYS = {
  CUSTOMERS: '@chakki_user_customers',
  ORDERS: '@chakki_user_orders',
  RATES: '@chakki_user_rates',
  DAILY_STATS: '@chakki_user_stats',
  DELIVERED_IDS: '@chakki_user_del_ids',
  DELIVERED_RECORDS: '@chakki_user_del_records',
};

const getUserScopedKey = (baseKey) => {
  const userTag = currentActiveUser || 'guest';
  return `${baseKey}_${userTag}`;
};

export const StorageService = {
  /**
   * Set active logged-in user phone/id for strict data isolation
   */
  setActiveUser(phoneOrId) {
    if (phoneOrId) {
      currentActiveUser = String(phoneOrId).trim().replace(/\D/g, '') || String(phoneOrId).trim();
    } else {
      currentActiveUser = '';
    }
  },

  getActiveUser() {
    return currentActiveUser;
  },

  /**
   * Clean up all legacy global unpartitioned storage keys so they never leak into any profile
   */
  async cleanLegacyData() {
    try {
      await AsyncStorage.multiRemove([
        '@chakki_customers_v5',
        '@chakki_customers_v4',
        '@chakki_daily_stats',
        '@chakki_delivered_ids_v2',
        '@chakki_delivered_records_v1',
        '@chakki_persisted_stats',
      ]);
    } catch (e) {}
  },

  /**
   * Get all real customers stored locally for the current user
   */
  async getCustomers() {
    try {
      const key = getUserScopedKey(BASE_KEYS.CUSTOMERS);
      const data = await AsyncStorage.getItem(key);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) {
          const realCustomers = parsed.filter(
            (c) => c && (!c.id?.startsWith('c') || c.id?.startsWith('cust_') || c._id)
          );
          return realCustomers;
        }
      }
      return [];
    } catch {
      return [];
    }
  },

  /**
   * Persist real customers for the current user
   */
  async saveCustomers(customers) {
    try {
      const key = getUserScopedKey(BASE_KEYS.CUSTOMERS);
      await AsyncStorage.setItem(key, JSON.stringify(customers || []));
    } catch (err) {
      console.warn('Storage Error:', err);
    }
  },

  /**
   * Clear all customers for the current user
   */
  async clearAllCustomers() {
    try {
      const key = getUserScopedKey(BASE_KEYS.CUSTOMERS);
      await AsyncStorage.setItem(key, JSON.stringify([]));
    } catch (e) {}
  },

  /**
   * Default stats (real zeroes when empty)
   */
  async getDailyStats() {
    return {
      todayEarnings: 0,
      todayPisaiKg: 0,
      totalCustomers: 0,
      todayEntries: 0,
      pendingDebt: 0,
      totalExpense: 0,
      growthPercent: 0,
      todayAdded: 0,
    };
  },

  /**
   * Get all delivered order / customer keys for the current user
   */
  async getDeliveredIds() {
    try {
      const key = getUserScopedKey(BASE_KEYS.DELIVERED_IDS);
      const data = await AsyncStorage.getItem(key);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  /**
   * Unmark a customer or order so they appear back in pickup screen
   */
  async unmarkDelivered(...keys) {
    try {
      const flat = keys.filter(Boolean).map((k) => String(k).trim().toLowerCase());
      if (flat.length === 0) return;
      const key = getUserScopedKey(BASE_KEYS.DELIVERED_IDS);
      const ids = await this.getDeliveredIds();
      const removeSet = new Set(flat);
      const updated = ids.filter((id) => !removeSet.has(String(id).trim().toLowerCase()));
      await AsyncStorage.setItem(key, JSON.stringify(updated));
    } catch (err) {
      console.warn('Storage unmarkDelivered error:', err);
    }
  },

  /**
   * Mark customer or order delivered for the current user
   */
  async markDelivered(idOrKey, record = null) {
    try {
      if (!idOrKey) return;
      const idKey = getUserScopedKey(BASE_KEYS.DELIVERED_IDS);
      const ids = await this.getDeliveredIds();
      const sKey = String(idOrKey);
      if (!ids.includes(sKey)) ids.push(sKey);
      await AsyncStorage.setItem(idKey, JSON.stringify(ids));

      if (record) {
        const recordKey = getUserScopedKey(BASE_KEYS.DELIVERED_RECORDS);
        const records = await this.getDeliveredRecords();
        const nowMs = Date.now();
        const fullRecord = {
          ...record,
          deliveryTimestamp: record.deliveryTimestamp || nowMs,
          deliveredAt: record.deliveredAt || new Date(nowMs).toISOString(),
          handoverDate: record.handoverDate || new Date(nowMs).toISOString(),
        };
        const filtered = records.filter(
          (r) =>
            String(r.id || r.customerId) !== sKey &&
            (!record.customerName || String(r.customerName || '').trim().toLowerCase() !== String(record.customerName || '').trim().toLowerCase())
        );
        filtered.unshift(fullRecord);
        await AsyncStorage.setItem(recordKey, JSON.stringify(filtered));
      }
    } catch (err) {
      console.warn('Storage markDelivered error:', err);
    }
  },

  /**
   * Get all locally delivered records for history for current user
   */
  async getDeliveredRecords() {
    try {
      const key = getUserScopedKey(BASE_KEYS.DELIVERED_RECORDS);
      const data = await AsyncStorage.getItem(key);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },
};

export default StorageService;
