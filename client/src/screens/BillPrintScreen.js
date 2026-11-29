import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, Linking, Share, ActivityIndicator, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as MediaLibrary from 'expo-media-library';
import * as IntentLauncher from 'expo-intent-launcher';
import { Colors } from '../constants/colors';
import { SpeechService } from '../services/speechService';
import { useChakki } from '../context/ChakkiContext';

export const BillPrintScreen = ({ navigation, route }) => {
  const { language, currentUser, customers } = useChakki();
  const insets = useSafeAreaInsets();
  const topSafePadding = Math.max(insets.top, 44);

  const receiptRef = useRef(null);
  const [isSharing, setIsSharing] = useState(false);

  const params = route?.params || {};
  const entry = params.entry || params;

  // If customerId is provided or customer passed, resolve from customers list if needed
  const matchedCustomer = params.customer || (params.customerId ? (customers || []).find(c =>
    String(c.id) === String(params.customerId) ||
    String(c._id) === String(params.customerId) ||
    String(c.customerId) === String(params.customerId)
  ) : null);

  // Format today's date if not provided
  const todayFormatted = (() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  })();

  const customerName = entry.customerName || entry.name || matchedCustomer?.name || matchedCustomer?.customerName || 'ग्राहक';
  const village = entry.village || matchedCustomer?.village || '';
  const phone = entry.phone || matchedCustomer?.phone || '';
  const item = entry.itemLabel || entry.item || matchedCustomer?.lastMilledItem || matchedCustomer?.lastItemMilled || (entry.cropType === 'OIL' ? 'सरसों (तेल)' : entry.cropType === 'MASALA' ? 'मसाला पिसाई' : 'गेहूं पिसाई');

  const weightKg = Number(entry.weightKg !== undefined ? entry.weightKg : (entry.weight !== undefined ? entry.weight : (matchedCustomer?.weightKg || matchedCustomer?.totalPisaiKg || 0)));
  const ratePerKg = Number(entry.ratePerKg !== undefined ? entry.ratePerKg : (entry.rate !== undefined ? entry.rate : (matchedCustomer?.ratePerKg || matchedCustomer?.rate || 3.5)));

  let totalAmount = Number(
    entry.totalAmount !== undefined ? entry.totalAmount :
    (entry.total !== undefined ? entry.total :
    (matchedCustomer?.totalAmount || (matchedCustomer?.history && matchedCustomer.history[0]?.total) || 0))
  );
  if (!totalAmount && weightKg > 0 && ratePerKg > 0) {
    totalAmount = Math.round(weightKg * ratePerKg * 100) / 100;
  }

  const customerHasZeroDebt = matchedCustomer?.pendingBalance !== undefined && Number(matchedCustomer.pendingBalance) <= 0;
  const isExplicitlyPaid = entry.status === 'भुगतान चुकता' || entry.status === 'चुकाया' || entry.isPaid === true || customerHasZeroDebt;

  let pendingAmount = isExplicitlyPaid ? 0 : Number(
    entry.pendingAmount !== undefined ? entry.pendingAmount :
    (entry.pending !== undefined ? entry.pending :
    (matchedCustomer?.pendingBalance !== undefined ? matchedCustomer.pendingBalance : 0))
  );

  let paidAmount = 0;
  if (isExplicitlyPaid || pendingAmount <= 0) {
    pendingAmount = 0;
    paidAmount = totalAmount;
  } else if (entry.paidAmount !== undefined && entry.paidAmount !== null) {
    paidAmount = Number(entry.paidAmount);
  } else if (entry.amountPaid !== undefined && entry.amountPaid !== null) {
    paidAmount = Number(entry.amountPaid);
  } else if (entry.advancePaid !== undefined && entry.advancePaid !== null) {
    paidAmount = Number(entry.advancePaid);
  } else if (matchedCustomer?.amountPaid !== undefined && matchedCustomer?.amountPaid !== null) {
    paidAmount = Number(matchedCustomer.amountPaid);
  } else if (matchedCustomer?.history && matchedCustomer.history[0]?.amountPaid !== undefined) {
    paidAmount = Number(matchedCustomer.history[0].amountPaid);
  } else {
    paidAmount = Math.max(0, Math.round((totalAmount - pendingAmount) * 100) / 100);
  }

  if (totalAmount < (paidAmount + pendingAmount) && (paidAmount + pendingAmount) > 0) {
    totalAmount = Math.round((paidAmount + pendingAmount) * 100) / 100;
  }

  const billData = {
    millName: currentUser?.profile?.chakkiName || entry.millName || 'Chakki Smart AI',
    millTagline: entry.millTagline || 'आटा चक्की एवं मिल',
    millPhone: currentUser?.phone || '',
    customerName,
    village,
    phone,
    item,
    weightKg,
    ratePerKg,
    totalAmount,
    paidAmount,
    pendingAmount,
    date: entry.date || todayFormatted,
    status: (pendingAmount <= 0) ? 'भुगतान चुकता' : (entry.status || 'भुगतान बाकी'),
  };

  const cleanPhone = (billData.phone || '').replace(/\D/g, '');
  const hasValidPhone = cleanPhone.length >= 10;
  const targetPhone = hasValidPhone ? (cleanPhone.startsWith('91') && cleanPhone.length === 12 ? cleanPhone : `91${cleanPhone.slice(-10)}`) : null;

  const getBillTextMessage = () => {
    const payStatus = billData.pendingAmount > 0
      ? `⚠️ बाकी बकाया: ₹${billData.pendingAmount} (बाकी)`
      : `✓ पूर्ण भुगतान चुकता`;

    return `🌾 *${billData.millName}* 🌾
${billData.millTagline}
${billData.millPhone ? '📞 मो: +91 ' + billData.millPhone + '\n' : ''}━━━━━━━━━━━━━━━━━━━━
🧾 *पिसाई बिल रसीद*
━━━━━━━━━━━━━━━━━━━━
👤 ग्राहक: *${billData.customerName}*
${billData.village ? '📍 गांव: ' + billData.village + '\n' : ''}${billData.phone ? '📱 मोबाइल: ' + billData.phone + '\n' : ''}🌾 सामान: *${billData.item}*
⚖️ वजन: *${billData.weightKg} kg*
💰 रेट: *₹${billData.ratePerKg} / kg*
━━━━━━━━━━━━━━━━━━━━
💵 कुल राशि: *₹${billData.totalAmount}*
✅ जमा पैसा: *₹${billData.paidAmount}*
${payStatus}
━━━━━━━━━━━━━━━━━━━━
📅 दिनांक: ${billData.date}

🙏 *धन्यवाद! फिर सेवा का अवसर दें।*`;
  };

  // Send bill receipt PHOTO via WhatsApp (Always sends photo image, never raw text)
  const handleSendReceiptPhoto = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      setIsSharing(true);
      SpeechService.speak(language === 'en' ? 'Sending receipt photo via WhatsApp' : `रसीद फोटो तैयार है, ${billData.customerName} को भेजें`);

      const targetNode = receiptRef.current || receiptRef;
      if (!targetNode) {
        Alert.alert('त्रुटि', 'रसीद लोड नहीं हो सकी।');
        setIsSharing(false);
        return;
      }

      const imageUri = await captureRef(targetNode, {
        format: 'png',
        quality: 1.0,
        result: 'tmpfile',
      });

      const isAvailable = await Sharing.isAvailableAsync().catch(() => false);
      if (imageUri && isAvailable) {
        await Sharing.shareAsync(imageUri, {
          mimeType: 'image/png',
          dialogTitle: `${billData.customerName} की बिल रसीद फोटो (WhatsApp)`,
          UTI: 'public.png',
        });
      } else {
        Alert.alert('शेयर नहीं हो सका', 'कृपया जांचें कि फोन में WhatsApp या शेयर विकल्प उपलब्ध है।');
      }
    } catch (e) {
      console.warn('handleSendReceiptPhoto error:', e);
      Alert.alert('त्रुटि', 'रसीद की फोटो तैयार करने में समस्या आई।');
    } finally {
      setIsSharing(false);
    }
  };

  // Open direct WhatsApp chat with the customer (Direct 0ms open without searching name, photo saved to gallery)
  const handleDirectWhatsAppChat = async () => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      if (!targetPhone) {
        Alert.alert('मोबाइल नंबर नहीं मिला', 'इस ग्राहक का कोई वैध मोबाइल नंबर दर्ज नहीं है।');
        return;
      }
      setIsSharing(true);
      SpeechService.speak(
        language === 'en'
          ? `Opening ${billData.customerName} WhatsApp chat`
          : `${billData.customerName} की WhatsApp चैट खोली जा रही है, कैमरा आइकन दबाकर रसीद भेजें`
      );

      // 1. Capture the HD photo of the bill receipt
      let imageUri = null;
      try {
        const targetNode = receiptRef.current || receiptRef;
        if (targetNode) {
          imageUri = await captureRef(targetNode, {
            format: 'png',
            quality: 1.0,
            result: 'tmpfile',
          });
        }
      } catch (err) {
        console.warn('captureRef error in direct chat:', err);
      }

      // 2. Save the photo to device gallery so it immediately appears in WhatsApp's camera / gallery
      let shareUri = imageUri;
      if (imageUri) {
        try {
          const { status } = await MediaLibrary.requestPermissionsAsync().catch(() => ({ status: 'denied' }));
          if (status === 'granted') {
            const asset = await MediaLibrary.createAssetAsync(imageUri).catch(() => null);
            if (asset && asset.uri) {
              shareUri = asset.uri;
            } else {
              await MediaLibrary.saveToLibraryAsync(imageUri).catch(() => {});
            }
          }
        } catch (mlErr) {
          console.warn('MediaLibrary save error:', mlErr);
        }
      }

      // 3. Try direct Android Intent with JID first (Directly attaches image into customer's chat)
      if (Platform.OS === 'android' && (shareUri || imageUri)) {
        try {
          const jid = `${targetPhone}@s.whatsapp.net`;
          await IntentLauncher.startActivityAsync('android.intent.action.SEND', {
            type: 'image/*',
            packageName: 'com.whatsapp',
            extra: {
              'android.intent.extra.STREAM': shareUri || imageUri,
              'jid': jid,
            },
            flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
          });
          setIsSharing(false);
          return;
        } catch (intentErr) {
          console.log('Direct JID intent fallback:', intentErr);
        }
      }

      // 4. Fallback: Open WhatsApp directly into the customer's chat with an empty text box
      const url = `whatsapp://send?phone=${targetPhone}`;
      const supported = await Linking.canOpenURL(url).catch(() => false);
      if (supported) {
        await Linking.openURL(url);
      } else {
        await Linking.openURL(`https://wa.me/${targetPhone}`);
      }
    } catch (e) {
      console.warn('handleDirectWhatsAppChat error:', e);
      Alert.alert('त्रुटि', 'WhatsApp चैट खोलने में समस्या आई।');
    } finally {
      setIsSharing(false);
    }
  };

  const handleWhatsAppShare = handleSendReceiptPhoto;

  return (
    <View style={[styles.safeArea, { paddingTop: topSafePadding }]}>
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
            <Text style={styles.backText}>◀</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{language === 'hi' ? 'बिल रसीद / WhatsApp शेयर' : 'Bill Receipt'}</Text>
          <View style={{ width: 36 }} />
        </View>

        {/* Paper Invoice Receipt (Attached to ref for photo capture) */}
        <View ref={receiptRef} style={styles.receiptPaper} collapsable={false}>
          <View style={styles.millHeader}>
            <Text style={styles.millLogo}>🌾 {billData.millName}</Text>
            <Text style={styles.millSub}>{billData.millTagline}</Text>
            {Boolean(billData.millPhone) && (
              <Text style={[styles.millSub, { marginTop: 2, fontWeight: '700' }]}>
                📞 मो: +91 {billData.millPhone}
              </Text>
            )}
          </View>

          <View style={styles.dashedDivider} />

          <View style={styles.billDetails}>
            <View style={styles.detailRow}>
              <Text style={styles.fieldLabel}>{language === 'hi' ? 'ग्राहक का नाम' : 'Customer Name'}</Text>
              <Text style={styles.fieldValue}>: {billData.customerName}</Text>
            </View>

            {Boolean(billData.village) && (
              <View style={styles.detailRow}>
                <Text style={styles.fieldLabel}>{language === 'hi' ? 'गांव / पता' : 'Village'}</Text>
                <Text style={styles.fieldValue}>: {billData.village}</Text>
              </View>
            )}

            {Boolean(billData.phone) && (
              <View style={styles.detailRow}>
                <Text style={styles.fieldLabel}>{language === 'hi' ? 'मोबाइल नंबर' : 'Phone'}</Text>
                <Text style={styles.fieldValue}>: {billData.phone}</Text>
              </View>
            )}

            <View style={styles.detailRow}>
              <Text style={styles.fieldLabel}>{language === 'hi' ? 'सामान' : 'Item'}</Text>
              <Text style={styles.fieldValue}>: {billData.item}</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.fieldLabel}>{language === 'hi' ? 'वजन' : 'Weight'}</Text>
              <Text style={styles.fieldValue}>: {billData.weightKg} kg</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.fieldLabel}>{language === 'hi' ? 'रेट' : 'Rate'}</Text>
              <Text style={styles.fieldValue}>: ₹{billData.ratePerKg} / kg</Text>
            </View>

            <View style={styles.solidDivider} />

            {/* Total Row */}
            <View style={[styles.detailRow, styles.totalRow]}>
              <Text style={styles.totalLabel}>{language === 'hi' ? 'कुल राशि' : 'Total Amount'}</Text>
              <Text style={styles.totalValue}>: ₹{billData.totalAmount}</Text>
            </View>

            {/* Paid Amount Row (जमा पैसा) */}
            <View style={[styles.detailRow, styles.paidRow]}>
              <Text style={styles.paidLabel}>💵 {language === 'hi' ? 'जमा पैसा' : 'Amount Paid'}</Text>
              <Text style={styles.paidValue}>: ₹{billData.paidAmount}</Text>
            </View>

            {/* Remaining Due Row (बाकी बकाया) */}
            <View style={[styles.detailRow, styles.dueRow]}>
              <Text style={styles.dueLabel}>{language === 'hi' ? 'बाकी बकाया' : 'Remaining Due'}</Text>
              <Text style={billData.pendingAmount > 0 ? styles.dueValueRed : styles.dueValueGreen}>
                : ₹{billData.pendingAmount} {billData.pendingAmount > 0 ? (language === 'hi' ? '(बाकी)' : '(Due)') : (language === 'hi' ? '(चुकता ✓)' : '(Paid ✓)')}
              </Text>
            </View>

            <View style={styles.dashedDivider} />

            <Text style={styles.dateText}>{language === 'hi' ? 'दिनांक' : 'Date'} : {billData.date}</Text>
          </View>

          {/* Official Stamp Box */}
          <View style={[styles.stampBox, billData.pendingAmount > 0 ? styles.stampBoxDue : styles.stampBoxPaid]}>
            <Text style={[styles.stampText, billData.pendingAmount > 0 ? styles.stampTextDue : styles.stampTextPaid]}>
              {billData.pendingAmount > 0 ? (language === 'hi' ? `⚠️ ₹${billData.pendingAmount} बाकी` : `⚠️ ₹${billData.pendingAmount} Due`) : (language === 'hi' ? '✓ पूर्ण भुगतान चुकता' : '✓ Full Payment Settled')}
            </Text>
          </View>
        </View>

        {/* Action Buttons: WhatsApp Direct Chat & Photo Share */}
        <View style={styles.actions}>
          {/* Main Primary Button: Immediate Direct Chat (No recent chat picker, zero search, photo ready) */}
          {Boolean(targetPhone) ? (
            <TouchableOpacity
              style={styles.whatsappPhotoBtn}
              activeOpacity={0.88}
              onPress={handleDirectWhatsAppChat}
              disabled={isSharing}
            >
              {isSharing ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Text style={styles.actionIcon}>💬</Text>
                  <Text style={styles.whatsappBtnText}>
                    {language === 'hi'
                      ? `तुरंत चैट खोलें (+91 ${cleanPhone.slice(-10)})`
                      : `Open Chat Directly (+91 ${cleanPhone.slice(-10)})`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.whatsappPhotoBtn}
              activeOpacity={0.88}
              onPress={handleSendReceiptPhoto}
              disabled={isSharing}
            >
              {isSharing ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <>
                  <Text style={styles.actionIcon}>📸</Text>
                  <Text style={styles.whatsappBtnText}>
                    {language === 'hi' ? 'WhatsApp पर रसीद फोटो भेजें' : 'Send Receipt Photo via WhatsApp'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* Secondary Button: Share Receipt Photo */}
          {Boolean(targetPhone) && (
            <TouchableOpacity
              style={styles.directChatBtn}
              activeOpacity={0.88}
              onPress={handleSendReceiptPhoto}
              disabled={isSharing}
            >
              <Text style={styles.actionIcon}>📸</Text>
              <Text style={styles.directChatBtnText}>
                {language === 'hi' ? 'रसीद फोटो शेयर करें (अन्य विकल्प)' : 'Share Receipt Photo'}
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.navRow}>
            <TouchableOpacity
              style={styles.homeBtn}
              activeOpacity={0.88}
              onPress={() => navigation.replace('Home')}
            >
              <Text style={styles.homeBtnText}>🏠 मुख्य पेज (Home)</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.newEntryBtn}
              activeOpacity={0.88}
              onPress={() => navigation.replace('NewEntry')}
            >
              <Text style={styles.newEntryBtnText}>🌾 + नई पिसाई</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 20,
    paddingBottom: 24,
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },
  backBtn: {
    padding: 8,
    borderRadius: 8,
  },
  backText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#334155',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  receiptPaper: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 24,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    marginVertical: 'auto',
  },
  millHeader: {
    alignItems: 'center',
    marginBottom: 6,
  },
  millLogo: {
    fontSize: 18,
    fontWeight: '900',
    color: '#15803D',
  },
  millSub: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 3,
  },
  dashedDivider: {
    height: 1,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderStyle: 'dashed',
    marginVertical: 16,
  },
  solidDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 14,
  },
  billDetails: {
    gap: 10,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
    width: 110,
  },
  fieldValue: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    flex: 1,
  },
  totalRow: {
    paddingVertical: 2,
    marginTop: 2,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
    width: 110,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#0F172A',
    flex: 1,
  },
  paidRow: {
    backgroundColor: '#F0FDF4',
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginVertical: 2,
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  paidLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#047857',
    width: 110,
  },
  paidValue: {
    fontSize: 16,
    fontWeight: '900',
    color: '#047857',
    flex: 1,
  },
  dueRow: {
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  dueLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: '#64748B',
    width: 110,
  },
  dueValueRed: {
    fontSize: 16,
    fontWeight: '900',
    color: '#DC2626',
    flex: 1,
  },
  dueValueGreen: {
    fontSize: 15,
    fontWeight: '900',
    color: '#059669',
    flex: 1,
  },
  dateText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
    marginTop: 6,
  },
  stampBox: {
    alignSelf: 'center',
    marginTop: 18,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 7,
  },
  stampBoxDue: {
    borderColor: '#EF4444',
    backgroundColor: '#FEF2F2',
  },
  stampBoxPaid: {
    borderColor: '#059669',
    backgroundColor: '#F0FDF4',
  },
  stampText: {
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  stampTextDue: {
    color: '#DC2626',
  },
  stampTextPaid: {
    color: '#059669',
  },
  actions: {
    gap: 12,
    paddingTop: 8,
  },
  whatsappPhotoBtn: {
    backgroundColor: '#16A34A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 24,
    gap: 9,
    elevation: 3,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  whatsappBtnText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  directChatBtn: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1.5,
    borderColor: '#16A34A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 24,
    gap: 8,
    elevation: 1,
  },
  directChatBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#15803D',
  },
  actionIcon: {
    fontSize: 18,
  },
  navRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  homeBtn: {
    flex: 1,
    backgroundColor: '#0F4A2C',
    paddingVertical: 13,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  homeBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  newEntryBtn: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    paddingVertical: 13,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: '#0F4A2C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  newEntryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F4A2C',
  },
});
