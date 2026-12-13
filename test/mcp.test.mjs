// MCP: seven tools (no holders scan for agents), every one and every argument described; they answer from the data folder without the daemon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createContext, runPass } from '../src/daemon.mjs';
import { A1, A2, MIN, makeNetwork, fakeExplorer, tmpData } from './fixtures.mjs';

const bin = fileURLToPath(new URL('../bin/validator-rank.mjs', import.meta.url));

test('MCP tools', async () => {
  const data = tmpData('vr-mcp-');
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, 'mcp', '--data', data], stderr: 'ignore' }));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ['claim', 'groups', 'status', 'table', 'validator', 'watch', 'watch_from_keys']);
    for (const t of tools) {
      assert.ok(t.description?.length > 60, `${t.name} has a description`);
      for (const [name, p] of Object.entries(t.inputSchema.properties ?? {})) assert.ok(p.description, `${t.name}.${name} is described`);
    }
    assert.equal(tools.find(t => t.name === 'status').inputSchema.properties?.scanHolders, undefined, 'the holders scan is CLI only');
    assert.equal((await client.callTool({ name: 'table', arguments: {} })).structuredContent.waiting, true);
    const add = await client.callTool({ name: 'watch', arguments: { address: A1, label: 'node-a' } });
    assert.equal(add.structuredContent.mine.length, 1);
    assert.equal((await client.callTool({ name: 'watch', arguments: { address: 'trac1xyz' } })).isError, true);
    const now = Date.now();
    await runPass(data, createContext(data, { explorer: fakeExplorer({ list: makeNetwork({ now, count: 7 * 24 * 20 + 40, every: 3 * MIN }) }), log: () => {} }), now);
    const st = (await client.callTool({ name: 'status', arguments: {} })).structuredContent;
    assert.equal(st.mine[0].label, 'node-a'); assert.equal(st.panels, undefined); assert.ok(st.network.validators >= 3);
    const tb = (await client.callTool({ name: 'table', arguments: { period: '7d', limit: 2 } })).structuredContent;
    assert.equal(tb.rows.length, 2); assert.equal(tb.rows[0].place7d, 1);
    assert.equal((await client.callTool({ name: 'table', arguments: { mine: true } })).structuredContent.rows[0].mine, 'node-a');
    const v = (await client.callTool({ name: 'validator', arguments: { address: A2 } })).structuredContent;
    assert.equal(v.found, true); assert.equal(v.hourly.counts.length, 168);
    assert.equal(typeof v.estimatedEarningsTnk.d7, 'number'); assert.equal(typeof v.activeBlocks.d7, 'number'); assert.ok('balanceTnk' in v);
    assert.equal((await client.callTool({ name: 'groups', arguments: {} })).structuredContent.enabled, false); assert.match(v.nickname, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
    assert.equal((await client.callTool({ name: 'groups', arguments: {} })).structuredContent.ok, true);
    const ch = (await client.callTool({ name: 'claim', arguments: { action: 'challenge', address: A2, name: 'Node Two' } })).structuredContent;
    assert.match(ch.message, /Name: Node Two/);
    assert.equal((await client.callTool({ name: 'claim', arguments: { action: 'verify', address: A2, signature: 'ab'.repeat(64) } })).isError, true);
    const rm = await client.callTool({ name: 'watch', arguments: { action: 'remove', address: A1 } });
    assert.equal(rm.structuredContent.mine.length, 0);
  } finally { await client.close(); }
});
