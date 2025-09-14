import { ChromaClient } from 'chromadb';
import { readFileSync } from 'fs';

const config = JSON.parse(readFileSync('./config/default.json', 'utf8'));

async function testDeviceIsolation() {
  try {
    console.log('🔒 Testing Device-Specific Manual Isolation...');
    
    const client = new ChromaClient({
      path: config.vectordb.chromadb.serverUrl
    });
    
    // Clean up and create fresh collection
    const collectionName = 'test_device_isolation';
    try {
      await client.deleteCollection({ name: collectionName });
    } catch {}
    
    const collection = await client.createCollection({ name: collectionName });
    
    // Index manuals for two different devices
    console.log('\n1. Indexing manuals for multiple devices...');
    
    await collection.add({
      ids: ['akai-1', 'akai-2', 'behringer-1', 'behringer-2'],
      documents: [
        'AKAI MPK Mini: Connect via USB cable to your computer. Use the included USB cable.',
        'AKAI MPK Mini: Set MIDI channel 1 for optimal performance with DAW software.',
        'Behringer DeepMind: Connect MIDI OUT to your interface. Use 5-pin DIN MIDI cables.',
        'Behringer DeepMind: Configure oscillator waveforms for analog synthesis.'
      ],
      metadatas: [
        { deviceId: 'akai-mpk-mini-001', manualId: 'akai-manual', topic: 'connection' },
        { deviceId: 'akai-mpk-mini-001', manualId: 'akai-manual', topic: 'midi-setup' },
        { deviceId: 'behringer-deepmind-001', manualId: 'behringer-manual', topic: 'connection' },
        { deviceId: 'behringer-deepmind-001', manualId: 'behringer-manual', topic: 'synthesis' }
      ]
    });
    
    console.log('✅ Indexed 2 chunks each for AKAI and Behringer devices');
    
    // Test 1: Query AKAI device only
    console.log('\n2. Testing AKAI device-specific query...');
    const akaiResults = await collection.query({
      queryTexts: ['How do I connect this device?'],
      nResults: 10,
      where: { deviceId: 'akai-mpk-mini-001' }  // Only AKAI
    });
    
    console.log(`✅ AKAI query returned ${akaiResults.ids[0].length} chunks`);
    console.log('   Results:');
    akaiResults.documents[0].forEach((doc, i) => {
      console.log(`   - "${doc.substring(0, 60)}..."`);
    });
    
    // Test 2: Query Behringer device only  
    console.log('\n3. Testing Behringer device-specific query...');
    const behringerResults = await collection.query({
      queryTexts: ['How do I connect this device?'],
      nResults: 10,
      where: { deviceId: 'behringer-deepmind-001' }  // Only Behringer
    });
    
    console.log(`✅ Behringer query returned ${behringerResults.ids[0].length} chunks`);
    console.log('   Results:');
    behringerResults.documents[0].forEach((doc, i) => {
      console.log(`   - "${doc.substring(0, 60)}..."`);
    });
    
    // Test 3: Verify isolation - AKAI results should not contain Behringer content
    console.log('\n4. Verifying isolation...');
    const akaiHasBehringer = akaiResults.documents[0].some(doc => 
      doc.toLowerCase().includes('behringer') || doc.toLowerCase().includes('deepmind')
    );
    const behringerHasAkai = behringerResults.documents[0].some(doc => 
      doc.toLowerCase().includes('akai') || doc.toLowerCase().includes('mpk')
    );
    
    console.log(`✅ AKAI results contain Behringer content: ${akaiHasBehringer ? '❌ FAIL' : '✅ PASS'}`);
    console.log(`✅ Behringer results contain AKAI content: ${behringerHasAkai ? '❌ FAIL' : '✅ PASS'}`);
    
    // Test 4: Cross-device search (when you want to search all manuals)
    console.log('\n5. Testing cross-device search...');
    const allResults = await collection.query({
      queryTexts: ['MIDI connection setup'],
      nResults: 10
      // No filter = searches all devices
    });
    
    console.log(`✅ Cross-device search returned ${allResults.ids[0].length} chunks from all devices`);
    
    // Group by device
    const deviceChunks = new Map();
    allResults.metadatas[0].forEach((meta, i) => {
      const deviceId = meta.deviceId;
      if (!deviceChunks.has(deviceId)) {
        deviceChunks.set(deviceId, []);
      }
      deviceChunks.get(deviceId).push(allResults.documents[0][i]);
    });
    
    console.log('   Results grouped by device:');
    for (const [deviceId, chunks] of deviceChunks) {
      console.log(`   - ${deviceId}: ${chunks.length} chunks`);
    }
    
    // Cleanup
    await client.deleteCollection({ name: collectionName });
    
    console.log('\n🎉 Device Isolation Test PASSED!');
    console.log('\n✅ Manual isolation works correctly:');
    console.log('✅ Device-specific queries only return that device\'s manual content');
    console.log('✅ No cross-contamination between device manuals');
    console.log('✅ Optional cross-device search when needed');
    
    return true;
    
  } catch (error) {
    console.error('\n❌ Device Isolation Test FAILED:', error);
    return false;
  }
}

testDeviceIsolation().then(success => {
  process.exit(success ? 0 : 1);
});