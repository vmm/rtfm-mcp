import { getLogger } from '../utils/logger.js';
import { Config, RAGError } from '../types/index.js';
import { CacheManager } from '../cache/manager.js';

export interface PerformanceMetrics {
  operation: string;
  duration: number;
  timestamp: number;
  success: boolean;
  metadata?: Record<string, any>;
}

export interface SystemMetrics {
  memory: {
    used: number;
    free: number;
    total: number;
    heapUsed: number;
    heapTotal: number;
  };
  cache: {
    hitRate: number;
    totalEntries: number;
    memoryUsage: number;
  };
  operations: {
    averageResponseTime: number;
    totalOperations: number;
    successRate: number;
    operationsPerSecond: number;
  };
  timestamp: number;
}

export interface BatchProcessingOptions {
  batchSize: number;
  concurrency: number;
  retryAttempts: number;
  progressCallback?: (progress: BatchProgress) => void;
}

export interface BatchProgress {
  completed: number;
  total: number;
  percentage: number;
  currentBatch: number;
  totalBatches: number;
  elapsed: number;
  estimated: number;
}

export class PerformanceMonitor {
  private logger = getLogger();
  private metrics: PerformanceMetrics[] = [];
  private readonly maxMetrics = 10000;
  private systemMetricsInterval: NodeJS.Timeout | null = null;
  private cache: CacheManager;

  constructor(private config: Config, cache: CacheManager) {
    this.cache = cache;
    this.startSystemMonitoring();
  }

  public startTimer(operation: string): (success?: boolean, metadata?: Record<string, any>) => void {
    const startTime = Date.now();
    
    return (success: boolean = true, metadata?: Record<string, any>) => {
      const duration = Date.now() - startTime;
      this.recordMetric({
        operation,
        duration,
        timestamp: startTime,
        success,
        metadata
      });
    };
  }

  public async measureAsync<T>(
    operation: string,
    fn: () => Promise<T>,
    metadata?: Record<string, any>
  ): Promise<T> {
    const endTimer = this.startTimer(operation);
    
    try {
      const result = await fn();
      endTimer(true, metadata);
      return result;
    } catch (error) {
      endTimer(false, { ...metadata, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  public measure<T>(
    operation: string,
    fn: () => T,
    metadata?: Record<string, any>
  ): T {
    const endTimer = this.startTimer(operation);
    
    try {
      const result = fn();
      endTimer(true, metadata);
      return result;
    } catch (error) {
      endTimer(false, { ...metadata, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  private recordMetric(metric: PerformanceMetrics): void {
    this.metrics.push(metric);
    
    // Keep only recent metrics
    if (this.metrics.length > this.maxMetrics) {
      this.metrics = this.metrics.slice(-this.maxMetrics);
    }

    // Log slow operations
    if (metric.duration > 5000) { // 5 seconds
      this.logger.warn(`Slow operation detected: ${metric.operation} took ${metric.duration}ms`);
    }
  }

  public getMetrics(operation?: string, timeRange?: number): PerformanceMetrics[] {
    let filtered = this.metrics;
    
    if (operation) {
      filtered = filtered.filter(m => m.operation === operation);
    }
    
    if (timeRange) {
      const cutoff = Date.now() - timeRange;
      filtered = filtered.filter(m => m.timestamp > cutoff);
    }
    
    return filtered;
  }

  public getAverageResponseTime(operation?: string, timeRange?: number): number {
    const metrics = this.getMetrics(operation, timeRange);
    if (metrics.length === 0) return 0;
    
    return metrics.reduce((sum, m) => sum + m.duration, 0) / metrics.length;
  }

  public getSuccessRate(operation?: string, timeRange?: number): number {
    const metrics = this.getMetrics(operation, timeRange);
    if (metrics.length === 0) return 1;
    
    const successCount = metrics.filter(m => m.success).length;
    return successCount / metrics.length;
  }

  public getOperationsPerSecond(operation?: string, timeRange: number = 60000): number {
    const metrics = this.getMetrics(operation, timeRange);
    return metrics.length / (timeRange / 1000);
  }

  public async getSystemMetrics(): Promise<SystemMetrics> {
    const memUsage = process.memoryUsage();
    const cacheStats = this.cache.getStats();
    
    return {
      memory: {
        used: memUsage.rss,
        free: 0, // Not easily available in Node.js
        total: 0, // Not easily available in Node.js
        heapUsed: memUsage.heapUsed,
        heapTotal: memUsage.heapTotal
      },
      cache: {
        hitRate: cacheStats.hitRate,
        totalEntries: cacheStats.totalEntries,
        memoryUsage: cacheStats.memoryUsage
      },
      operations: {
        averageResponseTime: this.getAverageResponseTime(),
        totalOperations: this.metrics.length,
        successRate: this.getSuccessRate(),
        operationsPerSecond: this.getOperationsPerSecond()
      },
      timestamp: Date.now()
    };
  }

  private startSystemMonitoring(): void {
    this.systemMetricsInterval = setInterval(async () => {
      try {
        const metrics = await this.getSystemMetrics();
        
        // Log warnings for concerning metrics
        if (metrics.memory.heapUsed > metrics.memory.heapTotal * 0.9) {
          this.logger.warn('High memory usage detected', {
            heapUsed: metrics.memory.heapUsed,
            heapTotal: metrics.memory.heapTotal
          });
        }
        
        if (metrics.operations.successRate < 0.95) {
          this.logger.warn('Low success rate detected', {
            successRate: metrics.operations.successRate
          });
        }
        
        if (metrics.operations.averageResponseTime > 10000) {
          this.logger.warn('High average response time detected', {
            averageResponseTime: metrics.operations.averageResponseTime
          });
        }
        
      } catch (error) {
        this.logger.error('Failed to collect system metrics', error);
      }
    }, 30000); // Every 30 seconds
  }

  public stop(): void {
    if (this.systemMetricsInterval) {
      clearInterval(this.systemMetricsInterval);
      this.systemMetricsInterval = null;
    }
  }

  public clearMetrics(): void {
    this.metrics = [];
    this.logger.info('Performance metrics cleared');
  }

  // Batch processing utilities
  public async processBatch<T, R>(
    items: T[],
    processor: (item: T) => Promise<R>,
    options: BatchProcessingOptions
  ): Promise<R[]> {
    const { batchSize, concurrency, retryAttempts, progressCallback } = options;
    const startTime = Date.now();
    const totalBatches = Math.ceil(items.length / batchSize);
    const results: R[] = [];
    
    this.logger.info(`Starting batch processing: ${items.length} items in ${totalBatches} batches`);
    
    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
      const start = batchIndex * batchSize;
      const end = Math.min(start + batchSize, items.length);
      const batch = items.slice(start, end);
      
      const batchResults = await this.processConcurrentBatch(
        batch,
        processor,
        concurrency,
        retryAttempts
      );
      
      results.push(...batchResults);
      
      // Report progress
      if (progressCallback) {
        const elapsed = Date.now() - startTime;
        const completed = results.length;
        const percentage = (completed / items.length) * 100;
        const estimated = completed > 0 ? (elapsed / completed) * items.length : 0;
        
        progressCallback({
          completed,
          total: items.length,
          percentage,
          currentBatch: batchIndex + 1,
          totalBatches,
          elapsed,
          estimated
        });
      }
    }
    
    const totalTime = Date.now() - startTime;
    this.logger.info(`Batch processing completed: ${results.length} items processed in ${totalTime}ms`);
    
    return results;
  }

  private async processConcurrentBatch<T, R>(
    items: T[],
    processor: (item: T) => Promise<R>,
    concurrency: number,
    retryAttempts: number
  ): Promise<R[]> {
    const semaphore = new Semaphore(concurrency);
    
    const processWithRetry = async (item: T): Promise<R> => {
      await semaphore.acquire();
      
      try {
        let lastError: Error | null = null;
        
        for (let attempt = 0; attempt <= retryAttempts; attempt++) {
          try {
            return await processor(item);
          } catch (error) {
            lastError = error instanceof Error ? error : new Error(String(error));
            
            if (attempt < retryAttempts) {
              const delay = Math.min(1000 * Math.pow(2, attempt), 10000); // Exponential backoff
              await new Promise(resolve => setTimeout(resolve, delay));
              this.logger.debug(`Retrying operation (attempt ${attempt + 1}/${retryAttempts + 1})`);
            }
          }
        }
        
        throw lastError;
      } finally {
        semaphore.release();
      }
    };
    
    return Promise.all(items.map(processWithRetry));
  }
}

class Semaphore {
  private permits: number;
  private waiting: (() => void)[] = [];

  constructor(permits: number) {
    this.permits = permits;
  }

  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return;
    }

    return new Promise<void>(resolve => {
      this.waiting.push(resolve);
    });
  }

  release(): void {
    this.permits++;
    
    if (this.waiting.length > 0) {
      const next = this.waiting.shift();
      if (next) {
        this.permits--;
        next();
      }
    }
  }
}

// Connection pool for resource management
export class ConnectionPool<T> {
  private logger = getLogger();
  private pool: T[] = [];
  private active = new Set<T>();
  private waiting: (() => void)[] = [];
  private createConnection: () => Promise<T>;
  private destroyConnection: (connection: T) => Promise<void>;
  private validateConnection: (connection: T) => Promise<boolean>;
  private readonly maxSize: number;
  private readonly minSize: number;

  constructor(
    createFn: () => Promise<T>,
    destroyFn: (connection: T) => Promise<void>,
    validateFn: (connection: T) => Promise<boolean>,
    options: { maxSize?: number; minSize?: number } = {}
  ) {
    this.createConnection = createFn;
    this.destroyConnection = destroyFn;
    this.validateConnection = validateFn;
    this.maxSize = options.maxSize || 10;
    this.minSize = options.minSize || 2;
  }

  async acquire(): Promise<T> {
    // Try to get from pool first
    while (this.pool.length > 0) {
      const connection = this.pool.pop()!;
      
      try {
        if (await this.validateConnection(connection)) {
          this.active.add(connection);
          return connection;
        } else {
          await this.destroyConnection(connection);
        }
      } catch (error) {
        this.logger.warn('Failed to validate pooled connection', error);
        await this.destroyConnection(connection);
      }
    }

    // Create new connection if under limit
    if (this.active.size < this.maxSize) {
      try {
        const connection = await this.createConnection();
        this.active.add(connection);
        return connection;
      } catch (error) {
        this.logger.error('Failed to create new connection', error);
        throw error;
      }
    }

    // Wait for a connection to be released
    return new Promise<T>(resolve => {
      this.waiting.push(() => {
        this.acquire().then(resolve);
      });
    });
  }

  async release(connection: T): Promise<void> {
    if (!this.active.has(connection)) {
      return;
    }

    this.active.delete(connection);

    // If there are waiting requests, immediately reuse
    if (this.waiting.length > 0) {
      const waiter = this.waiting.shift();
      this.active.add(connection);
      waiter?.();
      return;
    }

    // Return to pool if under min size or destroy if over
    if (this.pool.length < this.minSize) {
      this.pool.push(connection);
    } else {
      await this.destroyConnection(connection);
    }
  }

  async close(): Promise<void> {
    // Close all active connections
    await Promise.all(
      Array.from(this.active).map(conn => this.destroyConnection(conn))
    );
    
    // Close all pooled connections
    await Promise.all(
      this.pool.map(conn => this.destroyConnection(conn))
    );

    this.active.clear();
    this.pool = [];
    this.waiting = [];

    this.logger.info('Connection pool closed');
  }

  getStats(): { active: number; pooled: number; waiting: number } {
    return {
      active: this.active.size,
      pooled: this.pool.length,
      waiting: this.waiting.length
    };
  }
}