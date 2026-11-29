import React, { useState, useEffect } from 'react';
import { View, StyleSheet, BackHandler, ActivityIndicator } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { useChakki } from '../context/ChakkiContext';
import { GetStartedScreen } from '../screens/GetStartedScreen';
import { LanguageSelectScreen } from '../screens/LanguageSelectScreen';
import { LoginPhoneScreen } from '../screens/LoginPhoneScreen';
import { OtpVerifyScreen } from '../screens/OtpVerifyScreen';
import { ResetPinScreen } from '../screens/ResetPinScreen';
import { OwnerProfileScreen } from '../screens/OwnerProfileScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { VoiceAssistantScreen } from '../screens/VoiceAssistantScreen';
import { GrahakKhataScreen } from '../screens/GrahakKhataScreen';
import { BillPrintScreen } from '../screens/BillPrintScreen';
import { NewEntryScreen } from '../screens/NewEntryScreen';
import { PickupDeliveryScreen } from '../screens/PickupDeliveryScreen';
import { CustomerDashboardScreen } from '../screens/CustomerDashboardScreen';
import { SettingsActivityScreen } from '../screens/SettingsActivityScreen';
import { EarningsDashboardScreen } from '../screens/EarningsDashboardScreen';
import { TodayMillingDashboardScreen } from '../screens/TodayMillingDashboardScreen';
import { TotalCustomerDashboardScreen } from '../screens/TotalCustomerDashboardScreen';
import { PendingBalanceDashboardScreen } from '../screens/PendingBalanceDashboardScreen';
import { DeliveryHistoryScreen } from '../screens/DeliveryHistoryScreen';
import { RateAppScreen } from '../screens/RateAppScreen';
import { AboutFounderScreen } from '../screens/AboutFounderScreen';

export const AppNavigator = () => {
  const { currentUser, loading } = useChakki();

  // Persistent Auth Session: If user already logged in / created account, open Home directly.
  // First time install or logged out users will start on LanguageSelect.
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!loading && history === null) {
      // Always show GetStarted splash screen first on every app open.
      // On "Get Started" button press, the GetStartedScreen will decide where to go
      // (Home if already logged in, LanguageSelect if new user).
      setHistory([{ name: 'GetStarted', params: {} }]);
    }
  }, [loading, currentUser, history]);

  const current = history && history.length > 0 ? history[history.length - 1] : { name: 'Home', params: {} };

  const navigation = {
    navigate: (name, params = {}) => {
      setHistory((prev) => (prev ? [...prev, { name, params }] : [{ name, params }]));
    },
    replace: (name, params = {}) => {
      setHistory([{ name, params }]);
    },
    goBack: () => {
      setHistory((prev) => (prev && prev.length > 1 ? prev.slice(0, -1) : prev));
    },
  };

  // Hardware Back Button (Android)
  useEffect(() => {
    const onBackPress = () => {
      if (history && history.length > 1) {
        navigation.goBack();
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [history]);

  // Loading Screen while verifying persisted user auth session
  if (loading || history === null) {
    return (
      <View style={[styles.container, styles.loadingCenter]}>
        <ActivityIndicator size="large" color="#16A34A" />
      </View>
    );
  }

  const renderScreen = () => {
    switch (current.name) {
      case 'GetStarted':
        return <GetStartedScreen navigation={navigation} route={{ params: current.params }} />;
      case 'LanguageSelect':
        return <LanguageSelectScreen navigation={navigation} route={{ params: current.params }} />;
      case 'LoginPhone':
        return <LoginPhoneScreen navigation={navigation} route={{ params: current.params }} />;
      case 'OtpVerify':
        return <OtpVerifyScreen navigation={navigation} route={{ params: current.params }} />;
      case 'ResetPin':
        return <ResetPinScreen navigation={navigation} route={{ params: current.params }} />;
      case 'OwnerProfile':
        return <OwnerProfileScreen navigation={navigation} route={{ params: current.params }} />;
      case 'Profile':
        return <ProfileScreen navigation={navigation} route={{ params: current.params }} />;
      case 'VoiceAssistant':
        return <VoiceAssistantScreen navigation={navigation} route={{ params: current.params }} />;
      case 'GrahakKhata':
        return <TotalCustomerDashboardScreen navigation={navigation} route={{ params: current.params }} />;
      case 'BillPrint':
        return <BillPrintScreen navigation={navigation} route={{ params: current.params }} />;
      case 'NewEntry':
        return <NewEntryScreen navigation={navigation} route={{ params: current.params }} />;
      case 'PickupDelivery':
        return <PickupDeliveryScreen navigation={navigation} route={{ params: current.params }} />;
      case 'CustomerDashboard':
        return <CustomerDashboardScreen navigation={navigation} route={{ params: current.params }} />;
      case 'Settings':
      case 'SettingsActivity':
        return <SettingsActivityScreen navigation={navigation} route={{ params: current.params }} />;
      case 'EarningsDashboard':
        return <EarningsDashboardScreen navigation={navigation} route={{ params: current.params }} />;
      case 'TodayMilling':
      case 'TodayMillingDashboard':
        return <TodayMillingDashboardScreen navigation={navigation} route={{ params: current.params }} />;
      case 'TotalCustomer':
      case 'TotalCustomerDashboard':
        return <TotalCustomerDashboardScreen navigation={navigation} route={{ params: current.params }} />;
      case 'PendingBalance':
      case 'BakiHisab':
      case 'PendingBalanceDashboard':
        return <PendingBalanceDashboardScreen navigation={navigation} route={{ params: current.params }} />;
      case 'DeliveryHistory':
      case 'History':
        return <DeliveryHistoryScreen navigation={navigation} route={{ params: current.params }} />;
      case 'RateApp':
      case 'RateAppScreen':
      case 'Rating':
        return <RateAppScreen navigation={navigation} route={{ params: current.params }} />;
      case 'AboutFounder':
      case 'About':
      case 'AboutScreen':
        return <AboutFounderScreen navigation={navigation} route={{ params: current.params }} />;
      case 'Home':
      default:
        return <HomeScreen navigation={navigation} route={{ params: current.params }} />;
    }
  };

  return (
    <NavigationContext.Provider value={navigation}>
      <View style={styles.container}>{renderScreen()}</View>
    </NavigationContext.Provider>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A2E14',
  },
  loadingCenter: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
});
