import { useEffect, useState } from 'react';
import { Link, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { Platform, View } from 'react-native';
import { z } from 'zod';
import { connectionRequest } from '../../storage/connected-client';
import { Button, Copy, Notice, Panel, SectionTitle } from '../components';
import { PageHeading } from '../Shell';
import { useRecords } from '../store';

export function IntegrationsScreen() {
  const router = useRouter();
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
          label="Settings"
          icon={ArrowLeft}
          kind="quiet"
          small
          onPress={() => router.push('/settings')}
        />
      </View>
      <PageHeading title="Apps & access" />
      <View style={{ maxWidth: 800, gap: 24 }}>
        <Panel>
          <SectionTitle title="Use MedKit with an AI assistant" />
          <View style={{ gap: 16 }}>
            <Copy>
              Ask about your cabinet, or send a photo of a medicine package. The
              assistant shows you a summary and saves the entry once you confirm
              in the chat. You can undo any saved change in Connections, or
              choose to review every change there first.
            </Copy>
            <Copy weight="medium">1. Sign in to your MedKit space</Copy>
            <Copy muted>
              {connected
                ? 'You are signed in to MedKit. Continue to step 2 to connect this account to an assistant.'
                : 'Use your invited GitHub account. Each person gets a separate cabinet. Local records stay on this device unless you explicitly upload them.'}
            </Copy>
            {!connected && (
              <Link href="/connections">
                <Copy>Sign in to MedKit →</Copy>
              </Link>
            )}
            <Copy weight="medium">2. Connect an assistant</Copy>
            <Copy weight="medium" size={14}>
              ChatGPT
            </Copy>
            <Copy muted>
              Open ChatGPT on the web. If MedKit is already available to your
              ChatGPT account or workspace, select it and choose Connect. Sign
              in to MedKit with the same GitHub account and review the requested
              permissions.
            </Copy>
            <Link
              href="https://chatgpt.com/plugins"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Copy>Open ChatGPT plugins ↗</Copy>
            </Link>
            <Notice>
              MedKit is not listed in the public plugin directory. A MedKit
              invitation gives you Web access; your host must separately arrange
              plugin access for your ChatGPT account or workspace.
            </Notice>
            <Copy weight="medium" size={14}>
              Claude
            </Copy>
            <Copy muted>
              On claude.ai, open Customize → Connectors and choose Add custom
              connector. Enter the connection address below. For the OAuth
              client, choose your own client, enter the client ID and leave the
              client secret empty. Then choose Connect, sign in to MedKit with
              the same GitHub account and review the requested permissions.
            </Copy>
            {mcpUrl ? (
              <View style={{ gap: 4 }}>
                <Copy muted size={13}>
                  Connection address
                </Copy>
                <Copy selectable>{mcpUrl}</Copy>
              </View>
            ) : (
              <Copy muted>
                Open the hosted Web app to find its connection address.
              </Copy>
            )}
            {claudeClientId ? (
              <View style={{ gap: 4 }}>
                <Copy muted size={13}>
                  OAuth client ID
                </Copy>
                <Copy selectable>{claudeClientId}</Copy>
              </View>
            ) : (
              mcpUrl && (
                <Notice>
                  Claude is not registered for this MedKit website yet. Ask your
                  host to add Claude&apos;s callback before you connect.
                </Notice>
              )
            )}
            <Link
              href="https://claude.com/docs/connectors/custom/add-unlisted"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Copy>Claude custom connector guide ↗</Copy>
            </Link>
            <Copy muted size={13}>
              Read access is enough to ask about records. To prepare additions
              or corrections, also enable “Allow requests to add or correct
              records”. You can revoke access later in Connections.
            </Copy>
            <Copy weight="medium">3. Ask in your message</Copy>
            <Copy muted>
              In ChatGPT, select @MedKit. In Claude, make sure MedKit is turned
              on under + → Connectors.
            </Copy>
            <Copy selectable>
              List my medicines and show any low-stock or expiry alerts.
            </Copy>
            <Copy selectable>
              Here is a photo of a medicine package. Read the name, ingredients,
              strength, unit, quantity and expiry, ask me about anything you
              cannot read, show me a summary, and save it after I confirm.
            </Copy>
            <Copy selectable>
              I actually took [medicine], [amount and unit], at [date, time and
              time zone]. Record the dose after I confirm the summary.
            </Copy>
            <Copy muted>
              Check every detail in the summary against the package before you
              say yes. Symptoms, recoveries and dose corrections still come to
              Connections for your review, and so does everything if you turn
              direct saving off. A suggestion or plan is never a record of a
              dose taken.
            </Copy>
            <Copy muted size={13}>
              Only your authorized connected records are shared. Your AI
              provider may retain returned information and any photo you send.
              No MedKit API key is needed. Account and workspace restrictions
              apply; start on the web.
            </Copy>
            <Link
              href="https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Copy>ChatGPT connection requirements ↗</Copy>
            </Link>
          </View>
        </Panel>
        <Panel>
          <SectionTitle title="Other MCP clients" />
          <Copy muted>
            Compatible clients can request access to the same private account.
            Your host must register the client's exact callback before
            connecting.
          </Copy>
          <Button
            label={
              advanced ? 'Hide connection details' : 'Show connection details'
            }
            kind="quiet"
            onPress={() => setAdvanced(!advanced)}
          />
          {advanced && (
            <View style={{ gap: 12, marginTop: 12 }}>
              {mcpUrl ? (
                <Copy selectable>{mcpUrl}</Copy>
              ) : (
                <Copy>
                  Open the hosted Web app to find its connection address.
                </Copy>
              )}
              <Copy muted size={13}>
                Use OAuth with PKCE and a host-provided client ID. Never paste
                an owner key or the GitHub application secret into an AI client.
                Creating a custom ChatGPT plugin may require host setup and an
                eligible ChatGPT account.
              </Copy>
            </View>
          )}
        </Panel>
      </View>
    </>
  );
}
