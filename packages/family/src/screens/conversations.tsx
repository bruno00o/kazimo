import { type PersonTint, tonesOf } from "@kazimo/shared";
import { FlashList } from "@shopify/flash-list";
import { Stack } from "expo-router";
import { useCallback, useRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ContextMenu, hasNativeContextMenu, type MenuAction } from "../ContextMenu";
import { fill, listTimeOf } from "../format";
import { haptic } from "../haptics";
import { largeTitle } from "../header";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import type { RoomInvite } from "../rooms";
import type { Conversation } from "../session";
import { brand, makeStyles, radius, size, space, useLargeText, useTheme } from "../theme";
import { AppText, Avatar, type AvatarLook, Button } from "../ui";

const t = appStrings();

const FRAME_AVATAR = 60;
const FRAME_AVATAR_LARGE = 72;
const FRAME_BADGE = 24;
const FRAME_BADGE_DOT = 18;
const FRAME_BADGE_ICON = 11;
const ROW_AVATAR = 46;
const INVITE_AVATAR = 44;
const ROW_HEIGHT = 72;
const MUTED_ICON = 15;
const BANNER_ICON = 20;
const WAITING_ICON = 24;
const ACTION_WIDTH = 76;
const ACTION_ICON = 22;
const SWIPE_FRICTION = 2;
const WAITING_DISC = 52;
const LEAVE_ACTION = "leave";
const MUTE_ACTION = "mute";

export type ConversationModel = Pick<
  Conversation,
  "id" | "name" | "kind" | "avatarUrl" | "preview" | "lastActive" | "unread" | "muted"
> & { look: AvatarLook };

export type FrameCardModel = {
  roomId: string;
  name: string;
  avatarUrl: string | null;
  preview: Conversation["preview"];
  lastActive: number;
  unread: number;
};

export type ConversationsHandlers = {
  onSignOut: () => void;
  onFrame: () => void;
  onNew: () => void;
  onOpen: (roomId: string) => void;
  onFramePhoto: () => void;
  onFrameCall: () => void;
  onRetry: () => void;
  onPair: () => void;
  onAcceptInvite: (invite: RoomInvite) => void;
  onDeclineInvite: (invite: RoomInvite) => void;
  actionsFor: (conversation: ConversationModel) => MenuAction[];
  onAction: (actionKey: string, conversation: ConversationModel) => void;
  onFallbackActions: (conversation: ConversationModel) => void;
};

const previewTextOf = (preview: Conversation["preview"], kind: Conversation["kind"]): string => {
  if (!preview) return "";
  const body = preview.kind === "photo" ? t.photo : preview.body;
  if (preview.author.mine) return fill(t.previewMine, { body });
  if (kind === "group" && preview.author.name)
    return fill(t.previewFrom, { name: preview.author.name, body });
  return body;
};

export function ConversationsView({
  me,
  frame,
  conversations,
  invites,
  busyInviteId,
  offline,
  loading,
  frameButton,
  canPair,
  now,
  handlers,
}: {
  me: { name: string; tint: PersonTint };
  frame: FrameCardModel | null;
  conversations: readonly ConversationModel[];
  invites: readonly RoomInvite[];
  busyInviteId: string | null;
  offline: boolean;
  loading: boolean;
  frameButton: boolean;
  canPair: boolean;
  now: number;
  handlers: ConversationsHandlers;
}) {
  const styles = useStyles();
  const { color, dark } = useTheme();
  const waiting = !loading && frame === null && conversations.length === 0 && invites.length === 0;

  const header = (
    <View style={styles.headerStack}>
      {offline && <OfflineBanner onRetry={handlers.onRetry} />}
      {invites.map((invite) => (
        <InviteCard
          key={invite.roomId}
          invite={invite}
          busy={busyInviteId === invite.roomId}
          onAccept={handlers.onAcceptInvite}
          onDecline={handlers.onDeclineInvite}
        />
      ))}
      {frame && (
        <FrameCard
          frame={frame}
          now={now}
          onOpen={handlers.onOpen}
          onPhoto={handlers.onFramePhoto}
          onCall={handlers.onFrameCall}
        />
      )}
      {conversations.length > 0 && <View style={styles.listGap} />}
    </View>
  );

  return (
    <>
      {waiting ? (
        <View style={styles.screen}>
          <ScrollView
            style={styles.screen}
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={styles.waitingScreen}
          >
            {offline && <OfflineBanner onRetry={handlers.onRetry} />}
            <WaitingState />
          </ScrollView>
          {canPair && <PairPrompt onPair={handlers.onPair} />}
        </View>
      ) : (
        <FlashList
          style={styles.screen}
          contentInsetAdjustmentBehavior="automatic"
          data={conversations}
          keyExtractor={(conversation) => conversation.id}
          contentContainerStyle={{ ...styles.list, paddingBottom: space.section }}
          ListHeaderComponent={header}
          renderItem={({ item, index }) => (
            <ConversationRow
              conversation={item}
              now={now}
              first={index === 0}
              last={index === conversations.length - 1}
              handlers={handlers}
            />
          )}
        />
      )}
      <Stack.Screen options={largeTitle(t.familyTitle)} />
      <Stack.Toolbar placement="left" tintColor={color.ink}>
        <Stack.Toolbar.Menu
          icon="person.crop.circle.fill"
          tintColor={dark ? tonesOf(me.tint).light : tonesOf(me.tint).deep}
          accessibilityLabel={t.myAccount}
          title={me.name}
        >
          <Stack.Toolbar.MenuAction
            icon="rectangle.portrait.and.arrow.right"
            destructive
            onPress={handlers.onSignOut}
          >
            {t.signOut}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right" tintColor={color.ink}>
        <Stack.Toolbar.Button
          icon="photo.artframe"
          accessibilityLabel={t.theFrame}
          hidden={!frameButton}
          onPress={handlers.onFrame}
        />
        <Stack.Toolbar.Button
          icon="square.and.pencil"
          accessibilityLabel={t.newConversation}
          hidden={waiting}
          onPress={handlers.onNew}
        />
      </Stack.Toolbar>
    </>
  );
}

function OfflineBanner({ onRetry }: { onRetry: () => void }) {
  const styles = useStyles();
  const { color } = useTheme();
  const large = useLargeText();
  return (
    <View style={[styles.banner, large && styles.bannerStacked]} accessibilityRole="alert">
      <Icon name="offline" color={color.ink} size={BANNER_ICON} />
      <AppText variant="subheadline" style={styles.bannerText}>
        {t.offlineBanner}
      </AppText>
      <Pressable accessibilityRole="button" onPress={onRetry} style={styles.bannerAction}>
        <AppText variant="subheadline" tone="accent" style={styles.strong}>
          {t.tryAgain}
        </AppText>
      </Pressable>
    </View>
  );
}

function FrameCard({
  frame,
  now,
  onOpen,
  onPhoto,
  onCall,
}: {
  frame: FrameCardModel;
  now: number;
  onOpen: (roomId: string) => void;
  onPhoto: () => void;
  onCall: () => void;
}) {
  const styles = useStyles();
  const large = useLargeText();
  const unread = frame.unread > 0;
  const preview = previewTextOf(frame.preview, "person");
  return (
    <View style={styles.frameCard}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={frame.name}
        onPress={() => onOpen(frame.roomId)}
        style={[styles.frameHead, large && styles.frameHeadLarge]}
      >
        <View>
          <Avatar
            name={frame.name}
            look={{ kind: "frame" }}
            size={large ? FRAME_AVATAR_LARGE : FRAME_AVATAR}
            mxc={frame.avatarUrl}
          />
          <View style={styles.frameBadge}>
            <View style={styles.frameBadgeDot}>
              <Icon name="frame" color={brand.marine} size={FRAME_BADGE_ICON} />
            </View>
          </View>
        </View>
        <View style={styles.frameText}>
          <View style={styles.line}>
            <AppText variant="title2" numberOfLines={large ? 2 : 1} style={styles.flexText}>
              {frame.name}
            </AppText>
            {!large && (
              <AppText variant="subheadline" tone="soft">
                {listTimeOf(frame.lastActive, now, t)}
              </AppText>
            )}
          </View>
          {!large && preview.length > 0 && (
            <View style={styles.line}>
              <AppText
                variant="subheadline"
                numberOfLines={1}
                style={[styles.flexText, unread && styles.strong]}
              >
                {preview}
              </AppText>
              {unread && <Badge count={frame.unread} />}
            </View>
          )}
        </View>
      </Pressable>
      {large && preview.length > 0 && (
        <View style={styles.framePreviewLarge}>
          <AppText variant="subheadline" style={unread && styles.strong} numberOfLines={3}>
            {preview}
          </AppText>
          <View style={styles.line}>
            <AppText variant="subheadline" tone="soft" style={styles.flexText}>
              {listTimeOf(frame.lastActive, now, t)}
            </AppText>
            {unread && <Badge count={frame.unread} />}
          </View>
        </View>
      )}
      <View style={[styles.frameActions, large && styles.frameActionsLarge]}>
        <Button
          variant="secondary"
          icon="photo"
          label={t.photo}
          onPress={onPhoto}
          style={!large && styles.frameAction}
        />
        <Button
          icon="video"
          label={t.call}
          onPress={() => {
            haptic.press();
            onCall();
          }}
          style={!large && styles.frameAction}
        />
      </View>
    </View>
  );
}

function Badge({ count }: { count: number }) {
  const styles = useStyles();
  return (
    <View style={styles.badge}>
      <AppText variant="caption1" tone="onAccent" style={styles.badgeText} maxFontSizeMultiplier={2}>
        {count}
      </AppText>
    </View>
  );
}

function ConversationRow({
  conversation,
  now,
  first,
  last,
  handlers,
}: {
  conversation: ConversationModel;
  now: number;
  first: boolean;
  last: boolean;
  handlers: ConversationsHandlers;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const large = useLargeText();
  const swipeable = useRef<SwipeableMethods | null>(null);
  const unread = conversation.unread > 0;

  const run = useCallback(
    (actionKey: string) => {
      swipeable.current?.close();
      handlers.onAction(actionKey, conversation);
    },
    [conversation, handlers],
  );

  const renderRightActions = useCallback(
    () => (
      <>
        <Pressable
          style={[styles.swipeAction, { backgroundColor: color.danger }]}
          accessibilityRole="button"
          accessibilityLabel={t.leaveConversation}
          onPress={() => run(LEAVE_ACTION)}
        >
          <Icon name="leave" color={color.onDanger} size={ACTION_ICON} />
        </Pressable>
        <Pressable
          style={[styles.swipeAction, { backgroundColor: color.inkSoft }]}
          accessibilityRole="button"
          accessibilityLabel={conversation.muted ? t.unmute : t.mute}
          onPress={() => run(MUTE_ACTION)}
        >
          <Icon name={conversation.muted ? "unmuted" : "muted"} color={color.ground} size={ACTION_ICON} />
        </Pressable>
      </>
    ),
    [color, conversation.muted, run, styles.swipeAction],
  );

  return (
    <View style={[styles.rowShell, first && styles.rowFirst, last && styles.rowLast]}>
      <ReanimatedSwipeable
        ref={swipeable}
        friction={SWIPE_FRICTION}
        rightThreshold={ACTION_WIDTH / 2}
        overshootRight={false}
        renderRightActions={renderRightActions}
      >
        <ContextMenu title={conversation.name} actions={handlers.actionsFor(conversation)} onAction={run}>
          <Pressable
            style={[styles.row, large && styles.rowLarge]}
            accessibilityRole="button"
            onPress={() => handlers.onOpen(conversation.id)}
            onLongPress={hasNativeContextMenu ? undefined : () => handlers.onFallbackActions(conversation)}
          >
            <Avatar
              name={conversation.name}
              look={conversation.look}
              size={ROW_AVATAR}
              mxc={conversation.kind === "person" ? conversation.avatarUrl : null}
            />
            <View style={[styles.rowBody, !last && styles.rowSeparated]}>
              <View style={styles.line}>
                <AppText variant="headline" numberOfLines={large ? 2 : 1} style={styles.flexText}>
                  {conversation.name}
                </AppText>
                <AppText variant="footnote" tone="soft">
                  {listTimeOf(conversation.lastActive, now, t)}
                </AppText>
              </View>
              <View style={styles.line}>
                <AppText
                  variant="subheadline"
                  tone={unread ? "ink" : "soft"}
                  numberOfLines={large ? 2 : 1}
                  style={styles.flexText}
                >
                  {previewTextOf(conversation.preview, conversation.kind)}
                </AppText>
                {unread && <Badge count={conversation.unread} />}
                {conversation.muted && (
                  <View accessibilityLabel={t.muted}>
                    <Icon name="muted" color={color.inkSoft} size={MUTED_ICON} />
                  </View>
                )}
              </View>
            </View>
          </Pressable>
        </ContextMenu>
      </ReanimatedSwipeable>
    </View>
  );
}

function InviteCard({
  invite,
  busy,
  onAccept,
  onDecline,
}: {
  invite: RoomInvite;
  busy: boolean;
  onAccept: (invite: RoomInvite) => void;
  onDecline: (invite: RoomInvite) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.invite}>
      <View style={styles.inviteHead}>
        <Avatar
          name={invite.name}
          look={{ kind: "group", members: [] }}
          size={INVITE_AVATAR}
          mxc={invite.avatarUrl}
        />
        <View style={styles.flexText}>
          <AppText variant="headline" numberOfLines={2}>
            {invite.name}
          </AppText>
          <AppText variant="subheadline" tone="soft" numberOfLines={2}>
            {fill(t.invitedBy, { name: invite.inviterName })}
          </AppText>
        </View>
      </View>
      <View style={styles.inviteActions}>
        <Button
          variant="secondary"
          label={t.inviteDecline}
          disabled={busy}
          onPress={() => onDecline(invite)}
          style={styles.frameAction}
        />
        <Button
          label={t.inviteAccept}
          pending={busy}
          onPress={() => onAccept(invite)}
          style={styles.frameAction}
        />
      </View>
    </View>
  );
}

function WaitingState() {
  const styles = useStyles();
  const { color } = useTheme();
  return (
    <View style={styles.waitingBody}>
      <View style={styles.waitingFrame} importantForAccessibility="no-hide-descendants">
        <View style={styles.waitingDisc}>
          <Icon name="frame" color={color.inkSoft} size={WAITING_ICON} />
        </View>
      </View>
      <AppText variant="title2" style={styles.centered} accessibilityRole="header">
        {t.waitingTitle}
      </AppText>
      <AppText tone="soft" style={styles.centered}>
        {t.waitingBody}
      </AppText>
    </View>
  );
}

function PairPrompt({ onPair }: { onPair: () => void }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.waitingPair, { paddingBottom: insets.bottom + space.md }]}>
      <AppText variant="subheadline" tone="soft" style={styles.centered}>
        {t.waitingPairLead}
      </AppText>
      <Button variant="link" label={t.pairAFrame} onPress={onPair} />
    </View>
  );
}

const useStyles = makeStyles(({ color }) => ({
  screen: {
    flex: 1,
    backgroundColor: color.ground,
  },
  list: {
    paddingHorizontal: space.edge,
  },
  headerStack: {
    gap: space.md,
  },
  listGap: {
    height: space.sm,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.gap,
    paddingVertical: space.xs,
    paddingLeft: space.xl,
    paddingRight: space.lg,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: color.fill,
  },
  bannerStacked: {
    flexDirection: "column",
    alignItems: "flex-start",
    paddingVertical: space.sm,
    paddingLeft: space.lg,
  },
  bannerText: {
    flexGrow: 1,
    flexShrink: 1,
    paddingVertical: space.sm,
  },
  bannerAction: {
    minHeight: size.touch,
    justifyContent: "center",
    paddingHorizontal: space.xs,
  },
  strong: {
    fontWeight: "600",
  },
  frameCard: {
    gap: space.xl,
    padding: space.edge,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  frameHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xl,
  },
  frameHeadLarge: {
    alignItems: "center",
  },
  frameBadge: {
    position: "absolute",
    right: -3,
    bottom: -3,
    width: FRAME_BADGE,
    height: FRAME_BADGE,
    borderRadius: FRAME_BADGE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
  frameBadgeDot: {
    width: FRAME_BADGE_DOT,
    height: FRAME_BADGE_DOT,
    borderRadius: FRAME_BADGE_DOT / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brand.voice,
  },
  frameText: {
    flex: 1,
    gap: space.xs,
  },
  framePreviewLarge: {
    gap: space.sm,
  },
  frameActions: {
    flexDirection: "row",
    gap: space.gap,
  },
  frameActionsLarge: {
    flexDirection: "column",
  },
  frameAction: {
    flex: 1,
  },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },
  flexText: {
    flex: 1,
  },
  badge: {
    minWidth: 22,
    minHeight: 22,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.accent,
  },
  badgeText: {
    fontWeight: "700",
  },
  rowShell: {
    overflow: "hidden",
    backgroundColor: color.surface,
  },
  rowFirst: {
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  rowLast: {
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
  row: {
    minHeight: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingLeft: space.edge,
    backgroundColor: color.surface,
  },
  rowLarge: {
    paddingVertical: space.md,
  },
  rowBody: {
    flex: 1,
    alignSelf: "stretch",
    justifyContent: "center",
    gap: space.hair,
    paddingRight: space.edge,
    paddingVertical: space.md,
  },
  rowSeparated: {
    borderBottomWidth: 0.5,
    borderBottomColor: color.separator,
  },
  swipeAction: {
    width: ACTION_WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  invite: {
    gap: space.lg,
    padding: space.edge,
    borderRadius: radius.card,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  inviteHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
  },
  inviteActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.gap,
  },
  waitingScreen: {
    paddingTop: space.empty,
    paddingBottom: space.section,
    paddingHorizontal: space.edge,
  },
  waitingBody: {
    alignItems: "center",
    gap: space.edge,
    paddingHorizontal: space.edge,
  },
  waitingFrame: {
    width: 132,
    height: 104,
    marginBottom: space.md,
    borderRadius: radius.photo,
    borderWidth: 3,
    borderStyle: "dashed",
    borderColor: color.dashed,
    alignItems: "center",
    justifyContent: "center",
  },
  waitingDisc: {
    width: WAITING_DISC,
    height: WAITING_DISC,
    borderRadius: WAITING_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.separator,
  },
  waitingPair: {
    alignItems: "center",
    gap: space.hair,
    paddingTop: space.md,
    paddingHorizontal: space.edge,
  },
  centered: {
    textAlign: "center",
  },
}));
