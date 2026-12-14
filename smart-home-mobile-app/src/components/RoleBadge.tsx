import { StyleSheet, Text, View } from 'react-native';

import { BADGE_MEMBER, BADGE_OWNER, BADGE_YOU } from '../members/messages';

export type Badge = 'owner' | 'member' | 'you';

interface Props {
  kind: Badge;
  testID?: string;
}

const TEXT: Record<Badge, string> = { owner: BADGE_OWNER, member: BADGE_MEMBER, you: BADGE_YOU };

/**
 * A small pill. It is not a focus stop for screen readers: the row it sits in reads the
 * role out as part of the person's name line.
 */
export default function RoleBadge({ kind, testID }: Props) {
  return (
    <View testID={testID} style={[styles.pill, styles[kind]]}>
      <Text style={[styles.text, styles[`${kind}Text`]]}>{TEXT[kind]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  text: { fontSize: 12, fontWeight: '700' },
  owner: { backgroundColor: '#E6EEFB' },
  ownerText: { color: '#1A5FD0' },
  member: { backgroundColor: '#E3E7ED' },
  memberText: { color: '#5F6B7A' },
  you: { backgroundColor: '#FFF1D6' },
  youText: { color: '#8A5A00' },
});
