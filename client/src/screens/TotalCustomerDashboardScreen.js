import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { BottomDock } from '../components/BottomDock';
import { SpeechService } from '../services/speechService';
import { DashboardApiService } from '../services/dashboardApiService';
import { ChakkiCalendarModal } from '../components/ChakkiCalendarModal';
import { useChakki } from '../context/ChakkiContext';
import { getCustomerTimestamp, formatArrivalTime } from '../utils/customerTimestampHelper';
import { localizeItemName, localizeTimeStr } from '../constants/translations';

const { width } = Dimensions.get('window');

const formatCleanNum = (val) => {
  if (val === undefined || val === null || isNaN(val)) return '0';
  const num = Math.round(Number(val) * 100) / 100;
  return Number.isInteger(num) ? num.toString() : num.toFixed(2).replace(/\.?0+$/, '');
};

const normalizeString = (str) => {
  if (!str) return '';
  return str
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '')
    .replace(/\s+/g, ' ');
};

const getCustomerDedupKey = (c) => {
  if (!c) return '';
  const cleanPhone = (c.phone || '').toString().replace(/\D/g, '');
  if (cleanPhone.length >= 10) {
    return `ph_${cleanPhone.slice(-10)}`;
  }
  const cleanName = normalizeString(c.name || c.customerName);
  const rawVillage = normalizeString(c.village);
  const cleanVillage = rawVillage.replace(/^(ग्राम|गाँव|village)\s*/i, '').trim();

  if (cleanName) {
    const v = (!cleanVillage || cleanVillage === 'ग्राम' || cleanVillage === 'गांव') ? 'default' : cleanVillage;
    return `cust_${cleanName}_${v}`;
  }
  return `id_${String(c.id || c.customerId || c._id || '')}`;
};

// ─── HIGH-DEFINITION ASSETS FROM EXACT REFERENCE ────────────────────────────
const customerLogoImg = require('../../assets/customer/customer_logo.png');
const customerCalBtnImg = require('../../assets/customer/customer_cal_btn.png');
const iconUsersGroupImg = require('../../assets/customer/icon_users_group.png');

// ─── VECTOR MINI ICONS ──────────────────────────────────────────────────────
const HamburgerMenuIcon = () => (
  <View style={iconStyles.hamburgerContainer}>
    <View style={[iconStyles.hamburgerBar, { width: 20 }]} />
    <View style={[iconStyles.hamburgerBar, { width: 14 }]} />
    <View style={[iconStyles.hamburgerBar, { width: 20 }]} />
  </View>
);

const SearchMagnifierIcon = () => (
  <View style={iconStyles.searchIconWrapper}>
    <View style={iconStyles.searchCircle} />
    <View style={iconStyles.searchHandle} />
  </View>
);

const MicrophoneGreenIcon = () => (
  <View style={iconStyles.micContainer}>
    <View style={iconStyles.micCapsule} />
    <View style={iconStyles.micStand} />
    <View style={iconStyles.micBase} />
  </View>
);

// ─── COMPLETE MILLING CATEGORIES CONFIGURATION ──────────────────────────────
export const ALL_MILLING_CATEGORIES = [
  { key: 'dhaniya', name: 'धनिया पिसाई', icon: '🌿' },
  { key: 'chana_besan', name: 'चना बेसन', icon: '🧆' },
  { key: 'darra', name: 'दर्रा पिसाई', icon: '🥣' },
  { key: 'atta', name: 'गेहूं आटा', icon: '🌾' },
  { key: 'oil', name: 'तेल पिराई', icon: '🌻' },
  { key: 'haldi', name: 'हल्दी पिसाई', icon: '🟡' },
  { key: 'matar_besan', name: 'मटर बेसन', icon: '🟢' },
  { key: 'makka_aata', name: 'मक्का आटा', icon: '🌽' },
  { key: 'chawal', name: 'चावल पिसाई', icon: '🍚' },
];

export const resolveCategoryMeta = (itemType = '', itemLabel = '') => {
  const t = String(itemType || '').toUpperCase().trim();
  const l = String(itemLabel || '').toLowerCase().trim();

  if (t === 'DHANIYA' || l.includes('धनिया') || l.includes('dhaniya') || l.includes('coriander')) {
    return { key: 'dhaniya', name: 'धनिया पिसाई', icon: '🌿' };
  }
  if (t === 'CHANA_BESAN' || l.includes('चना') || (l.includes('बेसन') && !l.includes('मटर')) || l.includes('chana') || l.includes('besan')) {
    return { key: 'chana_besan', name: 'चना बेसन', icon: '🧆' };
  }
  if (t === 'MATAR_BESAN' || l.includes('मटर') || l.includes('matar')) {
    return { key: 'matar_besan', name: 'मटर बेसन', icon: '🟢' };
  }
  if (t === 'MAKKA_AATA' || l.includes('मक्का') || l.includes('makka') || l.includes('maize')) {
    return { key: 'makka_aata', name: 'मक्का आटा', icon: '🌽' };
  }
  if (t === 'CHAWAL' || l.includes('चावल') || l.includes('धान') || l.includes('chawal') || l.includes('rice')) {
    return { key: 'chawal', name: 'चावल पिसाई', icon: '🍚' };
  }
  if (t === 'DARRA' || l.includes('दर्रा') || l.includes('दलिया') || l.includes('दर्दा') || l.includes('darra')) {
    return { key: 'darra', name: 'दर्रा पिसाई', icon: '🥣' };
  }
  if (t === 'OIL' || l.includes('तेल') || l.includes('सरसों') || l.includes('oil') || l.includes('mustard')) {
    return { key: 'oil', name: 'तेल पिराई', icon: '🌻' };
  }
  if (t === 'MASALA' || l.includes('हल्दी') || l.includes('मिर्च') || l.includes('मसाला') || l.includes('masala') || l.includes('haldi')) {
    return { key: 'haldi', name: 'हल्दी पिसाई', icon: '🟡' };
  }
  return { key: 'atta', name: 'आटा पिसाई', icon: '🌾' };
};

// ─── TOTAL CUSTOMER DASHBOARD SCREEN COMPONENT ──────────────────────────────
export const TotalCustomerDashboardScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const topSafePadding = Math.max(insets.top || 0, 42);
  const { stats, customers: contextCustomers, t, language } = useChakki();
  const isEnglish = language === 'en';

  const [customers, setCustomers] = useState([]);
  const [categoryCounts, setCategoryCounts] = useState({
    atta: 0,
    darra: 0,
    dhaniya: 0,
    chana_besan: 0,
    oil: 0,
    haldi: 0,
    matar_besan: 0,
    makka_aata: 0,
    chawal: 0,
  });
  const [totalDbCustomers, setTotalDbCustomers] = useState(0);
  const [hasApiData, setHasApiData] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(null); // category key string or null
  const [selectedDateKey, setSelectedDateKey] = useState('today');
  const [customDateIso, setCustomDateIso] = useState(null);
  const [customDateLabel, setCustomDateLabel] = useState(null);
  const [calendarModalVisible, setCalendarModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sortOrder, setSortOrder] = useState('latest'); // 'latest' (नया ग्राहक सबसे ऊपर - Default) | 'first_come'

  const fetchCustomersData = useCallback(async (period = selectedDateKey, date = customDateIso) => {
    try {
      const data = await DashboardApiService.getCustomers(period, date);
      if (data) {
        setCustomers(data.customers || []);
        if (data.categories) setCategoryCounts(data.categories);
        if (data.totalCustomers !== undefined) setTotalDbCustomers(data.totalCustomers);
        setHasApiData(true);
      }
    } catch (err) {
      console.warn('Real customers fetch error:', err.message);
    }
  }, [selectedDateKey, customDateIso]);

  useEffect(() => {
    fetchCustomersData(selectedDateKey, customDateIso);
  }, [selectedDateKey, customDateIso, fetchCustomersData, stats?.totalCustomers, stats?.todayAdded, stats?.todayEntries, (contextCustomers || []).length]);

  // Auto-reload on screen focus so newly added customers show immediately
  useEffect(() => {
    const unsub = navigation?.addListener ? navigation.addListener('focus', () => {
      fetchCustomersData(selectedDateKey, customDateIso);
    }) : undefined;
    return unsub;
  }, [navigation, fetchCustomersData, selectedDateKey, customDateIso]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchCustomersData(selectedDateKey, customDateIso);
    setRefreshing(false);
  };

  const handleSelectCalendarDate = (dateObj) => {
    if (dateObj.period === 'weekly') {
      setSelectedDateKey('week');
      setCustomDateLabel(null);
      setCustomDateIso(null);
    } else if (dateObj.period === 'monthly') {
      setSelectedDateKey('month');
      setCustomDateLabel(null);
      setCustomDateIso(null);
    } else {
      setSelectedDateKey('today');
      setCustomDateLabel(dateObj.dateFormatted);
      const y = dateObj.year;
      const m = String(dateObj.month + 1).padStart(2, '0');
      const d = String(dateObj.day).padStart(2, '0');
      setCustomDateIso(`${y}-${m}-${d}`);
    }
  };

  // Resilient customer directory:
  // Always merge server customers AND locally added/updated context customers
  // so newly entered customers immediately appear on screen and are never dropped!
  const custMap = new Map();

  if (hasApiData && customers && customers.length > 0) {
    // 1. Authoritative API customers from server
    customers.forEach((c) => {
      const key = getCustomerDedupKey(c);
      const ts = getCustomerTimestamp(c);
      const timeDisplay = formatArrivalTime(c) || c.timeStr || c.time || 'आज';
      const wtNum = Number(c.weightKg || c.totalWeightKg || parseFloat(c.weight) || 0);
      const pendNum = Number(c.pendingBalance !== undefined ? c.pendingBalance : (c.isPending ? 1 : 0));
      const isPend = pendNum > 0 || c.isPending === true || c.amount === 'बाकी';
      const meta = resolveCategoryMeta(c.itemType || c.categoryKey, c.lastMilledItem || c.category || c.itemLabel);

      custMap.set(key, {
        ...c,
        id: c.id || c.customerId || c._id,
        customerId: c.customerId || c.id || c._id,
        name: c.name || c.customerName,
        village: c.village || 'ग्राम',
        phone: c.phone || '',
        category: (c.category && c.category !== 'आटा पिसाई') ? c.category : meta.name,
        categoryKey: (c.categoryKey && c.categoryKey !== 'atta') ? c.categoryKey : meta.key,
        weight: c.weight || `${formatCleanNum(wtNum)} KG`,
        weightKg: wtNum,
        amount: isPend ? (pendNum > 0 ? `₹${formatCleanNum(pendNum)} बाकी` : 'बाकी') : 'चुकाया',
        isPending: isPend,
        pendingBalance: pendNum,
        timestamp: ts,
        orderIndex: ts,
        timeDisplay,
      });
    });
  }

  // 2. Only merge unsynced local draft customers added offline/in-session
  (contextCustomers || [])
    .filter((c) => c && (c.needsSync || String(c.id || c._id || '').startsWith('cust_')))
    .forEach((c) => {
    const key = getCustomerDedupKey(c);
    const lastMilled = (c.lastMilledItem || c.lastItemMilled || (c.history && c.history[0]?.itemLabel) || (c.history && c.history[0]?.item) || '').toString();
    const meta = resolveCategoryMeta(c.itemType, lastMilled);

    const wtNum = Number(c.lastMilledWeight || c.totalPisaiKg || c.weightKg || (c.history && (c.history[0]?.weightKg || c.history[0]?.weight)) || 0);
    const pendNum = Number(c.pendingBalance) || 0;
    const paidNum = Number(c.paidAmount || c.paid || 0);
    const totBill = Number(c.totalBill || (pendNum + paidNum));
    const ts = getCustomerTimestamp(c);
    const timeDisplay = formatArrivalTime(c) || 'आज';

    const existing = custMap.get(key);
    if (!existing) {
      custMap.set(key, {
        id: c.id || c.customerId || c._id || `cust_${Date.now()}`,
        customerId: c.customerId || c.id || c._id,
        name: c.name || c.customerName,
        village: c.village || 'ग्राम',
        phone: c.phone || '',
        category: meta.name,
        categoryKey: meta.key,
        weight: wtNum > 0 ? `${formatCleanNum(wtNum)} KG` : '',
        weightKg: wtNum,
        amount: pendNum > 0 ? `₹${formatCleanNum(pendNum)} बाकी` : 'चुकाया',
        isPending: pendNum > 0,
        pendingBalance: pendNum,
        paid: paidNum,
        totalBill: totBill,
        totalOrdersCount: c.totalOrdersCount || (c.history ? c.history.length : 1),
        history: c.history || [],
        createdAt: c.createdAt,
        lastVisitDate: c.lastVisitDate,
        timestamp: ts,
        orderIndex: ts,
        timeDisplay,
      });
    } else {
      if (pendNum > (existing.pendingBalance || 0)) {
        existing.pendingBalance = pendNum;
        existing.amount = `₹${formatCleanNum(pendNum)} बाकी`;
        existing.isPending = true;
      }
      if (wtNum > (existing.weightKg || 0)) {
        existing.weightKg = wtNum;
        existing.weight = `${formatCleanNum(wtNum)} KG`;
      }
    }
  });

  const effectiveCustomers = Array.from(custMap.values());

  // SORT BY ARRIVAL SEQUENCE:
  // 'first_come': जो ग्राहक पहले आया वो सबसे ऊपर (#1, #2, #3...)
  // 'latest' (DEFAULT): नया ग्राहक ऊपर
  effectiveCustomers.sort((a, b) => {
    const tokA = a.tokenNumber ? parseInt(a.tokenNumber, 10) : NaN;
    const tokB = b.tokenNumber ? parseInt(b.tokenNumber, 10) : NaN;
    if (!isNaN(tokA) && !isNaN(tokB) && tokA !== tokB) {
      return sortOrder === 'first_come' ? tokA - tokB : tokB - tokA;
    }
    const timeA = a.timestamp || getCustomerTimestamp(a) || 0;
    const timeB = b.timestamp || getCustomerTimestamp(b) || 0;
    if (sortOrder === 'latest') {
      if (timeA && timeB && timeA !== timeB) return timeB - timeA;
      return (b.orderIndex || 0) - (a.orderIndex || 0);
    } else {
      if (timeA && timeB && timeA !== timeB) return timeA - timeB;
      return (a.orderIndex || 0) - (b.orderIndex || 0);
    }
  });

  // Live real-time category counts strictly matching current customers on screen
  const getCategoryCount = (catKey) => {
    const apiCount = (hasApiData && categoryCounts && categoryCounts[catKey] !== undefined)
      ? Number(categoryCounts[catKey]) || 0
      : 0;
    const localCount = effectiveCustomers.filter(c => c.categoryKey === catKey).length;
    return Math.max(apiCount, localCount);
  };
  
  // Total customer count: takes maximum of server DB, context stats and live merged records so it never underreports
  const totalCount = Math.max(
    Number(totalDbCustomers) || 0,
    Number(stats?.totalCustomers) || 0,
    effectiveCustomers.length
  );

  // Filtered customer list (Search by Name, Village, Mobile Number, or Category)
  const filteredCustomers = effectiveCustomers.filter(c => {
    // Category filter
    if (selectedCategory && c.categoryKey !== selectedCategory) {
      return false;
    }
    // Search filter (name, village, mobile number, category)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const cleanDigitsQ = q.replace(/\D/g, '');
      const matchName = (c.name || '').toLowerCase().includes(q);
      const matchVillage = (c.village || '').toLowerCase().includes(q);
      const matchCat = (c.category || '').toLowerCase().includes(q);

      const rawPhone = (c.phone || '').toString();
      const cleanPhone = rawPhone.replace(/\D/g, '');
      const matchPhone = (cleanDigitsQ.length > 0 && cleanPhone.includes(cleanDigitsQ)) || rawPhone.toLowerCase().includes(q);

      return matchName || matchVillage || matchCat || matchPhone;
    }
    return true;
  });

  const handleVoiceSearch = () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {}
    SpeechService.speak('ग्राहक का नाम, गाँव या मोबाइल नंबर बोलें...');
  };

  const handleCategoryPress = (catKey) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {}
    if (selectedCategory === catKey) {
      setSelectedCategory(null); // Toggle off if clicked again
    } else {
      setSelectedCategory(catKey);
    }
  };

  const handleCustomerPress = (customer) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (e) {}
    navigation.navigate('CustomerDashboard', {
      customerId: customer.customerId || customer.id,
      customer: {
        id: customer.customerId || customer.id,
        name: customer.name,
        village: customer.village,
        phone: customer.phone,
        category: customer.category,
        weight: customer.weight,
        weightKg: customer.weightKg || parseFloat(customer.weight) || 0,
        totalBill: Number(customer.totalBill || customer.totalAmount) || (Number(customer.pendingBalance || 0) + Number(customer.paid || 0)) || (Number(customer.weightKg || customer.weight || 0) * (Number(customer.ratePerKg || customer.rate) || 4)) || 0,
        totalBilled: Number(customer.totalBilled || customer.totalBill || customer.totalAmount) || (Number(customer.pendingBalance || 0) + Number(customer.paid || 0)) || (Number(customer.weightKg || customer.weight || 0) * (Number(customer.ratePerKg || customer.rate) || 4)) || 0,
        pendingBalance: Number(customer.pendingBalance) || 0,
        paid: Number(customer.paid || customer.totalPaid || customer.amountPaid) || 0,
        totalPaid: Number(customer.paid || customer.totalPaid || customer.amountPaid) || 0,
        totalWeightMilledKg: customer.weightKg || parseFloat(customer.weight) || 0,
        totalOrdersCount: customer.totalOrdersCount || 1,
        history: customer.history || [],
      },
    });
  };

  const handleTabPress = (tabId) => {
    if (tabId === 'home') navigation.navigate('Home');
    else if (tabId === 'khata') {
      // Already on customer dashboard, clear filters
      setSelectedCategory(null);
      setSearchQuery('');
    } else if (tabId === 'bill') navigation.navigate('BillPrint', { customerId: 'c1' });
    else if (tabId === 'history') navigation.navigate('DeliveryHistory');
    else if (tabId === 'settings') navigation.navigate('Settings');
  };

  return (
    <View style={styles.screenContainer}>
      <StatusBar style="dark" translucent backgroundColor="transparent" />

      {/* Main Layout Area */}
      <View style={[styles.mainLayout, { paddingTop: topSafePadding }]}>

        {/* ── 1. HEADER (Compact & Perfectly Aligned) ── */}
        <View style={styles.headerRow}>
          {/* Left: Hamburger menu */}
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => navigation.goBack()}
            style={styles.hamburgerButton}
            accessibilityLabel="वापस जाएं"
          >
            <HamburgerMenuIcon />
          </TouchableOpacity>

          {/* Center-Left: Logo & Titles */}
          <View style={styles.headerCenter}>
            <Image
              source={customerLogoImg}
              style={styles.headerLogoImg}
              resizeMode="contain"
            />
            <View style={styles.headerTitleColumn}>
              <Text style={styles.headerMainTitle}>{isEnglish ? 'Total Customers' : 'कुल ग्राहक'}</Text>
              <Text style={styles.headerSubtitle}>{isEnglish ? "Today's complete customer records" : 'आज के ग्राहकों का पूरा रिकॉर्ड'}</Text>
            </View>
          </View>

          {/* Right: Calendar icon inside light green rounded container */}
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setCalendarModalVisible(true)}
            style={styles.calendarButton}
            accessibilityLabel="तारीख चुनें"
          >
            <Image
              source={customerCalBtnImg}
              style={styles.calendarBtnImg}
              resizeMode="contain"
            />
          </TouchableOpacity>
        </View>

        {/* Scrollable Content (Single scrollable container) */}
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#15803D']}
              tintColor="#15803D"
            />
          }
        >
          {/* ── 2. SEARCH BOX (Search by Name, Village, or Mobile Number) ── */}
          <View style={styles.searchBoxContainer}>
            <SearchMagnifierIcon />
            <TextInput
              style={styles.searchInput}
              placeholder={isEnglish ? 'Search by name, village or mobile...' : 'नाम, गाँव या मोबाइल नंबर से खोजें...'}
              placeholderTextColor="#778294"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={handleVoiceSearch}
              style={styles.micButton}
              accessibilityLabel="वॉइस सर्च"
            >
              <MicrophoneGreenIcon />
            </TouchableOpacity>
          </View>

          {/* ── 3. TOTAL CUSTOMER CARD (Large White Card) ── */}
          <View style={styles.totalCustomerCard}>
            <View style={styles.totalCardLeft}>
              <Text style={styles.totalCardLabel}>{isEnglish ? 'Total Customers' : 'कुल ग्राहक'}</Text>
              <Text style={styles.totalCardCountLarge}>{totalCount} {isEnglish ? 'Customers' : 'ग्राहक'}</Text>
            </View>
            <Image
              source={iconUsersGroupImg}
              style={styles.totalUsersIconImg}
              resizeMode="contain"
            />
          </View>

          {/* ── 4. MILLING CATEGORY SECTION ("पिसाई के अनुसार ग्राहक") ── */}
          <View style={styles.sectionHeadingRow}>
            <View style={styles.sectionHeadingLeft}>
              <View style={styles.verticalGreenBar} />
              <Text style={styles.sectionHeadingTitle}>{isEnglish ? 'Customers by Milling' : 'पिसाई के अनुसार ग्राहक'}</Text>
            </View>
            <View style={styles.scrollHintRow}>
              <Text style={styles.scrollHintText}>{isEnglish ? 'Scroll right ➔' : 'दाएं स्क्रॉल करें ➔'}</Text>
            </View>
          </View>

          {/* Horizontal Scrollable Category Cards (All 9 Milling Services) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryScrollContainer}
            style={styles.categoryScrollView}
          >
            {ALL_MILLING_CATEGORIES.map((cat) => {
              const isSelected = selectedCategory === cat.key;
              const count = getCategoryCount(cat.key);
              return (
                <TouchableOpacity
                  key={cat.key}
                  activeOpacity={0.85}
                  onPress={() => handleCategoryPress(cat.key)}
                  style={[
                    styles.categoryScrollCard,
                    isSelected && styles.categoryScrollCardSelected,
                  ]}
                >
                  <Text style={[styles.categoryNameText, isSelected && styles.categoryNameTextSelected]} numberOfLines={1}>
                    {cat.icon} {isEnglish ? localizeItemName(cat.name, language) : cat.name}
                  </Text>
                  <Text style={[styles.categoryCountNumber, isSelected && styles.categoryCountNumberSelected]}>
                    {count}
                  </Text>
                  <Text style={styles.categorySubText}>{isEnglish ? 'Customers' : 'ग्राहक'}</Text>
                  <View style={styles.btnDekheWrapper}>
                    <View style={[styles.btnDekhePill, isSelected && styles.btnDekhePillSelected]}>
                      <Text style={styles.btnDekheText}>
                        {isSelected ? (isEnglish ? 'Clear' : 'हटाएं') : (isEnglish ? 'View' : 'देखें')}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* ── 5. CUSTOMER LIST SECTION ("ग्राहक सूची") ── */}
          <View style={styles.sectionHeadingRow}>
            <View style={styles.sectionHeadingLeft}>
              <View style={styles.verticalGreenBar} />
              <Text style={styles.sectionHeadingTitle}>{isEnglish ? 'Customer List' : 'ग्राहक सूची'}</Text>
            </View>

            <View style={styles.sectionHeadingActions}>
              {/* 1-Tap Sequence Sort Toggle Button: 'नए पहले (ऊपर)' vs 'पुराने से नया' */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  try { Haptics.selectionAsync(); } catch (e) {}
                  setSortOrder(prev => prev === 'latest' ? 'first_come' : 'latest');
                }}
                style={styles.sortTogglePill}
              >
                <Text style={styles.sortToggleText}>
                  {sortOrder === 'latest' ? (isEnglish ? '⚡ Newest first' : '⚡ नए पहले (ऊपर)') : (isEnglish ? '⏱️ Oldest first' : '⏱️ पुराने से नया')}
                </Text>
              </TouchableOpacity>

              {/* Show All Reset Button when filter is active */}
              {selectedCategory && (
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => setSelectedCategory(null)}
                  style={styles.resetFilterButton}
                >
                  <Text style={styles.resetFilterText}>{isEnglish ? 'All (✕)' : 'सभी (✕)'}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Customer Horizontal Cards */}
          <View style={styles.customerListContainer}>
            {filteredCustomers.length === 0 ? (
              <View style={styles.emptyListContainer}>
                <Text style={styles.emptyListText}>{isEnglish ? 'No customer records found' : 'कोई ग्राहक रिकॉर्ड नहीं मिला'}</Text>
              </View>
            ) : (
              filteredCustomers.map((cust, index) => (
                <TouchableOpacity
                  key={cust.id || cust._id || cust.customerId || `cust_${index}`}
                  activeOpacity={0.8}
                  onPress={() => handleCustomerPress(cust)}
                  style={styles.customerCard}
                >
                  {/* Left: Token Badge + Customer Name · गाँव: Village */}
                  <View style={styles.custLeftCol}>
                    <View style={styles.custNameHeaderRow}>
                      <View style={styles.tokenPill}>
                        <Text style={styles.tokenPillText}>#{index + 1}</Text>
                      </View>
                      <Text style={styles.custNameText} numberOfLines={1}>
                        {cust.name}
                        <Text style={styles.custVillageText}> · {isEnglish ? 'Village:' : 'गाँव:'} {cust.village}</Text>
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 3, flexWrap: 'wrap' }}>
                      {cust.phone ? (
                        <Text style={styles.custTimeSubText}>📞 {cust.phone}  </Text>
                      ) : null}
                      <Text style={[styles.custTimeSubText, { color: '#047857', fontWeight: '700' }]}>
                        🔄 {cust.totalOrdersCount || (cust.history ? cust.history.length : 1)} {isEnglish ? 'Visits' : 'बार आए'}
                      </Text>
                      {cust.timeDisplay ? (
                        <Text style={styles.custTimeSubText}> • 🕒 {localizeTimeStr(cust.timeDisplay, language)}</Text>
                      ) : null}
                    </View>
                  </View>

                  {/* Middle: Category · Weight */}
                  <View style={styles.custMidCol}>
                    <Text style={styles.custCategoryText} numberOfLines={1}>
                      {localizeItemName(cust.category, language)} · {cust.weight}
                    </Text>
                  </View>

                  {/* Right: Amount or बाकी */}
                  <View style={styles.custRightCol}>
                    <Text
                      style={[
                        styles.custAmountText,
                        cust.isPending && styles.custPendingText,
                      ]}
                    >
                      {cust.isPending ? `₹${formatCleanNum(cust.pendingBalance)} ${isEnglish ? 'Due' : 'बाकी'}` : (isEnglish ? 'Paid' : 'चुकाया')}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>

          {/* Clean seamless spacing before bottom navigation dock */}
          <View style={{ height: 32 }} />
        </ScrollView>

        {/* ── 6. BOTTOM NAVIGATION DOCK (Home | Customer | Bill | Settings) ── */}
        <BottomDock activeTab="khata" onTabPress={handleTabPress} />
      </View>

      {/* ── INTERACTIVE VISUAL CALENDAR MODAL ── */}
      <ChakkiCalendarModal
        visible={calendarModalVisible}
        onClose={() => setCalendarModalVisible(false)}
        onSelectDate={handleSelectCalendarDate}
        initialPeriod={selectedDateKey}
      />
    </View>
  );
};

// ─── STYLESHEET ─────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: '#F0FAEF', // Very light mint green background (#F0FAEF)
  },
  mainLayout: {
    flex: 1,
    backgroundColor: '#F0FAEF',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 16,
  },

  // 1. Header Styles
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#F0FAEF',
  },
  hamburgerButton: {
    width: 36,
    height: 36,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerLogoImg: {
    width: 44,
    height: 44,
    marginRight: 10,
  },
  headerTitleColumn: {
    justifyContent: 'center',
  },
  headerMainTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#14233B', // Primary text Dark Navy Blue
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 13,
    fontWeight: '400',
    color: '#778294',
    marginTop: 1,
  },
  calendarButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarBtnImg: {
    width: 42,
    height: 42,
  },

  // 2. Search Box Styles
  searchBoxContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E6F5E8', // Light green background
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C9DED0', // Thin green border
    paddingHorizontal: 14,
    height: 48,
    marginVertical: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: '#14233B',
    paddingHorizontal: 10,
    height: '100%',
  },
  micButton: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // 3. Total Customer Card Styles (Large White Card)
  totalCustomerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#C9DED0',
    paddingHorizontal: 18,
    paddingVertical: 16,
    marginVertical: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1.5,
  },
  totalCardLeft: {
    flex: 1,
  },
  totalCardLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#14233B',
    marginBottom: 4,
  },
  totalCardCountLarge: {
    fontSize: 32,
    fontWeight: '800',
    color: '#14233B', // Main visual focus
    letterSpacing: -0.5,
  },
  totalUsersIconImg: {
    width: 44,
    height: 36,
  },

  // 4. Section Heading Styles
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 10,
  },
  sectionHeadingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  sectionHeadingActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sortTogglePill: {
    backgroundColor: '#E6F5E8',
    borderColor: '#28A66F',
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    marginRight: 6,
  },
  sortToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#159B58',
  },
  verticalGreenBar: {
    width: 3.5,
    height: 18,
    backgroundColor: '#28A66F', // Accent Green
    borderRadius: 2,
    marginRight: 8,
  },
  sectionHeadingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#14233B',
    flex: 1,
  },
  resetFilterButton: {
    backgroundColor: '#D1E7D8',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  resetFilterText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#159B58',
  },

  // 5. Category Horizontal Scroll Styles
  scrollHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 4,
  },
  scrollHintText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#15803D',
  },
  categoryScrollView: {
    marginBottom: 8,
  },
  categoryScrollContainer: {
    paddingHorizontal: 16,
    paddingVertical: 3,
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryScrollCard: {
    width: 132,
    height: 110,
    backgroundColor: '#E6F5E8', // Light mint green card background
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C9DED0',
    padding: 12,
    marginRight: 10,
    position: 'relative',
    justifyContent: 'flex-start',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.02,
    shadowRadius: 3,
    elevation: 1,
  },
  categoryScrollCardSelected: {
    borderColor: '#15803D',
    borderWidth: 2,
    backgroundColor: '#DCFCE7',
    shadowColor: '#15803D',
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 3,
  },
  categoryNameText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#14233B',
    marginBottom: 2,
  },
  categoryNameTextSelected: {
    color: '#15803D',
  },
  categoryCountNumber: {
    fontSize: 22,
    fontWeight: '700',
    color: '#14233B',
  },
  categoryCountNumberSelected: {
    color: '#15803D',
  },
  categorySubText: {
    fontSize: 12.5,
    fontWeight: '400',
    color: '#778294',
    marginTop: -2,
  },
  btnDekheWrapper: {
    position: 'absolute',
    right: 10,
    bottom: 10,
  },
  btnDekhePill: {
    backgroundColor: '#28A66F', // Accent Green button
    borderRadius: 12,
    paddingVertical: 3.5,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDekhePillSelected: {
    backgroundColor: '#DC2626', // Red 'हटाएं' button when active
  },
  btnDekheText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },

  // 6. Customer List Styles
  customerListContainer: {
    marginTop: 4,
    marginBottom: 10,
  },
  customerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C9DED0',
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  custLeftCol: {
    flex: 1.3,
  },
  custNameHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
  },
  tokenPill: {
    backgroundColor: '#E8F5E9',
    borderColor: '#A5D6A7',
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
    marginRight: 5,
    alignSelf: 'center',
  },
  tokenPillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1B5E20',
  },
  custNameText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#14233B',
    flexShrink: 1,
  },
  custVillageText: {
    fontSize: 12,
    fontWeight: '400',
    color: '#778294',
  },
  custTimeSubText: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#778294',
    marginTop: 2,
    marginLeft: 1,
  },
  custMidCol: {
    flex: 1.1,
    paddingHorizontal: 6,
  },
  custCategoryText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#334155',
  },
  custRightCol: {
    width: 65,
    alignItems: 'flex-end',
  },
  custAmountText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#14233B',
  },
  custPendingText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#778294', // 'बाकी' in soft grey/amber
  },
  emptyListContainer: {
    padding: 24,
    alignItems: 'center',
  },
  emptyListText: {
    fontSize: 14,
    color: '#778294',
  },

  // Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 6,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#14233B',
  },
  modalCloseText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#778294',
    padding: 4,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C9DED0',
    marginBottom: 8,
  },
  presetRowSelected: {
    backgroundColor: '#E6F5E8',
    borderColor: '#28A66F',
  },
  presetLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#14233B',
  },
  presetLabelSelected: {
    color: '#28A66F',
    fontWeight: '700',
  },
  presetDate: {
    fontSize: 12,
    fontWeight: '500',
    color: '#778294',
  },
  modalDoneButton: {
    backgroundColor: '#28A66F',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  modalDoneButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});

// ─── ICON STYLES ────────────────────────────────────────────────────────────
const iconStyles = StyleSheet.create({
  hamburgerContainer: {
    width: 22,
    height: 14,
    justifyContent: 'space-between',
  },
  hamburgerBar: {
    height: 2.4,
    backgroundColor: '#14233B',
    borderRadius: 2,
  },

  searchIconWrapper: {
    width: 20,
    height: 20,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchCircle: {
    width: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: 2,
    borderColor: '#778294',
  },
  searchHandle: {
    position: 'absolute',
    right: 1,
    bottom: 2,
    width: 5,
    height: 2,
    backgroundColor: '#778294',
    transform: [{ rotate: '45deg' }],
  },

  micContainer: {
    width: 18,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micCapsule: {
    width: 8,
    height: 12,
    borderRadius: 4,
    backgroundColor: '#28A66F',
  },
  micStand: {
    width: 12,
    height: 5,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    borderWidth: 1.6,
    borderColor: '#28A66F',
    borderTopWidth: 0,
    marginTop: -2,
  },
  micBase: {
    width: 6,
    height: 1.8,
    backgroundColor: '#28A66F',
    borderRadius: 1,
    marginTop: 1,
  },
});

export default TotalCustomerDashboardScreen;

