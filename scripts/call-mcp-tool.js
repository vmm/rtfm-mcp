// Usage: node scripts/call-mcp-tool.js <toolName> <jsonArguments>
// Example: node scripts/call-mcp-tool.js rag_search '{"query":"wireless connection"}'


import dotenv from 'dotenv';
import { spawn } from 'child_process';

dotenv.config();

const toolName = process.argv[2];
const argsJson = process.argv[3];

if (!toolName || !argsJson) {
  console.error('Usage: node scripts/call-mcp-tool.js <toolName> <jsonArguments>');
  process.exit(1);
}

let args;
try {
  args = JSON.parse(argsJson);
} catch (e) {
  console.error('Invalid JSON for arguments:', e.message);
  process.exit(1);
}

const payload = {
  jsonrpc: '2.0',
  id: Math.floor(Math.random() * 10000),
  method: 'tools/call',
  params: {
    name: toolName,
    arguments: args
  }
};

const env = Object.assign({}, process.env, {
  NODE_ENV: 'development',
});

const proc = spawn('node', ['dist/index-enhanced.js'], {
  env,
  stdio: ['pipe', 'inherit', 'inherit']
});

proc.stdin.write(JSON.stringify(payload) + '\n');
proc.stdin.end();
