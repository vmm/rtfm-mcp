import { MCPTool } from '../types/index.js';

export function createMCPTools(): MCPTool[] {
  return [
    {
      name: 'device_list',
      description: 'List all discovered audio/MIDI devices',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'device_getInfo',
      description: 'Get detailed information about a specific device',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          }
        },
        required: ['deviceId']
      }
    },
    {
      name: 'device_refresh',
      description: 'Refresh the device discovery scan',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'manual_scan',
      description: 'Scan for manuals for a specific device using all available strategies',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          }
        },
        required: ['deviceId']
      }
    },
    {
      name: 'manual_fetch',
      description: 'Fetch a manual for a device from a URL or local path',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          },
          url: {
            type: 'string',
            description: 'Optional URL or local file path to the manual'
          }
        },
        required: ['deviceId']
      }
    },
    {
      name: 'manual_list',
      description: 'List all indexed manuals',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'manual_index',
      description: 'Index a manual into the vector database for RAG queries',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          },
          source: {
            type: 'string',
            description: 'Path to the manual file or URL'
          }
        },
        required: ['deviceId', 'source']
      }
    },
    {
      name: 'rag_query',
      description: 'Query a specific device manual using RAG',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          },
          query: {
            type: 'string',
            description: 'The question or query about the device'
          }
        },
        required: ['deviceId', 'query']
      }
    },
    {
      name: 'rag_search',
      description: 'Search across all indexed manuals',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The question or search term'
          }
        },
        required: ['query']
      }
    },
    {
      name: 'rag_getContext',
      description: 'Get contextual information about a device and topic',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          },
          topic: {
            type: 'string',
            description: 'The topic to get context for'
          }
        },
        required: ['deviceId', 'topic']
      }
    },
    {
      name: 'config_setManualPath',
      description: 'Add a local path to scan for manuals',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Local file system path to scan for manuals'
          }
        },
        required: ['path']
      }
    },
    {
      name: 'config_setVectorDB',
      description: 'Switch vector database provider',
      inputSchema: {
        type: 'object',
        properties: {
          provider: {
            type: 'string',
            enum: ['chromadb', 'pinecone'],
            description: 'Vector database provider to use'
          }
        },
        required: ['provider']
      }
    },
    // Phase 4 Enhanced Tools
    {
      name: 'manual_discover',
      description: 'Advanced manual discovery using multiple strategies and sources',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          }
        },
        required: ['deviceId']
      }
    },
    {
      name: 'manual_bulkFetch',
      description: 'Fetch multiple manuals in bulk from provided URLs',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          },
          urls: {
            type: 'array',
            items: {
              type: 'string'
            },
            description: 'Array of URLs to fetch manuals from'
          }
        },
        required: ['deviceId', 'urls']
      }
    },
    {
      name: 'rag_batchQuery',
      description: 'Execute multiple RAG queries in batch for efficient processing',
      inputSchema: {
        type: 'object',
        properties: {
          queries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                deviceId: {
                  type: 'string'
                },
                query: {
                  type: 'string'
                }
              },
              required: ['deviceId', 'query']
            },
            description: 'Array of query objects with deviceId and query'
          }
        },
        required: ['queries']
      }
    },
    {
      name: 'cache_stats',
      description: 'Get comprehensive caching system statistics and performance metrics',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'cache_clear',
      description: 'Clear cache entries, optionally by pattern',
      inputSchema: {
        type: 'object',
        properties: {
          pattern: {
            type: 'string',
            description: 'Optional regex pattern to match cache keys for selective clearing'
          }
        },
        required: []
      }
    },
    {
      name: 'performance_stats',
      description: 'Get detailed performance statistics and system metrics',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'discovery_background',
      description: 'Start background manual discovery task for a device',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          }
        },
        required: ['deviceId']
      }
    },
    {
      name: 'user_interact',
      description: 'Get pending user interactions and provide interface for responses',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'system_health',
      description: 'Get comprehensive system health status and diagnostics',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'system_optimize',
      description: 'Perform system optimization including cache cleanup and performance tuning',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'cache_optimize',
      description: 'Optimize cache performance and cleanup expired entries',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'discovery_stats',
      description: 'Get statistics about manual discovery operations and background tasks',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'discovery_tasks',
      description: 'List all background discovery tasks and their status',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'user_respond',
      description: 'Respond to pending user interactions',
      inputSchema: {
        type: 'object',
        properties: {
          interactionId: {
            type: 'string',
            description: 'The ID of the interaction to respond to'
          },
          response: {
            type: 'string',
            description: 'The response to the interaction'
          }
        },
        required: ['interactionId', 'response']
      }
    },
    {
      name: 'vector_stats',
      description: 'Get vector database statistics and indexing information',
      inputSchema: {
        type: 'object',
        properties: {},
        required: []
      }
    },
    {
      name: 'vector_reset',
      description: 'Reset vector database and clear all indexed content',
      inputSchema: {
        type: 'object',
        properties: {
          confirm: {
            type: 'boolean',
            description: 'Confirmation flag to prevent accidental resets'
          }
        },
        required: ['confirm']
      }
    },
    {
      name: 'embedding_test',
      description: 'Test embedding generation for debugging and validation',
      inputSchema: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: 'Text to generate embeddings for'
          }
        },
        required: ['text']
      }
    },
    {
      name: 'manual_validate',
      description: 'Validate manual file integrity and format compatibility',
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the manual file to validate'
          }
        },
        required: ['path']
      }
    },
    {
      name: 'device_classify',
      description: 'Classify device type and characteristics using AI',
      inputSchema: {
        type: 'object',
        properties: {
          deviceId: {
            type: 'string',
            description: 'The unique identifier of the device'
          }
        },
        required: ['deviceId']
      }
    },
    {
      name: 'discovery_sources',
      description: 'List and manage manual discovery sources and strategies',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['list', 'add', 'remove', 'enable', 'disable'],
            description: 'Action to perform on discovery sources'
          },
          source: {
            type: 'string',
            description: 'Source identifier for add/remove/enable/disable actions'
          }
        },
        required: ['action']
      }
    },
    {
      name: 'monitor_alerts',
      description: 'Get system alerts and monitoring notifications',
      inputSchema: {
        type: 'object',
        properties: {
          level: {
            type: 'string',
            enum: ['info', 'warning', 'error', 'critical'],
            description: 'Filter alerts by severity level'
          }
        },
        required: []
      }
    }
  ];
}