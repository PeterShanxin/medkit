import { useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { ArrowLeft, Download } from 'lucide-react-native';
import { Image, Platform, View } from 'react-native';
import { imagePdf, type PdfPage } from '../../application/image-pdf';
import {
  medicationCard,
  medicationCardText,
  type MedicationCard,
} from '../../application/medication-card';
import { localDate } from '../../domain/model';
import { saveExport } from '../../storage/export-file';
import { drawCard } from '../card/draw';
import { Button, Choice, Copy, Notice, Panel, Toggle } from '../components';
import { PageHeading } from '../Shell';
import { errorMessage, message as text, type Message } from '../../i18n';
import { useDocumentI18n, useI18n, useLanguageSettings } from '../language';
import { DocumentLanguageChoice } from '../LanguageChoice';
import { useRecords } from '../store';
import { useTheme } from '../theme';

const periods = [7, 30, 90];

interface DrawnCard {
  card: MedicationCard;
  pages: PdfPage[];
  urls: string[];
}

export function CardScreen() {
  const { state } = useRecords();
  const t = useTheme();
  const { tr, say } = useI18n();
  const i18n = useDocumentI18n();
  const [plan, setPlan] = useState(true);
  const [taken, setTaken] = useState(true);
  const [home, setHome] = useState(true);
  const [unverified, setUnverified] = useState(false);
  const [days, setDays] = useState('30');
  const [drawn, setDrawn] = useState<DrawnCard | null>(null);
  const [error, setError] = useState<Message | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  // The plan, period, times and expiry warnings depend on the date and the time zone, so a
  // card left open overnight is made again.
  const { day } = useLanguageSettings();
  // Connected mode reloads the same records every few seconds. Rebuild the card
  // only when a record, an option or the date changes, so the preview stays still.
  const records =
    state &&
    JSON.stringify([
      state.medicines,
      state.batches,
      state.regimens,
      state.doses,
      state.dataset,
    ]);
  const card = useMemo(
    () =>
      state
        ? medicationCard(
            state,
            { plan, taken, home, unverified, days: Number(days) },
            i18n,
          )
        : null,
    [records, plan, taken, home, unverified, days, day, i18n],
  );

  useEffect(() => {
    if (!card) return;
    let active = true;
    setMessage(null);
    setError(null);
    void drawCard(card, i18n)
      .then((pages) => {
        if (!active) return;
        setDrawn({
          card,
          pages,
          urls: pages.map((page) =>
            URL.createObjectURL(new Blob([page.jpeg], { type: 'image/jpeg' })),
          ),
        });
      })
      .catch(() => {
        if (!active) return;
        setDrawn(null);
        setError(text('card.notDrawn'));
      });
    return () => {
      active = false;
    };
  }, [card]);
  useEffect(
    () => () => drawn?.urls.forEach((url) => URL.revokeObjectURL(url)),
    [drawn],
  );

  if (!card) return null;
  const empty = !plan && !taken && !home;
  // The last preview stays visible while a changed card is drawn, but only a
  // card that matches the current choices can be saved.
  const pages = drawn?.card === card ? drawn.pages : null;
  const save = async () => {
    if (!pages) return;
    const name = `medkit-medication-card-${localDate()}`;
    try {
      setError(null);
      if (pages.length)
        await saveExport(
          `${name}.pdf`,
          imagePdf(pages, i18n.tr('card.title')),
          'application/pdf',
          tr('common.exportTitle'),
        );
      else
        await saveExport(
          `${name}.txt`,
          medicationCardText(card, i18n),
          'text/plain',
          tr('common.exportTitle'),
        );
      setMessage(text('card.exported'));
    } catch (cause) {
      setError(errorMessage(cause, 'card.notSaved'));
    }
  };
  const divider = (
    <View style={{ height: 1, backgroundColor: t.line, marginVertical: 14 }} />
  );
  return (
    <>
      <View style={{ marginBottom: 18 }}>
        <Button
          label={tr('shell.today')}
          icon={ArrowLeft}
          kind="quiet"
          small
          onPress={() => router.push('/')}
        />
      </View>
      <PageHeading
        title={tr('card.title')}
        description={tr('card.description')}
      />
      <View
        style={{
          flexDirection: t.wide ? 'row' : 'column',
          alignItems: t.wide ? 'flex-start' : 'stretch',
          gap: 28,
        }}
      >
        <View style={{ gap: 16, width: t.wide ? 340 : undefined }}>
          <Panel>
            <Toggle label={tr('card.plan')} value={plan} onChange={setPlan} />
            {divider}
            <View style={{ gap: 12 }}>
              <Toggle
                label={tr('card.dosesTaken')}
                value={taken}
                onChange={setTaken}
              />
              {taken && (
                <Choice
                  label={tr('card.periodLabel')}
                  value={days}
                  options={periods.map((period) => ({
                    value: String(period),
                    label: tr('card.lastDays', { days: period }),
                  }))}
                  onChange={setDays}
                />
              )}
            </View>
            {divider}
            <Toggle
              label={tr('card.medicinesAtHome')}
              value={home}
              onChange={setHome}
            />
            {card.unverified && (
              <>
                {divider}
                <Toggle
                  label={tr('card.unverified')}
                  value={unverified}
                  onChange={setUnverified}
                />
              </>
            )}
            <View
              style={{
                borderTopWidth: 1,
                borderColor: t.line,
                marginTop: 14,
                paddingTop: 18,
                gap: 20,
              }}
            >
              <DocumentLanguageChoice label={tr('card.cardLanguage')} />
              <Button
                label={tr(
                  Platform.OS === 'web' ? 'card.savePdf' : 'card.share',
                )}
                icon={Download}
                disabled={empty || !pages}
                onPress={() => void save()}
              />
            </View>
          </Panel>
          {error && <Notice danger>{say(error)}</Notice>}
          {message && <Notice success>{say(message)}</Notice>}
        </View>
        <View
          style={{
            flex: t.wide ? 1 : undefined,
            alignItems: t.wide ? 'flex-start' : 'center',
          }}
        >
          {empty ? (
            <Copy muted>{tr('card.chooseSection')}</Copy>
          ) : Platform.OS === 'web' ? (
            <View
              accessibilityRole="image"
              accessibilityLabel={medicationCardText(card, i18n)}
              style={{ width: '100%', maxWidth: 420, gap: 16 }}
            >
              {drawn?.urls.map((uri, index) => (
                <Image
                  key={uri}
                  accessible={false}
                  source={{ uri }}
                  style={{
                    width: '100%',
                    aspectRatio:
                      drawn.pages[index]!.width / drawn.pages[index]!.height,
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: t.line,
                  }}
                />
              ))}
            </View>
          ) : (
            <Panel>
              <Copy selectable>{medicationCardText(card, i18n)}</Copy>
            </Panel>
          )}
        </View>
      </View>
    </>
  );
}
