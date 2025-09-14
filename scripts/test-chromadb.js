import { ChromaClient } from 'chromadb';

async function testChromaDB() {
  try {
    console.log('Testing ChromaDB connection...');
    
    // Connect to ChromaDB server
    const client = new ChromaClient({
      path: "http://localhost:8000"
    });
    
    console.log('Connected to ChromaDB server');
    
    // List collections
    const collections = await client.listCollections();
    console.log('Existing collections:', collections);
    
    // Create or get test collection
    const testCollection = await client.getOrCreateCollection({
      name: "test_collection"
    });
    console.log('Created/got test collection:', testCollection.name);
    
    // Add a test document
    await testCollection.add({
      ids: ["test1"],
      documents: ["This is a test document for ChromaDB"],
      metadatas: [{ source: "test" }]
    });
    console.log('Added test document');
    
    // Query the collection
    const results = await testCollection.query({
      queryTexts: ["test document"],
      nResults: 1
    });
    console.log('Query results:', results);
    
    // Clean up
    await client.deleteCollection({ name: "test_collection" });
    console.log('Cleaned up test collection');
    
    console.log('✅ ChromaDB test successful!');
    
  } catch (error) {
    console.error('❌ ChromaDB test failed:', error);
    process.exit(1);
  }
}

testChromaDB();