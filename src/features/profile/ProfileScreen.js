// Profile tab: who I am and how I'm doing. Settings are in SettingsScreen.
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
} from 'react-native';
import { useWellness } from '../../context/WellnessContext';
import { colors } from '../../theme/colors';
import { Icon } from '../../components/common/Icon';
import { Avatar } from '../../components/common/Avatar';
import { triggerHapticNotification, triggerHapticSelection } from '../../utils/haptics';

const DEPARTMENTS = [
  'Design & Creative',
  'Engineering',
  'Product & Design',
  'Executive Leadership',
  'People & HR',
  'Global Operations',
];

// 10500 -> "10.5k", 800 -> "800"
const shortNumber = (n) => {
  const value = Number(n) || 0;
  if (value < 1000) return String(value);
  return `${(value / 1000).toFixed(value % 1000 ? 1 : 0)}k`;
};

export const ProfileScreen = () => {
  const {
    employee,
    userProfile,
    goals,
    metrics,
    hydration,
    mindfulMinutes,
    joinedChallengeIds,
    setActiveTab,
    setOnboardingStep,
    updateProfileAndGoals,
    updateProfilePhoto,
    removeProfilePhoto,
  } = useWellness();

  const [toastMsg, setToastMsg] = useState(null);
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);

  const [nameInput, setNameInput] = useState(userProfile?.fullName || employee.name);
  const [emailInput, setEmailInput] = useState(userProfile?.email || employee.email);
  const [companyInput, setCompanyInput] = useState(userProfile?.companyName || employee.companyName);
  const [deptInput, setDeptInput] = useState(userProfile?.department || employee.department);
  const [stepGoalInput, setStepGoalInput] = useState(String(goals.dailyStepsGoal));

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3200);
  };

  const handleSaveProfile = async () => {
    await triggerHapticNotification();
    const res = await updateProfileAndGoals(
      {
        name: nameInput.trim() || employee.name || 'Employee',
        email: emailInput.trim() || employee.email,
        companyName: companyInput.trim() || employee.companyName || 'Workspace',
        department: deptInput,
        officeBranch: `${companyInput.trim() || 'Workspace'} · ${deptInput}`,
      },
      { dailyStepsGoal: parseInt(stepGoalInput, 10) || 10000 },
    );
    if (res && !res.ok) {
      showToast(res.error);
      return;
    }
    setEditModalVisible(false);
    showToast('Saved');
  };

  const handlePhoto = async (action) => {
    setPhotoSheetVisible(false);
    setPhotoBusy(true);
    const res = action === 'remove' ? await removeProfilePhoto() : await updateProfilePhoto(action);
    setPhotoBusy(false);
    if (res?.cancelled) return;
    showToast(res?.ok ? (action === 'remove' ? 'Photo removed' : 'Photo updated') : res?.error || 'Something went wrong.');
  };

  const profileName = userProfile?.fullName || employee.name || 'Your name';
  const verification = userProfile?.verificationStatus;
  const stepsToday = metrics?.steps?.current || 0;

  const stats = [
    { key: 'checkins', icon: 'flame', color: colors.accentGlow, value: employee.currentStreakDays, label: 'check-ins', onPress: () => setActiveTab('home') },
    { key: 'challenges', icon: 'trophy', color: colors.primaryGlow, value: joinedChallengeIds.length, label: 'challenges', onPress: () => setActiveTab('leaderboard') },
    { key: 'goal', icon: 'steps', color: colors.link, value: shortNumber(goals.dailyStepsGoal), label: 'goal', onPress: () => setEditModalVisible(true) },
  ];

  // round shortcut bubbles (like story highlights)
  const shortcuts = [
    { key: 'body', label: 'Body', icon: 'user', onPress: () => setOnboardingStep('BIOMETRICS') },
    { key: 'work', label: 'Work', icon: 'building', onPress: () => setOnboardingStep('COMPANY_ID_VERIFICATION') },
    { key: 'health', label: 'Health', icon: 'heart', onPress: () => setOnboardingStep('HEALTH_PERMISSIONS') },
    { key: 'goals', label: 'Goals', icon: 'trophy', onPress: () => setEditModalVisible(true) },
  ];

  const todayTiles = [
    { key: 'steps', icon: 'steps', tint: colors.link, bg: '#EEF0FF', value: shortNumber(stepsToday), label: 'steps', onPress: () => setActiveTab('home') },
    { key: 'water', icon: 'droplet', tint: colors.cyan, bg: '#E6FAFD', value: `${((hydration?.currentMl || 0) / 1000).toFixed(1)} L`, label: 'water', onPress: () => setActiveTab('home') },
    { key: 'calm', icon: 'lotus', tint: colors.primaryGlow, bg: colors.primarySoftBg, value: `${mindfulMinutes || 0}m`, label: 'calm', onPress: () => setActiveTab('calm') },
  ];

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {toastMsg && (
          <View style={styles.toast} accessibilityRole="alert">
            <Icon name="check" size={14} color={colors.primary} />
            <Text style={styles.toastText}>{toastMsg}</Text>
          </View>
        )}

        <View style={styles.topRow}>
          <Avatar
            name={profileName}
            photoUrl={userProfile?.photoUrl}
            size={92}
            ring="story"
            onPress={() => setPhotoSheetVisible((v) => !v)}
            onEdit={() => setPhotoSheetVisible((v) => !v)}
          />
          <View style={styles.statsRow}>
            {stats.map((s) => (
              <TouchableOpacity
                key={s.key}
                style={styles.stat}
                onPress={s.onPress}
                accessibilityRole="button"
                accessibilityLabel={`${s.value} ${s.label}`}
              >
                <Icon name={s.icon} size={18} color={s.color} />
                <Text style={styles.statValue}>{s.value}</Text>
                <Text style={styles.statLabel}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>{profileName}</Text>
          {verification === 'VERIFIED' && (
            <View accessibilityLabel="ID verified">
              <Icon name="verified" size={17} color={colors.link} />
            </View>
          )}
          {verification === 'UNDER_REVIEW' && (
            <View style={styles.reviewChip} accessibilityLabel="ID in review">
              <Icon name="clock" size={12} color={colors.textSecondary} />
              <Text style={styles.reviewChipText}>In review</Text>
            </View>
          )}
        </View>
        {!!(userProfile?.jobTitle || userProfile?.department || employee.department) && (
          <Text style={styles.bio} numberOfLines={1}>
            {[userProfile?.jobTitle, userProfile?.department || employee.department].filter(Boolean).join(' · ')}
          </Text>
        )}
        <View style={styles.companyRow}>
          <Icon name="building" size={14} color={colors.textSecondary} />
          <Text style={styles.bioMuted} numberOfLines={1}>
            {userProfile?.companyName || employee.companyName || 'No company yet'}
          </Text>
        </View>

        {(photoSheetVisible || photoBusy) && (
          <View style={styles.photoSheet}>
            {photoBusy ? (
              <Text style={styles.photoSheetBusy}>Updating…</Text>
            ) : (
              <>
                <TouchableOpacity style={styles.photoSheetItem} onPress={() => handlePhoto('library')} accessibilityRole="button">
                  <Icon name="image" size={20} color={colors.textPrimary} />
                  <Text style={styles.photoSheetText}>Gallery</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.photoSheetItem} onPress={() => handlePhoto('camera')} accessibilityRole="button">
                  <Icon name="camera" size={20} color={colors.textPrimary} />
                  <Text style={styles.photoSheetText}>Camera</Text>
                </TouchableOpacity>
                {userProfile?.photoUrl ? (
                  <TouchableOpacity style={styles.photoSheetItem} onPress={() => handlePhoto('remove')} accessibilityRole="button">
                    <Icon name="trash" size={20} color={colors.danger} />
                    <Text style={[styles.photoSheetText, { color: colors.danger }]}>Remove</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={[styles.photoSheetItem, { borderBottomWidth: 0 }]} onPress={() => setPhotoSheetVisible(false)} accessibilityRole="button">
                  <Icon name="close" size={20} color={colors.textSecondary} />
                  <Text style={[styles.photoSheetText, { color: colors.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        <View style={styles.buttonsRow}>
          <TouchableOpacity
            style={styles.button}
            onPress={() => {
              triggerHapticSelection();
              setEditModalVisible(true);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Edit profile</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.button} onPress={() => setPhotoSheetVisible((v) => !v)} accessibilityRole="button">
            <Text style={styles.buttonText}>{userProfile?.photoUrl ? 'Change photo' : 'Add photo'}</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.highlightsRow}>
          {shortcuts.map((item) => (
            <TouchableOpacity key={item.key} style={styles.highlightItem} onPress={item.onPress} accessibilityRole="button" accessibilityLabel={item.label}>
              <View style={styles.highlightCircle}>
                <Icon name={item.icon} size={24} color={colors.textPrimary} />
              </View>
              <Text style={styles.highlightLabel}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.gridHeader}>
          <Icon name="grid" size={20} color={colors.textPrimary} />
          <Text style={styles.gridHeaderText}>Today</Text>
        </View>
        <View style={styles.grid}>
          {todayTiles.map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[styles.tile, { backgroundColor: t.bg }]}
              onPress={t.onPress}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${t.value} ${t.label} today`}
            >
              <Icon name={t.icon} size={30} color={t.tint} />
              <Text style={styles.tileValue}>{t.value}</Text>
              <Text style={styles.tileLabel}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      <Modal visible={editModalVisible} transparent animationType="fade" onRequestClose={() => setEditModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit profile</Text>
              <TouchableOpacity
                style={styles.closeCircle}
                onPress={() => setEditModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              <View style={styles.inputRow}>
                <Icon name="user" size={18} color={colors.textSecondary} />
                <TextInput style={styles.input} value={nameInput} onChangeText={setNameInput} placeholder="Name" accessibilityLabel="Full name" />
              </View>
              <View style={styles.inputRow}>
                <Icon name="send" size={18} color={colors.textSecondary} />
                <TextInput style={styles.input} value={emailInput} onChangeText={setEmailInput} placeholder="Email" accessibilityLabel="Email" />
              </View>
              <View style={styles.inputRow}>
                <Icon name="building" size={18} color={colors.textSecondary} />
                <TextInput style={styles.input} value={companyInput} onChangeText={setCompanyInput} placeholder="Company" accessibilityLabel="Company name" />
              </View>
              <View style={styles.inputRow}>
                <Icon name="steps" size={18} color={colors.textSecondary} />
                <TextInput
                  style={styles.input}
                  value={stepGoalInput}
                  onChangeText={setStepGoalInput}
                  keyboardType="numeric"
                  placeholder="Daily step goal"
                  accessibilityLabel="Daily steps goal"
                />
              </View>

              <Text style={styles.fieldLabel}>Team</Text>
              <View style={styles.chipRow}>
                {DEPARTMENTS.map((dept) => {
                  const selected = deptInput === dept;
                  return (
                    <TouchableOpacity
                      key={dept}
                      style={[styles.chip, selected && styles.chipActive]}
                      onPress={() => setDeptInput(dept)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{dept}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <TouchableOpacity style={styles.saveBtn} onPress={handleSaveProfile} accessibilityRole="button">
              <Text style={styles.saveBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 112 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primarySoftBg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 10,
  },
  toastText: { fontSize: 13, fontWeight: '600', color: colors.primary, flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  statsRow: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  stat: { alignItems: 'center', minWidth: 60, paddingVertical: 4 },
  statValue: { fontSize: 18, fontWeight: '900', color: colors.textPrimary, marginTop: 2 },
  statLabel: { fontSize: 12, color: colors.textSecondary },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  name: { fontSize: 16, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
  reviewChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  reviewChipText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  bio: { fontSize: 14, color: colors.textPrimary, marginTop: 2 },
  companyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  bioMuted: { fontSize: 13, color: colors.textSecondary, flexShrink: 1 },
  photoSheet: {
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.backgroundElevated,
    overflow: 'hidden',
  },
  photoSheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  photoSheetText: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, marginLeft: 12 },
  photoSheetBusy: { fontSize: 14, fontWeight: '600', color: colors.textSecondary, padding: 16, textAlign: 'center' },
  buttonsRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  button: {
    flex: 1,
    minHeight: 38,
    borderRadius: 10,
    backgroundColor: '#EFEFF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  highlightsRow: { gap: 18, paddingVertical: 14, paddingRight: 8 },
  highlightItem: { alignItems: 'center', width: 68 },
  highlightCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: '#DBDBE3',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.backgroundElevated,
  },
  highlightLabel: { fontSize: 12, color: colors.textPrimary, marginTop: 5 },
  gridHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  gridHeaderText: { fontSize: 13, fontWeight: '800', color: colors.textPrimary },
  grid: { flexDirection: 'row', gap: 4 },
  tile: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileValue: { fontSize: 18, fontWeight: '900', color: colors.textPrimary, marginTop: 6 },
  tileLabel: { fontSize: 12, color: colors.textSecondary },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(22, 22, 28, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  modalSheet: {
    width: '100%',
    maxWidth: 388,
    backgroundColor: colors.background,
    borderRadius: 24,
    padding: 20,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  closeCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EFEFF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  input: { flex: 1, fontSize: 15, color: colors.textPrimary, paddingVertical: 10 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginTop: 14, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.textSecondary, fontWeight: '600' },
  chipTextActive: { color: '#FFFFFF' },
  saveBtn: {
    minHeight: 48,
    backgroundColor: colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  saveBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
