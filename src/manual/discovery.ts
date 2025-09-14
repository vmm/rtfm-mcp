import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { getLogger } from '../utils/logger.js';
import { 
  Config, 
  AudioDevice, 
  Manual,
  ManualMatch,
  ManualSource,
  ManualError
} from '../types/index.js';
import { ManualFetcher } from './fetcher.js';
import { ManualStorage } from './storage.js';
import { CacheManager } from '../cache/manager.js';
import { PerformanceMonitor } from '../performance/monitor.js';

export interface DiscoveryResult {
  device: AudioDevice;
  manuals: ManualMatch[];
  sources: DiscoverySource[];
  discoveryTime: number;
  lastChecked: Date;
}

export interface DiscoverySource {
  type: 'manufacturer' | 'database' | 'community' | 'search';
  name: string;
  url: string;
  reliability: number;
  lastUpdated?: Date;
}

export interface UpdateCheckResult {
  hasUpdates: boolean;
  newManuals: string[];
  updatedManuals: string[];
  removedManuals: string[];
}

export interface BackgroundTaskStatus {
  id: string;
  type: 'discovery' | 'update_check' | 'bulk_fetch';
  status: 'pending' | 'running' | 'completed' | 'failed';
  progress: number;
  startTime: Date;
  endTime?: Date;
  result?: any;
  error?: string;
}

export class AdvancedManualDiscovery {
  private logger = getLogger();
  private fetcher: ManualFetcher;
  private storage: ManualStorage;
  private cache: CacheManager;
  private performanceMonitor: PerformanceMonitor;
  private backgroundTasks = new Map<string, BackgroundTaskStatus>();
  private discoverySchedule: NodeJS.Timeout | null = null;
  private readonly manualDatabases: DiscoverySource[];
  private readonly searchEngines: DiscoverySource[];

  constructor(
    private config: Config,
    cache: CacheManager,
    performanceMonitor: PerformanceMonitor
  ) {
    this.fetcher = new ManualFetcher(config);
    this.storage = new ManualStorage(config);
    this.cache = cache;
    this.performanceMonitor = performanceMonitor;
    
    this.manualDatabases = [
      {
        type: 'database',
        name: 'ManualsLib',
        url: 'https://www.manualslib.com',
        reliability: 0.9
      },
      {
        type: 'database',
        name: 'Manual Owl',
        url: 'https://www.manualowl.com',
        reliability: 0.8
      },
      {
        type: 'database',
        name: 'Manuals Cat',
        url: 'https://www.manualscat.com',
        reliability: 0.7
      }
    ];

    this.searchEngines = [
      {
        type: 'search',
        name: 'Google',
        url: 'https://www.google.com/search',
        reliability: 0.95
      },
      {
        type: 'search',
        name: 'DuckDuckGo',
        url: 'https://duckduckgo.com',
        reliability: 0.8
      }
    ];
  }

  public async discoverManuals(device: AudioDevice): Promise<DiscoveryResult> {
    const taskId = this.generateTaskId();
    const task = this.createBackgroundTask(taskId, 'discovery');
    
    return this.performanceMonitor.measureAsync('discover_manuals', async () => {
      try {
        this.logger.info(`Starting manual discovery for ${device.manufacturer} ${device.model}`);
        
        const startTime = Date.now();
        const sources: DiscoverySource[] = [];
        const allMatches: ManualMatch[] = [];

        // Check cache first
        const cacheKey = `discovery:${device.id}`;
        const cached = await this.cache.get<DiscoveryResult>(cacheKey);
        if (cached && this.isCacheValid(cached, 24 * 60 * 60 * 1000)) { // 24 hours
          this.updateTaskStatus(taskId, 'completed', 100, cached);
          return cached;
        }

        // Strategy 1: Manufacturer website
        task.progress = 10;
        try {
          const manufacturerMatches = await this.searchManufacturerSite(device);
          allMatches.push(...manufacturerMatches);
          sources.push({
            type: 'manufacturer',
            name: device.manufacturer,
            url: `https://${device.manufacturer.toLowerCase().replace(/\s+/g, '')}.com`,
            reliability: 0.95,
            lastUpdated: new Date()
          });
        } catch (error) {
          this.logger.warn(`Manufacturer search failed for ${device.manufacturer}`, error);
        }

        // Strategy 2: Manual databases
        task.progress = 30;
        for (const database of this.manualDatabases) {
          try {
            const dbMatches = await this.searchManualDatabase(device, database);
            allMatches.push(...dbMatches);
            sources.push({ ...database, lastUpdated: new Date() });
          } catch (error) {
            this.logger.warn(`Database search failed for ${database.name}`, error);
          }
        }

        // Strategy 3: Search engines
        task.progress = 60;
        for (const searchEngine of this.searchEngines) {
          try {
            const searchMatches = await this.searchEngine(device, searchEngine);
            allMatches.push(...searchMatches);
            sources.push({ ...searchEngine, lastUpdated: new Date() });
          } catch (error) {
            this.logger.warn(`Search engine query failed for ${searchEngine.name}`, error);
          }
        }

        // Strategy 4: Community sources and forums
        task.progress = 80;
        try {
          const communityMatches = await this.searchCommunitySource(device);
          allMatches.push(...communityMatches);
        } catch (error) {
          this.logger.warn('Community search failed', error);
        }

        // Deduplicate and rank results
        const uniqueMatches = this.deduplicateAndRank(allMatches);
        const discoveryTime = Date.now() - startTime;

        const result: DiscoveryResult = {
          device,
          manuals: uniqueMatches,
          sources,
          discoveryTime,
          lastChecked: new Date()
        };

        // Cache the result
        await this.cache.set(cacheKey, result, { 
          ttl: 24 * 60 * 60 * 1000, // 24 hours
          persistent: true 
        });

        task.progress = 100;
        this.updateTaskStatus(taskId, 'completed', 100, result);
        
        this.logger.info(`Discovery completed: found ${uniqueMatches.length} potential manuals in ${discoveryTime}ms`);
        return result;

      } catch (error) {
        this.updateTaskStatus(taskId, 'failed', task.progress, null, error instanceof Error ? error.message : String(error));
        throw error;
      }
    }, { deviceId: device.id });
  }

  public async checkForUpdates(device: AudioDevice): Promise<UpdateCheckResult> {
    return this.performanceMonitor.measureAsync('check_updates', async () => {
      this.logger.info(`Checking for manual updates for ${device.manufacturer} ${device.model}`);
      
      const result: UpdateCheckResult = {
        hasUpdates: false,
        newManuals: [],
        updatedManuals: [],
        removedManuals: []
      };

      // Get current manuals for the device
      const currentManuals = await this.storage.getManualsByDevice(device.id);
      const currentHashes = new Map<string, string>();
      
      for (const manual of currentManuals) {
        if (manual.metadata?.fileHash) {
          currentHashes.set(manual.url || manual.filePath || '', manual.metadata.fileHash);
        }
      }

      // Discover current manuals
      const discovery = await this.discoverManuals(device);
      
      for (const match of discovery.manuals) {
        const manual = match.manual;
        const key = manual.url || manual.filePath || '';
        
        if (!currentHashes.has(key)) {
          // New manual found
          result.newManuals.push(key);
          result.hasUpdates = true;
        } else {
          // Check if existing manual has been updated
          try {
            const newHash = await this.calculateRemoteFileHash(key);
            if (newHash && newHash !== currentHashes.get(key)) {
              result.updatedManuals.push(key);
              result.hasUpdates = true;
            }
          } catch (error) {
            this.logger.warn(`Failed to check update for ${key}`, error);
          }
        }
      }

      // Check for removed manuals
      const discoveredUrls = new Set(discovery.manuals.map(m => m.manual.url || m.manual.filePath || ''));
      for (const [url] of currentHashes) {
        if (!discoveredUrls.has(url)) {
          result.removedManuals.push(url);
          result.hasUpdates = true;
        }
      }

      this.logger.info(`Update check completed: ${result.newManuals.length} new, ${result.updatedManuals.length} updated, ${result.removedManuals.length} removed`);
      return result;
    }, { deviceId: device.id });
  }

  public async fetchManualsBulk(
    matches: ManualMatch[],
    options: { concurrency?: number; retryAttempts?: number } = {}
  ): Promise<Manual[]> {
    const taskId = this.generateTaskId();
    const task = this.createBackgroundTask(taskId, 'bulk_fetch');
    
    return this.performanceMonitor.measureAsync('bulk_fetch', async () => {
      try {
        this.logger.info(`Starting bulk fetch of ${matches.length} manuals`);
        
        const results = await this.performanceMonitor.processBatch(
          matches,
          async (match) => {
            try {
              const fetchResult = await this.fetcher.fetchFromURL(
                match.manual.deviceId,
                match.manual.url || match.manual.filePath || ''
              );
              
              if (fetchResult.success && fetchResult.manual) {
                await this.storage.saveManual(fetchResult.manual);
                return fetchResult.manual;
              }
              return null;
            } catch (error) {
              this.logger.warn(`Failed to fetch manual: ${match.manual.title}`, error);
              return null;
            }
          },
          {
            batchSize: 5,
            concurrency: options.concurrency || 3,
            retryAttempts: options.retryAttempts || 2,
            progressCallback: (progress) => {
              task.progress = progress.percentage;
            }
          }
        );

        const successfulFetches = results.filter(Boolean) as Manual[];
        this.updateTaskStatus(taskId, 'completed', 100, successfulFetches);
        
        this.logger.info(`Bulk fetch completed: ${successfulFetches.length}/${matches.length} manuals fetched`);
        return successfulFetches;

      } catch (error) {
        this.updateTaskStatus(taskId, 'failed', task.progress, null, error instanceof Error ? error.message : String(error));
        throw error;
      }
    });
  }

  public startAutoDiscovery(intervalHours: number = 24): void {
    if (this.discoverySchedule) {
      clearInterval(this.discoverySchedule);
    }

    this.discoverySchedule = setInterval(async () => {
      try {
        this.logger.info('Starting scheduled manual discovery');
        
        // Get all unique device IDs from storage
        const allManuals = await this.storage.loadManuals();
        const deviceIds = [...new Set(allManuals.map(m => m.deviceId))];
        
        for (const deviceId of deviceIds) {
          try {
            // This would need device info - simplified for now
            const mockDevice: AudioDevice = {
              id: deviceId,
              name: 'Auto Discovery Device',
              manufacturer: 'Unknown',
              model: 'Unknown',
              type: 'unknown' as any,
              connectionType: 'unknown' as any,
              isConnected: false,
              lastSeen: new Date()
            };
            
            const updates = await this.checkForUpdates(mockDevice);
            if (updates.hasUpdates) {
              this.logger.info(`Found updates for device ${deviceId}: ${updates.newManuals.length} new, ${updates.updatedManuals.length} updated`);
            }
          } catch (error) {
            this.logger.warn(`Auto discovery failed for device ${deviceId}`, error);
          }
        }
      } catch (error) {
        this.logger.error('Scheduled discovery failed', error);
      }
    }, intervalHours * 60 * 60 * 1000);

    this.logger.info(`Auto discovery scheduled every ${intervalHours} hours`);
  }

  public stopAutoDiscovery(): void {
    if (this.discoverySchedule) {
      clearInterval(this.discoverySchedule);
      this.discoverySchedule = null;
      this.logger.info('Auto discovery stopped');
    }
  }

  public getBackgroundTaskStatus(taskId: string): BackgroundTaskStatus | null {
    return this.backgroundTasks.get(taskId) || null;
  }

  public getAllBackgroundTasks(): BackgroundTaskStatus[] {
    return Array.from(this.backgroundTasks.values());
  }

  private async searchManufacturerSite(device: AudioDevice): Promise<ManualMatch[]> {
    // Enhanced manufacturer-specific search logic
    const matches: ManualMatch[] = [];
    
    try {
      const urls = await this.fetcher.searchManufacturerSite(device.manufacturer, device.model);
      
      for (const url of urls) {
        const match: ManualMatch = {
          manual: {
            id: this.generateManualId(url, device.id),
            deviceId: device.id,
            title: `${device.manufacturer} ${device.model} Manual`,
            source: { type: 'manufacturer', url, strategy: 'manufacturer_search' },
            format: 'pdf',
            url,
            downloadDate: new Date(),
            fileSize: 0,
            language: 'en',
            isIndexed: false
          },
          confidence: 0.9,
          reasoning: 'Found on official manufacturer website',
          strategy: 'manufacturer_search'
        };
        
        matches.push(match);
      }
    } catch (error) {
      this.logger.warn(`Manufacturer site search failed for ${device.manufacturer}`, error);
    }
    
    return matches;
  }

  private async searchManualDatabase(device: AudioDevice, database: DiscoverySource): Promise<ManualMatch[]> {
    const matches: ManualMatch[] = [];
    
    try {
      // Implement database-specific search logic
      const searchTerms = [
        `${device.manufacturer} ${device.model}`,
        `${device.manufacturer} ${device.model} manual`,
        `${device.manufacturer} ${device.model} user guide`
      ];

      for (const term of searchTerms) {
        const results = await this.performWebSearch(database.url, term);
        
        for (const result of results) {
          const match: ManualMatch = {
            manual: {
              id: this.generateManualId(result.url, device.id),
              deviceId: device.id,
              title: result.title,
              source: { type: 'database', url: result.url, strategy: 'database_search' },
              format: this.extractFormat(result.url),
              url: result.url,
              downloadDate: new Date(),
              fileSize: 0,
              language: 'en',
              isIndexed: false
            },
            confidence: database.reliability * this.calculateRelevanceScore(result.title, device),
            reasoning: `Found in ${database.name} database`,
            strategy: 'database_search'
          };
          
          matches.push(match);
        }
      }
    } catch (error) {
      this.logger.warn(`Database search failed for ${database.name}`, error);
    }
    
    return matches;
  }

  private async searchEngine(device: AudioDevice, searchEngine: DiscoverySource): Promise<ManualMatch[]> {
    const matches: ManualMatch[] = [];
    
    try {
      const query = `"${device.manufacturer}" "${device.model}" manual filetype:pdf`;
      const results = await this.performWebSearch(searchEngine.url, query);
      
      for (const result of results.slice(0, 5)) { // Limit to top 5 results
        const match: ManualMatch = {
          manual: {
            id: this.generateManualId(result.url, device.id),
            deviceId: device.id,
            title: result.title,
            source: { type: 'search', url: result.url, strategy: 'search_engine' },
            format: this.extractFormat(result.url),
            url: result.url,
            downloadDate: new Date(),
            fileSize: 0,
            language: 'en',
            isIndexed: false
          },
          confidence: searchEngine.reliability * this.calculateRelevanceScore(result.title, device) * 0.8, // Lower confidence for search results
          reasoning: `Found via ${searchEngine.name} search`,
          strategy: 'search_engine'
        };
        
        matches.push(match);
      }
    } catch (error) {
      this.logger.warn(`Search engine query failed for ${searchEngine.name}`, error);
    }
    
    return matches;
  }

  private async searchCommunitySource(device: AudioDevice): Promise<ManualMatch[]> {
    // Search community forums, GitHub, etc.
    const matches: ManualMatch[] = [];
    
    // This would implement searches on:
    // - GitHub repositories
    // - Audio forums
    // - Reddit communities
    // - Discord servers
    
    return matches;
  }

  private async performWebSearch(baseUrl: string, query: string): Promise<Array<{ title: string; url: string }>> {
    // Simplified web search implementation
    // In production, this would use proper search APIs
    const results: Array<{ title: string; url: string }> = [];
    
    try {
      // For demo purposes, return empty results
      // Real implementation would use search APIs or web scraping
      this.logger.debug(`Web search: ${query} on ${baseUrl}`);
    } catch (error) {
      this.logger.warn('Web search failed', error);
    }
    
    return results;
  }

  private calculateRelevanceScore(title: string, device: AudioDevice): number {
    const titleLower = title.toLowerCase();
    const manufacturerLower = device.manufacturer.toLowerCase();
    const modelLower = device.model.toLowerCase();
    
    let score = 0;
    
    if (titleLower.includes(manufacturerLower)) score += 0.4;
    if (titleLower.includes(modelLower)) score += 0.4;
    if (titleLower.includes('manual') || titleLower.includes('guide')) score += 0.2;
    
    return Math.min(score, 1.0);
  }

  private deduplicateAndRank(matches: ManualMatch[]): ManualMatch[] {
    const uniqueUrls = new Map<string, ManualMatch>();
    
    for (const match of matches) {
      const url = match.manual.url || match.manual.filePath || '';
      const existing = uniqueUrls.get(url);
      
      if (!existing || match.confidence > existing.confidence) {
        uniqueUrls.set(url, match);
      }
    }
    
    return Array.from(uniqueUrls.values())
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 20); // Limit to top 20 results
  }

  private async calculateRemoteFileHash(url: string): Promise<string | null> {
    try {
      const response = await axios.head(url, { timeout: 10000 });
      const etag = response.headers.etag;
      const lastModified = response.headers['last-modified'];
      const contentLength = response.headers['content-length'];
      
      // Create a simple hash from headers
      const hashInput = `${etag || ''}:${lastModified || ''}:${contentLength || ''}`;
      return crypto.createHash('md5').update(hashInput).digest('hex');
    } catch (error) {
      return null;
    }
  }

  private isCacheValid(cached: DiscoveryResult, maxAgeMs: number): boolean {
    const lastChecked = cached.lastChecked instanceof Date
      ? cached.lastChecked
      : new Date(cached.lastChecked);
    return Date.now() - lastChecked.getTime() < maxAgeMs;
  }

  private extractFormat(url: string): string {
    const extension = path.extname(new URL(url).pathname).toLowerCase();
    return extension.slice(1) || 'pdf';
  }

  private generateTaskId(): string {
    return crypto.randomBytes(8).toString('hex');
  }

  private generateManualId(url: string, deviceId: string): string {
    const hash = crypto.createHash('md5').update(`${url}:${deviceId}`).digest('hex');
    return `discovery_${hash}`;
  }

  private createBackgroundTask(id: string, type: BackgroundTaskStatus['type']): BackgroundTaskStatus {
    const task: BackgroundTaskStatus = {
      id,
      type,
      status: 'running',
      progress: 0,
      startTime: new Date()
    };
    
    this.backgroundTasks.set(id, task);
    return task;
  }

  private updateTaskStatus(
    id: string, 
    status: BackgroundTaskStatus['status'], 
    progress: number, 
    result?: any, 
    error?: string
  ): void {
    const task = this.backgroundTasks.get(id);
    if (task) {
      task.status = status;
      task.progress = progress;
      if (status === 'completed' || status === 'failed') {
        task.endTime = new Date();
      }
      if (result) task.result = result;
      if (error) task.error = error;
    }
  }

  public async stop(): Promise<void> {
    this.stopAutoDiscovery();
    this.backgroundTasks.clear();
    this.logger.info('Advanced manual discovery stopped');
  }
}