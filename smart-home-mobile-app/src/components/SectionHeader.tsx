import { makeStyles } from '../theme/makeStyles';
import AppText from './AppText';

export default function SectionHeader({ title }: { title: string }) {
  const styles = useStyles();
  return (
    <AppText variant="cardTitle" accessibilityRole="header" style={styles.header}>
      {title}
    </AppText>
  );
}

const useStyles = makeStyles((t) => ({
  header: { marginTop: t.space.lg, marginBottom: t.space.sm },
}));
