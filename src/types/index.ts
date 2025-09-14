// Core device types
export interface AudioDevice {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  type: DeviceType;
  connectionType: ConnectionType;
  vendorId?: number;
  productId?: number;
  serialNumber?: string;
  isConnected: boolean;
  lastSeen: Date;
  metadata?: Record<string, any>;
}

export enum DeviceType {
  MIDI_CONTROLLER = 'midi_controller',
  MIDI_INTERFACE = 'midi_interface',
  AUDIO_INTERFACE = 'audio_interface',
  USB_MIXER = 'usb_mixer',
  WEBCAM = 'webcam',
  MICROPHONE = 'microphone',
  HEADPHONES = 'headphones',
  SPEAKERS = 'speakers',
  UNKNOWN = 'unknown'
}

export enum ConnectionType {
  USB = 'usb',
  MIDI = 'midi',
  BLUETOOTH = 'bluetooth',
  NETWORK = 'network'
}

export interface DetailedDeviceInfo extends AudioDevice {
  capabilities: DeviceCapabilities;
  ports?: MidiPort[];
  audioChannels?: AudioChannels;
  specifications?: DeviceSpecs;
}

export interface DeviceCapabilities {
  midiInput: boolean;
  midiOutput: boolean;
  audioInput: boolean;
  audioOutput: boolean;
  sampleRates?: number[];
  bitDepths?: number[];
}

export interface MidiPort {
  id: string;
  name: string;
  type: 'input' | 'output';
  isOpen: boolean;
}

export interface AudioChannels {
  inputs: number;
  outputs: number;
  maxSampleRate: number;
  bitDepth: number;
}

export interface DeviceSpecs {
  dimensions?: string;
  weight?: string;
  powerConsumption?: string;
  operatingSystem?: string[];
  driverRequired?: boolean;
}

// Manual and RAG types
export interface Manual {
  id: string;
  deviceId: string;
  title: string;
  source: ManualSource;
  format: string;
  filePath?: string;
  url?: string;
  downloadDate: Date;
  fileSize: number;
  language: string;
  version?: string;
  isIndexed: boolean;
  metadata?: ManualMetadata;
}

export interface ManualSource {
  type: 'local' | 'manufacturer' | 'database' | 'llm' | 'user' | 'search' | 'community';
  url?: string;
  confidence?: number;
  strategy?: string;
}

export interface ManualMetadata {
  pageCount?: number;
  author?: string;
  creationDate?: Date;
  topics?: string[];
  chapters?: string[];
  fileHash?: string;
}

export interface ManualMatch {
  manual: Manual;
  confidence: number;
  reasoning: string;
  strategy: string;
}

export interface FetchResult {
  success: boolean;
  manual?: Manual;
  error?: string;
  source: ManualSource;
}

export interface ScanResult {
  deviceId: string;
  matches: ManualMatch[];
  strategies: string[];
  duration: number;
}

// RAG types
export interface QueryResult {
  answer: string;
  sources: DocumentChunk[];
  confidence: number;
  deviceId: string;
  query: string;
}

export interface SearchResult {
  devices: AudioDevice[];
  chunks: DocumentChunk[];
  query: string;
  totalResults: number;
}

export interface DocumentChunk {
  id: string;
  content: string;
  metadata: ChunkMetadata;
  similarity?: number;
}

export interface ChunkMetadata {
  deviceId: string;
  manualId: string;
  page?: number;
  chapter?: string;
  section?: string;
  chunkIndex: number;
  source: string;
}

export interface IndexResult {
  success: boolean;
  chunksIndexed: number;
  error?: string;
  manualId: string;
  deviceId: string;
}

export interface Context {
  deviceInfo: DetailedDeviceInfo;
  relevantChunks: DocumentChunk[];
  topic: string;
  summary: string;
}

// Configuration types
export interface Config {
  device: DeviceConfig;
  manual: ManualConfig;
  vectordb: VectorDBConfig;
  embedding: EmbeddingConfig;
  llm: LLMConfig;
  logging: LoggingConfig;
  mcp: MCPConfig;
}

export interface DeviceConfig {
  scanInterval: number;
  includeTypes: string[];
  autoRefresh: boolean;
  deviceTimeout: number;
}

export interface ManualConfig {
  localPaths: string[];
  autoMatch: boolean;
  matchConfidenceThreshold: number;
  searchStrategies: string[];
  cacheDuration: number;
  supportedFormats: string[];
}

export interface VectorDBConfig {
  provider: 'chromadb' | 'pinecone' | 'simple';
  chromadb: ChromaDBConfig;
  pinecone: PineconeConfig;
  simple?: SimpleVectorDBConfig;
}

export interface ChromaDBConfig {
  path?: string;
  serverUrl?: string;
  persistDirectory?: boolean;
  collectionName: string;
}

export interface PineconeConfig {
  apiKey: string;
  environment: string;
  index: string;
}

export interface SimpleVectorDBConfig {
  persistPath: string;
}

export interface EmbeddingConfig {
  provider: string;
  model: string;
  chunkSize: number;
  chunkOverlap: number;
  maxTokens: number;
}

export interface LLMConfig {
  provider: string;
  model: string;
  temperature: number;
  maxTokens: number;
  localModels: {
    enabled: boolean;
    endpoint: string;
    model: string;
  };
}

export interface LoggingConfig {
  level: string;
  file: string;
}

export interface MCPConfig {
  name: string;
  version: string;
}

// MCP Tool types
export interface MCPTool {
  name: string;
  description: string;
  inputSchema: any;
}

// Error types
export class AudioDeviceError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
    this.name = 'AudioDeviceError';
  }
}

export class ManualError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
    this.name = 'ManualError';
  }
}

export class RAGError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
    this.name = 'RAGError';
  }
}