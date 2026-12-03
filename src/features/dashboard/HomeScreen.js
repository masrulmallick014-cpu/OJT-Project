import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useWellness } from '../../context/WellnessContext';
import { colors } from '../../theme/colors';
import { Icon, BloomingFlowerIllustration } from '../../components/common/Icon';
import { ProgressRing } from '../../components/common/ProgressRing';
import { weeklySuggestion } from '../../utils/weeklySummary';
import {
  triggerHapticImpact,
  triggerHapticNotification,
  triggerHapticSelection,
} from '../../utils/haptics';

const FOCUS_OPTIONS = [
  { key: 'balanced', label: '⚖️ Balanced' },
  { key: 'calm', label: '🧘 Calm' },
  { key: 'movement', label: '🚶 Move' },
  { key: 'hydration', label: '💧 Water' },
];

export const HomeScreen = () => {
  const {
    employee,
    userProfile,
    liveDiagnostics,
    forceSyncNow,
    metrics,
    hydration,
    mindfulMinutes,
    activityLogs,
    joinedChallengeIds,
    personalizationPrefs,
    updatePersonalizationPrefs,
    healthSyncPaused,
    togglePauseHealthSync,
    setActiveTab,
    addWaterIntake,
    logWorkoutActivity,
    completeMindfulSession,
    setStepGoal,
    currentQuote,
    refreshQuote,
    isSyncing,
    syncState,
    proposedActivities,
    selectedWinningActivity,
    walkingCompetition,
    toggleJoinWellnessActivity,
    weeklySummary,
  } = useWellness();

  const [quickToast, setQuickToast] = useState(null);
  const [customizeModalVisible, setCustomizeModalVisible] = useState(false);

  const [calmModalVisible, setCalmModalVisible] = useState(false);
  const [breathRunning, setBreathRunning] = useState(true);
  const [breathSecondsLeft, setBreathSecondsLeft] = useState(120);
  const [breathPhase, setBreathPhase] = useState('Inhale (4s)');
  const [breathCompletedSummary, setBreathCompletedSummary] = useState(false);

  const [walkModalVisible, setWalkModalVisible] = useState(false);

  const firstName = (userProfile?.fullName || employee.name || 'Friend').split(' ')[0];
  const visibleMetrics = personalizationPrefs?.visibleHomeMetrics || {
    steps: true,
    hydration: true,
    mindful: true,
    heartRate: false,
    sleep: false,
    weeklyRecap: true,
    teamUpdates: true,
  };
  const activeFocus = personalizationPrefs?.wellnessFocus || 'balanced';

  useEffect(() => {
    if (!calmModalVisible || !breathRunning || breathCompletedSummary) return;
    const interval = setInterval(() => {
      setBreathSecondsLeft((prev) => {
        if (prev <= 1) {
          completeMindfulSession(2, {
            title: '2-Min Box Breathing Reset',
            category: 'Breathing',
          });
          setBreathRunning(false);
          setBreathCompletedSummary(true);
          return 0;
        }
        const next = prev - 1;
        const mod = (120 - next) % 12;
        if (mod < 4) setBreathPhase('Inhale (4s)');
        else if (mod < 8) setBreathPhase('Hold (4s)');
        else setBreathPhase('Exhale (4s)');
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [calmModalVisible, breathRunning, breathCompletedSummary, completeMindfulSession]);

  const showToast = (message) => {
    setQuickToast(message);
    setTimeout(() => {
      setQuickToast((prev) => (prev === message ? null : prev));
    }, 3200);
  };

  const handleLogWater = async () => {
    await triggerHapticSelection();
    addWaterIntake(250);
    showToast('+250 ml water');
  };

  const handleStartBreathing = async () => {
    await triggerHapticSelection();
    setBreathSecondsLeft(120);
    setBreathCompletedSummary(false);
    setBreathRunning(true);
    setCalmModalVisible(true);
  };

  const handleQuickWalk = async (minutes) => {
    await triggerHapticNotification();
    logWorkoutActivity('Walking', minutes);
    setWalkModalVisible(false);
    showToast(`${minutes}-min walk logged`);
  };

  const handleRefreshReadings = async () => {
    if (healthSyncPaused) {
      togglePauseHealthSync();
      showToast('Sync on');
      return;
    }
    await triggerHapticImpact();
    await forceSyncNow();
    showToast('Updated');
  };

  const toggleVisibleMetric = (metricKey) => {
    updatePersonalizationPrefs({
      visibleHomeMetrics: {
        ...visibleMetrics,
        [metricKey]: !visibleMetrics[metricKey],
      },
    });
  };

  // pick one suggestion based on focus and progress
  const getRecommendedAction = () => {
    if (activeFocus === 'calm' || (activeFocus === 'balanced' && mindfulMinutes === 0)) {
      return {
        icon: 'lotus',
        tint: colors.primaryGlow,
        bg: colors.primarySoftBg,
        title: '2-min breathing',
        subtitle: 'Calm down before your next task',
        ctaLabel: 'Start',
        onPress: handleStartBreathing,
      };
    }
    if (
      activeFocus === 'hydration' ||
      (activeFocus === 'balanced' && hydration.glassesCount < 3)
    ) {
      return {
        icon: 'droplet',
        tint: colors.cyan,
        bg: '#E6FAFD',
        title: 'Drink water',
        subtitle: `${hydration.glassesCount} glasses today`,
        ctaLabel: '+250 ml',
        onPress: handleLogWater,
      };
    }
    return {
      icon: 'steps',
      tint: colors.link,
      bg: '#EEF0FF',
      title: '10-min walk',
      subtitle: 'Move a little, focus better',
      ctaLabel: 'Log walk',
      onPress: () => setWalkModalVisible(true),
    };
  };

  const recommended = getRecommendedAction();

  // tip based on the last 7 days
  const gentleSuggestion = weeklySuggestion(weeklySummary);

  // labels for steps and watch readings
  const perms = liveDiagnostics.permissions;
  const stepPermissionNeeded =
    perms.pedometer === 'DENIED' && perms.steps === 'DENIED';
  const stepSensorActive =
    !healthSyncPaused && liveDiagnostics.sensorStatus === 'LIVE_PEDOMETER_STREAMING';
  const lastUpdatedLabel = metrics.lastSyncedAt
    ? `Updated ${new Date(metrics.lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    : 'No data yet';

  const stepStatusLabel = healthSyncPaused
    ? 'Sync paused'
    : isSyncing
    ? 'Checking…'
    : syncState === 'failed'
    ? "Couldn't read. Tap Refresh"
    : stepPermissionNeeded
    ? 'Sensor off · log by hand'
    : stepSensorActive
    ? 'Live'
    : 'Phone + manual';

  const hrStatusLabel = metrics.heartRate.hasReading
    ? `${metrics.heartRate.currentBpm} BPM`
    : perms.heartRate === 'DENIED'
    ? 'Permission needed'
    : 'No reading yet';

  const sleepStatusLabel = metrics.sleep.hasReading
    ? metrics.sleep.hoursFormatted
    : perms.sleep === 'DENIED'
    ? 'Permission needed'
    : 'No reading yet';

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {quickToast && (
          <View style={styles.toastBanner} accessibilityRole="alert">
            <Icon name="check" size={15} color={colors.primary} />
            <Text style={styles.toastText}>{quickToast}</Text>
          </View>
        )}

        <View style={styles.greetingSection}>
          <View style={styles.greetingTitleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.greetingTitle}>Welcome back, {firstName}</Text>
              <Text style={styles.greetingSub}>“{currentQuote.quote}”</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <TouchableOpacity
                onPress={async () => {
                  await triggerHapticSelection();
                  refreshQuote();
                  showToast('New quote');
                }}
                style={styles.sunIconBtn}
                accessibilityRole="button"
                accessibilityLabel="Refresh daily inspiration quote"
              >
                <Icon name="sun" size={20} color="#C9963E" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  await triggerHapticSelection();
                  setCustomizeModalVisible(true);
                }}
                style={styles.customizePillBtn}
                accessibilityRole="button"
                accessibilityLabel="Customize Today screen metrics and focus"
              >
                <Icon name="grid" size={14} color={colors.textPrimary} />
                <Text style={styles.customizePillText}>Edit</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        <View style={styles.recommendedCard}>
          <Text style={styles.recommendedEyebrow}>NEXT STEP</Text>
          <View style={styles.recommendedRow}>
            <View style={[styles.recommendedIcon, { backgroundColor: recommended.bg }]}>
              <Icon name={recommended.icon} size={28} color={recommended.tint} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.recommendedTitle}>{recommended.title}</Text>
              <Text style={styles.recommendedSub}>{recommended.subtitle}</Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.recommendedPrimaryBtn}
            onPress={recommended.onPress}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={recommended.ctaLabel}
          >
            <Text style={styles.recommendedPrimaryBtnText}>{recommended.ctaLabel}</Text>
          </TouchableOpacity>
        </View>

        {visibleMetrics.steps && (
          <LinearGradient
            colors={['#E0D2F9', '#ECE3FB', '#F4F0FC']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.primaryGoalCard}
          >
            <View style={styles.goalCardHeader}>
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="steps" size={22} color={colors.primary} />
                <Text style={styles.goalTitle}>Steps</Text>
              </View>
              <TouchableOpacity
                style={styles.refreshPillBtn}
                onPress={handleRefreshReadings}
                disabled={isSyncing}
                accessibilityRole="button"
                accessibilityLabel={
                  healthSyncPaused
                    ? 'Resume health sensor sync'
                    : 'Refresh step and health readings'
                }
              >
                {isSyncing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <Icon name="refresh" size={14} color={colors.primary} />
                    <Text style={styles.refreshPillText}>
                      {healthSyncPaused ? 'Resume' : 'Refresh'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View style={styles.goalMainRow}>
              <ProgressRing
                radius={54}
                strokeWidth={10}
                progress={metrics.steps.percentage}
                color={colors.primary}
                gradientColors={['#3C1B74', '#7536E2']}
                trackColor="#E1D4F7"
              >
                <View style={styles.ringCenter}>
                  <Text style={styles.ringPct}>{metrics.steps.percentage}%</Text>
                </View>
              </ProgressRing>

              <View style={styles.goalNumbersCol}>
                <Text style={styles.bigStepsText}>
                  {metrics.steps.current.toLocaleString()}
                </Text>
                <Text style={styles.goalTargetText}>
                  of {metrics.steps.goal.toLocaleString()}
                </Text>
                <View style={styles.goalMetaRow}>
                  <Icon name="clock" size={13} color={colors.textSecondary} />
                  <Text style={styles.goalMetaText}>
                    ~{metrics.steps.activeMinutes || Math.round(metrics.steps.current / 100)} min
                  </Text>
                  <Icon name="arrowRight" size={13} color={colors.textSecondary} />
                  <Text style={styles.goalMetaText}>{metrics.steps.distanceKm} km</Text>
                </View>
              </View>
            </View>

            <View style={styles.goalPresetRow}>
              <Icon name="trophy" size={16} color={colors.textSecondary} />
              {[6000, 8000, 10000].map((target) => {
                const active = metrics.steps.goal === target;
                return (
                  <TouchableOpacity
                    key={target}
                    style={[styles.goalPresetChip, active && styles.goalPresetChipActive]}
                    onPress={async () => {
                      await triggerHapticSelection();
                      setStepGoal(target);
                      showToast(`Goal: ${target.toLocaleString()} steps`);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Set daily step goal to ${target} steps`}
                  >
                    <Text
                      style={[
                        styles.goalPresetChipText,
                        active && styles.goalPresetChipTextActive,
                      ]}
                    >
                      {(target / 1000).toFixed(0)}k
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.statusStrip}>
              <View
                style={[
                  styles.statusDot,
                  stepSensorActive
                    ? { backgroundColor: colors.success }
                    : syncState === 'failed'
                    ? { backgroundColor: colors.danger }
                    : { backgroundColor: '#8A8E89' },
                ]}
              />
              <Text style={styles.statusStripText}>
                {stepStatusLabel} · {lastUpdatedLabel}
              </Text>
            </View>
          </LinearGradient>
        )}

        <Text style={styles.sectionHeaderLabel}>QUICK ACTIONS</Text>
        <View style={styles.quickActionsCol}>
          {visibleMetrics.hydration && (
            <TouchableOpacity
              style={styles.quickActionCard}
              onPress={handleLogWater}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Log 250 milliliters of water. Current total ${hydration.currentMl} of ${hydration.goalMl} milliliters`}
            >
              <View style={[styles.quickActionIconBox, { backgroundColor: '#E6FAFD' }]}>
                <Icon name="droplet" size={20} color={colors.cyan} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.quickActionTitle}>Water</Text>
                <Text style={styles.quickActionSub}>
                  {hydration.currentMl} / {hydration.goalMl} ml
                </Text>
              </View>
              <View style={styles.quickActionCtaPill}>
                <Text style={styles.quickActionCtaText}>+250 ml</Text>
              </View>
            </TouchableOpacity>
          )}

          {visibleMetrics.mindful && (
            <TouchableOpacity
              style={styles.quickActionCard}
              onPress={handleStartBreathing}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Start 2-minute breathing reset"
            >
              <View style={[styles.quickActionIconBox, { backgroundColor: '#E0D2F9' }]}>
                <Icon name="lotus" size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.quickActionTitle}>Breathe</Text>
                <Text style={styles.quickActionSub}>2 min · {mindfulMinutes} min so far</Text>
              </View>
              <Icon name="arrowRight" size={18} color={colors.primary} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.quickActionCard}
            onPress={async () => {
              await triggerHapticSelection();
              setWalkModalVisible(true);
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Take a short walk"
          >
            <View style={[styles.quickActionIconBox, { backgroundColor: '#F5EBE1' }]}>
              <Icon name="steps" size={20} color="#AD1F53" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.quickActionTitle}>Walk</Text>
              <Text style={styles.quickActionSub}>10 · 20 · 30 min</Text>
            </View>
            <Icon name="arrowRight" size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {visibleMetrics.weeklyRecap && (
          <>
            <Text style={styles.sectionHeaderLabel}>THIS WEEK</Text>
            <View style={styles.weeklyRecapCard}>
              <View style={styles.weeklyRecapTopRow}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon
                    name={personalizationPrefs?.showStreaksAndCheckIns !== false ? 'flame' : 'calendar'}
                    size={20}
                    color={colors.accentGlow}
                  />
                  <Text style={styles.weeklyRecapTitle}>
                    {personalizationPrefs?.showStreaksAndCheckIns !== false
                      ? `${employee.currentStreakDays} check-ins`
                      : 'Your week'}
                  </Text>
                </View>
                <View style={styles.weeklyBadge}>
                  <Text style={styles.weeklyBadgeText}>No guilt</Text>
                </View>
              </View>

              <View style={styles.weeklyStatsRow}>
                {[
                  { key: 'steps', icon: 'steps', tint: colors.link, value: weeklySummary.totalSteps.toLocaleString(), label: 'steps' },
                  { key: 'water', icon: 'droplet', tint: colors.cyan, value: weeklySummary.waterGlasses, label: 'glasses' },
                  { key: 'calm', icon: 'lotus', tint: colors.primaryGlow, value: `${weeklySummary.mindfulMinutes}m`, label: 'calm' },
                  { key: 'walks', icon: 'sun', tint: colors.accentGlow, value: weeklySummary.walksLogged, label: 'walks' },
                ].map((s) => (
                  <View key={s.key} style={styles.weeklyStatItem} accessibilityLabel={`${s.value} ${s.label} this week`}>
                    <Icon name={s.icon} size={18} color={s.tint} />
                    <Text style={styles.weeklyStatVal}>{s.value}</Text>
                    <Text style={styles.weeklyStatLabel}>{s.label}</Text>
                  </View>
                ))}
              </View>
              <View style={styles.goalMetaRow}>
                <Icon name="calendar" size={13} color={colors.textSecondary} />
                <Text style={styles.weeklyRecapSub}>
                  {weeklySummary.activeDays}/7 active · {weeklySummary.goalDays} at goal
                </Text>
              </View>

              <View style={styles.gentleSuggestionBox}>
                <Icon name="sparkles" size={16} color={colors.primaryGlow} />
                <Text style={styles.gentleSuggestionText}>{gentleSuggestion}</Text>
              </View>
            </View>
          </>
        )}

        {/* watch data (hidden unless turned on) */}
        {(visibleMetrics.heartRate || visibleMetrics.sleep) && (
          <>
            <Text style={styles.sectionHeaderLabel}>WATCH</Text>
            <View style={styles.readingsGrid}>
              {visibleMetrics.heartRate && (
                <View style={styles.readingTile}>
                  <View style={styles.readingTileHeader}>
                    <Icon name="heart" size={16} color={colors.heartRate} />
                    <Text style={styles.readingTileLabel}>Heart Rate</Text>
                  </View>
                  <Text style={styles.readingTileValue}>{hrStatusLabel}</Text>
                  <Text style={styles.readingTileSub}>
                    {metrics.heartRate.hasReading
                      ? `Resting ${metrics.heartRate.restingBpm} · ${lastUpdatedLabel}`
                      : 'Connect a watch'}
                  </Text>
                </View>
              )}

              {visibleMetrics.sleep && (
                <View style={styles.readingTile}>
                  <View style={styles.readingTileHeader}>
                    <Icon name="sleep" size={16} color={colors.sleep} />
                    <Text style={styles.readingTileLabel}>Sleep</Text>
                  </View>
                  <Text style={styles.readingTileValue}>{sleepStatusLabel}</Text>
                  <Text style={styles.readingTileSub}>
                    {metrics.sleep.hasReading
                      ? `${metrics.sleep.qualityLabel || 'Recorded'} · ${lastUpdatedLabel}`
                      : 'No sleep data today'}
                  </Text>
                </View>
              )}
            </View>
          </>
        )}

        {visibleMetrics.teamUpdates && (
          <>
            <View style={styles.teamUpdatesHeaderRow}>
              <Text style={styles.sectionHeaderLabel}>TEAM</Text>
              <TouchableOpacity
                onPress={() => setActiveTab('leaderboard')}
                style={styles.viewAllBtn}
                accessibilityRole="button"
                accessibilityLabel="Open Challenges tab"
              >
                <Text style={styles.viewAllBtnText}>See all →</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.teamUpdatesCard}>
              <TouchableOpacity
                style={styles.teamUpdateRow}
                onPress={() => setActiveTab('leaderboard')}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <View style={[styles.updateIconCircle, { backgroundColor: '#E0D2F9' }]}>
                  <Icon name="trophy" size={17} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.teamUpdateTitle}>{walkingCompetition.title}</Text>
                  <Text style={styles.teamUpdateSub}>
                    You: {metrics.steps.current.toLocaleString()} steps
                  </Text>
                </View>
                <Icon name="chevronRight" size={16} color={colors.textMuted} />
              </TouchableOpacity>

              <View style={styles.rowDivider} />

              {selectedWinningActivity ? (
                <View style={styles.teamUpdateRow}>
                  <View style={[styles.updateIconCircle, { backgroundColor: '#F5EBE1' }]}>
                    <Icon name="calendar" size={17} color="#AD1F53" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.teamUpdateTitle}>{selectedWinningActivity.title}</Text>
                    <Text style={styles.teamUpdateSub}>
                      {selectedWinningActivity.suggestedTime} ·{' '}
                      {selectedWinningActivity.location} · {selectedWinningActivity.votesCount} votes
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.miniJoinBtn,
                      selectedWinningActivity.joinedUserIds.includes(employee.id) &&
                        styles.miniJoinBtnActive,
                    ]}
                    onPress={async () => {
                      await triggerHapticNotification();
                      toggleJoinWellnessActivity(selectedWinningActivity.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={
                      selectedWinningActivity.joinedUserIds.includes(employee.id)
                        ? 'Leave office activity'
                        : 'Join office activity'
                    }
                  >
                    <Text
                      style={[
                        styles.miniJoinBtnText,
                        selectedWinningActivity.joinedUserIds.includes(employee.id) &&
                          styles.miniJoinBtnTextActive,
                      ]}
                    >
                      {selectedWinningActivity.joinedUserIds.includes(employee.id)
                        ? '✓ Joined'
                        : '+ Join'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.teamUpdateRow}
                  onPress={() => setActiveTab('calm')}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <View style={[styles.updateIconCircle, { backgroundColor: '#F5EBE1' }]}>
                    <Icon name="plus" size={17} color="#AD1F53" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.teamUpdateTitle}>Suggest a team break</Text>
                    <Text style={styles.teamUpdateSub}>{proposedActivities.length} open</Text>
                  </View>
                  <Icon name="chevronRight" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          </>
        )}
      </ScrollView>

      <Modal
        visible={calmModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCalmModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {breathCompletedSummary ? 'Well done!' : 'Breathe'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.closeCircle}
                onPress={() => setCalmModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Exit breathing modal"
              >
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {breathCompletedSummary ? (
              <View style={styles.summaryBox}>
                <View style={styles.breathingAuraOuter}>
                  <BloomingFlowerIllustration size={110} />
                </View>
                <Text style={styles.summaryHeadline}>+2 calm minutes</Text>
                <Text style={styles.summaryBody}>Total: {mindfulMinutes} min</Text>
                <TouchableOpacity
                  style={[styles.primaryBtn, { width: '100%', marginTop: 12 }]}
                  onPress={() => {
                    setCalmModalVisible(false);
                    showToast('+2 calm minutes');
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>Done</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.breathingCenterBox}>
                  <View style={styles.breathingAuraOuter}>
                    <BloomingFlowerIllustration size={130} />
                  </View>
                  <Text style={styles.breathPhaseLabel}>
                    {breathRunning ? breathPhase : 'Paused'}
                  </Text>
                  <Text style={styles.breathTimerValue}>
                    {Math.floor(breathSecondsLeft / 60)}:
                    {String(breathSecondsLeft % 60).padStart(2, '0')}
                  </Text>
                  <View style={styles.breathStepsRow} accessibilityLabel="Breathe in 4 seconds, hold 4, out 4">
                    <Text style={styles.breathSubHint}>In 4</Text>
                    <Icon name="arrowRight" size={14} color={colors.textMuted} />
                    <Text style={styles.breathSubHint}>Hold 4</Text>
                    <Icon name="arrowRight" size={14} color={colors.textMuted} />
                    <Text style={styles.breathSubHint}>Out 4</Text>
                  </View>
                </View>

                <View style={styles.modalActionsRow}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => setBreathRunning((r) => !r)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.secondaryBtnText}>
                      {breathRunning ? 'Pause' : 'Resume'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={async () => {
                      await triggerHapticNotification();
                      completeMindfulSession(2, {
                        title: '2-Min Box Breathing Reset',
                        category: 'Breathing',
                      });
                      setBreathRunning(false);
                      setBreathCompletedSummary(true);
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.primaryBtnText}>Finish ✓</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={walkModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setWalkModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Log a walk</Text>
              </View>
              <TouchableOpacity
                style={styles.closeCircle}
                onPress={() => setWalkModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close walk modal"
              >
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.walkQuickBtnsCol}>
              {[
                { mins: 10, label: '10 min · ~1,050 steps' },
                { mins: 20, label: '20 min · ~2,100 steps' },
                { mins: 30, label: '30 min · ~3,150 steps' },
              ].map((item) => (
                <TouchableOpacity
                  key={item.mins}
                  style={styles.walkOptionBtn}
                  onPress={() => handleQuickWalk(item.mins)}
                  accessibilityRole="button"
                >
                  <Icon name="steps" size={16} color={colors.primary} />
                  <Text style={styles.walkOptionText}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={styles.openMoveModalBtn}
              onPress={() => {
                setWalkModalVisible(false);
                setActiveTab('activities');
              }}
              accessibilityRole="button"
            >
              <Text style={styles.openMoveModalBtnText}>
                Team walks →
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={customizeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCustomizeModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flex: 1 }]}>Edit Today</Text>
              <TouchableOpacity
                style={styles.closeCircle}
                onPress={() => setCustomizeModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close customize modal"
              >
                <Icon name="close" size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.customizeLabel}>MY FOCUS</Text>
            <View style={styles.focusChipsWrap}>
              {FOCUS_OPTIONS.map((opt) => {
                const selected = activeFocus === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.focusChip, selected && styles.focusChipActive]}
                    onPress={() => updatePersonalizationPrefs({ wellnessFocus: opt.key })}
                    accessibilityRole="button"
                  >
                    <Text
                      style={[
                        styles.focusChipText,
                        selected && styles.focusChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.customizeLabel, { marginTop: 12 }]}>SHOW</Text>
            {[
              { key: 'steps', icon: 'steps', tint: colors.link, label: 'Steps' },
              { key: 'hydration', icon: 'droplet', tint: colors.cyan, label: 'Water' },
              { key: 'mindful', icon: 'lotus', tint: colors.primaryGlow, label: 'Breathing' },
              { key: 'weeklyRecap', icon: 'calendar', tint: colors.accentGlow, label: 'This week' },
              { key: 'heartRate', icon: 'heart', tint: colors.heartRate, label: 'Heart rate' },
              { key: 'sleep', icon: 'sleep', tint: colors.sleep, label: 'Sleep' },
              { key: 'teamUpdates', icon: 'users', tint: colors.primaryGlow, label: 'Team' },
            ].map((item) => (
              <View key={item.key} style={styles.metricToggleRow}>
                <Icon name={item.icon} size={18} color={item.tint} />
                <Text style={styles.metricToggleLabel}>{item.label}</Text>
                <Switch
                  value={Boolean(visibleMetrics[item.key])}
                  onValueChange={() => toggleVisibleMetric(item.key)}
                  trackColor={{ false: '#CFCFDA', true: colors.primaryGlow }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel={`Show ${item.label}`}
                />
              </View>
            ))}

            <TouchableOpacity
              style={[styles.primaryBtn, { marginTop: 14, flex: 0 }]}
              onPress={() => setCustomizeModalVisible(false)}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 112,
  },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#E2D3FC',
    borderWidth: 1,
    borderColor: '#E0D0FB',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    marginBottom: 12,
  },
  toastText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
    flex: 1,
  },
  greetingSection: {
    marginBottom: 12,
  },
  greetingTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  greetingTitle: {
    fontSize: 25,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.4,
  },
  sunIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customizePillBtn: {
    minHeight: 44,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#EBEBEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customizePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  greetingSub: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  recommendedCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0D2F9',
    marginBottom: 16,
  },
  recommendedEyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: colors.primary,
  },
  recommendedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  recommendedIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recommendedTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 3,
  },
  recommendedSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 3,
    lineHeight: 18,
    marginBottom: 12,
  },
  recommendedPrimaryBtn: {
    minHeight: 48,
    backgroundColor: colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recommendedPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  primaryGoalCard: {
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E0D2F9',
    marginBottom: 18,
  },
  goalCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  goalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  refreshPillBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E0D2F9',
  },
  refreshPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  goalMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 12,
  },
  ringCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringPct: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  goalNumbersCol: {
    flex: 1,
  },
  bigStepsText: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.8,
  },
  goalTargetText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  goalMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  goalMetaText: {
    fontSize: 12.5,
    color: colors.primary,
    fontWeight: '600',
    marginRight: 6,
  },
  goalPresetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  goalPresetChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderWidth: 1,
    borderColor: '#E0D2F9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  goalPresetChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  goalPresetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  goalPresetChipTextActive: {
    color: '#FFFFFF',
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusStripText: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '500',
    flex: 1,
  },
  sectionHeaderLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: '#5E5E6B',
    marginBottom: 10,
  },
  quickActionsCol: {
    gap: 10,
    marginBottom: 18,
  },
  quickActionCard: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  quickActionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  quickActionSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  quickActionCtaPill: {
    backgroundColor: '#E0D2F9',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  quickActionCtaText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  weeklyRecapCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 18,
  },
  weeklyRecapTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  weeklyRecapTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  weeklyRecapSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 17,
  },
  weeklyBadge: {
    backgroundColor: '#ECE3FB',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  weeklyBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.primary,
  },
  weeklyStatsRow: {
    flexDirection: 'row',
    backgroundColor: '#F9F9FB',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#E6E6EB',
    justifyContent: 'space-around',
  },
  weeklyStatItem: {
    alignItems: 'center',
    gap: 2,
  },
  weeklyStatVal: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
  },
  weeklyStatLabel: {
    fontSize: 10.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  gentleSuggestionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    backgroundColor: '#ECE3FB',
    borderRadius: 12,
    padding: 10,
  },
  gentleSuggestionText: {
    flex: 1,
    fontSize: 13,
    color: colors.primary,
    fontWeight: '600',
    lineHeight: 17,
  },
  readingsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 18,
  },
  readingTile: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  readingTileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  readingTileLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  readingTileValue: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  readingTileSub: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 3,
    lineHeight: 15,
  },
  teamUpdatesHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  viewAllBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  viewAllBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primary,
  },
  teamUpdatesCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 16,
  },
  teamUpdateRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  updateIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  teamUpdateTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  teamUpdateSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#EBEBEF',
    marginVertical: 10,
  },
  miniJoinBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#F9F9FB',
    borderWidth: 1,
    borderColor: '#CFCFDA',
    justifyContent: 'center',
  },
  miniJoinBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  miniJoinBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  miniJoinBtnTextActive: {
    color: '#FFFFFF',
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
    maxWidth: 385,
    backgroundColor: '#FAF8F3',
    borderRadius: 28,
    padding: 22,
    borderWidth: 1,
    borderColor: '#DDDDE5',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  closeCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#EBEBEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  breathingCenterBox: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  breathingAuraOuter: {
    width: 148,
    height: 148,
    borderRadius: 74,
    backgroundColor: '#E9DFFB',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  breathPhaseLabel: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.primary,
  },
  breathTimerValue: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.textPrimary,
    marginVertical: 4,
  },
  breathStepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  breathSubHint: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  summaryBox: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  summaryHeadline: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 6,
  },
  summaryBody: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: '#EBEBEF',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  primaryBtn: {
    flex: 1.4,
    minHeight: 48,
    backgroundColor: colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  walkQuickBtnsCol: {
    gap: 10,
    marginBottom: 14,
  },
  walkOptionBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2D7F4',
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  walkOptionText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  openMoveModalBtn: {
    minHeight: 48,
    backgroundColor: '#E0D2F9',
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  openMoveModalBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.primary,
  },
  customizeLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  focusChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  focusChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    justifyContent: 'center',
  },
  focusChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  focusChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  focusChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  metricToggleRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EBEBEF',
  },
  metricToggleLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    flex: 1,
  },
});
