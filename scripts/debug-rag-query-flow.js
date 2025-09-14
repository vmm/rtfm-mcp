#!/usr/bin/env node

/**
 * Debug script to trace the exact RAG query flow and identify where device filtering fails
 */

import { ChromaClient } from 'chromadb';
import OpenAI from 'openai';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function main() {
  try {
    console.log('🔍 Debugging RAG query flow with device filtering...\n');

    // Load config
    const configPath = join(__dirname, '..', 'config', 'default.json');
    const config = JSON.parse(readFileSync(configPath, 'utf-8'));
    
    // Initialize services
    const client = new ChromaClient({ path: 'http://localhost:8000' });
    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    
    const collectionName = config.vectordb.chromadb.collectionName;
    const collection = await client.getOrCreateCollection({ name: collectionName });
    
    console.log(`📊 Using collection: ${collectionName}`);
    
    // Test parameters from the failing case
    const deviceId = 'midi-akai-lpk25-wireless';
    const query = 'LPK25';
    const limit = 5;
    const threshold = -0.5; // Default threshold from vectordb.ts
    
    console.log(`🎯 Testing device-specific query:`);
    console.log(`   Device ID: ${deviceId}`);
    console.log(`   Query: "${query}"`);
    console.log(`   Limit: ${limit}`);
    console.log(`   Threshold: ${threshold}\n`);
    
    // Step 1: Generate query embedding (like the real application)
    console.log('📊 Step 1: Generating query embedding...');
    const embeddingResponse = await openai.embeddings.create({
      model: config.embedding.model,
      input: query,
      encoding_format: 'float'
    });
    
    if (!embeddingResponse.data || embeddingResponse.data.length === 0) {
      throw new Error('Failed to generate query embedding');
    }
    
    const queryEmbedding = embeddingResponse.data[0].embedding;
    console.log(`✅ Generated embedding with ${queryEmbedding.length} dimensions`);
    console.log(`   Sample values: [${queryEmbedding.slice(0, 5).map(v => v.toFixed(4)).join(', ')}...]\n`);
    
    // Step 2: Search with device filter (mimic pipeline.ts logic)
    console.log('📊 Step 2: Searching with device filter...');
    const searchResults = await collection.query({
      queryEmbeddings: [queryEmbedding],
      nResults: limit,
      where: { deviceId }
    });
    
    console.log(`🔍 Raw ChromaDB results:`);
    console.log(`   IDs found: ${searchResults.ids?.[0]?.length || 0}`);
    console.log(`   Has distances: ${!!searchResults.distances?.[0]}`);
    console.log(`   Has documents: ${!!searchResults.documents?.[0]}`);
    console.log(`   Has metadatas: ${!!searchResults.metadatas?.[0]}`);
    
    if (!searchResults.ids || !searchResults.ids[0] || searchResults.ids[0].length === 0) {
      console.log('❌ No raw results from ChromaDB search');
      return;
    }
    
    console.log(`\n📋 Raw results details:`);
    const ids = searchResults.ids[0];
    const documents = searchResults.documents?.[0] || [];
    const metadatas = searchResults.metadatas?.[0] || [];
    const distances = searchResults.distances?.[0] || [];
    
    for (let i = 0; i < Math.min(ids.length, 3); i++) {
      console.log(`   Result ${i}:`);
      console.log(`     ID: ${ids[i]}`);
      console.log(`     Distance: ${distances[i]?.toFixed(4) || 'N/A'}`);
      console.log(`     Similarity: ${distances[i] ? (1 - distances[i]).toFixed(4) : 'N/A'}`);
      console.log(`     Device ID: ${metadatas[i]?.deviceId || 'N/A'}`);
      console.log(`     Content preview: "${(documents[i] || '').substring(0, 100)}..."`);
    }
    
    // Step 3: Apply threshold filtering (mimic vectordb.ts logic)
    console.log(`\n📊 Step 3: Applying threshold filtering (threshold: ${threshold})...`);
    
    const filteredResults = [];
    let filteredCount = 0;
    
    for (let i = 0; i < ids.length; i++) {
      const distance = distances[i] || 0;
      const similarity = 1 - distance;
      
      console.log(`   Result ${i}: similarity=${similarity.toFixed(4)}, threshold=${threshold}`);
      
      if (similarity < threshold) {
        filteredCount++;
        console.log(`     ❌ Filtered out due to low similarity: ${similarity.toFixed(4)} < ${threshold}`);
        continue;
      }
      
      console.log(`     ✅ Passed threshold filter`);
      const metadata = metadatas[i];
      filteredResults.push({
        id: ids[i],
        content: documents[i] || '',
        metadata: {
          deviceId: metadata?.deviceId || '',
          manualId: metadata?.manualId || '',
          page: metadata?.page,
          chapter: metadata?.chapter,
          section: metadata?.section,
          chunkIndex: metadata?.chunkIndex || 0,
          source: metadata?.source || ''
        },
        similarity
      });
    }
    
    console.log(`\n📊 Filtering results:`);
    console.log(`   Total raw results: ${ids.length}`);
    console.log(`   Results passing threshold: ${filteredResults.length}`);
    console.log(`   Results filtered out: ${filteredCount}`);
    
    if (filteredResults.length === 0) {
      console.log('\n❌ PROBLEM IDENTIFIED: All results filtered out by threshold!');
      console.log('\n🔍 Analysis:');
      console.log('   - ChromaDB returns results with device filter');
      console.log('   - Query embedding is generated successfully');
      console.log('   - BUT: All results have similarity scores below the threshold');
      console.log('\n💡 Possible solutions:');
      console.log('   1. Lower the similarity threshold in vectordb.ts');
      console.log('   2. Check if the query embedding is appropriate for the content');
      console.log('   3. Verify the document embeddings were generated correctly');
      
      // Show the highest similarity score found
      if (distances.length > 0) {
        const bestSimilarity = Math.max(...distances.map(d => 1 - d));
        console.log(`\n📊 Best similarity score found: ${bestSimilarity.toFixed(4)}`);
        console.log(`   Current threshold: ${threshold}`);
        console.log(`   Suggested threshold: ${(bestSimilarity - 0.1).toFixed(4)} (10% buffer below best match)`);
      }
    } else {
      console.log('\n✅ Results found after filtering:');
      filteredResults.forEach((result, idx) => {
        console.log(`   Result ${idx}: similarity=${result.similarity?.toFixed(4)}, device=${result.metadata.deviceId}`);
      });
    }
    
    // Step 4: Compare with search without filter
    console.log(`\n📊 Step 4: Comparing with search without device filter...`);
    
    const searchResultsNoFilter = await collection.query({
      queryEmbeddings: [queryEmbedding],
      nResults: 20 // Use 20 like the working rag_search
    });
    
    if (searchResultsNoFilter.ids?.[0]) {
      console.log(`   Unfiltered results: ${searchResultsNoFilter.ids[0].length}`);
      
      // Apply same threshold filtering to unfiltered results
      const unfiltered = [];
      const unfilteredDistances = searchResultsNoFilter.distances?.[0] || [];
      
      for (let i = 0; i < unfilteredDistances.length; i++) {
        const similarity = 1 - unfilteredDistances[i];
        if (similarity >= threshold) {
          unfiltered.push({
            id: searchResultsNoFilter.ids[0][i],
            similarity,
            deviceId: searchResultsNoFilter.metadatas?.[0]?.[i]?.deviceId
          });
        }
      }
      
      console.log(`   Unfiltered results passing threshold: ${unfiltered.length}`);
      console.log(`   Device matches in unfiltered results: ${unfiltered.filter(r => r.deviceId === deviceId).length}`);
    }
    
    console.log('\n✅ Debug analysis complete!');
    
  } catch (error) {
    console.error('❌ Debug script failed:', error);
    if (error.message.includes('Connection refused')) {
      console.log('\n💡 Make sure ChromaDB server is running:');
      console.log('   chroma run --host localhost --port 8000 --path ./data/chroma');
    }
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