import { type ReactNode, useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';
import AppText, { type AppTextRef } from './AppText';

interface Props {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** While busy, Back and the backdrop do not close the sheet. */
  busy?: boolean;
  children: ReactNode;
}

/** A small bottom sheet on the core Modal (no extra dependency). */
export default function BottomSheet({ visible, title, onClose, busy = false, children }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const titleRef = useRef<AppTextRef>(null);

  useEffect(() => {
    if (!visible) return;
    // Move the screen reader to the title once the sheet is on screen.
    const timer = setTimeout(() => {
      const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 300);
    return () => clearTimeout(timer);
  }, [visible]);

  const requestClose = () => {
    if (!busy) onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={requestClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <Pressable
          testID="sheet-backdrop"
          style={styles.backdrop}
          onPress={requestClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          accessible={!busy}
        />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.handle} />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.content,
              { paddingBottom: theme.space.lg + insets.bottom },
            ]}
          >
            <AppText
              ref={titleRef}
              variant="title"
              style={styles.title}
              accessibilityRole="header"
              accessible
            >
              {title}
            </AppText>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((t) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: t.colors.scrim },
  sheet: {
    backgroundColor: t.colors.surface,
    borderTopLeftRadius: t.radius.sheet,
    borderTopRightRadius: t.radius.sheet,
    boxShadow: t.elevation.sheet,
    maxHeight: '90%',
  },
  handle: {
    alignSelf: 'center',
    width: t.size.sheetHandleWidth,
    height: t.size.sheetHandleHeight,
    borderRadius: t.radius.pill,
    backgroundColor: t.colors.outlineStrong,
    marginTop: t.space.sm,
  },
  content: { padding: t.space.lg },
  title: { marginBottom: t.space.sm },
}));
