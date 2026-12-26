import { dosesToday } from '../application/queries';
import type { Regimen } from '../domain/model';
import { Copy } from './components';
import { useI18n } from './language';
import { useRecords } from './store';
import { useTheme } from './theme';

/** Without this, a recorded plan looks the same as before, and the dose is recorded twice. */
export function RecordedToday({ plan }: { plan: Regimen }) {
  const t = useTheme();
  const { tr, list, time, quantity } = useI18n();
  const { state } = useRecords();
  const doses = state ? dosesToday(state, plan.id) : [];
  if (!doses.length) return null;
  return (
    <Copy size={13} weight="medium" style={{ color: t.accent }}>
      {tr('today.recordedToday', {
        times: list(
          doses.map((dose) =>
            dose.outcome === 'taken'
              ? tr('today.takenAt', {
                  time: time(dose.at),
                  amount: quantity(dose.amount, dose.unit),
                })
              : `${time(dose.at)} ${tr(`common.outcome_${dose.outcome}`)}`,
          ),
        ),
      })}
    </Copy>
  );
}
