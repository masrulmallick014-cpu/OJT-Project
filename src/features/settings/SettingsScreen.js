// Settings (gear icon, top left). One row per topic, tap a row to open its page.
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Modal,
  TextInput,
  Platform,
  BackHandler,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWellness } from '../../context/WellnessContext';
import { getDailyStepStorageKey } from '../../services/healthService';
import { colors } from '../../theme/colors';
import { Icon } from '../../components/common/Icon';
import { Avatar } from '../../components/common/Avatar';
import { AccountSecurityCard } from './AccountSecurityCard';
import { HrIdReviewCard } from './HrIdReviewCard';
import { triggerHapticNotification, triggerHapticSelection } from '../../utils/haptics';

const REMINDER_TIMES = ['09:30 AM', '12:30 PM', '03:30 PM', '05:30 PM'];
// activeThumbColor is for the web version (it ignores thumbColor when the switch is on)
const SWITCH_COLORS = { trackColor: { false: '#CFCFDA', true: colors.primaryGlow }, thumbColor: '#FFFFFF', activeThumbColor: '#FFFFFF' };


// colored circle with an icon inside (the "picture" for each topic)
const IconBubble = ({ name, tint = colors.textPrimary, bg = colors.backgroundElevated, size = 36 }) => (
  <View style={[styles.bubble, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }]}>
    <Icon name={name} size={Math.round(size * 0.52)} color={tint} />
  </View>
);

// big icon + one short line, at the top of each topic page
const PageHero = ({ icon, tint, bg, text }) => (
  <View style={styles.hero}>
    <IconBubble name={icon} tint={tint} bg={bg} size={72} />
    {!!text && <Text style={styles.heroText}>{text}</Text>}
  </View>
);

// one on/off line: icon + title + switch
const SwitchRow = ({ icon, tint, title, value, onChange }) => (
  <View style={styles.row}>
    <Icon name={icon} size={22} color={tint || colors.textPrimary} />
    <Text style={styles.rowTitle}>{title}</Text>
    <Switch value={value} onValueChange={onChange} accessibilityLabel={title} {...SWITCH_COLORS} />
  </View>
);

// one tappable line: icon + title (+ value) + arrow
const NavRow = ({ icon, tint, title, value, onPress, danger, hideArrow }) => (
  <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={value ? `${title}, ${value}` : title}>
    <Icon name={icon} size={22} color={danger ? colors.danger : tint || colors.textPrimary} />
    <Text style={[styles.rowTitle, danger && { color: colors.danger }]}>{title}</Text>
    {!!value && <Text style={styles.rowValue}>{value}</Text>}
    {!hideArrow && <Icon name="chevronRight" size={18} color={colors.textMuted} />}
  </TouchableOpacity>
);

// small grey hint with an icon (instead of a paragraph)
const Hint = ({ icon = 'info', text, tint = colors.textSecondary }) => (
  <View style={styles.hint}>
    <Icon name={icon} size={14} color={tint} />
    <Text style={[styles.hintText, { color: tint }]}>{text}</Text>
  </View>
);

const SectionTitle = ({ children }) => <Text style={styles.sectionTitle}>{children}</Text>;


export const SettingsScreen = ({ onClose }) => {
  const {
    employee,
    userProfile,
    liveDiagnostics,
    setOnboardingStep,
    requestAllHealthPermissions,
    forceSyncNow,
    logout,
    directoryEmployees,
    privacyAuditLogs,
    notificationPrefs,
    updateNotificationPrefs,
    isCloudMode,
    serverUrl,
    updateHrPrivacyConsent,
    inspectEmployeeHealthForHr,
    deleteAccount,
    blockedUsers,
    unblockCommunityUser,
    moderationReports,
    getCompanyAggregateInsights,
    personalizationPrefs,
    updatePersonalizationPrefs,
    healthSyncPaused,
    togglePauseHealthSync,
    disconnectHealthSource,
    reminderStatus,
  } = useWellness();

  const [page, setPage] = useState(null); // null = main list
  const [query, setQuery] = useState('');
  const [toastMsg, setToastMsg] = useState(null);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [dbInspectorVisible, setDbInspectorVisible] = useState(false);
  const [dbSnapshot, setDbSnapshot] = useState([]);
  const [inspectedEmployee, setInspectedEmployee] = useState(null);
  const [hrForbiddenError, setHrForbiddenError] = useState(null);

  // Android back button: topic page -> list -> close settings
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page) setPage(null);
      else onClose?.();
      return true;
    });
    return () => sub.remove();
  }, [page, onClose]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3200);
  };

  const goBack = () => {
    triggerHapticSelection();
    if (page) setPage(null);
    else onClose?.();
  };

  const allRemindersPaused =
    !notificationPrefs.dailyCheckInReminders &&
    !notificationPrefs.teamActivityUpdates &&
    !notificationPrefs.communityReplies;
  const isHr = employee.userRole === 'HR_ADMIN';

  // what the phone scheduled (services/reminderService.js), in a few words
  const reminderHint =
    reminderStatus === 'scheduled'
      ? { icon: 'check', text: `Set for ${personalizationPrefs?.preferredReminderTime}` }
      : reminderStatus === 'permission_denied'
        ? { icon: 'lock', text: 'Blocked in phone settings' }
        : reminderStatus === 'cancelled'
          ? { icon: 'bell', text: 'Off: turn on "Daily check-in"' }
          : reminderStatus === 'unsupported'
            ? { icon: 'info', text: 'Works in the phone app only' }
            : reminderStatus === 'error'
              ? { icon: 'info', text: 'Could not set on this phone' }
              : { icon: 'clock', text: 'Checking…' };

  const handleToggleMasterHrConsent = async (nextValue) => {
    await triggerHapticNotification();
    const res = await updateHrPrivacyConsent(nextValue, {
      shareSteps: nextValue,
      shareHeartRateAndStress: nextValue,
      shareSleepAndRecovery: nextValue,
    });
    if (res && !res.ok) return showToast(res.error);
    return showToast(nextValue ? 'Sharing on' : 'Sharing off');
  };

  const handleToggleGranular = async (key) => {
    await triggerHapticSelection();
    const nextGranular = { ...employee.granularConsent, [key]: !employee.granularConsent[key] };
    const anyEnabled =
      nextGranular.shareSteps || nextGranular.shareHeartRateAndStress || nextGranular.shareSleepAndRecovery;
    const res = await updateHrPrivacyConsent(anyEnabled, nextGranular);
    showToast(res && !res.ok ? res.error : 'Saved');
  };

  const handleTogglePauseAll = async (pauseAll) => {
    await triggerHapticSelection();
    updateNotificationPrefs({
      dailyCheckInReminders: !pauseAll,
      teamActivityUpdates: !pauseAll,
      communityReplies: !pauseAll,
    });
  };

  const handleInspectEmployee = async (target) => {
    await triggerHapticSelection();
    const result = await inspectEmployeeHealthForHr(target.id);
    if (!result.allowed) {
      setInspectedEmployee(null);
      setHrForbiddenError(result.errorMessage || 'Locked: this person did not opt in.');
    } else {
      setHrForbiddenError(null);
      setInspectedEmployee(result.employee || target);
    }
  };

  const handleInspectDatabase = async () => {
    await triggerHapticSelection();
    const stepKey = getDailyStepStorageKey();
    const uidStepKey = userProfile?.uid ? `${stepKey}_${userProfile.uid}` : null;
    const keysToInspect = [
      '@pulsecorp_auth_accounts_v2',
      '@pulsecorp_active_session_v2',
      '@pulsecorp_user_profiles_v2',
      '@pulsecorp_companies_db_v2',
      '@pulsecorp_company_roster_db_v2',
      '@pulsecorp_id_submissions_db_v2',
      '@pulsecorp_health_permissions_v2',
      stepKey,
      ...(uidStepKey ? [uidStepKey] : []),
      ...(userProfile?.uid ? [`@pulsecorp_app_workspace_v2_${userProfile.uid}`] : []),
    ];
    const rows = [];
    for (const k of keysToInspect) {
      try {
        const raw = await AsyncStorage.getItem(k);
        if (!raw) {
          rows.push({ key: k, status: 'EMPTY', preview: 'Nothing saved yet.' });
          continue;
        }
        let parsed = JSON.parse(raw);
        if (k === '@pulsecorp_auth_accounts_v2' && Array.isArray(parsed)) {
          // passwords are not here (only a salted hash in SecureStore)
          parsed = parsed.map((acc) => ({ uid: acc.uid, email: acc.email, createdAt: acc.createdAt }));
        }
        const pretty = JSON.stringify(parsed, null, 2);
        rows.push({
          key: k,
          status: `SAVED (${raw.length} chars)`,
          preview: pretty.length > 650 ? `${pretty.slice(0, 650)}\n...` : pretty,
        });
      } catch {
        rows.push({ key: k, status: 'ERROR', preview: 'Could not read this key.' });
      }
    }
    setDbSnapshot(rows);
    setDbInspectorVisible(true);
  };

  const sections = [
    {
      title: 'Your app',
      rows: [
        { key: 'notifications', icon: 'bell', tint: colors.accent, title: 'Notifications', value: allRemindersPaused ? 'Off' : 'On', words: 'alerts reminders pause' },
        { key: 'reminder', icon: 'clock', tint: colors.accentGlow, title: 'Reminder time', value: personalizationPrefs?.preferredReminderTime, words: 'daily time' },
        { key: 'display', icon: 'eye', tint: colors.link, title: 'What I see', words: 'streaks leaderboard private display' },
      ],
    },
    {
      title: 'Health & privacy',
      rows: [
        { key: 'health', icon: 'heart', tint: colors.heartRate, title: 'Health sync', value: healthSyncPaused ? 'Paused' : 'On', words: 'sensor health connect permissions disconnect' },
        { key: 'privacy', icon: 'shield', tint: colors.success, title: 'Share with HR', value: employee.hrHealthConsent ? 'On' : 'Off', words: 'privacy consent hr data' },
        { key: 'blocked', icon: 'block', tint: colors.textSecondary, title: 'Blocked', value: blockedUsers.length ? String(blockedUsers.length) : '', words: 'block report moderation users' },
      ],
    },
    {
      title: 'Account',
      rows: [
        ...(isCloudMode ? [{ key: 'security', icon: 'key', tint: colors.warning, title: 'Password', words: 'security log out everywhere sessions' }] : []),
        { key: 'workplace', icon: 'building', tint: colors.primaryGlow, title: 'Workplace', value: isHr ? 'HR' : '', words: 'company team hr admin id card' },
      ],
    },
    {
      title: 'More',
      rows: [
        { key: 'about', icon: 'info', tint: colors.info, title: 'About', words: 'medical notice' },
        { key: 'developer', icon: 'tools', tint: colors.textSecondary, title: 'Developer', words: 'diagnostics sensor storage debug' },
      ],
    },
  ];

  const q = query.trim().toLowerCase();
  const filteredSections = sections
    .map((s) => ({ ...s, rows: s.rows.filter((r) => !q || `${r.title} ${r.words}`.toLowerCase().includes(q)) }))
    .filter((s) => s.rows.length > 0);

  const pageTitle = page ? sections.flatMap((s) => s.rows).find((r) => r.key === page)?.title : 'Settings';

  const renderPage = () => {
    switch (page) {
      case 'notifications':
        return (
          <>
            <PageHero icon="bell" tint={colors.accent} bg={colors.accentSoftBg} text="Pick what can ping you." />
            <SwitchRow icon="pause" tint={colors.textSecondary} title="Pause all" value={allRemindersPaused} onChange={handleTogglePauseAll} />
            <SwitchRow icon="flame" tint={colors.accentGlow} title="Daily check-in" value={notificationPrefs.dailyCheckInReminders} onChange={(v) => updateNotificationPrefs({ dailyCheckInReminders: v })} />
            <SwitchRow icon="users" tint={colors.primaryGlow} title="Team activities" value={notificationPrefs.teamActivityUpdates} onChange={(v) => updateNotificationPrefs({ teamActivityUpdates: v })} />
            <SwitchRow icon="comment" tint={colors.link} title="Replies to me" value={notificationPrefs.communityReplies} onChange={(v) => updateNotificationPrefs({ communityReplies: v })} />
            <Hint icon="heart" text="No guilt alerts. Ever." />
          </>
        );
      case 'reminder':
        return (
          <>
            <PageHero icon="clock" tint={colors.accentGlow} bg={colors.streakBg} text="One gentle nudge a day." />
            <View style={styles.chipRow}>
              {REMINDER_TIMES.map((t) => {
                const active = personalizationPrefs?.preferredReminderTime === t;
                return (
                  <TouchableOpacity
                    key={t}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => updatePersonalizationPrefs({ preferredReminderTime: t })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{t}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View accessibilityLiveRegion="polite">
              <Hint icon={reminderHint.icon} text={reminderHint.text} />
            </View>
          </>
        );
      case 'display':
        return (
          <>
            <PageHero icon="eye" tint={colors.link} bg="#EEF0FF" text="Hide what you don't want." />
            <SwitchRow
              icon="flame"
              tint={colors.accentGlow}
              title="Show streaks"
              value={personalizationPrefs?.showStreaksAndCheckIns !== false}
              onChange={(v) => updatePersonalizationPrefs({ showStreaksAndCheckIns: v })}
            />
            <SwitchRow
              icon="lock"
              tint={colors.primaryGlow}
              title="Hide me from rankings"
              value={Boolean(personalizationPrefs?.keepChallengeProgressPrivate)}
              onChange={(v) => updatePersonalizationPrefs({ keepChallengeProgressPrivate: v, showLeaderboardRankings: !v })}
            />
          </>
        );
      case 'health':
        return (
          <>
            <PageHero
              icon="heart"
              tint={colors.heartRate}
              bg={colors.heartRateSoftBg}
              text={healthSyncPaused ? 'Paused. Manual logging still works.' : 'On. Reading your steps.'}
            />
            <NavRow
              icon={healthSyncPaused ? 'play' : 'pause'}
              title={healthSyncPaused ? 'Resume sync' : 'Pause sync'}
              hideArrow
              onPress={() => {
                togglePauseHealthSync();
                showToast(healthSyncPaused ? 'Sync on' : 'Sync paused');
              }}
            />
            <NavRow icon="shield" title="Permissions" onPress={() => setOnboardingStep('HEALTH_PERMISSIONS')} />
            <NavRow
              icon="close"
              title="Disconnect"
              danger
              hideArrow
              onPress={async () => {
                await disconnectHealthSource();
                showToast('Disconnected');
              }}
            />
          </>
        );
      case 'privacy': {
        const on = employee.hrHealthConsent;
        const items = [
          { key: 'shareSteps', icon: 'steps', label: 'Steps' },
          { key: 'shareHeartRateAndStress', icon: 'heart', label: 'Heart' },
          { key: 'shareSleepAndRecovery', icon: 'sleep', label: 'Sleep' },
        ];
        return (
          <>
            <PageHero
              icon={on ? 'shield' : 'lock'}
              tint={colors.success}
              bg="#E7F8F1"
              text={on ? 'HR sees only what you tick.' : 'Private. HR sees nothing.'}
            />
            <SwitchRow icon="shield" tint={colors.success} title="Share with HR" value={on} onChange={handleToggleMasterHrConsent} />
            <View style={styles.tickRow}>
              {items.map((item) => {
                const checked = on && employee.granularConsent[item.key];
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[styles.tick, checked && styles.tickOn]}
                    onPress={() => handleToggleGranular(item.key)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: Boolean(checked) }}
                    accessibilityLabel={`Share ${item.label}`}
                  >
                    <Icon name={item.icon} size={26} color={checked ? colors.success : colors.textMuted} />
                    <Text style={[styles.tickLabel, checked && { color: colors.textPrimary }]}>{item.label}</Text>
                    <View style={[styles.tickBox, checked && styles.tickBoxOn]}>
                      {checked && <Icon name="check" size={12} color="#FFFFFF" />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Hint icon="info" text="Off by default. Change it any time." />
            {privacyAuditLogs.length > 0 && (
              <>
                <SectionTitle>Recent changes</SectionTitle>
                {privacyAuditLogs.slice(0, 3).map((entry) => (
                  <Hint key={entry.id} icon="clock" text={`${entry.timestamp} · ${entry.details}`} />
                ))}
              </>
            )}
          </>
        );
      }
      case 'blocked':
        return (
          <>
            <PageHero icon="block" tint={colors.textSecondary} bg={colors.backgroundElevated} text="Blocked people are hidden." />
            {blockedUsers.length === 0 ? (
              <Hint icon="check" text="Nobody blocked." />
            ) : (
              blockedUsers.map((bu) => (
                <View key={bu.id} style={styles.row}>
                  <Avatar name={bu.name} photoUrl={bu.photoUrl} size={36} />
                  <Text style={styles.rowTitle}>{bu.name}</Text>
                  <TouchableOpacity
                    style={styles.smallBtn}
                    onPress={() => {
                      unblockCommunityUser(bu.id);
                      showToast(`Unblocked ${bu.name}`);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Unblock ${bu.name}`}
                  >
                    <Text style={styles.smallBtnText}>Unblock</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
            {moderationReports.length > 0 && (
              <>
                <SectionTitle>My reports ({moderationReports.length})</SectionTitle>
                {moderationReports.slice(0, 4).map((rep) => (
                  <Hint key={rep.id} icon="info" text={`${rep.status} · ${rep.targetType} · ${rep.reason}`} />
                ))}
              </>
            )}
          </>
        );
      case 'security':
        return (
          <>
            <PageHero icon="key" tint={colors.warning} bg="#FEF5E6" text="Keep your account safe." />
            <AccountSecurityCard onMessage={showToast} />
          </>
        );
      case 'workplace': {
        const agg = getCompanyAggregateInsights();
        return (
          <>
            <PageHero icon="building" tint={colors.primaryGlow} bg={colors.primarySoftBg} text="Team numbers, never single people." />
            <View style={styles.statRow}>
              <View style={styles.statBox}>
                <Icon name="users" size={22} color={colors.primaryGlow} />
                <Text style={styles.statValue}>{agg.totalMembers}</Text>
                <Text style={styles.statLabel}>members</Text>
              </View>
              <View style={styles.statBox}>
                <Icon name="shield" size={22} color={colors.success} />
                <Text style={styles.statValue}>{agg.optedInCount}</Text>
                <Text style={styles.statLabel}>sharing</Text>
              </View>
              <View style={styles.statBox}>
                <Icon name={agg.meetsMinimumGroupSize ? 'steps' : 'lock'} size={22} color={colors.link} />
                <Text style={styles.statValue}>{agg.meetsMinimumGroupSize ? agg.avgSteps?.toLocaleString() : '—'}</Text>
                <Text style={styles.statLabel}>avg steps</Text>
              </View>
            </View>
            {!agg.meetsMinimumGroupSize && (
              <Hint icon="lock" text={`Average shows when ${agg.minGroupSizeRequired}+ people share`} />
            )}
            <Hint icon="user" text={`You: ${isHr ? 'HR Admin' : 'Employee'} (set by admin)`} />

            {isHr && (
              <>
                <SectionTitle>People</SectionTitle>
                {hrForbiddenError && <Hint icon="lock" tint={colors.danger} text={hrForbiddenError} />}
                {directoryEmployees.map((emp) => (
                  <TouchableOpacity
                    key={emp.id}
                    style={styles.row}
                    onPress={() => handleInspectEmployee(emp)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`${emp.name}, ${emp.hrHealthConsent ? 'sharing' : 'private'}`}
                  >
                    <Avatar name={emp.name} photoUrl={emp.photoUrl} size={36} />
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {emp.name}{emp.id === employee.id ? ' (you)' : ''}
                    </Text>
                    <Icon name={emp.hrHealthConsent ? 'shield' : 'lock'} size={18} color={emp.hrHealthConsent ? colors.success : colors.textMuted} />
                  </TouchableOpacity>
                ))}
                <View style={{ height: 12 }} />
                <HrIdReviewCard onMessage={showToast} />
              </>
            )}
            {!isCloudMode && <Hint icon="info" text="Offline mode: HR tools need the server." />}
          </>
        );
      }
      case 'about':
        return (
          <>
            <PageHero icon="lotus" tint={colors.primaryGlow} bg={colors.primarySoftBg} text="PulseCorp: small healthy habits at work." />
            <Hint icon="info" text="Not a medical device. No diagnosis or treatment." />
            <Hint icon="shield" text="Your health data is private by default." />
          </>
        );
      case 'developer':
        return (
          <>
            <PageHero icon="tools" tint={colors.textSecondary} bg={colors.backgroundElevated} text="Technical details." />
            <View style={styles.diagBox}>
              <Text style={styles.diagLine}><Text style={styles.diagBold}>Step sensor: </Text>{liveDiagnostics.sensorStatus}</Text>
              <Text style={styles.diagLine}><Text style={styles.diagBold}>OS health store: </Text>{liveDiagnostics.nativeHealthStoreStatus}</Text>
              <Text style={styles.diagLine}>
                <Text style={styles.diagBold}>Stride / BMR / BMI: </Text>
                {userProfile?.strideLengthMeters || 0} m · {userProfile?.bmrKcal || 0} kcal · {userProfile?.bmi || 0}
              </Text>
              <Text style={styles.diagLine}>
                <Text style={styles.diagBold}>Motion: </Text>
                {liveDiagnostics.movementState} · {liveDiagnostics.cadenceStepsPerMin} SPM · {liveDiagnostics.accelerationMagnitudeG.toFixed(2)}g (peak {liveDiagnostics.peakGForce.toFixed(2)}g)
              </Text>
              <Text style={styles.diagLine}>
                <Text style={styles.diagBold}>Shake filter: </Text>
                {liveDiagnostics.antiCheatStatus} ({liveDiagnostics.rejectedShakeSteps} blocked)
              </Text>
              <Text style={styles.diagLine}><Text style={styles.diagBold}>Storage key: </Text>{liveDiagnostics.dailyStorageKey}</Text>
              <Text style={styles.diagLine}>
                <Text style={styles.diagBold}>Database: </Text>
                {isCloudMode ? `MongoDB via ${serverUrl || '(address not detected)'}` : 'None (offline, this device)'}
              </Text>
              <Text style={styles.diagLine}>
                <Text style={styles.diagBold}>Last upload: </Text>
                {liveDiagnostics.cloudSyncStatus}
                {liveDiagnostics.lastCloudSyncIso ? ` · ${new Date(liveDiagnostics.lastCloudSyncIso).toLocaleTimeString()}` : ''}
              </Text>
            </View>
            <NavRow
              icon="refresh"
              title="Re-check sensors"
              hideArrow
              onPress={async () => {
                await requestAllHealthPermissions();
                await forceSyncNow();
                showToast('Re-checked');
              }}
            />
            <NavRow icon="folder" title="Saved data" onPress={handleInspectDatabase} />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerBtn}
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel={page ? 'Back to settings' : 'Close settings'}
        >
          <Icon name="arrowLeft" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{pageTitle}</Text>
        <View style={styles.headerBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {toastMsg && (
          <View style={styles.toast} accessibilityRole="alert">
            <Icon name="check" size={14} color={colors.primary} />
            <Text style={styles.toastText}>{toastMsg}</Text>
          </View>
        )}

        {page ? (
          renderPage()
        ) : (
          <>
            <View style={styles.search}>
              <Icon name="search" size={18} color={colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Search"
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Search settings"
              />
              {!!query && (
                <TouchableOpacity onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search">
                  <Icon name="close" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>

            {filteredSections.map((section) => (
              <View key={section.title}>
                <SectionTitle>{section.title}</SectionTitle>
                {section.rows.map((r) => (
                  <NavRow
                    key={r.key}
                    icon={r.icon}
                    tint={r.tint}
                    title={r.title}
                    value={r.value}
                    onPress={() => {
                      triggerHapticSelection();
                      setPage(r.key);
                    }}
                  />
                ))}
              </View>
            ))}
            {filteredSections.length === 0 && <Hint icon="search" text="Nothing found" />}

            {!q && (
              <>
                <View style={styles.divider} />
                <NavRow icon="logout" title="Sign out" hideArrow onPress={logout} />
                <NavRow icon="trash" title="Delete account" danger hideArrow onPress={() => setDeleteConfirmVisible(true)} />
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* HR: one person's health (only if they opted in) */}
      <Modal visible={inspectedEmployee !== null} transparent animationType="fade" onRequestClose={() => setInspectedEmployee(null)}>
        <View style={styles.modalOverlay}>
          {inspectedEmployee && (
            <View style={styles.modalSheet}>
              <View style={styles.modalHeader}>
                <Avatar name={inspectedEmployee.name} photoUrl={inspectedEmployee.photoUrl} size={44} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>{inspectedEmployee.name}</Text>
                  <Text style={styles.modalSub}>{inspectedEmployee.lastSyncedAt}</Text>
                </View>
                <TouchableOpacity style={styles.closeCircle} onPress={() => setInspectedEmployee(null)} accessibilityRole="button" accessibilityLabel="Close">
                  <Icon name="close" size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <View style={styles.statRow}>
                <View style={styles.statBox}>
                  <Icon name="steps" size={22} color={colors.link} />
                  <Text style={styles.statValue}>{inspectedEmployee.metrics.steps.toLocaleString()}</Text>
                  <Text style={styles.statLabel}>/ {inspectedEmployee.metrics.stepsGoal.toLocaleString()}</Text>
                </View>
                <View style={styles.statBox}>
                  <Icon name="heart" size={22} color={colors.heartRate} />
                  <Text style={styles.statValue}>{inspectedEmployee.metrics.bpm > 0 ? inspectedEmployee.metrics.bpm : '—'}</Text>
                  <Text style={styles.statLabel}>bpm</Text>
                </View>
              </View>
              <View style={styles.statRow}>
                <View style={styles.statBox}>
                  <Icon name="sleep" size={22} color={colors.sleep} />
                  <Text style={styles.statValue}>{inspectedEmployee.metrics.sleepHours}</Text>
                  <Text style={styles.statLabel}>sleep</Text>
                </View>
                <View style={styles.statBox}>
                  <Icon name="calories" size={22} color={colors.calories} />
                  <Text style={styles.statValue}>{inspectedEmployee.metrics.activeKcal}</Text>
                  <Text style={styles.statLabel}>kcal</Text>
                </View>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* developer: saved data on this phone */}
      <Modal visible={dbInspectorVisible} transparent animationType="fade" onRequestClose={() => setDbInspectorVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Icon name="folder" size={22} color={colors.textPrimary} />
              <Text style={[styles.modalTitle, { flex: 1 }]}>Saved data</Text>
              <TouchableOpacity style={styles.closeCircle} onPress={() => setDbInspectorVisible(false)} accessibilityRole="button" accessibilityLabel="Close">
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {dbSnapshot.map((row) => (
                <View key={row.key} style={styles.storageCard}>
                  <View style={styles.storageHeader}>
                    <Text style={styles.storageTitle}>{row.key}</Text>
                    <Text style={[styles.storageStatus, { color: row.status === 'EMPTY' ? colors.danger : colors.primaryGlow }]}>{row.status}</Text>
                  </View>
                  <Text style={styles.storagePreview}>{row.preview}</Text>
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleInspectDatabase} accessibilityRole="button">
              <Icon name="refresh" size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Refresh</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={deleteConfirmVisible} transparent animationType="fade" onRequestClose={() => setDeleteConfirmVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { alignItems: 'center' }]}>
            <IconBubble name="trash" tint={colors.danger} bg="#FDECEC" size={64} />
            <Text style={[styles.modalTitle, { marginTop: 12 }]}>Delete account?</Text>
            <Text style={styles.deleteText}>Your profile, health data, posts and messages will be gone forever.</Text>
            <View style={styles.deleteButtons}>
              <TouchableOpacity style={[styles.primaryBtn, styles.greyBtn]} onPress={() => setDeleteConfirmVisible(false)} accessibilityRole="button">
                <Text style={[styles.primaryBtnText, { color: colors.textPrimary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, backgroundColor: colors.danger }]}
                onPress={async () => {
                  await triggerHapticNotification();
                  setDeleteConfirmVisible(false);
                  try {
                    await deleteAccount();
                  } catch (err) {
                    showToast(err?.message || 'Could not delete. Nothing was removed.');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel="Confirm permanent account deletion"
              >
                <Text style={styles.primaryBtnText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingTop: Platform.OS === 'web' ? 46 : 8,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DBDBE3',
  },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800', color: colors.textPrimary },
  content: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 40 },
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
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#EFEFF4',
    marginBottom: 4,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.textPrimary, paddingVertical: 8 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: colors.textMuted, marginTop: 18, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52 },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '500', color: colors.textPrimary },
  rowValue: { fontSize: 14, color: colors.textMuted },
  bubble: { alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', paddingVertical: 18, gap: 10 },
  heroText: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  hintText: { flex: 1, fontSize: 13 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginBottom: 10 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  chipTextActive: { color: '#FFFFFF' },
  tickRow: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  tick: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.backgroundElevated,
  },
  tickOn: { borderColor: colors.success, backgroundColor: '#F0FBF6' },
  tickLabel: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  tickBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickBoxOn: { backgroundColor: colors.success, borderColor: colors.success },
  smallBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#EFEFF4',
    justifyContent: 'center',
  },
  smallBtnText: { fontSize: 13, fontWeight: '700', color: colors.textPrimary },
  statRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  statBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  statValue: { fontSize: 18, fontWeight: '900', color: colors.textPrimary, marginTop: 4 },
  statLabel: { fontSize: 12, color: colors.textSecondary },
  divider: { height: 1, backgroundColor: colors.divider, marginVertical: 12 },
  diagBox: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 14,
    padding: 12,
    gap: 6,
    marginBottom: 8,
  },
  diagLine: { fontSize: 12, color: colors.textSecondary, lineHeight: 18 },
  diagBold: { fontWeight: '700', color: colors.textPrimary },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(22, 22, 28, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  modalSheet: { width: '100%', maxWidth: 388, backgroundColor: colors.background, borderRadius: 24, padding: 20 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  modalSub: { fontSize: 12, color: colors.textSecondary },
  closeCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EFEFF4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storageCard: { backgroundColor: colors.backgroundElevated, borderRadius: 12, padding: 10, marginBottom: 10 },
  storageHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  storageTitle: { fontSize: 11, fontWeight: '800', color: colors.textPrimary, flex: 1 },
  storageStatus: { fontSize: 10, fontWeight: '700' },
  storagePreview: { fontSize: 10.5, color: colors.textSecondary },
  primaryBtn: {
    minHeight: 48,
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  greyBtn: { flex: 1, backgroundColor: '#EFEFF4' },
  deleteText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginTop: 6 },
  deleteButtons: { flexDirection: 'row', gap: 10, alignSelf: 'stretch' },
});
