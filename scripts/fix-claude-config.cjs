#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');

console.log('🔧 Claude Desktop Configuration Fix Tool');
console.log('=======================================');
console.log('');

const projectRoot = path.resolve(__dirname, '..');
const serverPath = path.join(projectRoot, 'dist', 'index-enhanced.js');

// Check if server is built
if (!fs.existsSync(serverPath)) {
  console.log('❌ Server not built! Building now...');
  const { execSync } = require('child_process');
  try {
    execSync('npm run build', { cwd: projectRoot, stdio: 'inherit' });
    console.log('✅ Server built successfully');
  } catch (error) {
    console.log('❌ Build failed:', error.message);
    process.exit(1);
  }
}

const configPath = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');

console.log(`📁 Config path: ${configPath}`);
console.log(`🏗️  Server path: ${serverPath}`);
console.log('');

// Create readline interface
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function question(prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

async function main() {
  let existingConfig = {};
  
  // Check if config exists
  if (fs.existsSync(configPath)) {
    console.log('✅ Claude Desktop config file found');
    
    try {
      const configContent = fs.readFileSync(configPath, 'utf8');
      existingConfig = JSON.parse(configContent);
      
      console.log('📄 Current config:');
      console.log(JSON.stringify(existingConfig, null, 2));
      console.log('');
      
      // Check for existing MIDI server config
      if (existingConfig.mcpServers && existingConfig.mcpServers['midi-mcp']) {
        console.log('⚠️  MIDI MCP server already configured');
        const currentServer = existingConfig.mcpServers['midi-mcp'];
        console.log(`   Command: ${currentServer.command}`);
        console.log(`   Args: ${JSON.stringify(currentServer.args)}`);
        
        const answer = await question('Do you want to update the existing configuration? (y/n): ');
        if (answer.toLowerCase() !== 'y') {
          console.log('👋 Exiting without changes');
          rl.close();
          return;
        }
      }
      
    } catch (error) {
      console.log(`⚠️  Error reading existing config: ${error.message}`);
      console.log('📝 Will create new configuration');
    }
  } else {
    console.log('📝 No existing config found - will create new one');
    
    // Ensure directory exists
    const configDir = path.dirname(configPath);
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true });
      console.log(`📁 Created config directory: ${configDir}`);
    }
  }
  
  // Prepare the new configuration
  if (!existingConfig.mcpServers) {
    existingConfig.mcpServers = {};
  }
  
  existingConfig.mcpServers['midi-mcp'] = {
    command: "node",
    args: [serverPath],
    env: {
      NODE_ENV: "production"
    }
  };
  
  console.log('');
  console.log('🎯 New configuration:');
  console.log(JSON.stringify(existingConfig, null, 2));
  console.log('');
  
  const confirm = await question('Save this configuration? (y/n): ');
  
  if (confirm.toLowerCase() === 'y') {
    try {
      fs.writeFileSync(configPath, JSON.stringify(existingConfig, null, 2));
      console.log('✅ Configuration saved successfully!');
      console.log('');
      console.log('📋 NEXT STEPS:');
      console.log('1. Completely close Claude Desktop (Cmd+Q on Mac)');
      console.log('2. Wait 5 seconds');
      console.log('3. Restart Claude Desktop');
      console.log('4. Try using the MIDI MCP server');
      console.log('');
      console.log('🔍 If issues persist, run: npm run debug:monitor');
      
    } catch (error) {
      console.log(`❌ Error saving configuration: ${error.message}`);
    }
  } else {
    console.log('👋 Configuration not saved');
  }
  
  rl.close();
}

main().catch(console.error);