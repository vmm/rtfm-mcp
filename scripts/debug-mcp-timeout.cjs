#!/usr/bin/env node

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

console.log('🔍 MCP Timeout Debugging Tool');
console.log('=============================\n');

// Step 1: Test basic server startup
console.log('1️⃣ Testing basic server startup...');
const serverPath = path.join(__dirname, '..', 'dist', 'index-enhanced.js');

function testServerStartup() {
  return new Promise((resolve, reject) => {
    console.log(`   Server path: ${serverPath}`);
    
    const server = spawn('node', [serverPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: path.join(__dirname, '..')
    });

    let stdoutData = '';
    let stderrData = '';
    let serverReady = false;

    const timeout = setTimeout(() => {
      if (!serverReady) {
        console.log('❌ Server startup timeout (30s)');
        console.log('\n📋 STDERR OUTPUT:');
        console.log(stderrData);
        console.log('\n📋 STDOUT OUTPUT:');
        console.log(stdoutData);
        server.kill();
        reject(new Error('Startup timeout'));
      }
    }, 30000);

    server.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });

    server.stderr.on('data', (data) => {
      const output = data.toString();
      stderrData += output;
      
      if (output.includes('Enhanced Audio Device MCP Server running on stdio')) {
        serverReady = true;
        clearTimeout(timeout);
        console.log('✅ Server started successfully!\n');
        
        // Kill server and resolve
        server.kill();
        resolve({ stdoutData, stderrData });
      }
    });

    server.on('error', (error) => {
      clearTimeout(timeout);
      console.log('❌ Server startup error:', error);
      reject(error);
    });

    server.on('close', (code) => {
      clearTimeout(timeout);
      if (!serverReady) {
        console.log(`❌ Server exited with code ${code} before ready`);
        console.log('\n📋 STDERR OUTPUT:');
        console.log(stderrData);
        console.log('\n📋 STDOUT OUTPUT:');
        console.log(stdoutData);
        reject(new Error(`Server exited with code ${code}`));
      }
    });
  });
}

// Step 2: Test exact Claude Desktop command
function testClaudeDesktopCommand() {
  return new Promise((resolve, reject) => {
    console.log('2️⃣ Testing exact Claude Desktop command...');
    console.log('   Command: node /Users/veli/code/automation/midi-mcp/dist/index-enhanced.js');
    console.log('   Environment: NODE_ENV=production');
    
    const server = spawn('node', ['/Users/veli/code/automation/midi-mcp/dist/index-enhanced.js'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NODE_ENV: 'production' },
      cwd: process.cwd() // Use current working directory (like Claude Desktop might)
    });

    let stdoutData = '';
    let stderrData = '';
    let serverReady = false;

    const timeout = setTimeout(() => {
      if (!serverReady) {
        console.log('❌ Claude Desktop command timeout (30s)');
        console.log('\n📋 STDERR OUTPUT:');
        console.log(stderrData);
        console.log('\n📋 STDOUT OUTPUT:');
        console.log(stdoutData);
        server.kill();
        reject(new Error('Claude Desktop command timeout'));
      }
    }, 30000);

    server.stdout.on('data', (data) => {
      stdoutData += data.toString();
    });

    server.stderr.on('data', (data) => {
      const output = data.toString();
      stderrData += output;
      
      if (output.includes('Enhanced Audio Device MCP Server running on stdio')) {
        serverReady = true;
        clearTimeout(timeout);
        console.log('✅ Claude Desktop command works!\n');
        
        // Test basic JSON-RPC
        testJsonRpc(server, resolve, reject);
      }
    });

    server.on('error', (error) => {
      clearTimeout(timeout);
      console.log('❌ Claude Desktop command error:', error);
      reject(error);
    });

    server.on('close', (code) => {
      clearTimeout(timeout);
      if (!serverReady) {
        console.log(`❌ Claude Desktop command exited with code ${code}`);
        console.log('\n📋 STDERR OUTPUT:');
        console.log(stderrData);
        console.log('\n📋 STDOUT OUTPUT:');
        console.log(stdoutData);
        reject(new Error(`Exited with code ${code}`));
      }
    });
  });
}

// Step 3: Test JSON-RPC communication
function testJsonRpc(server, resolve, reject) {
  console.log('3️⃣ Testing JSON-RPC communication...');
  
  let responses = '';
  
  const timeout = setTimeout(() => {
    console.log('❌ JSON-RPC timeout (10s)');
    console.log('\n📋 RESPONSES RECEIVED:');
    console.log(responses);
    server.kill();
    reject(new Error('JSON-RPC timeout'));
  }, 10000);

  server.stdout.on('data', (data) => {
    const output = data.toString();
    responses += output;
    console.log(`   Received: ${output.trim()}`);
    
    if (output.includes('"id":1')) {
      clearTimeout(timeout);
      console.log('✅ JSON-RPC communication works!\n');
      server.kill();
      resolve({ success: true, responses });
    }
  });

  // Send initialize request
  const initRequest = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: { roots: { listChanged: true }, sampling: {} },
      clientInfo: { name: "debug-client", version: "1.0.0" }
    }
  };

  console.log('   Sending initialize request...');
  server.stdin.write(JSON.stringify(initRequest) + '\n');
}

// Step 4: Test with minimal server
function createMinimalServer() {
  const minimalServerCode = `
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const server = new Server({
  name: "minimal-test-server",
  version: "1.0.0"
}, {
  capabilities: { tools: {} }
});

async function main() {
  try {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('🚀 Minimal test server running');
  } catch (error) {
    console.error('❌ Minimal server error:', error);
    process.exit(1);
  }
}

main();
`;

  const minimalPath = path.join(__dirname, 'minimal-test-server.mjs');
  fs.writeFileSync(minimalPath, minimalServerCode);
  return minimalPath;
}

function testMinimalServer() {
  return new Promise((resolve, reject) => {
    console.log('4️⃣ Testing minimal MCP server...');
    
    const minimalPath = createMinimalServer();
    
    const server = spawn('node', [minimalPath], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let serverReady = false;
    
    const timeout = setTimeout(() => {
      if (!serverReady) {
        console.log('❌ Minimal server timeout');
        server.kill();
        reject(new Error('Minimal server timeout'));
      }
    }, 10000);

    server.stderr.on('data', (data) => {
      const output = data.toString();
      if (output.includes('Minimal test server running')) {
        serverReady = true;
        clearTimeout(timeout);
        console.log('✅ Minimal server works!\n');
        server.kill();
        resolve();
      }
    });

    server.on('error', (error) => {
      clearTimeout(timeout);
      console.log('❌ Minimal server error:', error);
      reject(error);
    });
  });
}

// Run all tests
async function runDiagnostics() {
  try {
    await testServerStartup();
    await testClaudeDesktopCommand(); 
    await testMinimalServer();
    
    console.log('🎉 ALL TESTS PASSED!');
    console.log('\n💡 If Claude Desktop still times out, the issue is likely:');
    console.log('   1. Claude Desktop timeout settings (try increasing timeout)');
    console.log('   2. Claude Desktop working directory issues');
    console.log('   3. Claude Desktop process isolation');
    console.log('\n🔧 Try this Claude Desktop config:');
    console.log(JSON.stringify({
      "mcpServers": {
        "enhanced-audio-device-mcp": {
          "command": "node",
          "args": ["/Users/veli/code/automation/midi-mcp/dist/index-enhanced.js"],
          "env": { "NODE_ENV": "production" },
          "timeout": 60000
        }
      },
      "globalTimeout": 90000
    }, null, 2));
    
  } catch (error) {
    console.log('\n❌ DIAGNOSTICS FAILED:', error.message);
    console.log('\n🔧 TROUBLESHOOTING STEPS:');
    console.log('1. Check if server compiles: npm run build');
    console.log('2. Check file permissions: ls -la dist/index-enhanced.js');
    console.log('3. Check Node.js version: node --version');
    console.log('4. Test server manually: node dist/index-enhanced.js');
  }
}

runDiagnostics();