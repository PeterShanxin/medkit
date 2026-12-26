import { Pressable } from './interaction';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Check, ChevronDown, X, type LucideIcon } from 'lucide-react-native';
import { fontStyle, useTheme } from './theme';
import { formErrorMessage, type Message } from '../i18n';
import { useI18n } from './language';
import { hasConnection } from '../storage/connection';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useVisibleArea } from './visible-area';
import { useRecords, uuid } from './store';
import type { RecordEdit } from '../application/service';

/** Tells a form that an answer changed, so that an old error does not stay. */
const Answered = createContext(() => {});
export function useAnswer<T>(onChange: (value: T) => void) {
  const answered = useContext(Answered);
  return (value: T) => {
    answered();
    onChange(value);
  };
}

export function Copy({
  children,
  size = 15,
  muted = false,
  weight = 'regular',
  style,
  selectable,
  heading,
  largest = Infinity,
}: React.PropsWithChildren<{
  size?: number;
  muted?: boolean;
  weight?: 'regular' | 'medium' | 'bold' | 'display';
  style?: TextStyle;
  selectable?: boolean;
  /** 2 is a part of a page or a dialog. */
  heading?: boolean | 2;
  /** The largest text scale, for text without room to grow. */
  largest?: number;
}>) {
  const t = useTheme();
  // Large text is easy to read already. It grows less, so that words still fit a phone.
  const growth = (t.scale - 1) * (size < 24 ? 1 : 0.4);
  const scale = Math.min(1 + growth, largest);
  return (
    <Text
      accessibilityRole={heading ? 'header' : undefined}
      aria-level={heading === 2 ? 2 : undefined}
      selectable={selectable}
      style={{
        ...fontStyle(weight),
        color: muted ? t.muted : t.ink,
        ...style,
        fontSize: size * scale,
        lineHeight: (style?.lineHeight ?? size * 1.45) * scale,
      }}
    >
      {children}
    </Text>
  );
}

export function Button({
  label,
  onPress,
  icon: Icon,
  kind = 'primary',
  disabled,
  small,
  testID,
}: {
  label: string;
  onPress(): void;
  icon?: LucideIcon;
  kind?: 'primary' | 'secondary' | 'quiet' | 'danger';
  disabled?: boolean;
  small?: boolean;
  testID?: string;
}) {
  const t = useTheme();
  const color =
    kind === 'primary' ? t.onAccent : kind === 'danger' ? t.danger : t.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={({ pressed, hovered }) => ({
        minHeight: 44,
        paddingHorizontal: small ? 13 : 20,
        paddingVertical: 10,
        borderRadius: 12,
        flexDirection: 'row',
        gap: 8,
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'flex-start',
        maxWidth: '100%',
        backgroundColor:
          kind === 'primary'
            ? t.accent
            : kind === 'danger'
              ? t.dangerBg
              : kind === 'secondary' || hovered
                ? t.soft
                : 'transparent',
        opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
      })}
    >
      {Icon && <Icon size={17} color={color} strokeWidth={1.8} />}
      <Copy weight="medium" size={14} style={{ color, flexShrink: 1 }}>
        {label}
      </Copy>
    </Pressable>
  );
}

export function SectionTitle({
  title,
  children,
}: React.PropsWithChildren<{ title: string }>) {
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 18,
      }}
    >
      <Copy heading={2} size={20} weight="medium">
        {title}
      </Copy>
      {children}
    </View>
  );
}

export function Panel({
  children,
  style,
}: React.PropsWithChildren<{ style?: ViewStyle }>) {
  const t = useTheme();
  return (
    <View
      style={{
        backgroundColor: t.surface,
        borderRadius: 22,
        padding: t.compact ? 20 : 26,
        ...style,
      }}
    >
      {children}
    </View>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
  keyboard = 'default',
  hint,
  testID,
  secure = false,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  multiline?: boolean;
  keyboard?: 'default' | 'decimal-pad';
  hint?: string;
  testID?: string;
  secure?: boolean;
}) {
  const t = useTheme();
  const answer = useAnswer(onChange);
  return (
    <View style={{ gap: 7 }}>
      <Copy size={13} weight="medium">
        {label}
      </Copy>
      <TextInput
        accessibilityLabel={label}
        testID={testID}
        value={value}
        onChangeText={answer}
        placeholder={placeholder}
        placeholderTextColor={t.muted}
        multiline={multiline}
        keyboardType={keyboard}
        autoCapitalize="none"
        secureTextEntry={secure}
        autoCorrect={!secure}
        style={{
          ...fontStyle('regular'),
          fontSize: 16 * t.scale,
          color: t.ink,
          borderWidth: 1,
          borderColor: t.line,
          backgroundColor: t.bg,
          borderRadius: 10,
          padding: 13,
          minHeight: multiline ? 88 : 48,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
      {hint && (
        <Copy size={12} muted>
          {hint}
        </Copy>
      )}
    </View>
  );
}

export function Choice({
  label,
  value,
  options,
  onChange,
  startOpen = false,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange(value: string): void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const trigger = useRef<React.ComponentRef<typeof Pressable>>(null);
  const answer = useAnswer(onChange);
  const t = useTheme();
  const { tr } = useI18n();
  const chosen =
    options.find((option) => option.value === value)?.label ??
    tr('common.choose');
  return (
    <View style={{ gap: 7 }}>
      <Copy size={13} weight="medium">
        {label}
      </Copy>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={tr('common.labelValue', { label, value: chosen })}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{
          minHeight: 48,
          borderWidth: 1,
          borderColor: t.line,
          backgroundColor: t.bg,
          borderRadius: 10,
          padding: 13,
          flexDirection: 'row',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <Copy style={{ flex: 1 }}>{chosen}</Copy>
        <ChevronDown size={18} color={t.muted} />
      </Pressable>
      {open && (
        <View
          style={{
            borderWidth: 1,
            borderColor: t.line,
            borderRadius: 10,
            backgroundColor: t.surface,
            overflow: 'hidden',
          }}
        >
          {options.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityLabel={option.label}
              onPress={() => {
                answer(option.value);
                setOpen(false);
                // The option disappears, and a keyboard would start again at the top.
                trigger.current?.focus();
              }}
              style={({ hovered }) => ({
                padding: 13,
                minHeight: 44,
                backgroundColor:
                  hovered || option.value === value ? t.soft : t.surface,
                flexDirection: 'row',
                justifyContent: 'space-between',
                gap: 12,
              })}
            >
              <Copy style={{ flex: 1 }}>{option.label}</Copy>
              {option.value === value && <Check size={16} color={t.accent} />}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export function Toggle({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: boolean;
  onChange(value: boolean): void;
  hint?: string;
}) {
  const t = useTheme();
  const answer = useAnswer(onChange);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => answer(!value)}
      style={{
        flexDirection: 'row',
        gap: 12,
        minHeight: 44,
        alignItems: 'center',
      }}
    >
      <View
        style={{
          width: 23,
          height: 23,
          borderWidth: 1,
          borderColor: value ? t.accent : t.muted,
          backgroundColor: value ? t.accent : 'transparent',
          borderRadius: 6,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {value && <Check size={16} color={t.onAccent} />}
      </View>
      <View style={{ flex: 1 }}>
        <Copy size={14}>{label}</Copy>
        {hint && (
          <Copy size={12} muted>
            {hint}
          </Copy>
        )}
      </View>
    </Pressable>
  );
}

export function Notice({
  children,
  danger = false,
  success = false,
  action,
}: React.PropsWithChildren<{
  danger?: boolean;
  success?: boolean;
  /** Shown on the notice's right, wrapping below the text on narrow screens. */
  action?: React.ReactNode;
}>) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: danger
          ? t.dangerBg
          : success
            ? t.highlight
            : t.warningBg,
        padding: 14,
        borderRadius: 12,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <Copy
        size={13}
        style={{
          color: danger ? t.danger : success ? t.ink : t.warning,
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 220,
        }}
      >
        {children}
      </Copy>
      {action}
    </View>
  );
}

export function Empty({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        paddingVertical: 44,
        paddingHorizontal: 12,
        gap: 12,
        borderTopWidth: 1,
        borderColor: t.line,
      }}
    >
      <Copy size={28} weight="display">
        {title}
      </Copy>
      <Copy muted style={{ maxWidth: 430 }}>
        {detail}
      </Copy>
      {action && <View style={{ marginTop: 6 }}>{action}</View>}
    </View>
  );
}

export function FormDialog({
  title,
  children,
  onClose,
  onSubmit,
  submitLabel,
  destructive = false,
  onBack,
}: React.PropsWithChildren<{
  title: string;
  onClose(): void;
  /**
   * A form with several steps stays open when a step answers `next`. `retry` sends the same
   * answers again, after nobody knew whether they were saved.
   */
  onSubmit(edit: RecordEdit, retry: boolean): Promise<void | 'next'>;
  submitLabel?: string;
  destructive?: boolean;
  /** Goes to the step before this one, instead of closing the form. */
  onBack?(): void;
}>) {
  const t = useTheme();
  const { tr, say } = useI18n();
  const { busy, beginEdit } = useRecords();
  const [edit] = useState(() => beginEdit(uuid()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const area = useVisibleArea();
  const window = useWindowDimensions();
  const content = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const fields = useRef<React.ComponentRef<typeof View>>(null);
  // On a low screen or above a keyboard, the fields need the room more than the title does.
  const tight =
    (area?.height ?? window.height) < 480 * Math.min(Math.max(t.scale, 1), 1.4);
  const full = tight || !!area;
  // The last attempt, while nobody knows whether it was saved. Only the same one is safe to
  // send again, so the answers stay as they are.
  const [unknown, setUnknown] = useState<typeof onSubmit | null>(null);
  const clearError = useCallback(() => setError(null), []);
  const locked = saving || !!unknown;
  useEffect(() => {
    if (Platform.OS === 'web')
      (fields.current as unknown as HTMLElement).inert = locked;
  }, [locked]);
  // Another step starts at its top, without the error of the last one.
  const step = !!onBack;
  const [shownStep, setShownStep] = useState(step);
  useEffect(() => {
    // The next button takes the place of the last one. A double tap must not press both.
    const timer = setTimeout(() => setShownStep(step), 500);
    return () => clearTimeout(timer);
  }, [step]);
  useEffect(() => {
    content.current?.scrollTo({ y: 0, animated: false });
    setError(null);
  }, [step]);
  // Without room for a second fixed part, the error is the first thing in the form.
  useEffect(() => {
    if (error && tight) content.current?.scrollTo({ y: 0, animated: false });
  }, [error, tight]);
  const submit = async () => {
    if (saving || busy || shownStep !== step) return;
    setSaving(true);
    setError(null);
    const attempt = unknown ?? onSubmit;
    try {
      if ((await attempt(edit, !!unknown)) !== 'next') onClose();
    } catch (cause) {
      const problem = formErrorMessage(cause, 'error.notSaved');
      setUnknown(() =>
        'key' in problem && problem.key === 'error.saveUnknown'
          ? attempt
          : null,
      );
      setError(problem);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      visible
      transparent
      aria-label={title}
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={() => {
        if (!saving) onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{
          ...(area
            ? {
                position: 'absolute',
                left: 0,
                right: 0,
                top: area.top,
                height: area.height,
              }
            : { flex: 1 }),
          backgroundColor: '#0C1B2666',
          alignItems: 'center',
          justifyContent: t.compact ? 'flex-end' : 'center',
          padding: t.compact || full ? 0 : 28,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: t.surface,
            borderRadius: full ? 0 : t.compact ? 22 : 24,
            width: '100%',
            maxWidth: 580,
            maxHeight: full ? '100%' : t.compact ? '94%' : '92%',
            overflow: 'hidden',
            paddingTop: tight ? 6 : 22,
          }}
        >
          <View
            style={{
              paddingHorizontal: 24,
              paddingBottom: tight ? 2 : 18,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 16,
            }}
          >
            <Copy
              heading={2}
              size={tight ? 18 : 28}
              weight="display"
              style={{ flex: 1 }}
            >
              {title}
            </Copy>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('shell.closeDialog')}
              disabled={saving}
              onPress={onClose}
              style={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={22} color={t.muted} />
            </Pressable>
          </View>
          <ScrollView
            ref={content}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: 24,
              gap: 18,
              paddingBottom: 24,
            }}
          >
            {tight && error && <Notice danger>{say(error)}</Notice>}
            <View
              ref={fields}
              pointerEvents={locked ? 'none' : 'auto'}
              style={{ gap: 18, opacity: unknown ? 0.6 : 1 }}
            >
              <Answered.Provider value={clearError}>
                {children}
              </Answered.Provider>
            </View>
          </ScrollView>
          {/* Outside the scrolling part, so that a long form cannot hide it. */}
          {error && !tight && (
            <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
              <Notice danger>{say(error)}</Notice>
            </View>
          )}
          <View
            style={{
              borderTopWidth: error && !tight ? 0 : 1,
              borderColor: t.line,
              paddingHorizontal: 20,
              paddingTop: tight ? 8 : error ? 12 : 20,
              paddingBottom: area ? 8 : Math.max(insets.bottom, 20),
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              gap: 10,
            }}
          >
            {(!tight || onBack) && (
              <Button
                label={onBack ? tr('common.back') : tr('common.cancel')}
                kind="quiet"
                disabled={
                  saving || shownStep !== step || (!!onBack && !!unknown)
                }
                onPress={onBack ?? onClose}
              />
            )}
            <Button
              label={
                saving
                  ? tr('common.saving')
                  : (submitLabel ?? tr('common.save'))
              }
              kind={destructive ? 'danger' : 'primary'}
              disabled={saving || busy || shownStep !== step}
              onPress={() => void submit()}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// i18n-exempt: a media query
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';
function useReducedMotion(): boolean {
  // The Web dialog keeps its first animation, so the browser has to answer at once.
  const [reduced, setReduced] = useState(
    () => Platform.OS === 'web' && matchMedia(reducedMotionQuery).matches,
  );
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduced(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return reduced;
}

export function LoadingRecords() {
  const { problem, refresh, disconnect } = useRecords();
  const { tr, say } = useI18n();
  const t = useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: t.bg,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 30,
        gap: 20,
      }}
    >
      <Copy size={36} weight="display">
        MedKit
      </Copy>
      {problem.length ? (
        <>
          <Notice>{say(problem)}</Notice>
          <Button label={tr('common.retry')} onPress={() => void refresh()} />
          {hasConnection() && (
            <Button
              label={tr('shell.signOutConnected')}
              kind="quiet"
              onPress={() => void disconnect().catch(() => refresh())}
            />
          )}
        </>
      ) : (
        <>
          <ActivityIndicator color={t.accent} />
          <Copy muted>{tr('shell.openingRecords')}</Copy>
        </>
      )}
    </View>
  );
}

export function TwoColumns({ children }: React.PropsWithChildren) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: t.compact ? 'column' : 'row', gap: 16 }}>
      {React.Children.toArray(children).map((child, index) => (
        // In a column, a flexible height would let the next field cover an open list.
        <View key={index} style={t.compact ? undefined : { flex: 1 }}>
          {child}
        </View>
      ))}
    </View>
  );
}
