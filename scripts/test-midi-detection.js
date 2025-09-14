#!/usr/bin/env node

console.log('🎹 MIDI Device Detection Test');
console.log('============================');
console.log('');

async function testMidiDetection() {
  console.log('📋 Testing MIDI library availability...');
  
  try {
    // Test 1: Try to import the midi library
    console.log('1. Importing midi library...');
    const midi = await import('midi');
    console.log('   ✅ MIDI library imported successfully');
    console.log('   Available exports:', Object.keys(midi));
    
    // Test 2: Try to create MIDI Input
    console.log('2. Creating MIDI Input...');
    const { Input, Output } = midi.default || midi;
    console.log('   Input constructor:', typeof Input);
    console.log('   Output constructor:', typeof Output);
    
    if (typeof Input !== 'function') {
      console.log('   ❌ Input is not a constructor function');
      console.log('   Full midi object:', midi);
      console.log('   Default object:', midi.default);
      return;
    }
    
    const midiInput = new Input();
    console.log('   ✅ MIDI Input created successfully');
    
    // Test 3: Try to create MIDI Output
    console.log('3. Creating MIDI Output...');
    const midiOutput = new Output();
    console.log('   ✅ MIDI Output created successfully');
    
    // Test 4: Scan for MIDI devices
    console.log('4. Scanning for MIDI devices...');
    const inputCount = midiInput.getPortCount();
    const outputCount = midiOutput.getPortCount();
    
    console.log(`   Found ${inputCount} input ports, ${outputCount} output ports`);
    
    if (inputCount > 0) {
      console.log('   📥 Input Ports:');
      for (let i = 0; i < inputCount; i++) {
        const portName = midiInput.getPortName(i);
        console.log(`      ${i}: ${portName}`);
      }
    }
    
    if (outputCount > 0) {
      console.log('   📤 Output Ports:');
      for (let i = 0; i < outputCount; i++) {
        const portName = midiOutput.getPortName(i);
        console.log(`      ${i}: ${portName}`);
      }
    }
    
    if (inputCount === 0 && outputCount === 0) {
      console.log('   ⚠️  No MIDI devices found');
      console.log('   This could mean:');
      console.log('     - No MIDI devices are connected');
      console.log('     - MIDI drivers are not installed');
      console.log('     - Permission issues with MIDI access');
    }
    
    // Test 5: Compare with Python rtmidi
    console.log('');
    console.log('🐍 Python rtmidi comparison:');
    console.log('You found these devices with Python:');
    console.log('  0: Network VeliAbletonLive2000');
    console.log('  1: Ableton IAC Driver Ableton Arrangement View Loop');
    console.log('  2: Duet USB');
    console.log('  3: Akai LPK25 Wireless');
    console.log('');
    
    if (inputCount === 0) {
      console.log('❌ Node.js midi library found 0 devices but Python found 4');
      console.log('   This suggests a Node.js MIDI library issue');
    } else {
      console.log('✅ Node.js midi library is working correctly');
    }
    
    // Clean up
    midiInput.closePort && midiInput.closePort();
    midiOutput.closePort && midiOutput.closePort();
    
  } catch (error) {
    console.log('❌ MIDI detection failed:', error.message);
    console.log('');
    console.log('🔧 Possible solutions:');
    console.log('  1. Install MIDI library: npm install midi');
    console.log('  2. Rebuild native modules: npm rebuild');
    console.log('  3. Check Node.js version compatibility');
    console.log('  4. On macOS, may need: xcode-select --install');
    console.log('');
    console.log('📋 Error details:');
    console.log('Stack:', error.stack);
  }
}

// Test alternative libraries
async function testAlternativeLibraries() {
  console.log('');
  console.log('🔍 Testing alternative MIDI libraries...');
  
  // Test node-rtmidi
  try {
    const rtmidi = await import('rtmidi');
    console.log('✅ rtmidi library available');
    
    const input = new rtmidi.RtMidiIn();
    const inputCount = input.getPortCount();
    console.log(`   rtmidi found ${inputCount} input ports`);
    
    if (inputCount > 0) {
      for (let i = 0; i < inputCount; i++) {
        console.log(`      ${i}: ${input.getPortName(i)}`);
      }
    }
    
  } catch (error) {
    console.log('❌ rtmidi library not available');
  }
  
  // Test easymidi
  try {
    const easymidi = await import('easymidi');
    console.log('✅ easymidi library available');
    
    const inputs = easymidi.getInputs();
    const outputs = easymidi.getOutputs();
    console.log(`   easymidi found ${inputs.length} inputs, ${outputs.length} outputs`);
    console.log('   Inputs:', inputs);
    console.log('   Outputs:', outputs);
    
  } catch (error) {
    console.log('❌ easymidi library not available');
  }
}

async function main() {
  await testMidiDetection();
  await testAlternativeLibraries();
  
  console.log('');
  console.log('🎯 Next steps:');
  console.log('  1. If MIDI library fails, try: npm rebuild midi');
  console.log('  2. If still fails, try alternative: npm install easymidi');
  console.log('  3. Run this test again to verify');
}

main().catch(console.error);