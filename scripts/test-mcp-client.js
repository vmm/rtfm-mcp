#!/usr/bin/env node

/**
 * Simple MCP client to test the enhanced server
 */

import { spawn } from 'child_process';

console.log('🧪 Testing Enhanced MCP Server...\n');

// Start the server
const server = spawn('node', ['dist/index-enhanced.js'], {
  stdio: ['pipe', 'pipe', 'inherit'],
  cwd: process.cwd()
});

let serverOutput = '';
server.stdout.on('data', (data) => {
  serverOutput += data.toString();
});

// Wait for server to be ready
await new Promise(resolve => setTimeout(resolve, 2000));

console.log('📡 Sending MCP initialize request...');

// Send MCP initialize request
const initRequest = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {
      roots: {
        listChanged: true
      }
    },
    clientInfo: {
      name: "test-client",
      version: "1.0.0"
    }
  }
};

server.stdin.write(JSON.stringify(initRequest) + '\n');

// Wait for response
let response = '';
const timeout = setTimeout(() => {
  console.log('❌ Server did not respond within 5 seconds');
  server.kill();
  process.exit(1);
}, 5000);

server.stdout.on('data', (data) => {
  response += data.toString();
  const lines = response.split('\n');
  
  for (const line of lines) {
    if (line.trim()) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.id === 1) {
          clearTimeout(timeout);
          console.log('✅ Server responded successfully!');
          console.log('Response:', JSON.stringify(parsed, null, 2));
          
          // Test a simple tool call
          console.log('\n📋 Testing device.list tool...');
          const toolRequest = {
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: {
              name: "device.list",
              arguments: {}
            }
          };
          
          server.stdin.write(JSON.stringify(toolRequest) + '\n');
          
          // Wait for tool response
          setTimeout(() => {
            server.kill();
            console.log('\n✅ MCP Server test completed');
            process.exit(0);
          }, 2000);
          
          return;
        }
      } catch (e) {
        // Not JSON, continue
      }
    }
  }
});

server.on('error', (error) => {
  console.log('❌ Server error:', error);
  process.exit(1);
});

server.on('exit', (code) => {
  if (code !== 0) {
    console.log(`❌ Server exited with code ${code}`);
    console.log('Server output:', serverOutput);
  }
});