import { Image } from "expo-image";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { LogBox, ScrollView, View } from "react-native";
import { fill } from "../format";
import { StaticFrameProvider } from "../frame-context";
import { largeTitle } from "../header";
import { appStrings } from "../i18n";
import { MediaProvider } from "../media-context";
import {
  type CallControls,
  CallNoAnswerView,
  CallRingingView,
  CallStageView,
  type CallTile,
} from "../screens/call";
import { ChatView } from "../screens/chat";
import { type ConversationsHandlers, ConversationsView } from "../screens/conversations";
import { EnrollFailureView, EnrollFindingView, EnrollProgressView, EnrollSetupView } from "../screens/enroll";
import { FrameView } from "../screens/frame";
import { LanguageSheet } from "../screens/language-picker";
import { ConnectionErrorView, LaunchView } from "../screens/launch";
import { NewConversationView } from "../screens/new-conversation";
import { NotificationsPrimerView } from "../screens/notifications-primer";
import { PairCodeView, PairDoneView, PairScanView } from "../screens/pair";
import { EnterKeyView, ResetKeyView, ShowKeyView } from "../screens/recovery-key";
import { SignInView } from "../screens/sign-in";
import { callColor, makeStyles, space } from "../theme";
import { AppText, Group, GroupRow } from "../ui";
import {
  ANA,
  BLURHASH,
  CALL_SECONDS,
  conversationRows,
  FAMILY,
  FRAME_NAME,
  FRAME_USER_ID,
  frameCard,
  frameChat,
  frameInfo,
  GALLERY_MARKER,
  GROUP_CALL_SECONDS,
  INES,
  JOAO,
  MARIA,
  NO_INVITES,
  RINGING_SECONDS,
  RUI,
  ruiChat,
  SAMPLE_KEY_ROWS,
  SAMPLE_WRONG_KEY,
  startedSecondsAgo,
  TIAGO,
} from "./fixtures";

const t = appStrings();

const ignore = () => {};
const noMedia = async () => null;

const conversationHandlers: ConversationsHandlers = {
  onSignOut: ignore,
  onFrame: ignore,
  onNew: ignore,
  onOpen: ignore,
  onFramePhoto: ignore,
  onFrameCall: ignore,
  onRetry: ignore,
  onPair: ignore,
  onAcceptInvite: ignore,
  onDeclineInvite: ignore,
  actionsFor: () => [],
  onAction: ignore,
  onFallbackActions: ignore,
};

const chatHandlers = {
  onCall: ignore,
  onDraft: ignore,
  onSend: ignore,
  onAttach: ignore,
  onRetry: ignore,
  onDiscard: ignore,
  onLoadOlder: ignore,
};

const controls: CallControls = {
  micOn: true,
  cameraOn: true,
  speakerOn: true,
  canFlip: true,
  onMic: ignore,
  onCamera: ignore,
  onFlip: ignore,
  onSpeaker: ignore,
};

function FakeVideo({ blurhash }: { blurhash: string }) {
  const styles = useStyles();
  return <Image placeholder={{ blurhash }} style={styles.video} contentFit="cover" />;
}

const tile = (id: string, name: string, look: CallTile["look"], video: ReactNode | null, extra = {}) => ({
  id,
  name,
  look,
  video,
  speaking: false,
  micOn: true,
  ...extra,
});

const mediaOf = (mxc: string) => ({ mxc, json: null });

const pickable = (selected: readonly string[]) =>
  [RUI, MARIA, TIAGO, JOAO, ANA].map((person) => ({
    ...person,
    avatarUrl: null,
    selected: selected.includes(person.userId),
  }));

type Presentation = "push" | "sheet" | "modal";

type Entry = {
  id: string;
  title: string;
  dark?: boolean;
  header?: boolean;
  presentation?: Presentation;
  render: () => ReactNode;
};

const ENTRIES: Entry[] = [
  { id: "launch", title: "Launch", dark: true, render: () => <LaunchView /> },
  {
    id: "connection-error",
    title: "Connection error",
    render: () => <ConnectionErrorView onRetry={ignore} onSignOut={ignore} />,
  },
  {
    id: "sign-in",
    title: "Sign in",
    render: () => (
      <SignInView
        pending={false}
        failure={null}
        address={{ open: false, value: "", failure: null, pending: false }}
        onSignIn={ignore}
        onOpenAddress={ignore}
        onChangeAddress={ignore}
        onCloseAddress={ignore}
        onSubmitAddress={ignore}
      />
    ),
  },
  {
    id: "sign-in-address-error",
    title: "Another address, error",
    render: () => (
      <SignInView
        pending={false}
        failure={null}
        address={{ open: true, value: "family.exampel.org", failure: t.addressUnreachable, pending: false }}
        onSignIn={ignore}
        onOpenAddress={ignore}
        onChangeAddress={ignore}
        onCloseAddress={ignore}
        onSubmitAddress={ignore}
      />
    ),
  },
  {
    id: "key-show",
    title: "Security key, first phone",
    render: () => (
      <ShowKeyView
        rows={SAMPLE_KEY_ROWS}
        copied
        kept
        onCopy={ignore}
        onSave={ignore}
        onToggleKept={ignore}
        onContinue={ignore}
      />
    ),
  },
  {
    id: "key-enter-error",
    title: "Security key, new phone",
    render: () => (
      <EnterKeyView
        value={SAMPLE_WRONG_KEY}
        failure="mismatch"
        pending={false}
        canPaste
        onChange={ignore}
        onPaste={ignore}
        onUnlock={ignore}
        onLater={ignore}
        onLost={ignore}
      />
    ),
  },
  {
    id: "key-enter-offline",
    title: "Security key, no connection",
    render: () => (
      <EnterKeyView
        value={SAMPLE_KEY_ROWS.join(" ")}
        failure="unreachable"
        pending={false}
        canPaste
        onChange={ignore}
        onPaste={ignore}
        onUnlock={ignore}
        onLater={ignore}
        onLost={ignore}
      />
    ),
  },
  {
    id: "key-reset",
    title: "Security key, resetting",
    render: () => <ResetKeyView stopped={null} onRetry={ignore} onLater={ignore} />,
  },
  {
    id: "key-reset-cancelled",
    title: "Security key, reset not confirmed",
    render: () => <ResetKeyView stopped="cancelled" onRetry={ignore} onLater={ignore} />,
  },
  {
    id: "notifications",
    title: "Before the notification permission",
    render: () => <NotificationsPrimerView frameName={FRAME_NAME} onContinue={ignore} onLater={ignore} />,
  },
  {
    id: "conversations",
    header: true,
    title: "Conversations",
    render: () => (
      <ConversationsView
        me={{ name: INES.name, tint: INES.tint }}
        frame={frameCard()}
        conversations={conversationRows()}
        invites={NO_INVITES}
        busyInviteId={null}
        offline={false}
        loading={false}
        frameButton
        canPair
        now={Date.now()}
        handlers={conversationHandlers}
      />
    ),
  },
  {
    id: "offline",
    header: true,
    title: "Offline",
    render: () => (
      <ConversationsView
        me={{ name: INES.name, tint: INES.tint }}
        frame={frameCard()}
        conversations={conversationRows()}
        invites={NO_INVITES}
        busyInviteId={null}
        offline
        loading={false}
        frameButton
        canPair
        now={Date.now()}
        handlers={conversationHandlers}
      />
    ),
  },
  {
    id: "waiting",
    header: true,
    title: "First launch, waiting",
    render: () => (
      <ConversationsView
        me={{ name: TIAGO.name, tint: TIAGO.tint }}
        frame={null}
        conversations={[]}
        invites={NO_INVITES}
        busyInviteId={null}
        offline={false}
        loading={false}
        frameButton={false}
        canPair
        now={Date.now()}
        handlers={conversationHandlers}
      />
    ),
  },
  {
    id: "chat-frame",
    header: true,
    title: "Conversation with the frame",
    render: () => (
      <ChatView
        header={{ name: FRAME_NAME, look: { kind: "frame" }, avatarUrl: null, subtitle: t.kazimoFrame }}
        items={frameChat()}
        group={false}
        readerName={FRAME_NAME}
        typing={[]}
        uploading={{ uri: null, blurhash: BLURHASH.aurora, width: 2048, height: 1365 }}
        draft=""
        canSend
        now={Date.now()}
        mediaOf={mediaOf}
        handlers={chatHandlers}
      />
    ),
  },
  {
    id: "chat-failed",
    header: true,
    title: "Conversation, failed send",
    render: () => (
      <ChatView
        header={{ name: RUI.name, look: { kind: "person", tint: RUI.tint }, avatarUrl: null, subtitle: null }}
        items={ruiChat()}
        group={false}
        readerName={null}
        typing={[RUI.name]}
        uploading={null}
        draft=""
        canSend
        now={Date.now()}
        mediaOf={mediaOf}
        handlers={chatHandlers}
      />
    ),
  },
  {
    id: "new-group",
    title: "New group",
    header: true,
    presentation: "sheet",
    render: () => (
      <NewConversationView
        query=""
        people={pickable([RUI.userId, TIAGO.userId])}
        groupName="Cousins"
        pending={false}
        failure={null}
        onQuery={ignore}
        onToggle={ignore}
        onGroupName={ignore}
        onCancel={ignore}
        onCreate={ignore}
      />
    ),
  },
  {
    id: "call-ringing",
    title: "Outgoing call, ringing",
    dark: true,
    render: () => (
      <CallRingingView
        name={FRAME_NAME}
        look={{ kind: "frame" }}
        video
        status={t.ringing}
        since={startedSecondsAgo(RINGING_SECONDS)}
        selfView={<FakeVideo blurhash={BLURHASH.you} />}
        controls={controls}
        notice={null}
        onHangUp={ignore}
      />
    ),
  },
  {
    id: "call-1to1",
    title: "Call in progress, 1:1",
    dark: true,
    render: () => (
      <CallStageView
        title={FRAME_NAME}
        look={{ kind: "frame" }}
        since={startedSecondsAgo(CALL_SECONDS)}
        status={null}
        remote={[
          tile(FRAME_USER_ID, FRAME_NAME, { kind: "frame" }, <FakeVideo blurhash={BLURHASH.grandma} />),
        ]}
        group={null}
        selfView={<FakeVideo blurhash={BLURHASH.you} />}
        controls={controls}
        notice={null}
        onHangUp={ignore}
      />
    ),
  },
  {
    id: "call-group",
    title: "Call in progress, group",
    dark: true,
    render: () => (
      <CallStageView
        title="Family"
        look={{ kind: "frame" }}
        since={startedSecondsAgo(GROUP_CALL_SECONDS)}
        status={null}
        remote={[]}
        group={[
          tile(FRAME_USER_ID, FRAME_NAME, { kind: "frame" }, <FakeVideo blurhash={BLURHASH.grandma} />, {
            speaking: true,
          }),
          tile(
            RUI.userId,
            RUI.name,
            { kind: "person", tint: RUI.tint },
            <FakeVideo blurhash={BLURHASH.rui} />,
          ),
          tile(TIAGO.userId, TIAGO.name, { kind: "person", tint: TIAGO.tint }, null, { micOn: false }),
          tile(
            INES.userId,
            t.you,
            { kind: "person", tint: INES.tint },
            <FakeVideo blurhash={BLURHASH.you} />,
          ),
        ]}
        selfView={null}
        controls={controls}
        notice={null}
        onHangUp={ignore}
      />
    ),
  },
  {
    id: "call-no-answer",
    title: "Outgoing call, no answer",
    dark: true,
    render: () => (
      <CallNoAnswerView
        name={FRAME_NAME}
        look={{ kind: "frame" }}
        body={fill(t.noAnswerBody, { name: FRAME_NAME })}
        note={null}
        onMessage={ignore}
        onClose={ignore}
      />
    ),
  },
  {
    id: "call-microphone-blocked",
    title: "Call in progress, microphone refused",
    dark: true,
    render: () => (
      <CallStageView
        title={FRAME_NAME}
        look={{ kind: "frame" }}
        since={startedSecondsAgo(CALL_SECONDS)}
        status={null}
        remote={[
          tile(FRAME_USER_ID, FRAME_NAME, { kind: "frame" }, <FakeVideo blurhash={BLURHASH.grandma} />),
        ]}
        group={null}
        selfView={<FakeVideo blurhash={BLURHASH.you} />}
        controls={{ ...controls, micOn: false }}
        notice={{ text: fill(t.microphoneBlocked, { name: FRAME_NAME }), onSettings: ignore }}
        onHangUp={ignore}
      />
    ),
  },
  {
    id: "call-unprotected",
    title: "Call stopped, not protected",
    dark: true,
    render: () => (
      <CallNoAnswerView
        name={FRAME_NAME}
        look={{ kind: "frame" }}
        title={t.callUnprotectedTitle}
        body={t.callUnprotectedBody}
        note={null}
        onMessage={ignore}
        onClose={ignore}
      />
    ),
  },
  {
    id: "call-over",
    title: "Answered too late, call over",
    dark: true,
    render: () => (
      <CallNoAnswerView
        name={FRAME_NAME}
        look={{ kind: "frame" }}
        title={t.callOverTitle}
        body={fill(t.callOverBody, { name: FRAME_NAME })}
        note={null}
        onMessage={ignore}
        onClose={ignore}
      />
    ),
  },
  {
    id: "call-failed",
    title: "Call that could not start",
    dark: true,
    render: () => (
      <CallNoAnswerView
        name={FRAME_NAME}
        look={{ kind: "frame" }}
        title={t.callFailed}
        body={t.callFailedBody}
        note={null}
        onMessage={ignore}
        onClose={ignore}
      />
    ),
  },
  {
    id: "pair-scan",
    presentation: "modal",
    title: "Pairing, scan the QR code",
    dark: true,
    render: () => (
      <PairScanView
        camera={null}
        checking={false}
        failed={false}
        onCancel={ignore}
        onManual={ignore}
        onCancelCheck={ignore}
      />
    ),
  },
  {
    id: "pair-code",
    presentation: "modal",
    title: "Pairing, enter the code",
    render: () => (
      <PairCodeView
        frameId="@frame:family.example"
        code="K7RM-2QXD"
        failed
        checking={false}
        onFrameId={ignore}
        onCode={ignore}
        onScan={ignore}
        onPair={ignore}
        onCancelCheck={ignore}
      />
    ),
  },
  {
    id: "pair-checking",
    presentation: "modal",
    title: "Pairing, checking",
    render: () => (
      <PairCodeView
        frameId="@frame:family.example"
        code="K7RM-2QXD"
        failed={false}
        checking
        onFrameId={ignore}
        onCode={ignore}
        onScan={ignore}
        onPair={ignore}
        onCancelCheck={ignore}
      />
    ),
  },
  {
    id: "pair-done",
    title: "Pairing, done",
    render: () => <PairDoneView frameName={FRAME_NAME} onDone={ignore} />,
  },
  {
    id: "enroll-finding",
    presentation: "modal",
    title: "Setup, finding the frame",
    render: () => <EnrollFindingView onCancel={ignore} />,
  },
  {
    id: "enroll-setup",
    presentation: "modal",
    title: "Setup, name and language",
    render: () => (
      <EnrollSetupView
        name={FRAME_NAME}
        lang="pt-PT"
        onName={ignore}
        onLang={ignore}
        onCancel={ignore}
        onSubmit={ignore}
      />
    ),
  },
  {
    id: "enroll-progress",
    presentation: "modal",
    title: "Setup, in progress",
    render: () => <EnrollProgressView stage="sending" frameName={FRAME_NAME} />,
  },
  {
    id: "enroll-lan",
    presentation: "modal",
    title: "Setup, frame not found",
    render: () => (
      <EnrollFailureView failure="lan-unreachable" onRetry={ignore} onSettings={ignore} onClose={ignore} />
    ),
  },
  {
    id: "enroll-no-admin",
    presentation: "modal",
    title: "Setup, server refuses",
    render: () => (
      <EnrollFailureView failure="no-admin-api" onRetry={null} onSettings={null} onClose={ignore} />
    ),
  },
  {
    id: "enroll-done",
    title: "Setup, done",
    render: () => (
      <PairDoneView frameName={FRAME_NAME} title={t.enrollDone} body={t.enrollDoneLater} onDone={ignore} />
    ),
  },
  {
    id: "frame-language",
    presentation: "sheet",
    title: "The frame, language",
    render: () => (
      <LanguageSheet selected="pt-PT" pending={false} failure={null} onSelect={ignore} onClose={ignore} />
    ),
  },
  {
    id: "frame",
    header: true,
    title: "The frame",
    render: () => (
      <FrameView
        frameName={FRAME_NAME}
        online
        contacts={FAMILY.map((person) => ({ ...person, you: person === INES, removable: true }))}
        admins={[INES, RUI].map((person) => ({ ...person, you: person === INES, removable: true }))}
        editing={false}
        failure={null}
        sheet={null}
        language="pt-PT"
        languageSheet={null}
        handlers={{
          onLanguage: ignore,
          onLanguageSelect: ignore,
          onLanguageClose: ignore,
          onToggleEdit: ignore,
          onAddContact: ignore,
          onAddAdmin: ignore,
          onRemoveContact: ignore,
          onDemote: ignore,
          onSheetQuery: ignore,
          onSheetToggle: ignore,
          onSheetName: ignore,
          onSheetCancel: ignore,
          onSheetConfirm: ignore,
        }}
      />
    ),
  },
];

function Scope({ withFrame, children }: { withFrame: boolean; children: ReactNode }) {
  return (
    <StaticFrameProvider info={frameInfo(withFrame)}>
      <MediaProvider resolve={noMedia}>{children}</MediaProvider>
    </StaticFrameProvider>
  );
}

LogBox.ignoreAllLogs(true);

const ROUTES: Record<
  Presentation,
  "/dev/gallery/[screen]" | "/dev/gallery/sheet/[screen]" | "/dev/gallery/modal/[screen]"
> = {
  push: "/dev/gallery/[screen]",
  sheet: "/dev/gallery/sheet/[screen]",
  modal: "/dev/gallery/modal/[screen]",
};

const HEADERLESS = { headerShown: false } as const;

export function GalleryIndex() {
  const styles = useStyles();
  const router = useRouter();
  return (
    <>
      <ScrollView
        style={styles.index}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.indexContent}
        nativeID={GALLERY_MARKER}
        testID={GALLERY_MARKER}
      >
        <Group>
          {ENTRIES.map((entry, index) => (
            <GroupRow
              key={entry.id}
              last={index === ENTRIES.length - 1}
              accessibilityLabel={entry.id}
              onPress={() =>
                router.push({ pathname: ROUTES[entry.presentation ?? "push"], params: { screen: entry.id } })
              }
            >
              <AppText>{entry.title}</AppText>
              <AppText variant="footnote" tone="soft">
                {entry.id}
              </AppText>
            </GroupRow>
          ))}
        </Group>
      </ScrollView>
      <Stack.Screen options={largeTitle("Gallery")} />
    </>
  );
}

export function GalleryScreen({ id }: { id: string }) {
  const styles = useStyles();
  const entry = ENTRIES.find((candidate) => candidate.id === id);
  if (!entry) {
    return (
      <View style={styles.missing}>
        <AppText>{id}</AppText>
      </View>
    );
  }
  return (
    <Scope withFrame={entry.id !== "waiting"}>
      {!entry.header && <Stack.Screen options={HEADERLESS} />}
      <View style={[styles.screen, entry.dark && styles.dark]} testID={`gallery-${entry.id}`}>
        {entry.render()}
      </View>
      <StatusBar style={entry.dark ? "light" : "auto"} />
    </Scope>
  );
}

const useStyles = makeStyles(({ color }) => ({
  index: {
    flex: 1,
    backgroundColor: color.ground,
  },
  indexContent: {
    gap: space.lg,
    paddingHorizontal: space.edge,
    paddingBottom: space.section,
  },
  screen: {
    flex: 1,
    backgroundColor: color.ground,
  },
  dark: {
    backgroundColor: callColor.ground,
  },
  missing: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  video: {
    flex: 1,
  },
}));
