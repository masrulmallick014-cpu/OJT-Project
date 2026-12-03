import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  Platform,
  Modal,
  ScrollView,
  Switch,
  ActivityIndicator,
} from 'react-native';
import { useWellness } from '../context/WellnessContext';
import { colors } from '../theme/colors';
import { LinearGradient } from 'expo-linear-gradient';
import { Icon } from '../components/common/Icon';
import { Avatar } from '../components/common/Avatar';
import { MotivationalGateScreen } from '../features/gate/MotivationalGateScreen';
import { HomeScreen } from '../features/dashboard/HomeScreen';
import { ChallengesScreen } from '../features/challenges/ChallengesScreen';
import { MindfulScreen } from '../features/mindful/MindfulScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { ProfileScreen } from '../features/profile/ProfileScreen';
import { CommunityScreen } from '../features/community/CommunityScreen';
import { AuthScreen } from '../features/auth/AuthScreen';
import { OnboardingScreen } from '../features/onboarding/OnboardingScreen';
import { CompanyVerificationScreen } from '../features/onboarding/CompanyVerificationScreen';
import { HealthPermissionsScreen } from '../features/onboarding/HealthPermissionsScreen';
import { triggerHapticSelection, triggerHapticNotification } from '../utils/haptics';

const TAB_ITEMS = [
  { key: 'home', label: 'Today', breadcrumb: 'Today', icon: 'home' },
  { key: 'leaderboard', label: 'Challenges', breadcrumb: 'Challenges', icon: 'trophy' },
  { key: 'calm', label: 'Mindful', breadcrumb: 'Mindful', icon: 'lotus' },
  { key: 'community', label: 'Community', breadcrumb: 'Community', icon: 'chat' },
];

export const RootNavigator = () => {
  const {
    employee,
    userProfile,
    onboardingStep,
    isGateUnlocked,
    activeTab,
    setActiveTab,
    moveSubTab,
    notifications,
    notificationPrefs,
    updateNotificationPrefs,
    personalizationPrefs,
    markAllNotificationsRead,
    checkInDailyStreak,
    hasCheckedInToday,
    appBooting,
    usingOfflineCache,
  } = useWellness();

  const [notificationsModalVisible, setNotificationsModalVisible] = useState(false);
  const [streakModalVisible, setStreakModalVisible] = useState(false);
  const [streakStatusMsg, setStreakStatusMsg] = useState(null);
  // the tab to go back to when Settings is closed
  const [tabBeforeSettings, setTabBeforeSettings] = useState('home');

  const unreadCount = notifications.filter((n) => !n.read).length;

  // old tab names ('activities', 'move') still work
  const resolvedTab =
    activeTab === 'settings'
      ? 'settings'
      : activeTab === 'profile'
        ? 'profile'
        : activeTab === 'activities' ||
        (activeTab === 'leaderboard' &&
          (moveSubTab === 'calm' || moveSubTab === 'activities'))
        ? 'calm'
        : activeTab === 'move'
          ? 'leaderboard'
          : activeTab;

  const activeTabMeta =
    resolvedTab === 'profile'
      ? { key: 'profile', label: 'Profile', breadcrumb: 'Profile', icon: 'user' }
      : TAB_ITEMS.find((t) => t.key === resolvedTab) || TAB_ITEMS[0];

  const handleTabPress = async (tabKey) => {
    await triggerHapticSelection();
    setActiveTab(tabKey);
  };

  const openSettings = async () => {
    await triggerHapticSelection();
    setTabBeforeSettings(resolvedTab);
    setActiveTab('settings');
  };

  const closeSettings = () => setActiveTab(tabBeforeSettings || 'home');
  const isSettingsOpen = resolvedTab === 'settings';

  const handleStreakCheckIn = async () => {
    await triggerHapticNotification();
    const res = await checkInDailyStreak();
    setStreakStatusMsg(
      !res?.ok
        ? res?.error || 'Could not save. Try again.'
        : res.alreadyCheckedIn
          ? 'Already done today'
          : 'Checked in!',
    );
    setTimeout(() => setStreakStatusMsg(null), 3500);
  };

  const allRemindersPaused =
    !notificationPrefs.dailyCheckInReminders &&
    !notificationPrefs.teamActivityUpdates &&
    !notificationPrefs.communityReplies;

  const handleTogglePauseAllReminders = async (pauseAll) => {
    await triggerHapticSelection();
    updateNotificationPrefs({
      dailyCheckInReminders: !pauseAll,
      teamActivityUpdates: !pauseAll,
      communityReplies: !pauseAll,
    });
  };

  const isFullyOnboarded = onboardingStep === 'COMPLETED';

  const renderCurrentScreen = () => {
    // show a loader while we check the saved login
    if (appBooting) {
      return (
        <View style={styles.bootScreen} accessibilityRole="progressbar" accessibilityLabel="Loading PulseCorp">
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.bootText}>Loading your workspace…</Text>
        </View>
      );
    }
    if (onboardingStep === 'AUTH') {
      return <AuthScreen />;
    }
    if (onboardingStep === 'HEALTH_PERMISSIONS') {
      return <HealthPermissionsScreen />;
    }
    if (onboardingStep === 'BIOMETRICS') {
      return <OnboardingScreen />;
    }
    if (onboardingStep === 'COMPANY_ID_VERIFICATION') {
      return <CompanyVerificationScreen />;
    }
    if (!isGateUnlocked) {
      return <MotivationalGateScreen />;
    }
    switch (resolvedTab) {
      case 'home':
        return <HomeScreen />;
      case 'leaderboard':
        return <ChallengesScreen />;
      case 'calm':
        return (
          <MindfulScreen
            initialSection={moveSubTab === 'activities' ? 'activities' : 'calm'}
          />
        );
      case 'community':
        return <CommunityScreen />;
      case 'profile':
        return <ProfileScreen />;
      case 'settings':
        return <SettingsScreen onClose={closeSettings} />;
      default:
        return <HomeScreen />;
    }
  };


  return (
    <View style={styles.webCanvas}>
      <View style={styles.phoneHardwareShell}>
        {Platform.OS === 'web' && (
          <>
            <View style={[styles.sideButtonLeft, { top: 110, height: 28 }]} />
            <View style={[styles.sideButtonLeft, { top: 154, height: 50 }]} />
            <View style={[styles.sideButtonLeft, { top: 216, height: 50 }]} />
            <View style={[styles.sideButtonRight, { top: 170, height: 72 }]} />
          </>
        )}

        <SafeAreaView style={styles.phoneScreen}>
          {Platform.OS === 'web' && (
            <View style={styles.dynamicIsland} pointerEvents="none">
              <View style={styles.dynamicIslandCameraOuter}>
                <View style={styles.dynamicIslandCameraInner} />
              </View>
            </View>
          )}

          {/* top bar (Settings draws its own header) */}
          {!isSettingsOpen && (
          <View style={styles.topBar}>
            {isFullyOnboarded && isGateUnlocked && (
              <TouchableOpacity
                style={styles.gearButton}
                onPress={openSettings}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Settings"
              >
                <Icon name="settings" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => isFullyOnboarded && handleTabPress('home')}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Go to Today screen"
              style={styles.titleTouch}
            >
              {isFullyOnboarded && isGateUnlocked && resolvedTab !== 'home' ? (
                <Text style={styles.screenTitle} numberOfLines={1}>{activeTabMeta.breadcrumb}</Text>
              ) : (
                <View style={styles.wordmarkRow}>
                  <Text style={styles.wordmark}>PulseCorp</Text>
                  <LinearGradient colors={colors.gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.wordmarkDot} />
                </View>
              )}
              {!isFullyOnboarded && onboardingStep !== 'AUTH' && (
                <Text style={styles.stepText}>
                  {onboardingStep === 'HEALTH_PERMISSIONS'
                    ? 'Step 1 of 3 · Permissions'
                    : onboardingStep === 'BIOMETRICS'
                      ? 'Step 2 of 3 · Profile'
                      : 'Step 3 of 3 · Workspace'}
                </Text>
              )}
            </TouchableOpacity>

            <View style={styles.topActionsRow}>
              {isFullyOnboarded && isGateUnlocked && personalizationPrefs?.showStreaksAndCheckIns !== false && (
                <TouchableOpacity
                  style={styles.streakPill}
                  onPress={async () => {
                    await triggerHapticSelection();
                    setStreakModalVisible(true);
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Check-ins: ${employee.currentStreakDays}. Tap for daily check-in`}
                >
                  <Icon name="flame" size={15} color={colors.accentGlow} />
                  <Text style={styles.streakPillText}>{employee.currentStreakDays}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.iconButton}
                onPress={async () => {
                  await triggerHapticSelection();
                  setNotificationsModalVisible(true);
                }}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              >
                <Icon name="heart" size={24} color={colors.textPrimary} />
                {unreadCount > 0 && !allRemindersPaused && (
                  <LinearGradient colors={colors.gradients.primaryButton} style={styles.unreadDot} />
                )}
              </TouchableOpacity>
            </View>
          </View>
          )}

          {/* offline banner (showing cached data) */}
          {usingOfflineCache && !appBooting && (
            <View
              style={styles.offlineBanner}
              accessibilityRole="alert"
              accessibilityLabel="Offline. Showing saved data. Retrying every 30 seconds."
            >
              <Icon name="refresh" size={14} color="#AD1F53" />
              <Text style={styles.offlineBannerText}>Offline · showing saved data</Text>
            </View>
          )}

          <View style={styles.screenArea}>{renderCurrentScreen()}</View>

          {/* bottom tabs: icons only, your photo is the last tab */}
          {isFullyOnboarded && isGateUnlocked && !isSettingsOpen && (
            <View style={styles.tabBar}>
              {TAB_ITEMS.map((tab) => {
                const isActive = resolvedTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={styles.tabItem}
                    onPress={() => handleTabPress(tab.key)}
                    activeOpacity={0.7}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActive }}
                    accessibilityLabel={`${tab.label} tab`}
                  >
                    <Icon name={tab.icon} size={isActive ? 27 : 25} color={isActive ? colors.textPrimary : colors.textMuted} />
                    {isActive ? <LinearGradient colors={colors.gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.tabIndicator} /> : <View style={styles.tabIndicatorSpace} />}
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={styles.tabItem}
                onPress={() => handleTabPress('profile')}
                activeOpacity={0.7}
                accessibilityRole="tab"
                accessibilityState={{ selected: resolvedTab === 'profile' }}
                accessibilityLabel="Profile tab"
              >
                <View style={[styles.tabAvatarWrap, resolvedTab === 'profile' && styles.tabAvatarWrapActive]}>
                  <Avatar name={userProfile?.fullName || employee.name} photoUrl={userProfile?.photoUrl} size={26} />
                </View>
                {resolvedTab === 'profile' ? <LinearGradient colors={colors.gradients.brand} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.tabIndicator} /> : <View style={styles.tabIndicatorSpace} />}
              </TouchableOpacity>
            </View>
          )}
        </SafeAreaView>
      </View>

      <Modal
        visible={notificationsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNotificationsModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.streakModalTitleRow}>
                <Icon name="bell" size={22} color={colors.accent} />
                <Text style={styles.modalTitle}>Notifications</Text>
              </View>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setNotificationsModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close notifications"
              >
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.prefBox}>
              {[
                { key: 'pause', icon: 'pause', tint: colors.textSecondary, label: 'Pause all', value: allRemindersPaused, onChange: handleTogglePauseAllReminders },
                { key: 'daily', icon: 'flame', tint: colors.accentGlow, label: 'Daily check-in', value: notificationPrefs.dailyCheckInReminders, onChange: (v) => updateNotificationPrefs({ dailyCheckInReminders: v }) },
                { key: 'team', icon: 'users', tint: colors.primaryGlow, label: 'Team activities', value: notificationPrefs.teamActivityUpdates, onChange: (v) => updateNotificationPrefs({ teamActivityUpdates: v }) },
                { key: 'replies', icon: 'comment', tint: colors.link, label: 'Replies to me', value: notificationPrefs.communityReplies, onChange: (v) => updateNotificationPrefs({ communityReplies: v }) },
              ].map((p) => (
                <View key={p.key} style={styles.prefRow}>
                  <Icon name={p.icon} size={18} color={p.tint} />
                  <Text style={styles.prefLabel}>{p.label}</Text>
                  <Switch
                    value={p.value}
                    onValueChange={p.onChange}
                    trackColor={{ false: '#CFCFDA', true: colors.primaryGlow }}
                    thumbColor="#FFFFFF"
                    accessibilityLabel={p.label}
                  />
                </View>
              ))}
            </View>

            <ScrollView style={{ maxHeight: 190 }} showsVerticalScrollIndicator={false}>
              {notifications.length === 0 ? (
                <View style={styles.emptyNoticeBox}>
                  <Icon name="check" size={16} color={colors.success} />
                  <Text style={styles.emptyNoticeText}>All caught up</Text>
                </View>
              ) : (
                notifications.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.notificationItem,
                      !item.read && styles.notificationItemUnread,
                    ]}
                    onPress={async () => {
                      await triggerHapticSelection();
                      markAllNotificationsRead();
                      setNotificationsModalVisible(false);
                      if (item.targetTab) {
                        setActiveTab(item.targetTab);
                      }
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.notificationTopRow}>
                      <Text style={styles.notificationTitle}>{item.title}</Text>
                      <Text style={styles.notificationTime}>{item.timeAgo}</Text>
                    </View>
                    <Text style={styles.notificationBody}>{item.body}</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>

            <View style={styles.modalFooterRow}>
              {notifications.length > 0 && (
                <TouchableOpacity
                  style={styles.secondaryModalBtn}
                  onPress={async () => {
                    await triggerHapticNotification();
                    markAllNotificationsRead();
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryModalBtnText}>Mark read</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.primaryModalBtn}
                onPress={() => setNotificationsModalVisible(false)}
                accessibilityRole="button"
              >
                <Text style={styles.primaryModalBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={streakModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setStreakModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.streakModalTitleRow}>
                <View style={styles.streakFlameBadge}>
                  <Icon name="flame" size={18} color="#F8AAC1" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>
                    {employee.currentStreakDays} check-ins
                  </Text>
                  <Text style={styles.modalSubtitle}>Missed days never reset it</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setStreakModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close check-in modal"
              >
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.checkInIdeasRow} accessibilityLabel="Check in after a break, water, or a walk">
              {[
                { key: 'calm', icon: 'lotus', tint: colors.primaryGlow, label: 'Break' },
                { key: 'water', icon: 'droplet', tint: colors.cyan, label: 'Water' },
                { key: 'walk', icon: 'steps', tint: colors.link, label: 'Walk' },
              ].map((idea) => (
                <View key={idea.key} style={styles.checkInIdea}>
                  <Icon name={idea.icon} size={26} color={idea.tint} />
                  <Text style={styles.checkInIdeaText}>{idea.label}</Text>
                </View>
              ))}
            </View>

            {streakStatusMsg && (
              <View style={styles.streakSuccessBanner}>
                <Icon name="check" size={14} color={colors.primary} />
                <Text style={styles.streakSuccessText}>{streakStatusMsg}</Text>
              </View>
            )}

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.secondaryModalBtn}
                onPress={() => {
                  setStreakModalVisible(false);
                  setActiveTab('calm');
                }}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryModalBtnText}>Take a break</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.primaryModalBtn}
                onPress={handleStreakCheckIn}
                accessibilityRole="button"
              >
                <Text style={styles.primaryModalBtnText}>
                  {hasCheckedInToday ? '✓ Done today' : 'Check in'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  webCanvas: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? '#29292F' : colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Platform.OS === 'web' ? 14 : 0,
  },
  phoneHardwareShell: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 426 : undefined,
    maxHeight: Platform.OS === 'web' ? 892 : undefined,
    backgroundColor: Platform.OS === 'web' ? '#121215' : colors.background,
    borderRadius: Platform.OS === 'web' ? 54 : 0,
    padding: Platform.OS === 'web' ? 11 : 0,
    borderWidth: Platform.OS === 'web' ? 2 : 0,
    borderColor: '#393941',
    position: 'relative',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: Platform.OS === 'web' ? 0.45 : 0,
    shadowRadius: 36,
    elevation: 16,
  },
  sideButtonLeft: {
    position: 'absolute',
    left: -4,
    width: 3,
    backgroundColor: '#474750',
    borderTopLeftRadius: 2,
    borderBottomLeftRadius: 2,
  },
  sideButtonRight: {
    position: 'absolute',
    right: -4,
    width: 3,
    backgroundColor: '#474750',
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
  },
  phoneScreen: {
    flex: 1,
    backgroundColor: colors.background,
    borderRadius: Platform.OS === 'web' ? 43 : 0,
    overflow: 'hidden',
    position: 'relative',
  },
  dynamicIsland: {
    position: 'absolute',
    top: 10,
    alignSelf: 'center',
    width: 112,
    height: 31,
    borderRadius: 18,
    backgroundColor: '#000000',
    zIndex: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingRight: 10,
  },
  dynamicIslandCameraOuter: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#121629',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dynamicIslandCameraInner: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#253B80',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'web' ? 46 : 8,
    paddingBottom: 10,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DBDBE3',
  },
  gearButton: {
    width: 40,
    height: 44,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  titleTouch: {
    flex: 1,
    flexShrink: 1,
    paddingVertical: 2,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  wordmark: {
    fontSize: 27,
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: -1.2,
    color: colors.textPrimary,
  },
  wordmarkDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginLeft: 3,
    marginBottom: 7,
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.5,
    color: colors.textPrimary,
  },
  stepText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: 1,
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 9,
    right: 8,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.streakBg,
  },
  streakPillText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  screenArea: {
    flex: 1,
  },
  bootScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  bootText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F5EBE1',
    borderBottomWidth: 1,
    borderBottomColor: '#F8AAC1',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  offlineBannerText: {
    fontSize: 12,
    color: '#AD1F53',
    fontWeight: '600',
  },
  tabBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#DBDBE3',
    paddingTop: 8,
    paddingBottom: Platform.OS === 'web' ? 18 : 8,
  },
  tabItem: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIndicator: {
    width: 18,
    height: 3,
    borderRadius: 2,
    marginTop: 5,
  },
  tabIndicatorSpace: {
    height: 3,
    marginTop: 5,
  },
  tabAvatarWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  tabAvatarWrapActive: {
    borderColor: colors.textPrimary,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 30, 27, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FAF8F3',
    borderRadius: 28,
    padding: 20,
    borderWidth: 1,
    borderColor: '#DDDDE5',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  modalSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#EBEBEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  prefBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E0E0E7',
    marginBottom: 12,
    gap: 8,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 40,
  },
  prefLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  emptyNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EBEBEF',
  },
  emptyNoticeText: {
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  notificationItem: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 13,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EBEBEF',
  },
  notificationItemUnread: {
    borderColor: '#E0D0FB',
    backgroundColor: '#F3EDFD',
  },
  notificationTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  notificationTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
  },
  notificationTime: {
    fontSize: 11,
    color: colors.textMuted,
    marginLeft: 8,
  },
  notificationBody: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  modalFooterRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  secondaryModalBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: '#EBEBEF',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  secondaryModalBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  primaryModalBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  primaryModalBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  streakModalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  streakFlameBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F5EBE1',
    borderWidth: 1,
    borderColor: '#F8AAC1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkInIdeasRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  checkInIdea: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EBEBEF',
  },
  checkInIdeaText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  streakSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#E2D3FC',
    borderRadius: 12,
    padding: 10,
    marginBottom: 6,
  },
  streakSuccessText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
    flex: 1,
  },
});
