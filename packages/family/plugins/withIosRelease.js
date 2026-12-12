module.exports = (config) => {
  const buildNumber = process.env.KAZIMO_IOS_BUILD_NUMBER;
  const bundleName = process.env.KAZIMO_IOS_BUNDLE_NAME;
  const ios = { ...config.ios };
  if (buildNumber) ios.buildNumber = buildNumber;
  if (bundleName) ios.infoPlist = { ...ios.infoPlist, CFBundleName: bundleName };
  return { ...config, ios };
};
