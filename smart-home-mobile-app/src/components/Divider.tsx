import { View } from 'react-native';

import { makeStyles } from '../theme/makeStyles';

/** A hairline in `outline`. `inset` (a token) indents the start of the line. */
export default function Divider({ inset = 0 }: { inset?: number }) {
  const styles = useStyles();
  return <View accessible={false} style={[styles.line, { marginStart: inset }]} />;
}

const useStyles = makeStyles((t) => ({
  line: { height: t.border.hairline, backgroundColor: t.colors.outline },
}));
