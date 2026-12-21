const { withAndroidManifest, withInfoPlist } = require("expo/config-plugins");

const LOCAL_NETWORK_REASON = "Kazimo looks for your frame on your Wi-Fi to set it up.";

const withLocalNetworkPlist = (config) =>
  withInfoPlist(config, (plist) => {
    plist.modResults.NSLocalNetworkUsageDescription = LOCAL_NETWORK_REASON;
    plist.modResults.NSAppTransportSecurity = {
      ...plist.modResults.NSAppTransportSecurity,
      NSAllowsLocalNetworking: true,
    };
    return plist;
  });

const withLanCleartext = (config) =>
  withAndroidManifest(config, (manifest) => {
    const application = manifest.modResults.manifest.application?.[0];
    if (application) application.$["android:usesCleartextTraffic"] = "true";
    return manifest;
  });

module.exports = (config) => withLanCleartext(withLocalNetworkPlist(config));
