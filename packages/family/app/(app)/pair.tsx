import { normalizePairingCode } from "@kazimo/shared";
import {
  type BarcodeScanningResult,
  type BarcodeSettings,
  CameraView,
  useCameraPermissions,
} from "expo-camera";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import { linkFrame, profileName } from "../../src/frame";
import { useFrame } from "../../src/frame-context";
import { appStrings } from "../../src/i18n";
import { isPairingCode, parsePairingQr, runPairing } from "../../src/pairing";
import { defaultServerFrom, normalizeMatrixId } from "../../src/rooms";
import { PairCodeView, PairDoneView, PairScanView } from "../../src/screens/pair";
import { useSession } from "../../src/session-context";

const t = appStrings();

const QR_BARCODE_SETTINGS: BarcodeSettings = { barcodeTypes: ["qr"] };

type Mode = "scan" | "manual";

type Phase = { kind: "form" } | { kind: "checking"; attempt: number } | { kind: "done"; frameName: string };

const FORM: Phase = { kind: "form" };

export default function PairFrame() {
  const { client, homeserver } = useSession();
  const frame = useFrame();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("scan");
  const [phase, setPhase] = useState<Phase>(FORM);
  const [failed, setFailed] = useState(false);
  const [frameId, setFrameId] = useState("");
  const [code, setCode] = useState("");
  const [permission, requestPermission] = useCameraPermissions();
  const asked = useRef(false);
  const scanned = useRef<string | null>(null);
  const alive = useRef(true);
  const attempt = useRef(0);

  const defaultServer = useMemo(() => defaultServerFrom(homeserver) ?? "", [homeserver]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== "scan" || asked.current) return;
    asked.current = true;
    void requestPermission();
  }, [mode, requestPermission]);

  const start = useCallback(
    (frameUserId: string, pairingCode: string) => {
      attempt.current += 1;
      const current = attempt.current;
      setFailed(false);
      setPhase({ kind: "checking", attempt: current });
      void runPairing(client, frameUserId, pairingCode).then(async (outcome) => {
        if (outcome.ok) await linkFrame(client, { frameUserId, controlRoomId: outcome.controlRoomId });
        if (!alive.current || attempt.current !== current) return;
        scanned.current = null;
        if (!outcome.ok) {
          setPhase(FORM);
          setFailed(true);
          return;
        }
        const name = await profileName(client, frameUserId).catch(() => "");
        frame.refresh();
        if (alive.current) setPhase({ kind: "done", frameName: name || t.theFrame });
      });
    },
    [client, frame],
  );

  const cancelCheck = useCallback(() => {
    attempt.current += 1;
    scanned.current = null;
    setPhase(FORM);
  }, []);

  const onBarcodeScanned = useCallback(
    (result: BarcodeScanningResult) => {
      if (phase.kind !== "form" || scanned.current === result.data) return;
      const target = parsePairingQr(result.data);
      if (!target) return;
      scanned.current = result.data;
      start(target.userId, target.code);
    },
    [phase.kind, start],
  );

  const submitManual = useCallback(() => {
    const frameUserId = normalizeMatrixId(frameId, defaultServer);
    const pairingCode = normalizePairingCode(code);
    if (!frameUserId || !isPairingCode(pairingCode)) {
      setFailed(true);
      return;
    }
    start(frameUserId, pairingCode);
  }, [code, defaultServer, frameId, start]);

  if (phase.kind === "done") {
    return <PairDoneView frameName={phase.frameName} onDone={() => router.replace("/frame")} />;
  }

  const checking = phase.kind === "checking";

  if (mode === "manual") {
    return (
      <PairCodeView
        frameId={frameId}
        code={code}
        failed={failed}
        checking={checking}
        onFrameId={setFrameId}
        onCode={(value) => {
          setCode(value);
          setFailed(false);
        }}
        onScan={() => {
          cancelCheck();
          setFailed(false);
          setMode("scan");
        }}
        onPair={submitManual}
        onCancelCheck={cancelCheck}
      />
    );
  }

  return (
    <>
      <PairScanView
        camera={
          permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={QR_BARCODE_SETTINGS}
              onBarcodeScanned={onBarcodeScanned}
            />
          ) : null
        }
        checking={checking}
        failed={failed}
        onCancel={() => router.back()}
        onManual={() => {
          setFailed(false);
          setMode("manual");
        }}
        onCancelCheck={cancelCheck}
      />
      <StatusBar style="light" />
    </>
  );
}
