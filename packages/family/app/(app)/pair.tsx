import {
  type EnrollQr,
  type FrameLanguage,
  frameLanguageOf,
  normalizePairingCode,
  parseEnrollQr,
} from "@kazimo/shared";
import {
  type BarcodeScanningResult,
  type BarcodeSettings,
  CameraView,
  useCameraPermissions,
} from "expo-camera";
import * as Crypto from "expo-crypto";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet } from "react-native";
import { authorizeAdmin, discoverAuth, normalizeHomeserver } from "../../src/auth";
import { type EnrollFailure, type EnrollStage, findFrame, runEnrollment } from "../../src/enrollment";
import { acceptFrameControlInvite, linkFrame, profileName } from "../../src/frame";
import { useFrame } from "../../src/frame-context";
import { appStrings } from "../../src/i18n";
import { isPairingCode, parsePairingQr, runPairing } from "../../src/pairing";
import { defaultServerFrom, normalizeMatrixId } from "../../src/rooms";
import {
  EnrollFailureView,
  EnrollFindingView,
  EnrollProgressView,
  EnrollSetupView,
} from "../../src/screens/enroll";
import { PairCodeView, PairDoneView, PairScanView } from "../../src/screens/pair";
import { useSession } from "../../src/session-context";

const t = appStrings();

const QR_BARCODE_SETTINGS: BarcodeSettings = { barcodeTypes: ["qr"] };

type Mode = "scan" | "manual";

type Phase =
  | { kind: "form" }
  | { kind: "checking"; attempt: number }
  | { kind: "done"; frameName: string; enrolled: boolean; later: boolean }
  | { kind: "enroll-finding"; qr: EnrollQr }
  | { kind: "enroll-setup"; qr: EnrollQr }
  | { kind: "enroll-running"; qr: EnrollQr; stage: EnrollStage }
  | { kind: "enroll-failed"; qr: EnrollQr; failure: EnrollFailure };

const FORM: Phase = { kind: "form" };

const RETRYABLE: ReadonlySet<EnrollFailure> = new Set(["lan-unreachable", "frame-offline", "failed"]);

const serverNameOf = (userId: string): string => userId.slice(userId.indexOf(":") + 1);

export default function PairFrame() {
  const { client, homeserver, identity } = useSession();
  const frame = useFrame();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("scan");
  const [phase, setPhase] = useState<Phase>(FORM);
  const [failed, setFailed] = useState(false);
  const [frameId, setFrameId] = useState("");
  const [code, setCode] = useState("");
  const [frameName, setFrameName] = useState("");
  const [frameLang, setFrameLang] = useState<FrameLanguage>(() => frameLanguageOf(t.locale));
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
        if (alive.current)
          setPhase({ kind: "done", frameName: name || t.theFrame, enrolled: false, later: false });
      });
    },
    [client, frame],
  );

  const cancelCheck = useCallback(() => {
    attempt.current += 1;
    scanned.current = null;
    setPhase(FORM);
  }, []);

  const find = useCallback(async (qr: EnrollQr) => {
    attempt.current += 1;
    const current = attempt.current;
    setPhase({ kind: "enroll-finding", qr });
    const found = await findFrame(qr, fetch);
    if (!alive.current || attempt.current !== current) return;
    if (!found) setPhase({ kind: "enroll-failed", qr, failure: "lan-unreachable" });
    else if (found.hello.enrolled) setPhase({ kind: "enroll-failed", qr, failure: "already-enrolled" });
    else setPhase({ kind: "enroll-setup", qr });
  }, []);

  const enroll = useCallback(
    async (qr: EnrollQr) => {
      attempt.current += 1;
      const current = attempt.current;
      const name = frameName.trim();
      setPhase({ kind: "enroll-running", qr, stage: "finding" });
      const onStage = (stage: EnrollStage) => {
        if (alive.current && attempt.current === current) setPhase({ kind: "enroll-running", qr, stage });
      };
      const outcome = await discoverAuth(normalizeHomeserver(homeserver))
        .then((metadata) =>
          runEnrollment(
            qr,
            { name, lang: frameLang },
            {
              fetcher: fetch,
              issuer: metadata.issuer,
              homeserver: normalizeHomeserver(homeserver),
              serverName: serverNameOf(identity.userId),
              adminUserId: identity.userId,
              authorize: () => authorizeAdmin(homeserver),
              randomBytes: (length) => Crypto.getRandomValues(new Uint8Array(length)),
              waitForInvite: (frameUserId, timeoutMs) =>
                acceptFrameControlInvite(client, frameUserId, timeoutMs),
            },
            onStage,
          ),
        )
        .catch(() => ({ ok: false as const, failure: "failed" as const }));
      if (!alive.current || attempt.current !== current) return;
      scanned.current = null;
      if (!outcome.ok) {
        setPhase(
          outcome.failure === "cancelled"
            ? { kind: "enroll-setup", qr }
            : { kind: "enroll-failed", qr, failure: outcome.failure },
        );
        return;
      }
      frame.refresh();
      setPhase({ kind: "done", frameName: name, enrolled: true, later: outcome.link === null });
    },
    [client, frame, frameLang, frameName, homeserver, identity.userId],
  );

  const closeEnroll = useCallback(() => {
    attempt.current += 1;
    scanned.current = null;
    setPhase(FORM);
  }, []);

  const onBarcodeScanned = useCallback(
    (result: BarcodeScanningResult) => {
      if (phase.kind !== "form" || scanned.current === result.data) return;
      const enrollTarget = parseEnrollQr(result.data);
      if (enrollTarget) {
        scanned.current = result.data;
        void find(enrollTarget);
        return;
      }
      const target = parsePairingQr(result.data);
      if (!target) return;
      scanned.current = result.data;
      start(target.userId, target.code);
    },
    [find, phase.kind, start],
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
    return (
      <PairDoneView
        frameName={phase.frameName}
        title={phase.enrolled ? t.enrollDone : t.pairDone}
        body={phase.later ? t.enrollDoneLater : t.pairDoneBody}
        onDone={() => router.replace(phase.later ? "/" : "/frame")}
      />
    );
  }

  if (phase.kind === "enroll-finding") return <EnrollFindingView onCancel={closeEnroll} />;

  if (phase.kind === "enroll-setup") {
    const { qr } = phase;
    return (
      <EnrollSetupView
        name={frameName}
        lang={frameLang}
        onName={setFrameName}
        onLang={setFrameLang}
        onCancel={closeEnroll}
        onSubmit={() => void enroll(qr)}
      />
    );
  }

  if (phase.kind === "enroll-running") {
    return <EnrollProgressView stage={phase.stage} frameName={frameName.trim() || t.theFrame} />;
  }

  if (phase.kind === "enroll-failed") {
    const { qr, failure } = phase;
    return (
      <EnrollFailureView
        failure={failure}
        onRetry={
          RETRYABLE.has(failure)
            ? () => (failure === "lan-unreachable" ? void find(qr) : setPhase({ kind: "enroll-setup", qr }))
            : null
        }
        onSettings={failure === "lan-unreachable" ? () => void Linking.openSettings() : null}
        onClose={closeEnroll}
      />
    );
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
