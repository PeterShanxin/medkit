import { Pressable } from './interaction';
import React, { useEffect, useRef } from 'react';
import { Link, usePathname, useRouter } from 'expo-router';
import { Platform, ScrollView, View } from 'react-native';
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  House,
  LayoutGrid,
  Settings2,
  ShieldCheck,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Copy, LoadingRecords, Notice } from './components';
import { useI18n } from './language';
import { SavedNotice } from './SavedNotice';
import { useRecords } from './store';
import { useTheme } from './theme';

const navigation: {
  href: '/' | '/cabinet' | '/plans' | '/history' | '/advisor';
  label: `shell.${'today' | 'cabinet' | 'plans' | 'history' | 'advisor'}`;
  icon: LucideIcon;
}[] = [
  { href: '/', label: 'shell.today', icon: House },
  { href: '/cabinet', label: 'shell.cabinet', icon: LayoutGrid },
  { href: '/plans', label: 'shell.plans', icon: CalendarDays },
  { href: '/history', label: 'shell.history', icon: Activity },
  { href: '/advisor', label: 'shell.advisor', icon: Stethoscope },
];

function Brand() {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 10,
          backgroundColor: t.accent,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ rotate: '-6deg' }],
        }}
      >
        <View
          style={{
            position: 'absolute',
            width: 16,
            height: 5,
            borderRadius: 2,
            backgroundColor: t.onAccent,
          }}
        />
        <View
          style={{
            width: 5,
            height: 16,
            borderRadius: 2,
            backgroundColor: t.onAccent,
          }}
        />
      </View>
      <Copy weight="bold" size={23} largest={1} style={{ letterSpacing: -0.8 }}>
        medkit
      </Copy>
    </View>
  );
}

export function Shell({ children }: React.PropsWithChildren) {
  const t = useTheme();
  const { tr, say, format } = useI18n();
  const { state, mode, setMode, problem, refresh, connected, signInRequired } =
    useRecords();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const cabinet = useRef(0);
  const previous = useRef(pathname);
  // Every page shares one scroll view. A page opens at its top, and the way back from a
  // medicine leads to its place in the list.
  useEffect(() => {
    if (previous.current === pathname) return;
    const back = previous.current.startsWith('/medicine/');
    previous.current = pathname;
    scroll.current?.scrollTo({
      y: pathname === '/cabinet' && back ? cabinet.current : 0,
      animated: false,
    });
  }, [pathname]);
  if (!state) return <LoadingRecords />;
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: t.bg,
        flexDirection: t.wide ? 'row' : 'column',
        paddingTop: t.wide ? 0 : insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      {t.wide ? (
        <View
          role="navigation"
          style={{
            width: 226,
            backgroundColor: t.nav,
            paddingHorizontal: 22,
            paddingTop: 38,
            paddingBottom: 24,
            borderRightWidth: 1,
            borderColor: t.line,
          }}
        >
          <View style={{ paddingHorizontal: 12, marginBottom: 55 }}>
            <Brand />
          </View>
          <View style={{ gap: 7 }}>
            {navigation.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} asChild>
                <Pressable
                  accessibilityRole="link"
                  accessibilityState={{ selected: pathname === href }}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 16,
                    borderRadius: 12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 14,
                    backgroundColor:
                      pathname === href ? t.surface : 'transparent',
                  }}
                >
                  <Icon
                    size={19}
                    color={pathname === href ? t.accent : t.muted}
                    strokeWidth={1.8}
                  />
                  <Copy
                    weight={pathname === href ? 'bold' : 'regular'}
                    size={14}
                  >
                    {tr(label)}
                  </Copy>
                </Pressable>
              </Link>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <View style={{ gap: 16, marginHorizontal: 12, paddingBottom: 25 }}>
            <View style={{ width: 32, height: 1, backgroundColor: t.line }} />
            <Copy weight="display" size={20}>
              {tr('shell.motto')}
            </Copy>
            <Copy size={12} muted>
              {tr('shell.mottoDetail')}
            </Copy>
          </View>
          <Link href="/settings" asChild>
            <Pressable
              accessibilityRole="link"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 14,
                padding: 15,
              }}
            >
              <Settings2 size={18} color={t.muted} />
              <Copy size={14}>{tr('common.settings')}</Copy>
            </Pressable>
          </Link>
        </View>
      ) : (
        <View
          role="banner"
          style={{
            paddingHorizontal: 22,
            minHeight: 65,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottomWidth: 1,
            borderColor: t.line,
          }}
        >
          <Brand />
          <Link href="/settings" asChild>
            <Pressable
              accessibilityLabel={tr('common.settings')}
              accessibilityRole="link"
              style={{ padding: 12 }}
            >
              <Settings2 size={22} color={t.muted} />
            </Pressable>
          </Link>
        </View>
      )}
      <View role="main" style={{ flex: 1, minWidth: 0 }}>
        <ScrollView
          ref={scroll}
          scrollEventThrottle={100}
          onScroll={(event) => {
            if (pathname === '/cabinet')
              cabinet.current = event.nativeEvent.contentOffset.y;
          }}
          contentContainerStyle={{
            padding: t.compact ? 22 : 44,
            paddingTop: t.compact ? 24 : 35,
            paddingBottom: 45,
            width: '100%',
            maxWidth: 1280,
            alignSelf: 'center',
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 6,
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: t.compact ? 22 : 35,
            }}
          >
            <Copy size={12} muted>
              {format(new Date(), {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </Copy>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <ShieldCheck size={14} color={t.muted} />
              <Copy size={12} muted>
                {tr(connected ? 'shell.connectedSpace' : 'shell.onThisDevice')}
              </Copy>
            </View>
          </View>
          {mode === 'demo' && (
            <View
              style={{
                backgroundColor: t.warningBg,
                borderRadius: 12,
                paddingHorizontal: 14,
                marginBottom: 22,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <Copy size={12} style={{ color: t.warning, flex: 1 }}>
                {tr('shell.sampleBanner')}
              </Copy>
              <Button
                label={tr('shell.exitDemo')}
                small
                kind="quiet"
                onPress={() => setMode('personal')}
              />
            </View>
          )}
          {!!problem.length && (
            <View style={{ marginBottom: 20 }}>
              <Notice
                action={
                  signInRequired ? (
                    <Button
                      label={tr('shell.signInAgain')}
                      small
                      onPress={() => router.push('/connections?reconnect=1')}
                    />
                  ) : (
                    <Button
                      label={tr('shell.refreshRecords')}
                      kind="secondary"
                      small
                      onPress={() => void refresh()}
                    />
                  )
                }
              >
                {say(problem)}
              </Notice>
            </View>
          )}
          {connected && (
            <Link href="/connections" asChild>
              <Pressable
                accessibilityRole="link"
                style={{ paddingVertical: 12, marginBottom: 12 }}
              >
                <Copy size={14}>{tr('shell.connectionsLink')}</Copy>
              </Pressable>
            </Link>
          )}
          {children}
          <View
            style={{
              borderTopWidth: 1,
              borderColor: t.line,
              marginTop: 48,
              paddingTop: 18,
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Copy size={12} muted>
              {tr('shell.footer')}
            </Copy>
            <Link href="/settings" asChild>
              <Pressable
                accessibilityRole="link"
                style={{
                  minHeight: 44,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Copy size={12} muted>
                  {tr('shell.privacy')}
                </Copy>
                <ArrowUpRight size={12} color={t.muted} />
              </Pressable>
            </Link>
          </View>
        </ScrollView>
        <SavedNotice />
      </View>
      {!t.wide && (
        <View
          role="navigation"
          style={{
            flexDirection: 'row',
            paddingBottom: Math.max(insets.bottom, 8),
            paddingTop: 7,
            backgroundColor: t.surface,
            borderTopWidth: 1,
            borderColor: t.line,
          }}
        >
          {navigation.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} asChild>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={tr(label)}
                accessibilityState={{ selected: pathname === href }}
                style={{
                  flex: 1,
                  minHeight: 53,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                }}
              >
                <Icon
                  size={21}
                  color={pathname === href ? t.accent : t.muted}
                  strokeWidth={pathname === href ? 2.2 : 1.6}
                />
                <Copy
                  size={12}
                  largest={1.3}
                  weight={pathname === href ? 'bold' : 'regular'}
                >
                  {tr(label)}
                </Copy>
              </Pressable>
            </Link>
          ))}
        </View>
      )}
    </View>
  );
}

export function PageHeading({
  title,
  description,
  children,
}: React.PropsWithChildren<{ title: string; description?: string }>) {
  const t = useTheme();
  const { language } = useI18n();
  return (
    <View
      style={{
        flexDirection: t.compact ? 'column' : 'row',
        justifyContent: 'space-between',
        alignItems: t.compact ? 'flex-start' : 'center',
        gap: 18,
        marginBottom: 32,
      }}
    >
      <View style={t.compact ? undefined : { flex: 1 }}>
        <Copy
          heading
          size={t.compact ? 37 : 43}
          weight="display"
          style={{
            letterSpacing: language === 'en' ? -1.4 : 0,
            lineHeight: t.compact ? 46 : 54,
          }}
        >
          {title}
        </Copy>
        {description && (
          <Copy muted size={14} style={{ marginTop: 8 }}>
            {description}
          </Copy>
        )}
      </View>
      {children}
    </View>
  );
}

export function WebOfflineRegistration() {
  React.useEffect(() => {
    if (
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      !__DEV__
    ) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {
        /* The app remains usable online if the browser blocks offline caching. */
      });
    }
  }, []);
  return null;
}
