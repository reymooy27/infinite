const { withAndroidManifest } = require("expo/config-plugins");

// Keeps the app process alive in the background so the OpenCode SSE stream
// stays connected and local notifications still fire when the app is not in
// the foreground. The service itself is declared by react-native-background-actions'
// manifest; prebuild only has to add the consumer-side permissions and the
// Android 14+ foregroundServiceType.
const SERVICE = "com.asterinet.react.bgactions.RNBackgroundActionsTask";
const PERMISSIONS = [
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
  "android.permission.WAKE_LOCK",
];

module.exports = (config) =>
  withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    manifest["uses-permission"] = manifest["uses-permission"] ?? [];
    for (const name of PERMISSIONS) {
      const present = manifest["uses-permission"].some(
        (p) => p.$?.["android:name"] === name
      );
      if (!present) manifest["uses-permission"].push({ $: { "android:name": name } });
    }

    const application = manifest.application?.[0];
    if (application) {
      application.service = application.service ?? [];
      const existing = application.service.find((s) => s.$?.["android:name"] === SERVICE);
      if (existing) existing.$["android:foregroundServiceType"] = "dataSync";
      else
        application.service.push({
          $: { "android:name": SERVICE, "android:foregroundServiceType": "dataSync" },
        });
    }
    return config;
  });
