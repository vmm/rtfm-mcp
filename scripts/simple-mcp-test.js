#!/usr/bin/env node

/**
 * Simple MCP server connectivity test
 */

import { spawn } from 'child_process';

console.log('🧪 Testing MCP Server Connectivity...\n');

const server = spawn('node', ['dist/index-enhanced.js'], {
  stdio: ['pipe', 'pipe', 'inherit'],
  cwd: process.cwd()
});

// Wait for server startup
console.log('⏳ Waiting for server startup...');
await new Promise(resolve => setTimeout(resolve, 3000));

console.log('📡 Sending initialize request...');

const initRequest = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: {
      name: "test-client",
      version: "1.0.0"
    }
  }
};

// Set up response handler
let responseReceived = false;
server.stdout.on('data', (data) => {
  const response = data.toString().trim();
  if (response.includes('"id":1')) {
    responseReceived = true;
    console.log('✅ Server responded successfully!');
    console.log('Response:', response);
    
    setTimeout(() => {
      server.kill();
      console.log('\n✅ MCP connectivity test passed - server responds without timeout');
      process.exit(0);
    }, 500);
  }
});

// Send the request
server.stdin.write(JSON.stringify(initRequest) + '\n');

// Timeout handler
setTimeout(() => {
  if (!responseReceived) {
    console.log('❌ Server did not respond within 10 seconds');
    server.kill();
    process.exit(1);
  }
}, 10000);

server.on('error', (error) => {
  console.log('❌ Server error:', error);
  process.exit(1);
});

server.on('exit', (code) => {
  if (code !== 0 && !responseReceived) {
    console.log(`❌ Server exited with code ${code}`);
    process.exit(1);
  }
});