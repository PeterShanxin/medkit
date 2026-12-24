import { useState } from 'react';
import { View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { healthTimeline } from '../../application/queries';
import { type Dose, type Episode } from '../../domain/model';
import {
  Button,
  Choice,
  Copy,
  Empty,
  Panel,
  SectionTitle,
} from '../components';
import { CorrectDoseForm } from '../forms/DoseForm';
import {
  ConsultationForm,
  EpisodeForm,
  ObservationForm,
  ResolveForm,
} from '../forms/EpisodeForm';
import { useI18n } from '../language';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';
import { useTheme } from '../theme';
import { Timeline } from '../Timeline';

export function HistoryScreen() {
  const { state } = useRecords();
  const t = useTheme();
  const i18n = useI18n();
  const { language, tr, date } = i18n;
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState('');
  const [observe, setObserve] = useState<Episode | null>(null);
  const [resolve, setResolve] = useState<Episode | null>(null);
  const [consult, setConsult] = useState<Episode | null>(null);
  const [correction, setCorrection] = useState<Dose | null>(null);
  if (!state) return null;
  const entries = healthTimeline(state, i18n, selected || undefined);
  const row = t.width >= 1200;
  return (
    <>
      <PageHeading
        title={tr('history.title')}
        description={tr('history.description')}
      >
        <Button
          label={tr('history.startEpisode')}
          icon={Plus}
          onPress={() => setAdding(true)}
        />
      </PageHeading>
      <View style={{ flexDirection: row ? 'row' : 'column', gap: 32 }}>
        {(row || !!state.episodes.length || !entries.length) && (
          <View style={[{ gap: 16 }, row && { flex: 0.9 }]}>
            <SectionTitle title={tr('history.episodes')} />
            {state.episodes.length ? (
              [...state.episodes].reverse().map((episode) => (
                <Panel
                  key={episode.id}
                  style={{
                    backgroundColor: episode.resolvedAt ? t.surface : t.soft,
                  }}
                >
                  <Copy
                    size={12}
                    weight="medium"
                    style={{
                      letterSpacing: language === 'en' ? 0.8 : 0,
                      color: episode.resolvedAt ? t.muted : t.accent,
                    }}
                  >
                    {episode.resolvedAt
                      ? tr('history.recovered')
                      : tr('history.active')}
                  </Copy>
                  <Copy size={24} weight="display" style={{ marginTop: 12 }}>
                    {episode.title}
                  </Copy>
                  <Copy muted size={12} style={{ marginTop: 8 }}>
                    {episode.resolvedAt
                      ? tr('history.dates', {
                          start: date(episode.onsetAt),
                          end: date(episode.resolvedAt),
                        })
                      : tr('history.ongoing', { start: date(episode.onsetAt) })}
                  </Copy>
                  {!!episode.notes && (
                    <Copy size={13} style={{ marginTop: 14 }}>
                      {episode.notes}
                    </Copy>
                  )}
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      gap: 4,
                      marginTop: 16,
                    }}
                  >
                    {!episode.resolvedAt && (
                      <>
                        <Button
                          label={tr('common.updateSymptoms')}
                          kind="secondary"
                          small
                          onPress={() => setObserve(episode)}
                        />
                        <Button
                          label={tr('common.markRecovered')}
                          kind="quiet"
                          small
                          onPress={() => setResolve(episode)}
                        />
                      </>
                    )}
                    <Button
                      label={tr('history.consultation')}
                      kind="quiet"
                      small
                      onPress={() => setConsult(episode)}
                    />
                    <Button
                      label={tr('history.viewTimeline')}
                      kind="quiet"
                      small
                      onPress={() => setSelected(episode.id)}
                    />
                  </View>
                </Panel>
              ))
            ) : (
              <Empty
                title={tr('history.noEpisodes')}
                detail={tr('history.noEpisodesDetail')}
              />
            )}
          </View>
        )}
        <View style={row && { flex: 1.2 }}>
          <View style={{ marginBottom: 24 }}>
            <Choice
              label={tr('history.timeline')}
              value={selected}
              onChange={setSelected}
              options={[
                { value: '', label: tr('history.allRecords') },
                ...state.episodes.map((episode) => ({
                  value: episode.id,
                  label: episode.title,
                })),
              ]}
            />
          </View>
          {entries.length ? (
            <Timeline
              entries={entries}
              doses={state.doses}
              onCorrect={setCorrection}
            />
          ) : (
            <Empty
              title={tr('history.noRecords')}
              detail={tr('history.noRecordsDetail')}
            />
          )}
        </View>
      </View>
      {adding && <EpisodeForm onClose={() => setAdding(false)} />}
      {observe && (
        <ObservationForm episode={observe} onClose={() => setObserve(null)} />
      )}
      {resolve && (
        <ResolveForm episode={resolve} onClose={() => setResolve(null)} />
      )}
      {consult && (
        <ConsultationForm episode={consult} onClose={() => setConsult(null)} />
      )}
      {correction && (
        <CorrectDoseForm
          dose={correction}
          onClose={() => setCorrection(null)}
        />
      )}
    </>
  );
}
