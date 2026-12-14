import { type ComponentRef, type ReactNode, useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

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
  const titleRef = useRef<ComponentRef<typeof Text>>(null);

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
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <Text ref={titleRef} style={styles.title} accessibilityRole="header" accessible>
              {title}
            </Text>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#B6BEC9',
    marginTop: 10,
  },
  content: { padding: 24, paddingBottom: 32 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
});
