import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { typography } from '../../theme/typography';
export const Badge = ({ label, variant = 'emerald', style, icon, }) => {
  const getColors = () => {
    switch (variant) {
      case 'emerald':
        return { bg: '#E7DAFC', text: '#441F84', border: '#E0D0FB' };
      case 'cyan':
        return { bg: '#E6D9FD', text: '#431E82', border: '#E0D0FB' };
      case 'amber':
        return { bg: '#F8F2E7', text: '#AD1F53', border: '#EADBC5' };
      case 'rose':
        return { bg: '#F9ECEC', text: '#A84E4E', border: '#EED6D6' };
      case 'violet':
        return { bg: '#EFEcf7', text: '#5D5088', border: '#DFD9EE' };
      case 'slate':
      default:
        return { bg: '#EFEFF2', text: '#7536E2', border: '#DBDBE3' };
    }
  };
  const scheme = getColors();
  return (<View style={[styles.badge, { backgroundColor: scheme.bg, borderColor: scheme.border }, style]}>
    {icon && <View style={styles.iconContainer}>{icon}</View>}
    <Text style={[styles.text, { color: scheme.text }]}>{label}</Text>
  </View>);
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 9999,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  iconContainer: {
    marginRight: 5,
  },
  text: {
    fontSize: typography.sizes.micro,
    fontWeight: typography.weights.semibold,
    letterSpacing: 0.3,
  },
});
