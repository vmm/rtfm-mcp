#!/usr/bin/env node

const { spawn } = require('child_process');
const path = require('path');

console.log('🔍 MCP Connection Diagnostic Tool');
console.log('================================\n');

// Test 1: Check if server starts properly
console.log('1️⃣ Testing server startup...');
const serverPath = path.join(__dirname, '..', 'dist', 'index-enhanced.js');
console.log(`   Server path: ${serverPath}`);

const server = spawn('node', [serverPath], {
  stdio: ['pipe', 'pipe', 'pipe'],
  cwd: path.join(__dirname, '..')
});

let serverReady = false;
let initTimeout;

// Set a timeout for server initialization
initTimeout = setTimeout(() => {
  if (!serverReady) {
    console.log('❌ Server initialization timeout (>10s)');
    server.kill();
    process.exit(1);
  }
}, 10000);

server.stdout.on('data', (data) => {
  const output = data.toString();
  console.log(`   Server stdout: ${output.trim()}`);
});

server.stderr.on('data', (data) => {
  const output = data.toString();
  console.log(`   Server stderr: ${output.trim()}`);
  
  if (output.includes('Enhanced Audio Device MCP Server running on stdio')) {
    serverReady = true;
    clearTimeout(initTimeout);
    console.log('✅ Server started successfully!\n');
    
    // Test 2: Send MCP initialization
    console.log('2️⃣ Testing MCP protocol initialization...');
    testMCPInit();
  }
});

server.on('close', (code) => {
  console.log(`   Server process exited with code ${code}`);
});

function testMCPInit() {
  const initMessage = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {
        roots: {
          listChanged: true
        },
        sampling: {}
      },
      clientInfo: {
        name: "test-client",
        version: "1.0.0"
      }
    }
  };

  console.log('   Sending initialize request...');
  server.stdin.write(JSON.stringify(initMessage) + '\n');

  // Set up response timeout
  const responseTimeout = setTimeout(() => {
    console.log('❌ No response to initialize request (timeout 5s)');
    server.kill();
    process.exit(1);
  }, 5000);

  // Listen for response
  server.stdout.on('data', (data) => {
    const output = data.toString().trim();
    if (output.startsWith('{')) {
      try {
        const response = JSON.parse(output);
        clearTimeout(responseTimeout);
        console.log('✅ Received MCP response!');
        console.log(`   Response: ${JSON.stringify(response, null, 2)}`);
        
        if (response.id === 1 && response.result) {
          console.log('\n3️⃣ Testing tools list...');
          testToolsList();
        } else {
          console.log('❌ Invalid initialize response');
          server.kill();
        }
      } catch (e) {
        console.log(`   Non-JSON output: ${output}`);
      }
    }
  });
}

function testToolsList() {
  const toolsMessage = {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {}
  };

  console.log('   Requesting tools list...');
  server.stdin.write(JSON.stringify(toolsMessage) + '\n');

  // Set up response timeout
  const responseTimeout = setTimeout(() => {
    console.log('❌ No response to tools/list request (timeout 5s)');
    server.kill();
    process.exit(1);
  }, 5000);

  // Listen for tools response
  const responseHandler = (data) => {
    const output = data.toString().trim();
    if (output.startsWith('{')) {
      try {
        const response = JSON.parse(output);
        if (response.id === 2) {
          clearTimeout(responseTimeout);
          server.stdout.removeListener('data', responseHandler);
          
          console.log('✅ Received tools list response!');
          console.log(`   Tools count: ${response.result?.tools?.length || 0}`);
          
          if (response.result?.tools?.length > 0) {
            console.log(`   Sample tools: ${response.result.tools.slice(0, 3).map(t => t.name).join(', ')}...`);
            console.log('\n🎉 MCP CONNECTION TEST PASSED!');
            console.log('✅ Server starts correctly');
            console.log('✅ MCP protocol works');
            console.log('✅ Tools are advertised');
            console.log('\n💡 The issue is likely in Claude Desktop client configuration or timeout settings.');
          } else {
            console.log('❌ No tools advertised');
          }
          
          server.kill();
        }
      } catch (e) {
        // Ignore non-JSON output
      }
    }
  };

  server.stdout.on('data', responseHandler);
}

// Handle cleanup
process.on('SIGINT', () => {
  if (server) {
    server.kill();
  }
  process.exit(0);
});