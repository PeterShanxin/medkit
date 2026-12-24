import { createElement, useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Copy, useAnswer } from '../components';
import { useI18n } from '../language';
import { fontStyle, useTheme } from '../theme';
import { unfinished, type DateFieldProps } from './types';

/** iPhones and iPads show an empty field as a blank box. */
const blankWhenEmpty = () =>
  CSS.supports('-webkit-touch-callout', 'none') &&
  !CSS.supports('-moz-appearance', 'none');

export function DateField({
  label,
  value,
  onChange,
  kind = 'date',
}: DateFieldProps) {
  const t = useTheme();
  const { tr } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const shown = value.replace(' ', 'T');
  // The browser keeps a half-typed date, so the field sets its own text only for a new value.
  useEffect(() => {
    const element = input.current;
    if (element && value !== unfinished && element.value !== shown)
      element.value = shown;
  }, [shown, value]);
  const answer = useAnswer(onChange);
  const report = () => {
    const element = input.current!;
    // Out of range is half-typed too: 26 for the year is 0026.
    const next = !element.validity.valid
      ? unfinished
      : element.value.replace('T', ' ');
    if (next !== value) answer(next);
  };
  return (
    <View style={{ gap: 7 }}>
      <Copy size={13} weight="medium">
        {label}
      </Copy>
      <View style={{ justifyContent: 'center' }}>
        {createElement('input', {
          ref: input,
          type: kind,
          'aria-label': label,
          defaultValue: shown,
          // Without limits, a desktop browser accepts two or six digits for the year.
          ...{
            date: { min: '1900-01-01', max: '9999-12-31' },
            'datetime-local': {
              min: '1900-01-01T00:00',
              max: '9999-12-31T23:59',
            },
            time: {},
          }[kind],
          onChange: report,
          onBlur: report,
          style: {
            ...fontStyle('regular'),
            appearance: 'none',
            WebkitAppearance: 'none',
            colorScheme: t.isDark ? 'dark' : 'light',
            boxSizing: 'border-box',
            width: '100%',
            minWidth: 0,
            minHeight: 48,
            margin: 0,
            padding: 13,
            // A date with a time has to stay on one line.
            fontSize:
              16 *
              (kind === 'datetime-local' ? Math.min(t.scale, 1.35) : t.scale),
            textAlign: 'left',
            color: t.ink,
            backgroundColor: t.bg,
            borderWidth: 1,
            borderStyle: 'solid',
            borderColor: t.line,
            borderRadius: 10,
          },
        })}
        {!value && blankWhenEmpty() && (
          <View
            aria-hidden
            style={{ position: 'absolute', left: 14, pointerEvents: 'none' }}
          >
            <Copy muted size={16}>
              {tr('common.chooseDate')}
            </Copy>
          </View>
        )}
      </View>
    </View>
  );
}
