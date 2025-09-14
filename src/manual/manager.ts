import { EventEmitter } from 'events';
import { getLogger } from '../utils/logger.js';
import { 
  Manual, 
  ScanResult, 
  FetchResult, 
  ManualMatch,
  ManualSource,
  Config,
  ManualError,
  AudioDevice
} from '../types/index.js';
import { LocalScanner } from './local-scanner.js';
import { ManualMatcher } from './matcher.js';
import { ManualFetcher } from './fetcher.js';
import { ManualStorage } from './storage.js';

export class ManualManager extends EventEmitter {
  private logger = getLogger();
  private localScanner: LocalScanner;
  private matcher: ManualMatcher;
  private fetcher: ManualFetcher;
  private storage: ManualStorage;
  private manuals: Map<string, Manual> = new Map();

  constructor(private config: Config) {
    super();
    
    this.localScanner = new LocalScanner(config);
    this.matcher = new ManualMatcher(config);
    this.fetcher = new ManualFetcher(config);
    this.storage = new ManualStorage(config);

    this.initializeManager();
  }

  private async initializeManager(): Promise<void> {
    try {
      // Load existing manuals from storage
      const existingManuals = await this.storage.loadManuals();
      for (const manual of existingManuals) {
        this.manuals.set(manual.id, manual);
      }
      
      this.logger.info(`Loaded ${existingManuals.length} existing manuals`);
    } catch (error) {
      this.logger.error('Failed to initialize manual manager', error);
    }
  }

  public async scanForManual(deviceId: string): Promise<ScanResult> {
    const startTime = Date.now();
    this.logger.info(`Starting manual scan for device: ${deviceId}`);

    try {
      const strategies = this.config.manual.searchStrategies || ['local'];
      const matches: ManualMatch[] = [];
      const usedStrategies: string[] = [];

      // Strategy 1: Local folder scan
      if (strategies.includes('local')) {
        try {
          const localMatches = await this.scanLocalManuals(deviceId);
          matches.push(...localMatches);
          usedStrategies.push('local');
          this.logger.debug(`Local scan found ${localMatches.length} matches`);
        } catch (error) {
          this.logger.warn('Local manual scan failed', error);
        }
      }

      // Strategy 2: Manufacturer websites
      if (strategies.includes('manufacturer') && matches.length === 0) {
        try {
          const manufacturerMatches = await this.scanManufacturerSites(deviceId);
          matches.push(...manufacturerMatches);
          usedStrategies.push('manufacturer');
          this.logger.debug(`Manufacturer scan found ${manufacturerMatches.length} matches`);
        } catch (error) {
          this.logger.warn('Manufacturer site scan failed', error);
        }
      }

      // Strategy 3: Manual databases
      if (strategies.includes('database') && matches.length === 0) {
        try {
          const databaseMatches = await this.scanManualDatabases(deviceId);
          matches.push(...databaseMatches);
          usedStrategies.push('database');
          this.logger.debug(`Database scan found ${databaseMatches.length} matches`);
        } catch (error) {
          this.logger.warn('Manual database scan failed', error);
        }
      }

      // Strategy 4: LLM-assisted search
      if (strategies.includes('llm') && matches.length === 0) {
        try {
          const llmMatches = await this.scanWithLLM(deviceId);
          matches.push(...llmMatches);
          usedStrategies.push('llm');
          this.logger.debug(`LLM scan found ${llmMatches.length} matches`);
        } catch (error) {
          this.logger.warn('LLM-assisted scan failed', error);
        }
      }

      const duration = Date.now() - startTime;
      const result: ScanResult = {
        deviceId,
        matches: matches.sort((a, b) => b.confidence - a.confidence),
        strategies: usedStrategies,
        duration
      };

      this.logger.info(`Manual scan completed for ${deviceId} in ${duration}ms. Found ${matches.length} matches.`);
      return result;

    } catch (error) {
      this.logger.error(`Manual scan failed for device ${deviceId}`, error);
      throw new ManualError(`Manual scan failed: ${error}`, 'SCAN_FAILED');
    }
  }

  public async fetchManual(deviceId: string, url?: string): Promise<FetchResult> {
    this.logger.info(`Fetching manual for device: ${deviceId}${url ? ` from: ${url}` : ''}`);

    try {
      let fetchResult: FetchResult;

      if (url) {
        // User-provided URL or path
        fetchResult = await this.fetcher.fetchFromURL(deviceId, url);
      } else {
        // Auto-discover and fetch
        const scanResult = await this.scanForManual(deviceId);
        
        if (scanResult.matches.length === 0) {
          return {
            success: false,
            error: 'No manual found for this device',
            source: { type: 'user' }
          };
        }

        // Try the best match
        const bestMatch = scanResult.matches[0];
        const manualUrl = bestMatch.manual.url || bestMatch.manual.filePath;
        
        if (!manualUrl) {
          return {
            success: false,
            error: 'No downloadable URL found for manual',
            source: bestMatch.manual.source
          };
        }

        fetchResult = await this.fetcher.fetchFromURL(deviceId, manualUrl);
      }

      if (fetchResult.success && fetchResult.manual) {
        // Store the manual
        await this.storage.saveManual(fetchResult.manual);
        this.manuals.set(fetchResult.manual.id, fetchResult.manual);
        
        this.emit('manualFetched', fetchResult.manual);
        this.logger.info(`Manual successfully fetched and stored for device ${deviceId}`);
      }

      return fetchResult;

    } catch (error) {
      this.logger.error(`Failed to fetch manual for device ${deviceId}`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        source: { type: 'user' }
      };
    }
  }

  public async listManuals(): Promise<Manual[]> {
    return Array.from(this.manuals.values());
  }

  public async getManual(manualId: string): Promise<Manual | undefined> {
    return this.manuals.get(manualId);
  }

  public async getManualsByDevice(deviceId: string): Promise<Manual[]> {
    return Array.from(this.manuals.values()).filter(manual => manual.deviceId === deviceId);
  }

  private async scanLocalManuals(deviceId: string): Promise<ManualMatch[]> {
    // Get device info for matching
    const device = await this.getDeviceInfo(deviceId);
    if (!device) {
      throw new ManualError(`Device not found: ${deviceId}`, 'DEVICE_NOT_FOUND');
    }

    // Scan local folders
    const localFiles = await this.localScanner.scanFolders();
    
    // Use LLM to match files to device
    const matches = await this.matcher.matchManuals(device, localFiles);
    
    // Filter by confidence threshold
    const threshold = this.config.manual.matchConfidenceThreshold || 0.6;
    return matches.filter(match => match.confidence >= threshold);
  }

  private async scanManufacturerSites(deviceId: string): Promise<ManualMatch[]> {
    // This would implement manufacturer-specific scrapers
    // For now, return empty array
    this.logger.debug(`Manufacturer site scanning not yet implemented for ${deviceId}`);
    return [];
  }

  private async scanManualDatabases(deviceId: string): Promise<ManualMatch[]> {
    // This would implement manual database scrapers
    // For now, return empty array
    this.logger.debug(`Manual database scanning not yet implemented for ${deviceId}`);
    return [];
  }

  private async scanWithLLM(deviceId: string): Promise<ManualMatch[]> {
    // This would use LLM to search for manual URLs
    // For now, return empty array
    this.logger.debug(`LLM-assisted scanning not yet implemented for ${deviceId}`);
    return [];
  }

  private async getDeviceInfo(deviceId: string): Promise<AudioDevice | undefined> {
    // This would get device info from the discovery service
    // For now, return undefined - will be implemented when integrating with discovery
    return undefined;
  }

  public async indexManual(deviceId: string, source: string): Promise<void> {
    this.logger.info(`Indexing manual for device ${deviceId} from source: ${source}`);
    
    try {
      // Fetch the manual if not already stored
      const existingManuals = await this.getManualsByDevice(deviceId);
      let manual = existingManuals.find(m => m.filePath === source || m.url === source);
      
      if (!manual) {
        const fetchResult = await this.fetchManual(deviceId, source);
        if (!fetchResult.success || !fetchResult.manual) {
          throw new ManualError('Failed to fetch manual for indexing', 'FETCH_FAILED');
        }
        manual = fetchResult.manual;
      }

      // Mark as indexed (actual indexing will be done by RAG pipeline)
      manual.isIndexed = true;
      await this.storage.saveManual(manual);
      this.manuals.set(manual.id, manual);
      
      this.emit('manualIndexed', manual);
      this.logger.info(`Manual indexed for device ${deviceId}`);

    } catch (error) {
      this.logger.error(`Failed to index manual for device ${deviceId}`, error);
      throw new ManualError(`Manual indexing failed: ${error}`, 'INDEX_FAILED');
    }
  }

  public stop(): void {
    this.logger.info('Manual manager stopped');
  }
}