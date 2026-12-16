import { useHeaderHeight } from '@react-navigation/elements';
import {
  createContext,
  type ComponentRef,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type StyleProp,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { makeStyles } from '../theme/makeStyles';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Space kept below the focused input when it is scrolled above the keyboard.
 * Covers the field's border and its hint/error line, plus a little breathing room.
 */
export const FOCUSED_FIELD_GAP = 40;

type EnsureVisible = () => void;

const FocusedFieldContext = createContext<EnsureVisible | null>(null);

/** Called by TextField on focus so the form can scroll the field into view. */
export function useEnsureFocusedFieldVisible(): EnsureVisible | null {
  return useContext(FocusedFieldContext);
}

interface Props {
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Scrollable form that stays usable with the keyboard open.
 *
 * - Android 15+ is edge-to-edge, so the window no longer resizes for the keyboard:
 *   KeyboardAvoidingView pads by the keyboard height on both platforms. The keyboard
 *   position is in screen coordinates while this view starts below the stack header,
 *   so the header height is the vertical offset.
 * - Android only scrolls a focused input until its text box touches the keyboard.
 *   When a field gains focus, or the visible area shrinks because the keyboard opened,
 *   the focused input is scrolled up so FOCUSED_FIELD_GAP stays clear below it.
 */
export default function FormScrollView({ children, contentContainerStyle, testID }: Props) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const contentRef = useRef<ComponentRef<typeof View>>(null);
  const scrollY = useRef(0);
  const viewportHeight = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollFocusedIntoView = useCallback(() => {
    const input = TextInput.State.currentlyFocusedInput();
    const content = contentRef.current;
    const scroll = scrollRef.current;
    if (!input || !content || !scroll || viewportHeight.current <= 0) {
      return;
    }
    try {
      input.measureLayout(
        content,
        (_x, y, _width, height) => {
          const visibleTop = scrollY.current;
          const visibleBottom = visibleTop + viewportHeight.current;
          const needBottom = y + height + FOCUSED_FIELD_GAP;
          if (needBottom > visibleBottom) {
            scroll.scrollTo({ y: needBottom - viewportHeight.current, animated: true });
          } else if (y < visibleTop) {
            scroll.scrollTo({ y: Math.max(y - FOCUSED_FIELD_GAP, 0), animated: true });
          }
        },
        () => {},
      );
    } catch {
      // The focused input is not inside this form (or not mounted yet): nothing to do.
    }
  }, []);

  // Wait a moment so native focus scrolling and the keyboard padding have been applied.
  const ensureVisible = useCallback(() => {
    if (pending.current) {
      clearTimeout(pending.current);
    }
    pending.current = setTimeout(() => {
      pending.current = null;
      scrollFocusedIntoView();
    }, 100);
  }, [scrollFocusedIntoView]);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', ensureVisible);
    return () => {
      sub.remove();
      if (pending.current) {
        clearTimeout(pending.current);
      }
    };
  }, [ensureVisible]);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = event.nativeEvent.layout.height;
      const shrank = viewportHeight.current > 0 && height < viewportHeight.current;
      viewportHeight.current = height;
      if (shrank) {
        ensureVisible();
      }
    },
    [ensureVisible],
  );

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = event.nativeEvent.contentOffset.y;
  }, []);

  const context = useMemo(() => ensureVisible, [ensureVisible]);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <ScrollView
        testID={testID}
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        onLayout={onLayout}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={[styles.grow, { paddingBottom: insets.bottom + theme.space.lg }]}
      >
        <View ref={contentRef} style={[styles.grow, contentContainerStyle]} collapsable={false}>
          <FocusedFieldContext.Provider value={context}>{children}</FocusedFieldContext.Provider>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((t) => ({
  flex: { flex: 1, backgroundColor: t.colors.background },
  grow: { flexGrow: 1 },
}));
