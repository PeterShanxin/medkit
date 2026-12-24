import { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  compareRecords,
  hasRecords,
  type Comparison,
  type KindComparison,
} from '../../application/backup';
import type { State } from '../../domain/model';
import { Copy, FormDialog, Notice } from '../components';
import { useI18n } from '../language';
import { useRecords } from '../store';
import { useTheme } from '../theme';

const countWidth = 56;

/** Shows what changes before `next` replaces every current record. */
export function ReplaceRecordsForm({
  title,
  submitLabel,
  next,
  intro,
  removedNotice,
  details,
  replace,
  onClose,
}: {
  title: string;
  submitLabel: string;
  next: State;
  intro: string;
  removedNotice: string;
  details(shown: State): string[];
  replace(shown: State): Promise<void>;
  onClose(): void;
}) {
  const { state, refresh } = useRecords();
  const { tr, list } = useI18n();
  // The comparison stays as the person sees it, even when another tab saves a change.
  const [frozen, setFrozen] = useState(state);
  const shown = frozen ?? state!;
  useEffect(() => {
    if (!frozen) setFrozen(state);
  }, [frozen, state]);
  const comparison = compareRecords(shown, next);
  const removes =
    comparison.safety === 'removed' ||
    comparison.kinds.some((row) => row.removed > 0);
  return (
    <FormDialog
      title={title}
      submitLabel={submitLabel}
      destructive={hasRecords(shown)}
      onClose={onClose}
      onSubmit={async () => {
        try {
          await replace(shown);
        } catch (cause) {
          await refresh();
          setFrozen(null);
          throw cause;
        }
      }}
    >
      <Copy>{intro}</Copy>
      <ComparisonTable comparison={comparison} />
      {removes && (
        <Notice danger>
          {removedNotice}
          {comparison.removedMedicines.length > 0 &&
            `\n${tr('backup.removedMedicines', {
              names: list(comparison.removedMedicines),
            })}`}
        </Notice>
      )}
      {details(shown).map((detail) => (
        <Copy key={detail} muted size={14}>
          {detail}
        </Copy>
      ))}
    </FormDialog>
  );
}

function ComparisonTable({ comparison }: { comparison: Comparison }) {
  const t = useTheme();
  const { tr } = useI18n();
  const heading = { width: countWidth, textAlign: 'right' } as const;
  return (
    <View>
      <View style={{ flexDirection: 'row', paddingBottom: 8 }}>
        <View style={{ flex: 1 }} />
        <Copy muted size={12} style={heading}>
          {tr('backup.now')}
        </Copy>
        <Copy muted size={12} style={heading}>
          {tr('backup.after')}
        </Copy>
      </View>
      {comparison.kinds
        .filter((row) => row.now > 0 || row.after > 0)
        .map((row) => (
          <View
            key={row.kind}
            style={{
              borderTopWidth: 1,
              borderColor: t.line,
              paddingVertical: 9,
            }}
          >
            <View style={{ flexDirection: 'row' }}>
              <Copy size={14} style={{ flex: 1 }}>
                {tr(`backup.kind_${row.kind}`)}
              </Copy>
              <Copy muted size={14} style={heading}>
                {row.now}
              </Copy>
              <Copy size={14} weight="medium" style={heading}>
                {row.after}
              </Copy>
            </View>
            <Changes row={row} />
          </View>
        ))}
      {comparison.safety !== 'same' && (
        <View
          style={{ borderTopWidth: 1, borderColor: t.line, paddingVertical: 9 }}
        >
          <Copy size={14}>{tr('settings.safetyContext')}</Copy>
          <Copy
            size={13}
            style={{
              color: comparison.safety === 'removed' ? t.danger : t.muted,
            }}
          >
            {tr(`backup.safety_${comparison.safety}`)}
          </Copy>
        </View>
      )}
    </View>
  );
}

function Changes({ row }: { row: KindComparison }) {
  const t = useTheme();
  const { tr } = useI18n();
  const changes = (['added', 'changed', 'removed'] as const).filter(
    (change) => row[change] > 0,
  );
  if (!changes.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 }}>
      {changes.map((change) => (
        <Copy
          key={change}
          size={13}
          style={{ color: change === 'removed' ? t.danger : t.muted }}
        >
          {tr(`backup.change_${change}`, { count: row[change] })}
        </Copy>
      ))}
    </View>
  );
}
