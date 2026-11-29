import { API_BASE_URL, resilientApiFetch } from './apiConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';

const getAuthHeaders = async () => {
  const headers = { 'Content-Type': 'application/json' };
  try {
    const token = await AsyncStorage.getItem('@chakki_token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch (e) {}
  return headers;
};

export const DashboardApiService = {
  /**
   * Overall dashboard stats for HomeScreen
   */
  async getStats() {
    try {
      const headers = await getAuthHeaders();
      const res = await resilientApiFetch('/dashboard/stats', { headers }, 3500);
      const json = await res.json();
      if (json.success && json.data) {
        return json.data;
      }
    } catch (e) {
      // Non-blocking fallback
    }
    return null;
  },

  /**
   * Detailed earnings breakdown for EarningsDashboardScreen
   */
  async getEarnings(period = 'today', date = null) {
    try {
      const headers = await getAuthHeaders();
      let path = `/dashboard/earnings?period=${period}`;
      if (date) path += `&date=${encodeURIComponent(date)}`;
      const res = await resilientApiFetch(path, { headers }, 3500);
      const json = await res.json();
      if (json.success && json.data) {
        return json.data;
      }
    } catch (e) {
      // Non-blocking fallback
    }
    return null;
  },

  /**
   * Milling breakdown for TodayMillingDashboardScreen
   */
  async getMilling(period = 'today', date = null) {
    try {
      const headers = await getAuthHeaders();
      let path = `/dashboard/milling?period=${period}`;
      if (date) path += `&date=${encodeURIComponent(date)}`;
      const res = await resilientApiFetch(path, { headers }, 3500);
      const json = await res.json();
      if (json.success && json.data) {
        return json.data;
      }
    } catch (e) {
      // Non-blocking fallback
    }
    return null;
  },

  /**
   * Pending dues breakdown for PendingBalanceDashboardScreen
   */
  async getPending() {
    try {
      const headers = await getAuthHeaders();
      const res = await resilientApiFetch('/dashboard/pending', { headers }, 3500);
      const json = await res.json();
      if (json.success && json.data) {
        return json.data;
      }
    } catch (e) {
      // Non-blocking fallback
    }
    return null;
  },

  /**
   * Customer directory for TotalCustomerDashboardScreen
   */
  async getCustomers(period = 'today', date = null) {
    try {
      const headers = await getAuthHeaders();
      let path = `/dashboard/customers?period=${period}`;
      if (date) path += `&date=${encodeURIComponent(date)}`;
      const res = await resilientApiFetch(path, { headers }, 3500);
      const json = await res.json();
      if (json.success && json.data) {
        return json.data;
      }
    } catch (e) {
      // Non-blocking fallback
    }
    return null;
  },

  /**
   * Delivery History for DeliveryHistoryScreen
   */
  async getDeliveryHistory(period = 'today', date = null) {
    try {
      const headers = await getAuthHeaders();
      let path = `/dashboard/deliveries?period=${period}`;
      if (date) path += `&date=${encodeURIComponent(date)}`;
      const res = await resilientApiFetch(path, { headers }, 3500);
      const json = await res.json();
      if (json.success && json.data) {
        return json.data;
      }
    } catch (e) {
      // Non-blocking fallback
    }
    return null;
  },
};

export default DashboardApiService;

