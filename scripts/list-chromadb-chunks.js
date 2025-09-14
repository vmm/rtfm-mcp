// scripts/list-chromadb-chunks.js
// Usage: node scripts/list-chromadb-chunks.js


import { ChromaClient } from 'chromadb';

async function listAllChunks() {
  // Connect to ChromaDB server (same as MCP)
  const client = new ChromaClient({ path: 'http://localhost:8000' });
  const collection = await client.getOrCreateCollection({ name: 'audio_device_manuals' });

  try {
    const results = await collection.get();
    if (results && results.ids && results.ids.length > 0) {
      console.log(`Found ${results.ids.length} indexed chunks:`);
      results.ids.forEach((id, idx) => {
        const meta = results.metadatas ? results.metadatas[idx] : {};
        const content = results.documents ? results.documents[idx] : '';
        console.log(`ID: ${id}`);
        console.log(`Content: ${content.substring(0, 200)}${content.length > 200 ? '...' : ''}`);
        console.log(`Metadata:`, meta);
        console.log('---');
      });
    } else {
      console.log('No chunks indexed in ChromaDB.');
    }
  } catch (err) {
    console.error('Error querying ChromaDB:', err);
  }
}

listAllChunks();
