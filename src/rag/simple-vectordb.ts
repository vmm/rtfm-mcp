import { getLogger } from '../utils/logger.js';
import * as fs from 'fs-extra';
import * as path from 'path';
import {
  Config,
  DocumentChunk,
  RAGError,
  ChunkMetadata
} from '../types/index.js';

export interface SearchOptions {
  filter?: Record<string, any>;
  limit?: number;
  threshold?: number;
}

export interface VectorDBStats {
  totalChunks: number;
  totalDevices: number;
  collections: string[];
  lastUpdated: Date;
}

export interface ChunkWithEmbedding extends DocumentChunk {
  embedding: number[];
}

/**
 * Simple in-memory vector database fallback
 * Used when ChromaDB is not available or configured
 */
export class SimpleVectorDB {
  private logger = getLogger();
  private chunks: Map<string, ChunkWithEmbedding> = new Map();
  private initialized = false;
  private persistPath: string;

  constructor(private config: Config) {
    // Use absolute path for persistence
    const configPath = config.vectordb?.simple?.persistPath || 'data/simple-vectordb.json';
    this.persistPath = path.resolve(process.cwd(), configPath);
  }

  public async initialize(): Promise<void> {
    try {
      this.logger.info(`Initializing simple vector database with persistence at: ${this.persistPath}`);
      
      // Ensure directory exists
      await fs.ensureDir(path.dirname(this.persistPath));
      
      // Load existing data if available
      await this.loadFromDisk();
      
      this.initialized = true;
      this.logger.info(`Simple vector database initialized successfully with ${this.chunks.size} existing chunks`);
    } catch (error) {
      this.logger.error('Failed to initialize simple vector database', error);
      throw new RAGError(`Simple VectorDB initialization failed: ${error}`, 'VECTORDB_INIT_FAILED');
    }
  }

  public async indexChunks(chunks: ChunkWithEmbedding[]): Promise<void> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    this.logger.debug(`Indexing ${chunks.length} chunks in simple vector database`);

    try {
      for (const chunk of chunks) {
        this.chunks.set(chunk.id, { ...chunk });
      }
      
      // Persist to disk after indexing
      await this.saveToDisk();
      
      this.logger.info(`Successfully indexed ${chunks.length} chunks and saved to disk`);
    } catch (error) {
      this.logger.error('Failed to index chunks', error);
      throw new RAGError(`Chunk indexing failed: ${error}`, 'INDEX_FAILED');
    }
  }

  public async search(
    queryEmbedding: number[],
    options: SearchOptions = {}
  ): Promise<DocumentChunk[]> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    const { filter, limit = 10, threshold = 0.7 } = options;

    try {
      this.logger.debug(`Searching for ${limit} similar chunks with threshold ${threshold}`);

      const results: Array<DocumentChunk & { similarity: number }> = [];

      // Simple cosine similarity search
      for (const chunk of this.chunks.values()) {
        // Apply filter if provided
        if (filter) {
          let matches = true;
          for (const [key, value] of Object.entries(filter)) {
            if ((chunk.metadata as any)[key] !== value) {
              matches = false;
              break;
            }
          }
          if (!matches) continue;
        }

        // Calculate cosine similarity
        const similarity = this.cosineSimilarity(queryEmbedding, chunk.embedding);
        
        if (similarity >= threshold) {
          results.push({
            id: chunk.id,
            content: chunk.content,
            metadata: chunk.metadata,
            similarity
          });
        }
      }

      // Sort by similarity and limit results
      results.sort((a, b) => b.similarity - a.similarity);
      const limitedResults = results.slice(0, limit);

      this.logger.debug(`Found ${limitedResults.length} relevant chunks`);
      return limitedResults;

    } catch (error) {
      this.logger.error('Vector search failed', error);
      throw new RAGError(`Vector search failed: ${error}`, 'SEARCH_FAILED');
    }
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) {
      return 0;
    }

    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }

    const magnitude = Math.sqrt(normA) * Math.sqrt(normB);
    return magnitude === 0 ? 0 : dotProduct / magnitude;
  }

  public async deleteByDevice(deviceId: string): Promise<void> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      this.logger.info(`Deleting all chunks for device: ${deviceId}`);

      let deleteCount = 0;
      for (const [id, chunk] of this.chunks) {
        if (chunk.metadata.deviceId === deviceId) {
          this.chunks.delete(id);
          deleteCount++;
        }
      }

      // Persist changes to disk
      await this.saveToDisk();

      this.logger.info(`Successfully deleted ${deleteCount} chunks for device: ${deviceId}`);
    } catch (error) {
      this.logger.error(`Failed to delete chunks for device ${deviceId}`, error);
      throw new RAGError(`Chunk deletion failed: ${error}`, 'DELETE_FAILED');
    }
  }

  public async deleteByManual(manualId: string): Promise<void> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      this.logger.info(`Deleting all chunks for manual: ${manualId}`);

      let deleteCount = 0;
      for (const [id, chunk] of this.chunks) {
        if (chunk.metadata.manualId === manualId) {
          this.chunks.delete(id);
          deleteCount++;
        }
      }

      // Persist changes to disk
      await this.saveToDisk();

      this.logger.info(`Successfully deleted ${deleteCount} chunks for manual: ${manualId}`);
    } catch (error) {
      this.logger.error(`Failed to delete chunks for manual ${manualId}`, error);
      throw new RAGError(`Manual chunk deletion failed: ${error}`, 'DELETE_FAILED');
    }
  }

  public async getStats(): Promise<VectorDBStats> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      const deviceIds = new Set<string>();
      for (const chunk of this.chunks.values()) {
        deviceIds.add(chunk.metadata.deviceId);
      }

      return {
        totalChunks: this.chunks.size,
        totalDevices: deviceIds.size,
        collections: ['simple_memory_collection'],
        lastUpdated: new Date()
      };

    } catch (error) {
      this.logger.error('Failed to get VectorDB stats', error);
      throw new RAGError(`Stats retrieval failed: ${error}`, 'STATS_FAILED');
    }
  }

  public async reset(): Promise<void> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      this.logger.warn('Resetting simple VectorDB - all data will be lost');
      this.chunks.clear();
      
      // Remove persisted file
      if (await fs.pathExists(this.persistPath)) {
        await fs.remove(this.persistPath);
      }
      
      this.logger.info('Simple VectorDB reset completed');
    } catch (error) {
      this.logger.error('Failed to reset simple VectorDB', error);
      throw new RAGError(`VectorDB reset failed: ${error}`, 'RESET_FAILED');
    }
  }

  public async getChunksByDevice(deviceId: string, limit: number = 100): Promise<DocumentChunk[]> {
    if (!this.initialized) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      const results: DocumentChunk[] = [];
      let count = 0;

      for (const chunk of this.chunks.values()) {
        if (chunk.metadata.deviceId === deviceId && count < limit) {
          results.push({
            id: chunk.id,
            content: chunk.content,
            metadata: chunk.metadata
          });
          count++;
        }
      }

      return results;
    } catch (error) {
      this.logger.error(`Failed to get chunks for device ${deviceId}`, error);
      throw new RAGError(`Chunk retrieval failed: ${error}`, 'RETRIEVAL_FAILED');
    }
  }

  public async close(): Promise<void> {
    try {
      // Save to disk before closing
      if (this.initialized) {
        await this.saveToDisk();
      }
      
      this.chunks.clear();
      this.initialized = false;
      this.logger.info('Simple VectorDB connection closed and data saved');
    } catch (error) {
      this.logger.warn('Error closing simple VectorDB connection', error);
    }
  }

  private async loadFromDisk(): Promise<void> {
    try {
      if (await fs.pathExists(this.persistPath)) {
        this.logger.debug(`Loading vector database from: ${this.persistPath}`);
        const data = await fs.readJson(this.persistPath);
        
        if (data && data.chunks && Array.isArray(data.chunks)) {
          this.chunks.clear();
          for (const chunk of data.chunks) {
            this.chunks.set(chunk.id, chunk);
          }
          this.logger.info(`Loaded ${this.chunks.size} chunks from disk`);
        } else {
          this.logger.debug('No valid data found in persist file, starting fresh');
        }
      } else {
        this.logger.debug('No persist file found, starting with empty database');
      }
    } catch (error) {
      this.logger.warn(`Failed to load from disk: ${error}. Starting with empty database.`);
      this.chunks.clear();
    }
  }

  private async saveToDisk(): Promise<void> {
    try {
      const data = {
        version: '1.0',
        timestamp: new Date().toISOString(),
        chunks: Array.from(this.chunks.values())
      };
      
      await fs.writeJson(this.persistPath, data, { spaces: 2 });
      this.logger.debug(`Saved ${this.chunks.size} chunks to disk`);
    } catch (error) {
      this.logger.error(`Failed to save to disk: ${error}`);
      // Don't throw here to avoid breaking the main operation
    }
  }
}