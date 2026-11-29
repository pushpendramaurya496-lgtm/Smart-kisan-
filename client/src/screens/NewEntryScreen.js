import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Alert,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Haptics from 'expo-haptics';
import { useChakki } from '../context/ChakkiContext';
import { EntryApiService } from '../services/entryApiService';
import { SpeechService } from '../services/speechService';

// Popular sample suggestions for village mill context
const NAME_SUGGESTIONS = ['रामलाल शर्मा', 'कजोड़ मल मीणा', 'सुरेश जाट', 'कैलाश गुर्जर', 'महावीर सिंह', 'राकेश कुमावत'];
const VILLAGE_SUGGESTIONS = ['रामपुरा', 'चाकसू', 'दांतली', 'किशनपुरा', 'बस्सी', 'रेनवाल', 'कोटखावदा'];

// Clean number format to eliminate ugly floating-point tails (.20000000000005)
const formatCleanNum = (val) => {
  if (val === undefined || val === null || isNaN(val)) return '0';
  const num = Math.round(Number(val) * 100) / 100;
  return Number.isInteger(num) ? num.toString() : num.toFixed(2).replace(/\.?0+$/, '');
};

const getLastMillingInfo = (cust) => {
  if (!cust) return null;
  if (Array.isArray(cust.history) && cust.history.length > 0) {
    const h = cust.history[0];
    const crop =
      h.itemLabel ||
      (h.item === 'OIL' ? 'सरसों तेल' : h.item === 'MASALA' ? 'मसाला कुटाई' : h.item === 'WHEAT' ? 'गेहूं पिसाई' : (h.item || 'पिसाई'));
    const wt = (h.weight || h.weightKg) ? `${formatCleanNum(h.weight || h.weightKg)} KG` : '';
    const dateStr = h.date ? ` (${h.date})` : '';
    return `${crop}${wt ? ` • ${wt}` : ''}${dateStr}`;
  }
  if (Array.isArray(cust.ledgerHistory) && cust.ledgerHistory.length > 0) {
    const l = cust.ledgerHistory[0];
    if (l.description) return l.description;
  }
  if (cust.lastItemMilled) {
    const crop =
      cust.lastItemMilled === 'OIL' ? 'सरसों तेल' : cust.lastItemMilled === 'MASALA' ? 'मसाला कुटाई' : cust.lastItemMilled === 'WHEAT' ? 'गेहूं पिसाई' : cust.lastItemMilled;
    const wt = cust.lastMilledWeight ? ` • ${formatCleanNum(cust.lastMilledWeight)} KG` : '';
    const dt = cust.lastMilledDate ? ` (${cust.lastMilledDate})` : '';
    return `${crop}${wt}${dt}`;
  }
  return null;
};

export const NewEntryScreen = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const { defaultType = 'WHEAT' } = route.params || {};
  const { rates, refreshStats, addEntry, customers, language } = useChakki();

  // Mode: 'manual' | 'voice'
  const [entryMode, setEntryMode] = useState('manual');

  // Form Fields
  const [name, setName] = useState('');
  const [village, setVillage] = useState('');
  const [phone, setPhone] = useState('');
  const [weightKg, setWeightKg] = useState('40');
  const [selectedItem, setSelectedItem] = useState(defaultType);
  const [amountPaid, setAmountPaid] = useState('0'); // Default full credit

  // Disambiguation State for Existing Customer Match
  const [matchedCustomer, setMatchedCustomer] = useState(null);
  const [useSeparateProfile, setUseSeparateProfile] = useState(false);

  useEffect(() => {
    const cleanName = name.trim().toLowerCase();
    const cleanVillage = village.trim().toLowerCase();
    const rawPhone = phone.trim().replace(/\D/g, '');

    if (cleanName.length >= 2 || rawPhone.length >= 6) {
      const match = (customers || []).find((c) => {
        const cPhone = (c.phone || '').replace(/\D/g, '');
        if (rawPhone.length >= 6 && cPhone && (cPhone.includes(rawPhone) || rawPhone.includes(cPhone))) {
          return true;
        }
        const nameMatch = cleanName.length >= 2 && (c.name || '').toLowerCase() === cleanName;
        const villageMatch = cleanVillage ? (c.village || '').toLowerCase() === cleanVillage : true;
        return nameMatch && villageMatch;
      });
      setMatchedCustomer(match || null);
      if (!match) {
        setUseSeparateProfile(false);
      }
    } else {
      setMatchedCustomer(null);
      setUseSeparateProfile(false);
    }
  }, [name, village, phone, customers]);

  const handleSelectExisting = (targetCust = null) => {
    const target = targetCust || matchedCustomer;
    setUseSeparateProfile(false);
    if (target) {
      const targetName = target.name || target.customerName || '';
      const targetVillage = target.village || '';
      const targetPhone = target.phone || '';

      if (targetName) {
        setName(targetName);
      }
      if (targetVillage) {
        setVillage(targetVillage);
      }
      if (targetPhone) {
        setPhone(targetPhone);
      }
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (e) {}
      SpeechService.speak(language === 'en' ? `Account selected: ${targetName}` : `खाता चुना गया: ${targetName}`);
    }
  };

  // Global full-sentence Voice State
  const [voiceText, setVoiceText] = useState('');

  // Direct Voice Input State & Refs (Zero modal popup - direct focus and speech fill)
  const [isListening, setIsListening] = useState(null); // 'name' | 'village' | 'phone' | 'sentence' | null
  const [activeTipField, setActiveTipField] = useState(null); // 'name' | 'village' | 'phone' | 'sentence' | null
  const recognitionRef = useRef(null);

  const nameInputRef = useRef(null);
  const villageInputRef = useRef(null);
  const phoneInputRef = useRef(null);
  const voiceSentenceInputRef = useRef(null);

  // Submission State
  const [loading, setLoading] = useState(false);

  // Dynamic Rate calculation
  const getRate = () => {
    if (selectedItem === 'OIL') return rates?.oilExtractionPerKg || 15;
    if (selectedItem === 'MASALA') return rates?.masalaGrindingPerKg || 20;
    if (selectedItem === 'DARRA') return rates?.darraPisaiPerKg || 4;
    if (selectedItem === 'MATAR_BESAN') return rates?.matarBesanPerKg || 6;
    if (selectedItem === 'CHANA_BESAN') return rates?.chanaBesanPerKg || 7;
    if (selectedItem === 'DHANIYA') return rates?.dhaniyaPerKg || 20;
    if (selectedItem === 'MAKKA_AATA') return rates?.makkaAataPerKg || 4.5;
    if (selectedItem === 'CHAWAL') return rates?.chawalPerKg || 4;
    return rates?.wheatPisaiPerKg || 3.5;
  };

  const currentRate = getRate();
  const weightNum = parseFloat(weightKg) || 0;
  const totalAmount = Math.round(weightNum * currentRate * 100) / 100;
  const paidNum = parseFloat(amountPaid) || 0;
  const pendingAmount = Math.max(0, totalAmount - paidNum);

  const adjustWeight = (delta) => {
    try {
      Haptics.selectionAsync();
    } catch (e) {}
    const current = parseFloat(weightKg) || 0;
    setWeightKg(String(Math.max(1, current + delta)));
  };

  // 1. Intelligent Hindi / Hinglish Voice Parser with Explicit Keyword Recognition
  const parseVoiceSentence = (text) => {
    if (!text || !text.trim()) return null;

    let raw = text.trim();

    const result = {
      name: '',
      village: '',
      weightKg: '40',
      itemType: 'WHEAT',
      amountPaid: '0',
      phone: '',
    };

    const normalize = (str) =>
      str
        .replace(/[,;:\-_|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    let workingText = normalize(raw);

    // 1. EXTRACT PHONE NUMBER
    const phoneMatch = workingText.match(/(?:mobile|phone|number|मोबाइल|नंबर)?\s*([6-9]\d{9})(?:\s|$)/i);
    if (phoneMatch) {
      result.phone = phoneMatch[1];
      workingText = workingText.replace(phoneMatch[0], ' ');
    }

    // 2. EXTRACT AMOUNT PAID
    const paidRegex = /(?:(?:जमा|दिए|दिये|नगद|paid|diye|jama|cash)\s*)?(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:रुपये|रुपए|रु|रुपया|rupees|rupee|rupaye|rupiya|rupeye|rupia|rs|₹)(?:\s*(?:दिए|दिये|जमा|नगद|paid|diye|jama))?/i;
    const paidMatch = workingText.match(paidRegex);
    if (paidMatch) {
      result.amountPaid = paidMatch[1];
      workingText = workingText.replace(paidMatch[0], ' ');
    } else {
      const paidAltRegex = /(\d+(?:\.\d+)?)\s*(?:दिए|दिये|जमा|paid|diye|jama)(?:\s|$)/i;
      const paidAltMatch = workingText.match(paidAltRegex);
      if (paidAltMatch) {
        result.amountPaid = paidAltMatch[1];
        workingText = workingText.replace(paidAltMatch[0], ' ');
      }
    }

    // 3. EXTRACT WEIGHT (Compound: e.g. "13 kilo 800 gram" or "13 kilo")
    const compoundWeightRegex = /(?:वजन|भार|wajan|vajan|weight)?\s*(\d+(?:\.\d+)?)\s*(?:किलो|किग्रा|kg|kilo|kilos)\s*(?:व|और|and|,)?\s*(\d+(?:\.\d+)?)\s*(?:ग्राम|ग्राम्स|gram|grams|gm|gms|g)(?:\s|$)/i;
    const compoundMatch = workingText.match(compoundWeightRegex);

    if (compoundMatch) {
      const kg = parseFloat(compoundMatch[1]) || 0;
      const gm = parseFloat(compoundMatch[2]) || 0;
      const totalWeight = Math.round((kg + gm / 1000) * 1000) / 1000;
      result.weightKg = String(totalWeight);
      workingText = workingText.replace(compoundMatch[0], ' ');
    } else {
      const kiloRegex = /(?:(?:वजन|भार|wajan|vajan|weight)\s*)?(\d+(?:\.\d+)?)\s*(?:किलो|किग्रा|kg|kilo|kilos|क्विंटल|quintal)(?:\s|$)/i;
      const kiloMatch = workingText.match(kiloRegex);
      if (kiloMatch) {
        let val = parseFloat(kiloMatch[1]) || 0;
        if (/क्विंटल|quintal/i.test(kiloMatch[0])) {
          val = val * 100;
        }
        result.weightKg = String(val);
        workingText = workingText.replace(kiloMatch[0], ' ');
      } else {
        const gramOnlyRegex = /(?:वजन|भार|wajan|vajan|weight)?\s*(\d+(?:\.\d+)?)\s*(?:ग्राम|ग्राम्स|gram|grams|gm|gms)(?:\s|$)/i;
        const gramMatch = workingText.match(gramOnlyRegex);
        if (gramMatch) {
          const gm = parseFloat(gramMatch[1]) || 0;
          result.weightKg = String(Math.round((gm / 1000) * 1000) / 1000);
          workingText = workingText.replace(gramMatch[0], ' ');
        } else {
          const wajanBareRegex = /(?:वजन|भार|wajan|vajan|weight)\s*(\d+(?:\.\d+)?)(?:\s|$)/i;
          const wajanBareMatch = workingText.match(wajanBareRegex);
          if (wajanBareMatch) {
            result.weightKg = wajanBareMatch[1];
            workingText = workingText.replace(wajanBareMatch[0], ' ');
          }
        }
      }
    }

    workingText = workingText.replace(/\b(?:wajan|vajan|weight)\b|वजन|भार/gi, ' ');

    // 4. EXTRACT ITEM TYPE
    if (/मटर\s*बेसन|matar\s*besan|मटर/i.test(workingText)) {
      result.itemType = 'MATAR_BESAN';
      workingText = workingText.replace(/मटर\s*बेसन|matar\s*besan|मटर/gi, ' ');
    } else if (/चना\s*बेसन|chana\s*besan|चना|बेसन|chana|besan/i.test(workingText)) {
      result.itemType = 'CHANA_BESAN';
      workingText = workingText.replace(/चना\s*बेसन|chana\s*besan|चना|बेसन|chana|besan/gi, ' ');
    } else if (/धनिया|dhaniya|coriander/i.test(workingText)) {
      result.itemType = 'DHANIYA';
      workingText = workingText.replace(/धनिया|dhaniya|coriander/gi, ' ');
    } else if (/मक्का\s*आटा|makka\s*aata|मक्का|makka|maize/i.test(workingText)) {
      result.itemType = 'MAKKA_AATA';
      workingText = workingText.replace(/मक्का\s*आटा|makka\s*aata|मक्का|makka|maize/gi, ' ');
    } else if (/चावल|धान|chawal|dhan|rice/i.test(workingText)) {
      result.itemType = 'CHAWAL';
      workingText = workingText.replace(/चावल|धान|chawal|dhan|rice/gi, ' ');
    } else if (/दर्रा|दलिया|darra|dalya|daliya/i.test(workingText)) {
      result.itemType = 'DARRA';
      workingText = workingText.replace(/दर्रा|दलिया|darra|dalya|daliya/gi, ' ');
    } else if (/सरसों|सरसो|राई|तेल|तिलहन|mustard|oil|tel/i.test(workingText)) {
      result.itemType = 'OIL';
      workingText = workingText.replace(/सरसों|सरसो|राई|तेल|तिलहन|mustard|oil|tel/gi, ' ');
    } else if (/मसाला|मिर्च|हल्दी|masala|spices|chilli/i.test(workingText)) {
      result.itemType = 'MASALA';
      workingText = workingText.replace(/मसाला|मिर्च|हल्दी|masala|spices|chilli/gi, ' ');
    } else if (/गेहूं|गेहू|कनक|wheat|gehun|gehu|atta|aata/i.test(workingText)) {
      result.itemType = 'WHEAT';
      workingText = workingText.replace(/गेहूं|गेहू|कनक|wheat|gehun|gehu|atta|aata/gi, ' ');
    }

    workingText = workingText
      .replace(/\b(?:pisai|kutai|nikasi|udhar|baki|baaki|cash|full|pura|aadha)\b/gi, ' ')
      .replace(/पिसाई|कुटाई|निकासी|उधार|नगद|बाकी|पूरा|आधा|का|की|के/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // 5. EXTRACT VILLAGE & CUSTOMER NAME
    const villageKeywordRegex = /(?:\b(?:gaon|gaav|gavoun|gavon|gav|village|dhani|shahar|kasba)\b|गांव|गाँव|गाव|ढाणी|शहर|कस्बा)\s*[:=]?\s*/i;
    const villageKeywordMatch = workingText.match(villageKeywordRegex);
    const nameKeywordRegex = /(?:\b(?:naam|name|customer|cust)\b|नाम|ग्राहक)\s*[:=]?\s*/i;

    if (villageKeywordMatch) {
      const splitIndex = villageKeywordMatch.index;
      const beforeVillage = workingText.substring(0, splitIndex).trim();
      const afterVillage = workingText.substring(splitIndex + villageKeywordMatch[0].length).trim();
      result.village = afterVillage;
      result.name = beforeVillage;
    } else if (nameKeywordRegex.test(workingText)) {
      let cleanText = workingText.replace(nameKeywordRegex, '').trim();
      const words = cleanText.split(/\s+/).filter(Boolean);
      if (words.length >= 2) {
        result.name = words.slice(0, words.length - 1).join(' ');
        result.village = words[words.length - 1];
      } else if (words.length === 1) {
        result.name = words[0];
      }
    } else {
      const words = workingText.split(/\s+/).filter(Boolean);
      if (words.length >= 3) {
        result.name = words.slice(0, words.length - 1).join(' ');
        result.village = words[words.length - 1];
      } else if (words.length === 2) {
        result.name = words[0];
        result.village = words[1];
      } else if (words.length === 1) {
        result.name = words[0];
      }
    }

    result.name = result.name
      .replace(/(?:\b(?:naam|name|shri|mr)\b|नाम|श्री)\s*[:=]?\s*/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    result.village = result.village
      .replace(/(?:\b(?:gaon|gaav|gavoun|village)\b|गांव|गाँव|गाव)\s*[:=]?\s*/gi, '')
      .replace(/\s+/g, ' ')
      .trim();

    return result;
  };

  const handleApplyFullSentenceVoice = () => {
    if (!voiceText || !voiceText.trim()) {
      Alert.alert(
        'बोलें या लिखें',
        'कृपया नीचे बॉक्स में कीबोर्ड के 🎙️ माइक से अपनी पूरी बात बोलें (उदा. "सुरेश कुमार गांव इमलिया कला 13 किलो 800 ग्राम 50 रुपये दिए")'
      );
      return;
    }

    const parsed = parseVoiceSentence(voiceText);
    if (parsed) {
      if (parsed.name) setName(parsed.name);
      if (parsed.village) setVillage(parsed.village);
      if (parsed.phone) setPhone(parsed.phone);
      if (parsed.weightKg) setWeightKg(parsed.weightKg);
      if (parsed.itemType) setSelectedItem(parsed.itemType);
      if (parsed.amountPaid) setAmountPaid(parsed.amountPaid);

      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (e) {}

      Alert.alert(
        'विवरण भर दिया गया',
        `ग्राहक: ${parsed.name || 'नहीं मिला'}\nगांव: ${parsed.village || 'नहीं मिला'}\nवजन: ${parsed.weightKg || '40'} किलो\nजमा: ₹${parsed.amountPaid || '0'}`
      );
      SpeechService.speak(`${parsed.name || ''} ${parsed.village || ''} ${parsed.weightKg || ''} किलो पिसाई विवरण भर दिया गया`);
    }
  };

  // 2. Direct Web Speech API recognition (when running in browser/PWA/WebView)
  const startSpeechRecognition = (fieldKey) => {
    if (typeof window !== 'undefined') {
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          if (recognitionRef.current) {
            try {
              recognitionRef.current.abort();
            } catch (e) {}
          }
          const recognition = new SpeechRec();
          recognitionRef.current = recognition;
          recognition.lang = language === 'en' ? 'en-IN' : 'hi-IN';
          recognition.continuous = false;
          recognition.interimResults = false;

          recognition.onresult = (event) => {
            setIsListening(null);
            const transcript = event?.results?.[0]?.[0]?.transcript?.trim();
            if (transcript) {
              const cleanText = transcript.replace(/[.,!?;:]+$/, '');
              if (fieldKey === 'name') {
                setName(cleanText);
                SpeechService.speak(cleanText);
              } else if (fieldKey === 'village') {
                setVillage(cleanText);
                SpeechService.speak(cleanText);
              } else if (fieldKey === 'phone') {
                const digits = cleanText.replace(/\D/g, '').slice(-10);
                setPhone(digits || cleanText);
              } else if (fieldKey === 'sentence') {
                setVoiceText(cleanText);
                const parsed = parseVoiceSentence(cleanText);
                if (parsed) {
                  if (parsed.name) setName(parsed.name);
                  if (parsed.village) setVillage(parsed.village);
                  if (parsed.phone) setPhone(parsed.phone);
                  if (parsed.weightKg) setWeightKg(parsed.weightKg);
                  if (parsed.itemType) setSelectedItem(parsed.itemType);
                  if (parsed.amountPaid) setAmountPaid(parsed.amountPaid);
                  SpeechService.speak(`${parsed.name || ''} ${parsed.village || ''} ${parsed.weightKg || ''} किलो`);
                }
              }
              try {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              } catch (e) {}
            }
          };

          recognition.onerror = () => {
            setIsListening(null);
          };

          recognition.onend = () => {
            setIsListening(null);
          };

          recognition.start();
          return true;
        } catch (err) {
          console.warn('SpeechRecognition error:', err);
          setIsListening(null);
        }
      }
    }
    return false;
  };

  // Direct Field Voice Input (Focuses input, instructs user clearly, and triggers voice)
  const handleDirectVoiceInput = (fieldKey) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {}

    const isEn = language === 'en';

    // 1. Show helpful guidance banner pointing to the keyboard's mic
    setActiveTipField(fieldKey);
    setTimeout(() => {
      setActiveTipField((cur) => (cur === fieldKey ? null : cur));
    }, 9000);

    // 2. Immediately focus the targeted input box directly with timeout for Android touch responder
    setTimeout(() => {
      if (fieldKey === 'name') {
        nameInputRef.current?.focus();
      } else if (fieldKey === 'village') {
        villageInputRef.current?.focus();
      } else if (fieldKey === 'phone') {
        phoneInputRef.current?.focus();
      } else if (fieldKey === 'sentence') {
        voiceSentenceInputRef.current?.focus();
      }
    }, 70);

    // 3. Clear audible instructions: tell the user to tap the keyboard mic
    if (fieldKey === 'name') {
      SpeechService.speak(isEn ? 'Tap the keyboard mic and speak name' : 'नीचे कीबोर्ड के माइक पर दबाकर नाम बोलें');
    } else if (fieldKey === 'village') {
      SpeechService.speak(isEn ? 'Tap the keyboard mic and speak village' : 'नीचे कीबोर्ड के माइक पर दबाकर गांव बोलें');
    } else if (fieldKey === 'phone') {
      SpeechService.speak(isEn ? 'Tap the keyboard mic and speak number' : 'नीचे कीबोर्ड के माइक पर दबाकर नंबर बोलें');
    } else if (fieldKey === 'sentence') {
      SpeechService.speak(isEn ? 'Tap the keyboard mic and speak details' : 'नीचे कीबोर्ड के माइक पर दबाकर बोलें');
    }

    // 4. Start web speech recognition if in browser
    setIsListening(fieldKey);
    const hasWebSpeech = startSpeechRecognition(fieldKey);
    if (!hasWebSpeech) {
      setTimeout(() => {
        setIsListening((cur) => (cur === fieldKey ? null : cur));
      }, 3500);
    }
  };

  // 3. Save Entry Instantly (Optimistic 0ms update + Background sync)
  const handleSaveEntry = () => {
    if (!name.trim()) {
      Alert.alert('त्रुटि', 'कृपया ग्राहक का नाम दर्ज करें');
      return;
    }
    if (!village.trim()) {
      Alert.alert('त्रुटि', 'कृपया गांव का नाम दर्ज करें');
      return;
    }
    if (!weightKg || parseFloat(weightKg) <= 0) {
      Alert.alert('त्रुटि', 'कृपया सही वजन (किलो) दर्ज करें');
      return;
    }

    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {}

    // Prepare item label and today's date
    const itemLabel = selectedItem === 'OIL'
      ? 'सरसों तेल पिराई'
      : selectedItem === 'MASALA'
      ? 'मसाला पिसाई'
      : selectedItem === 'DARRA'
      ? 'दर्रा पिसाई'
      : selectedItem === 'MATAR_BESAN'
      ? 'मटर बेसन'
      : selectedItem === 'CHANA_BESAN'
      ? 'चना बेसन'
      : selectedItem === 'DHANIYA'
      ? 'धनिया पिसाई'
      : selectedItem === 'MAKKA_AATA'
      ? 'मक्का आटा'
      : selectedItem === 'CHAWAL'
      ? 'चावल पिसाई'
      : 'गेहूं पिसाई';

    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const dateStr = `${day}-${month}-${year}`;

    // Instant local token number
    const instantToken = String(Math.floor(Math.random() * 80) + 1);

    const isAddingToExisting = Boolean(matchedCustomer && !useSeparateProfile);
    const finalName = isAddingToExisting
      ? (matchedCustomer.name || matchedCustomer.customerName || name.trim())
      : name.trim();
    const finalVillage = isAddingToExisting
      ? (matchedCustomer.village || village.trim())
      : village.trim();

    const rawPhoneDigits = phone.trim().replace(/\D/g, '');
    const cleanPhone = rawPhoneDigits.length >= 10 ? rawPhoneDigits.slice(-10) : rawPhoneDigits;
    const finalPhone = (isAddingToExisting && matchedCustomer.phone) ? matchedCustomer.phone : cleanPhone;

    const billPayload = {
      customerName: finalName,
      village: finalVillage,
      phone: finalPhone,
      item: itemLabel,
      weightKg: parseFloat(weightKg),
      ratePerKg: currentRate,
      totalAmount: totalAmount,
      paidAmount: paidNum,
      pendingAmount: pendingAmount,
      tokenNumber: instantToken,
      date: dateStr,
      status: pendingAmount > 0 ? 'भुगतान बाकी' : 'भुगतान चुकता',
    };

    // 1. Immediately notify ChakkiContext (0ms delay - Instant UI update across all screens!)
    const matchedId = isAddingToExisting
      ? (matchedCustomer.id || matchedCustomer._id || matchedCustomer.customerId)
      : null;

    if (addEntry) {
      addEntry({
        customerId: matchedId,
        customerName: finalName,
        village: finalVillage,
        phone: finalPhone,
        item: itemLabel,
        weight: parseFloat(weightKg),
        rate: currentRate,
        amountPaid: paidNum,
        totalAmount: totalAmount,
        pendingAmount: pendingAmount,
        isPaid: pendingAmount === 0,
        createNew: useSeparateProfile,
        skipVoice: true,
      });
    }

    // 2. Single clear voice announcement
    if (paidNum > 0 && pendingAmount === 0) {
      SpeechService.announceCashReceived(finalName, paidNum);
    } else if (paidNum > 0 && pendingAmount > 0) {
      SpeechService.speak(`${finalName} से ₹${paidNum} प्राप्त हुए, और ₹${pendingAmount} बाकी दर्ज किए गए।`);
    } else {
      SpeechService.announceDebtRecorded(finalName, pendingAmount);
    }

    // 3. Clear inputs and instantly navigate to BillPrintScreen (0ms delay!)
    const savedName = finalName;
    const savedVillage = finalVillage;
    const savedPhone = finalPhone;
    const savedWeight = parseFloat(weightKg);

    setName('');
    setVillage('');
    setPhone('');
    setWeightKg('40');
    setAmountPaid('0');
    setVoiceText('');

    navigation.navigate('BillPrint', billPayload);

    // 4. Asynchronously sync to backend database in background (Non-blocking)
    const backendPayload = {
      name: savedName,
      village: savedVillage,
      phone: savedPhone,
      weightKg: savedWeight,
      itemType: selectedItem,
      ratePerKg: currentRate,
      amountPaid: paidNum,
      paymentMethod: 'CASH',
      source: entryMode === 'voice' ? 'VOICE' : 'MANUAL',
    };

    const isMongoId = (id) => typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id);
    if (matchedId && isMongoId(matchedId)) {
      backendPayload.customerId = matchedId;
    } else if (useSeparateProfile) {
      backendPayload.createNewCustomer = true;
    }

    EntryApiService.createEntry(backendPayload)
      .then(() => {
        if (refreshStats) {
          refreshStats();
        }
      })
      .catch((err) => {
        console.warn('[NewEntry] Background sync fallback:', err.message);
      });
  };

  const resetForm = () => {
    setName('');
    setVillage('');
    setPhone('');
    setWeightKg('40');
    setAmountPaid('0');
    setVoiceText('');
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" translucent backgroundColor="transparent" />

      {/* Top Header */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top || 0, 40) + 4 }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          activeOpacity={0.7}
        >
          <Text style={styles.backBtnText}>{language === 'hi' ? '← वापस' : '← Back'}</Text>
        </TouchableOpacity>

        <Text style={styles.topBarTitle}>{language === 'hi' ? '🌾 नई पिसाई एंट्री' : '🌾 New Milling Entry'}</Text>
        <View style={{ width: 60 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom || 0, 20) + 24 },
        ]}
      >
        {/* Dual Input Tabs: Voice vs Manual */}
        <View style={styles.tabsRow}>
          <TouchableOpacity
            style={[styles.modeTab, entryMode === 'manual' && styles.modeTabActive]}
            onPress={() => setEntryMode('manual')}
            activeOpacity={0.8}
          >
            <Text style={[styles.modeTabText, entryMode === 'manual' && styles.modeTabTextActive]}>
              {language === 'hi' ? '✍️ हाथ से लिखें' : '✍️ Manual Form'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.modeTab, entryMode === 'voice' && styles.modeTabActive]}
            onPress={() => setEntryMode('voice')}
            activeOpacity={0.8}
          >
            <Text style={[styles.modeTabText, entryMode === 'voice' && styles.modeTabTextActive]}>
              {language === 'hi' ? '🎙️ पूरी एंट्री बोलकर भरें' : '🎙️ Add by Voice'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Global Voice Input Section when Voice mode is active */}
        {entryMode === 'voice' && (
          <View style={styles.voiceSectionCard}>
            <View style={styles.voiceCardHeaderRow}>
              <Text style={styles.voiceCardHeaderTitle}>🎙️ पूरी लाइन बोलकर भरें</Text>
              <View style={styles.voiceAITag}>
                <Text style={styles.voiceAITagText}>AI ऑटो-पार्सर</Text>
              </View>
            </View>

            <View style={styles.voiceInstructionBox}>
              <Text style={styles.voiceInstructionEmoji}>💡</Text>
              <Text style={styles.voiceInstructionText}>
                नाम, गांव, वजन बोलें (जैसे: <Text style={{ fontWeight: '800', color: '#0F5132' }}>सुरेश कुमार गांव इमलिया कला 13 किलो 800 ग्राम</Text>):
              </Text>
            </View>

            <TextInput
              ref={voiceSentenceInputRef}
              style={[
                styles.voiceSentenceInput,
                isListening === 'sentence' && styles.voiceSentenceInputActive,
              ]}
              multiline
              numberOfLines={3}
              placeholder={
                isListening === 'sentence'
                  ? (language === 'en' ? 'Listening... Speak full entry details now' : 'सुन रहे हैं... नाम, गांव, वजन बोलें...')
                  : (language === 'en' ? 'e.g. "Suresh Kumar village Rampura 15 kg 50 paid"...' : 'उदा. "सुरेश कुमार गांव रामपुरा 15 किलो 50 रुपये दिए"...')
              }
              placeholderTextColor={isListening === 'sentence' ? '#0F5132' : '#94A3B8'}
              value={voiceText}
              onChangeText={setVoiceText}
            />

            <View style={styles.voiceActionBtnsRow}>
              <TouchableOpacity
                style={[
                  styles.fieldMicButton,
                  isListening === 'sentence' && styles.fieldMicButtonActive,
                  { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14 }
                ]}
                onPress={() => handleDirectVoiceInput('sentence')}
                activeOpacity={0.8}
              >
                <Text style={styles.fieldMicIcon}>{isListening === 'sentence' ? '🔴' : '🎙️'}</Text>
                <Text style={[styles.fieldMicLabel, isListening === 'sentence' && styles.fieldMicLabelActive]}>
                  {isListening === 'sentence' ? (language === 'en' ? 'Listening...' : 'सुन रहे हैं...') : (language === 'en' ? 'Speak' : 'माइक से बोलें')}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.parseVoiceBtn}
                onPress={handleApplyFullSentenceVoice}
                activeOpacity={0.85}
              >
                <Text style={styles.parseVoiceBtnText}>
                  {language === 'en' ? '⚡ Fill Form (AI Parse)' : '⚡ AI से फॉर्म भरें (Parse)'}
                </Text>
              </TouchableOpacity>

              {voiceText ? (
                <TouchableOpacity
                  style={styles.clearVoiceBtn}
                  onPress={() => setVoiceText('')}
                  activeOpacity={0.8}
                >
                  <Text style={styles.clearVoiceBtnText}>
                    {language === 'en' ? 'Clear' : 'साफ करें'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}

        {/* Main Entry Card */}
        <View style={styles.formCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardHeader}>
              {language === 'en' ? '📋 Customer & Milling Details' : '📋 ग्राहक व पिसाई विवरण'}
            </Text>
            <Text style={styles.voiceHintBadge}>
              {language === 'en' ? '🎙️ Tap mic to speak' : '🎙️ माइक दबाकर बोलें'}
            </Text>
          </View>

          {/* 1. Customer Name with Direct Field Mic */}
          <View style={styles.fieldGroup}>
            <View style={styles.fieldLabelRow}>
              <Text style={styles.fieldLabel}>
                {language === 'en' ? 'Customer Name *' : 'ग्राहक का नाम (Customer Name) *'}
              </Text>
              <Text style={styles.fieldTouchHint}>
                {language === 'en' ? 'Tap or speak' : 'टच करें या माइक से बोलें'}
              </Text>
            </View>

            <View
              style={[
                styles.inputWithMicRow,
                activeTipField === 'name' && styles.inputWithMicRowActive,
              ]}
            >
              <TextInput
                ref={nameInputRef}
                style={styles.inputWithMicText}
                placeholder={language === 'en' ? 'e.g. Ramlal Sharma' : 'उदा. रामलाल शर्मा'}
                placeholderTextColor="#94A3B8"
                value={name}
                onChangeText={setName}
              />
              <TouchableOpacity
                style={[
                  styles.fieldMicButton,
                  activeTipField === 'name' && styles.fieldMicButtonActive,
                ]}
                onPress={() => handleDirectVoiceInput('name')}
                activeOpacity={0.8}
              >
                <Text style={styles.fieldMicIcon}>🎙️</Text>
                <Text
                  style={[
                    styles.fieldMicLabel,
                    activeTipField === 'name' && styles.fieldMicLabelActive,
                  ]}
                >
                  {language === 'en' ? 'Speak' : 'बोलें'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Instant Voice Guidance Banner */}
            {activeTipField === 'name' && (
              <View style={styles.keyboardVoiceTipBar}>
                <Text style={styles.keyboardVoiceTipIcon}>🎙️</Text>
                <Text style={styles.keyboardVoiceTipText}>
                  {language === 'en'
                    ? '👇 Press the 🎙️ MIC on the open keyboard below and speak!'
                    : '👇 नीचे खुले कीबोर्ड के 🎙️ माइक पर दबाकर नाम बोलें'}
                </Text>
                <TouchableOpacity onPress={() => setActiveTipField(null)} style={styles.closeTipBtn}>
                  <Text style={styles.closeTipText}>✕</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Quick 1-Touch Customer Name Chips */}
            <View style={styles.quickChipsInline}>
              {(customers && customers.length > 0 ? customers.slice(0, 4) : [
                { name: 'रामलाल शर्मा' },
                { name: 'सुरेश जाट' },
                { name: 'कैलाश गुर्जर' },
                { name: 'मोहन' },
              ]).map((cust, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.quickChipItem}
                  onPress={() => {
                    setName(cust.name);
                    if (cust.village) setVillage(cust.village);
                    if (cust.phone) setPhone(cust.phone);
                    SpeechService.speak(cust.name);
                  }}
                  activeOpacity={0.75}
                >
                  <Text style={styles.quickChipText}>+ {cust.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* 2. Village with Direct Field Mic */}
          <View style={styles.fieldGroup}>
            <View style={styles.fieldLabelRow}>
              <Text style={styles.fieldLabel}>
                {language === 'en' ? 'Village / City *' : 'गांव / ढाणी / शहर (Village) *'}
              </Text>
              <Text style={styles.fieldTouchHint}>
                {language === 'en' ? 'Tap or speak' : 'टच करें या माइक से बोलें'}
              </Text>
            </View>

            <View
              style={[
                styles.inputWithMicRow,
                activeTipField === 'village' && styles.inputWithMicRowActive,
              ]}
            >
              <TextInput
                ref={villageInputRef}
                style={styles.inputWithMicText}
                placeholder={language === 'en' ? 'e.g. Rampura' : 'उदा. रामपुरा'}
                placeholderTextColor="#94A3B8"
                value={village}
                onChangeText={setVillage}
              />
              <TouchableOpacity
                style={[
                  styles.fieldMicButton,
                  activeTipField === 'village' && styles.fieldMicButtonActive,
                ]}
                onPress={() => handleDirectVoiceInput('village')}
                activeOpacity={0.8}
              >
                <Text style={styles.fieldMicIcon}>🎙️</Text>
                <Text
                  style={[
                    styles.fieldMicLabel,
                    activeTipField === 'village' && styles.fieldMicLabelActive,
                  ]}
                >
                  {language === 'en' ? 'Speak' : 'बोलें'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Instant Voice Guidance Banner */}
            {activeTipField === 'village' && (
              <View style={styles.keyboardVoiceTipBar}>
                <Text style={styles.keyboardVoiceTipIcon}>🎙️</Text>
                <Text style={styles.keyboardVoiceTipText}>
                  {language === 'en'
                    ? '👇 Press the 🎙️ MIC on the open keyboard below and speak village!'
                    : '👇 नीचे खुले कीबोर्ड के 🎙️ माइक पर दबाकर गांव बोलें'}
                </Text>
                <TouchableOpacity onPress={() => setActiveTipField(null)} style={styles.closeTipBtn}>
                  <Text style={styles.closeTipText}>✕</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* 3. Mobile Number with Direct Field Mic */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>
              {language === 'en' ? 'Mobile Number (Optional)' : 'मोबाइल नंबर (वैकल्पिक)'}
            </Text>
            <View
              style={[
                styles.inputWithMicRow,
                activeTipField === 'phone' && styles.inputWithMicRowActive,
              ]}
            >
              <TextInput
                ref={phoneInputRef}
                style={styles.inputWithMicText}
                placeholder={language === 'en' ? 'e.g. 9829012345' : 'उदा. 9829012345'}
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                maxLength={10}
                value={phone}
                onChangeText={setPhone}
              />
              <TouchableOpacity
                style={[
                  styles.fieldMicButton,
                  activeTipField === 'phone' && styles.fieldMicButtonActive,
                ]}
                onPress={() => handleDirectVoiceInput('phone')}
                activeOpacity={0.8}
              >
                <Text style={styles.fieldMicIcon}>🎙️</Text>
                <Text
                  style={[
                    styles.fieldMicLabel,
                    activeTipField === 'phone' && styles.fieldMicLabelActive,
                  ]}
                >
                  {language === 'en' ? 'Speak' : 'बोलें'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Instant Voice Guidance Banner */}
            {activeTipField === 'phone' && (
              <View style={styles.keyboardVoiceTipBar}>
                <Text style={styles.keyboardVoiceTipIcon}>🎙️</Text>
                <Text style={styles.keyboardVoiceTipText}>
                  {language === 'en'
                    ? '👇 Press the 🎙️ MIC on the open keyboard below and speak number!'
                    : '👇 नीचे खुले कीबोर्ड के 🎙️ माइक पर दबाकर नंबर बोलें'}
                </Text>
                <TouchableOpacity onPress={() => setActiveTipField(null)} style={styles.closeTipBtn}>
                  <Text style={styles.closeTipText}>✕</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Existing Customer Match & Disambiguation Card */}
          {matchedCustomer ? (
            <View style={styles.matchedCustomerCard}>
              <TouchableOpacity
                style={styles.matchedHeaderRow}
                onPress={() => handleSelectExisting(matchedCustomer)}
                activeOpacity={0.85}
              >
                <View style={styles.matchedAvatarCircle}>
                  <Text style={styles.matchedIcon}>👤</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.matchedTitle}>
                    {language === 'en'
                      ? `Existing Account Found: ${matchedCustomer.name || matchedCustomer.customerName} (${matchedCustomer.village || 'Village'})`
                      : `पुराना खाता मिला: ${matchedCustomer.name || matchedCustomer.customerName} (${matchedCustomer.village || 'ग्राम'})`}
                  </Text>

                  {/* 1. Mobile number if available */}
                  {matchedCustomer.phone ? (
                    <Text style={styles.matchedPhoneText}>
                      📞 {language === 'en' ? 'Mobile:' : 'मोबाइल:'} {matchedCustomer.phone}
                    </Text>
                  ) : null}

                  {/* 2. Cleanly rounded pending balance & total weight (no ugly float tails) */}
                  <Text style={styles.matchedSubtext}>
                    {(matchedCustomer.pendingBalance || 0) > 0
                      ? `🔴 ${language === 'en' ? 'Previous Balance:' : 'पिछला बकाया:'} ₹${formatCleanNum(matchedCustomer.pendingBalance)}`
                      : (language === 'en' ? '🟢 No previous balance' : '🟢 कोई पिछला बकाया नहीं')}
                    {matchedCustomer.totalPisaiKg ? ` • ${language === 'en' ? 'Total Milling:' : 'कुल पिसाई:'} ${formatCleanNum(matchedCustomer.totalPisaiKg)} KG` : ''}
                  </Text>

                  {/* 3. Last milled item & date */}
                  {getLastMillingInfo(matchedCustomer) ? (
                    <View style={styles.lastMilledPill}>
                      <Text style={styles.lastMilledText}>
                        🌾 {language === 'en' ? 'Last time:' : 'पिछली बार:'} {getLastMillingInfo(matchedCustomer)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>

              <View style={styles.disambiguationButtonsRow}>
                <TouchableOpacity
                  style={[
                    styles.disambiguationBtn,
                    !useSeparateProfile ? styles.disambiguationBtnActive : styles.disambiguationBtnInactive,
                  ]}
                  onPress={() => handleSelectExisting(matchedCustomer)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.disambiguationBtnText,
                      !useSeparateProfile ? styles.disambiguationBtnTextActive : styles.disambiguationBtnTextInactive,
                    ]}
                  >
                    {language === 'en' ? '✓ Add to this account' : '✓ इसी खाते में जोड़ें'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.disambiguationBtn,
                    useSeparateProfile ? styles.disambiguationBtnActive : styles.disambiguationBtnInactive,
                  ]}
                  onPress={() => setUseSeparateProfile(true)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.disambiguationBtnText,
                      useSeparateProfile ? styles.disambiguationBtnTextActive : styles.disambiguationBtnTextInactive,
                    ]}
                  >
                    {language === 'en' ? '➕ Different Customer (New)' : '➕ यह अलग ग्राहक हैं (नया खाता)'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* 4. Service / Crop Selection */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>पिसाई का प्रकार</Text>
            <View style={styles.cropChipsRow}>
              {[
                { id: 'WHEAT', label: '🌾 गेहूं पिसाई', rate: rates?.wheatPisaiPerKg || 3.5 },
                { id: 'DARRA', label: '🥣 दर्रा पिसाई', rate: rates?.darraPisaiPerKg || 4 },
                { id: 'MATAR_BESAN', label: '🟢 मटर बेसन', rate: rates?.matarBesanPerKg || 6 },
                { id: 'CHANA_BESAN', label: '🧆 चना बेसन', rate: rates?.chanaBesanPerKg || 7 },
                { id: 'DHANIYA', label: '🌿 धनिया पिसाई', rate: rates?.dhaniyaPerKg || 20 },
                { id: 'MAKKA_AATA', label: '🌽 मक्का आटा', rate: rates?.makkaAataPerKg || 4.5 },
                { id: 'CHAWAL', label: '🍚 चावल पिसाई', rate: rates?.chawalPerKg || 4 },
                { id: 'OIL', label: '🌻 सरसों तेल', rate: rates?.oilExtractionPerKg || 15 },
                { id: 'MASALA', label: '🌶️ मसाला पिसाई', rate: rates?.masalaGrindingPerKg || 20 },
              ].map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={[
                    styles.cropChip,
                    selectedItem === item.id && styles.cropChipActive,
                  ]}
                  onPress={() => setSelectedItem(item.id)}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.cropChipText,
                      selectedItem === item.id && styles.cropChipTextActive,
                    ]}
                  >
                    {item.label} (₹{item.rate})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* 5. Weight in KG with Stepper */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>वजन (किलो में) *</Text>
            <View style={styles.weightRow}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => adjustWeight(-5)}
              >
                <Text style={styles.stepBtnText}>-5</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => adjustWeight(-1)}
              >
                <Text style={styles.stepBtnText}>-1</Text>
              </TouchableOpacity>

              <TextInput
                style={styles.weightInput}
                keyboardType="numeric"
                value={weightKg}
                onChangeText={setWeightKg}
              />
              <Text style={styles.kgBadge}>KG</Text>

              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => adjustWeight(1)}
              >
                <Text style={styles.stepBtnText}>+1</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => adjustWeight(5)}
              >
                <Text style={styles.stepBtnText}>+5</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Financial Billing & Payment Card */}
        <View style={styles.billingCard}>
          <Text style={styles.cardHeader}>💰 बिल व भुगतान (Payment)</Text>

          <View style={styles.calcRow}>
            <Text style={styles.calcLabel}>कुल पिसाई बिल:</Text>
            <Text style={styles.calcTotalVal}>
              ₹{totalAmount} ({weightKg} kg × ₹{currentRate})
            </Text>
          </View>

          <View style={styles.divider} />

          {/* Amount Paid Box */}
          <Text style={styles.fieldLabel}>अभी कितने पैसे मिले? (Amount Paid)</Text>

          {/* Quick Shortcuts */}
          <View style={styles.quickPillsRow}>
            <TouchableOpacity
              style={[
                styles.quickPill,
                paidNum === 0 && styles.quickPillActiveRed,
              ]}
              onPress={() => setAmountPaid('0')}
            >
              <Text style={[styles.quickPillText, paidNum === 0 && styles.quickPillTextRed]}>
                🔴 ₹0 (पूरा उधार)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.quickPill,
                paidNum === totalAmount && styles.quickPillActiveGreen,
              ]}
              onPress={() => setAmountPaid(String(totalAmount))}
            >
              <Text style={[styles.quickPillText, paidNum === totalAmount && styles.quickPillTextGreen]}>
                🟢 पूरे ₹{totalAmount} मिले
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickPill}
              onPress={() => setAmountPaid(String(Math.round(totalAmount / 2)))}
            >
              <Text style={styles.quickPillText}>
                🟡 आधा (₹{Math.round(totalAmount / 2)})
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.paidInputRow}>
            <Text style={styles.rupeeSign}>₹</Text>
            <TextInput
              style={styles.paidInput}
              keyboardType="numeric"
              placeholder="जमा राशि..."
              placeholderTextColor="#94A3B8"
              value={amountPaid}
              onChangeText={setAmountPaid}
            />
          </View>

          {/* Live Remaining Balance */}
          <View style={styles.balanceRow}>
            <Text style={styles.balanceLabel}>खाते में बाकी रहेगा:</Text>
            <Text
              style={[
                styles.balanceValue,
                pendingAmount > 0 ? styles.balanceRed : styles.balanceGreen,
              ]}
            >
              {pendingAmount > 0 ? `₹${pendingAmount} (उधार)` : '₹0 (पूरा चुकता)'}
            </Text>
          </View>
        </View>

        {/* Action Button: Save & Generate Token */}
        <TouchableOpacity
          style={[styles.saveButton, loading && styles.saveButtonDisabled]}
          onPress={handleSaveEntry}
          disabled={loading}
          activeOpacity={0.88}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.saveButtonText}>
              💾 एंट्री सहेजें और टोकन निकालें →
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAF5',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  backBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#EDF5EE',
    borderRadius: 8,
  },
  backBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F5132',
  },
  topBarTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0A2E14',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  tabsRow: {
    flexDirection: 'row',
    backgroundColor: '#EDF5EE',
    borderRadius: 20,
    padding: 4,
    marginBottom: 14,
  },
  modeTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 16,
  },
  modeTabActive: {
    backgroundColor: '#0F5132',
    elevation: 2,
  },
  modeTabText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#334155',
  },
  modeTabTextActive: {
    color: '#FFFFFF',
  },
  voiceSectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#86EFAC',
  },
  voiceCardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  voiceCardHeaderTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#065F46',
  },
  voiceAITag: {
    backgroundColor: '#EDF5EE',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  voiceAITagText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#047857',
  },
  voiceInstructionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: 10,
    marginBottom: 10,
  },
  voiceInstructionEmoji: {
    fontSize: 14,
  },
  voiceInstructionText: {
    fontSize: 12,
    color: '#475569',
    flex: 1,
  },
  voiceSentenceInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#A7F3D0',
    borderRadius: 12,
    padding: 12,
    fontSize: 14.5,
    color: '#0F172A',
    fontWeight: '600',
    minHeight: 68,
    textAlignVertical: 'top',
    marginBottom: 10,
  },
  voiceActionBtnsRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  parseVoiceBtn: {
    flex: 1,
    backgroundColor: '#0F5132',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  parseVoiceBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  clearVoiceBtn: {
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  clearVoiceBtnText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '700',
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 1,
  },
  billingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 1,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 6,
  },
  cardHeader: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  voiceHintBadge: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#059669',
    backgroundColor: '#EDF5EE',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  fieldGroup: {
    marginBottom: 12,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 52,
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  fieldTouchHint: {
    fontSize: 11,
    color: '#059669',
    fontWeight: '700',
  },
  inputWithMicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 6,
    height: 52,
  },
  inputWithMicText: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  fieldMicButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EDF5EE',
    borderWidth: 1.5,
    borderColor: '#10B981',
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  fieldMicIcon: {
    fontSize: 15,
  },
  fieldMicLabel: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#065F46',
  },
  cropChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  cropChip: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cropChipActive: {
    backgroundColor: '#EDF5EE',
    borderColor: '#059669',
  },
  cropChipText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#64748B',
  },
  cropChipTextActive: {
    color: '#065F46',
  },
  weightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  stepBtn: {
    backgroundColor: '#EDF5EE',
    borderRadius: 10,
    width: 38,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  stepBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F5132',
  },
  weightInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#059669',
    height: 44,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  kgBadge: {
    fontSize: 13,
    fontWeight: '800',
    color: '#64748B',
    marginRight: 4,
  },
  calcRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  calcLabel: {
    fontSize: 14,
    color: '#475569',
    fontWeight: '700',
  },
  calcTotalVal: {
    fontSize: 17,
    fontWeight: '900',
    color: '#0A2E14',
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 10,
  },
  quickPillsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  quickPill: {
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  quickPillActiveRed: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  quickPillActiveGreen: {
    backgroundColor: '#EDF5EE',
    borderColor: '#86EFAC',
  },
  quickPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  quickPillTextRed: {
    color: '#DC2626',
  },
  quickPillTextGreen: {
    color: '#15803D',
  },
  paidInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#059669',
    height: 48,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  rupeeSign: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F5132',
    marginRight: 6,
  },
  paidInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  balanceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
  },
  balanceLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  balanceValue: {
    fontSize: 15,
    fontWeight: '900',
  },
  balanceRed: {
    color: '#DC2626',
  },
  balanceGreen: {
    color: '#15803D',
  },
  saveButton: {
    backgroundColor: '#0F5132',
    borderRadius: 26,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#0F5132',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },

  // Direct Voice Listening Active Styles
  inputWithMicRowActive: {
    borderColor: '#10B981',
    backgroundColor: '#F0FDF4',
    borderWidth: 2,
  },
  fieldMicButtonActive: {
    backgroundColor: '#DC2626',
    borderColor: '#B91C1C',
  },
  fieldMicLabelActive: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  voiceSentenceInputActive: {
    borderColor: '#10B981',
    backgroundColor: '#F0FDF4',
    borderWidth: 2,
  },
  keyboardVoiceTipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderWidth: 1.5,
    borderColor: '#22C55E',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginTop: 6,
    gap: 6,
  },
  keyboardVoiceTipIcon: {
    fontSize: 16,
  },
  keyboardVoiceTipText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#14532D',
    lineHeight: 17,
  },
  closeTipBtn: {
    padding: 4,
  },
  closeTipText: {
    fontSize: 13,
    color: '#15803D',
    fontWeight: '900',
  },
  quickChipsInline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  quickChipItem: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 14,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },

  // Token Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  tokenCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 22,
    alignItems: 'center',
    elevation: 5,
  },
  tokenSuccessIcon: {
    fontSize: 36,
    marginBottom: 4,
  },
  tokenTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0A2E14',
    marginBottom: 14,
  },
  tokenBox: {
    backgroundColor: '#0F5132',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 32,
    alignItems: 'center',
    marginBottom: 16,
    width: '100%',
  },
  tokenBoxLabel: {
    color: '#A7F3D0',
    fontSize: 12,
    fontWeight: '700',
  },
  tokenBoxNum: {
    color: '#FFFFFF',
    fontSize: 38,
    fontWeight: '900',
    letterSpacing: 2,
    marginVertical: 2,
  },
  chalkInstruction: {
    color: '#FDE047',
    fontSize: 12,
    fontWeight: '800',
  },
  summaryList: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 18,
    gap: 4,
  },
  sumLine: {
    fontSize: 13,
    color: '#475569',
  },
  bold: {
    fontWeight: '800',
    color: '#0F172A',
  },
  modalBtnRow: {
    width: '100%',
    gap: 10,
  },
  modalBillBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 22,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  modalBillBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  modalNextBtn: {
    backgroundColor: '#0F5132',
    borderRadius: 22,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalNextBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  modalHomeBtn: {
    backgroundColor: '#EDF5EE',
    borderRadius: 22,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalHomeBtnText: {
    color: '#0F5132',
    fontSize: 14,
    fontWeight: '800',
  },
  matchedCustomerCard: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#86EFAC',
    borderRadius: 16,
    padding: 12,
    marginBottom: 16,
  },
  matchedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  matchedAvatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  matchedIcon: {
    fontSize: 20,
  },
  matchedTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#14532D',
  },
  matchedPhoneText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#047857',
    marginTop: 2,
  },
  matchedSubtext: {
    fontSize: 12.5,
    color: '#166534',
    marginTop: 3,
  },
  lastMilledPill: {
    backgroundColor: '#DCFCE7',
    borderRadius: 8,
    paddingVertical: 3,
    paddingHorizontal: 8,
    marginTop: 6,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  lastMilledText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#14532D',
  },
  disambiguationButtonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  disambiguationBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disambiguationBtnActive: {
    backgroundColor: '#0F5132',
  },
  disambiguationBtnInactive: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  disambiguationBtnText: {
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  disambiguationBtnTextActive: {
    color: '#FFFFFF',
  },
  disambiguationBtnTextInactive: {
    color: '#166534',
  },
});
