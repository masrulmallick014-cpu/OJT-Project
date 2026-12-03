// Expo config plugin for the Android manifest.
// Permissions and the Health Connect intent filters are already set in app.json.
// This plugin only does the two things app.json can't:
// 1. allowBackup="false", so health data on the phone isn't copied to cloud backups
// 2. the ViewPermissionUsageActivity alias that Health Connect needs on Android 14+

const { withAndroidManifest } = require('@expo/config-plugins');

const ALIAS_NAME = 'ViewPermissionUsageActivity';

module.exports = function withHealthConnectRationale(config) {
  return withAndroidManifest(config, (manifestConfig) => {
    const app = manifestConfig.modResults?.manifest?.application?.[0];
    if (!app) return manifestConfig;

    app.$ = { ...app.$, 'android:allowBackup': 'false' };

    app['activity-alias'] = app['activity-alias'] || [];
    const hasAlias = app['activity-alias'].some((a) => a.$?.['android:name'] === ALIAS_NAME);
    if (!hasAlias) {
      app['activity-alias'].push({
        $: {
          'android:name': ALIAS_NAME,
          'android:targetActivity': '.MainActivity',
          'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } }],
            category: [{ $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } }],
          },
        ],
      });
    }

    return manifestConfig;
  });
};
