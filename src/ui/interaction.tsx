import { forwardRef, useState, type ComponentRef } from 'react';
import {
  Platform,
  Pressable as NativePressable,
  type PressableProps,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

type Props = Omit<PressableProps, 'style'> & {
  style?:
    | StyleProp<ViewStyle>
    | ((
        state: PressableStateCallbackType & { hovered: boolean },
      ) => StyleProp<ViewStyle>);
};

// i18n-exempt: a media query
const hoverQuery = '(hover: hover)';
/** A touch would leave the hover color on, which looks like a selected entry. */
const canHover = () => Platform.OS !== 'web' || matchMedia(hoverQuery).matches;

/** React Native for Web leaves out accessibilityState, and Space for a checkbox. */
function webProps({
  accessibilityRole: role,
  accessibilityState: state,
  onPress,
}: Props) {
  if (Platform.OS !== 'web') return {};
  return {
    'aria-checked': state?.checked,
    'aria-expanded': state?.expanded,
    ...(role === 'link'
      ? { 'aria-current': state?.selected ? 'page' : undefined }
      : { 'aria-pressed': state?.selected }),
    ...(role === 'checkbox' && {
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== ' ') return;
        event.preventDefault();
        onPress?.(event as never);
      },
    }),
  };
}

export const Pressable = forwardRef<
  ComponentRef<typeof NativePressable>,
  Props
>(function Pressable({ style, onHoverIn, onHoverOut, ...props }, ref) {
  const [hovered, setHovered] = useState(false);
  return (
    <NativePressable
      {...webProps(props)}
      {...props}
      ref={ref}
      onHoverIn={(event) => {
        setHovered(canHover());
        onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        setHovered(false);
        onHoverOut?.(event);
      }}
      style={(state) =>
        typeof style === 'function' ? style({ ...state, hovered }) : style
      }
    />
  );
});
