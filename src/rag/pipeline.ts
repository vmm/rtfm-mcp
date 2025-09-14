import { getLogger } from '../utils/logger.js';
import { 
  QueryResult, 
  SearchResult, 
  DocumentChunk,
  Context,
  Config,
  RAGError 
} from '../types/index.js';
import { VectorDB } from './vectordb.js';
import { EmbeddingService } from './embeddings.js';
import { DocumentProcessor } from './processor.js';
import { LLMService } from '../llm/service.js';

export class RAGPipeline {
  private logger = getLogger();
  private vectorDB: VectorDB;
  private embeddings: EmbeddingService;
  private processor: DocumentProcessor;
  private llm: LLMService;

  constructor(private config: Config) {
    this.vectorDB = new VectorDB(config);
    this.embeddings = new EmbeddingService(config);
    this.processor = new DocumentProcessor(config);
    this.llm = new LLMService(config);
  }

  public async initialize(): Promise<void> {
    try {
      await this.vectorDB.initialize();
      await this.embeddings.initialize();
      this.logger.info('RAG pipeline initialized successfully');
    } catch (error) {
      this.logger.error('Failed to initialize RAG pipeline', error);
      throw new RAGError('RAG pipeline initialization failed', 'INIT_FAILED');
    }
  }

  public async indexManual(manualPath: string, deviceId: string): Promise<void> {
    this.logger.info(`Indexing manual: ${manualPath} for device: ${deviceId}`);

    try {
      // Validate document first
      const validation = await this.processor.validateDocument(manualPath);
      if (!validation.valid) {
        throw new RAGError(`Document validation failed: ${validation.reason}`, 'VALIDATION_FAILED');
      }

      // Process document into chunks
      const chunks = await this.processor.processDocument(manualPath, deviceId);
      this.logger.debug(`Document processed into ${chunks.length} chunks`);

      if (chunks.length === 0) {
        this.logger.warn(`No chunks created from document: ${manualPath}`);
        return;
      }

      // Generate embeddings for chunks
      const chunksWithEmbeddings = await this.embeddings.generateEmbeddings(chunks);
      this.logger.debug(`Generated embeddings for ${chunksWithEmbeddings.length} chunks`);

      // Store in vector database
      await this.vectorDB.indexChunks(chunksWithEmbeddings);
      this.logger.info(`Successfully indexed ${chunksWithEmbeddings.length} chunks for device ${deviceId}`);

    } catch (error) {
      this.logger.error(`Failed to index manual ${manualPath}`, error);
      throw new RAGError(`Manual indexing failed: ${error}`, 'INDEX_FAILED');
    }
  }

  public async query(deviceId: string, query: string): Promise<QueryResult> {
    this.logger.debug(`Querying manual for device ${deviceId}: ${query}`);

    try {
      // Generate query embedding
      this.logger.debug(`Generating query embedding for: "${query}"`);
      const queryEmbedding = await this.embeddings.generateQueryEmbedding(query);
      this.logger.debug(`Query embedding generated successfully (${queryEmbedding.length} dimensions)`);

      // Search vector database
      this.logger.debug(`Searching vector database with device filter: ${deviceId}`);
      const relevantChunks = await this.vectorDB.search(queryEmbedding, {
        filter: { deviceId },
        limit: 5
      });
      this.logger.debug(`Vector search completed: found ${relevantChunks.length} chunks`);

      if (relevantChunks.length === 0) {
        this.logger.warn(`No relevant chunks found for device ${deviceId} and query "${query}"`);
        return {
          answer: 'No relevant information found in the manual for this device.',
          sources: [],
          confidence: 0,
          deviceId,
          query
        };
      }

      // Log chunk details
      this.logger.debug(`Relevant chunks for LLM:`);
      relevantChunks.forEach((chunk, idx) => {
        this.logger.debug(`  Chunk ${idx}: similarity=${chunk.similarity?.toFixed(4)}, content="${chunk.content.substring(0, 100)}..."`);
      });

      // Generate answer using LLM
      this.logger.debug(`Calling LLM service to generate answer with ${relevantChunks.length} chunks`);
      const answer = await this.llm.generateAnswer(query, relevantChunks);
      this.logger.debug(`LLM answer generated successfully: "${answer.substring(0, 100)}..."`);

      // Calculate confidence based on chunk similarities
      const confidence = this.calculateConfidence(relevantChunks);
      this.logger.debug(`Calculated confidence: ${confidence.toFixed(4)}`);

      const result = {
        answer,
        sources: relevantChunks,
        confidence,
        deviceId,
        query
      };

      this.logger.info(`Query completed successfully for device ${deviceId}: answer length=${answer.length}, confidence=${confidence.toFixed(4)}, sources=${relevantChunks.length}`);
      return result;

    } catch (error) {
      this.logger.error(`Failed to query manual for device ${deviceId}`, error);
      if (error instanceof Error) {
        this.logger.error(`Error details: ${error.message}`);
        this.logger.error(`Error stack: ${error.stack}`);
      }
      throw new RAGError(`Query failed: ${error}`, 'QUERY_FAILED');
    }
  }

  public async searchAllManuals(query: string): Promise<SearchResult> {
    this.logger.debug(`Searching all manuals: ${query}`);

    try {
      // Generate query embedding
      const queryEmbedding = await this.embeddings.generateQueryEmbedding(query);

      // Search across all devices
      const allChunks = await this.vectorDB.search(queryEmbedding, {
        limit: 20
      });

      // Group by device
      const deviceChunks = new Map<string, DocumentChunk[]>();
      for (const chunk of allChunks) {
        const deviceId = chunk.metadata.deviceId;
        if (!deviceChunks.has(deviceId)) {
          deviceChunks.set(deviceId, []);
        }
        deviceChunks.get(deviceId)!.push(chunk);
      }

      // Get device information for each device with results
      const devices = await this.getDevicesInfo(Array.from(deviceChunks.keys()));

      return {
        devices,
        chunks: allChunks,
        query,
        totalResults: allChunks.length
      };

    } catch (error) {
      this.logger.error(`Failed to search all manuals`, error);
      throw new RAGError(`Search failed: ${error}`, 'SEARCH_FAILED');
    }
  }

  public async getContext(deviceId: string, topic: string): Promise<Context> {
    this.logger.debug(`Getting context for device ${deviceId}, topic: ${topic}`);

    try {
      // Get device information
      const deviceInfo = await this.getDeviceInfo(deviceId);
      if (!deviceInfo) {
        throw new RAGError(`Device not found: ${deviceId}`, 'DEVICE_NOT_FOUND');
      }

      // Search for relevant chunks
      const topicEmbedding = await this.embeddings.generateQueryEmbedding(topic);
      const relevantChunks = await this.vectorDB.search(topicEmbedding, {
        filter: { deviceId },
        limit: 10
      });

      // Generate summary
      const summary = await this.llm.generateSummary(topic, relevantChunks);

      return {
        deviceInfo,
        relevantChunks,
        topic,
        summary
      };

    } catch (error) {
      this.logger.error(`Failed to get context for device ${deviceId}`, error);
      throw new RAGError(`Context retrieval failed: ${error}`, 'CONTEXT_FAILED');
    }
  }

  private calculateConfidence(chunks: DocumentChunk[]): number {
    if (chunks.length === 0) return 0;

    // Average similarity scores
    const avgSimilarity = chunks.reduce((sum, chunk) =>
      sum + (chunk.similarity || 0), 0) / chunks.length;

    // Convert similarity to confidence (0-1 scale)
    // ChromaDB returns cosine distances, where smaller distance = higher similarity
    // Distance of 0 = identical, distance of 2 = completely opposite
    // We convert this to a 0-1 confidence scale
    const confidence = Math.max(0, Math.min(1, 1 - (Math.abs(avgSimilarity) / 2)));
    
    this.logger.debug(`Confidence calculation: avgSimilarity=${avgSimilarity.toFixed(4)}, confidence=${confidence.toFixed(4)}`);
    return confidence;
  }

  private async getDevicesInfo(deviceIds: string[]): Promise<any[]> {
    // TODO: Integrate with the device discovery service from Phase 1
    // For now, return basic device info
    return deviceIds.map(id => ({
      id,
      name: `Device ${id}`,
      type: 'unknown',
      manufacturer: 'Unknown',
      connectionType: 'unknown',
      isConnected: false
    }));
  }

  private async getDeviceInfo(deviceId: string): Promise<any> {
    // TODO: Integrate with the device discovery service from Phase 1
    // This should call src/devices/discovery.ts methods
    return {
      id: deviceId,
      name: `Device ${deviceId}`,
      type: 'unknown',
      manufacturer: 'Unknown',
      connectionType: 'unknown',
      isConnected: false
    };
  }

  public async deleteDeviceManuals(deviceId: string): Promise<void> {
    this.logger.info(`Deleting all manual data for device: ${deviceId}`);

    try {
      await this.vectorDB.deleteByDevice(deviceId);
      this.logger.info(`Successfully deleted manual data for device ${deviceId}`);
    } catch (error) {
      this.logger.error(`Failed to delete manual data for device ${deviceId}`, error);
      throw new RAGError(`Manual deletion failed: ${error}`, 'DELETE_FAILED');
    }
  }

  public async getStats(): Promise<any> {
    try {
      return await this.vectorDB.getStats();
    } catch (error) {
      this.logger.error('Failed to get RAG stats', error);
      return {
        totalChunks: 0,
        totalDevices: 0,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  public async stop(): Promise<void> {
    try {
      await this.vectorDB.close();
      this.logger.info('RAG pipeline stopped');
    } catch (error) {
      this.logger.error('Error stopping RAG pipeline', error);
    }
  }
}