// Formats date into DD-MM-YYYY format matching Indian business standards
export const formatDate = (date = new Date()) => {
  const d = new Date(date);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
};

const HINDI_MONTHS = [
  '', 'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'
];

const ENG_MONTHS = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

/**
 * Smart Indian Date of Birth Formatter:
 * Converts raw digits into structured "DD / MM / YYYY" as user types
 * Handles single-digit months (e.g. 5 -> 05 for May, 1852005 -> 18 / 05 / 2005)
 */
export const formatDobInput = (input = '', prev = '') => {
  // If user is backspacing
  if (prev && input.length < prev.length) {
    if (prev.endsWith(' / ') && input.endsWith(' /')) {
      return input.slice(0, -2).trim();
    }
    return input;
  }

  const digits = String(input || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length === 0) return '';

  // 1-2 digits: Day
  if (digits.length <= 2) {
    if (digits.length === 1 && parseInt(digits, 10) > 3) {
      return '0' + digits + ' / ';
    }
    if (digits.length === 2) {
      return digits + ' / ';
    }
    return digits;
  }

  const d = digits.slice(0, 2);
  const rest = digits.slice(2);

  // If user typed 1 digit for month so far
  if (rest.length === 1) {
    // If first digit > 1 (e.g. 2,3,4,5,6,7,8,9), month cannot be 20-99 -> auto-pad to 0X
    if (parseInt(rest, 10) > 1) {
      return d + ' / 0' + rest + ' / ';
    }
    return d + ' / ' + rest;
  }

  let m = '';
  let y = '';

  // If user typed e.g. 52005 (month=5 and year=2005)
  if (parseInt(rest[0], 10) > 1) {
    m = '0' + rest[0];
    y = rest.slice(1, 5);
  } else {
    m = rest.slice(0, 2);
    y = rest.slice(2, 6);
  }

  let res = d + ' / ' + m;
  if (y.length > 0) {
    res += ' / ' + y;
  } else if (rest.length >= 2) {
    res += ' / ';
  }
  return res;
};

/**
 * Returns human-readable live preview of the entered DOB (e.g. "18 मई 2005")
 */
export const getDobPreview = (dobStr = '', lang = 'hi') => {
  if (!dobStr) return null;
  const parts = dobStr.split('/').map((s) => s.trim());
  if (parts.length === 3 && parts[2].length === 4) {
    const d = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const y = parseInt(parts[2], 10);

    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1930 && y <= 2026) {
      const hMonth = HINDI_MONTHS[m] || '';
      const eMonth = ENG_MONTHS[m] || '';
      if (lang === 'en') {
        return `${d} ${eMonth} ${y}`;
      }
      return `${d} ${hMonth} ${y} (${d} ${eMonth} ${y})`;
    }
  }
  return null;
};
