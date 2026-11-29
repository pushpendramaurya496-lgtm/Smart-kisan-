const https = require('https');

const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || 'AIzaSyByFS5sm1e7KDx72nj1gv2Ww5tEuVsCFb4';

class FirebaseAuthService {
  /**
   * 1. Send SMS Verification Code via Firebase Identity Toolkit
   * @param {string} phone - 10-digit Indian mobile number
   * @returns {Promise<{success: boolean, sessionInfo?: string, error?: string}>}
   */
  static async sendVerificationCode(phone) {
    const clean10 = String(phone).replace(/\D/g, '').slice(-10);
    const fullPhone = `+91${clean10}`;

    return new Promise((resolve) => {
      const postData = JSON.stringify({
        phoneNumber: fullPhone,
      });

      const options = {
        hostname: 'identitytoolkit.googleapis.com',
        path: `/v1/accounts:sendVerificationCode?key=${FIREBASE_API_KEY}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
        },
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode === 200 && parsed.sessionInfo) {
              console.log(`[FirebaseAuth] Verification code dispatched by Firebase to ${fullPhone}`);
              resolve({ success: true, sessionInfo: parsed.sessionInfo });
            } else {
              const errMsg = parsed.error?.message || data;
              console.warn(`[FirebaseAuth] Firebase send error (${res.statusCode}):`, errMsg);
              resolve({ success: false, error: errMsg });
            }
          } catch (e) {
            resolve({ success: false, error: e.message });
          }
        });
      });

      req.on('error', (err) => {
        console.error('[FirebaseAuth] Request error:', err.message);
        resolve({ success: false, error: err.message });
      });

      req.setTimeout(8000, () => {
        req.destroy();
        resolve({ success: false, error: 'Firebase Request Timeout' });
      });

      req.write(postData);
      req.end();
    });
  }

  /**
   * 2. Verify OTP with Firebase Identity Toolkit
   * @param {string} sessionInfo - Firebase sessionInfo string
   * @param {string} code - 6-digit OTP code
   * @returns {Promise<{success: boolean, idToken?: string, localId?: string, phoneNumber?: string, error?: string}>}
   */
  static async verifyCode(sessionInfo, code) {
    return new Promise((resolve) => {
      const postData = JSON.stringify({
        sessionInfo,
        code,
      });

      const options = {
        hostname: 'identitytoolkit.googleapis.com',
        path: `/v1/accounts:signInWithPhoneNumber?key=${FIREBASE_API_KEY}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
        },
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode === 200 && parsed.idToken) {
              console.log(`[FirebaseAuth] OTP verified successfully via Firebase for ${parsed.phoneNumber}`);
              resolve({
                success: true,
                idToken: parsed.idToken,
                localId: parsed.localId,
                phoneNumber: parsed.phoneNumber,
              });
            } else {
              const errMsg = parsed.error?.message || data;
              console.warn(`[FirebaseAuth] Verification error (${res.statusCode}):`, errMsg);
              resolve({ success: false, error: errMsg });
            }
          } catch (e) {
            resolve({ success: false, error: e.message });
          }
        });
      });

      req.on('error', (err) => {
        console.error('[FirebaseAuth] Verification request error:', err.message);
        resolve({ success: false, error: err.message });
      });

      req.setTimeout(8000, () => {
        req.destroy();
        resolve({ success: false, error: 'Firebase Verification Timeout' });
      });

      req.write(postData);
      req.end();
    });
  }
}

module.exports = FirebaseAuthService;
