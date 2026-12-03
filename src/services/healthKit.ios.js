// iPhone only: HealthKit (react-native-health). Metro uses this file on iOS.
import AppleHealthKit from 'react-native-health';

export const getNativeAppleHealthKit = () => AppleHealthKit || null;
