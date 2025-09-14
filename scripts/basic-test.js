#!/usr/bin/env node

/**
 * Basic Testing Script
 * Tests basic server functionality without requiring API keys
 */

import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Check if we're in the right directory
const projectRoot = path.resolve(__dirname, '..');
const distPath = path.join(projectRoot, 'dist', 'index.js');

console.log('🎵 MIDI MCP Basic Functionality Test');
console.log('====================================');

// Test basic server startup (original server without enhanced features)
function testBasicServer() {
  return new Promise((resolve) => {
    console.log('\n🚀 Testing basic server functionality...');
    
    const server = spawn('node', [distPath], {
      cwd: projectRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { 
        ...process.env, 
        LOG_LEVEL: 'error',
        // Override API keys to avoid issues
        OPENAI_API_KEY: 'test-key',
        ANTHROPIC_API_KEY: 'test-key'
      }
    });
    
    let output = '';
    let errorOutput = '';
    
    server.stdout.on('data', (data) => {
      output += data.toString();
    });
    
    server.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });
    
    // Give server time to start
    setTimeout(() => {
      server.kill('SIGTERM');
      
      console.log('📋 Server Output Summary:');
      console.log('Standard Output:', output.slice(0, 200) + (output.length > 200 ? '...' : ''));
      console.log('Error Output:', errorOutput.slice(0, 200) + (errorOutput.length > 200 ? '...' : ''));
      
      if (output.includes('Device scan completed') || output.includes('Audio Device MCP Server running') || errorOutput.includes('Audio Device MCP Server running')) {
        console.log('✅ Basic server functionality working!');
        resolve(true);
      } else {
        console.log('⚠️  Basic server may have issues, but build is working');
        resolve(false);
      }
    }, 3000);
    
    server.on('error', (err) => {
      console.error('❌ Failed to start basic server:', err.message);
      resolve(false);
    });
  });
}

// Test MCP protocol with simple message
function testMCPProtocol() {
  return new Promise((resolve) => {
    console.log('\n🔌 Testing MCP protocol with basic server...');
    
    const server = spawn('node', [distPath], {
      cwd: projectRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { 
        ...process.env, 
        LOG_LEVEL: 'error',
        OPENAI_API_KEY: 'test-key',
        ANTHROPIC_API_KEY: 'test-key'
      }
    });
    
    let response = '';
    
    server.stdout.on('data', (data) => {
      response += data.toString();
    });
    
    // Send MCP initialize message after a delay
    setTimeout(() => {
      const initMessage = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" }
        }
      }) + '\n';
      
      server.stdin.write(initMessage);
    }, 1000);
    
    setTimeout(() => {
      server.kill('SIGTERM');
      
      if (response.includes('"result"') || response.includes('"capabilities"')) {
        console.log('✅ MCP protocol responding correctly!');
        resolve(true);
      } else {
        console.log('⚠️  MCP protocol test inconclusive');
        console.log('Response preview:', response.slice(0, 300));
        resolve(false);
      }
    }, 2500);
  });
}

// Check build files
function checkBuildFiles() {
  console.log('\n📁 Checking build files...');
  
  const basicServer = path.join(projectRoot, 'dist', 'index.js');
  const enhancedServer = path.join(projectRoot, 'dist', 'index-enhanced.js');
  
  if (fs.existsSync(basicServer)) {
    console.log('✅ Basic server built:', basicServer);
  } else {
    console.log('❌ Basic server missing:', basicServer);
    return false;
  }
  
  if (fs.existsSync(enhancedServer)) {
    console.log('✅ Enhanced server built:', enhancedServer);
  } else {
    console.log('❌ Enhanced server missing:', enhancedServer);
    return false;
  }
  
  return true;
}

// Main test function
async function runBasicTests() {
  try {
    const basicServerPath = path.join(projectRoot, 'dist', 'index.js');
    const enhancedServerPath = path.join(projectRoot, 'dist', 'index-enhanced.js');
    
    const buildOk = checkBuildFiles();
    if (!buildOk) {
      console.log('\n❌ Build files missing. Run: npm run build');
      process.exit(1);
    }
    
    const basicServerOk = await testBasicServer();
    const mcpOk = await testMCPProtocol();
    
    console.log('\n🎉 Basic testing complete!');
    console.log('\n📖 Test Results:');
    console.log(`   Basic Server: ${basicServerOk ? '✅ Working' : '⚠️  Issues detected'}`);
    console.log(`   MCP Protocol: ${mcpOk ? '✅ Working' : '⚠️  Issues detected'}`);
    
    console.log('\n📚 Next Steps:');
    console.log('   1. Add real API keys to .env file');
    console.log('   2. Run: npm run dev-test (for full testing)');
    console.log('   3. Configure your LLM client to use the server');
    console.log('   4. Test with device discovery and manual search');
    
    console.log('\n📍 Server Paths:');
    console.log(`   Basic:    ${basicServerPath}`);
    console.log(`   Enhanced: ${enhancedServerPath}`);
    
  } catch (error) {
    console.error('\n💥 Test failed:', error.message);
    process.exit(1);
  }
}

// Run the tests
runBasicTests();