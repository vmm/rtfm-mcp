#!/usr/bin/env node

const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

console.log('🔧 Manual MCP Testing Tool');
console.log('==========================');
console.log('This tool lets you manually send JSON-RPC messages to test the server\n');

const serverPath = path.join(__dirname, '..', 'dist', 'index-enhanced.js');
console.log(`Starting server: ${serverPath}\n`);

const server = spawn('node', [serverPath], {
  stdio: ['pipe', 'pipe', 'pipe'],
  cwd: path.join(__dirname, '..')
});

let messageId = 1;

// Set up readline for user input
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

// Monitor server output
server.stdout.on('data', (data) => {
  const output = data.toString().trim();
  console.log(`📤 SERVER RESPONSE: ${output}`);
});

server.stderr.on('data', (data) => {
  const output = data.toString().trim();
  console.log(`📋 SERVER LOG: ${output}`);
  
  if (output.includes('Enhanced Audio Device MCP Server running on stdio')) {
    console.log('\n✅ Server is ready! You can now send JSON-RPC commands.');
    showHelp();
    promptUser();
  }
});

server.on('close', (code) => {
  console.log(`\n🛑 Server closed with code: ${code}`);
  process.exit(0);
});

server.on('error', (error) => {
  console.log(`\n❌ Server error: ${error}`);
  process.exit(1);
});

function showHelp() {
  console.log('\n📚 AVAILABLE COMMANDS:');
  console.log('  init       - Send initialize request');
  console.log('  tools      - List available tools');
  console.log('  device     - List devices');
  console.log('  health     - Check system health');
  console.log('  custom     - Send custom JSON-RPC message');
  console.log('  help       - Show this help');
  console.log('  quit       - Exit\n');
}

function promptUser() {
  rl.question('Enter command (or "help"): ', (input) => {
    handleCommand(input.trim().toLowerCase());
  });
}

function handleCommand(command) {
  switch (command) {
    case 'init':
      sendInitialize();
      break;
    case 'tools':
      sendToolsList();
      break;
    case 'device':
      sendDeviceList();
      break;
    case 'health':
      sendSystemHealth();
      break;
    case 'custom':
      promptCustomMessage();
      break;
    case 'help':
      showHelp();
      promptUser();
      break;
    case 'quit':
    case 'exit':
      console.log('👋 Goodbye!');
      server.kill();
      process.exit(0);
      break;
    default:
      console.log('❓ Unknown command. Type "help" for available commands.');
      promptUser();
  }
}

function sendMessage(message) {
  const jsonMessage = JSON.stringify(message);
  console.log(`📥 SENDING: ${jsonMessage}`);
  server.stdin.write(jsonMessage + '\n');
  
  setTimeout(() => {
    promptUser();
  }, 1000);
}

function sendInitialize() {
  sendMessage({
    jsonrpc: "2.0",
    id: messageId++,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {
        roots: { listChanged: true },
        sampling: {}
      },
      clientInfo: {
        name: "manual-test-client",
        version: "1.0.0"
      }
    }
  });
}

function sendToolsList() {
  sendMessage({
    jsonrpc: "2.0",
    id: messageId++,
    method: "tools/list",
    params: {}
  });
}

function sendDeviceList() {
  sendMessage({
    jsonrpc: "2.0",
    id: messageId++,
    method: "tools/call",
    params: {
      name: "device.list",
      arguments: {}
    }
  });
}

function sendSystemHealth() {
  sendMessage({
    jsonrpc: "2.0",
    id: messageId++,
    method: "tools/call",
    params: {
      name: "system.health",
      arguments: {}
    }
  });
}

function promptCustomMessage() {
  rl.question('Enter JSON-RPC message: ', (input) => {
    try {
      const message = JSON.parse(input);
      if (!message.id) {
        message.id = messageId++;
      }
      sendMessage(message);
    } catch (error) {
      console.log(`❌ Invalid JSON: ${error.message}`);
      promptUser();
    }
  });
}

// Handle Ctrl+C
process.on('SIGINT', () => {
  console.log('\n👋 Goodbye!');
  server.kill();
  process.exit(0);
});

console.log('⏳ Starting server...');