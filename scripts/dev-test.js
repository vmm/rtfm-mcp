#!/usr/bin/env node

/**
 * Development Testing Script
 * Quick way to test the MIDI MCP server during development
 */

import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Check if we're in the right directory
const projectRoot = path.resolve(__dirname, '..');
const distPath = path.join(projectRoot, 'dist', 'index-enhanced.js');

console.log('🎵 MIDI MCP Development Tester');
console.log('================================');

// Check prerequisites
function checkPrerequisites() {
  console.log('\n📋 Checking prerequisites...');
  
  // Check if dist exists
  if (!fs.existsSync(distPath)) {
    console.error('❌ Build not found. Run: npm run build');
    process.exit(1);
  }
  console.log('✅ Build found');
  
  // Check for environment file
  const envPath = path.join(projectRoot, '.env');
  if (!fs.existsSync(envPath)) {
    console.log('⚠️  No .env file found. Creating template...');
    createEnvTemplate();
  } else {
    console.log('✅ Environment file found');
  }
  
  // Check Node version
  const nodeVersion = process.version;
  const majorVersion = parseInt(nodeVersion.slice(1).split('.')[0]);
  if (majorVersion < 18) {
    console.error(`❌ Node.js ${nodeVersion} is too old. Need Node 18+`);
    process.exit(1);
  }
  console.log(`✅ Node.js ${nodeVersion}`);
}

function createEnvTemplate() {
  const envTemplate = `# MIDI MCP Server Environment Configuration
# Copy this file to .env and fill in your API keys

# Required: Choose at least one LLM provider
OPENAI_API_KEY=your_openai_key_here
ANTHROPIC_API_KEY=your_anthropic_key_here

# Optional: Performance Configuration
CACHE_DIR=./cache
CACHE_MEMORY_LIMIT=104857600
CACHE_DEFAULT_TTL=3600000
ENABLE_PERFORMANCE_MONITORING=true
SLOW_OPERATION_THRESHOLD=1000
MAX_CONCURRENT_OPERATIONS=5

# Optional: User Experience
ENABLE_INTERACTIVE_PROMPTS=true
ENABLE_PROGRESS_REPORTING=true

# Optional: Development
LOG_LEVEL=info
NODE_ENV=development
`;

  const envPath = path.join(projectRoot, '.env.template');
  fs.writeFileSync(envPath, envTemplate);
  console.log(`📝 Created ${envPath}`);
  console.log('   Copy to .env and add your API keys');
}

// Test server startup
function testServerStartup() {
  return new Promise((resolve, reject) => {
    console.log('\n🚀 Testing server startup...');
    
    const server = spawn('node', [distPath], {
      cwd: projectRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, LOG_LEVEL: 'info' }
    });
    
    let output = '';
    let errorOutput = '';
    
    server.stdout.on('data', (data) => {
      output += data.toString();
      process.stdout.write(data);
    });
    
    server.stderr.on('data', (data) => {
      errorOutput += data.toString();
      process.stderr.write(data);
    });
    
    // Give server time to start
    setTimeout(() => {
      server.kill('SIGTERM');
      
      if (output.includes('Enhanced MIDI MCP Server listening')) {
        console.log('\n✅ Server startup successful!');
        resolve(true);
      } else {
        console.log('\n❌ Server startup failed');
        console.log('Error output:', errorOutput);
        resolve(false);
      }
    }, 5000);
    
    server.on('error', (err) => {
      console.error('❌ Failed to start server:', err.message);
      reject(err);
    });
  });
}

// Test MCP communication
function testMCPCommunication() {
  return new Promise((resolve) => {
    console.log('\n🔌 Testing MCP communication...');
    
    const server = spawn('node', [distPath], {
      cwd: projectRoot,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, LOG_LEVEL: 'error' }
    });
    
    // Send MCP initialize message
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
    
    let response = '';
    
    server.stdout.on('data', (data) => {
      response += data.toString();
    });
    
    server.stderr.on('data', (data) => {
      // Ignore stderr for this test
    });
    
    setTimeout(() => {
      server.kill('SIGTERM');
      
      if (response.includes('"result"') && response.includes('"capabilities"')) {
        console.log('✅ MCP communication successful!');
        console.log('📋 Available tools detected');
        resolve(true);
      } else {
        console.log('❌ MCP communication failed');
        console.log('Response:', response);
        resolve(false);
      }
    }, 3000);
    
    // Send the initialize message
    setTimeout(() => {
      server.stdin.write(initMessage);
    }, 1000);
  });
}

// Main test function
async function runTests() {
  try {
    checkPrerequisites();
    
    const startupSuccess = await testServerStartup();
    if (!startupSuccess) {
      console.log('\n❌ Server startup test failed. Check your configuration.');
      process.exit(1);
    }
    
    const mcpSuccess = await testMCPCommunication();
    if (!mcpSuccess) {
      console.log('\n⚠️  MCP communication test failed. Server starts but MCP protocol may have issues.');
    }
    
    console.log('\n🎉 Development testing complete!');
    console.log('\n📖 Next steps:');
    console.log('   1. Configure your LLM client to point to:', distPath);
    console.log('   2. Try commands like:');
    console.log('      - "Can you discover any MIDI devices?"');
    console.log('      - "Find the manual for Roland Jupiter-8"');
    console.log('      - "How do I set up MIDI channels?"');
    console.log('\n📚 See TESTING-GUIDE.md for detailed instructions');
    
  } catch (error) {
    console.error('\n💥 Test failed:', error.message);
    process.exit(1);
  }
}

// Handle command line arguments
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`
Usage: npm run dev-test [options]

Options:
  --help, -h     Show this help message
  
This script:
  1. Checks prerequisites (Node version, build, etc.)
  2. Creates .env template if needed
  3. Tests server startup
  4. Tests MCP protocol communication
  5. Provides next steps for LLM client configuration

Examples:
  npm run dev-test              # Run all tests
  node scripts/dev-test.js      # Direct execution
`);
  process.exit(0);
}

// Run the tests
runTests();