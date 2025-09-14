import { getLogger } from '../utils/logger.js';
import { 
  QueryResult, 
  SearchResult, 
  DocumentChunk,
  Context,
  Config,
  RAGError 
} from '../types/index.js';
import { RAGPipeline } from './pipeline.js';
import { EmbeddingService } from './embeddings.js';
import { CacheManager } from '../cache/manager.js';
import { PerformanceMonitor } from '../performance/monitor.js';

export class CachedRAGPipeline {
  private logger = getLogger();
  private pipeline: RAGPipeline;
  private embeddings: EmbeddingService;
  private cache: CacheManager;
  private performanceMonitor: PerformanceMonitor;

  constructor(private config: Config) {
    this.pipeline = new RAGPipeline(config);
    this.embeddings = new EmbeddingService(config);
    this.cache = new CacheManager(config);
    this.performanceMonitor = new PerformanceMonitor(config, this.cache);
  }

  public async initialize(): Promise<void> {
    await this.performanceMonitor.measureAsync('pipeline_init', async () => {
      await this.pipeline.initialize();
      await this.embeddings.initialize();
    });
    this.logger.info('Cached RAG pipeline initialized with performance monitoring');
  }

  public async indexManual(manualPath: string, deviceId: string): Promise<void> {
    await this.performanceMonitor.measureAsync('index_manual', async () => {
      // Clear cached queries for this device when manual is reindexed
      await this.cache.invalidatePattern(new RegExp(`^query:${deviceId}:`));
      await this.cache.invalidatePattern(new RegExp(`^context:${deviceId}:`));
      
      await this.pipeline.indexManual(manualPath, deviceId);
      
      // Cache the indexing completion
      await this.cache.set(
        `indexed:${deviceId}:${manualPath}`,
        { timestamp: Date.now(), status: 'completed' },
        { ttl: 24 * 60 * 60 * 1000, persistent: true } // 24 hours
      );
    }, { deviceId, manualPath });
  }

  public async query(deviceId: string, query: string): Promise<QueryResult> {
    const cacheKey = `query:${deviceId}:${this.hashQuery(query)}`;
    
    return this.performanceMonitor.measureAsync('query', async () => {
      // Try cache first
      const cached = await this.cache.get<QueryResult>(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit for query: ${query.substring(0, 50)}...`);
        return cached;
      }

      // Execute query
      const result = await this.pipeline.query(deviceId, query);
      
      // Cache result with TTL based on confidence
      const ttl = this.calculateCacheTTL(result.confidence);
      await this.cache.set(cacheKey, result, { 
        ttl, 
        persistent: result.confidence > 0.8 
      });
      
      return result;
    }, { deviceId, queryLength: query.length });
  }

  public async searchAllManuals(query: string): Promise<SearchResult> {
    const cacheKey = `search:all:${this.hashQuery(query)}`;
    
    return this.performanceMonitor.measureAsync('search_all', async () => {
      const cached = await this.cache.get<SearchResult>(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit for search: ${query.substring(0, 50)}...`);
        return cached;
      }

      const result = await this.pipeline.searchAllManuals(query);
      
      // Cache search results for 1 hour
      await this.cache.set(cacheKey, result, { 
        ttl: 60 * 60 * 1000,
        persistent: result.totalResults > 0
      });
      
      return result;
    }, { queryLength: query.length });
  }

  public async getContext(deviceId: string, topic: string): Promise<Context> {
    const cacheKey = `context:${deviceId}:${this.hashQuery(topic)}`;
    
    return this.performanceMonitor.measureAsync('get_context', async () => {
      const cached = await this.cache.get<Context>(cacheKey);
      if (cached) {
        this.logger.debug(`Cache hit for context: ${topic.substring(0, 50)}...`);
        return cached;
      }

      const result = await this.pipeline.getContext(deviceId, topic);
      
      // Cache context for 2 hours
      await this.cache.set(cacheKey, result, { 
        ttl: 2 * 60 * 60 * 1000,
        persistent: true
      });
      
      return result;
    }, { deviceId, topic });
  }

  public async batchQuery(
    queries: Array<{ deviceId: string; query: string }>,
    options: { concurrency?: number; retryAttempts?: number } = {}
  ): Promise<QueryResult[]> {
    const { concurrency = 5, retryAttempts = 2 } = options;
    
    return this.performanceMonitor.measureAsync('batch_query', async () => {
      return this.performanceMonitor.processBatch(
        queries,
        async ({ deviceId, query }) => {
          return this.query(deviceId, query);
        },
        {
          batchSize: 10,
          concurrency,
          retryAttempts,
          progressCallback: (progress) => {
            this.logger.debug(`Batch query progress: ${progress.percentage.toFixed(1)}%`);
          }
        }
      );
    }, { queryCount: queries.length });
  }

  public async preloadCache(deviceId: string, commonQueries: string[]): Promise<void> {
    this.logger.info(`Preloading cache for device ${deviceId} with ${commonQueries.length} queries`);
    
    await this.performanceMonitor.measureAsync('preload_cache', async () => {
      await this.performanceMonitor.processBatch(
        commonQueries,
        async (query) => {
          const cacheKey = `query:${deviceId}:${this.hashQuery(query)}`;
          const cached = await this.cache.get(cacheKey);
          
          if (!cached) {
            // Execute and cache the query
            await this.query(deviceId, query);
          }
        },
        {
          batchSize: 5,
          concurrency: 3,
          retryAttempts: 1
        }
      );
    }, { deviceId, queryCount: commonQueries.length });
  }

  public async warmupEmbeddings(texts: string[]): Promise<void> {
    this.logger.info(`Warming up embeddings for ${texts.length} texts`);
    
    await this.performanceMonitor.measureAsync('warmup_embeddings', async () => {
      await this.performanceMonitor.processBatch(
        texts,
        async (text) => {
          const cacheKey = `embedding:${this.hashQuery(text)}`;
          const cached = await this.cache.get(cacheKey);
          
          if (!cached) {
            // Generate and cache embedding
            const embedding = await this.embeddings.generateQueryEmbedding(text);
            await this.cache.set(cacheKey, embedding, { 
              ttl: 24 * 60 * 60 * 1000, // 24 hours
              persistent: true 
            });
          }
        },
        {
          batchSize: 20,
          concurrency: 5,
          retryAttempts: 2
        }
      );
    }, { textCount: texts.length });
  }

  public async getPerformanceStats(): Promise<any> {
    const systemMetrics = await this.performanceMonitor.getSystemMetrics();
    const cacheStats = this.cache.getStats();
    const ragStats = await this.pipeline.getStats();
    
    return {
      system: systemMetrics,
      cache: cacheStats,
      rag: ragStats,
      performance: {
        queryResponseTime: this.performanceMonitor.getAverageResponseTime('query'),
        searchResponseTime: this.performanceMonitor.getAverageResponseTime('search_all'),
        indexingResponseTime: this.performanceMonitor.getAverageResponseTime('index_manual'),
        successRate: this.performanceMonitor.getSuccessRate(),
        operationsPerSecond: this.performanceMonitor.getOperationsPerSecond()
      }
    };
  }

  public async optimizeCache(): Promise<void> {
    this.logger.info('Starting cache optimization');
    
    await this.performanceMonitor.measureAsync('optimize_cache', async () => {
      // Get performance metrics for different query types
      const queryMetrics = this.performanceMonitor.getMetrics('query', 24 * 60 * 60 * 1000); // 24 hours
      
      // Identify frequently used queries that aren't cached
      const frequentQueries = new Map<string, number>();
      queryMetrics.forEach(metric => {
        if (metric.metadata?.queryLength) {
          const key = `${metric.metadata.deviceId}:${metric.duration}`;
          frequentQueries.set(key, (frequentQueries.get(key) || 0) + 1);
        }
      });
      
      // Pre-cache frequent queries with high response times
      const slowFrequentQueries = Array.from(frequentQueries.entries())
        .filter(([key, count]) => count > 5) // Used more than 5 times
        .sort(([, a], [, b]) => b - a) // Sort by frequency
        .slice(0, 50); // Top 50
      
      this.logger.info(`Identified ${slowFrequentQueries.length} frequent queries for optimization`);
      
      // Additional optimization strategies could be implemented here
      // such as embedding pre-computation, index optimization, etc.
    });
  }

  public async invalidateDeviceCache(deviceId: string): Promise<void> {
    await this.performanceMonitor.measureAsync('invalidate_cache', async () => {
      const patterns = [
        new RegExp(`^query:${deviceId}:`),
        new RegExp(`^context:${deviceId}:`),
        new RegExp(`^indexed:${deviceId}:`)
      ];
      
      let totalInvalidated = 0;
      for (const pattern of patterns) {
        totalInvalidated += await this.cache.invalidatePattern(pattern);
      }
      
      this.logger.info(`Invalidated ${totalInvalidated} cache entries for device ${deviceId}`);
    }, { deviceId });
  }

  // Delegate methods to the underlying pipeline
  public async deleteDeviceManuals(deviceId: string): Promise<void> {
    await this.invalidateDeviceCache(deviceId);
    return this.pipeline.deleteDeviceManuals(deviceId);
  }

  public async getStats(): Promise<any> {
    return this.pipeline.getStats();
  }

  private hashQuery(query: string): string {
    // Simple hash function for query caching
    let hash = 0;
    for (let i = 0; i < query.length; i++) {
      const char = query.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36);
  }

  private calculateCacheTTL(confidence: number): number {
    // Higher confidence = longer cache TTL
    const baseTTL = 30 * 60 * 1000; // 30 minutes
    const maxTTL = 4 * 60 * 60 * 1000; // 4 hours
    
    // Ensure confidence is between 0 and 1
    const normalizedConfidence = Math.max(0, Math.min(1, confidence));
    
    const ttl = Math.floor(baseTTL + (normalizedConfidence * (maxTTL - baseTTL)));
    
    // Ensure TTL is always positive and reasonable
    return Math.max(ttl, baseTTL);
  }

  public async stop(): Promise<void> {
    await this.performanceMonitor.measureAsync('pipeline_stop', async () => {
      this.performanceMonitor.stop();
      await this.cache.stop();
      await this.pipeline.stop();
    });
    
    this.logger.info('Cached RAG pipeline stopped');
  }
}