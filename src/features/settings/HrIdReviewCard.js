// Settings > ID card review (verified HR admin only, server mode)
// list pending uploads -> tap one to see the photo -> approve or reject.
// the server checks HR role and same company on every request.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { useWellness } from '../../context/WellnessContext';
import { colors } from '../../theme/colors';
import { formatRelativeTime } from '../../utils/time';

export const HrIdReviewCard = ({ onMessage }) => {
  const { isCloudMode, employee, listPendingIdCards, loadIdCardImage, reviewIdCard } = useWellness();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [imageUri, setImageUri] = useState(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const isHr = isCloudMode && employee.userRole === 'HR_ADMIN';

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listPendingIdCards();
    setLoading(false);
    if (!res.ok) return setError(res.error);
    setItems(res.submissions);
    return undefined;
  }, [listPendingIdCards]);

  useEffect(() => {
    if (isHr) refresh();
  }, [isHr, refresh]);

  if (!isHr) return null;

  const openItem = async (userId) => {
    if (openId === userId) {
      setOpenId(null);
      setImageUri(null);
      return;
    }
    setOpenId(userId);
    setImageUri(null);
    setImageLoading(true);
    const res = await loadIdCardImage(userId);
    setImageLoading(false);
    if (!res.ok) return onMessage?.(res.error);
    setImageUri(res.uri);
    return undefined;
  };

  const decide = async (userId, status) => {
    setBusyId(userId);
    const res = await reviewIdCard(userId, status);
    setBusyId(null);
    if (!res.ok) return onMessage?.(res.error);
    onMessage?.(status === 'VERIFIED' ? 'ID approved.' : 'ID rejected. The employee can upload a new photo.');
    setOpenId(null);
    setImageUri(null);
    return refresh();
  };

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>HR ADMIN · ID CARD REVIEW</Text>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Pending ID cards ({items.length})</Text>
        <TouchableOpacity onPress={refresh} accessibilityRole="button" accessibilityLabel="Refresh pending ID cards">
          <Text style={styles.link}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {loading && <ActivityIndicator color={colors.primary} />}
      {error && (
        <Text style={styles.errorText} accessibilityRole="alert">
          {error}
        </Text>
      )}
      {!loading && !error && items.length === 0 && (
        <Text style={styles.empty}>Nothing to review. New uploads from your company appear here.</Text>
      )}

      {items.map((item) => (
        <View key={item.userId} style={styles.item}>
          <TouchableOpacity
            onPress={() => openItem(item.userId)}
            accessibilityRole="button"
            accessibilityLabel={`Review ID card of ${item.name}`}
          >
            <Text style={styles.itemName}>{item.name}</Text>
            <Text style={styles.itemSub}>
              {item.department} · uploaded {formatRelativeTime(item.submittedAt)}
              {item.note ? ` · note: ${item.note}` : ''}
            </Text>
          </TouchableOpacity>

          {openId === item.userId && (
            <View style={{ marginTop: 10, gap: 10 }}>
              {imageLoading && <ActivityIndicator color={colors.primary} />}
              {imageUri && (
                <Image
                  source={{ uri: imageUri }}
                  style={styles.photo}
                  resizeMode="contain"
                  accessibilityLabel={`ID card photo of ${item.name}`}
                />
              )}
              <View style={styles.row}>
                <TouchableOpacity
                  style={[styles.rejectBtn, { flex: 1 }]}
                  disabled={busyId === item.userId}
                  onPress={() => decide(item.userId, 'REJECTED')}
                  accessibilityRole="button"
                >
                  <Text style={styles.rejectText}>Reject</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.approveBtn, { flex: 1 }]}
                  disabled={busyId === item.userId}
                  onPress={() => decide(item.userId, 'VERIFIED')}
                  accessibilityRole="button"
                >
                  {busyId === item.userId ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.approveText}>Approve</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0E0E7',
    marginBottom: 14,
    gap: 8,
  },
  eyebrow: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, color: colors.textSecondary },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
  link: { color: colors.primary, fontWeight: '700', padding: 8 },
  empty: { fontSize: 12.5, color: colors.textSecondary },
  errorText: { color: colors.danger, fontSize: 12.5 },
  item: { borderTopWidth: 1, borderTopColor: '#EBEBEF', paddingTop: 10 },
  itemName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  itemSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  photo: { width: '100%', height: 200, borderRadius: 12, backgroundColor: '#EEEEF2' },
  row: { flexDirection: 'row', gap: 8 },
  approveBtn: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveText: { color: '#FFFFFF', fontWeight: '700' },
  rejectBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D9B3B3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectText: { color: '#9E3333', fontWeight: '700' },
});
