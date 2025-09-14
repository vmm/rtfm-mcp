#!/usr/bin/env node

/**
 * Enhanced MIDI MCP Server with Phase 4 Advanced Features
 * Complete implementation with caching, performance monitoring,
 * advanced discovery, and interactive user experience
 */

// Load environment variables first
import 'dotenv/config';

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { Config } from './types/index.js';
import { initializeLogger } from './utils/logger.js';
import { DeviceDiscovery } from './devices/discovery.js';
import { ManualManager } from './manual/manager.js';
import { createMCPTools } from './tools/index.js';

// Phase 4 Enhanced Components
import { CachedRAGPipeline } from './rag/cached-pipeline.js';
import { CacheManager } from './cache/manager.js';
import { PerformanceMonitor } from './performance/monitor.js';
import { AdvancedManualDiscovery } from './manual/discovery.js';
import { InteractiveUserService } from './ux/interactive-service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class EnhancedAudioDeviceMCPServer {
  private server: Server;
  private config: Config;
  
  // Core services
  private deviceDiscovery!: DeviceDiscovery;
  private manualManager!: ManualManager;
  
  // Phase 4 Enhanced services
  private cacheManager!: CacheManager;
  private performanceMonitor!: PerformanceMonitor;
  private ragPipeline!: CachedRAGPipeline;
  private advancedDiscovery!: AdvancedManualDiscovery;
  private userService!: InteractiveUserService;

  constructor() {
    // Load configuration
    this.config = this.loadConfig();
    
    // Initialize logger with error handling
    try {
      initializeLogger(this.config);
    } catch (error) {
      console.warn('Logger initialization failed, using fallback logger:', error);
      // The getLogger() function will provide a fallback console logger
    }
    
    // Initialize server
    this.server = new Server(
      {
        name: this.config.mcp.name,
        version: this.config.mcp.version,
      },
      {
        capabilities: {
          tools: {},
        },
      }
    );

    // Initialize services in dependency order
    this.initializeServices();
    this.setupHandlers();
    this.setupEventListeners();
  }

  private initializeServices(): void {
    // Phase 4 infrastructure services
    this.cacheManager = new CacheManager(this.config);
    this.performanceMonitor = new PerformanceMonitor(this.config, this.cacheManager);
    this.userService = new InteractiveUserService(this.config);

    // Core services
    this.deviceDiscovery = new DeviceDiscovery(this.config);
    this.manualManager = new ManualManager(this.config);

    // Enhanced services
    this.ragPipeline = new CachedRAGPipeline(this.config);
    this.advancedDiscovery = new AdvancedManualDiscovery(
      this.config, 
      this.cacheManager, 
      this.performanceMonitor
    );
  }

  private loadConfig(): Config {
    try {
      const configPath = join(__dirname, '..', 'config', 'default.json');
      const configData = readFileSync(configPath, 'utf-8');
      const config = JSON.parse(configData) as Config;
      
      // Process environment variables
      this.processEnvVars(config);
      
      return config;
    } catch (error) {
      throw new Error(`Failed to load configuration: ${error}`);
    }
  }

  private processEnvVars(config: Config): void {
    // Replace environment variable placeholders
    const configStr = JSON.stringify(config);
    const processedStr = configStr.replace(/\$\{([^}]+)\}/g, (_, varName) => {
      return process.env[varName] || '';
    });
    Object.assign(config, JSON.parse(processedStr));
  }

  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      const tools = createMCPTools();
      return { tools };
    });

    // Handle tool calls with performance monitoring
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      return this.performanceMonitor.measureAsync(`tool_${name}`, async () => {
        try {
          switch (name) {
            // Enhanced device operations
            case 'device_list':
              return await this.handleListDevices();
            
            case 'device_getInfo':
              return await this.handleGetDeviceInfo(args as { deviceId: string });
            
            case 'device_refresh':
              return await this.handleRefreshDevices();

            // Enhanced manual operations
            case 'manual_scan':
              return await this.handleScanManual(args as { deviceId: string });
            
            case 'manual_fetch':
              return await this.handleFetchManual(args as { deviceId: string; url?: string });
            
            case 'manual_list':
              return await this.handleListManuals();

            case 'manual_index':
              return await this.handleIndexManual(args as { deviceId: string; source: string });

            case 'manual_discover':
              return await this.handleDiscoverManuals(args as { deviceId: string });

            case 'manual_bulkFetch':
              return await this.handleBulkFetchManuals(args as { deviceId: string; urls: string[] });

            // Enhanced RAG operations
            case 'rag_query':
              return await this.handleRAGQuery(args as { deviceId: string; query: string });
            
            case 'rag_search':
              return await this.handleRAGSearch(args as { query: string });

            case 'rag_batchQuery':
              return await this.handleBatchQuery(args as { queries: Array<{deviceId: string; query: string}> });

            case 'rag_getContext':
              return await this.handleGetContext(args as { deviceId: string; topic: string });

            // Phase 4 specific operations
            case 'cache_stats':
              return await this.handleCacheStats();

            case 'cache_clear':
              return await this.handleCacheClear(args as { pattern?: string });

            case 'performance_stats':
              return await this.handlePerformanceStats();

            case 'discovery_background':
              return await this.handleBackgroundDiscovery(args as { deviceId: string });

            case 'user_interact':
              return await this.handleUserInteraction(args as any);

            case 'system_health':
              return await this.handleSystemHealth();

            case 'system_optimize':
              return await this.handleSystemOptimize();

            case 'vector_reset':
              return await this.handleVectorReset(args as { confirm: boolean });

            case 'vector_stats':
              return await this.handleVectorStats();
            
            default:
              throw new Error(`Unknown tool: ${name}`);
          }
        } catch (error) {
          // Enhanced error handling with user interaction
          const errorMessage = await this.handleErrorWithRecovery(error instanceof Error ? error : new Error(String(error)), name, args);
          return {
            content: [
              {
                type: "text",
                text: errorMessage
              }
            ]
          };
        }
      }, { tool: name });
    });
  }

  private setupEventListeners(): void {
    // User interaction events
    this.userService.on('interaction_required', (interaction: any) => {
      console.error(`🤝 User interaction required: ${interaction.prompt}`);
      if (interaction.options) {
        interaction.options.forEach((opt: any, idx: number) => {
          console.error(`  ${idx + 1}. ${opt.label}: ${opt.description || ''}`);
        });
      }
    });

    this.userService.on('progress', (progress: any) => {
      if (progress.progress % 25 === 0 || progress.progress === 100) {
        console.error(`⏳ ${progress.operation}: ${progress.stage} (${progress.progress}%) - ${progress.message}`);
      }
    });
  }

  // Enhanced tool handlers
  private async handleListDevices() {
    const devices = await this.deviceDiscovery.getDevices();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(devices, null, 2)
        }
      ]
    };
  }

  private async handleGetDeviceInfo(args: { deviceId: string }) {
    const device = await this.deviceDiscovery.getDeviceInfo(args.deviceId);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(device, null, 2)
        }
      ]
    };
  }

  private async handleRefreshDevices() {
    await this.deviceDiscovery.refresh();
    return {
      content: [
        {
          type: "text",
          text: "Device scan refreshed successfully"
        }
      ]
    };
  }

  private async handleDiscoverManuals(args: { deviceId: string }) {
    const device = await this.deviceDiscovery.getDeviceInfo(args.deviceId);
    if (!device) {
      throw new Error(`Device not found: ${args.deviceId}`);
    }

    const discovery = await this.advancedDiscovery.discoverManuals(device);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(discovery, null, 2)
        }
      ]
    };
  }

  private async handleBulkFetchManuals(args: { deviceId: string; urls: string[] }) {
    const device = await this.deviceDiscovery.getDeviceInfo(args.deviceId);
    if (!device) {
      throw new Error(`Device not found: ${args.deviceId}`);
    }

    // Convert URLs to manual matches for bulk fetching
    const matches = args.urls.map(url => ({
      manual: {
        id: `bulk_${Date.now()}_${Math.random()}`,
        deviceId: args.deviceId,
        title: `Manual from ${url}`,
        source: { type: 'user' as const, url },
        format: 'pdf',
        url,
        downloadDate: new Date(),
        fileSize: 0,
        language: 'en',
        isIndexed: false
      },
      confidence: 1.0,
      reasoning: 'User provided URL',
      strategy: 'user_input'
    }));

    const results = await this.advancedDiscovery.fetchManualsBulk(matches);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(results, null, 2)
        }
      ]
    };
  }

  private async handleScanManual(args: { deviceId: string }) {
    const result = await this.manualManager.scanForManual(args.deviceId);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }

  private async handleFetchManual(args: { deviceId: string; url?: string }) {
    if (!args.url) {
      // Use interactive service to get URL
      const device = await this.deviceDiscovery.getDeviceInfo(args.deviceId);
      if (!device) {
        throw new Error(`Device not found: ${args.deviceId}`);
      }
      
      args.url = await this.userService.requestManualUrl(device);
      if (args.url === 'SKIP') {
        return {
          content: [
            {
              type: "text",
              text: "Manual fetch skipped by user"
            }
          ]
        };
      }
    }

    const result = await this.manualManager.fetchManual(args.deviceId, args.url);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }

  private async handleListManuals() {
    const manuals = await this.manualManager.listManuals();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(manuals, null, 2)
        }
      ]
    };
  }

  private async handleIndexManual(args: { deviceId: string; source: string }) {
    await this.manualManager.indexManual(args.deviceId, args.source);
    
    // Also index in RAG pipeline
    const manual = await this.manualManager.getManualsByDevice(args.deviceId);
    const targetManual = manual.find(m => m.filePath === args.source || m.url === args.source);
    
    if (targetManual) {
      const result = await this.ragPipeline.indexManual(args.source, args.deviceId);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              success: true,
              manual: targetManual,
              indexResult: result,
              message: "Manual successfully indexed into vector database"
            }, null, 2)
          }
        ]
      };
    } else {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              success: false,
              error: "Manual not found after indexing attempt",
              deviceId: args.deviceId,
              source: args.source
            }, null, 2)
          }
        ]
      };
    }
  }

  private async handleRAGQuery(args: { deviceId: string; query: string }) {
    const result = await this.ragPipeline.query(args.deviceId, args.query);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }

  private async handleRAGSearch(args: { query: string }) {
    const result = await this.ragPipeline.searchAllManuals(args.query);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }

  private async handleBatchQuery(args: { queries: Array<{deviceId: string; query: string}> }) {
    const results = await this.ragPipeline.batchQuery(args.queries);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(results, null, 2)
        }
      ]
    };
  }

  private async handleGetContext(args: { deviceId: string; topic: string }) {
    const result = await this.ragPipeline.getContext(args.deviceId, args.topic);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  }

  private async handleCacheStats() {
    const stats = this.cacheManager.getStats();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(stats, null, 2)
        }
      ]
    };
  }

  private async handleCacheClear(args: { pattern?: string }) {
    if (args.pattern) {
      const invalidated = await this.cacheManager.invalidatePattern(new RegExp(args.pattern));
      return {
        content: [
          {
            type: "text",
            text: `Invalidated ${invalidated} cache entries matching pattern: ${args.pattern}`
          }
        ]
      };
    } else {
      await this.cacheManager.clear();
      return {
        content: [
          {
            type: "text",
            text: "Cache cleared successfully"
          }
        ]
      };
    }
  }

  private async handlePerformanceStats() {
    const stats = await this.ragPipeline.getPerformanceStats();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(stats, null, 2)
        }
      ]
    };
  }

  private async handleBackgroundDiscovery(args: { deviceId: string }) {
    const device = await this.deviceDiscovery.getDeviceInfo(args.deviceId);
    if (!device) {
      throw new Error(`Device not found: ${args.deviceId}`);
    }

    // Start background discovery
    const discoveryPromise = this.advancedDiscovery.discoverManuals(device);
    
    // Return task information
    const tasks = this.advancedDiscovery.getAllBackgroundTasks();
    const latestTask = tasks[tasks.length - 1];

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            message: 'Background discovery started',
            taskId: latestTask?.id,
            status: latestTask?.status
          }, null, 2)
        }
      ]
    };
  }

  private async handleUserInteraction(args: any) {
    // Handle programmatic user interactions
    const pendingInteractions = this.userService.getPendingInteractions();
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            pendingInteractions,
            usage: 'Use user.respond tool to provide responses'
          }, null, 2)
        }
      ]
    };
  }

  private async handleSystemHealth() {
    const health = {
      cache: this.cacheManager.getStats(),
      performance: await this.performanceMonitor.getSystemMetrics(),
      backgroundTasks: this.advancedDiscovery.getAllBackgroundTasks(),
      pendingInteractions: this.userService.getPendingInteractions(),
      ragStats: await this.ragPipeline.getStats()
    };

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(health, null, 2)
        }
      ]
    };
  }

  private async handleSystemOptimize() {
    await this.ragPipeline.optimizeCache();
    
    return {
      content: [
        {
          type: "text",
          text: "System optimization completed"
        }
      ]
    };
  }

  private async handleVectorReset(args: { confirm: boolean }) {
    if (!args.confirm) {
      return {
        content: [
          {
            type: "text",
            text: "Vector database reset requires confirmation. Set 'confirm: true' to proceed. WARNING: This will delete all indexed documents and cannot be undone."
          }
        ]
      };
    }

    try {
      // Access the vector database through the pipeline hierarchy
      const pipeline = (this.ragPipeline as any).pipeline;
      if (pipeline && pipeline.vectorDB && typeof pipeline.vectorDB.reset === 'function') {
        await pipeline.vectorDB.reset();
        
        // Also clear the cache to ensure consistency
        await this.cacheManager.clear();
        
        return {
          content: [
            {
              type: "text",
              text: "Vector database has been successfully reset. All indexed documents have been removed and cache has been cleared."
            }
          ]
        };
      } else {
        throw new Error('Vector database reset method not available');
      }
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Failed to reset vector database: ${error instanceof Error ? error.message : String(error)}`
          }
        ]
      };
    }
  }

  private async handleVectorStats() {
    try {
      // Access the vector database through the pipeline hierarchy
      const pipeline = (this.ragPipeline as any).pipeline;
      if (pipeline && pipeline.vectorDB && typeof pipeline.vectorDB.getStats === 'function') {
        const stats = await pipeline.vectorDB.getStats();
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(stats, null, 2)
            }
          ]
        };
      } else {
        throw new Error('Vector database stats method not available');
      }
    } catch (error) {
      return {
        content: [
          {
            type: "text",
            text: `Failed to get vector database stats: ${error instanceof Error ? error.message : String(error)}`
          }
        ]
      };
    }
  }

  private async handleErrorWithRecovery(error: Error, operation: string, args: any): Promise<string> {
    try {
      const action = await this.userService.handleErrorWithRecovery(
        error,
        `Operation: ${operation}`,
        []
      );

      switch (action) {
        case 'retry':
          // Could implement retry logic here
          return `Error occurred but retry was requested: ${error.message}`;
        case 'skip':
          return `Error occurred but skipped: ${error.message}`;
        case 'abort':
          return `Operation aborted due to error: ${error.message}`;
        default:
          return `Error: ${error.message}`;
      }
    } catch (recoveryError) {
      return `Error executing ${operation}: ${error.message}`;
    }
  }

  public async start(): Promise<void> {
    try {
      // Initialize all services
      await this.ragPipeline.initialize();
      
      // Start auto-discovery if configured
      this.advancedDiscovery.startAutoDiscovery(24); // Every 24 hours
      
      const transport = new StdioServerTransport();
      await this.server.connect(transport);
      
      // Only log startup messages in development mode
      if (process.env.NODE_ENV !== 'production') {
        console.error('🚀 Enhanced Audio Device MCP Server running on stdio');
        console.error('✨ Phase 4 features enabled: caching, performance monitoring, advanced discovery, interactive UX');
      }
    } catch (error) {
      console.error('❌ Failed to start enhanced server:', error);
      throw error;
    }
  }

  public async stop(): Promise<void> {
    await this.ragPipeline.stop();
    await this.advancedDiscovery.stop();
    this.userService.stop();
    this.performanceMonitor.stop();
    await this.cacheManager.stop();
  }
}

// Start the enhanced server
async function main() {
  const server = new EnhancedAudioDeviceMCPServer();
  
  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.error('\n🛑 Shutting down enhanced MCP server...');
    await server.stop();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    console.error('\n🛑 Shutting down enhanced MCP server...');
    await server.stop();
    process.exit(0);
  });

  try {
    await server.start();
  } catch (error) {
    console.error('Failed to start enhanced server:', error);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export { EnhancedAudioDeviceMCPServer };