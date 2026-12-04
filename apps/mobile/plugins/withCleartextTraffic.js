const { withAndroidManifest } = require("expo/config-plugins");

// The mobile app talks to the Infinite server over plain HTTP on the LAN
// (http://<host>:7891). Android blocks cleartext by default (API 28+), and
// Expo has no core config key for it, so set it on the manifest via prebuild.
module.exports = (config) =>
  withAndroidManifest(config, (config) => {
    const application = config.modResults.manifest.application?.[0];
    if (application) {
      application.$["android:usesCleartextTraffic"] = "true";
    }
    return config;
  });
