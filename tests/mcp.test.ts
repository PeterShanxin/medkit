import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  authorize,
  createGrant,
  grantReader,
  writeGrant,
} from '../integrations/mcp/grants';
import { dayFor, dayInput } from '../integrations/mcp/day';
import { createMcpServer } from '../integrations/mcp/server';
import { fixture, mutate, now } from './fixtures';
import { withZone } from './zones';

function grantFixture() {
  return createGrant(
    { format: 'medkit', exportedAt: now, state: fixture().state },
    ['cabinet:read'],
    '2099-01-01T00:00:00.000Z',
  );
}

describe('the date that an assistant reads', () => {
  withZone('UTC');
  afterEach(() => vi.useRealTimers());
  it('is the date where the user is, and the answer names it', async () => {
    // 24 December, 07:30 in Singapore. The server still has 23 December.
    vi.useFakeTimers({
      now: Date.parse('2026-12-23T23:30:00.000Z'),
      toFake: ['Date'],
    });
    const { state, medicineId } = fixture();
    state.batches[0]!.expiresOn = '2026-12-23';
    const records = mutate(state, {
      type: 'regimen.add',
      id: randomUUID(),
      data: {
        medicineId,
        amount: 1,
        unit: 'tablet',
        instructions: 'Synthetic plan',
        kind: 'as-needed',
        times: [],
        startOn: '2026-12-24',
        endOn: null,
        source: 'user',
        episodeId: null,
      },
    });
    const server = createMcpServer(async () => ({
      state: records,
      snapshotAt: now,
    }));
    const client = new Client({ name: 'test', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const read = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).not.toBe(true);
      return result.structuredContent as { data: any; limitations: string };
    };
    try {
      for (const [timeZone, date, plans, expired] of [
        ['Asia/Singapore', '2026-12-24', 1, 10],
        ['Pacific/Kiritimati', '2026-12-24', 1, 10],
        ['America/Los_Angeles', '2026-12-23', 0, 0],
        [undefined, '2026-12-23', 0, 0],
      ] as const) {
        const args = timeZone ? { timeZone } : {};
        const active = await read('get_active_medications', args);
        expect(active.data).toHaveLength(plans);
        const summary = await read('get_medication_context_summary', args);
        expect(summary.data.activePlans).toHaveLength(plans);
        const alerts = await read('get_inventory_alerts', args);
        for (const list of [alerts.data, summary.data.alerts])
          expect(
            list.some((alert: { kind: string }) => alert.kind === 'expired'),
          ).toBe(expired > 0);
        const all = await read('list_medicines', args);
        const found = await read('search_medicines', {
          ...args,
          query: 'Example',
        });
        for (const answer of [all, found])
          expect(answer.data[0].inventory.expired).toBe(expired);
        for (const answer of [active, summary, alerts, all, found]) {
          expect(answer.limitations).toContain(
            `use ${date}, today in ${timeZone ?? 'UTC'}`,
          );
          expect(answer.limitations).toContain('No output establishes');
          expect(answer.limitations.includes('no timeZone was sent')).toBe(
            !timeZone,
          );
        }
      }
      const doses = await read('get_recent_doses', {});
      expect(doses.limitations).not.toContain('today in');
      // BST would mean Bangladesh, and Etc/GMT+8 is eight hours behind UTC.
      for (const timeZone of ['Singapore time', 'BST', 'Etc/GMT+8', '']) {
        const wrong = await client.callTool({
          name: 'list_medicines',
          arguments: { timeZone },
        });
        expect(wrong.isError).toBe(true);
        expect(JSON.stringify(wrong.content)).toContain('IANA time zone');
      }
    } finally {
      await client.close();
      await server.close();
    }
  });
});

it('answers on a computer that has no valid time zone', () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = '';
    expect(dayFor(undefined, new Date('2026-12-23T12:00:00Z'))).toMatchObject({
      today: '2026-12-23',
      note: expect.stringContaining('on the computer that runs MedKit'),
    });
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});
it('knows every time zone that a person can choose', () => {
  for (const timeZone of Intl.supportedValuesOf('timeZone'))
    expect(dayInput.timeZone.safeParse(timeZone).success, timeZone).toBe(true);
});

describe('MCP authorization', () => {
  it('rejects missing, wrong, expired, revoked, and insufficient credentials', () => {
    const { grant, token } = grantFixture();
    expect(() => authorize(grant, '', ['cabinet:read'])).toThrow(
      'Access denied',
    );
    expect(() => authorize(grant, 'wrong', ['cabinet:read'])).toThrow(
      'Access denied',
    );
    expect(() => authorize(grant, token, ['history:read'])).toThrow(
      'Access denied',
    );
    expect(() =>
      authorize({ ...grant, expiresAt: now }, token, ['cabinet:read']),
    ).toThrow('Access denied');
    expect(() =>
      authorize({ ...grant, revokedAt: now }, token, ['cabinet:read']),
    ).toThrow('Access denied');
  });
  it('isolates tokens and subjects across independent users', () => {
    const a = grantFixture();
    const b = grantFixture();
    expect(() => authorize(a.grant, b.token, ['cabinet:read'])).toThrow(
      'Access denied',
    );
    expect(() =>
      authorize({ ...a.grant, subject: randomUUID() }, a.token, [
        'cabinet:read',
      ]),
    ).toThrow('Access denied');
    expect(authorize(a.grant, a.token, ['cabinet:read']).profile.id).toBe(
      a.grant.subject,
    );
  });
  it('exposes only nine read-only tools and rejects cross-user parameters and writes', async () => {
    const { grant, token } = grantFixture();
    const server = createMcpServer(async (scopes) => ({
      state: authorize(grant, token, scopes),
      snapshotAt: now,
    }));
    const client = new Client({ name: 'test', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    try {
      const list = await client.listTools();
      expect(list.tools).toHaveLength(9);
      expect(list.tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(
        true,
      );
      const result = await client.callTool({
        name: 'list_medicines',
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toMatchObject({ readOnly: true });
      expect(result.structuredContent).toMatchObject({
        data: [{ inventory: { total: 10 }, batches: [{ quantity: 10 }] }],
      });
      expect(
        (await client.callTool({ name: 'get_recent_doses', arguments: {} }))
          .isError,
      ).toBe(true);
      expect(
        (
          await client.callTool({
            name: 'list_medicines',
            arguments: { userId: randomUUID() },
          })
        ).isError,
      ).toBe(true);
      expect(
        (await client.callTool({ name: 'record_dose', arguments: {} })).isError,
      ).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it('re-reads revocation and writes payload-free audit records', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'medkit-test-'));
    const file = path.join(folder, 'grant.json');
    const { grant, token } = grantFixture();
    try {
      await writeGrant(file, grant);
      const reader = grantReader(file, token);
      await reader(['cabinet:read'], 'list_medicines');
      const audit = await readFile(`${file}.audit.jsonl`, 'utf8');
      expect(audit).not.toContain('Paracetamol');
      expect(audit).not.toContain(token);
      await writeFile(
        file,
        JSON.stringify({ ...grant, revokedAt: new Date().toISOString() }),
      );
      await expect(reader(['cabinet:read'], 'list_medicines')).rejects.toThrow(
        'Access denied',
      );
      expect(await readFile(`${file}.audit.jsonl`, 'utf8')).toContain(
        '"outcome":"denied"',
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
  it('connects an actual SDK client to the stdio server process', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'medkit-stdio-'));
    const file = path.join(folder, 'grant.json');
    const { grant, token } = grantFixture();
    await writeGrant(file, grant);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'integrations/mcp/stdio.ts'],
      cwd: process.cwd(),
      env: { MEDKIT_GRANT_FILE: file, MEDKIT_GRANT_TOKEN: token },
      stderr: 'pipe',
    });
    const client = new Client({
      name: 'medkit-integration-test',
      version: '1',
    });
    try {
      await client.connect(transport);
      const response = await client.callTool({
        name: 'search_medicines',
        arguments: { query: '示例' },
      });
      expect(response.isError).not.toBe(true);
      expect(response.structuredContent).toMatchObject({ snapshotAt: now });
      await writeFile(
        file,
        JSON.stringify({ ...grant, revokedAt: new Date().toISOString() }),
      );
      expect(
        (await client.callTool({ name: 'list_medicines', arguments: {} }))
          .isError,
      ).toBe(true);
    } finally {
      await client.close();
      await rm(folder, { recursive: true, force: true });
    }
  });
});
