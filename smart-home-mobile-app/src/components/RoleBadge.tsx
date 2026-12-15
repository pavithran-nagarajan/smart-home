import { BADGE_MEMBER, BADGE_OWNER, BADGE_YOU } from '../members/messages';
import Pill, { type PillTone } from './Pill';

export type Badge = 'owner' | 'member' | 'you';

interface Props {
  kind: Badge;
  testID?: string;
}

const TEXT: Record<Badge, string> = { owner: BADGE_OWNER, member: BADGE_MEMBER, you: BADGE_YOU };
const TONE: Record<Badge, PillTone> = { owner: 'primary', member: 'neutral', you: 'outline' };

/**
 * A small pill. It is not a focus stop for screen readers: the row it sits in reads the
 * role out as part of the person's name line.
 */
export default function RoleBadge({ kind, testID }: Props) {
  return <Pill text={TEXT[kind]} tone={TONE[kind]} testID={testID} />;
}
