import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useRef, useState } from "react";
import { Alert, AppState, Share } from "react-native";
import {
  type ApprovalBrowser,
  firstGateScreen,
  type GateScreen,
  gateScreenAfterReset,
  recoveryKeyRows,
  resetEncryption,
  type SecurityPrompt,
  submitRecoveryKey,
  type UnlockFailure,
} from "./e2ee";
import { appStrings } from "./i18n";
import { canUsePasteboard, copySecret, pasteText } from "./pasteboard";
import { EnterKeyView, ResetKeyView, ShowKeyView } from "./screens/recovery-key";

const t = appStrings();

const untilAppIsActive = (): Promise<void> =>
  new Promise((resolve) => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      subscription.remove();
      resolve();
    });
  });

const approvalBrowser: ApprovalBrowser = {
  open: async (url) => {
    const result = await WebBrowser.openBrowserAsync(url);
    if (result.type === WebBrowser.WebBrowserResultType.OPENED) await untilAppIsActive();
  },
  close: () => {
    void WebBrowser.dismissBrowser().catch(() => undefined);
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

type SecurityGateProps = {
  client: ClientLike;
  prompt: SecurityPrompt;
  onDone: (completed: boolean) => void;
};

export function SecurityGate({ client, prompt, onDone }: SecurityGateProps) {
  const [screen, setScreen] = useState<GateScreen>(() => firstGateScreen(prompt));
  const resetting = useRef(false);

  const reset = useCallback(async () => {
    if (resetting.current) return;
    resetting.current = true;
    setScreen({ kind: "resetting" });
    const outcome = await resetEncryption(client, approvalBrowser);
    resetting.current = false;
    setScreen(gateScreenAfterReset(outcome));
  }, [client]);

  switch (screen.kind) {
    case "showKey":
      return <ShowKey recoveryKey={screen.recoveryKey} onDone={onDone} />;
    case "enterKey":
      return <EnterKey client={client} onDone={onDone} onReset={() => void reset()} />;
    case "resetting":
      return <ResetKeyView stopped={null} onRetry={() => undefined} onLater={() => onDone(false)} />;
    case "resetStopped":
      return (
        <ResetKeyView stopped={screen.reason} onRetry={() => void reset()} onLater={() => onDone(false)} />
      );
  }
}

function ShowKey({ recoveryKey, onDone }: { recoveryKey: string; onDone: (completed: boolean) => void }) {
  const [copied, setCopied] = useState(false);
  const [kept, setKept] = useState(false);

  const copy = useCallback(() => {
    void copySecret(recoveryKey)
      .then(setCopied)
      .catch(() => setCopied(false));
  }, [recoveryKey]);

  const save = useCallback(() => {
    void Share.share({ message: recoveryKey, title: t.keyTitle }).catch(() => undefined);
  }, [recoveryKey]);

  return (
    <ShowKeyView
      rows={recoveryKeyRows(recoveryKey)}
      copied={copied}
      kept={kept}
      onCopy={copy}
      onSave={save}
      onToggleKept={setKept}
      onContinue={() => onDone(true)}
    />
  );
}

function EnterKey({
  client,
  onDone,
  onReset,
}: {
  client: ClientLike;
  onDone: (completed: boolean) => void;
  onReset: () => void;
}) {
  const [key, setKey] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<UnlockFailure | null>(null);

  const change = useCallback((next: string) => {
    setKey(next);
    setFailure(null);
  }, []);

  const paste = useCallback(() => {
    void pasteText()
      .then((text) => {
        if (text) change(text.trim());
      })
      .catch(() => undefined);
  }, [change]);

  const unlock = useCallback(async () => {
    if (pending || !key.trim()) return;
    setPending(true);
    setFailure(null);
    const outcome = await submitRecoveryKey(client, key);
    if (outcome === "unlocked") {
      onDone(true);
      return;
    }
    setFailure(outcome);
    setPending(false);
  }, [client, key, onDone, pending]);

  const lost = useCallback(() => {
    Alert.alert(t.unlockLostTitle, t.unlockLostBody, [
      { text: t.cancel, style: "cancel" },
      { text: t.unlockLostConfirm, style: "destructive", onPress: onReset },
    ]);
  }, [onReset]);

  return (
    <EnterKeyView
      value={key}
      failure={failure}
      pending={pending}
      canPaste={canUsePasteboard}
      onChange={change}
      onPaste={paste}
      onUnlock={() => void unlock()}
      onLater={() => onDone(false)}
      onLost={lost}
    />
  );
}
