import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeAuth,
  getReactNativePersistence,
  getAuth,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export const firebaseConfig = {
  apiKey: 'AIzaSyByFS5sm1e7KDx72nj1gv2Ww5tEuVsCFb4',
  authDomain: 'kisan-sathi-17591.firebaseapp.com',
  projectId: 'kisan-sathi-17591',
  storageBucket: 'kisan-sathi-17591.firebasestorage.app',
  messagingSenderId: '635772695789',
  appId: '1:635772695789:web:65132e67f74cc3d33d48e4',
  measurementId: 'G-ZHETYRH700',
};

// Initialize Firebase App
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

let auth;
try {
  if (Platform.OS === 'web') {
    auth = getAuth(app);
  } else {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  }
} catch (e) {
  auth = getAuth(app);
}

export { app, auth };
export default app;
