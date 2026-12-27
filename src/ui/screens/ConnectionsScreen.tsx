import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { z } from 'zod';
import {
  aiWriteSettingsSchema,
  connectionSchema,
  ownerReviewSchema,
  type AiWriteSettings,
  type ConnectionScope,
  type OwnerReview,
} from '../../application/connected/contracts';
import {
  errorMessage,
  message,
  type Localizer,
  type Message,
  type MessageKey,
} from '../../i18n';
import { reviewDescription } from '../../application/connected/changes';
import { connectionRequest as request } from '../../storage/connected-client';
import { startGitHubSignIn } from '../../storage/connection';
import {
  Button,
  Choice,
  Copy,
  Field,
  FormDialog,
  Notice,
  Panel,
  SectionTitle,
  Toggle,
} from '../components';
import { PageHeading } from '../Shell';
import { useI18n } from '../language';
import { useRecords } from '../store';

const scopeNames = {
  'cabinet:read': 'connections.scopeCabinet',
  'medication:read': 'connections.scopeMedication',
  'history:read': 'connections.scopeHistory',
  'safety:read': 'connections.scopeSafety',
  'records:write': 'connections.scopeWrite',
} as const satisfies Record<ConnectionScope, MessageKey>;

export function ConnectionsScreen() {
  const router = useRouter();
  const i18n = useI18n();
  const { tr, say, date, dateTime } = i18n;
  const records = useRecords();
  const { state, connected, connect, disconnect, refresh, mode } = records;
  const subject = connected ? state?.profile.id : undefined;
  const connectionRequest = useCallback(
    (path: string, body?: unknown) => request(path, body, subject),
    [subject],
  );
  const {
    review: requestedId,
    signin,
    reconnect,
  } = useLocalSearchParams<{
    review?: string;
    signin?: string;
    reconnect?: string;
  }>();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [githubAvailable, setGithubAvailable] = useState(false);
  const [key, setKey] = useState('');
  const [upload, setUpload] = useState('no');
  const [error, setError] = useState<Message | null>(null);
  const [working, setWorking] = useState(false);
  const [received, setReceived] = useState<OwnerReview[]>([]);
  const [connections, setConnections] = useState<
    z.infer<typeof connectionSchema>[]
  >([]);
  const [selected, setSelected] = useState<OwnerReview | null>(null);
  const [showAllSaved, setShowAllSaved] = useState(false);
  const [openSaved, setOpenSaved] = useState<string | null>(null);
  const [aiWrites, setAiWrites] = useState<AiWriteSettings | null>(null);
  const [notice, setNotice] = useState<Message | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [deleteLocal, setDeleteLocal] = useState<boolean | null>(null);
  // The expired-session banner links here with ?reconnect=1 to open sign-in directly,
  // also when this screen is already open; closing the form clears the flag so the
  // banner can open it again.
  useEffect(() => {
    if (reconnect !== '1') return;
    setKey('');
    setReconnecting(true);
  }, [reconnect]);
  const closeReconnect = () => {
    setReconnecting(false);
    if (reconnect) router.setParams({ reconnect: undefined });
  };
  useEffect(() => {
    if (Platform.OS !== 'web') {
      setAvailable(false);
      return;
    }
    void connectionRequest('capabilities')
      .then((value) => {
        const parsed = z
          .object({
            connected: z.literal(true),
            githubLogin: z.boolean().optional(),
          })
          .safeParse(value);
        setAvailable(parsed.success);
        setGithubAvailable(parsed.success && parsed.data.githubLogin === true);
      })
      .catch(() => setAvailable(false));
  }, [connectionRequest]);
  const load = useCallback(async () => {
    if (!connected) return;
    // Each part loads by itself, so a problem with one does not hide the others.
    const results = await Promise.allSettled([
      connectionRequest('connections').then((value) =>
        setConnections(z.array(connectionSchema).parse(value)),
      ),
      connectionRequest('reviews').then((value) =>
        setReceived(z.array(ownerReviewSchema).parse(value)),
      ),
      connectionRequest('settings/ai-writes').then((value) =>
        setAiWrites(aiWriteSettingsSchema.parse(value)),
      ),
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    setError(
      failed ? errorMessage(failed.reason, 'connections.refreshFailed') : null,
    );
  }, [connected, connectionRequest]);
  useEffect(() => {
    setDeleteLocal(null);
    setSelected(null);
    setReceived([]);
    setConnections([]);
    setAiWrites(null);
    setNotice(null);
  }, [subject]);
  useEffect(() => {
    void load();
    if (!connected) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load, connected]);
  async function action(fn: () => Promise<void>) {
    setWorking(true);
    setError(null);
    try {
      await fn();
    } catch (cause) {
      setError(errorMessage(cause, 'connections.actionFailed'));
    } finally {
      setWorking(false);
    }
  }
  const described = (review: OwnerReview) => ({
    ...review,
    ...reviewDescription(review, i18n),
  });
  const reviews = received.map(described);
  const opened = selected && described(selected);
  const allSavedDirectly = reviews.filter((r) => r.source === 'direct');
  const savedDirectly = showAllSaved
    ? allSavedDirectly
    : allSavedDirectly.slice(0, 10);
  const pending = reviews
    .filter((r) => r.status === 'pending')
    .sort(
      (a, b) => Number(b.id === requestedId) - Number(a.id === requestedId),
    );
  return (
    <>
      <View style={{ marginBottom: 18 }}>
        <Button
          label={tr('common.settings')}
          icon={ArrowLeft}
          kind="quiet"
          small
          onPress={() => router.push('/settings')}
        />
      </View>
      <PageHeading title={tr('connections.title')} />
      <View style={{ maxWidth: 800, gap: 24 }}>
        <Link href="/integrations">
          <Copy>{tr('connections.useWithApps')}</Copy>
        </Link>
        {error && <Notice danger>{say(error)}</Notice>}
        {signin === 'failed' && (
          <Notice danger>{tr('connections.signInFailed')}</Notice>
        )}
        {notice && <Notice>{say(notice)}</Notice>}
        {!connected ? (
          <Panel>
            <SectionTitle title={tr('connections.space')} />
            {available === null ? (
              <Copy muted>{tr('connections.checking')}</Copy>
            ) : !available ? (
              <Copy muted>{tr('connections.openHosted')}</Copy>
            ) : mode === 'demo' ? (
              <Notice>{tr('connections.leaveSample')}</Notice>
            ) : (
              <View style={{ gap: 18 }}>
                <Copy muted>{tr('connections.signInDetail')}</Copy>
                {githubAvailable && (
                  <>
                    <Button
                      label={tr('common.signInWithGitHub')}
                      disabled={working}
                      onPress={() =>
                        void action(() =>
                          startGitHubSignIn(
                            requestedId
                              ? `/connections?review=${requestedId}`
                              : '/connections',
                          ),
                        )
                      }
                    />
                    <Copy muted size={13}>
                      {tr('connections.otherDevice')}
                    </Copy>
                    <Copy muted size={13}>
                      {tr('connections.backupKey')}
                    </Copy>
                  </>
                )}
                <Field
                  label={tr('common.accessKey')}
                  value={key}
                  onChange={setKey}
                  secure
                />
                <Choice
                  label={tr('connections.localRecords')}
                  value={upload}
                  onChange={setUpload}
                  options={[
                    { value: 'no', label: tr('connections.keepSeparate') },
                    { value: 'yes', label: tr('connections.upload') },
                  ]}
                />
                <Copy muted size={13}>
                  {upload === 'yes'
                    ? tr('connections.uploadDetail')
                    : tr('connections.noUploadDetail')}
                </Copy>
                <Button
                  label={tr('connections.connect')}
                  disabled={working || !key}
                  onPress={() =>
                    void action(async () => {
                      await connect(key, upload === 'yes');
                      setKey('');
                    })
                  }
                />
              </View>
            )}
          </Panel>
        ) : (
          <>
            <Panel>
              <SectionTitle title={tr('connections.pendingTitle')}>
                <Button
                  label={tr('common.refresh')}
                  small
                  kind="quiet"
                  onPress={() => void load()}
                />
              </SectionTitle>
              <Copy muted size={14}>
                {tr('connections.pendingDetail')}
              </Copy>
              {pending.length === 0 && (
                <Copy style={{ marginTop: 20 }}>
                  {tr('connections.noPending')}
                </Copy>
              )}
              {pending.map((review) => (
                <View key={review.id} style={{ marginTop: 22, gap: 10 }}>
                  <Copy weight="medium">{review.title}</Copy>
                  <Copy muted size={13}>
                    {review.clientName} ·{' '}
                    {tr('connections.expires', {
                      time: dateTime(review.expiresAt, {
                        hour: 'numeric',
                        minute: 'numeric',
                        second: 'numeric',
                      }),
                    })}
                  </Copy>
                  <Button
                    label={tr('connections.reviewChange')}
                    kind="secondary"
                    onPress={() =>
                      setSelected(
                        received.find((r) => r.id === review.id) ?? null,
                      )
                    }
                  />
                </View>
              ))}
              {reviews
                .filter(
                  (r) =>
                    r.status !== 'pending' &&
                    r.status !== 'expired' &&
                    r.status !== 'stale' &&
                    r.source !== 'direct',
                )
                .slice(0, 5)
                .map((r) => (
                  <Copy key={r.id} muted size={13} style={{ marginTop: 14 }}>
                    {r.title} · {tr(`connections.status_${r.status}`)}
                  </Copy>
                ))}
            </Panel>
            <Panel>
              <SectionTitle title={tr('connections.savedTitle')} />
              <Copy muted size={14}>
                {tr('connections.savedDetail')}
              </Copy>
              {aiWrites && (
                <View style={{ marginTop: 16 }}>
                  <Choice
                    label={tr('connections.whenAdding')}
                    value={aiWrites.directSave ? 'direct' : 'review'}
                    options={[
                      {
                        value: 'direct',
                        label: tr('connections.saveDirectly'),
                      },
                      {
                        value: 'review',
                        label: tr('connections.waitForReview'),
                      },
                    ]}
                    onChange={(value) =>
                      void action(async () => {
                        setAiWrites(
                          aiWriteSettingsSchema.parse(
                            await connectionRequest('settings/ai-writes', {
                              directSave: value === 'direct',
                            }),
                          ),
                        );
                      })
                    }
                  />
                </View>
              )}
              {savedDirectly.length === 0 && (
                <Copy style={{ marginTop: 20 }}>
                  {tr('connections.nothingSaved')}
                </Copy>
              )}
              {savedDirectly.map((r) => (
                <View key={r.id} style={{ marginTop: 22, gap: 10 }}>
                  <Copy weight="medium">
                    {r.title}
                    {r.details[0] ? ` · ${r.details[0].value}` : ''}
                  </Copy>
                  <Copy muted size={13}>
                    {r.clientName} ·{' '}
                    {dateTime(r.createdAt, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                    {r.status === 'undone'
                      ? ` · ${tr('connections.status_undone')}`
                      : ''}
                  </Copy>
                  {openSaved === r.id && (
                    <View style={{ gap: 8 }}>
                      <Copy muted size={13}>
                        {r.userStatement}
                      </Copy>
                      {r.details.map((detail, index) => (
                        <Copy key={index} size={13}>
                          {tr('common.labelValue', {
                            label: detail.label,
                            value: detailValue(detail.value, i18n),
                          })}
                        </Copy>
                      ))}
                    </View>
                  )}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      label={
                        openSaved === r.id
                          ? tr('connections.hideDetails')
                          : tr('connections.details')
                      }
                      kind="quiet"
                      small
                      onPress={() =>
                        setOpenSaved(openSaved === r.id ? null : r.id)
                      }
                    />
                    {r.status === 'applied' && (
                      <Button
                        label={tr('connections.undo')}
                        kind="quiet"
                        small
                        disabled={working}
                        onPress={() =>
                          void action(async () => {
                            await connectionRequest(`reviews/${r.id}/undo`, {});
                            await refresh();
                            await load();
                            setNotice(
                              message('connections.undone', { title: r.title }),
                            );
                          })
                        }
                      />
                    )}
                  </View>
                </View>
              ))}
              {!showAllSaved && allSavedDirectly.length > 10 && (
                <Button
                  label={tr('connections.showAll', {
                    count: allSavedDirectly.length,
                  })}
                  kind="quiet"
                  small
                  onPress={() => setShowAllSaved(true)}
                />
              )}
            </Panel>
            <Panel>
              <SectionTitle title={tr('connections.clientsTitle')} />
              {connections.length === 0 && (
                <Copy muted>{tr('connections.noClients')}</Copy>
              )}
              {connections.map((c) => (
                <View key={c.id} style={{ gap: 10, marginBottom: 20 }}>
                  <Copy weight="medium">{c.clientName}</Copy>
                  <Copy muted size={13}>
                    {c.scopes.includes('records:write')
                      ? tr('connections.canWrite')
                      : tr('connections.canRead')}{' '}
                    ·{' '}
                    {tr('connections.endsUnused', {
                      date: date(c.expiresAt),
                    })}
                  </Copy>
                  <Copy muted size={12}>
                    {c.scopes.map((s) => tr(scopeNames[s])).join(' · ')}
                  </Copy>
                  <Button
                    label={tr('common.revokeAccess')}
                    kind="danger"
                    small
                    disabled={working}
                    onPress={() =>
                      void action(async () => {
                        await connectionRequest(
                          `connections/${c.id}/revoke`,
                          {},
                        );
                        await load();
                        setNotice(message('connections.accessRevoked'));
                      })
                    }
                  />
                </View>
              ))}
            </Panel>
            <Panel>
              <SectionTitle title={tr('connections.thisDevice')}>
                <Button
                  label={tr('connections.reconnect')}
                  kind="quiet"
                  small
                  onPress={() => {
                    setKey('');
                    setReconnecting(true);
                  }}
                />
              </SectionTitle>
              <Copy muted size={14}>
                {tr('connections.signOutDetail')}
              </Copy>
              <View style={{ marginTop: 18 }}>
                <Button
                  label={tr('connections.signOut')}
                  kind="secondary"
                  disabled={working}
                  onPress={() =>
                    void action(async () => {
                      // Unreadable local records must not prevent sign-out.
                      if (await records.hasLocalRecords().catch(() => false))
                        setDeleteLocal(false);
                      else await disconnect();
                    })
                  }
                />
              </View>
            </Panel>
          </>
        )}
      </View>
      {deleteLocal !== null && (
        <FormDialog
          title={tr('connections.signOut')}
          submitLabel={tr('connections.signOut')}
          destructive={deleteLocal}
          onClose={() => setDeleteLocal(null)}
          onSubmit={async () => setError(await disconnect(deleteLocal))}
        >
          <Toggle
            label={tr('connections.deleteLocal')}
            hint={tr('connections.deleteWarning')}
            value={deleteLocal}
            onChange={setDeleteLocal}
          />
        </FormDialog>
      )}
      {reconnecting && (
        <FormDialog
          title={tr('connections.reconnectTitle')}
          submitLabel={tr('connections.signIn')}
          onClose={closeReconnect}
          onSubmit={async () => {
            await connect(key, false);
            setKey('');
          }}
        >
          {githubAvailable && (
            <Button
              label={tr('common.signInWithGitHub')}
              onPress={() =>
                void action(() =>
                  startGitHubSignIn(
                    requestedId
                      ? `/connections?review=${requestedId}`
                      : '/connections',
                  ),
                )
              }
            />
          )}
          <Field
            label={tr('common.accessKey')}
            secure
            value={key}
            onChange={setKey}
          />
        </FormDialog>
      )}
      {opened && (
        <FormDialog
          title={opened.title}
          submitLabel={tr('connections.confirmSave')}
          onClose={() => setSelected(null)}
          onSubmit={async () => {
            await connectionRequest(`reviews/${opened.id}`, {
              approve: true,
            });
            await refresh();
            await load();
            setNotice(message('connections.changeSaved'));
          }}
        >
          <Notice>{tr('connections.confirmNotice')}</Notice>
          <Copy muted size={13}>
            {tr('connections.requestFrom', { client: opened.clientName })}
          </Copy>
          <Copy>{opened.userStatement}</Copy>
          {opened.details.map((detail, index) => (
            <View key={index} style={{ gap: 4 }}>
              <Copy muted size={12}>
                {detail.label}
              </Copy>
              <Copy>{detailValue(detail.value, i18n)}</Copy>
            </View>
          ))}
          <Button
            label={tr('connections.reject')}
            kind="quiet"
            disabled={working}
            onPress={() =>
              void action(async () => {
                await connectionRequest(`reviews/${opened.id}`, {
                  approve: false,
                });
                setSelected(null);
                await load();
                setNotice(message('connections.requestRejected'));
              })
            }
          />
        </FormDialog>
      )}
    </>
  );
}

const timestamp =
  /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Shows a value's ISO timestamp in the reader's time zone, and the rest as given. */
function detailValue(value: string, { dateTime, tr }: Localizer) {
  return value.replace(timestamp, (iso) => {
    if (Number.isNaN(Date.parse(iso))) return iso;
    const zone = new Intl.DateTimeFormat('en', { timeZoneName: 'short' })
      .formatToParts(new Date(iso))
      .find((part) => part.type === 'timeZoneName')!.value;
    const time = dateTime(iso, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    return tr('connections.timeInZone', { time, zone });
  });
}
