#!/usr/bin/env node

/**
 * Test to verify all MCP tools are properly advertised
 */

import { spawn } from 'child_process';

console.log('🛠️  Testing MCP Tools List...\n');

const server = spawn('node', ['dist/index-enhanced.js'], {
  stdio: ['pipe', 'pipe', 'inherit'],
  cwd: process.cwd()
});

// Wait for server startup
console.log('⏳ Waiting for server startup...');
await new Promise(resolve => setTimeout(resolve, 3000));

console.log('📋 Requesting tools list...');

const toolsRequest = {
  jsonrpc: "2.0",
  id: 1,
  method: "tools/list",
  params: {}
};

// Set up response handler
let responseReceived = false;
server.stdout.on('data', (data) => {
  const response = data.toString().trim();
  if (response.includes('"id":1')) {
    responseReceived = true;
    try {
      const parsed = JSON.parse(response);
      console.log('✅ Tools list received successfully!');
      
      if (parsed.result && parsed.result.tools) {
        const tools = parsed.result.tools;
        console.log(`\n📊 Found ${tools.length} tools:`);
        
        // Group tools by category
        const categories = {
          'device': [],
          'manual': [],
          'rag': [],
          'cache': [],
          'performance': [],
          'discovery': [],
          'user': [],
          'system': [],
          'vector': [],
          'embedding': [],
          'monitor': [],
          'config': []
        };
        
        tools.forEach(tool => {
          const category = tool.name.split('.')[0];
          if (categories[category]) {
            categories[category].push(tool.name);
          } else {
            categories['other'] = categories['other'] || [];
            categories['other'].push(tool.name);
          }
        });
        
        // Display tools by category
        Object.entries(categories).forEach(([category, toolNames]) => {
          if (toolNames.length > 0) {
            console.log(`\n🔧 ${category.toUpperCase()} (${toolNames.length}):`);
            toolNames.forEach(name => console.log(`   • ${name}`));
          }
        });
        
        // Check for Phase 4 specific tools
        const phase4Tools = [
          'cache.stats', 'cache.clear', 'performance.stats',
          'discovery.background', 'system.health', 'system.optimize',
          'manual.discover', 'manual.bulkFetch', 'rag.batchQuery'
        ];
        
        const foundPhase4 = phase4Tools.filter(tool => 
          tools.some(t => t.name === tool)
        );
        
        console.log(`\n✨ Phase 4 Tools Found: ${foundPhase4.length}/${phase4Tools.length}`);
        foundPhase4.forEach(tool => console.log(`   ✅ ${tool}`));
        
        const missingPhase4 = phase4Tools.filter(tool => 
          !tools.some(t => t.name === tool)
        );
        
        if (missingPhase4.length > 0) {
          console.log(`\n❌ Missing Phase 4 Tools: ${missingPhase4.length}`);
          missingPhase4.forEach(tool => console.log(`   ❌ ${tool}`));
        }
        
        if (tools.length >= 30) {
          console.log(`\n🎉 SUCCESS: Enhanced server advertising ${tools.length} tools!`);
        } else {
          console.log(`\n⚠️  WARNING: Expected 30+ tools, got ${tools.length}`);
        }
        
      } else {
        console.log('❌ No tools found in response');
        console.log('Response:', response);
      }
    } catch (e) {
      console.log('❌ Failed to parse response:', e.message);
      console.log('Raw response:', response);
    }
    
    setTimeout(() => {
      server.kill();
      console.log('\n✅ Tools list test completed');
      process.exit(0);
    }, 500);
  }
});

// Send the request
server.stdin.write(JSON.stringify(toolsRequest) + '\n');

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