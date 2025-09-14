import * as fs from 'fs/promises';
import * as path from 'path';
import { getLogger } from '../utils/logger.js';
import { Config, RAGError } from '../types/index.js';

export interface CacheEntry<T = any> {
  key: string;
  data: T;
  timestamp: number;
  ttl: number;
  size: number;
}

export interface CacheStats {
  totalEntries: number;
  totalSize: number;
  hitRate: number;
  memoryUsage: number;
  diskUsage: number;
}

export interface CacheOptions {
  ttl?: number;
  priority?: 'low' | 'normal' | 'high';
  persistent?: boolean;
}

export class CacheManager {
  private logger = getLogger();
  private memoryCache = new Map<string, CacheEntry>();
  private cacheStats = {
    hits: 0,
    misses: 0,
    totalOperations: 0
  };
  private readonly maxMemorySize: number;
  private readonly cachePath: string;
  private readonly defaultTTL: number;
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor(private config: Config) {
    this.maxMemorySize = 100 * 1024 * 1024; // 100MB default
    // Use absolute path to avoid working directory issues
    const __filename = new URL(import.meta.url).pathname;
    const __dirname = path.dirname(__filename);
    this.cachePath = path.resolve(__dirname, '..', '..', 'data', 'cache');
    this.defaultTTL = 24 * 60 * 60 * 1000; // 24 hours
    this.initializeCache();
  }

  private async initializeCache(): Promise<void> {
    try {
      // Ensure cache directory exists
      await fs.mkdir(this.cachePath, { recursive: true });

      // Load persistent cache entries
      await this.loadPersistentCache();

      // Start cleanup routine
      this.startCleanupRoutine();

      this.logger.info('Cache manager initialized');
    } catch (error) {
      this.logger.error('Failed to initialize cache manager', error);
    }
  }

  public async get<T>(key: string): Promise<T | null> {
    this.cacheStats.totalOperations++;

    // Check memory cache first
    const memoryEntry = this.memoryCache.get(key);
    if (memoryEntry && this.isEntryValid(memoryEntry)) {
      this.cacheStats.hits++;
      return memoryEntry.data as T;
    }

    // Check persistent cache
    const persistentEntry = await this.getPersistentEntry<T>(key);
    if (persistentEntry && this.isEntryValid(persistentEntry)) {
      // Promote to memory cache
      this.memoryCache.set(key, persistentEntry);
      this.cacheStats.hits++;
      return persistentEntry.data;
    }

    this.cacheStats.misses++;
    return null;
  }

  public async set<T>(
    key: string, 
    data: T, 
    options: CacheOptions = {}
  ): Promise<void> {
    const ttl = options.ttl || this.defaultTTL;
    const timestamp = Date.now();
    const size = this.calculateSize(data);

    const entry: CacheEntry<T> = {
      key,
      data,
      timestamp,
      ttl,
      size
    };

    // Always store in memory cache
    this.memoryCache.set(key, entry);

    // Store persistently if requested
    if (options.persistent) {
      await this.setPersistentEntry(entry);
    }

    // Cleanup memory if needed
    await this.cleanupMemoryCache();

    this.logger.debug(`Cached entry: ${key} (${size} bytes, TTL: ${ttl}ms)`);
  }

  public async delete(key: string): Promise<void> {
    // Remove from memory cache
    this.memoryCache.delete(key);

    // Remove from persistent cache
    await this.deletePersistentEntry(key);

    this.logger.debug(`Deleted cache entry: ${key}`);
  }

  public async clear(): Promise<void> {
    // Clear memory cache
    this.memoryCache.clear();

    // Clear persistent cache
    try {
      const files = await fs.readdir(this.cachePath);
      await Promise.all(files.map(file => 
        fs.unlink(path.join(this.cachePath, file))
      ));
    } catch (error) {
      this.logger.warn('Failed to clear persistent cache', error);
    }

    this.logger.info('Cache cleared');
  }

  public getStats(): CacheStats {
    const memoryEntries = Array.from(this.memoryCache.values());
    const totalSize = memoryEntries.reduce((sum, entry) => sum + entry.size, 0);
    const hitRate = this.cacheStats.totalOperations > 0 ? 
      this.cacheStats.hits / this.cacheStats.totalOperations : 0;

    return {
      totalEntries: this.memoryCache.size,
      totalSize,
      hitRate,
      memoryUsage: totalSize,
      diskUsage: 0 // TODO: Calculate disk usage
    };
  }

  private isEntryValid(entry: CacheEntry): boolean {
    return Date.now() - entry.timestamp < entry.ttl;
  }

  private calculateSize(data: any): number {
    // Rough estimation of object size in bytes
    const jsonString = JSON.stringify(data);
    return Buffer.byteLength(jsonString, 'utf8');
  }

  private async cleanupMemoryCache(): Promise<void> {
    const currentSize = Array.from(this.memoryCache.values())
      .reduce((sum, entry) => sum + entry.size, 0);

    if (currentSize <= this.maxMemorySize) {
      return;
    }

    // Remove expired entries first
    const now = Date.now();
    for (const [key, entry] of this.memoryCache.entries()) {
      if (!this.isEntryValid(entry)) {
        this.memoryCache.delete(key);
      }
    }

    // If still over limit, remove oldest entries
    const remainingEntries = Array.from(this.memoryCache.entries());
    if (remainingEntries.length === 0) return;

    remainingEntries.sort(([, a], [, b]) => a.timestamp - b.timestamp);
    
    let cleanedSize = remainingEntries.reduce((sum, [, entry]) => sum + entry.size, 0);
    let i = 0;
    
    while (cleanedSize > this.maxMemorySize * 0.8 && i < remainingEntries.length) {
      const [key, entry] = remainingEntries[i];
      this.memoryCache.delete(key);
      cleanedSize -= entry.size;
      i++;
    }

    this.logger.debug(`Cleaned up memory cache: removed ${i} entries`);
  }

  private async loadPersistentCache(): Promise<void> {
    try {
      const files = await fs.readdir(this.cachePath);
      const cacheFiles = files.filter(file => file.endsWith('.cache'));

      for (const file of cacheFiles) {
        try {
          const filePath = path.join(this.cachePath, file);
          const data = await fs.readFile(filePath, 'utf-8');
          const entry: CacheEntry = JSON.parse(data);
          
          if (this.isEntryValid(entry)) {
            // Don't load into memory immediately, just validate
            this.logger.debug(`Found valid persistent cache entry: ${entry.key}`);
          } else {
            // Remove expired persistent entries
            await fs.unlink(filePath);
          }
        } catch (error) {
          this.logger.warn(`Failed to load cache file ${file}`, error);
        }
      }
    } catch (error) {
      this.logger.warn('Failed to load persistent cache', error);
    }
  }

  private async getPersistentEntry<T>(key: string): Promise<CacheEntry<T> | null> {
    try {
      const filePath = path.join(this.cachePath, `${this.sanitizeKey(key)}.cache`);
      const data = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(data) as CacheEntry<T>;
    } catch (error) {
      return null;
    }
  }

  private async setPersistentEntry<T>(entry: CacheEntry<T>): Promise<void> {
    try {
      const filePath = path.join(this.cachePath, `${this.sanitizeKey(entry.key)}.cache`);
      await fs.writeFile(filePath, JSON.stringify(entry, null, 2));
    } catch (error) {
      this.logger.warn(`Failed to save persistent cache entry: ${entry.key}`, error);
    }
  }

  private async deletePersistentEntry(key: string): Promise<void> {
    try {
      const filePath = path.join(this.cachePath, `${this.sanitizeKey(key)}.cache`);
      await fs.unlink(filePath);
    } catch (error) {
      // Ignore if file doesn't exist
    }
  }

  private sanitizeKey(key: string): string {
    return key.replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  private startCleanupRoutine(): void {
    this.cleanupInterval = setInterval(async () => {
      await this.performMaintenance();
    }, 60 * 60 * 1000); // Run every hour
  }

  private async performMaintenance(): Promise<void> {
    this.logger.debug('Performing cache maintenance');
    
    // Clean up expired memory entries
    const now = Date.now();
    let expiredCount = 0;
    
    for (const [key, entry] of this.memoryCache.entries()) {
      if (!this.isEntryValid(entry)) {
        this.memoryCache.delete(key);
        expiredCount++;
      }
    }

    // Clean up expired persistent entries
    try {
      const files = await fs.readdir(this.cachePath);
      const cacheFiles = files.filter(file => file.endsWith('.cache'));
      
      for (const file of cacheFiles) {
        const filePath = path.join(this.cachePath, file);
        try {
          const data = await fs.readFile(filePath, 'utf-8');
          const entry: CacheEntry = JSON.parse(data);
          
          if (!this.isEntryValid(entry)) {
            await fs.unlink(filePath);
            expiredCount++;
          }
        } catch (error) {
          // Remove corrupted cache files
          await fs.unlink(filePath);
        }
      }
    } catch (error) {
      this.logger.warn('Failed to cleanup persistent cache', error);
    }

    if (expiredCount > 0) {
      this.logger.debug(`Cache maintenance: removed ${expiredCount} expired entries`);
    }
  }

  public async stop(): Promise<void> {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    
    this.logger.info('Cache manager stopped');
  }

  // Utility methods for common cache patterns
  public async getOrSet<T>(
    key: string,
    factory: () => Promise<T>,
    options: CacheOptions = {}
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }

    const data = await factory();
    await this.set(key, data, options);
    return data;
  }

  public async invalidatePattern(pattern: RegExp): Promise<number> {
    let count = 0;
    
    // Invalidate memory cache
    for (const key of this.memoryCache.keys()) {
      if (pattern.test(key)) {
        this.memoryCache.delete(key);
        count++;
      }
    }

    // Invalidate persistent cache
    try {
      const files = await fs.readdir(this.cachePath);
      const cacheFiles = files.filter(file => file.endsWith('.cache'));
      
      for (const file of cacheFiles) {
        const key = file.replace('.cache', '');
        if (pattern.test(key)) {
          await fs.unlink(path.join(this.cachePath, file));
          count++;
        }
      }
    } catch (error) {
      this.logger.warn('Failed to invalidate persistent cache pattern', error);
    }

    this.logger.debug(`Invalidated ${count} cache entries matching pattern`);
    return count;
  }
}