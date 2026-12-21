import { Stack } from "expo-router";
import { ScrollView } from "react-native";
import { fill } from "../format";
import { haptic } from "../haptics";
import { plainTitle } from "../header";
import { appStrings } from "../i18n";
import { makeStyles, space, useTheme } from "../theme";
import { ErrorNote, SheetAvoider, TextField } from "../ui";
import { PeoplePicker, type PickablePerson } from "./people-picker";

const t = appStrings();

const GROUP_THRESHOLD = 2;

export const isGroupSelection = (count: number): boolean => count >= GROUP_THRESHOLD;

export function NewConversationView({
  query,
  people,
  groupName,
  pending,
  failure,
  onQuery,
  onToggle,
  onGroupName,
  onCancel,
  onCreate,
}: {
  query: string;
  people: readonly PickablePerson[];
  groupName: string;
  pending: boolean;
  failure: string | null;
  onQuery: (query: string) => void;
  onToggle: (userId: string) => void;
  onGroupName: (name: string) => void;
  onCancel: () => void;
  onCreate: () => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const selected = people.filter((person) => person.selected).length;
  const group = isGroupSelection(selected);
  return (
    <SheetAvoider style={styles.sheet}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        {group && (
          <TextField
            label={t.groupName}
            value={groupName}
            onChangeText={onGroupName}
            placeholder={t.groupNamePlaceholder}
            returnKeyType="done"
          />
        )}
        <ErrorNote text={failure} />
        <PeoplePicker
          query={query}
          people={people}
          section={selected > 0 ? fill(t.familySelected, { count: selected }) : t.familyOnKazimo}
          hint={t.familyHint}
          emptyText={t.nobodyFound}
          onQuery={onQuery}
          onToggle={onToggle}
        />
      </ScrollView>
      <Stack.Screen options={plainTitle(group ? t.newGroup : t.newConversation)} />
      <Stack.Toolbar placement="left" tintColor={color.ink}>
        <Stack.Toolbar.Button onPress={onCancel}>{t.cancel}</Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right" tintColor={color.ink}>
        <Stack.Toolbar.Button
          variant="done"
          disabled={selected === 0 || pending}
          onPress={() => {
            haptic.tap();
            onCreate();
          }}
        >
          {group ? t.create : t.start}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </SheetAvoider>
  );
}

const useStyles = makeStyles(({ color }) => ({
  sheet: {
    flex: 1,
    backgroundColor: color.ground,
  },
  body: {
    gap: space.lg,
    paddingHorizontal: space.edge,
    paddingTop: space.md,
    paddingBottom: space.section,
  },
}));
