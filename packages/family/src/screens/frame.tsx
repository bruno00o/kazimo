import { FRAME_LANGUAGE_NAMES, type FrameLanguage, type PersonTint } from "@kazimo/shared";
import { Stack } from "expo-router";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fill } from "../format";
import { largeTitle } from "../header";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import { makeStyles, radius, space, useLargeText, useTheme } from "../theme";
import {
  AppText,
  Avatar,
  ErrorNote,
  Group,
  GroupRow,
  Hint,
  SectionHeader,
  SheetAvoider,
  SheetHeader,
  TextAction,
  TextField,
} from "../ui";
import { LanguageSheet } from "./language-picker";
import { PeoplePicker, type PickablePerson } from "./people-picker";

const t = appStrings();

const FRAME_AVATAR = 56;
const ROW_AVATAR = 30;
const ADD_DISC = 30;
const ADD_ICON = 16;
const EDIT_ICON = 22;
const ONLINE_DOT = 8;
const CHEVRON_ICON = 14;
const ACCENT_WASH = "rgba(44, 88, 168, 0.12)";

export type FrameMember = {
  userId: string;
  name: string;
  tint: PersonTint;
  you: boolean;
  removable: boolean;
};

export type AddSheet = {
  kind: "contact" | "admin";
  query: string;
  people: readonly PickablePerson[];
  name: string;
  pending: boolean;
  failure: string | null;
};

export type LanguageSheetState = { pending: boolean; failure: string | null };

export function FrameView({
  frameName,
  online,
  contacts,
  admins,
  editing,
  failure,
  sheet,
  language,
  languageSheet,
  handlers,
}: {
  frameName: string;
  online: boolean | null;
  contacts: readonly FrameMember[];
  admins: readonly FrameMember[];
  editing: boolean;
  failure: string | null;
  sheet: AddSheet | null;
  language: FrameLanguage | null;
  languageSheet: LanguageSheetState | null;
  handlers: {
    onLanguage: () => void;
    onLanguageSelect: (lang: FrameLanguage) => void;
    onLanguageClose: () => void;
    onToggleEdit: () => void;
    onAddContact: () => void;
    onAddAdmin: () => void;
    onRemoveContact: (member: FrameMember) => void;
    onDemote: (member: FrameMember) => void;
    onSheetQuery: (query: string) => void;
    onSheetToggle: (userId: string) => void;
    onSheetName: (name: string) => void;
    onSheetCancel: () => void;
    onSheetConfirm: () => void;
  };
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const large = useLargeText();

  return (
    <>
      <ScrollView
        style={styles.screen}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
      >
        <View style={[styles.frameCard, large && styles.frameCardLarge]}>
          <Avatar name={frameName} look={{ kind: "frame" }} size={FRAME_AVATAR} />
          <View style={styles.frameText}>
            <AppText variant="title3" style={styles.frameName}>
              {frameName}
            </AppText>
            {online === true && (
              <View style={styles.online}>
                <View style={styles.onlineDot} />
                <AppText variant="subheadline" tone="soft">
                  {t.frameOnline}
                </AppText>
              </View>
            )}
          </View>
        </View>

        <SectionHeader text={t.facesOnTheWheel} />
        <Group>
          {contacts.map((member) => (
            <MemberRow
              key={member.userId}
              member={member}
              editable={editing && member.removable}
              actionLabel={fill(t.removeFromFrame, { name: member.name })}
              onAction={handlers.onRemoveContact}
            />
          ))}
          <AddRow label={t.addSomeone} onPress={handlers.onAddContact} />
        </Group>
        <Hint text={fill(t.facesHint, { name: frameName })} />

        <SectionHeader text={t.administrators} />
        <Group>
          {admins.map((member, index) => (
            <MemberRow
              key={member.userId}
              member={member}
              editable={editing && member.removable}
              actionLabel={member.you ? t.stepDown : fill(t.removeAdmin, { name: member.name })}
              onAction={handlers.onDemote}
              last={!editing && index === admins.length - 1}
            />
          ))}
          {editing && <AddRow label={t.addAdmin} onPress={handlers.onAddAdmin} />}
        </Group>
        <Hint text={t.adminsHint} />

        <Group>
          <GroupRow
            last
            onPress={handlers.onLanguage}
            accessibilityLabel={t.frameLanguage}
            trailing={
              <View style={styles.valueTrail}>
                <AppText tone="soft">{language ? FRAME_LANGUAGE_NAMES[language] : ""}</AppText>
                <Icon name="forward" color={color.inkFaint} size={CHEVRON_ICON} />
              </View>
            }
          >
            <AppText>{t.frameLanguage}</AppText>
          </GroupRow>
        </Group>
        <Hint text={t.frameLanguageHint} />
        <ErrorNote text={failure} />
      </ScrollView>
      <Stack.Screen options={largeTitle(t.theFrame)} />
      <Stack.Toolbar placement="right" tintColor={color.ink}>
        <Stack.Toolbar.Button variant={editing ? "done" : "plain"} onPress={handlers.onToggleEdit}>
          {editing ? t.done : t.edit}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>

      <Modal
        visible={languageSheet !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handlers.onLanguageClose}
      >
        {languageSheet !== null && (
          <LanguageSheet
            selected={language}
            pending={languageSheet.pending}
            failure={languageSheet.failure}
            onSelect={handlers.onLanguageSelect}
            onClose={handlers.onLanguageClose}
          />
        )}
      </Modal>

      <Modal
        visible={sheet !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handlers.onSheetCancel}
      >
        {sheet !== null && (
          <AddPersonSheet
            sheet={sheet}
            frameName={frameName}
            onQuery={handlers.onSheetQuery}
            onToggle={handlers.onSheetToggle}
            onName={handlers.onSheetName}
            onCancel={handlers.onSheetCancel}
            onConfirm={handlers.onSheetConfirm}
          />
        )}
      </Modal>
    </>
  );
}

function MemberRow({
  member,
  editable,
  actionLabel,
  onAction,
  last,
}: {
  member: FrameMember;
  editable: boolean;
  actionLabel: string;
  onAction: (member: FrameMember) => void;
  last?: boolean;
}) {
  const { color } = useTheme();
  return (
    <GroupRow
      last={last}
      leading={
        <>
          {editable && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              onPress={() => onAction(member)}
              hitSlop={space.md}
            >
              <Icon name="remove" color={color.danger} size={EDIT_ICON} />
            </Pressable>
          )}
          <Avatar name={member.name} look={{ kind: "person", tint: member.tint }} size={ROW_AVATAR} />
        </>
      }
    >
      <AppText>
        {member.name}
        {member.you && <AppText tone="soft">{t.youSuffix}</AppText>}
      </AppText>
    </GroupRow>
  );
}

function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  const { color } = useTheme();
  return (
    <GroupRow
      last
      onPress={onPress}
      accessibilityLabel={label}
      leading={
        <View style={styles.addDisc}>
          <Icon name="add" color={color.accent} size={ADD_ICON} />
        </View>
      }
    >
      <AppText tone="accent">{label}</AppText>
    </GroupRow>
  );
}

function AddPersonSheet({
  sheet,
  frameName,
  onQuery,
  onToggle,
  onName,
  onCancel,
  onConfirm,
}: {
  sheet: AddSheet;
  frameName: string;
  onQuery: (query: string) => void;
  onToggle: (userId: string) => void;
  onName: (name: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const chosen = sheet.people.find((person) => person.selected) ?? null;
  const contact = sheet.kind === "contact";
  const ready = chosen !== null && (!contact || sheet.name.trim().length > 0);
  return (
    <SheetAvoider style={[styles.sheet, { paddingBottom: insets.bottom }]}>
      <SheetHeader
        title={contact ? t.addSomeone : t.addAdmin}
        leading={<TextAction label={t.cancel} onPress={onCancel} />}
        trailing={<TextAction label={t.add} strong disabled={!ready || sheet.pending} onPress={onConfirm} />}
      />
      <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        {contact && chosen !== null && (
          <TextField
            label={t.nameOnTheFrame}
            value={sheet.name}
            onChangeText={onName}
            placeholder={chosen.name}
            returnKeyType="done"
          />
        )}
        <ErrorNote text={sheet.failure} />
        <PeoplePicker
          query={sheet.query}
          people={sheet.people}
          section={t.familyOnKazimo}
          hint={contact ? fill(t.addContactHint, { name: frameName }) : t.addAdminHint}
          emptyText={t.nobodyFound}
          onQuery={onQuery}
          onToggle={onToggle}
        />
      </ScrollView>
    </SheetAvoider>
  );
}

const useStyles = makeStyles(({ color }) => ({
  screen: {
    flex: 1,
    backgroundColor: color.ground,
  },
  content: {
    gap: space.md,
    paddingHorizontal: space.edge,
    paddingBottom: space.section,
  },
  frameCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xl,
    paddingVertical: space.xl,
    paddingHorizontal: space.edge,
    borderRadius: radius.group,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  frameCardLarge: {
    flexDirection: "column",
    alignItems: "flex-start",
  },
  frameText: {
    flex: 1,
    gap: 3,
  },
  frameName: {
    fontWeight: "700",
  },
  online: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  onlineDot: {
    width: ONLINE_DOT,
    height: ONLINE_DOT,
    borderRadius: ONLINE_DOT / 2,
    backgroundColor: color.accent,
  },
  valueTrail: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  addDisc: {
    width: ADD_DISC,
    height: ADD_DISC,
    borderRadius: ADD_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ACCENT_WASH,
  },
  sheet: {
    flex: 1,
    paddingTop: space.md,
    paddingHorizontal: space.edge,
    backgroundColor: color.ground,
  },
  sheetBody: {
    gap: space.lg,
    paddingTop: space.md,
    paddingBottom: space.section,
  },
}));
