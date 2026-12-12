import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { z } from 'zod';
import {
  aiWriteSettingsSchema,
  connectionSchema,
  reviewSchema,
  type AiWriteSettings,
  type Review,
} from '../../application/connected/contracts';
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
} from '../components';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';

export function ConnectionsScreen() {
  const router = useRouter();
  const { state, connected, connect, disconnect, refresh, mode } = useRecords();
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
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [connections, setConnections] = useState<
    z.infer<typeof connectionSchema>[]
  >([]);
  const [selected, setSelected] = useState<Review | null>(null);
  const [showAllSaved, setShowAllSaved] = useState(false);
  const [openSaved, setOpenSaved] = useState<string | null>(null);
  const [aiWrites, setAiWrites] = useState<AiWriteSettings | null>(null);
  const [message, setMessage] = useState('');
  const [reconnecting, setReconnecting] = useState(false);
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
    try {
      const [r, c, w] = await Promise.all([
        connectionRequest('reviews'),
        connectionRequest('connections'),
        connectionRequest('settings/ai-writes'),
      ]);
      setReviews(z.array(reviewSchema).parse(r));
      setConnections(z.array(connectionSchema).parse(c));
      setAiWrites(aiWriteSettingsSchema.parse(w));
      setError('');
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Connections could not be refreshed.',
      );
    }
  }, [connected, connectionRequest]);
  useEffect(() => {
    setSelected(null);
    setReviews([]);
    setConnections([]);
    setAiWrites(null);
    setMessage('');
  }, [subject]);
  useEffect(() => {
    void load();
    if (!connected) return;
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, [load, connected]);
  async function action(fn: () => Promise<void>) {
    setWorking(true);
    setError('');
    try {
      await fn();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The action could not be completed.',
      );
    } finally {
      setWorking(false);
    }
  }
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
          label="Settings"
          icon={ArrowLeft}
          kind="quiet"
          small
          onPress={() => router.push('/settings')}
        />
      </View>
      <PageHeading title="Connections" />
      <View style={{ maxWidth: 800, gap: 24 }}>
        <Link href="/integrations">
          <Copy>Use MedKit with ChatGPT, Claude & other apps →</Copy>
        </Link>
        {error && <Notice danger>{error}</Notice>}
        {signin === 'failed' && (
          <Notice danger>
            GitHub sign-in was not completed. Try again with the GitHub account
            invited to this MedKit website, or use your backup access key.
          </Notice>
        )}
        {message && <Notice>{message}</Notice>}
        {!connected ? (
          <Panel>
            <SectionTitle title="Your connected space" />
            {available === null ? (
              <Copy muted>Checking connection availability…</Copy>
            ) : !available ? (
              <Copy muted>
                Open your hosted MedKit Web address to connect. This copy keeps
                records on this device.
              </Copy>
            ) : mode === 'demo' ? (
              <Notice>
                Return to your own records in Settings before connecting.
              </Notice>
            ) : (
              <View style={{ gap: 18 }}>
                <Copy muted>
                  Sign in to use the same records in MedKit and authorized AI
                  clients. Connected records are stored on this server. Changes
                  require an internet connection.
                </Copy>
                {githubAvailable && (
                  <>
                    <Button
                      label="Sign in with GitHub"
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
                      Open the same connected space on another device. GitHub
                      sign-in keeps this device’s local records separate.
                    </Copy>
                    <Copy muted size={13}>
                      Or use your backup access key below.
                    </Copy>
                  </>
                )}
                <Field
                  label="Access key"
                  value={key}
                  onChange={setKey}
                  secure
                />
                <Choice
                  label="Local records"
                  value={upload}
                  onChange={setUpload}
                  options={[
                    { value: 'no', label: 'Keep separate' },
                    { value: 'yes', label: 'Upload to an empty space' },
                  ]}
                />
                <Copy muted size={13}>
                  {upload === 'yes'
                    ? 'Connecting will upload your local medicines, doses, health history, and safety context. Local originals remain on this device. An existing connected space cannot be overwritten.'
                    : 'Connecting opens server records. It does not upload or merge this device’s existing records.'}
                </Copy>
                <Button
                  label="Connect"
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
              <SectionTitle title="Pending changes">
                <Button
                  label="Refresh"
                  small
                  kind="quiet"
                  onPress={() => void load()}
                />
              </SectionTitle>
              <Copy muted size={14}>
                Changes an assistant sends for review wait here. Check the exact
                details before saving. Nothing is recorded until you confirm.
              </Copy>
              {pending.length === 0 && (
                <Copy style={{ marginTop: 20 }}>No changes to review.</Copy>
              )}
              {pending.map((review) => (
                <View key={review.id} style={{ marginTop: 22, gap: 10 }}>
                  <Copy weight="medium">{review.title}</Copy>
                  <Copy muted size={13}>
                    {review.clientName} · Expires{' '}
                    {new Date(review.expiresAt).toLocaleTimeString()}
                  </Copy>
                  <Button
                    label="Review change"
                    kind="secondary"
                    onPress={() => setSelected(review)}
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
                    {r.title} ·{' '}
                    {
                      {
                        pending: 'Pending',
                        applied: 'Saved',
                        rejected: 'Rejected',
                        expired: 'Expired',
                        stale: 'Needs a new review',
                        undone: 'Undone',
                      }[r.status]
                    }
                  </Copy>
                ))}
            </Panel>
            <Panel>
              <SectionTitle title="Saved by assistants" />
              <Copy muted size={14}>
                New medicines, stock, actual doses and stock adjustments that
                you confirmed in an assistant’s chat. Undo keeps the entry in
                history and archives, discards or corrects it.
              </Copy>
              {aiWrites && (
                <View style={{ marginTop: 16 }}>
                  <Choice
                    label="When an assistant adds records"
                    value={aiWrites.directSave ? 'direct' : 'review'}
                    options={[
                      {
                        value: 'direct',
                        label: 'Save after I confirm in the chat',
                      },
                      { value: 'review', label: 'Wait for my review here' },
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
                <Copy style={{ marginTop: 20 }}>Nothing saved yet.</Copy>
              )}
              {savedDirectly.map((r) => (
                <View key={r.id} style={{ marginTop: 22, gap: 10 }}>
                  <Copy weight="medium">
                    {r.title}
                    {r.details[0] ? ` · ${r.details[0].value}` : ''}
                  </Copy>
                  <Copy muted size={13}>
                    {r.clientName} ·{' '}
                    {new Date(r.createdAt).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                    {r.status === 'undone' ? ' · Undone' : ''}
                  </Copy>
                  {openSaved === r.id && (
                    <View style={{ gap: 8 }}>
                      <Copy muted size={13}>
                        {r.userStatement}
                      </Copy>
                      {r.details.map((detail, index) => (
                        <Copy key={index} size={13}>
                          {detail.label}: {detailValue(detail.value)}
                        </Copy>
                      ))}
                    </View>
                  )}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      label={openSaved === r.id ? 'Hide details' : 'Details'}
                      kind="quiet"
                      small
                      onPress={() =>
                        setOpenSaved(openSaved === r.id ? null : r.id)
                      }
                    />
                    {r.status === 'applied' && (
                      <Button
                        label="Undo"
                        kind="quiet"
                        small
                        disabled={working}
                        onPress={() =>
                          void action(async () => {
                            await connectionRequest(`reviews/${r.id}/undo`, {});
                            await refresh();
                            await load();
                            setMessage(`Undone: ${r.title}.`);
                          })
                        }
                      />
                    )}
                  </View>
                </View>
              ))}
              {!showAllSaved && allSavedDirectly.length > 10 && (
                <Button
                  label={`Show all ${allSavedDirectly.length}`}
                  kind="quiet"
                  small
                  onPress={() => setShowAllSaved(true)}
                />
              )}
            </Panel>
            <Panel>
              <SectionTitle title="Authorized clients" />
              {connections.length === 0 && (
                <Copy muted>
                  No clients are connected. Add this server’s /mcp address in
                  your AI client, then authorize access.
                </Copy>
              )}
              {connections.map((c) => (
                <View key={c.id} style={{ gap: 10, marginBottom: 20 }}>
                  <Copy weight="medium">{c.clientName}</Copy>
                  <Copy muted size={13}>
                    {c.scopes.includes('records:write')
                      ? 'Can read permitted records and add or correct records'
                      : 'Can read permitted records'}{' '}
                    · Ends {new Date(c.expiresAt).toLocaleDateString()} if
                    unused
                  </Copy>
                  <Copy muted size={12}>
                    {c.scopes
                      .map(
                        (s) =>
                          ({
                            'cabinet:read': 'Cabinet',
                            'medication:read': 'Medication',
                            'history:read': 'History',
                            'safety:read': 'Safety context',
                            'records:write': 'Change requests',
                          })[s],
                      )
                      .join(' · ')}
                  </Copy>
                  <Button
                    label="Revoke access"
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
                        setMessage(
                          'Access revoked. Previously returned copies remain with the client.',
                        );
                      })
                    }
                  />
                </View>
              ))}
            </Panel>
            <Panel>
              <SectionTitle title="This device">
                <Button
                  label="Reconnect"
                  kind="quiet"
                  small
                  onPress={() => {
                    setKey('');
                    setReconnecting(true);
                  }}
                />
              </SectionTitle>
              <Copy muted size={14}>
                Sign out to remove this device’s downloaded copy and return to
                local records. Server records and AI connections remain. Use
                Settings to delete connected records and revoke all clients.
              </Copy>
              <View style={{ marginTop: 18 }}>
                <Button
                  label="Sign out"
                  kind="secondary"
                  disabled={working}
                  onPress={() => void action(disconnect)}
                />
              </View>
            </Panel>
          </>
        )}
      </View>
      {reconnecting && (
        <FormDialog
          title="Reconnect your space"
          submitLabel="Sign in"
          onClose={closeReconnect}
          onSubmit={async () => {
            await connect(key, false);
            setKey('');
          }}
        >
          {githubAvailable && (
            <Button
              label="Sign in with GitHub"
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
          <Field label="Access key" secure value={key} onChange={setKey} />
        </FormDialog>
      )}
      {selected && (
        <FormDialog
          title={selected.title}
          submitLabel="Confirm and save"
          onClose={() => setSelected(null)}
          onSubmit={async () => {
            await connectionRequest(`reviews/${selected.id}`, {
              approve: true,
            });
            await refresh();
            await load();
            setMessage('Your confirmed change has been saved.');
          }}
        >
          <Notice>
            Confirm only what actually happened. Check the medicine, amount, and
            time.
          </Notice>
          <Copy muted size={13}>
            Request from {selected.clientName}
          </Copy>
          <Copy>{selected.userStatement}</Copy>
          {selected.details.map((detail, index) => (
            <View key={index} style={{ gap: 4 }}>
              <Copy muted size={12}>
                {detail.label}
              </Copy>
              <Copy>{detailValue(detail.value)}</Copy>
            </View>
          ))}
          <Button
            label="Reject request"
            kind="quiet"
            disabled={working}
            onPress={() =>
              void action(async () => {
                await connectionRequest(`reviews/${selected.id}`, {
                  approve: false,
                });
                setSelected(null);
                await load();
                setMessage('Request rejected. No medical record was changed.');
              })
            }
          />
        </FormDialog>
      )}
    </>
  );
}

/** Shows ISO timestamps in the reader's time zone and other values as given. */
function detailValue(value: string) {
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      })
    : value;
}
