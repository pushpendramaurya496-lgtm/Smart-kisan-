import { Platform, NativeModules } from 'react-native';

/**
 * Live Production Backend on Render (Ready for final APK deployment and 4G/Cellular access)
 */
export const PRODUCTION_API_URL = 'https://smart-kisan-66tu.onrender.com/api/v1';

/**
 * Development Mode:
 * true  -> Local development mode (instant changes, no GitHub push required)
 * false -> Production live Render backend
 */
export const IS_LOCAL_DEV = true;

/**
 * Resolves the primary local Backend API URL
 */
export const getBaseApiUrl = () => {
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

  // 3. Primary PC Wi-Fi LAN IP (active host)
  const PC_LAN_IP = '192.168.29.166';
  return `http://${PC_LAN_IP}:5000/api/v1`;
};

export const API_BASE_URL = getBaseApiUrl();

/**
 * Resilient Multi-Tier API Fetcher with Automatic Failover:
 * 1. Tries primary URL (local Wi-Fi IP on dev) with a fast timeout (3500ms).
 * 2. If local IP is unreachable (e.g. phone on 4G Mobile Data or Wi-Fi dropped),
 *    automatically and transparently fails over to PRODUCTION_API_URL (Render).
 * 3. Both endpoints connect to the same MongoDB Atlas database, guaranteeing zero data loss!
 */
export const resilientApiFetch = async (pathOrUrl, options = {}, timeoutMs = 3500) => {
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

  const urlsToTry = [
    `${API_BASE_URL}${relativePath}`,
  ];
  if (API_BASE_URL !== PRODUCTION_API_URL) {
    urlsToTry.push(`${PRODUCTION_API_URL}${relativePath}`);
  }

  let lastError = null;

  for (let i = 0; i < urlsToTry.length; i++) {
    const targetUrl = urlsToTry[i];
    const isLocalAttempt = targetUrl.includes('192.168.') || targetUrl.includes('localhost');
    const attemptTimeout = isLocalAttempt ? timeoutMs : Math.max(timeoutMs, 6000);

    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), attemptTimeout);

    try {
      const res = await fetch(targetUrl, {
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timerId);

      // If server returned response (2xx, 3xx, 4xx), return it directly
      if (res.status < 500) {
        return res;
      }
      // If 5xx and another URL is available, try fallback
      if (i === urlsToTry.length - 1) {
        return res;
      }
    } catch (err) {
      clearTimeout(timerId);
      lastError = err;
      // Network error / timeout: if more URLs exist, try fallback
      if (i === urlsToTry.length - 1) {
        throw err;
      }
    }
  }

  throw lastError || new Error('Network error on all API endpoints');
};

export default API_BASE_URL;


