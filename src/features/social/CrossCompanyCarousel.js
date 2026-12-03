import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useFriendRequests } from '../../lib/communityStore';
import { colors } from '../../theme/colors';
import { Avatar } from '../../components/common/Avatar';
import {
  triggerHapticImpact,
  triggerHapticNotification,
  triggerHapticSelection,
} from '../../utils/haptics';

export const CrossCompanyCarousel = ({
  onOpenChatWithFriendship,
  onOpenRequestsInbox,
}) => {
  const {
    profiles,
    getRelationshipWith,
    sendRequest,
    acceptRequest,
  } = useFriendRequests();

  const handleActionPress = async (profile) => {
    const rel = getRelationshipWith(profile.id);
    if (rel.status === 'ACCEPTED' && rel.record) {
      await triggerHapticSelection();
      onOpenChatWithFriendship(rel.record.id, profile);
      return;
    }
    if (rel.status === 'PENDING_INCOMING' && rel.record) {
      await triggerHapticNotification(Haptics.NotificationFeedbackType.Success);
      const accepted = acceptRequest(rel.record.id);
      if (accepted) {
        onOpenChatWithFriendship(accepted.id, profile);
      }
      return;
    }
    if (rel.status === 'NONE') {
      await triggerHapticImpact(Haptics.ImpactFeedbackStyle.Medium);
      sendRequest(profile.id);
      return;
    }
    await triggerHapticSelection();
    onOpenRequestsInbox();
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.eyebrow}>SAMPLE PROFILES</Text>
        <Text style={styles.title}>👋 People to meet</Text>
        <Text style={styles.subtitle}>☕ Coffee · 🚶 Walks · 🎓 Mentoring</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {profiles.map((profile) => {
          const rel = getRelationshipWith(profile.id);
          let buttonLabel = '+ Connect';
          let isSecondary = false;
          if (rel.status === 'PENDING_OUTGOING') {
            buttonLabel = 'Requested';
            isSecondary = true;
          } else if (rel.status === 'PENDING_INCOMING') {
            buttonLabel = 'Accept Request';
          } else if (rel.status === 'ACCEPTED') {
            buttonLabel = 'Message 💬';
            isSecondary = true;
          }

          return (
            <View key={profile.id} style={styles.card}>
              <View style={styles.cardTopRow}>
                <Avatar name={profile.full_name} photoUrl={profile.photo_url} size={52} ring="story" />
                <View style={styles.demoBadge}>
                  <Text style={styles.demoBadgeText}>Demo Profile</Text>
                </View>
              </View>

              <Text style={styles.name} numberOfLines={1}>
                {profile.full_name}
              </Text>
              <Text style={styles.companyRole} numberOfLines={1}>
                {profile.company_name} · {profile.role_title}
              </Text>

              <View style={styles.vibePill}>
                <Text style={styles.vibePillText}>{profile.vibe_status}</Text>
              </View>

              <View style={styles.interestsRow}>
                {profile.interests.slice(0, 2).map((tag) => (
                  <View key={tag} style={styles.interestChip}>
                    <Text style={styles.interestChipText}>{tag}</Text>
                  </View>
                ))}
              </View>

              <TouchableOpacity
                onPress={() => handleActionPress(profile)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`${buttonLabel} with ${profile.full_name}`}
                style={[
                  styles.actionBtn,
                  isSecondary && styles.actionBtnSecondary,
                ]}
              >
                <Text
                  style={[
                    styles.actionBtnText,
                    isSecondary && styles.actionBtnTextSecondary,
                  ]}
                >
                  {buttonLabel}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#F9F9FB',
    borderRadius: 20,
    paddingVertical: 16,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 14,
  },
  headerRow: {
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  eyebrow: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.primary,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  subtitle: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  scrollContent: {
    paddingHorizontal: 14,
    gap: 12,
  },
  card: {
    width: 196,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  demoBadge: {
    backgroundColor: '#EDEDF1',
    borderWidth: 1,
    borderColor: '#D8D8E1',
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  demoBadgeText: {
    fontSize: 8.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  name: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  companyRole: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  vibePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#ECE3FB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginTop: 8,
  },
  vibePillText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.primary,
  },
  interestsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 8,
    marginBottom: 12,
  },
  interestChip: {
    backgroundColor: '#F9F9FB',
    borderWidth: 1,
    borderColor: '#E6E6EB',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  interestChipText: {
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  actionBtn: {
    marginTop: 'auto',
    backgroundColor: colors.primary,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnSecondary: {
    backgroundColor: '#ECE3FB',
    borderWidth: 1,
    borderColor: '#E0D2F9',
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  actionBtnTextSecondary: {
    color: colors.primary,
  },
});
