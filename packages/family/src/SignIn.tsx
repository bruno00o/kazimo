import * as WebBrowser from "expo-web-browser";
import { useCallback, useState } from "react";
import { SignInCancelledError, type StoredSession, signIn } from "./auth";
import { readHomeserver } from "./env";
import { appStrings } from "./i18n";
import { type AddressSheet, SignInView } from "./screens/sign-in";

WebBrowser.maybeCompleteAuthSession();

const t = appStrings();

const CLOSED_SHEET: AddressSheet = { open: false, value: "", failure: null, pending: false };

export function SignIn({ onSignedIn }: { onSignedIn: (session: StoredSession) => void }) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sheet, setSheet] = useState<AddressSheet>(CLOSED_SHEET);

  const run = useCallback(
    async (homeserver: string, fromSheet: boolean) => {
      if (fromSheet) setSheet((current) => ({ ...current, pending: true, failure: null }));
      else {
        setPending(true);
        setFailure(null);
      }
      try {
        onSignedIn(await signIn(homeserver));
      } catch (error) {
        if (error instanceof SignInCancelledError) return;
        if (fromSheet) setSheet((current) => ({ ...current, failure: t.addressUnreachable }));
        else setFailure(t.signInFailed);
      } finally {
        if (fromSheet) setSheet((current) => ({ ...current, pending: false }));
        else setPending(false);
      }
    },
    [onSignedIn],
  );

  const signInDefault = useCallback(() => {
    const homeserver = readHomeserver();
    if (homeserver) void run(homeserver, false);
    else setSheet({ ...CLOSED_SHEET, open: true });
  }, [run]);

  return (
    <SignInView
      pending={pending}
      failure={failure}
      address={sheet}
      onSignIn={signInDefault}
      onOpenAddress={() => setSheet({ ...CLOSED_SHEET, open: true })}
      onChangeAddress={(value) => setSheet((current) => ({ ...current, value, failure: null }))}
      onCloseAddress={() => setSheet(CLOSED_SHEET)}
      onSubmitAddress={() => {
        if (sheet.value.trim().length > 0 && !sheet.pending) void run(sheet.value.trim(), true);
      }}
    />
  );
}
