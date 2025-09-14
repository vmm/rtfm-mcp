#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const os = require('os');

console.log('🔍 Claude Desktop Configuration Diagnostic');
console.log('==========================================');
console.log('');

const projectRoot = path.resolve(__dirname, '..');
const serverPath = path.join(projectRoot, 'dist', 'index-enhanced.js');

console.log('📋 PROJECT INFORMATION:');
console.log(`Project Root: ${projectRoot}`);
console.log(`Server Path: ${serverPath}`);
console.log(`Server Exists: ${fs.existsSync(serverPath) ? '✅' : '❌'}`);
console.log('');

// Check potential Claude Desktop config locations
const configPaths = [
  path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
  path.join(os.homedir(), '.config', 'claude', 'claude_desktop_config.json'),
  path.join(os.homedir(), 'AppData', 'Roaming', 'Claude', 'claude_desktop_config.json'),
];

console.log('🔍 SEARCHING FOR CLAUDE DESKTOP CONFIG:');
let configFound = false;
let activeConfig = null;

for (const configPath of configPaths) {
  const exists = fs.existsSync(configPath);
  console.log(`${exists ? '✅' : '❌'} ${configPath}`);
  
  if (exists && !configFound) {
    configFound = true;
    activeConfig = configPath;
    
    try {
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      console.log('');
      console.log('📄 CURRENT CONFIG CONTENT:');
      console.log(JSON.stringify(config, null, 2));
      
      // Analyze the config
      console.log('');
      console.log('🔍 CONFIG ANALYSIS:');
      
      if (!config.mcpServers) {
        console.log('❌ No mcpServers section found');
      } else {
        console.log('✅ mcpServers section exists');
        
        const serverNames = Object.keys(config.mcpServers);
        console.log(`   Servers configured: ${serverNames.length}`);
        
        serverNames.forEach(name => {
          const server = config.mcpServers[name];
          console.log(`   
📡 Server: ${name}`);
          console.log(`      Command: ${server.command || 'NOT SET'}`);
          console.log(`      Args: ${JSON.stringify(server.args || [])}`);
          
          if (server.args && server.args.length > 0) {
            const serverFilePath = server.args[0];
            const isAbsolute = path.isAbsolute(serverFilePath);
            const fileExists = fs.existsSync(serverFilePath);
            
            console.log(`      Path Type: ${isAbsolute ? 'Absolute ✅' : 'Relative ⚠️'}`);
            console.log(`      File Exists: ${fileExists ? '✅' : '❌'}`);
            
            if (!fileExists && isAbsolute) {
              console.log(`      ❌ File not found: ${serverFilePath}`);
            }
            if (!isAbsolute) {
              console.log(`      ⚠️  Relative path may cause issues`);
            }
          }
          
          if (server.env) {
            console.log(`      Environment: ${JSON.stringify(server.env)}`);
          }
        });
      }
      
    } catch (error) {
      console.log(`❌ Error reading config: ${error.message}`);
    }
  }
}

if (!configFound) {
  console.log('');
  console.log('❌ NO CLAUDE DESKTOP CONFIG FOUND!');
  console.log('');
  console.log('📋 You need to create a config file at one of these locations:');
  configPaths.forEach(p => console.log(`   ${p}`));
}

console.log('');
console.log('🎯 RECOMMENDED CONFIG:');

const recommendedConfig = {
  mcpServers: {
    "midi-mcp": {
      command: "node",
      args: [serverPath],
      env: {
        NODE_ENV: "production"
      }
    }
  }
};

console.log(JSON.stringify(recommendedConfig, null, 2));

console.log('');
console.log('📝 CONFIGURATION STEPS:');
console.log('1. Copy the recommended config above');
console.log('2. Save it to your Claude Desktop config file');
console.log('3. Restart Claude Desktop completely');
console.log('4. Try connecting to the MIDI server again');

// Check if server is built
console.log('');
console.log('🏗️  BUILD STATUS:');
if (!fs.existsSync(serverPath)) {
  console.log('❌ Server not built! Run: npm run build');
} else {
  const stats = fs.statSync(serverPath);
  console.log(`✅ Server built: ${stats.mtime.toISOString()}`);
}

// Check for common issues
console.log('');
console.log('🔧 COMMON ISSUES TO CHECK:');
console.log('1. Ensure Claude Desktop is completely closed and restarted after config changes');
console.log('2. Use absolute paths in the config (relative paths often fail)');
console.log('3. Verify the server file exists and is executable');
console.log('4. Check that Node.js is in the system PATH');
console.log('5. Make sure no other MCP servers are conflicting');

if (activeConfig) {
  console.log('');
  console.log(`📁 Active config file: ${activeConfig}`);
  console.log('💡 You can edit this file to update the configuration');
}