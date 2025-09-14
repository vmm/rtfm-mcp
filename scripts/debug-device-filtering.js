#!/usr/bin/env node

/**
 * Debug script to investigate device filtering issue in ChromaDB
 */

import { ChromaClient } from 'chromadb';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function main() {
  try {
    console.log('🔍 Debugging ChromaDB device filtering...\n');

    // Load config
    const configPath = join(__dirname, '..', 'config', 'default.json');
    const config = JSON.parse(readFileSync(configPath, 'utf-8'));
    
    // Initialize ChromaDB client
    const client = new ChromaClient({
      path: 'http://localhost:8000'
    });
    
    const collectionName = config.vectordb.chromadb.collectionName;
    console.log(`📊 Using collection: ${collectionName}`);
    
    // Get the collection
    const collection = await client.getOrCreateCollection({
      name: collectionName
    });
    
    // Get collection stats
    const count = await collection.count();
    console.log(`📈 Total documents in collection: ${count}\n`);
    
    if (count === 0) {
      console.log('❌ No documents found in collection. Make sure data is indexed first.');
      return;
    }
    
    // Get sample documents to examine metadata structure
    console.log('📋 Examining sample documents...');
    const sample = await collection.get({ limit: 5 });
    
    console.log('Sample document IDs:', sample.ids);
    console.log('\nSample metadata structures:');
    if (sample.metadatas) {
      sample.metadatas.forEach((metadata, idx) => {
        console.log(`  Document ${idx}:`, JSON.stringify(metadata, null, 2));
      });
    }
    
    // Get all unique deviceIds
    console.log('\n🔍 Finding all unique deviceIds...');
    const allDocs = await collection.get({ limit: 10000 });
    const deviceIds = new Set();
    
    if (allDocs.metadatas) {
      allDocs.metadatas.forEach(metadata => {
        if (metadata && typeof metadata === 'object' && 'deviceId' in metadata) {
          deviceIds.add(metadata.deviceId);
        }
      });
    }
    
    console.log('📋 Unique deviceIds found:', Array.from(deviceIds));
    
    // Test filtering for the specific device
    const targetDeviceId = 'midi-akai-lpk25-wireless';
    console.log(`\n🎯 Testing filter for deviceId: ${targetDeviceId}`);
    
    // Test 1: Direct get with filter
    console.log('\n📊 Test 1: Direct get with deviceId filter...');
    const filteredDocs = await collection.get({
      where: { deviceId: targetDeviceId },
      limit: 100
    });
    
    console.log(`Found ${filteredDocs.ids?.length || 0} documents with deviceId filter`);
    if (filteredDocs.ids && filteredDocs.ids.length > 0) {
      console.log('Sample filtered document IDs:', filteredDocs.ids.slice(0, 3));
      console.log('Sample filtered metadata:', JSON.stringify(filteredDocs.metadatas?.[0], null, 2));
    }
    
    // Test 2: Search with embedding and filter
    console.log('\n📊 Test 2: Search query with deviceId filter...');
    
    // Create a dummy embedding (normally this would come from the embedding service)
    const dummyEmbedding = new Array(1536).fill(0).map(() => Math.random() - 0.5);
    
    try {
      const searchResults = await collection.query({
        queryEmbeddings: [dummyEmbedding],
        nResults: 10,
        where: { deviceId: targetDeviceId }
      });
      
      console.log(`Search with filter returned ${searchResults.ids?.[0]?.length || 0} results`);
      if (searchResults.ids?.[0] && searchResults.ids[0].length > 0) {
        console.log('Sample search result IDs:', searchResults.ids[0].slice(0, 3));
        console.log('Sample search result metadata:', JSON.stringify(searchResults.metadatas?.[0]?.[0], null, 2));
      }
    } catch (searchError) {
      console.error('❌ Search with filter failed:', searchError.message);
    }
    
    // Test 3: Search without filter (should return results)
    console.log('\n📊 Test 3: Search query without filter...');
    
    try {
      const searchResultsNoFilter = await collection.query({
        queryEmbeddings: [dummyEmbedding],
        nResults: 10
      });
      
      console.log(`Search without filter returned ${searchResultsNoFilter.ids?.[0]?.length || 0} results`);
      if (searchResultsNoFilter.ids?.[0] && searchResultsNoFilter.ids[0].length > 0) {
        console.log('Sample unfiltered result IDs:', searchResultsNoFilter.ids[0].slice(0, 3));
        console.log('Sample unfiltered result metadata:', JSON.stringify(searchResultsNoFilter.metadatas?.[0]?.[0], null, 2));
        
        // Check if any results have the target deviceId
        const targetDeviceResults = searchResultsNoFilter.metadatas?.[0]?.filter(
          metadata => metadata && metadata.deviceId === targetDeviceId
        );
        console.log(`Results with target deviceId in unfiltered search: ${targetDeviceResults?.length || 0}`);
      }
    } catch (searchError) {
      console.error('❌ Search without filter failed:', searchError.message);
    }
    
    // Test 4: Try different filter syntax variations
    console.log('\n📊 Test 4: Testing different filter syntax variations...');
    
    const filterVariations = [
      { deviceId: targetDeviceId },
      { "deviceId": targetDeviceId },
      { deviceId: { "$eq": targetDeviceId } }
    ];
    
    for (let i = 0; i < filterVariations.length; i++) {
      const filter = filterVariations[i];
      console.log(`\nTesting filter variation ${i + 1}: ${JSON.stringify(filter)}`);
      
      try {
        const results = await collection.get({
          where: filter,
          limit: 5
        });
        console.log(`  Results: ${results.ids?.length || 0} documents`);
      } catch (error) {
        console.log(`  Error: ${error.message}`);
      }
    }
    
    console.log('\n✅ Debug analysis complete!');
    
  } catch (error) {
    console.error('❌ Debug script failed:', error);
    if (error.message.includes('Connection refused')) {
      console.log('\n💡 Make sure ChromaDB server is running:');
      console.log('   chroma run --host localhost --port 8000 --path ./data/chroma');
    }
  }
}

main().catch(console.error);