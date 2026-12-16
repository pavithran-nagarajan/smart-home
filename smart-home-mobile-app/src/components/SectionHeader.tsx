import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';

/** `flush` drops the outer margins, for a header placed in a row with a button that owns them. */
export default function SectionHeader({ title, flush }: { title: string; flush?: boolean }) {
  const styles = useStyles();
  return (
    <AppText
      variant="cardTitle"
      accessibilityRole="header"
      style={flush ? undefined : styles.header}
    >
      {title}
    </AppText>
  );
}

const useStyles = makeStyles((t) => ({
  header: { marginTop: t.space.lg, marginBottom: t.space.sm },
}));
