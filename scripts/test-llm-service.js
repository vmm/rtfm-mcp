#!/usr/bin/env node

/**
 * Test script to isolate LLM service and verify it's working correctly
 */

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { LLMService } from '../dist/llm/service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function main() {
  try {
    console.log('🔍 Testing LLM service directly...\n');

    // Load config
    const configPath = join(__dirname, '..', 'config', 'default.json');
    const config = JSON.parse(readFileSync(configPath, 'utf-8'));
    
    // Initialize LLM service
    const llmService = new LLMService(config);
    
    console.log('📊 LLM Service Configuration:');
    const modelInfo = llmService.getModelInfo();
    console.log(`   Primary model: ${modelInfo.primary}`);
    console.log(`   Local model: ${modelInfo.local || 'None'}`);
    console.log(`   Temperature: ${modelInfo.temperature}`);
    console.log(`   Max tokens: ${modelInfo.maxTokens}\n`);
    
    // Create mock chunks similar to what the vector search returns
    const mockChunks = [
      {
        id: 'test_chunk_0',
        content: 'LPK25 Wireless is a compact MIDI keyboard with 25 velocity-sensitive keys. It features Bluetooth connectivity for wireless operation.',
        metadata: {
          deviceId: 'midi-akai-lpk25-wireless',
          manualId: 'LPK25-Wireless-User-Guide',
          page: 1,
          chapter: '',
          section: 'Introduction',
          chunkIndex: 0,
          source: './data/manuals/local/LPK25-Wireless-User-Guide.pdf'
        },
        similarity: 0.85
      },
      {
        id: 'test_chunk_1',
        content: 'To pair LPK25 Wireless with your device, press and hold the Pair button until the LED starts blinking. Then connect via Bluetooth settings.',
        metadata: {
          deviceId: 'midi-akai-lpk25-wireless',
          manualId: 'LPK25-Wireless-User-Guide',
          page: 3,
          chapter: '',
          section: 'Setup',
          chunkIndex: 1,
          source: './data/manuals/local/LPK25-Wireless-User-Guide.pdf'
        },
        similarity: 0.82
      }
    ];
    
    console.log('📊 Test 1: Simple question with mock chunks...');
    const query = 'LPK25';
    
    try {
      console.log(`   Query: "${query}"`);
      console.log(`   Chunks: ${mockChunks.length} chunks provided`);
      console.log('   Calling LLM service...');
      
      const answer = await llmService.generateAnswer(query, mockChunks);
      
      console.log('✅ LLM service succeeded!');
      console.log(`   Answer: "${answer.substring(0, 200)}${answer.length > 200 ? '...' : ''}"`);
      console.log(`   Answer length: ${answer.length} characters\n`);
      
    } catch (error) {
      console.log('❌ LLM service failed!');
      console.log(`   Error: ${error.message}`);
      console.log(`   Error type: ${error.constructor.name}`);
      if (error.stack) {
        console.log(`   Stack trace: ${error.stack}`);
      }
      return;
    }
    
    console.log('📊 Test 2: Testing with empty chunks (edge case)...');
    
    try {
      const emptyAnswer = await llmService.generateAnswer(query, []);
      console.log('✅ Empty chunks test succeeded');
      console.log(`   Answer: "${emptyAnswer.substring(0, 100)}..."`);
    } catch (error) {
      console.log('❌ Empty chunks test failed');
      console.log(`   Error: ${error.message}`);
    }
    
    console.log('\n📊 Test 3: Testing connection...');
    
    try {
      const connectionTest = await llmService.testConnection();
      console.log('✅ Connection test results:');
      console.log(`   OpenAI: ${connectionTest.openai ? '✅ Working' : '❌ Failed'}`);
      console.log(`   Local: ${connectionTest.local ? '✅ Working' : '❌ Failed/Disabled'}`);
    } catch (error) {
      console.log('❌ Connection test failed');
      console.log(`   Error: ${error.message}`);
    }
    
    console.log('\n✅ LLM service test complete!');
    
  } catch (error) {
    console.error('❌ LLM service test failed:', error);
    if (error.message.includes('API key')) {
      console.log('\n💡 Make sure OPENAI_API_KEY environment variable is set');
    }
  }
}

// Run with environment variables
if (!process.env.OPENAI_API_KEY) {
  console.error('❌ OPENAI_API_KEY environment variable is required');
  process.exit(1);
}

main().catch(console.error);