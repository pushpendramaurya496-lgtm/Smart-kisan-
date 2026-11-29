import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  Dimensions,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useChakki } from '../context/ChakkiContext';
import { AuthApiService } from '../services/authApiService';
import { formatDobInput, getDobPreview } from '../utils/dateFormatter';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const isTablet = SCREEN_WIDTH >= 600;

// High-resolution branding header
const headerScenicImg = require('../../assets/images/language_header_hd.jpg');

export const LoginPhoneScreen = ({ navigation }) => {
  const { t, syncLoggedInUser, language } = useChakki();
  const insets = useSafeAreaInsets();

  // Mode: 'login' | 'register'
  const [authMode, setAuthMode] = useState('login');
  const [phone, setPhone] = useState('');
  const [mpin, setMpin] = useState('');
  const [dob, setDob] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const dobPreview = getDobPreview(dob, language);

  const handleDobChange = (text) => {
    if (errorMsg) setErrorMsg('');
    const formatted = formatDobInput(text, dob);
    setDob(formatted);
  };

  // 1. Direct PIN Login
  const handleLoginWithPin = async () => {
    const cleanPhone = phone.trim().replace(/\D/g, '');
    const cleanPin = mpin.trim().replace(/\D/g, '');

    if (cleanPhone.length !== 10) {
      setErrorMsg('कृपया 10 अंकों का सही मोबाइल नंबर दर्ज करें');
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } catch (e) {}
      return;
    }

    if (cleanPin.length !== 4) {
      setErrorMsg('सुरक्षा PIN ठीक 4 अंकों का होना चाहिए');
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } catch (e) {}
      return;
    }

    // Save login phone immediately
    try {
      await AsyncStorage.setItem('@chakki_login_phone', cleanPhone);
    } catch (e) {}

    setErrorMsg('');
    setLoading(true);

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {}

    try {
      const data = await AuthApiService.loginWithPin(cleanPhone, cleanPin);
      setLoading(false);

      if (data.token) {
        await AuthApiService.saveAuthSession(data.token, data.user, cleanPhone);
        if (syncLoggedInUser) {
          await syncLoggedInUser(data.user, data.token, cleanPhone);
        }
      }

      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (e) {}

      navigation.replace('Home');
    } catch (err) {
      setLoading(false);
      setErrorMsg(err.message || 'गलत PIN! कृपया पुनः प्रयास करें');
    }
  };

  // 2. New User Registration with PIN & DOB
  const handleRegisterWithPin = async () => {
    const cleanPhone = phone.trim().replace(/\D/g, '');
    const cleanPin = mpin.trim().replace(/\D/g, '');
    const rawDobDigits = dob.replace(/\D/g, '');

    if (cleanPhone.length !== 10) {
      setErrorMsg(language === 'en' ? 'Please enter a valid 10-digit mobile number' : 'कृपया 10 अंकों का सही मोबाइल नंबर दर्ज करें');
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } catch (e) {}
      return;
    }

    if (cleanPin.length !== 4) {
      setErrorMsg(language === 'en' ? 'Security PIN must be exactly 4 digits' : 'सुरक्षा PIN ठीक 4 अंकों का होना चाहिए');
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } catch (e) {}
      return;
    }

    if (!rawDobDigits || rawDobDigits.length < 6) {
      setErrorMsg(
        language === 'en'
          ? 'Please enter your Date of Birth (DD / MM / YYYY)'
          : 'सुरक्षा के लिए अपनी सही जन्म तिथि दर्ज करें (उदा. 18 / 05 / 2005)'
      );
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } catch (e) {}
      return;
    }

    setErrorMsg('');
    setLoading(true);

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {}

    try {
      // Pass clean formatted date e.g. "18/05/2005"
      const cleanDob = dob.replace(/\s+/g, '');
      const data = await AuthApiService.registerWithPin(cleanPhone, cleanPin, cleanDob);
      setLoading(false);

      if (data.token) {
        await AuthApiService.saveAuthSession(data.token, data.user, cleanPhone);
        if (syncLoggedInUser) {
          await syncLoggedInUser(data.user, data.token, cleanPhone);
        }
      }

      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (e) {}

      // If new profile, go to Owner Profile Setup
      navigation.navigate('OwnerProfile', {
        token: data.token,
        phone: cleanPhone,
      });
    } catch (err) {
      setLoading(false);
      setErrorMsg(err.message || 'खाता बनाने में त्रुटि हुई। पुनः प्रयास करें');
    }
  };

  // 3. User taps "Forgot PIN?"
  const handleForgotPinPress = () => {
    const cleanPhone = phone.trim().replace(/\D/g, '');
    navigation.navigate('ResetPin', { phone: cleanPhone });
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar style="dark" translucent backgroundColor="transparent" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom || 0, 20) + 24,
        }}
      >
        {/* 1. Top Scenic Branding Header */}
        <View style={styles.headerContainer}>
          <Image source={headerScenicImg} style={styles.headerImage} resizeMode="cover" />
        </View>

        <View style={styles.scrollContent}>
          {/* 1.1 Language Switcher Pill */}
          <View style={styles.topLangRow}>
            <TouchableOpacity
              style={styles.langPillButton}
              onPress={() => {
                try {
                  Haptics.selectionAsync();
                } catch (e) {}
                navigation.navigate('LanguageSelect');
              }}
              activeOpacity={0.75}
            >
              <Text style={styles.langPillText}>
                🌐 {language === 'en' ? 'English (Change / बदलें)' : 'भाषा: हिंदी (बदलें)'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* 2. Login Mode Tabs (Login vs Register) */}
          <View style={styles.tabsContainer}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                setAuthMode('login');
                setErrorMsg('');
              }}
              style={[styles.tabButton, authMode === 'login' && styles.tabButtonActive]}
            >
              <Text style={[styles.tabText, authMode === 'login' && styles.tabTextActive]}>
                {language === 'en' ? '🔑 Login with PIN' : '🔑 PIN से लॉगिन'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                setAuthMode('register');
                setErrorMsg('');
              }}
              style={[styles.tabButton, authMode === 'register' && styles.tabButtonActive]}
            >
              <Text style={[styles.tabText, authMode === 'register' && styles.tabTextActive]}>
                {language === 'en' ? '✨ Create Account' : '✨ नया खाता बनाएं'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* 3. Title & Subtitle */}
          <Text style={styles.mainTitle}>
            {authMode === 'login'
              ? (language === 'en' ? 'Log In to Mill Account' : 'चक्की खाता लॉगिन करें')
              : (language === 'en' ? 'Create New Mill Account' : 'नया चक्की खाता बनाएं')}
          </Text>
          <Text style={styles.subtitle}>
            {authMode === 'login'
              ? (language === 'en'
                  ? 'Enter mobile number and 4-digit security PIN'
                  : 'अपना मोबाइल नंबर और 4-अंकीय सुरक्षा PIN दर्ज करें')
              : (language === 'en'
                  ? 'Set mobile number, 4-digit PIN & Date of Birth (DOB)'
                  : 'अपना नंबर, 4-अंकीय PIN और सुरक्षा के लिए जन्म तिथि (DOB) सेट करें')}
          </Text>

          {/* 4. Phone Number Input Box */}
          <Text style={styles.fieldLabel}>
            {language === 'en' ? 'Mobile Number' : 'मोबाइल नंबर (Mobile Number)'}
          </Text>
          <View style={styles.inputWrapper}>
            <View style={styles.countryBadge}>
              <Text style={styles.flagEmoji}>🇮🇳</Text>
              <Text style={styles.countryCode}>+91</Text>
              <View style={styles.verticalDivider} />
            </View>

            <TextInput
              style={styles.textInput}
              placeholder={language === 'en' ? '10-digit mobile number' : '10 अंकों का मोबाइल नंबर'}
              placeholderTextColor="#94A3B8"
              keyboardType="phone-pad"
              maxLength={10}
              value={phone}
              onChangeText={(text) => {
                setPhone(text);
                if (errorMsg) setErrorMsg('');
              }}
            />
          </View>

          {/* 5. MPIN Input Box */}
          <View style={styles.pinSection}>
            <View style={styles.pinLabelRow}>
              <Text style={styles.fieldLabel}>
                {authMode === 'login'
                  ? (language === 'en' ? '4-Digit Security PIN' : '4-अंकीय सुरक्षा PIN')
                  : (language === 'en' ? 'Create 4-Digit Security PIN' : '4-अंकीय नया PIN बनाएं')}
              </Text>

              {/* Forgot PIN Link (Only on Login mode) */}
              {authMode === 'login' && (
                <TouchableOpacity
                  onPress={handleForgotPinPress}
                  activeOpacity={0.7}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.forgotPinLink}>
                    {language === 'en' ? 'Forgot PIN?' : 'पिन भूल गए? (Forgot PIN)'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.pinInputWrapper}>
              <TextInput
                style={styles.pinTextInput}
                placeholder="उदा. 1234"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={4}
                secureTextEntry
                value={mpin}
                onChangeText={(text) => {
                  setMpin(text);
                  if (errorMsg) setErrorMsg('');
                }}
              />
            </View>
          </View>

          {/* 6. Date of Birth Input Box (Only for Registration) */}
          {authMode === 'register' && (
            <View style={styles.pinSection}>
              <Text style={styles.fieldLabel}>
                {language === 'en' ? 'Date of Birth (DOB)' : 'जन्म तिथि (Date of Birth / DOB)'}
              </Text>
              <View style={styles.dobInputWrapper}>
                <View style={styles.dobBadge}>
                  <Text style={styles.calendarIcon}>📅</Text>
                  <View style={styles.verticalDivider} />
                </View>

                <TextInput
                  style={styles.dobTextInput}
                  placeholder={language === 'en' ? 'DD / MM / YYYY' : 'दिन / माह / वर्ष (DD / MM / YYYY)'}
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  maxLength={14}
                  value={dob}
                  onChangeText={handleDobChange}
                />

                {dob.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setDob('')}
                    style={styles.clearDobBtn}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Text style={styles.clearDobText}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Live Formatted Date Preview Badge */}
              {dobPreview ? (
                <View style={styles.dobPreviewCard}>
                  <Text style={styles.dobPreviewText}>
                    ✅ {dobPreview}
                  </Text>
                </View>
              ) : null}

              <Text style={styles.dobNoteText}>
                {language === 'en'
                  ? '🛡️ If you ever forget your PIN, this Date of Birth will be used to recover it instantly.'
                  : '🛡️ कभी भी पिन भूलने पर आपकी इसी जन्म तिथि से 1 सेकंड में नया पिन बनेगा।'}
              </Text>
            </View>
          )}

          {/* Error Message */}
          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>⚠️ {errorMsg}</Text>
            </View>
          ) : null}

          {/* 7. Action Button */}
          {authMode === 'login' ? (
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={handleLoginWithPin}
              disabled={loading}
              style={[styles.actionButton, loading && styles.actionButtonDisabled]}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.actionButtonText}>
                  {language === 'en' ? 'Login with Security PIN →' : 'सुरक्षित PIN से लॉगिन करें →'}
                </Text>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              activeOpacity={0.88}
              onPress={handleRegisterWithPin}
              disabled={loading}
              style={[styles.actionButton, loading && styles.actionButtonDisabled]}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.actionButtonText}>
                  {language === 'en' ? 'Create Account & Start →' : 'खाता बनाएं और शुरू करें →'}
                </Text>
              )}
            </TouchableOpacity>
          )}

          {/* Bottom Switch Link */}
          <TouchableOpacity
            style={styles.bottomForgotLink}
            onPress={() => {
              setAuthMode(authMode === 'login' ? 'register' : 'login');
              setErrorMsg('');
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.bottomForgotText}>
              {authMode === 'login'
                ? (language === 'en' ? '✨ New user? Create an account' : '✨ नया खाता बनाना है? यहाँ क्लिक करें')
                : (language === 'en' ? '🔑 Already have an account? Log in' : '🔑 पहले से खाता है? यहाँ लॉगिन करें')}
            </Text>
          </TouchableOpacity>

          {/* Terms Notice */}
          <Text style={styles.termsText}>
            {language === 'en'
              ? 'Secure & Certified • Kisan Sathi - Chakki Smart AI'
              : (t('termsNotice') || 'सुरक्षित एवं प्रमाणित • किसान साथी - चक्की स्मार्ट AI')}
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFCF8',
  },
  headerContainer: {
    width: '100%',
    height: isTablet ? 260 : 205,
    overflow: 'hidden',
  },
  headerImage: {
    width: '100%',
    height: '100%',
  },
  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 14,
  },
  topLangRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 10,
  },
  langPillButton: {
    backgroundColor: '#EAF8EE',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  langPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#065F46',
  },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: '#EDF5EE',
    borderRadius: 24,
    padding: 4,
    marginBottom: 16,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 20,
  },
  tabButtonActive: {
    backgroundColor: '#0F5132',
    elevation: 2,
    shadowColor: '#0F5132',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  tabText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#334155',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  mainTitle: {
    fontSize: isTablet ? 26 : 22,
    fontWeight: '900',
    color: '#0E331B',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: isTablet ? 15 : 13.5,
    color: '#475569',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 20,
    lineHeight: 19,
    fontWeight: '500',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 6,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#00A844',
    paddingHorizontal: 14,
    height: 56,
    elevation: 2,
    shadowColor: '#004D25',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    marginBottom: 14,
  },
  countryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flagEmoji: {
    fontSize: 20,
    marginRight: 6,
  },
  countryCode: {
    fontSize: 16,
    fontWeight: '800',
    color: '#1E293B',
    marginRight: 8,
  },
  verticalDivider: {
    width: 1,
    height: 26,
    backgroundColor: '#CBD5E1',
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 1.5,
  },
  pinSection: {
    marginBottom: 14,
  },
  pinLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  forgotPinLink: {
    fontSize: 13,
    fontWeight: '800',
    color: '#DC2626',
    textDecorationLine: 'underline',
  },
  pinInputWrapper: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#00A844',
    paddingHorizontal: 16,
    height: 56,
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#004D25',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
  },
  pinTextInput: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 6,
  },
  dobInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#00A844',
    paddingHorizontal: 14,
    height: 56,
    elevation: 2,
    shadowColor: '#004D25',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
  },
  dobBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  calendarIcon: {
    fontSize: 20,
    marginRight: 8,
  },
  dobTextInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: 2,
  },
  clearDobBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  clearDobText: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '900',
  },
  dobPreviewCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  dobPreviewText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#065F46',
  },
  dobNoteText: {
    fontSize: 12,
    color: '#047857',
    marginTop: 6,
    lineHeight: 16,
    fontWeight: '600',
  },
  errorBox: {
    marginBottom: 12,
    backgroundColor: '#FEF2F2',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  errorText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
  },
  actionButton: {
    backgroundColor: '#004D1E',
    borderRadius: 28,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    elevation: 4,
    shadowColor: '#004D1E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  actionButtonDisabled: {
    opacity: 0.7,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '800',
  },
  bottomForgotLink: {
    alignSelf: 'center',
    marginTop: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  bottomForgotText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F5132',
    textDecorationLine: 'underline',
  },
  termsText: {
    fontSize: 11.5,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 18,
    lineHeight: 18,
  },
});
