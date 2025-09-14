#!/usr/bin/env node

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
import { RAGPipeline } from './rag/pipeline.js';
import { createMCPTools } from './tools/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

class AudioDeviceMCPServer {
  private server: Server;
  private config: Config;
  private deviceDiscovery: DeviceDiscovery;
  private manualManager: ManualManager;
  private ragPipeline: RAGPipeline;

  constructor() {
    // Load configuration
    this.config = this.loadConfig();
    
    // Initialize logger
    initializeLogger(this.config);
    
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

    // Initialize core services
    this.deviceDiscovery = new DeviceDiscovery(this.config);
    this.manualManager = new ManualManager(this.config);
    this.ragPipeline = new RAGPipeline(this.config);

    this.setupHandlers();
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

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case 'device_list':
            return await this.handleListDevices();
          
          case 'device_getInfo':
            return await this.handleGetDeviceInfo(args as { deviceId: string });
          
          case 'device_refresh':
            return await this.handleRefreshDevices();
          
          case 'manual_scan':
            return await this.handleScanManual(args as { deviceId: string });
          
          case 'manual_fetch':
            return await this.handleFetchManual(args as { deviceId: string; url?: string });
          
          case 'manual_list':
            return await this.handleListManuals();
          
          case 'rag_query':
            return await this.handleRAGQuery(args as { deviceId: string; query: string });
          
          case 'rag_search':
            return await this.handleRAGSearch(args as { query: string });
          
          default:
            throw new Error(`Unknown tool: ${name}`);
        }
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error executing ${name}: ${error instanceof Error ? error.message : String(error)}`
            }
          ]
        };
      }
    });
  }

  // Tool handlers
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

  public async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('Audio Device MCP Server running on stdio');
  }
}

// Start the server
async function main() {
  try {
    const server = new AudioDeviceMCPServer();
    await server.start();
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export { AudioDeviceMCPServer };