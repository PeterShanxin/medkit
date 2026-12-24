import {
  Platform,
  useColorScheme,
  useWindowDimensions,
  type TextStyle,
} from 'react-native';
import { useRecords } from './store';
import { useTextScale } from './text-scale';

const light = {
  bg: '#F7F8F4',
  surface: '#FFFFFF',
  ink: '#203B31',
  muted: '#5B6861',
  line: '#E2E7DE',
  accent: '#315D4A',
  onAccent: '#FFFFFF',
  soft: '#EAF0E4',
  highlight: '#DCE7CF',
  warning: '#865326',
  warningBg: '#FBF0DF',
  danger: '#9D413A',
  dangerBg: '#FAECE8',
  nav: '#EFF2EA',
};
const dark = {
  bg: '#141D19',
  surface: '#1D2922',
  ink: '#EEF2E7',
  muted: '#ACB9AF',
  line: '#35473C',
  accent: '#C6DDB3',
  onAccent: '#1B3023',
  soft: '#293C2E',
  highlight: '#354C36',
  warning: '#E8C18C',
  warningBg: '#3D3224',
  danger: '#F1B5A8',
  dangerBg: '#442B29',
  nav: '#18251D',
};

export function useTheme() {
  const { state } = useRecords();
  const system = useColorScheme();
  const preference = state?.preferences.theme ?? 'system';
  const isDark =
    preference === 'dark' || (preference === 'system' && system === 'dark');
  const { width } = useWindowDimensions();
  const scale = useTextScale();
  return {
    ...(isDark ? dark : light),
    isDark,
    wide: width >= 1000,
    compact: width < 600,
    width,
    /** How much larger than usual the person wants text. */
    scale,
  };
}

// i18n-exempt: font names
export const fonts = {
  regular: 'DM Sans',
  medium: 'DM Sans Medium',
  bold: 'DM Sans Bold',
  display: 'Fraunces',
};

// i18n-exempt: font names
const chineseFonts =
  '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC", sans-serif';
const weights = {
  regular: '400',
  medium: '500',
  bold: '700',
  display: '500',
} as const;

/**
 * The app's fonts have no Chinese glyphs. Native systems pick one themselves; the Web
 * needs a list, and a weight so that the Chinese font is bold too. The document sets
 * font-synthesis to none, so the bundled fonts are not thickened a second time.
 */
export function fontStyle(weight: keyof typeof fonts): TextStyle {
  return Platform.OS === 'web'
    ? {
        fontFamily: `"${fonts[weight]}", ${chineseFonts}`,
        fontWeight: weights[weight],
      }
    : { fontFamily: fonts[weight] };
}

/** A canvas has no font-synthesis, so a line with Chinese uses the Chinese font alone. */
export function canvasFont(
  size: number,
  weight: keyof typeof fonts,
  text: string,
): string {
  return /\p{Script=Han}/u.test(text)
    ? `${weights[weight]} ${size}px ${chineseFonts}`
    : `${size}px "${fonts[weight]}", sans-serif`;
}
