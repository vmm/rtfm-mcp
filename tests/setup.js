// Jest setup file for MIDI MCP tests

// Mock external dependencies
jest.mock('openai', () => ({
  default: jest.fn().mockImplementation(() => ({
    embeddings: {
      create: jest.fn().mockResolvedValue({
        data: [{ embedding: new Array(1536).fill(0.1) }]
      })
    },
    chat: {
      completions: {
        create: jest.fn().mockResolvedValue({
          choices: [{
            message: { content: 'Mock LLM response' }
          }],
          usage: { total_tokens: 100 }
        })
      }
    }
  }))
}));

jest.mock('chromadb', () => ({
  ChromaClient: jest.fn().mockImplementation(() => ({
    listCollections: jest.fn().mockResolvedValue([]),
    createCollection: jest.fn().mockResolvedValue({
      add: jest.fn().mockResolvedValue(true),
      query: jest.fn().mockResolvedValue({
        ids: [['test-id']],
        documents: [['test document']],
        metadatas: [[{ deviceId: 'test-device' }]],
        distances: [[0.1]]
      }),
      count: jest.fn().mockResolvedValue(5),
      get: jest.fn().mockResolvedValue({
        ids: ['test-id'],
        documents: ['test document'],
        metadatas: [{ deviceId: 'test-device' }]
      }),
      delete: jest.fn().mockResolvedValue(true)
    }),
    getOrCreateCollection: jest.fn().mockResolvedValue({
      add: jest.fn().mockResolvedValue(true),
      query: jest.fn().mockResolvedValue({
        ids: [['test-id']],
        documents: [['test document']],
        metadatas: [[{ deviceId: 'test-device' }]],
        distances: [[0.1]]
      }),
      count: jest.fn().mockResolvedValue(5),
      get: jest.fn().mockResolvedValue({
        ids: ['test-id'],
        documents: ['test document'],
        metadatas: [{ deviceId: 'test-device' }]
      }),
      delete: jest.fn().mockResolvedValue(true)
    }),
    deleteCollection: jest.fn().mockResolvedValue(true)
  }))
}));

jest.mock('midi', () => ({
  Input: jest.fn().mockImplementation(() => ({
    getPortCount: jest.fn().mockReturnValue(2),
    getPortName: jest.fn().mockImplementation((index) => `Test MIDI Port ${index}`),
    openPort: jest.fn(),
    closePort: jest.fn(),
    isPortOpen: jest.fn().mockReturnValue(false)
  })),
  Output: jest.fn().mockImplementation(() => ({
    getPortCount: jest.fn().mockReturnValue(2),
    getPortName: jest.fn().mockImplementation((index) => `Test MIDI Port ${index}`),
    openPort: jest.fn(),
    closePort: jest.fn(),
    isPortOpen: jest.fn().mockReturnValue(false)
  }))
}));

jest.mock('usb-detection', () => ({
  find: jest.fn().mockResolvedValue([
    {
      deviceName: 'Test Audio Interface',
      manufacturer: 'Test Manufacturer',
      vendorId: 1234,
      productId: 5678
    }
  ]),
  startMonitoring: jest.fn(),
  stopMonitoring: jest.fn(),
  on: jest.fn()
}));

jest.mock('pdf-parse', () => 
  jest.fn().mockResolvedValue({
    text: 'Mock PDF content for testing',
    numpages: 10,
    info: {
      Title: 'Test Manual',
      Author: 'Test Author',
      CreationDate: new Date()
    }
  })
);

jest.mock('axios', () => ({
  default: {
    get: jest.fn().mockResolvedValue({
      data: '<html><body>Mock HTML content</body></html>',
      headers: { 'content-type': 'text/html' }
    }),
    head: jest.fn().mockResolvedValue({
      headers: {
        'content-length': '1024',
        'last-modified': new Date().toISOString(),
        'etag': '"mock-etag"'
      }
    }),
    post: jest.fn().mockResolvedValue({
      data: { response: 'Mock local LLM response', eval_count: 50 }
    })
  },
  get: jest.fn().mockResolvedValue({
    data: '<html><body>Mock HTML content</body></html>',
    headers: { 'content-type': 'text/html' }
  }),
  head: jest.fn().mockResolvedValue({
    headers: {
      'content-length': '1024',
      'last-modified': new Date().toISOString(),
      'etag': '"mock-etag"'
    }
  }),
  post: jest.fn().mockResolvedValue({
    data: { response: 'Mock local LLM response', eval_count: 50 }
  })
}));

// Global test utilities
global.createMockDevice = (overrides = {}) => ({
  id: 'test-device-123',
  name: 'Test Device',
  manufacturer: 'Test Manufacturer',
  model: 'Test Model',
  type: 'midi_controller',
  connectionType: 'usb',
  isConnected: true,
  lastSeen: new Date(),
  ...overrides
});

global.createMockManual = (overrides = {}) => ({
  id: 'test-manual-456',
  deviceId: 'test-device-123',
  title: 'Test Manual',
  source: { type: 'local', strategy: 'test' },
  format: 'pdf',
  filePath: '/test/path/manual.pdf',
  downloadDate: new Date(),
  fileSize: 1024,
  language: 'en',
  isIndexed: false,
  ...overrides
});

global.createMockConfig = (overrides = {}) => ({
  device: {
    scanInterval: 5000,
    includeTypes: ['midi', 'audio'],
    autoRefresh: true,
    deviceTimeout: 30000
  },
  manual: {
    localPaths: ['./test-data/manuals'],
    autoMatch: true,
    matchConfidenceThreshold: 0.7,
    searchStrategies: ['local', 'manufacturer', 'database'],
    cacheDuration: 86400000,
    supportedFormats: ['pdf', 'html', 'txt', 'md']
  },
  vectordb: {
    provider: 'chromadb',
    chromadb: {
      path: './test-data/chromadb',
      persistDirectory: true,
      collectionName: 'test-manuals'
    }
  },
  embedding: {
    provider: 'openai',
    model: 'text-embedding-3-small',
    chunkSize: 500,
    chunkOverlap: 50,
    maxTokens: 8191
  },
  llm: {
    provider: 'openai',
    model: 'gpt-4',
    temperature: 0.3,
    maxTokens: 2000,
    localModels: {
      enabled: false,
      endpoint: 'http://localhost:11434',
      model: 'llama2'
    }
  },
  logging: {
    level: 'error', // Reduce noise in tests
    file: './test-data/test.log'
  },
  mcp: {
    name: 'test-rtfm-mcp',
    version: '0.1.0'
  },
  ...overrides
});

// Suppress console logs during tests unless explicitly needed
const originalConsole = global.console;
global.console = {
  ...originalConsole,
  log: jest.fn(),
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: originalConsole.error // Keep errors visible
};

// Clean up after each test
afterEach(() => {
  jest.clearAllMocks();
});