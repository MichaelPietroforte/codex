#!/usr/bin/env node
// Minimal MCP stdio client to call the Perplexity "ask" tool
// Usage: node scripts/mcp_call_perplexity.js "your question here"

const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');

function extractPerplexityKey() {
  try {
    const tomlPath = '/Users/mike/.codex/config.toml';
    const text = readFileSync(tomlPath, 'utf8');
    // Naive parse: find the env block under the perplexity-ask server
    const srvIdx = text.indexOf('[mcpServers."perplexity-ask"]');
    if (srvIdx === -1) return null;
    const envIdx = text.indexOf('[mcpServers."perplexity-ask".env]', srvIdx);
    if (envIdx === -1) return null;
    const slice = text.slice(envIdx, envIdx + 1000);
    const m = slice.match(/PERPLEXITY_API_KEY\s*=\s*"([^"]+)"/);
    return m ? m[1] : null;
  } catch (e) {
    return null;
  }
}

// Basic LSP-style framing over stdio: Content-Length header + JSON body
class StdioJsonRpc {
  constructor(child) {
    this.child = child;
    this.buffer = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    child.stdout.on('data', (chunk) => this._onData(chunk));
    child.on('exit', (code) => {
      if (code !== 0) {
        const err = new Error(`Server exited with code ${code}`);
        for (const [, { reject }] of this.pending) reject(err);
        this.pending.clear();
      }
    });
  }
  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;
      const header = this.buffer.slice(0, headerEnd).toString('utf8');
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        // Drop malformed header
        this.buffer = this.buffer.slice(headerEnd + 4);
        continue;
      }
      const len = parseInt(m[1], 10);
      const total = headerEnd + 4 + len;
      if (this.buffer.length < total) break;
      const body = this.buffer.slice(headerEnd + 4, total).toString('utf8');
      this.buffer = this.buffer.slice(total);
      try {
        const msg = JSON.parse(body);
        this._handleMessage(msg);
      } catch (e) {
        // ignore parse errors
      }
    }
  }
  _handleMessage(msg) {
    if (Object.prototype.hasOwnProperty.call(msg, 'id')) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (Object.prototype.hasOwnProperty.call(msg, 'result')) {
        entry.resolve(msg.result);
      } else if (Object.prototype.hasOwnProperty.call(msg, 'error')) {
        entry.reject(new Error(msg.error?.message || 'RPC error'));
      }
    } else {
      // Notification; ignore for now
    }
  }
  _send(obj) {
    const json = JSON.stringify(obj);
    const header = `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n`;
    this.child.stdin.write(header + json);
  }
  request(method, params = {}) {
    const id = this.nextId++;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this._send({ jsonrpc: '2.0', id, method, params });
    return p;
  }
  notify(method, params = {}) {
    this._send({ jsonrpc: '2.0', method, params });
  }
}

async function main() {
  const question = process.argv.slice(2).join(' ').trim() || 'Who is the richest man today?';
  const key = extractPerplexityKey();
  if (!key) {
    console.error('PERPLEXITY_API_KEY not found in config.');
    process.exit(1);
  }

  const child = spawn('npx', ['-y', 'server-perplexity-ask'], {
    env: { ...process.env, PERPLEXITY_API_KEY: key },
    stdio: ['pipe', 'pipe', 'inherit']
  });

  const rpc = new StdioJsonRpc(child);

  // Initialize handshake
  const protocolVersion = '2024-11-05';
  const initResult = await rpc.request('initialize', {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: 'codex-cli-mcp-min', version: '0.1.0' }
  });

  // Notify initialized (try both names for compatibility)
  try { rpc.notify('initialized', {}); } catch {}
  try { rpc.notify('notifications/initialized', {}); } catch {}

  // List tools
  const tools = await rpc.request('tools/list', {});
  if (!tools || !Array.isArray(tools.tools) || tools.tools.length === 0) {
    throw new Error('No tools exposed by server-perplexity-ask');
  }

  // Find an ask-like tool
  const candidates = tools.tools.filter(t => /ask|search|perplexity/i.test(t.name));
  const tool = candidates[0] || tools.tools[0];
  if (!tool) throw new Error('No suitable tool found');

  // Prepare arguments based on tool schema
  const props = tool.inputSchema?.properties || {};
  const args = {};
  if ('query' in props) args.query = question;
  else if ('q' in props) args.q = question;
  else if ('prompt' in props) args.prompt = question;
  else if ('question' in props) args.question = question;
  else {
    // fallback: pass a generic field name
    args.query = question;
  }

  const callRes = await rpc.request('tools/call', {
    name: tool.name,
    arguments: args
  });

  // Print text content(s)
  const content = callRes && Array.isArray(callRes.content) ? callRes.content : [];
  const texts = content.filter(c => c.type === 'text').map(c => c.text).filter(Boolean);
  if (texts.length) {
    console.log(texts.join('\n'));
  } else {
    console.log(JSON.stringify(callRes, null, 2));
  }
  child.kill();
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});

