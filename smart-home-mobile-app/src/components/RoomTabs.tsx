import { Pressable, ScrollView } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';

export interface RoomTabsProps {
  rooms: { id: string; label: string }[];
  selectedId: string;
  onSelect: (id: string) => void;
}

/** A horizontal row of room choices. Like SceneChip, without an icon. */
export default function RoomTabs({ rooms, selectedId, onSelect }: RoomTabsProps) {
  const styles = useStyles();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      contentContainerStyle={styles.row}
    >
      {rooms.map((room) => {
        const selected = room.id === selectedId;
        return (
          <Pressable
            key={room.id}
            onPress={() => onSelect(room.id)}
            accessibilityRole="tab"
            accessibilityLabel={room.label}
            accessibilityState={{ selected }}
            style={[styles.tab, selected ? styles.selected : styles.unselected]}
          >
            <AppText
              variant={selected ? 'bodyStrong' : 'body'}
              color={selected ? 'primaryText' : 'textPrimary'}
            >
              {room.label}
            </AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  row: { gap: t.space.sm },
  tab: {
    minHeight: t.size.touch,
    minWidth: t.size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.space.md,
    borderRadius: t.radius.pill,
  },
  selected: { backgroundColor: t.colors.primaryContainer },
  unselected: {
    backgroundColor: t.colors.surface,
    borderWidth: t.border.hairline,
    borderColor: t.colors.outline,
  },
}));
