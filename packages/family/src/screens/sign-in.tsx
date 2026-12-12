import { Image } from "expo-image";
import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { appStrings } from "../i18n";
import { makeStyles, space, wordmarkFont } from "../theme";
import { AppText, Button, ErrorNote, Hint, SheetAvoider, SheetHeader, TextAction, TextField } from "../ui";

const t = appStrings();

const LOGO_TILE = require("../../assets/logo-tile.png");
const LOGO_SIZE = 104;
const WORDMARK_SIZE = 40;
const WORDMARK_MAX_SCALE = 1.3;

export type AddressSheet = {
  open: boolean;
  value: string;
  failure: string | null;
  pending: boolean;
};

export function SignInView({
  pending,
  failure,
  address,
  onSignIn,
  onOpenAddress,
  onChangeAddress,
  onCloseAddress,
  onSubmitAddress,
}: {
  pending: boolean;
  failure: string | null;
  address: AddressSheet;
  onSignIn: () => void;
  onOpenAddress: () => void;
  onChangeAddress: (value: string) => void;
  onCloseAddress: () => void;
  onSubmitAddress: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <ScrollView contentContainerStyle={styles.hero} bounces={false}>
        <Image source={LOGO_TILE} style={styles.logo} contentFit="contain" accessibilityIgnoresInvertColors />
        <AppText
          style={styles.wordmark}
          maxFontSizeMultiplier={WORDMARK_MAX_SCALE}
          accessibilityRole="header"
        >
          {t.appName}
        </AppText>
        <AppText tone="soft" style={styles.lead}>
          {t.signInLead}
        </AppText>
      </ScrollView>
      <View style={styles.actions}>
        <ErrorNote text={failure} />
        <Button label={pending ? t.signingIn : t.signIn} pending={pending} onPress={onSignIn} />
        <AppText variant="footnote" tone="soft" style={styles.centered}>
          {t.signInHint}
        </AppText>
        <Button label={t.useAnotherAddress} variant="link" onPress={onOpenAddress} />
      </View>
      <Modal
        visible={address.open}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={onCloseAddress}
      >
        <AddressSheetView
          address={address}
          onChange={onChangeAddress}
          onClose={onCloseAddress}
          onSubmit={onSubmitAddress}
        />
      </Modal>
    </View>
  );
}

function AddressSheetView({
  address,
  onChange,
  onClose,
  onSubmit,
}: {
  address: AddressSheet;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const empty = address.value.trim().length === 0;
  return (
    <SheetAvoider style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
      <SheetHeader
        title={t.anotherAddressTitle}
        leading={<TextAction label={t.cancel} onPress={onClose} />}
      />
      <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        <TextField
          label={t.familyAddress}
          value={address.value}
          onChangeText={onChange}
          placeholder={t.familyAddressPlaceholder}
          failed={address.failure !== null}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          keyboardType="url"
          textContentType="URL"
          returnKeyType="go"
          editable={!address.pending}
          onSubmitEditing={onSubmit}
        />
        <ErrorNote text={address.failure} />
        <Hint text={t.familyAddressHint} />
      </ScrollView>
      <Button
        label={address.failure === null ? t.continue : t.tryAgain}
        pending={address.pending}
        disabled={empty}
        onPress={onSubmit}
      />
    </SheetAvoider>
  );
}

const useStyles = makeStyles(({ color }) => ({
  screen: {
    flex: 1,
    paddingHorizontal: space.section,
    backgroundColor: color.ground,
  },
  hero: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xxl,
    paddingVertical: space.section,
  },
  logo: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
  },
  wordmark: {
    marginTop: space.md,
    fontFamily: wordmarkFont,
    fontSize: WORDMARK_SIZE,
    lineHeight: WORDMARK_SIZE * 1.1,
    letterSpacing: -0.8,
    color: color.ink,
  },
  lead: {
    maxWidth: 320,
    textAlign: "center",
  },
  actions: {
    gap: space.lg,
  },
  centered: {
    textAlign: "center",
  },
  sheet: {
    flex: 1,
    paddingHorizontal: space.edge,
    paddingTop: space.md,
    backgroundColor: color.ground,
  },
  sheetBody: {
    gap: space.md,
    paddingTop: space.edge,
  },
}));
