#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

console.log('📊 MCP Server Log Monitor');
console.log('=========================');
console.log('This tool monitors server logs in real-time during MCP connections\n');

const projectRoot = path.join(__dirname, '..');
const logDir = path.join(projectRoot, 'logs');
const serverPath = path.join(projectRoot, 'dist', 'index-enhanced.js');

// Ensure log directory exists
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const logFile = path.join(logDir, 'mcp-monitor.log');

function timestamp() {
  return new Date().toISOString();
}

function log(message) {
  const logMessage = `[${timestamp()}] ${message}`;
  console.log(logMessage);
  fs.appendFileSync(logFile, logMessage + '\n');
}

function clearLogFile() {
  if (fs.existsSync(logFile)) {
    fs.writeFileSync(logFile, '');
  }
}

function monitorServerProcess() {
  log('🚀 Starting server monitoring...');
  log(`Server path: ${serverPath}`);
  log(`Working directory: ${projectRoot}`);
  log(`Log file: ${logFile}`);
  log('');

  const server = spawn('node', [serverPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    cwd: projectRoot,
    env: { ...process.env, NODE_ENV: 'development', DEBUG: 'true' }
  });

  let isReady = false;
  let messageCount = 0;

  server.stdout.on('data', (data) => {
    const output = data.toString().trim();
    if (output) {
      messageCount++;
      log(`📤 STDOUT #${messageCount}: ${output}`);
      
      // Try to parse as JSON-RPC
      try {
        const parsed = JSON.parse(output);
        if (parsed.jsonrpc) {
          log(`   ✅ Valid JSON-RPC: method="${parsed.method || 'response'}", id=${parsed.id}`);
        }
      } catch (e) {
        log(`   ⚠️  Not JSON-RPC format`);
      }
    }
  });

  server.stderr.on('data', (data) => {
    const output = data.toString().trim();
    if (output) {
      log(`📋 STDERR: ${output}`);
      
      if (output.includes('Enhanced Audio Device MCP Server running on stdio')) {
        isReady = true;
        log('✅ SERVER IS READY - Can now connect from Claude Desktop');
        log('');
        log('📋 Next steps:');
        log('   1. Keep this monitor running');
        log('   2. Open Claude Desktop');
        log('   3. Try to use the MIDI server');
        log('   4. Watch the logs below for any activity');
        log('');
      }
    }
  });

  server.on('close', (code, signal) => {
    log(`🛑 Server closed - code: ${code}, signal: ${signal}`);
    
    if (code === 0) {
      log('✅ Clean shutdown');
    } else {
      log(`❌ Unexpected shutdown with code ${code}`);
    }
  });

  server.on('error', (error) => {
    log(`❌ Server error: ${error.message}`);
  });

  // Send periodic pings to test responsiveness
  let pingInterval;
  
  setTimeout(() => {
    if (isReady) {
      log('🏓 Starting periodic ping tests...');
      
      pingInterval = setInterval(() => {
        const ping = {
          jsonrpc: "2.0",
          id: Date.now(),
          method: "ping",
          params: {}
        };
        
        log(`🏓 Sending ping: ${JSON.stringify(ping)}`);
        server.stdin.write(JSON.stringify(ping) + '\n');
      }, 30000); // Every 30 seconds
    }
  }, 5000);

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    log('');
    log('👋 Shutting down monitor...');
    
    if (pingInterval) {
      clearInterval(pingInterval);
    }
    
    server.kill('SIGTERM');
    
    setTimeout(() => {
      log('📊 Monitor session complete');
      log(`📄 Full log saved to: ${logFile}`);
      process.exit(0);
    }, 1000);
  });

  return server;
}

function showInstructions() {
  console.log('📋 MONITORING INSTRUCTIONS:');
  console.log('');
  console.log('1. This script will start the MCP server and monitor all communication');
  console.log('2. Keep this running while testing Claude Desktop connectivity');
  console.log('3. All logs are saved to: logs/mcp-monitor.log');
  console.log('4. Press Ctrl+C to stop monitoring');
  console.log('');
  console.log('🔍 WHAT TO LOOK FOR:');
  console.log('- Server startup messages');
  console.log('- JSON-RPC communication from Claude Desktop');
  console.log('- Error messages or timeouts');
  console.log('- Unexpected shutdowns');
  console.log('');
  console.log('⏳ Starting in 3 seconds...');
}

// Main execution
clearLogFile();
showInstructions();

setTimeout(() => {
  monitorServerProcess();
}, 3000);