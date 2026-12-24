import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ContextMenu, hasNativeContextMenu, type MenuAction } from "../ContextMenu";
import { dayMarkerOf, fill } from "../format";
import { haptic } from "../haptics";
import { plainTitle } from "../header";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import { CHAT_THUMBNAIL_EDGE, fitWithin, type MediaRef } from "../media";
import { useMediaUri } from "../media-context";
import { callColor, makeStyles, pendingOpacity, radius, space, type, useTheme } from "../theme";
import type { ChatItem } from "../timeline";
import { AppText, Avatar, type AvatarLook } from "../ui";

const t = appStrings();

const HEADER_AVATAR = 32;
const TITLE_MAX_SCALE = 1.3;
const MAX_BUBBLE_WIDTH = 270;
const MAX_PHOTO_WIDTH = 228;
const MAX_PHOTO_HEIGHT = 300;
const PHOTO_TRANSITION_MS = 200;
const UPLOADING_DISC = 44;
const STATUS_ICON = 15;
const FAILED_ICON = 22;
const COMPOSER_BUTTON = 40;
const COMPOSER_ICON = 21;
const SEND_ICON = 18;
const VIEWER_CLOSE = 36;
const VIEWER_CLOSE_ICON = 18;
const TYPING_DOT = 8;
const FULL_SIZE = null;
const RETRY_ACTION = "retry";
const DISCARD_ACTION = "discard";

const FAILED_ACTIONS: MenuAction[] = [
  { key: RETRY_ACTION, title: t.retrySend, systemImage: "arrow.clockwise" },
  { key: DISCARD_ACTION, title: t.deleteMessage, systemImage: "trash", destructive: true },
];

type ChatHeader = {
  name: string;
  look: AvatarLook;
  avatarUrl: string | null;
  subtitle: string | null;
};

export type UploadingPhoto = { uri: string | null; blurhash: string | null; width: number; height: number };

type Message = Exclude<ChatItem, { kind: "dayMarker" }>;

type ViewedPhoto = MediaRef & { label: string };

const isGrouped = (list: readonly ChatItem[], index: number): boolean => {
  const current = list[index];
  const previous = index > 0 ? list[index - 1] : undefined;
  if (!current || !previous || current.kind === "dayMarker" || previous.kind === "dayMarker") return false;
  return previous.mine === current.mine && previous.senderId === current.senderId;
};

const endsMineRun = (list: readonly ChatItem[], index: number): boolean => {
  const current = list[index];
  if (!current || current.kind === "dayMarker" || !current.mine) return false;
  const next = list[index + 1];
  return !next || next.kind === "dayMarker" || !next.mine;
};

const typingLabelOf = (names: readonly string[]): string | null => {
  const [first] = names;
  if (first === undefined) return null;
  return names.length === 1 ? fill(t.typingOne, { name: first }) : t.typingMany;
};

export function ChatView({
  header,
  items,
  group,
  readerName,
  typing,
  uploading,
  draft,
  canSend,
  now,
  mediaOf,
  handlers,
}: {
  header: ChatHeader;
  items: readonly ChatItem[] | null;
  group: boolean;
  readerName: string | null;
  typing: readonly string[];
  uploading: UploadingPhoto | null;
  draft: string;
  canSend: boolean;
  now: number;
  mediaOf: (mxc: string) => MediaRef;
  handlers: {
    onCall: (video: boolean) => void;
    onDraft: (text: string) => void;
    onSend: () => void;
    onAttach: () => void;
    onRetry: (itemId: string) => void;
    onDiscard: (itemId: string) => void;
    onLoadOlder: () => void;
  };
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const list = useRef<FlashListRef<ChatItem> | null>(null);
  const [viewed, setViewed] = useState<ViewedPhoto | null>(null);
  const typingLabel = typingLabelOf(typing);
  const subtitle = typingLabel !== null && !group ? t.typing : header.subtitle;

  const runFailed = useCallback(
    (actionKey: string, itemId: string) => {
      if (actionKey === RETRY_ACTION) handlers.onRetry(itemId);
      if (actionKey === DISCARD_ACTION) handlers.onDiscard(itemId);
    },
    [handlers],
  );

  const footer = (
    <View style={styles.footer}>
      {uploading !== null && <UploadingBubble photo={uploading} />}
      {typingLabel !== null && <TypingBubble label={typingLabel} />}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen
        options={{
          ...plainTitle(header.name),
          headerTitle: () => <ChatTitle header={header} subtitle={subtitle} />,
        }}
      />
      <Stack.Toolbar placement="right" tintColor={color.ink}>
        <Stack.Toolbar.Button
          icon="phone.fill"
          accessibilityLabel={t.audioCall}
          onPress={() => {
            haptic.press();
            handlers.onCall(false);
          }}
        />
        <Stack.Toolbar.Button
          icon="video.fill"
          accessibilityLabel={t.videoCall}
          onPress={() => {
            haptic.press();
            handlers.onCall(true);
          }}
        />
      </Stack.Toolbar>
      {items === null ? (
        <View style={styles.loading}>
          <ActivityIndicator color={color.inkSoft} accessibilityLabel={t.loadingMessages} />
        </View>
      ) : (
        <FlashList
          ref={list}
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          maintainVisibleContentPosition={{
            startRenderingFromBottom: true,
            autoscrollToBottomThreshold: 0.2,
          }}
          onLoad={() => list.current?.scrollToEnd({ animated: false })}
          onStartReached={handlers.onLoadOlder}
          onStartReachedThreshold={0.4}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          ListFooterComponent={footer}
          renderItem={({ item, index }) =>
            item.kind === "dayMarker" ? (
              <AppText variant="footnote" tone="soft" style={styles.dayMarker}>
                {dayMarkerOf(item.timestamp, now, t)}
              </AppText>
            ) : (
              <MessageRow
                item={item}
                grouped={isGrouped(items, index)}
                showSender={group}
                showStatus={endsMineRun(items, index)}
                readerName={readerName}
                media={item.kind === "image" ? mediaOf(item.mxc) : null}
                onOpenPhoto={setViewed}
                onFailedAction={runFailed}
              />
            )
          }
        />
      )}

      <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, space.gap) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.attachPhoto}
          style={styles.attach}
          onPress={handlers.onAttach}
          disabled={uploading !== null || !canSend}
        >
          <Icon name="photo" color={color.ink} size={COMPOSER_ICON} />
        </Pressable>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={handlers.onDraft}
          placeholder={t.messagePlaceholder}
          placeholderTextColor={color.inkFaint}
          selectionColor={color.accent}
          accessibilityLabel={t.messagePlaceholder}
          multiline
        />
        {draft.trim().length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.send}
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            style={[styles.send, !canSend && styles.sendWaiting]}
            onPress={() => {
              haptic.tap();
              handlers.onSend();
            }}
          >
            <Icon name="send" color={color.onAccent} size={SEND_ICON} />
          </Pressable>
        )}
      </View>

      <PhotoViewer photo={viewed} onClose={() => setViewed(null)} />
    </KeyboardAvoidingView>
  );
}

function ChatTitle({ header, subtitle }: { header: ChatHeader; subtitle: string | null }) {
  const styles = useStyles();
  return (
    <View style={styles.headerIdentity} accessible accessibilityRole="header">
      <Avatar name={header.name} look={header.look} size={HEADER_AVATAR} mxc={header.avatarUrl} />
      <View style={styles.headerText}>
        <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
          {header.name}
        </AppText>
        {subtitle !== null && (
          <AppText variant="footnote" tone="soft" numberOfLines={1} maxFontSizeMultiplier={TITLE_MAX_SCALE}>
            {subtitle}
          </AppText>
        )}
      </View>
    </View>
  );
}

function MessageRow({
  item,
  grouped,
  showSender,
  showStatus,
  readerName,
  media,
  onOpenPhoto,
  onFailedAction,
}: {
  item: Message;
  grouped: boolean;
  showSender: boolean;
  showStatus: boolean;
  readerName: string | null;
  media: MediaRef | null;
  onOpenPhoto: (photo: ViewedPhoto) => void;
  onFailedAction: (actionKey: string, itemId: string) => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const mine = item.mine;
  const content = (
    <View style={[styles.stack, mine ? styles.stackMine : styles.stackTheirs]}>
      {showSender && !mine && !grouped && (
        <AppText variant="footnote" tone="soft" style={styles.sender}>
          {item.senderName}
        </AppText>
      )}
      {item.kind === "image" && media !== null && (
        <PhotoBubble item={item} media={media} onOpenPhoto={onOpenPhoto} />
      )}
      {item.kind === "text" && <Bubble mine={mine} text={item.body} />}
      {item.kind === "image" && item.caption !== null && <Bubble mine={mine} text={item.caption} />}
      {item.kind === "unsupported" && <QuietBubble text={t.notShown} />}
    </View>
  );

  if (item.failed) {
    return (
      <View style={[styles.row, styles.rowMine, !grouped && styles.rowSpaced]}>
        <ContextMenu
          title={t.notSent}
          actions={FAILED_ACTIONS}
          onAction={(key) => onFailedAction(key, item.id)}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.notSentTapToRetry}
            onPress={() => onFailedAction(RETRY_ACTION, item.id)}
            onLongPress={hasNativeContextMenu ? undefined : () => onFailedAction(RETRY_ACTION, item.id)}
            style={styles.failed}
          >
            <View style={styles.failedLine}>
              <View style={{ opacity: pendingOpacity }}>{content}</View>
              <Icon name="failed" color={color.danger} size={FAILED_ICON} />
            </View>
            <AppText variant="footnote" tone="danger" style={styles.failedText}>
              {t.notSentTapToRetry}
            </AppText>
          </Pressable>
        </ContextMenu>
      </View>
    );
  }

  return (
    <View style={[styles.row, mine && styles.rowMine, !grouped && styles.rowSpaced]}>
      <View style={item.delivery === "pending" && mine ? { opacity: pendingOpacity } : undefined}>
        {content}
      </View>
      {showStatus &&
        (item.delivery === "pending" ? (
          <PendingLine />
        ) : (
          <DeliveryLine read={item.delivery === "read"} readerName={readerName} />
        ))}
    </View>
  );
}

function Bubble({ mine, text }: { mine: boolean; text: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
      <AppText style={mine ? styles.bubbleMineText : undefined} selectable>
        {text}
      </AppText>
    </View>
  );
}

function QuietBubble({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <View style={[styles.bubble, styles.bubbleQuiet]}>
      <AppText tone="soft">{text}</AppText>
    </View>
  );
}

function PendingLine() {
  const styles = useStyles();
  return (
    <View style={styles.delivery}>
      <AppText variant="caption1" tone="soft">
        {t.sending}
      </AppText>
    </View>
  );
}

function DeliveryLine({ read, readerName }: { read: boolean; readerName: string | null }) {
  const styles = useStyles();
  const { color } = useTheme();
  const label = read ? (readerName === null ? t.read : fill(t.seenBy, { name: readerName })) : t.sent;
  return (
    <View style={styles.delivery} accessible accessibilityLabel={label}>
      <Icon name="sent" color={read ? color.accent : color.inkSoft} size={STATUS_ICON} />
      <AppText variant="caption1" tone="soft">
        {label}
      </AppText>
    </View>
  );
}

function PhotoBubble({
  item,
  media,
  onOpenPhoto,
}: {
  item: Extract<ChatItem, { kind: "image" }>;
  media: MediaRef;
  onOpenPhoto: (photo: ViewedPhoto) => void;
}) {
  const styles = useStyles();
  const uri = useMediaUri(media, CHAT_THUMBNAIL_EDGE);
  const label = item.caption ?? t.photo;
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={label}
      onPress={() => onOpenPhoto({ ...media, label })}
    >
      <Image
        source={uri === null ? undefined : { uri }}
        style={[styles.photo, fitWithin(item.width, item.height, MAX_PHOTO_WIDTH, MAX_PHOTO_HEIGHT)]}
        placeholder={item.blurhash === null ? undefined : { blurhash: item.blurhash }}
        cachePolicy="memory-disk"
        contentFit="cover"
        transition={PHOTO_TRANSITION_MS}
        recyclingKey={item.id}
      />
    </Pressable>
  );
}

function UploadingBubble({ photo }: { photo: UploadingPhoto }) {
  const styles = useStyles();
  return (
    <View style={[styles.row, styles.rowMine, styles.rowSpaced]} accessible accessibilityLabel={t.sending}>
      <View style={styles.photo}>
        <Image
          source={photo.uri === null ? undefined : { uri: photo.uri }}
          placeholder={photo.blurhash === null ? undefined : { blurhash: photo.blurhash }}
          style={[fitWithin(photo.width, photo.height, MAX_PHOTO_WIDTH, MAX_PHOTO_HEIGHT), styles.uploading]}
          contentFit="cover"
        />
        <View style={styles.uploadingSpinner}>
          <View style={styles.uploadingDisc}>
            <ActivityIndicator color={callColor.ink} />
          </View>
        </View>
      </View>
      <AppText variant="caption1" tone="soft" style={styles.deliveryText}>
        {t.sending}
      </AppText>
    </View>
  );
}

function TypingBubble({ label }: { label: string }) {
  const styles = useStyles();
  const { color } = useTheme();
  return (
    <View style={[styles.row, styles.rowSpaced]}>
      <View style={[styles.bubbleTheirs, styles.typing]} accessible accessibilityLabel={label}>
        {color.typingDots.map((dot) => (
          <View key={dot} style={[styles.typingDot, { backgroundColor: dot }]} />
        ))}
      </View>
    </View>
  );
}

function PhotoViewer({ photo, onClose }: { photo: ViewedPhoto | null; onClose: () => void }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={photo !== null}
      presentationStyle="fullScreen"
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.viewer}>
        <Pressable style={styles.viewerCanvas} onPress={onClose}>
          {photo !== null && <FullPhoto photo={photo} />}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.close}
          style={[styles.viewerClose, { top: insets.top + space.md }]}
          onPress={onClose}
        >
          <Icon name="close" color={callColor.ink} size={VIEWER_CLOSE_ICON} />
        </Pressable>
      </View>
    </Modal>
  );
}

function FullPhoto({ photo }: { photo: ViewedPhoto }) {
  const styles = useStyles();
  const uri = useMediaUri(photo, FULL_SIZE);
  return (
    <Image
      source={uri === null ? undefined : { uri }}
      style={styles.viewerImage}
      contentFit="contain"
      cachePolicy="memory-disk"
      transition={PHOTO_TRANSITION_MS}
      accessibilityLabel={photo.label}
    />
  );
}

const useStyles = makeStyles(({ color }) => ({
  screen: {
    flex: 1,
    backgroundColor: color.ground,
  },
  headerIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  headerText: {
    flexShrink: 1,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  list: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  footer: {
    gap: space.sm,
  },
  dayMarker: {
    alignSelf: "center",
    paddingTop: space.gap,
    paddingBottom: space.sm,
    fontWeight: "600",
  },
  row: {
    alignItems: "flex-start",
    gap: space.xs,
    paddingTop: space.xs,
  },
  rowMine: {
    alignItems: "flex-end",
  },
  rowSpaced: {
    paddingTop: space.md,
  },
  stack: {
    gap: space.xs,
    maxWidth: MAX_BUBBLE_WIDTH,
  },
  stackMine: {
    alignItems: "flex-end",
  },
  stackTheirs: {
    alignItems: "flex-start",
  },
  sender: {
    paddingHorizontal: space.lg,
    fontWeight: "600",
  },
  bubble: {
    paddingVertical: 9,
    paddingHorizontal: space.xl,
    borderRadius: radius.bubble,
    borderCurve: "continuous",
  },
  bubbleMine: {
    borderBottomRightRadius: radius.tail,
    backgroundColor: color.bubbleMine,
  },
  bubbleMineText: {
    color: color.onBubbleMine,
  },
  bubbleTheirs: {
    borderBottomLeftRadius: radius.tail,
    backgroundColor: color.bubbleTheirs,
  },
  bubbleQuiet: {
    borderWidth: 1,
    borderColor: color.separator,
  },
  photo: {
    borderRadius: radius.photo,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: color.fill,
  },
  delivery: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingRight: space.xs,
  },
  deliveryText: {
    paddingRight: space.xs,
  },
  failed: {
    alignItems: "flex-end",
    gap: space.xs,
  },
  failedLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  failedText: {
    paddingRight: FAILED_ICON + space.lg,
    fontWeight: "600",
    textAlign: "right",
  },
  uploading: {
    opacity: pendingOpacity,
  },
  uploadingSpinner: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadingDisc: {
    width: UPLOADING_DISC,
    height: UPLOADING_DISC,
    borderRadius: UPLOADING_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.scrim,
  },
  typing: {
    flexDirection: "row",
    gap: 5,
    paddingVertical: space.xl,
    paddingHorizontal: space.edge,
    borderRadius: radius.bubble,
    borderCurve: "continuous",
  },
  typingDot: {
    width: TYPING_DOT,
    height: TYPING_DOT,
    borderRadius: TYPING_DOT / 2,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    borderTopWidth: 0.5,
    borderTopColor: color.separator,
    backgroundColor: color.ground,
  },
  attach: {
    width: COMPOSER_BUTTON,
    height: COMPOSER_BUTTON,
    borderRadius: COMPOSER_BUTTON / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.separator,
  },
  input: {
    flex: 1,
    minHeight: COMPOSER_BUTTON,
    maxHeight: 140,
    paddingHorizontal: space.edge,
    paddingTop: 9,
    paddingBottom: 9,
    borderRadius: COMPOSER_BUTTON / 2,
    borderWidth: 1,
    borderColor: color.inputBorder,
    backgroundColor: color.surface,
    color: color.ink,
    fontSize: type.body.fontSize,
  },
  send: {
    width: COMPOSER_BUTTON,
    height: COMPOSER_BUTTON,
    borderRadius: COMPOSER_BUTTON / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.accent,
  },
  sendWaiting: {
    opacity: pendingOpacity,
  },
  viewer: {
    flex: 1,
    backgroundColor: callColor.ground,
  },
  viewerCanvas: {
    flex: 1,
  },
  viewerImage: {
    flex: 1,
  },
  viewerClose: {
    position: "absolute",
    right: space.edge,
    width: VIEWER_CLOSE,
    height: VIEWER_CLOSE,
    borderRadius: VIEWER_CLOSE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.control,
  },
}));
