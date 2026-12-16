import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { INTER_FAMILIES, ICON_FAMILY, ICON_FAMILY_FILLED } from '../../src/theme/tokens';
import type { Theme } from '../../src/theme/theme';

// Checks that run on every rendered screen state (design 003, 6.2).

type Node = TestInstance;
type Style = Record<string, unknown>;

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'tab',
  'radio',
  'switch',
  'checkbox',
  'adjustable',
  'togglebutton',
  'menuitem',
]);

function children(node: Node): Node[] {
  return (node.children as (Node | string)[]).filter((c): c is Node => typeof c !== 'string');
}

/** Every host node under (and including) `root`. */
export function hostNodes(root: Node): Node[] {
  const result: Node[] = [];
  const visit = (node: Node) => {
    if (typeof node.type === 'string') result.push(node);
    children(node).forEach(visit);
  };
  visit(root);
  return result;
}

const flat = (node: Node): Style =>
  (StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ?? {}) as Style;

const roleOf = (node: Node): string | undefined => node.props.accessibilityRole ?? node.props.role;

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);

function isFillingBackdrop(style: Style): boolean {
  return (
    style.position === 'absolute' &&
    style.top === 0 &&
    style.left === 0 &&
    style.right === 0 &&
    style.bottom === 0
  );
}

/** A host node the user can press, with or without an accessibility role. */
const isPressable = (node: Node): boolean =>
  'onClick' in node.props || typeof node.props.onPress === 'function';

function describe(node: Node): string {
  const label = node.props.accessibilityLabel ?? node.props.testID ?? '';
  return `${String(node.type)}[${roleOf(node) ?? 'no role'}] ${label}`;
}

function meetsTouchTarget(style: Style): boolean {
  const height = Math.max(num(style.minHeight), num(style.height));
  const width = Math.max(num(style.minWidth), num(style.width));
  const grows = num(style.flex) >= 1 || num(style.flexGrow) >= 1;
  return (
    height >= 48 &&
    (width >= 48 || grows || style.alignSelf === 'stretch' || isFillingBackdrop(style))
  );
}

/** Every control is at least 48 x 48 (or stretches to be). Throws with the offenders listed. */
export function assertTouchTargets(root: Node): void {
  const failures: string[] = [];
  for (const node of hostNodes(root)) {
    const role = roleOf(node);
    const isInput = node.type === 'TextInput';
    const isSwitch = role === 'switch' && typeof node.props.onTintColor !== 'undefined';
    const isControl =
      isInput || (role !== undefined && INTERACTIVE_ROLES.has(role)) || isPressable(node);
    if (!isControl) continue;
    // A core Switch is checked through its parent: the Toggle wrapper holds the 48 x 48 box.
    const target = isSwitch && node.parent ? node.parent : node;
    const style = flat(target);
    if (isFillingBackdrop(style)) continue;
    if (!meetsTouchTarget(style)) failures.push(describe(node));
  }
  if (failures.length > 0) {
    throw new Error(`Touch targets smaller than 48 x 48:\n${failures.join('\n')}`);
  }
}

/** The filled primary or danger buttons under `root`, not counting those inside a Modal. */
function filledButtons(root: Node, theme: Theme): { outside: Node[]; modals: Node[][] } {
  const fills = new Set([theme.colors.primaryFill, theme.colors.alertFill]);
  const outside: Node[] = [];
  const modals: Node[][] = [];
  const visit = (node: Node, bucket: Node[]) => {
    if (node.type === 'Modal') {
      if (node.props.visible === false) return;
      const inner: Node[] = [];
      modals.push(inner);
      children(node).forEach((child) => visit(child, inner));
      return;
    }
    if (
      typeof node.type === 'string' &&
      (roleOf(node) === 'button' || isPressable(node)) &&
      fills.has(flat(node).backgroundColor as string)
    ) {
      bucket.push(node);
    }
    children(node).forEach((child) => visit(child, bucket));
  };
  visit(root, outside);
  return { outside, modals };
}

/** At most one filled primary or danger button per surface (the screen, and each open modal). */
export function assertAtMostOnePrimary(root: Node, theme: Theme): void {
  const { outside, modals } = filledButtons(root, theme);
  if (outside.length > 1) {
    throw new Error(
      `More than one filled button on the screen:\n${outside.map(describe).join('\n')}`,
    );
  }
  for (const inner of modals) {
    if (inner.length > 1) {
      throw new Error(`More than one filled button in a modal:\n${inner.map(describe).join('\n')}`);
    }
  }
}

/** Every text and text input is drawn in an Inter face or an icon face. */
export function assertInterOnly(root: Node): void {
  const allowed = new Set<string>([...INTER_FAMILIES, ICON_FAMILY, ICON_FAMILY_FILLED]);
  const failures: string[] = [];
  for (const node of hostNodes(root)) {
    if (node.type !== 'Text' && node.type !== 'TextInput') continue;
    const family = flat(node).fontFamily;
    if (typeof family !== 'string' || !allowed.has(family)) {
      failures.push(`${String(family)}: ${describe(node)}`);
    }
  }
  if (failures.length > 0) throw new Error(`Text outside Inter:\n${failures.join('\n')}`);
}
