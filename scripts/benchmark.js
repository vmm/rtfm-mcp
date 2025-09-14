#!/usr/bin/env node

/**
 * Performance Benchmark Script for MIDI MCP
 * Tests system performance under various loads
 */

import { performance } from 'perf_hooks';
import fs from 'fs/promises';
import path from 'path';

const BENCHMARK_RESULTS_DIR = './benchmark-results';

// Benchmark configuration
const BENCHMARK_CONFIG = {
  deviceCount: [1, 5, 10, 25, 50],
  queryCount: [1, 10, 50, 100],
  concurrency: [1, 2, 5, 10],
  chunkSizes: [250, 500, 1000, 2000],
  repetitions: 3
};

// Mock data generators
function generateMockDevice(id) {
  return {
    id: `device-${id}`,
    name: `Test Device ${id}`,
    manufacturer: 'Test Manufacturer',
    model: `Model ${id}`,
    type: 'midi_controller',
    connectionType: 'usb',
    isConnected: true,
    lastSeen: new Date()
  };
}

function generateMockQuery(id) {
  const queries = [
    'How do I set up this device?',
    'What are the main features?',
    'How to troubleshoot connection issues?',
    'What software is compatible?',
    'How to update firmware?'
  ];
  return queries[id % queries.length];
}

// Benchmark functions
async function benchmarkCachePerformance() {
  console.log('🚀 Running Cache Performance Benchmark...');
  
  const results = [];
  
  for (const ops of [100, 500, 1000, 5000]) {
    const startTime = performance.now();
    
    // Simulate cache operations
    const cache = new Map();
    
    // Write operations
    for (let i = 0; i < ops; i++) {
      cache.set(`key-${i}`, { data: `value-${i}`, timestamp: Date.now() });
    }
    
    // Read operations
    for (let i = 0; i < ops; i++) {
      cache.get(`key-${i}`);
    }
    
    const duration = performance.now() - startTime;
    
    results.push({
      operations: ops,
      duration: duration,
      opsPerSecond: (ops * 2) / (duration / 1000) // read + write
    });
  }
  
  return results;
}

async function benchmarkBatchProcessing() {
  console.log('🚀 Running Batch Processing Benchmark...');
  
  const results = [];
  
  for (const batchSize of [10, 50, 100, 500]) {
    for (const concurrency of [1, 2, 5, 10]) {
      const items = Array.from({ length: batchSize }, (_, i) => i);
      
      const startTime = performance.now();
      
      // Simulate batch processing with concurrency
      const batches = [];
      for (let i = 0; i < items.length; i += concurrency) {
        const batch = items.slice(i, i + concurrency);
        batches.push(batch);
      }
      
      // Process batches
      for (const batch of batches) {
        await Promise.all(batch.map(async (item) => {
          // Simulate processing time
          await new Promise(resolve => setTimeout(resolve, Math.random() * 10));
          return item * 2;
        }));
      }
      
      const duration = performance.now() - startTime;
      
      results.push({
        batchSize,
        concurrency,
        duration,
        throughput: batchSize / (duration / 1000)
      });
    }
  }
  
  return results;
}

async function benchmarkMemoryUsage() {
  console.log('🚀 Running Memory Usage Benchmark...');
  
  const results = [];
  
  for (const dataSize of [1000, 5000, 10000, 50000]) {
    const initialMemory = process.memoryUsage();
    
    // Create test data
    const testData = [];
    for (let i = 0; i < dataSize; i++) {
      testData.push({
        id: `item-${i}`,
        data: new Array(100).fill(`data-${i}`),
        metadata: {
          timestamp: Date.now(),
          processed: false,
          tags: [`tag-${i % 10}`, `category-${i % 5}`]
        }
      });
    }
    
    const afterCreation = process.memoryUsage();
    
    // Process data
    const processed = testData.map(item => ({
      ...item,
      processed: true,
      processedAt: Date.now()
    }));
    
    const afterProcessing = process.memoryUsage();
    
    // Cleanup
    testData.length = 0;
    processed.length = 0;
    
    if (global.gc) {
      global.gc();
    }
    
    const afterCleanup = process.memoryUsage();
    
    results.push({
      dataSize,
      memoryCreation: afterCreation.heapUsed - initialMemory.heapUsed,
      memoryProcessing: afterProcessing.heapUsed - afterCreation.heapUsed,
      memoryCleanup: afterCleanup.heapUsed,
      peakMemory: Math.max(afterCreation.heapUsed, afterProcessing.heapUsed)
    });
  }
  
  return results;
}

async function benchmarkQueryPerformance() {
  console.log('🚀 Running Query Performance Benchmark...');
  
  const results = [];
  
  // Simulate different query complexities
  const queryTypes = [
    { type: 'simple', complexity: 1, description: 'Basic device info query' },
    { type: 'medium', complexity: 5, description: 'Feature search query' },
    { type: 'complex', complexity: 20, description: 'Multi-manual search with context' }
  ];
  
  for (const queryType of queryTypes) {
    for (const queryCount of [1, 10, 50, 100]) {
      const queries = Array.from({ length: queryCount }, (_, i) => 
        generateMockQuery(i)
      );
      
      const startTime = performance.now();
      
      // Simulate query processing
      await Promise.all(queries.map(async (query, index) => {
        // Simulate processing time based on complexity
        await new Promise(resolve => 
          setTimeout(resolve, queryType.complexity * (1 + Math.random()))
        );
        
        return {
          query,
          answer: `Mock answer for query ${index}`,
          processingTime: queryType.complexity,
          confidence: 0.8 + Math.random() * 0.2
        };
      }));
      
      const duration = performance.now() - startTime;
      
      results.push({
        queryType: queryType.type,
        queryCount,
        totalDuration: duration,
        averageLatency: duration / queryCount,
        queriesPerSecond: queryCount / (duration / 1000)
      });
    }
  }
  
  return results;
}

// Report generation
function generateReport(benchmarkResults) {
  const report = {
    timestamp: new Date().toISOString(),
    system: {
      platform: process.platform,
      nodeVersion: process.version,
      memory: process.memoryUsage(),
      cpus: require('os').cpus().length
    },
    results: benchmarkResults
  };
  
  return report;
}

function formatResults(results) {
  console.log('\n📊 BENCHMARK RESULTS\n');
  console.log('='.repeat(60));
  
  if (results.cache) {
    console.log('\n🗄️  Cache Performance:');
    results.cache.forEach(result => {
      console.log(`  ${result.operations} ops: ${result.duration.toFixed(2)}ms (${result.opsPerSecond.toFixed(0)} ops/sec)`);
    });
  }
  
  if (results.batch) {
    console.log('\n⚡ Batch Processing:');
    results.batch.forEach(result => {
      console.log(`  Batch ${result.batchSize}, Concurrency ${result.concurrency}: ${result.duration.toFixed(2)}ms (${result.throughput.toFixed(1)} items/sec)`);
    });
  }
  
  if (results.memory) {
    console.log('\n💾 Memory Usage:');
    results.memory.forEach(result => {
      console.log(`  ${result.dataSize} items: Peak ${(result.peakMemory / 1024 / 1024).toFixed(1)}MB`);
    });
  }
  
  if (results.query) {
    console.log('\n🔍 Query Performance:');
    results.query.forEach(result => {
      console.log(`  ${result.queryType} (${result.queryCount} queries): ${result.averageLatency.toFixed(2)}ms avg, ${result.queriesPerSecond.toFixed(1)} q/sec`);
    });
  }
  
  console.log('\n' + '='.repeat(60));
}

// Main benchmark runner
async function runBenchmarks() {
  console.log('🎯 Starting MIDI MCP Performance Benchmarks...\n');
  
  try {
    // Ensure results directory exists
    await fs.mkdir(BENCHMARK_RESULTS_DIR, { recursive: true });
    
    const benchmarkResults = {};
    
    // Run individual benchmarks
    benchmarkResults.cache = await benchmarkCachePerformance();
    benchmarkResults.batch = await benchmarkBatchProcessing();
    benchmarkResults.memory = await benchmarkMemoryUsage();
    benchmarkResults.query = await benchmarkQueryPerformance();
    
    // Generate and save report
    const report = generateReport(benchmarkResults);
    const reportPath = path.join(BENCHMARK_RESULTS_DIR, `benchmark-${Date.now()}.json`);
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
    
    // Display results
    formatResults(benchmarkResults);
    
    console.log(`\n📁 Full report saved to: ${reportPath}`);
    
    // Performance recommendations
    console.log('\n💡 Performance Recommendations:');
    
    const cacheAvg = benchmarkResults.cache.reduce((sum, r) => sum + r.opsPerSecond, 0) / benchmarkResults.cache.length;
    if (cacheAvg < 10000) {
      console.log('  - Consider optimizing cache implementation for better throughput');
    }
    
    const memoryPeak = Math.max(...benchmarkResults.memory.map(r => r.peakMemory));
    if (memoryPeak > 100 * 1024 * 1024) { // 100MB
      console.log('  - High memory usage detected, consider implementing streaming for large datasets');
    }
    
    const queryAvg = benchmarkResults.query.reduce((sum, r) => sum + r.averageLatency, 0) / benchmarkResults.query.length;
    if (queryAvg > 1000) { // 1 second
      console.log('  - Query latency is high, consider adding more aggressive caching');
    }
    
    console.log('  - Regular benchmarking recommended to track performance trends');
    
  } catch (error) {
    console.error('❌ Benchmark failed:', error);
    process.exit(1);
  }
}

// Run benchmarks if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runBenchmarks().catch(console.error);
}

export { runBenchmarks, BENCHMARK_CONFIG };