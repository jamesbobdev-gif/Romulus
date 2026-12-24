#!/usr/bin/env node
/* A tiny MCP server (stdio, no packages) that gives Claude one tool, `lab`: a read-only look at the mini PC.
   It sends the request over SSH with a key the mini PC pins to minipc/lab-agent-shell (authorized_keys
   `restrict,command=...`), so the box itself decides what may run, keeps the list read-only and logs every request;
   this file only passes the words along. Nothing here runs a shell: ssh gets its arguments as a list.
   Settings, as environment variables:
     LAB_HOST  the SSH target, user@address (an address on the private network)
     LAB_KEY   the agent key's private file (made for this alone, not your own key)
   Add it to Claude Code:  claude mcp add --scope user lab -e LAB_HOST=... -e LAB_KEY=... -- node <path>/lab-mcp.js
   Remove it:              claude mcp remove --scope user lab   (and delete the key's line on the mini PC) */
'use strict';
const { spawn } = require('child_process');

const HOST = process.env.LAB_HOST || '';
const KEY = process.env.LAB_KEY || '';
const ALLOWED = 'check | status <unit> | logs <unit> [lines] | romulus-log [lines] | watch | disk | memory | top | models | tailnet | timers';
const TOOL = {
  name: 'lab',
  description: 'Read-only look at the home lab\'s mini PC (local model box, runs Ollama and the Romulus worker). ' +
    'One request per call, one of: ' + ALLOWED + '. "check" gives the overview. Nothing can be changed through this tool; ' +
    'other requests are refused and every request is logged on the mini PC.',
  inputSchema: {
    type: 'object',
    properties: { request: { type: 'string', description: 'e.g. "check", "logs romulus.service 100", "status ollama"' } },
    required: ['request'],
  },
};

// the request as the box will see it: one line of plain words, or null. It starts with a letter, as every
// request the box knows does: ssh reads a word that starts with a dash as one of its own options, even after the host
function cleanRequest(s) {
  const r = String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
  return r.length <= 120 && /^(?:[A-Za-z][A-Za-z0-9@._ -]*)?$/.test(r) ? r : null;
}

function runLab(request) {
  return new Promise((resolve) => {
    if (!HOST || !KEY) return resolve({ ok: false, text: 'lab-mcp: LAB_HOST and LAB_KEY are not set' });
    const args = ['-i', KEY, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-T', HOST, request];
    const p = spawn('ssh', args, { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => p.kill(), 60000);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, text: 'lab-mcp: could not start ssh: ' + e.message }); });
    p.on('close', (code) => {
      clearTimeout(timer);
      const text = (out + (err ? (out ? '\n' : '') + err : '')).slice(0, 60000) || '(no output)';
      resolve({ ok: code === 0, text });
    });
  });
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return { protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: 'lab', version: '1.0.0' } };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: [TOOL] };
  if (method === 'tools/call') {
    if (!params || params.name !== 'lab') throw Object.assign(new Error('unknown tool'), { code: -32602 });
    const req = cleanRequest(params.arguments && params.arguments.request);
    if (req === null) return { content: [{ type: 'text', text: 'Not sent: use plain words only. Allowed: ' + ALLOWED }], isError: true };
    const r = await runLab(req);
    return { content: [{ type: 'text', text: r.text }], isError: !r.ok };
  }
  if (id === undefined) return undefined; // a notification (initialized, cancelled): nothing to answer
  throw Object.assign(new Error('method not found: ' + method), { code: -32601 });
}

function reply(o) { process.stdout.write(JSON.stringify(o) + '\n'); }

if (require.main === module) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch (e) { reply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); continue; }
      handle(msg).then((result) => { if (msg.id !== undefined && result !== undefined) reply({ jsonrpc: '2.0', id: msg.id, result }); },
        (e) => { if (msg.id !== undefined) reply({ jsonrpc: '2.0', id: msg.id, error: { code: e.code || -32603, message: e.message } }); });
    }
  });
}

module.exports = { cleanRequest, handle, TOOL };
