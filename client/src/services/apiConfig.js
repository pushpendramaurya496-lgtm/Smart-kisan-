import { Platform, NativeModules } from 'react-native';

/**
 * Live Production Backend on Render (Ready for final APK deployment and 4G/Cellular access)
 */
export const PRODUCTION_API_URL = 'https://smart-kisan-66tu.onrender.com/api/v1';

/**
 * Development Mode:
 * false -> Production live Render backend (Production Level Enabled)
 */
export const IS_LOCAL_DEV = false;

/**
 * Resolves the primary Backend API URL
 */
export const getBaseApiUrl = () => {
  if (!IS_LOCAL_DEV) {
    return PRODUCTION_API_URL;
  }

  // 1. Web browser
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.hostname) {
      return `http://${window.location.hostname}:5000/api/v1`;
    }
    return 'http://localhost:5000/api/v1';
  }

  // 2. Physical device or emulator via Expo Metro
  try {
    const scriptURL = NativeModules?.SourceCode?.scriptURL;
    if (scriptURL) {
      const address = scriptURL.split('://')[1]?.split('/')[0];
      const host = address?.split(':')[0];
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        return `http://${host}:5000/api/v1`;
      }
    }
  } catch (e) {
    // fallback below
  }

  return PRODUCTION_API_URL;
};

export const API_BASE_URL = PRODUCTION_API_URL;

/**
 * Resilient Multi-Tier API Fetcher with Production Render as Primary:
 * 1. Calls PRODUCTION_API_URL (Render) with resilient timeout (12s for mobile 4G & cold starts).
 * 2. Connects to MongoDB Atlas cloud database.
 */
export const resilientApiFetch = async (pathOrUrl, options = {}, timeoutMs = 12000) => {
  let relativePath = pathOrUrl;
  if (pathOrUrl.startsWith('http')) {
    const match = pathOrUrl.match(/\/api\/v1(\/.*)?$/);
    if (match) {
      relativePath = match[1] || '';
    } else {
      return fetch(pathOrUrl, options);
    }
  }

  if (!relativePath.startsWith('/')) {
    relativePath = '/' + relativePath;
  }

  const targetUrl = `${PRODUCTION_API_URL}${relativePath}`;
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), Math.max(timeoutMs, 12000));

  try {
    const res = await fetch(targetUrl, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(timerId);
    return res;
  } catch (err) {
    clearTimeout(timerId);
    throw err;
  }
};

export default API_BASE_URL;


