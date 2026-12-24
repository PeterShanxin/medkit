import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Check, X } from 'lucide-react-native';
import { medicineStock } from '../application/queries';
import { roundQuantity, type Dose } from '../domain/model';
import { Button, Copy } from './components';
import { CorrectDoseForm } from './forms/DoseForm';
import { Pressable } from './interaction';
import { useI18n } from './language';
import { useSaved } from './saved';
import { useRecords } from './store';
import { useTheme } from './theme';

/** Says what was saved. A dose is read from the records, so this never shows a lost one. */
export function SavedNotice() {
  const t = useTheme();
  const { tr, say, quantity, dateTime } = useI18n();
  const { state } = useRecords();
  const { saved, clear, hold } = useSaved();
  const [correction, setCorrection] = useState<Dose | null>(null);
  useEffect(() => hold(!!correction), [correction, hold]);
  const dose =
    saved && 'doseId' in saved
      ? state?.doses.find((item) => item.id === saved.doseId)
      : undefined;
  const title =
    saved && 'message' in saved
      ? say(saved.message)
      : dose &&
        tr('shell.doseSaved', {
          medicine: dose.medicine.name,
          detail:
            dose.outcome === 'taken'
              ? quantity(dose.amount, dose.unit)
              : tr(`common.outcome_${dose.outcome}`),
        });
  const stock = state && dose && medicineStock(state, dose.medicineId);
  const detail =
    stock &&
    [
      dateTime(dose.at, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }),
      ...(dose.outcome === 'taken' && !dose.deductStock
        ? [tr('shell.stockSame')]
        : []),
      ...(stock.total > 0 || dose.deductStock
        ? [
            tr('shell.stockLeft', {
              amount: quantity(
                roundQuantity(stock.total - stock.expired),
                dose.unit,
              ),
            }),
            ...(stock.expired
              ? [
                  tr('shell.stockExpired', {
                    amount: quantity(stock.expired, dose.unit),
                  }),
                ]
              : []),
          ]
        : []),
    ].join(' · ');
  return (
    <>
      <View accessibilityLiveRegion="polite" role="status">
        {title && (
          <View
            style={{
              backgroundColor: t.highlight,
              paddingLeft: 22,
              paddingRight: 8,
              paddingVertical: 8,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <Check size={20} color={t.accent} />
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 8,
              }}
            >
              <View
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 180 * t.scale,
                  paddingVertical: 4,
                }}
              >
                <Copy weight="medium">{title}</Copy>
                {detail && <Copy size={13}>{detail}</Copy>}
              </View>
              {dose && (
                <View>
                  <Button
                    label={tr('shell.correct')}
                    kind="quiet"
                    small
                    onPress={() => setCorrection(dose)}
                  />
                </View>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('shell.hideMessage')}
              onPress={clear}
              style={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={18} color={t.ink} />
            </Pressable>
          </View>
        )}
      </View>
      {correction && (
        <CorrectDoseForm
          dose={correction}
          onClose={() => setCorrection(null)}
        />
      )}
    </>
  );
}
