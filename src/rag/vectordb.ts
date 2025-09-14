import { ChromaClient, Collection } from 'chromadb';
import { getLogger } from '../utils/logger.js';
import {
  Config,
  DocumentChunk,
  RAGError,
  ChunkMetadata
} from '../types/index.js';
import { SimpleVectorDB } from './simple-vectordb.js';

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

export class VectorDB {
  private logger = getLogger();
  private client!: ChromaClient;
  private collection: Collection | null = null;
  private readonly collectionName: string;
  private readonly persistPath: string;
  private fallbackDB: SimpleVectorDB | null = null;
  private usesFallback = false;

  constructor(private config: Config) {
    this.collectionName = config.vectordb.chromadb.collectionName;
    this.persistPath = config.vectordb.chromadb.serverUrl || config.vectordb.chromadb.path || 'http://localhost:8000';
    this.fallbackDB = new SimpleVectorDB(config);
  }

  public async initialize(): Promise<void> {
    try {
      this.logger.info('Initializing ChromaDB vector database');

      // Initialize ChromaDB client with server URL
      this.client = new ChromaClient({
        path: this.persistPath
      });
      this.logger.info(`Connecting to ChromaDB server at: ${this.persistPath}`);

      // Create or get collection
      await this.createCollection();

      this.logger.info(`ChromaDB initialized with collection: ${this.collectionName}`);
    } catch (error) {
      this.logger.warn('ChromaDB initialization failed, falling back to simple vector database', error);
      
      // Fall back to simple vector database
      this.usesFallback = true;
      await this.fallbackDB!.initialize();
      this.logger.info('Successfully initialized fallback vector database');
    }
  }

  private async createCollection(): Promise<void> {
    try {
      // List existing collections to check if ours exists
      const collections = await this.client.listCollections();
      const collectionExists = collections.some((col: any) =>
        (typeof col === 'string' ? col : col.name) === this.collectionName
      );

      if (collectionExists) {
        // Get existing collection
        this.collection = await this.client.getOrCreateCollection({
          name: this.collectionName
        });
        this.logger.debug(`Using existing collection: ${this.collectionName}`);
      } else {
        // Create new collection
        this.logger.debug(`Creating new collection: ${this.collectionName}`);
        this.collection = await this.client.createCollection({
          name: this.collectionName,
          metadata: {
            description: 'Audio device manual chunks with embeddings',
            created: new Date().toISOString()
          }
        });
      }
    } catch (error) {
      this.logger.error('Failed to create/get collection', error);
      throw error;
    }
  }

  public async indexChunks(chunks: ChunkWithEmbedding[]): Promise<void> {
    if (this.usesFallback) {
      return this.fallbackDB!.indexChunks(chunks);
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    this.logger.debug(`Indexing ${chunks.length} chunks`);

    try {
      // Prepare data for ChromaDB
      const ids = chunks.map(chunk => chunk.id);
      const embeddings = chunks.map(chunk => chunk.embedding);
      const documents = chunks.map(chunk => chunk.content);
      const metadatas = chunks.map(chunk => ({
        deviceId: chunk.metadata.deviceId,
        manualId: chunk.metadata.manualId,
        page: chunk.metadata.page || 0,
        chapter: chunk.metadata.chapter || '',
        section: chunk.metadata.section || '',
        chunkIndex: chunk.metadata.chunkIndex,
        source: chunk.metadata.source,
        indexedAt: new Date().toISOString()
      }));

      // Add chunks to collection
      await this.collection.add({
        ids,
        embeddings,
        documents,
        metadatas
      });

      this.logger.info(`Successfully indexed ${chunks.length} chunks`);
    } catch (error) {
      this.logger.error('Failed to index chunks', error);
      throw new RAGError(`Chunk indexing failed: ${error}`, 'INDEX_FAILED');
    }
  }

  public async search(
    queryEmbedding: number[],
    options: SearchOptions = {}
  ): Promise<DocumentChunk[]> {
    if (this.usesFallback) {
      return this.fallbackDB!.search(queryEmbedding, options);
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    const { filter, limit = 10, threshold = -0.5 } = options;

    try {
      this.logger.debug(`Searching for ${limit} similar chunks with threshold ${threshold}`);
      this.logger.debug(`Query embedding length: ${queryEmbedding.length}`);
      this.logger.debug(`Filter: ${JSON.stringify(filter)}`);

      const results = await this.collection.query({
        queryEmbeddings: [queryEmbedding],
        nResults: limit,
        where: filter
      });

      this.logger.debug(`ChromaDB raw results: ${JSON.stringify({
        idsLength: results.ids?.[0]?.length || 0,
        hasDistances: !!results.distances?.[0],
        distancesLength: results.distances?.[0]?.length || 0,
        hasDocuments: !!results.documents?.[0],
        documentsLength: results.documents?.[0]?.length || 0,
        hasMetadatas: !!results.metadatas?.[0],
        metadatasLength: results.metadatas?.[0]?.length || 0
      })}`);

      if (!results.ids || !results.ids[0] || results.ids[0].length === 0) {
        this.logger.warn('No search results found from ChromaDB - this might indicate:');
        this.logger.warn('1. No documents indexed in the collection');
        this.logger.warn('2. Query embedding generation failed');
        this.logger.warn('3. ChromaDB connection issues');
        
        // Let's get collection count to verify data exists
        try {
          const count = await this.collection.count();
          this.logger.warn(`Collection contains ${count} total documents`);
          
          if (count > 0) {
            // Try a simple get to verify collection has data
            const sample = await this.collection.get({ limit: 1 });
            this.logger.debug(`Sample document from collection: ${JSON.stringify({
              hasSample: !!sample.ids?.[0],
              sampleId: sample.ids?.[0]
            })}`);
          }
        } catch (countError) {
          this.logger.error('Failed to get collection stats:', countError);
        }
        
        return [];
      }

      // Convert results to DocumentChunk format
      const chunks: DocumentChunk[] = [];
      const ids = results.ids[0];
      const documents = results.documents?.[0] || [];
      const metadatas = results.metadatas?.[0] || [];
      const distances = results.distances?.[0] || [];

      this.logger.debug(`Processing ${ids.length} results from ChromaDB`);
      let filteredCount = 0;

      for (let i = 0; i < ids.length; i++) {
        const distance = distances[i] || 0;
        const similarity = 1 - distance; // Convert distance to similarity
        
        this.logger.debug(`Result ${i}: distance=${distance.toFixed(4)}, similarity=${similarity.toFixed(4)}, threshold=${threshold}`);
        
        // Filter by threshold
        if (similarity < threshold) {
          filteredCount++;
          this.logger.debug(`Filtered out result ${i} due to low similarity: ${similarity.toFixed(4)} < ${threshold}`);
          continue;
        }

        const metadata = metadatas[i] as any;
        chunks.push({
          id: ids[i],
          content: documents[i] || '',
          metadata: {
            deviceId: metadata?.deviceId || '',
            manualId: metadata?.manualId || '',
            page: metadata?.page,
            chapter: metadata?.chapter,
            section: metadata?.section,
            chunkIndex: metadata?.chunkIndex || 0,
            source: metadata?.source || ''
          },
          similarity
        });
      }

      this.logger.info(`Search completed: found ${chunks.length} relevant chunks (filtered ${filteredCount} below threshold)`);
      if (chunks.length > 0) {
        this.logger.debug(`Best match similarity: ${chunks[0].similarity?.toFixed(4)}`);
        this.logger.debug(`Worst match similarity: ${chunks[chunks.length - 1].similarity?.toFixed(4)}`);
      }
      return chunks;

    } catch (error) {
      this.logger.error('Vector search failed', error);
      throw new RAGError(`Vector search failed: ${error}`, 'SEARCH_FAILED');
    }
  }

  public async deleteByDevice(deviceId: string): Promise<void> {
    if (this.usesFallback) {
      return this.fallbackDB!.deleteByDevice(deviceId);
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      this.logger.info(`Deleting all chunks for device: ${deviceId}`);

      // ChromaDB delete by filter
      await this.collection.delete({
        where: { deviceId }
      });

      this.logger.info(`Successfully deleted chunks for device: ${deviceId}`);
    } catch (error) {
      this.logger.error(`Failed to delete chunks for device ${deviceId}`, error);
      throw new RAGError(`Chunk deletion failed: ${error}`, 'DELETE_FAILED');
    }
  }

  public async deleteByManual(manualId: string): Promise<void> {
    if (this.usesFallback) {
      return this.fallbackDB!.deleteByManual(manualId);
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      this.logger.info(`Deleting all chunks for manual: ${manualId}`);

      await this.collection.delete({
        where: { manualId }
      });

      this.logger.info(`Successfully deleted chunks for manual: ${manualId}`);
    } catch (error) {
      this.logger.error(`Failed to delete chunks for manual ${manualId}`, error);
      throw new RAGError(`Manual chunk deletion failed: ${error}`, 'DELETE_FAILED');
    }
  }

  public async getStats(): Promise<VectorDBStats> {
    if (this.usesFallback) {
      return this.fallbackDB!.getStats();
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      // Get collection count
      const count = await this.collection.count();

      // Get unique devices (this is a simplified approach)
      const allResults = await this.collection.get({
        limit: 10000 // Large limit to get all for counting
      });

      const deviceIds = new Set<string>();
      if (allResults.metadatas) {
        for (const metadata of allResults.metadatas) {
          if (metadata && typeof metadata === 'object' && 'deviceId' in metadata) {
            deviceIds.add((metadata as any).deviceId);
          }
        }
      }

      // Get all collections
      const collections = await this.client.listCollections();

      return {
        totalChunks: count,
        totalDevices: deviceIds.size,
        collections: Array.isArray(collections) ? collections : [this.collectionName],
        lastUpdated: new Date()
      };

    } catch (error) {
      this.logger.error('Failed to get VectorDB stats', error);
      throw new RAGError(`Stats retrieval failed: ${error}`, 'STATS_FAILED');
    }
  }

  public async reset(): Promise<void> {
    if (this.usesFallback) {
      return this.fallbackDB!.reset();
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      this.logger.warn('Resetting VectorDB - all data will be lost');

      // Delete the collection
      await this.client.deleteCollection({ name: this.collectionName });

      // Recreate the collection
      await this.createCollection();

      this.logger.info('VectorDB reset completed');
    } catch (error) {
      this.logger.error('Failed to reset VectorDB', error);
      throw new RAGError(`VectorDB reset failed: ${error}`, 'RESET_FAILED');
    }
  }

  public async getChunksByDevice(deviceId: string, limit: number = 100): Promise<DocumentChunk[]> {
    if (this.usesFallback) {
      return this.fallbackDB!.getChunksByDevice(deviceId, limit);
    }

    if (!this.collection) {
      throw new RAGError('VectorDB not initialized', 'VECTORDB_NOT_INITIALIZED');
    }

    try {
      const results = await this.collection.get({
        where: { deviceId },
        limit
      });

      if (!results.ids || results.ids.length === 0) {
        return [];
      }

      const chunks: DocumentChunk[] = [];
      for (let i = 0; i < results.ids.length; i++) {
        const metadata = results.metadatas?.[i] as any;
        chunks.push({
          id: results.ids[i],
          content: results.documents?.[i] || '',
          metadata: {
            deviceId: metadata?.deviceId || '',
            manualId: metadata?.manualId || '',
            page: metadata?.page,
            chapter: metadata?.chapter,
            section: metadata?.section,
            chunkIndex: metadata?.chunkIndex || 0,
            source: metadata?.source || ''
          }
        });
      }

      return chunks;
    } catch (error) {
      this.logger.error(`Failed to get chunks for device ${deviceId}`, error);
      throw new RAGError(`Chunk retrieval failed: ${error}`, 'RETRIEVAL_FAILED');
    }
  }

  public async close(): Promise<void> {
    try {
      if (this.usesFallback) {
        await this.fallbackDB!.close();
      }
      
      // ChromaDB client doesn't need explicit closing in most cases
      // But we can reset our references
      this.collection = null;
      this.logger.info('VectorDB connection closed');
    } catch (error) {
      this.logger.warn('Error closing VectorDB connection', error);
    }
  }
}