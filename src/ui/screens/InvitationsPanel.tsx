import { useCallback, useEffect, useState } from 'react';
import { Link } from 'expo-router';
import { Platform, View } from 'react-native';
import { z } from 'zod';
import {
  memberProfileSchema,
  memberSummarySchema,
  type MemberSummary,
} from '../../application/connected/members';
import { errorMessage, message, type Message } from '../../i18n';
import { connectionRequest as request } from '../../storage/connected-client';
import {
  Button,
  Copy,
  Field,
  FormDialog,
  Notice,
  Panel,
  SectionTitle,
} from '../components';
import { useI18n } from '../language';
import { useRecords } from '../store';

export function InvitationsPanel() {
  const { tr, say } = useI18n();
  const { state, connected, mode } = useRecords();
  const subject = connected ? state?.profile.id : undefined;
  const connectionRequest = useCallback(
    (path: string, body?: unknown) => request(path, body, subject),
    [subject],
  );
  const [canInvite, setCanInvite] = useState(false);
  const [members, setMembers] = useState<MemberSummary[]>([]);
  const [username, setUsername] = useState('');
  const [candidate, setCandidate] = useState<z.infer<
    typeof memberProfileSchema
  > | null>(null);
  const [revoking, setRevoking] = useState<MemberSummary | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const [notice, setNotice] = useState<Message | null>(null);
  async function loadMembers() {
    setMembers(
      z.array(memberSummarySchema).parse(await connectionRequest('members')),
    );
  }
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    setCanInvite(false);
    setMembers([]);
    setCandidate(null);
    setRevoking(null);
    setUsername('');
    setNotice(null);
    if (connected)
      void connectionRequest('access')
        .then(async (value) => {
          const access = z.object({ canInvite: z.boolean() }).parse(value);
          if (!active) return;
          setCanInvite(access.canInvite);
          if (access.canInvite) await loadMembers();
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [connected, connectionRequest]);
  async function action(fn: () => Promise<void>) {
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (cause) {
      setError(errorMessage(cause, 'settings.tryAgain'));
    } finally {
      setWorking(false);
    }
  }
  if (!canInvite || mode !== 'personal') return null;
  return (
    <>
      {error && <Notice danger>{say(error)}</Notice>}
      {notice && <Notice>{say(notice)}</Notice>}
      <Panel>
        <SectionTitle title={tr('settings.inviteTitle')} />
        <View style={{ gap: 16 }}>
          <Copy muted>{tr('settings.inviteDetail')}</Copy>
          <Field
            label={tr('settings.inviteUsername')}
            value={username}
            onChange={(value) => {
              setUsername(value);
              setCandidate(null);
            }}
          />
          <Button
            label={tr('settings.inviteFind')}
            disabled={working || !username.trim()}
            onPress={() =>
              void action(async () =>
                setCandidate(
                  memberProfileSchema.parse(
                    await connectionRequest('members/lookup', {
                      username: username.trim(),
                    }),
                  ),
                ),
              )
            }
          />
          {candidate && (
            <View style={{ gap: 12 }}>
              <Link
                href={`https://github.com/${candidate.login}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Copy>
                  {tr('settings.inviteProfile', { login: candidate.login })}
                </Copy>
              </Link>
              <Button
                label={tr('settings.inviteUser', { login: candidate.login })}
                disabled={working}
                onPress={() =>
                  void action(async () => {
                    await connectionRequest('members', candidate);
                    setCandidate(null);
                    setUsername('');
                    await loadMembers();
                    setNotice(message('settings.invited'));
                  })
                }
              />
            </View>
          )}
          {members.length === 0 && (
            <Copy muted>{tr('settings.inviteNone')}</Copy>
          )}
          {members.map((member) => (
            <View key={member.githubId} style={{ gap: 8 }}>
              <Copy>
                {member.login} · {tr(`settings.member_${member.status}`)}
              </Copy>
              {member.status !== 'revoked' && (
                <Button
                  label={tr('settings.revokeUser', { login: member.login })}
                  kind="danger"
                  small
                  disabled={working}
                  onPress={() => setRevoking(member)}
                />
              )}
            </View>
          ))}
          <Copy muted size={13}>
            {tr('settings.inviteLimits')}
          </Copy>
        </View>
      </Panel>
      {revoking && (
        <FormDialog
          title={tr('settings.revokeQuestion', { login: revoking.login })}
          submitLabel={tr('common.revokeAccess')}
          destructive
          onClose={() => setRevoking(null)}
          onSubmit={async () => {
            await connectionRequest(`members/${revoking.githubId}/revoke`, {});
            await loadMembers();
            setNotice(message('settings.revoked'));
          }}
        >
          <Copy>{tr('settings.revokeDetail')}</Copy>
        </FormDialog>
      )}
    </>
  );
}
