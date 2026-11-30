import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StorageService } from '../services/storageService';
import { DefaultRates, DefaultRateValues } from '../constants/defaultRates';
import { SpeechService } from '../services/speechService';
import { AuthApiService } from '../services/authApiService';
import { DashboardApiService } from '../services/dashboardApiService';
import { translations } from '../constants/translations';

const STATS_STORAGE_KEY = '@chakki_persisted_stats';

const getTodayDateKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const getTodayDateStrings = () => {
  const now = new Date();
  const enGb = now.toLocaleDateString('en-GB').replace(/\//g, '-'); // 29-11-2026
  const enGbSlash = now.toLocaleDateString('en-GB'); // 29/11/2026
  const isoDate = getTodayDateKey(); // 2026-11-29
  return [enGb, enGbSlash, isoDate];
};

const calculateOfflineStatsFromCustomers = (custList = [], fallbackPersisted = null) => {
  const validDates = getTodayDateStrings();
  let todayPisaiKg = 0;
  let todayEarnings = 0;
  let cashReceived = 0;
  let onlineReceived = 0;
  let todayEntriesCount = 0;
  let pendingDebt = 0;

  for (const c of custList || []) {
    pendingDebt += Number(c.pendingBalance) || 0;

    // Check entry history
    const hist = c.history || [];
    for (const entry of hist) {
      const eDate = String(entry.date || entry.createdAt || '');
      const isToday = validDates.some((vd) => eDate.includes(vd));
      if (isToday) {
        todayEntriesCount += 1;
        todayPisaiKg += Number(entry.weight) || Number(entry.weightKg) || 0;
        const paid = Number(entry.amountPaid) || 0;
        todayEarnings += paid;
        if (entry.paymentMethod === 'UPI') {
          onlineReceived += paid;
        } else {
          cashReceived += paid;
        }
      }
    }

    // Check ledger payments made today
    const ledgers = c.ledgerHistory || [];
    for (const l of ledgers) {
      if (l.type === 'PAYMENT') {
        const lDate = String(l.date || l.createdAt || '');
        const isToday = validDates.some((vd) => lDate.includes(vd));
        if (isToday) {
          const lAmt = Number(l.amount) || 0;
          todayEarnings += lAmt;
          if (l.paymentMethod === 'UPI') {
            onlineReceived += lAmt;
          } else {
            cashReceived += lAmt;
          }
        }
      }
    }
  }

  todayPisaiKg = Math.round(todayPisaiKg * 100) / 100;
  todayEarnings = Math.round(todayEarnings * 100) / 100;
  cashReceived = Math.round(cashReceived * 100) / 100;
  onlineReceived = Math.round(onlineReceived * 100) / 100;
  pendingDebt = Math.round(pendingDebt * 100) / 100;

  // If customer list is empty, all metrics are strictly 0 for this owner
  if (!custList || custList.length === 0) {
    return {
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
    };
  }

  let totalCustCount = (custList || []).length;
  const realCustPending = (custList || []).reduce((sum, c) => sum + (Number(c.pendingBalance) || 0), 0);
  pendingDebt = Math.round(realCustPending * 100) / 100;

  return {
    todayPisaiKg,
    totalCustomers: totalCustCount,
    pendingDebt,
    totalExpense: fallbackPersisted?.totalExpense || 0,
    todayEarnings,
    cashReceived,
    onlineReceived,
    growthPercent: fallbackPersisted?.growthPercent || 0,
    todayAdded: todayEntriesCount,
    todayEntries: todayEntriesCount,
  };
};

// Clean delivery time formatter (guaranteed to include hour:min am/pm)
const getDeliveryTimeStrNow = () => {
  const now = new Date();
  let hr = now.getHours();
  const min = String(now.getMinutes()).padStart(2, '0');
  const ampm = hr >= 12 ? 'pm' : 'am';
  hr = hr % 12 || 12;
  return `आज, ${String(hr).padStart(2, '0')}:${min} ${ampm}`;
};

const ChakkiContext = createContext(null);

export const ChakkiProvider = ({ children }) => {
  const [language, setLanguageState] = useState('hi'); // Default Hindi
  const [currentUser, setCurrentUser] = useState(null);
  const [stats, setStats] = useState({
    todayEarnings: 0,
    todayPisaiKg: 0,
    totalCustomers: 0,
    todayEntries: 0,
    pendingDebt: 0,
    totalExpense: 0,
    growthPercent: 0,
    todayAdded: 0,
  });

  const [customers, setCustomers] = useState([]);
  const [rates, setRates] = useState(DefaultRateValues);
  const [loading, setLoading] = useState(true);
  const [lastDeliveryTimestamp, setLastDeliveryTimestamp] = useState(Date.now());

  const refreshStats = useCallback(async () => {
    try {
      const [liveStats, liveCustData] = await Promise.all([
        DashboardApiService.getStats(),
        DashboardApiService.getCustomers('total'),
      ]);

      // If backend returned authoritative customers, sync local state and storage without dropping local additions
      if (liveCustData && Array.isArray(liveCustData.customers)) {
        setCustomers((prevCustomers) => {
          // If backend returns empty customers array for this owner, clear old local customers!
          if (liveCustData.customers.length === 0) {
            StorageService.saveCustomers([]);
            return [];
          }

          const backendIds = new Set(liveCustData.customers.map(c => String(c.id || c._id || c.customerId)));
          const backendNames = new Set(liveCustData.customers.map(c => (c.name || '').trim().toLowerCase()));

          // Keep local customers added today that haven't appeared in backend response yet
          const localOnly = (prevCustomers || []).filter(c => {
            const cId = String(c.id || c._id || c.customerId || '');
            const cName = (c.name || '').trim().toLowerCase();
            const isLocal = cId.startsWith('cust_') || cId.startsWith('entry_') || c.needsSync;
            return isLocal && !backendIds.has(cId) && !backendNames.has(cName);
          });

          const merged = [...localOnly, ...liveCustData.customers];
          StorageService.saveCustomers(merged);
          return merged;
        });
      }

      if (liveStats && typeof liveStats === 'object') {
        setStats((prev) => {
          const realLocalPending = (customers || []).reduce((sum, c) => sum + (Number(c.pendingBalance) || 0), 0);
          const livePending = Number(liveStats.pendingDebt) || 0;
          const cleanPending = (customers && customers.length > 0) ? realLocalPending : livePending;

          const newStats = {
            todayPisaiKg: Number(liveStats.todayPisaiKg) || 0,
            totalCustomers: Number(liveStats.totalCustomers) || 0,
            pendingDebt: Math.round(cleanPending * 100) / 100,
            totalExpense: Number(liveStats.totalExpense) !== undefined ? Number(liveStats.totalExpense) : (Number(prev?.totalExpense) || 0),
            todayEarnings: Number(liveStats.todayEarnings) || 0,
            cashReceived: Number(liveStats.cashReceived) !== undefined ? Number(liveStats.cashReceived) : (Number(liveStats.todayEarnings) || 0),
            onlineReceived: Number(liveStats.onlineReceived) || 0,
            growthPercent: Number(liveStats.growthPercent) || 0,
            todayAdded: Number(liveStats.todayAdded) || 0,
            todayEntries: Number(liveStats.todayEntries) || 0,
          };
          AsyncStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({
            ...newStats,
            dateKey: getTodayDateKey(),
          })).catch(() => {});
          return newStats;
        });
      } else {
        // Local fallback calculation from stored customers
        const localCusts = await StorageService.getCustomers();
        let persisted = null;
        try {
          const raw = await AsyncStorage.getItem(STATS_STORAGE_KEY);
          if (raw) persisted = JSON.parse(raw);
        } catch (e) {}

        const fallback = calculateOfflineStatsFromCustomers(localCusts, persisted);
        setStats((prev) => ({
          ...prev,
          ...fallback,
        }));
      }
    } catch (e) {
      console.warn('refreshStats error in context:', e);
    }
  }, []);

  useEffect(() => {
    loadInitialData();
  }, []);

  const loadInitialData = async () => {
    try {
      // Clean up legacy shared global storage
      await StorageService.cleanLegacyData();

      const savedLang = await AsyncStorage.getItem('@chakki_language');
      if (savedLang === 'en' || savedLang === 'hi') {
        setLanguageState(savedLang);
      }
      const isLoggedInFlag = await AsyncStorage.getItem('@chakki_is_logged_in');
      const savedUserStr = await AsyncStorage.getItem('@chakki_user');
      const savedPhone = await AsyncStorage.getItem('@chakki_login_phone');
      const savedPhoto = await AsyncStorage.getItem('@chakki_profile_photo');
      const savedToken = await AsyncStorage.getItem('@chakki_token');

      // Set active user for partitioned local storage
      if (savedPhone) {
        StorageService.setActiveUser(savedPhone);
      } else {
        StorageService.setActiveUser('');
      }

      let u = null;
      // Only restore user session if not explicitly logged out
      if (isLoggedInFlag !== 'false') {
        if (savedUserStr) {
          try {
            u = JSON.parse(savedUserStr);
          } catch (e) {}
        }
        if (savedPhone) {
          if (!u) {
            u = { phone: savedPhone };
          } else if (!u.phone) {
            u.phone = savedPhone;
          }
        }
        if (savedPhoto && u) {
          if (!u.profile) u.profile = {};
          if (!u.profile.profileImage) {
            u.profile.profileImage = savedPhoto;
          }
        }
        if (savedToken && u && !u.token) {
          u.token = savedToken;
        }
      }

      if (u && (u.phone || u.id || u._id || u.profile?.ownerName)) {
        setCurrentUser(u);
        await AsyncStorage.setItem('@chakki_is_logged_in', 'true');
        if (u.defaultRates) {
          setRates((prev) => ({ ...DefaultRateValues, ...(prev || {}), ...u.defaultRates }));
        }
      } else {
        setCurrentUser(null);
      }
    } catch (e) {
      console.warn('loadInitialData user auth error:', e);
    }

    let persistedStats = null;
    try {
      const raw = await AsyncStorage.getItem(STATS_STORAGE_KEY);
      if (raw) persistedStats = JSON.parse(raw);
    } catch (e) {}

    const loadedCustomers = await StorageService.getCustomers();
    setCustomers(loadedCustomers);
    
    // Initial stats for current scoped user
    const initialStats = calculateOfflineStatsFromCustomers(loadedCustomers, persistedStats);
    setStats(initialStats);

    await refreshStats();
    setLoading(false);
  };

  const setLanguage = async (lang) => {
    setLanguageState(lang);
    try {
      await AsyncStorage.setItem('@chakki_language', lang);
    } catch (e) {}
  };

  // Real-time synchronization when user logs in with phone / PIN / OTP
  const syncLoggedInUser = async (user, token, phone = null) => {
    try {
      const savedPhone = (await AsyncStorage.getItem('@chakki_login_phone')) || '';
      const savedPhoto = (await AsyncStorage.getItem('@chakki_profile_photo')) || '';
      const effectivePhone = phone || user?.phone || savedPhone || '';
      const resolvedPhoto = user?.profile?.profileImage || currentUser?.profile?.profileImage || savedPhoto || '';

      const userObj = {
        ...(currentUser || {}),
        ...(user || {}),
        phone: effectivePhone,
        profile: {
          ...(currentUser?.profile || {}),
          ...(user?.profile || {}),
          ...(resolvedPhoto ? { profileImage: resolvedPhoto } : {}),
        },
        defaultRates: {
          ...(currentUser?.defaultRates || {}),
          ...(user?.defaultRates || {}),
        },
      };
      if (effectivePhone) {
        StorageService.setActiveUser(effectivePhone);
      }

      // Always reset state to 0 if new user, profile incomplete, or different phone
      const isSwitchingUser = Boolean(savedPhone && effectivePhone && savedPhone !== effectivePhone);
      if (user?.isNewUser || !user?.isProfileCompleted || isSwitchingUser || !savedPhone) {
        await StorageService.clearAllCustomers();
        await StorageService.cleanLegacyData();
        await AsyncStorage.removeItem(STATS_STORAGE_KEY);
        setCustomers([]);
        setStats({
          todayEarnings: 0,
          todayPisaiKg: 0,
          totalCustomers: 0,
          todayEntries: 0,
          pendingDebt: 0,
          totalExpense: 0,
          growthPercent: 0,
          todayAdded: 0,
        });
      } else {
        const userCusts = await StorageService.getCustomers();
        setCustomers(userCusts);
        setStats(calculateOfflineStatsFromCustomers(userCusts, null));
      }

      setCurrentUser(userObj);
      await AsyncStorage.setItem('@chakki_user', JSON.stringify(userObj));
      if (effectivePhone) {
        await AsyncStorage.setItem('@chakki_login_phone', effectivePhone);
      }
      if (resolvedPhoto) {
        await AsyncStorage.setItem('@chakki_profile_photo', resolvedPhoto);
      }
      if (token) {
        await AsyncStorage.setItem('@chakki_token', token);
      }
      await AsyncStorage.setItem('@chakki_is_logged_in', 'true');
      setTimeout(() => {
        refreshStats();
      }, 100);
      return userObj;
    } catch (e) {
      console.warn('syncLoggedInUser error in context:', e);
    }
  };

  // Update user profile and persist
  const updateUserProfile = async (updatedFields) => {
    try {
      const savedPhone = (await AsyncStorage.getItem('@chakki_login_phone')) || '';
      const savedPhoto = (await AsyncStorage.getItem('@chakki_profile_photo')) || '';
      const finalPhone = updatedFields.phone || currentUser?.phone || savedPhone || '';
      const resolvedPhoto = updatedFields.profile?.profileImage || currentUser?.profile?.profileImage || savedPhoto || '';

      const mergedUser = {
        ...(currentUser || {}),
        ...updatedFields,
        phone: finalPhone,
        profile: {
          ...(currentUser?.profile || {}),
          ...(updatedFields.profile || {}),
          ...(resolvedPhoto ? { profileImage: resolvedPhoto } : {}),
        },
        servicesOffered: updatedFields.servicesOffered || currentUser?.servicesOffered || ['PISAI', 'OIL', 'MASALA', 'DARRA', 'MATAR_BESAN', 'CHANA_BESAN', 'DHANIYA', 'MAKKA_AATA', 'CHAWAL'],
        defaultRates: {
          ...(currentUser?.defaultRates || {}),
          ...(updatedFields.defaultRates || {}),
        },
      };
      setCurrentUser(mergedUser);
      await AsyncStorage.setItem('@chakki_user', JSON.stringify(mergedUser));
      if (finalPhone) {
        await AsyncStorage.setItem('@chakki_login_phone', finalPhone);
      }
      if (mergedUser.profile?.profileImage) {
        await AsyncStorage.setItem('@chakki_profile_photo', mergedUser.profile.profileImage);
      }

      if (updatedFields.defaultRates) {
        setRates((prev) => ({ ...prev, ...updatedFields.defaultRates }));
      }

      // Also sync to backend API if token is present
      try {
        const token = await AsyncStorage.getItem('@chakki_token');
        if (token) {
          AuthApiService.updateProfile(token, {
            ownerName: mergedUser.profile?.ownerName,
            chakkiName: mergedUser.profile?.chakkiName,
            village: mergedUser.profile?.village,
            profileImage: mergedUser.profile?.profileImage,
            servicesOffered: mergedUser.servicesOffered,
            defaultRates: mergedUser.defaultRates,
          }).catch(() => {});
        }
      } catch (err) {}

      return mergedUser;
    } catch (e) {
      console.warn('Failed to update user profile in context:', e);
    }
  };

  // Instant translation helper
  const t = (key) => {
    return translations[language]?.[key] || translations['hi']?.[key] || key;
  };

  // Add a new grinding / pressing entry
  const addEntry = ({
    customerId = null,
    customerName,
    village = '',
    phone = '',
    item,
    weight,
    rate,
    isPaid = false,
    amountPaid = 0,
    totalAmount = null,
    pendingAmount = null,
    createNew = false,
    skipVoice = false,
  }) => {
    const wt = parseFloat(weight) || 0;
    const rt = parseFloat(rate) || 0;
    const calcTotal = totalAmount !== null && totalAmount !== undefined ? parseFloat(totalAmount) : Math.round(wt * rt * 100) / 100;
    const paid = parseFloat(amountPaid) || (isPaid ? calcTotal : 0);
    const pending = pendingAmount !== null && pendingAmount !== undefined ? parseFloat(pendingAmount) : Math.max(0, Math.round((calcTotal - paid) * 100) / 100);

    const newEntry = {
      id: 'entry_' + Date.now(),
      date: new Date().toLocaleDateString('en-GB').replace(/\//g, '-'),
      item,
      weight: wt,
      rate: rt,
      total: calcTotal,
      amountPaid: paid,
      pendingAmount: pending,
      status: pending === 0 ? 'चुकाया' : 'बाकी',
    };

    let isExistingCustomer = false;

    setCustomers((prevCustomers) => {
      let found = false;
      let updated = prevCustomers;

      if (!createNew) {
        let matchedItem = null;
        const otherCustomers = [];

        for (const cust of prevCustomers) {
          const matchById = customerId && (
            String(cust.id) === String(customerId) ||
            String(cust._id) === String(customerId) ||
            String(cust.customerId) === String(customerId)
          );
          const cleanCustName = (cust.name || cust.customerName || '').trim().toLowerCase();
          const cleanTargetName = (customerName || '').trim().toLowerCase();
          const cleanCustVillage = (cust.village || '').trim().toLowerCase();
          const cleanTargetVillage = (village || '').trim().toLowerCase();

          // Match by name (and village if provided)
          const matchByName = cleanCustName && cleanCustName === cleanTargetName && (
            !cleanTargetVillage || !cleanCustVillage || cleanCustVillage === cleanTargetVillage
          );

          // Match by phone if phone numbers exist and match
          const cleanCustPhone = (cust.phone || '').replace(/\D/g, '');
          const cleanTargetPhone = (phone || '').replace(/\D/g, '');
          const matchByPhone = cleanTargetPhone.length >= 10 && cleanCustPhone === cleanTargetPhone;

          if (!matchedItem && (matchById || matchByName || matchByPhone)) {
            found = true;
            isExistingCustomer = true;
            const prevPending = Number(cust.pendingBalance) || 0;
            const newPending = Math.round((prevPending + pending) * 100) / 100;
            matchedItem = {
              ...cust,
              village: village || cust.village || '',
              phone: phone || cust.phone || '',
              totalPisaiKg: Math.round(((Number(cust.totalPisaiKg) || 0) + wt) * 100) / 100,
              weightKg: wt,
              ratePerKg: rt,
              totalAmount: calcTotal,
              amountPaid: paid,
              pendingBalance: newPending,
              isPending: newPending > 0,
              isDelivered: false,
              history: [newEntry, ...(cust.history || [])],
              lastItemMilled: item,
              lastMilledWeight: wt,
              lastMilledDate: newEntry.date,
              createdAt: new Date().toISOString(),
              lastVisitDate: new Date().toISOString(),
              orderIndex: Date.now(),
            };
          } else {
            otherCustomers.push(cust);
          }
        }

        if (found && matchedItem) {
          // Customer who made entry is placed at the VERY TOP of sequence
          updated = [matchedItem, ...otherCustomers];
        }
      }

      if (!found || createNew) {
        updated = [
          {
            id: customerId || 'cust_' + Date.now(),
            name: customerName,
            village: village || '',
            phone: phone || '',
            totalPisaiKg: wt,
            weightKg: wt,
            ratePerKg: rt,
            totalAmount: calcTotal,
            amountPaid: paid,
            pendingBalance: pending,
            isPending: pending > 0,
            isDelivered: false,
            history: [newEntry],
            lastItemMilled: item,
            lastMilledWeight: wt,
            lastMilledDate: newEntry.date,
            createdAt: new Date().toISOString(),
            lastVisitDate: new Date().toISOString(),
            orderIndex: Date.now(),
          },
          ...prevCustomers,
        ];
      }

      StorageService.saveCustomers(updated);

      return updated;
    });

    // Unmark from delivered IDs after setCustomers, using customerId available in outer scope
    StorageService.unmarkDelivered(
      customerId,
      customerName,
      phone,
      `cust_${(customerName || '').trim().toLowerCase()}`
    );

    // Update daily stats locally with exact amounts immediately and persist
    setStats((prev) => {
      const nextStats = {
        ...prev,
        todayPisaiKg: Math.round(((prev?.todayPisaiKg || 0) + wt) * 100) / 100,
        todayEarnings: Math.round(((prev?.todayEarnings || 0) + paid) * 100) / 100,
        cashReceived: Math.round(((prev?.cashReceived || 0) + paid) * 100) / 100,
        pendingDebt: Math.round(((prev?.pendingDebt || 0) + pending) * 100) / 100,
        totalCustomers: isExistingCustomer ? (prev?.totalCustomers || 0) : (prev?.totalCustomers || 0) + 1,
        todayAdded: (prev?.todayAdded || 0) + 1,
        todayEntries: (prev?.todayEntries || 0) + 1,
      };
      AsyncStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({
        ...nextStats,
        dateKey: getTodayDateKey(),
      })).catch(() => {});
      return nextStats;
    });

    // Re-sync with backend real statistics in background without blocking
    setTimeout(() => {
      refreshStats();
    }, 600);

    // Voice announcement if not handled by caller
    if (!skipVoice) {
      if (paid > 0 && pending === 0) {
        SpeechService.announceCashReceived(customerName, paid);
      } else if (paid > 0 && pending > 0) {
        SpeechService.speak(`${customerName} से ${paid} रुपए प्राप्त हुए, और ${pending} रुपए बाकी दर्ज किए गए।`);
      } else {
        SpeechService.announceDebtRecorded(customerName, pending);
      }
    }
  };

  // Settle or pay pending debt for customer
  const recordCustomerPayment = async ({ customerId, customerName, amount, paymentMethod = 'CASH' }) => {
    const payAmt = parseFloat(amount) || 0;
    if (payAmt <= 0) return;

    const sId = String(customerId || customerName);

    // Resolve real customer info if customerName is missing or looks like an ID
    let realName = customerName;
    let realVillage = '';
    let realItem = 'खाता बकाया भुगतान';
    const found = customers.find((c) => {
      const cId = String(c.id || c._id || c.customerId || '');
      const cName = String(c.name || c.customerName || '').trim();
      return (
        (sId && (cId === sId || sId.includes(cId) || cId.includes(sId))) ||
        (customerName && cName && cName.toLowerCase() === String(customerName).toLowerCase())
      );
    });
    if (found) {
      if (!realName || realName.startsWith('cust_') || realName.startsWith('id_')) {
        realName = found.name || found.customerName || realName;
      }
      realVillage = found.village || '';
      realItem = found.lastMilledItem || found.itemType || realItem;
    }
    if (!realName || realName.startsWith('cust_') || realName.startsWith('id_')) {
      realName = 'किसान ग्राहक';
    }

    // Settle ledger debt only (Do NOT create dummy 0 KG delivery items in delivery history)
    setCustomers((prevCustomers) => {
      const updated = prevCustomers.map((cust) => {
        const matchById = customerId && (
          String(cust.id) === String(customerId) ||
          String(cust._id) === String(customerId) ||
          String(cust.customerId) === String(customerId)
        );
        const cleanCustName = (cust.name || cust.customerName || '').trim().toLowerCase();
        const cleanTargetName = (customerName || '').trim().toLowerCase();
        const matchByName = cleanCustName && cleanCustName === cleanTargetName;
        if (matchById || matchByName) {
          const currentBal = Number(cust.pendingBalance) || 0;
          const newBal = Math.max(0, Math.round((currentBal - payAmt) * 100) / 100);
          const newTotalPaid = Math.round(((Number(cust.totalPaid || cust.paid || cust.amountPaid) || 0) + payAmt) * 100) / 100;

          // 1. Apply payment directly to past history entries
          let remainingToApply = payAmt;
          const updatedHistory = (cust.history || []).map((entry) => {
            const entryPending = Number(entry.pendingAmount) || 0;
            const entryTotal = Number(entry.totalAmount || entry.total) || 0;
            const entryPaid = Number(entry.amountPaid || entry.paidAmount) || 0;

            if (entryPending > 0 && remainingToApply > 0) {
              const applied = Math.min(entryPending, remainingToApply);
              const nextPending = Math.max(0, Math.round((entryPending - applied) * 100) / 100);
              const nextPaid = Math.round((entryPaid + applied) * 100) / 100;
              remainingToApply = Math.max(0, remainingToApply - applied);
              return {
                ...entry,
                pendingAmount: nextPending,
                amountPaid: nextPaid,
                paidAmount: nextPaid,
                isPaid: nextPending === 0,
                status: nextPending === 0 ? 'चुकाया' : 'बाकी',
                paymentStatus: nextPending === 0 ? 'चुकाया' : 'बाकी',
              };
            } else if (newBal === 0) {
              return {
                ...entry,
                pendingAmount: 0,
                amountPaid: entryTotal || entryPaid,
                paidAmount: entryTotal || entryPaid,
                isPaid: true,
                status: 'चुकाया',
                paymentStatus: 'चुकाया',
              };
            }
            return entry;
          });

          return {
            ...cust,
            pendingBalance: newBal,
            pending: newBal,
            isPending: newBal > 0,
            paid: newTotalPaid,
            totalPaid: newTotalPaid,
            amountPaid: newTotalPaid,
            lastPaymentDate: new Date().toLocaleDateString('en-GB').replace(/\//g, '-'),
            history: updatedHistory,
          };
        }
        return cust;
      });
      StorageService.saveCustomers(updated);
      return updated;
    });

    // Update daily stats locally immediately and persist
    setStats((prev) => {
      const nextStats = {
        ...prev,
        todayEarnings: Math.round(((prev?.todayEarnings || 0) + payAmt) * 100) / 100,
        cashReceived: paymentMethod === 'CASH'
          ? Math.round(((prev?.cashReceived || 0) + payAmt) * 100) / 100
          : (prev?.cashReceived || 0),
        onlineReceived: paymentMethod === 'UPI'
          ? Math.round(((prev?.onlineReceived || 0) + payAmt) * 100) / 100
          : (prev?.onlineReceived || 0),
        pendingDebt: Math.max(0, Math.round(((prev?.pendingDebt || 0) - payAmt) * 100) / 100),
      };
      AsyncStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({
        ...nextStats,
        dateKey: getTodayDateKey(),
      })).catch(() => {});
      return nextStats;
    });

    setLastDeliveryTimestamp(Date.now());
    // Re-sync with backend real statistics
    refreshStats();
  };

  // Mark an order as delivered/handed over
  const markOrderDelivered = async ({
    customerId,
    customerName,
    village = '',
    phone = '',
    weightKg = 0,
    ratePerKg = 0,
    itemLabel = 'गेहूं पिसाई',
    amountPaid = 0,
    pendingAmount = 0,
    totalAmount = 0,
  }) => {
    const sId = String(customerId || customerName);
    const paid = Number(amountPaid) || 0;
    const pend = Number(pendingAmount) || 0;
    const wt = Number(weightKg) || 0;
    const tot = Number(totalAmount) || (paid + pend);
    const computedRate = Number(ratePerKg) > 0 ? Number(ratePerKg) : (wt > 0 && tot > 0 ? Math.round((tot / wt) * 100) / 100 : 0);

    // Resolve real customer info if customerName is missing or looks like an ID
    let realName = customerName;
    let realVillage = village || '';
    let realPhone = phone || '';
    let realItem = itemLabel || 'गेहूं पिसाई';
    const found = customers.find((c) => {
      const cId = String(c.id || c._id || c.customerId || '');
      const cName = String(c.name || c.customerName || '').trim();
      return (
        (sId && (cId === sId || sId.includes(cId) || cId.includes(sId))) ||
        (customerName && cName && cName.toLowerCase() === String(customerName).toLowerCase())
      );
    });
    if (found) {
      if (!realName || realName.startsWith('cust_') || realName.startsWith('id_')) {
        realName = found.name || found.customerName || realName;
      }
      if (!realVillage && found.village) realVillage = found.village;
      if (!realPhone && found.phone) realPhone = found.phone;
      if (!realItem && (found.lastMilledItem || found.itemType)) realItem = found.lastMilledItem || found.itemType;
    }
    if (!realName || realName.startsWith('cust_') || realName.startsWith('id_')) {
      realName = 'किसान ग्राहक';
    }

    const nowMs = Date.now();
    const timeStr = getDeliveryTimeStrNow();

    await StorageService.markDelivered(sId, {
      id: sId,
      customerId: sId,
      customerName: realName,
      village: realVillage,
      phone: realPhone,
      weightKg: wt,
      ratePerKg: computedRate,
      itemLabel: realItem,
      totalAmount: tot > 0 ? tot : (paid > 0 ? paid : 0),
      amountPaid: paid > 0 ? paid : (tot > 0 ? tot : 0),
      pendingAmount: pend,
      isPaid: pend === 0,
      status: 'ले जा चुके',
      deliveryTimestamp: nowMs,
      deliveryTimeStr: timeStr,
      deliveredAt: new Date(nowMs).toISOString(),
      handoverDate: new Date(nowMs).toISOString(),
    });

    let settledDebt = 0;
    setCustomers((prevCustomers) => {
      const updated = prevCustomers.map((cust) => {
        const matchById = customerId && (String(cust.id) === sId || String(cust._id) === sId || String(cust.customerId) === sId);
        const matchByName = cust.name?.trim().toLowerCase() === customerName?.trim().toLowerCase();
        if (matchById || matchByName) {
          const currentBal = Number(cust.pendingBalance) || 0;
          const newBal = pend > 0 ? pend : Math.max(0, Math.round((currentBal - paid) * 100) / 100);
          settledDebt = Math.max(0, Math.round((currentBal - newBal) * 100) / 100);
          return {
            ...cust,
            pendingBalance: newBal,
            isPending: newBal > 0,
            isDelivered: true,
          };
        }
        return cust;
      });
      StorageService.saveCustomers(updated);
      return updated;
    });

    if (settledDebt > 0) {
      setStats((prev) => ({
        ...prev,
        todayEarnings: Math.round(((prev?.todayEarnings || 0) + settledDebt) * 100) / 100,
        cashReceived: Math.round(((prev?.cashReceived || 0) + settledDebt) * 100) / 100,
        pendingDebt: Math.max(0, Math.round(((prev?.pendingDebt || 0) - settledDebt) * 100) / 100),
      }));
    }

    setLastDeliveryTimestamp(nowMs);
    refreshStats();
  };

  // Logout user and clear local session
  const logoutUser = async () => {
    try {
      await AuthApiService.logout();
      await StorageService.clearAllCustomers();
      await StorageService.cleanLegacyData();
      StorageService.setActiveUser('');
      await AsyncStorage.removeItem(STATS_STORAGE_KEY);
      await AsyncStorage.removeItem('@chakki_user');
      await AsyncStorage.removeItem('@chakki_token');
      await AsyncStorage.removeItem('@chakki_login_phone');
      await AsyncStorage.removeItem('@chakki_saved_mpin');
      await AsyncStorage.setItem('@chakki_is_logged_in', 'false');
      setCustomers([]);
      setStats({
        todayEarnings: 0,
        todayPisaiKg: 0,
        totalCustomers: 0,
        todayEntries: 0,
        pendingDebt: 0,
        totalExpense: 0,
        growthPercent: 0,
        todayAdded: 0,
      });
      setCurrentUser(null);
    } catch (e) {
      console.warn('Logout error in context:', e);
    }
  };

  return (
    <ChakkiContext.Provider
      value={{
        language,
        setLanguage,
        currentUser,
        setCurrentUser,
        logoutUser,
        t,
        stats,
        customers,
        rates,
        loading,
        refreshStats,
        addEntry,
        recordCustomerPayment,
        markOrderDelivered,
        lastDeliveryTimestamp,
        updateUserProfile,
        syncLoggedInUser,
      }}
    >
      {children}
    </ChakkiContext.Provider>
  );
};

export const useChakki = () => useContext(ChakkiContext);

