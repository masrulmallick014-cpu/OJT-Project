// Round profile photo, used everywhere a person is shown.
// - photoUrl: from the server ("/api/avatars/...") or a data: link in offline mode
// - no photo: colorful initials, the color is picked from the name so it stays the same
// - ring: 'story' draws the sunset gradient ring, 'seen' a light gray ring
// - onEdit: shows a small camera badge (used on your own profile)
import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../../theme/colors';
import { resolvePhotoUrl } from '../../services/apiClient';
import { Icon } from './Icon';

const INITIALS_GRADIENTS = [
  ['#FF9A62', '#F0386B'],
  ['#A78BFA', '#7C3AED'],
  ['#60A5FA', '#4F46E5'],
  ['#34D399', '#059669'],
  ['#FBBF24', '#F97316'],
  ['#F472B6', '#DB2777'],
];

export function initialsFrom(name) {
  const value = String(name || '')
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return value || '?';
}

function gradientFor(name) {
  const text = String(name || '');
  let sum = 0;
  for (let i = 0; i < text.length; i += 1) sum = (sum + text.charCodeAt(i)) % 997;
  return INITIALS_GRADIENTS[sum % INITIALS_GRADIENTS.length];
}

export const Avatar = ({ name, photoUrl, size = 40, ring = 'none', onPress, onEdit, style }) => {
  const [failed, setFailed] = useState(false);
  const uri = failed ? null : resolvePhotoUrl(photoUrl);

  const ringWidth = ring === 'none' ? 0 : Math.max(2, Math.round(size * 0.045));
  const gap = ring === 'none' ? 0 : Math.max(2, Math.round(size * 0.04));
  const inner = size - 2 * (ringWidth + gap);

  const face = uri ? (
    <Image
      source={{ uri }}
      style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: colors.divider }}
      onError={() => setFailed(true)}
      accessibilityIgnoresInvertColors
    />
  ) : (
    <LinearGradient
      colors={gradientFor(name)}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: inner, height: inner, borderRadius: inner / 2, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: Math.max(10, inner * 0.38) }}>
        {initialsFrom(name)}
      </Text>
    </LinearGradient>
  );

  const withGap = (
    <View style={{ width: size - 2 * ringWidth, height: size - 2 * ringWidth, borderRadius: size, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
      {face}
    </View>
  );

  let body = face;
  if (ring === 'story') {
    body = (
      <LinearGradient
        colors={colors.gradients.brand}
        start={{ x: 0, y: 1 }}
        end={{ x: 1, y: 0 }}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
      >
        {withGap}
      </LinearGradient>
    );
  } else if (ring === 'seen') {
    body = (
      <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: ringWidth, borderColor: '#DBDBE3', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: inner + 2 * gap, height: inner + 2 * gap, alignItems: 'center', justifyContent: 'center' }}>{face}</View>
      </View>
    );
  }

  const badgeSize = Math.max(20, Math.round(size * 0.3));
  const content = (
    <View style={[{ width: size, height: size }, style]}>
      {body}
      {onEdit ? (
        <TouchableOpacity
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel="Change profile photo"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={[styles.badge, { width: badgeSize, height: badgeSize, borderRadius: badgeSize / 2 }]}
        >
          <LinearGradient
            colors={colors.gradients.primaryButton}
            style={{ width: '100%', height: '100%', borderRadius: badgeSize / 2, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="camera" size={Math.round(badgeSize * 0.55)} color="#FFFFFF" />
          </LinearGradient>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  if (!onPress) return content;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`${name || 'User'} profile photo`}>
      {content}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: '#FFFFFF',
  },
});
