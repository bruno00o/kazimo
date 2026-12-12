import type { ClientLike } from "@unomed/react-native-matrix-sdk";
import { useCallback, useState } from "react";
import { Alert, Share } from "react-native";
import { recoveryKeyRows, type SecurityPrompt, submitRecoveryKey } from "./e2ee";
import { appStrings } from "./i18n";
import { canUsePasteboard, copySecret, pasteText } from "./pasteboard";
import { EnterKeyView, ShowKeyView } from "./screens/recovery-key";

const t = appStrings();

type SecurityGateProps = {
  client: ClientLike;
  prompt: SecurityPrompt;
  onDone: (completed: boolean) => void;
};

export function SecurityGate({ client, prompt, onDone }: SecurityGateProps) {
  return prompt.state === "showKey" ? (
    <ShowKey recoveryKey={prompt.recoveryKey} onDone={onDone} />
  ) : (
    <EnterKey client={client} onDone={onDone} />
  );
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

function EnterKey({ client, onDone }: { client: ClientLike; onDone: (completed: boolean) => void }) {
  const [key, setKey] = useState("");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const change = useCallback((next: string) => {
    setKey(next);
    setFailed(false);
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
    setFailed(false);
    const unlocked = await submitRecoveryKey(client, key);
    if (unlocked) {
      onDone(true);
      return;
    }
    setFailed(true);
    setPending(false);
  }, [client, key, onDone, pending]);

  const lost = useCallback(() => {
    Alert.alert(t.unlockLostTitle, t.unlockLostBody, [
      { text: t.cancel, style: "cancel" },
      { text: t.unlockLostConfirm, style: "destructive", onPress: () => onDone(false) },
    ]);
  }, [onDone]);

  return (
    <EnterKeyView
      value={key}
      failed={failed}
      pending={pending}
      canPaste={canUsePasteboard}
      onChange={change}
      onPaste={paste}
      onUnlock={() => void unlock()}
      onLost={lost}
    />
  );
}
