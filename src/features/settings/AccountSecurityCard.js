// Settings > Account security (server mode only)
// - change password (other devices get logged out)
// - log out everywhere
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useWellness } from '../../context/WellnessContext';
import { colors } from '../../theme/colors';

export const AccountSecurityCard = ({ onMessage }) => {
  const { isCloudMode, changePassword, logoutEverywhere } = useWellness();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!isCloudMode) return null;

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleChange = async () => {
    setError(null);
    if (newPassword.length < 8) return setError('The new password must have at least 8 characters.');
    if (newPassword !== confirmPassword) return setError('The new passwords do not match.');
    setBusy(true);
    const res = await changePassword(currentPassword, newPassword);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    reset();
    setOpen(false);
    onMessage?.('Password changed. Other devices were signed out.');
    return undefined;
  };

  const handleLogoutEverywhere = async () => {
    setBusy(true);
    const res = await logoutEverywhere();
    setBusy(false);
    if (!res.ok) onMessage?.(res.error);
  };

  return (
    <View style={styles.card}>
      {!open ? (
        <TouchableOpacity
          style={styles.secondaryBtn}
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Change password"
        >
          <Text style={styles.secondaryBtnText}>Change password</Text>
        </TouchableOpacity>
      ) : (
        <View style={{ gap: 8 }}>
          <TextInput
            style={styles.input}
            placeholder="Current password"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            value={currentPassword}
            onChangeText={setCurrentPassword}
            accessibilityLabel="Current password"
          />
          <TextInput
            style={styles.input}
            placeholder="New password (8+ characters)"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            value={newPassword}
            onChangeText={setNewPassword}
            accessibilityLabel="New password"
          />
          <TextInput
            style={styles.input}
            placeholder="Repeat new password"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            accessibilityLabel="Repeat new password"
          />
          {error && (
            <Text style={styles.errorText} accessibilityRole="alert">
              {error}
            </Text>
          )}
          <View style={styles.row}>
            <TouchableOpacity
              style={[styles.secondaryBtn, { flex: 1 }]}
              onPress={() => {
                reset();
                setOpen(false);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1 }, busy && { opacity: 0.7 }]}
              onPress={handleChange}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Save new password"
            >
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryBtnText}>Save</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Text style={styles.help}>Lost your phone? Sign out on all devices:</Text>
      <TouchableOpacity
        style={styles.dangerBtn}
        onPress={handleLogoutEverywhere}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Log out on every device"
      >
        <Text style={styles.dangerBtnText}>Log out everywhere</Text>
      </TouchableOpacity>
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
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#D1D1DB',
    borderRadius: 12,
    paddingHorizontal: 12,
    color: colors.textPrimary,
    backgroundColor: '#FAF8F3',
  },
  row: { flexDirection: 'row', gap: 8 },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700' },
  secondaryBtn: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: '#EBEBEF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  secondaryBtnText: { color: colors.textPrimary, fontWeight: '600' },
  dangerBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D9B3B3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: { color: '#9E3333', fontWeight: '700' },
  errorText: { color: colors.danger, fontSize: 12.5 },
  help: { fontSize: 12, color: colors.textSecondary },
});
