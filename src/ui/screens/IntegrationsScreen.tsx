import { useEffect, useState } from 'react';
import { Link, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { Platform, View } from 'react-native';
import { z } from 'zod';
import { connectionRequest } from '../../storage/connected-client';
import { Button, Copy, Notice, Panel, SectionTitle } from '../components';
import { PageHeading } from '../Shell';
import { useI18n } from '../language';
import { useRecords } from '../store';

export function IntegrationsScreen() {
  const router = useRouter();
  const { tr } = useI18n();
  const { connected } = useRecords();
  const [mcpUrl, setMcpUrl] = useState('');
  const [claudeClientId, setClaudeClientId] = useState('');
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    void connectionRequest('capabilities')
      .then((value) => {
        const capability = z
          .object({
            mcpUrl: z.string().url(),
            claudeClientId: z.string().optional(),
          })
          .parse(value);
        if (!active) return;
        setMcpUrl(capability.mcpUrl);
        setClaudeClientId(capability.claudeClientId ?? '');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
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
      <PageHeading title={tr('integrations.title')} />
      <View style={{ maxWidth: 800, gap: 24 }}>
        <Panel>
          <SectionTitle title={tr('integrations.useWithAssistant')} />
          <View style={{ gap: 16 }}>
            <Copy>{tr('integrations.intro')}</Copy>
            <Copy weight="medium">{tr('integrations.stepSignIn')}</Copy>
            <Copy muted>
              {connected
                ? tr('integrations.signedIn')
                : tr('integrations.signedOut')}
            </Copy>
            {!connected && (
              <Link href="/connections">
                <Copy>{tr('integrations.signIn')}</Copy>
              </Link>
            )}
            <Copy weight="medium">{tr('integrations.stepConnect')}</Copy>
            <Copy weight="medium" size={14}>
              {tr('integrations.chatgpt')}
            </Copy>
            <Copy muted>{tr('integrations.chatgptSteps')}</Copy>
            <Link
              href="https://chatgpt.com/plugins"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Copy>{tr('integrations.chatgptPlugins')}</Copy>
            </Link>
            <Notice>{tr('integrations.chatgptNotListed')}</Notice>
            <Copy weight="medium" size={14}>
              {tr('integrations.claude')}
            </Copy>
            <Copy muted>{tr('integrations.claudeSteps')}</Copy>
            {mcpUrl ? (
              <View style={{ gap: 4 }}>
                <Copy muted size={13}>
                  {tr('integrations.connectionAddress')}
                </Copy>
                <Copy selectable>{mcpUrl}</Copy>
              </View>
            ) : (
              <Copy muted>{tr('integrations.addressMissing')}</Copy>
            )}
            {claudeClientId ? (
              <View style={{ gap: 4 }}>
                <Copy muted size={13}>
                  {tr('integrations.clientId')}
                </Copy>
                <Copy selectable>{claudeClientId}</Copy>
              </View>
            ) : (
              mcpUrl && (
                <Notice>{tr('integrations.claudeNotRegistered')}</Notice>
              )
            )}
            <Link
              href="https://claude.com/docs/connectors/custom/add-unlisted"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Copy>{tr('integrations.claudeGuide')}</Copy>
            </Link>
            <Copy muted size={13}>
              {tr('integrations.permissions')}
            </Copy>
            <Copy weight="medium">{tr('integrations.stepAsk')}</Copy>
            <Copy muted>{tr('integrations.selectMedkit')}</Copy>
            <Copy selectable>{tr('integrations.promptList')}</Copy>
            <Copy selectable>{tr('integrations.promptPhoto')}</Copy>
            <Copy selectable>{tr('integrations.promptDose')}</Copy>
            <Copy muted>{tr('integrations.checkSummary')}</Copy>
            <Copy muted size={13}>
              {tr('integrations.sharing')}
            </Copy>
            <Link
              href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Copy>{tr('integrations.chatgptRequirements')}</Copy>
            </Link>
          </View>
        </Panel>
        <Panel>
          <SectionTitle title={tr('integrations.otherClients')} />
          <Copy muted>{tr('integrations.otherClientsDetail')}</Copy>
          <Button
            label={
              advanced
                ? tr('integrations.hideDetails')
                : tr('integrations.showDetails')
            }
            kind="quiet"
            onPress={() => setAdvanced(!advanced)}
          />
          {advanced && (
            <View style={{ gap: 12, marginTop: 12 }}>
              {mcpUrl ? (
                <Copy selectable>{mcpUrl}</Copy>
              ) : (
                <Copy>{tr('integrations.addressMissing')}</Copy>
              )}
              <Copy muted size={13}>
                {tr('integrations.advanced')}
              </Copy>
            </View>
          )}
        </Panel>
      </View>
    </>
  );
}
