import { Children, Fragment, type ReactNode } from 'react';
import type { AccessibilityRole } from 'react-native';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import Card from './Card';
import Divider from './Divider';

interface Props {
  children: ReactNode;
  accessibilityRole?: AccessibilityRole;
  accessibilityLabel?: string;
  testID?: string;
  /** Where the dividers start. Defaults to after the icon tile of a ListRow. */
  dividerInset?: number;
}

/** A card of rows separated by hairlines that start after the icon tile. */
export default function ListGroup({
  children,
  accessibilityRole,
  accessibilityLabel,
  testID,
  dividerInset,
}: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const rows = Children.toArray(children);
  return (
    <Card
      padded={false}
      style={styles.group}
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
    >
      {rows.map((row, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <Divider inset={dividerInset ?? theme.size.iconTile + theme.space.md * 2} />
          ) : null}
          {row}
        </Fragment>
      ))}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  group: { overflow: 'hidden' },
}));
