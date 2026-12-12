const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

const IMAGE_SET = "SplashScreenLogo.imageset";
const STORYBOARD = "SplashScreen.storyboard";
const SYMBOL_POINTS = 120;
const SCALES = [
  { scale: "1x", file: "launch-symbol.png" },
  { scale: "2x", file: "launch-symbol@2x.png" },
  { scale: "3x", file: "launch-symbol@3x.png" },
];

const channel = (hex, offset) => (Number.parseInt(hex.slice(offset, offset + 2), 16) / 255).toFixed(4);

const imageSetContents = () =>
  JSON.stringify(
    {
      images: SCALES.map(({ scale, file }) => ({ idiom: "universal", filename: file, scale })),
      info: { version: 1, author: "expo" },
    },
    null,
    2,
  );

const storyboardOf = (background) => `<?xml version="1.0" encoding="UTF-8"?>
<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" toolsVersion="24093.7" targetRuntime="iOS.CocoaTouch" propertyAccessControl="none" useAutolayout="YES" launchScreen="YES" useTraitCollections="YES" useSafeAreas="YES" colorMatched="YES" initialViewController="EXPO-VIEWCONTROLLER-1">
    <device id="retina6_12" orientation="portrait" appearance="light"/>
    <dependencies>
        <deployment identifier="iOS"/>
        <plugIn identifier="com.apple.InterfaceBuilder.IBCocoaTouchPlugin" version="24053.1"/>
        <capability name="Safe area layout guides" minToolsVersion="9.0"/>
        <capability name="documents saved in the Xcode 8 format" minToolsVersion="8.0"/>
    </dependencies>
    <scenes>
        <scene sceneID="EXPO-SCENE-1">
            <objects>
                <viewController storyboardIdentifier="SplashScreenViewController" id="EXPO-VIEWCONTROLLER-1" sceneMemberID="viewController">
                    <view key="view" userInteractionEnabled="NO" contentMode="scaleToFill" insetsLayoutMarginsFromSafeArea="NO" id="EXPO-ContainerView" userLabel="ContainerView">
                        <rect key="frame" x="0.0" y="0.0" width="393" height="852"/>
                        <autoresizingMask key="autoresizingMask" flexibleMaxX="YES" flexibleMaxY="YES"/>
                        <subviews>
                            <imageView clipsSubviews="YES" userInteractionEnabled="NO" contentMode="scaleAspectFit" image="SplashScreenLogo" translatesAutoresizingMaskIntoConstraints="NO" id="EXPO-SplashScreen" userLabel="SplashScreen">
                                <rect key="frame" x="136.5" y="366" width="${SYMBOL_POINTS}" height="${SYMBOL_POINTS}"/>
                            </imageView>
                        </subviews>
                        <viewLayoutGuide key="safeArea" id="Rmq-lb-GrQ"/>
                        <constraints>
                            <constraint firstItem="EXPO-SplashScreen" firstAttribute="centerY" secondItem="EXPO-ContainerView" secondAttribute="centerY" id="0VC-Wk-OaO"/>
                            <constraint firstItem="EXPO-SplashScreen" firstAttribute="centerX" secondItem="EXPO-ContainerView" secondAttribute="centerX" id="zR4-NK-mVN"/>
                            <constraint firstItem="EXPO-SplashScreen" firstAttribute="width" constant="${SYMBOL_POINTS}" id="KZM-W"/>
                            <constraint firstItem="EXPO-SplashScreen" firstAttribute="height" constant="${SYMBOL_POINTS}" id="KZM-H"/>
                        </constraints>
                        <color key="backgroundColor" red="${channel(background, 1)}" green="${channel(background, 3)}" blue="${channel(background, 5)}" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>
                    </view>
                </viewController>
                <placeholder placeholderIdentifier="IBFirstResponder" id="EXPO-PLACEHOLDER-1" userLabel="First Responder" sceneMemberID="firstResponder"/>
            </objects>
            <point key="canvasLocation" x="0.0" y="0.0"/>
        </scene>
    </scenes>
    <resources>
        <image name="SplashScreenLogo" width="${SYMBOL_POINTS}" height="${SYMBOL_POINTS}"/>
    </resources>
</document>
`;

module.exports = (config, { background, assetsDir }) =>
  withDangerousMod(config, [
    "ios",
    (cfg) => {
      const { projectRoot, platformProjectRoot, projectName } = cfg.modRequest;
      const appDir = path.join(platformProjectRoot, projectName);
      const imageSet = path.join(appDir, "Images.xcassets", IMAGE_SET);
      fs.mkdirSync(imageSet, { recursive: true });
      for (const { file } of SCALES) {
        fs.copyFileSync(path.join(projectRoot, assetsDir, file), path.join(imageSet, file));
      }
      fs.writeFileSync(path.join(imageSet, "Contents.json"), imageSetContents());
      fs.writeFileSync(path.join(appDir, STORYBOARD), storyboardOf(background));
      return cfg;
    },
  ]);
