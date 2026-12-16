import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { SOON, comingSoonLabel } from '../ui/messages';
import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';
import Icon, { type IconName } from './Icon';
import IconTile, { type IconTileProps } from './IconTile';
import Pill from './Pill';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconTone?: IconTileProps['tone'];
  filledIcon?: boolean;
  trailing?: 'chevron' | 'soon' | ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** `radio` for single-choice lists (the theme options). Pressable rows are `button` by default. */
  accessibilityRole?: 'button' | 'radio';
  checked?: boolean;
  busy?: boolean;
  /** A 56 dp row instead of 72 (single-line rows). */
  compact?: boolean;
  testID?: string;
  disabled?: boolean;
}

/**
 * One row of a ListGroup. With `onPress` it is a button (or radio); without it, a static
 * accessible group that reads "{title}, {subtitle}[, coming soon]".
 */
export default function ListRow({
  title,
  subtitle,
  icon,
  iconTone = 'neutral',
  filledIcon,
  trailing,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = 'button',
  checked,
  busy,
  compact = false,
  testID,
  disabled = false,
}: ListRowProps) {
  const styles = useStyles();

  const content = (
    <>
      {icon ? <IconTile icon={icon} tone={iconTone} filled={filledIcon} /> : null}
      <View style={styles.text}>
        <AppText variant="bodyStrong">{title}</AppText>
        {subtitle ? (
          <AppText variant="label" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {trailing ? (
        <View style={styles.trailing} testID={testID ? `${testID}-trailing` : undefined}>
          {trailing === 'chevron' ? (
            <Icon name="chevron_right" color="textSecondary" />
          ) : trailing === 'soon' ? (
            <Pill text={SOON} tone="soon" />
          ) : (
            trailing
          )}
        </View>
      ) : null}
    </>
  );

  const base = compact ? [styles.row, styles.compact] : [styles.row];

  if (!onPress) {
    const label =
      accessibilityLabel ??
      (trailing === 'soon' && subtitle
        ? comingSoonLabel(title, subtitle)
        : subtitle
          ? `${title}, ${subtitle}`
          : title);
    return (
      <View testID={testID} accessible accessibilityLabel={label} style={base}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      accessibilityHint={accessibilityHint}
      accessibilityState={
        accessibilityRole === 'radio'
          ? { checked: checked === true, disabled, busy }
          : { disabled, busy }
      }
      style={({ pressed }) => [...base, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {content}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    alignSelf: 'stretch',
    minHeight: t.size.listRowMin,
    paddingHorizontal: t.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.md,
  },
  compact: { minHeight: t.size.row },
  text: { flex: 1 },
  trailing: { alignSelf: 'center', justifyContent: 'center', alignItems: 'flex-end' },
  pressed: { backgroundColor: t.colors.surfaceRaised },
  disabled: { opacity: t.opacity.disabled },
}));
