import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { notificationAsync, NotificationFeedbackType } from '../utils/haptics';

let isVoiceEnabled = true;

// Preload saved preference on startup
AsyncStorage.getItem('@chakki_voice_alerts')
  .then((val) => {
    if (val !== null) {
      isVoiceEnabled = val === 'true';
    }
  })
  .catch(() => {});

export const SpeechService = {
  // Check if voice is active
  isEnabled() {
    return isVoiceEnabled;
  },

  // Toggle or explicitly set voice on/off and persist
  async setEnabled(enabled) {
    isVoiceEnabled = Boolean(enabled);
    try {
      await AsyncStorage.setItem('@chakki_voice_alerts', String(isVoiceEnabled));
    } catch (e) {}
    if (!isVoiceEnabled) {
      this.stop();
    }
    return isVoiceEnabled;
  },

  // Speak Hindi confirmation message loudly and clearly (only if enabled)
  speak(text) {
    if (!isVoiceEnabled) return;
    try {
      Speech.speak(text, {
        language: 'hi-IN',
        pitch: 1.0,
        rate: 0.9,
      });
    } catch (err) {
      console.warn('Speech error:', err);
    }
  },

  // When Green button (Cash Paid) is pressed
  announceCashReceived(customerName, amount) {
    if (!isVoiceEnabled) return;
    try {
      notificationAsync(NotificationFeedbackType.Success).catch(() => {});
      this.speak(`${customerName} से ${amount} रुपये नकद प्राप्त हुए।`);
    } catch (e) {}
  },

  // When Red button (Udhar / Credit) is pressed
  announceDebtRecorded(customerName, amount) {
    if (!isVoiceEnabled) return;
    try {
      notificationAsync(NotificationFeedbackType.Warning).catch(() => {});
      this.speak(`${customerName} के खाते में ${amount} रुपये उधार दर्ज हो गए हैं।`);
    } catch (e) {}
  },

  // Stop speaking immediately
  stop() {
    try {
      Speech.stop();
    } catch (e) {}
  },
};

export default SpeechService;
