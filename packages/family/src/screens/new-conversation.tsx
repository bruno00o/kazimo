import { ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fill } from "../format";
import { appStrings } from "../i18n";
import { makeStyles, space } from "../theme";
import { ErrorNote, SheetAvoider, SheetHeader, TextAction, TextField } from "../ui";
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
  const insets = useSafeAreaInsets();
  const selected = people.filter((person) => person.selected).length;
  const group = isGroupSelection(selected);
  return (
    <SheetAvoider style={[styles.sheet, { paddingBottom: insets.bottom }]}>
      <SheetHeader
        title={group ? t.newGroup : t.newConversation}
        leading={<TextAction label={t.cancel} onPress={onCancel} />}
        trailing={
          <TextAction
            label={group ? t.create : t.start}
            strong
            disabled={selected === 0 || pending}
            onPress={onCreate}
          />
        }
      />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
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
    </SheetAvoider>
  );
}

const useStyles = makeStyles(({ color }) => ({
  sheet: {
    flex: 1,
    paddingTop: space.md,
    paddingHorizontal: space.edge,
    backgroundColor: color.ground,
  },
  body: {
    gap: space.lg,
    paddingTop: space.md,
    paddingBottom: space.section,
  },
}));
