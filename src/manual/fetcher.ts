import * as fs from 'fs/promises';
import { createWriteStream, accessSync } from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as https from 'https';
import * as http from 'http';
import { URL } from 'url';
import { getLogger } from '../utils/logger.js';
import { 
  Config, 
  FetchResult, 
  Manual,
  ManualSource,
  ManualError,
  ManualMetadata
} from '../types/index.js';

export interface DownloadProgress {
  downloaded: number;
  total: number;
  percentage: number;
}

export interface ManufacturerScraper {
  name: string;
  baseUrl: string;
  searchPath: string;
  downloadPath: string;
  searchFunction: (manufacturer: string, model: string) => Promise<string[]>;
  extractDownloadUrl: (pageUrl: string) => Promise<string | null>;
}

export class ManualFetcher {
  private logger = getLogger();
  private readonly downloadPath: string;
  private readonly scrapers: Map<string, ManufacturerScraper> = new Map();

  constructor(private config: Config) {
    // Use absolute path based on the project location
    this.downloadPath = this.resolveProjectPath('data', 'manuals', 'downloaded');
    this.initializeScrapers();
  }

  private resolveProjectPath(...pathSegments: string[]): string {
    // Method 1: Use the script location to find project root
    try {
      const scriptPath = new URL(import.meta.url).pathname;
      let currentDir = path.dirname(scriptPath);
      
      // If we're in dist/, go up to project root
      if (currentDir.includes('/dist/')) {
        currentDir = currentDir.replace(/\/dist.*$/, '');
      }
      
      const packageJsonPath = path.join(currentDir, 'package.json');
      accessSync(packageJsonPath);
      return path.resolve(currentDir, ...pathSegments);
    } catch {
      // Method 1 failed, continue to next
    }
    
    // Method 2: Hardcoded fallback for your specific setup
    const fallbackPath = '/Users/veli/code/automation/rtfm-mcp';
    try {
      const packageJsonPath = path.join(fallbackPath, 'package.json');
      accessSync(packageJsonPath);
      return path.resolve(fallbackPath, ...pathSegments);
    } catch {
      // Method 2 failed, continue to next
    }
    
    // Method 3: Try current working directory
    try {
      let currentDir = process.cwd();
      
      // If we're running the built JS from dist/, go up one level
      if (currentDir.endsWith('/dist') || currentDir.includes('/dist/')) {
        currentDir = path.dirname(currentDir);
      }
      
      const packageJsonPath = path.join(currentDir, 'package.json');
      accessSync(packageJsonPath);
      return path.resolve(currentDir, ...pathSegments);
    } catch {
      // Method 3 failed, use last resort
    }
    
    // Method 4: Use user home directory as last resort
    const homePath = path.join(os.homedir(), '.rtfm-mcp');
    return path.resolve(homePath, ...pathSegments);
  }

  private async ensureDownloadDirectory(): Promise<void> {
    try {
      await fs.mkdir(this.downloadPath, { recursive: true });
      this.logger.debug(`Download directory ensured: ${this.downloadPath}`);
    } catch (error) {
      this.logger.error(`Failed to create download directory: ${this.downloadPath}`, error);
      throw error; // Re-throw to propagate the error
    }
  }

  public async fetchFromURL(deviceId: string, url: string): Promise<FetchResult> {
    this.logger.info(`Fetching manual from URL: ${url}`);

    try {
      const source: ManualSource = this.determineSource(url);
      
      if (this.isLocalPath(url)) {
        return this.handleLocalFile(deviceId, url, source);
      } else {
        return this.downloadFromURL(deviceId, url, source);
      }

    } catch (error) {
      this.logger.error(`Failed to fetch manual from ${url}`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        source: { type: 'user' }
      };
    }
  }

  public async searchManufacturerSite(manufacturer: string, model: string): Promise<string[]> {
    this.logger.info(`Searching manufacturer sites for: ${manufacturer} ${model}`);
    
    const manufacturerKey = manufacturer.toLowerCase().replace(/\s+/g, '');
    const scraper = this.scrapers.get(manufacturerKey);
    
    if (!scraper) {
      this.logger.debug(`No scraper available for manufacturer: ${manufacturer}`);
      return [];
    }

    try {
      const urls = await scraper.searchFunction(manufacturer, model);
      this.logger.debug(`Found ${urls.length} potential URLs for ${manufacturer} ${model}`);
      return urls;
    } catch (error) {
      this.logger.warn(`Failed to search ${manufacturer} site`, error);
      return [];
    }
  }

  public async fetchFromManufacturer(deviceId: string, manufacturer: string, model: string): Promise<FetchResult> {
    this.logger.info(`Fetching manual from manufacturer: ${manufacturer} for model: ${model}`);

    try {
      const urls = await this.searchManufacturerSite(manufacturer, model);
      
      if (urls.length === 0) {
        return {
          success: false,
          error: `No manuals found on ${manufacturer} website`,
          source: { type: 'manufacturer' }
        };
      }

      // Try the first URL found
      const firstUrl = urls[0];
      return this.downloadFromURL(deviceId, firstUrl, { 
        type: 'manufacturer',
        url: firstUrl,
        strategy: 'manufacturer_scrape'
      });

    } catch (error) {
      this.logger.error(`Failed to fetch from manufacturer ${manufacturer}`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        source: { type: 'manufacturer' }
      };
    }
  }

  private async downloadFromURL(deviceId: string, url: string, source: ManualSource): Promise<FetchResult> {
    try {
      // Ensure download directory exists before downloading
      await this.ensureDownloadDirectory();
      
      // Generate filename
      const urlObj = new URL(url);
      const fileName = this.generateFileName(url, deviceId);
      const filePath = path.join(this.downloadPath, fileName);

      // Download the file
      const fileSize = await this.downloadFile(url, filePath);
      
      // Create manual object
      const manual = await this.createManualFromDownload(
        deviceId, 
        url, 
        filePath, 
        fileSize, 
        source
      );

      this.logger.info(`Successfully downloaded manual: ${fileName}`);
      
      return {
        success: true,
        manual,
        source
      };

    } catch (error) {
      this.logger.error(`Download failed for ${url}`, error);
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        source
      };
    }
  }

  private async downloadFile(url: string, filePath: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const urlObj = new URL(url);
      const client = urlObj.protocol === 'https:' ? https : http;
      
      const request = client.get(url, (response) => {
        if (response.statusCode === 302 || response.statusCode === 301) {
          // Handle redirects
          const redirectUrl = response.headers.location;
          if (redirectUrl) {
            this.downloadFile(redirectUrl, filePath)
              .then(resolve)
              .catch(reject);
            return;
          }
        }

        if (response.statusCode !== 200) {
          reject(new Error(`HTTP ${response.statusCode}: ${response.statusMessage}`));
          return;
        }

        const fileStream = createWriteStream(filePath);
        let downloadedBytes = 0;
        const totalBytes = parseInt(response.headers['content-length'] || '0', 10);

        response.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          fileStream.write(chunk);
          
          // Log progress for large files
          if (totalBytes > 1024 * 1024) { // > 1MB
            const percentage = totalBytes > 0 ? (downloadedBytes / totalBytes) * 100 : 0;
            if (downloadedBytes % (1024 * 1024) === 0) { // Log every MB
              this.logger.debug(`Download progress: ${percentage.toFixed(1)}%`);
            }
          }
        });

        response.on('end', () => {
          fileStream.end();
          resolve(downloadedBytes);
        });

        response.on('error', (error) => {
          fileStream.destroy();
          reject(error);
        });
      });

      request.on('error', reject);
      request.setTimeout(30000, () => {
        request.destroy();
        reject(new Error('Download timeout'));
      });
    });
  }

  private async handleLocalFile(deviceId: string, filePath: string, source: ManualSource): Promise<FetchResult> {
    try {
      const stats = await fs.stat(filePath);
      const manual = await this.createManualFromDownload(
        deviceId,
        filePath,
        filePath,
        stats.size,
        source
      );

      return {
        success: true,
        manual,
        source
      };

    } catch (error) {
      return {
        success: false,
        error: `Local file not accessible: ${error}`,
        source
      };
    }
  }

  private async createManualFromDownload(
    deviceId: string,
    sourceUrl: string,
    filePath: string,
    fileSize: number,
    source: ManualSource
  ): Promise<Manual> {
    const id = this.generateManualId(sourceUrl, deviceId);
    const format = this.extractFormat(filePath);
    const title = this.generateTitle(sourceUrl, filePath);
    
    let metadata: ManualMetadata | undefined;
    try {
      metadata = await this.extractMetadata(filePath, format);
    } catch (error) {
      this.logger.warn(`Failed to extract metadata from ${filePath}`, error);
    }

    const manual: Manual = {
      id,
      deviceId,
      title,
      source: {
        ...source,
        url: sourceUrl
      },
      format,
      filePath,
      url: this.isLocalPath(sourceUrl) ? undefined : sourceUrl,
      downloadDate: new Date(),
      fileSize,
      language: 'en', // Default, could be enhanced with detection
      isIndexed: false,
      metadata
    };

    return manual;
  }

  private initializeScrapers(): void {
    // Native Instruments scraper
    this.scrapers.set('nativeinstruments', {
      name: 'Native Instruments',
      baseUrl: 'https://www.native-instruments.com',
      searchPath: '/en/support/',
      downloadPath: '/downloads/',
      searchFunction: this.scrapeNativeInstruments.bind(this),
      extractDownloadUrl: this.extractNIDownloadUrl.bind(this)
    });

    // Behringer scraper
    this.scrapers.set('behringer', {
      name: 'Behringer',
      baseUrl: 'https://www.behringer.com',
      searchPath: '/support/',
      downloadPath: '/downloads/',
      searchFunction: this.scrapeBehringer.bind(this),
      extractDownloadUrl: this.extractBehringerDownloadUrl.bind(this)
    });

    // Novation scraper
    this.scrapers.set('novation', {
      name: 'Novation',
      baseUrl: 'https://novationmusic.com',
      searchPath: '/support/',
      downloadPath: '/downloads/',
      searchFunction: this.scrapeNovation.bind(this),
      extractDownloadUrl: this.extractNovationDownloadUrl.bind(this)
    });

    // Akai scraper
    this.scrapers.set('akai', {
      name: 'Akai',
      baseUrl: 'https://www.akaipro.com',
      searchPath: '/downloads.html',
      downloadPath: '/downloads/',
      searchFunction: this.scrapeAkai.bind(this),
      extractDownloadUrl: this.extractAkaiDownloadUrl.bind(this)
    });

    // Add alias for akaipro (same scraper)
    this.scrapers.set('akaipro', this.scrapers.get('akai')!);
  }

  private async scrapeNativeInstruments(manufacturer: string, model: string): Promise<string[]> {
    // This would implement actual web scraping for Native Instruments
    // For now, return example URLs based on common patterns
    this.logger.debug(`NI scraper called for ${model} - not yet implemented`);
    return [];
  }

  private async scrapeBehringer(manufacturer: string, model: string): Promise<string[]> {
    // This would implement actual web scraping for Behringer
    this.logger.debug(`Behringer scraper called for ${model} - not yet implemented`);
    return [];
  }

  private async scrapeNovation(manufacturer: string, model: string): Promise<string[]> {
    // This would implement actual web scraping for Novation
    this.logger.debug(`Novation scraper called for ${model} - not yet implemented`);
    return [];
  }

  private async scrapeAkai(manufacturer: string, model: string): Promise<string[]> {
    this.logger.debug(`Akai scraper searching for ${model}`);
    
    const modelSlug = model.toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9]/g, ''); // Remove non-alphanumeric chars
    
    // Common Akai URL patterns based on their site structure
    const potentialUrls = [
      `https://www.akaipro.com/downloads.html#${modelSlug}`,
      `https://www.akaipro.com/downloads.html#${model.toLowerCase().replace(/\s+/g, '')}`,
      `https://www.akaipro.com/products/${modelSlug}`,
      `https://www.akaipro.com/kb/article/${modelSlug}`,
      // Some models have wireless variants
      `https://www.akaipro.com/downloads.html#${modelSlug}wireless`,
      `https://www.akaipro.com/downloads.html#${modelSlug.replace('wireless', '')}`
    ];

    // Try to validate these URLs exist (basic implementation)
    const validUrls: string[] = [];
    
    for (const url of potentialUrls) {
      try {
        // In a real implementation, we'd make HEAD requests to check if URLs exist
        // For now, we'll just return the most likely patterns
        this.logger.debug(`Generated potential Akai URL: ${url}`);
        validUrls.push(url);
      } catch (error) {
        this.logger.debug(`Akai URL not accessible: ${url}`);
      }
    }

    // Return the most likely candidates (limit to top 3)
    return validUrls.slice(0, 3);
  }

  private async extractNIDownloadUrl(pageUrl: string): Promise<string | null> {
    // Extract actual download URL from NI product page
    return null;
  }

  private async extractBehringerDownloadUrl(pageUrl: string): Promise<string | null> {
    // Extract actual download URL from Behringer product page
    return null;
  }

  private async extractNovationDownloadUrl(pageUrl: string): Promise<string | null> {
    // Extract actual download URL from Novation product page
    return null;
  }

  private async extractAkaiDownloadUrl(pageUrl: string): Promise<string | null> {
    this.logger.debug(`Extracting Akai download URL from: ${pageUrl}`);
    
    try {
      // For Akai downloads page with fragments (#lpk25wireless), 
      // we often need to look for direct PDF links
      if (pageUrl.includes('#')) {
        const fragment = pageUrl.split('#')[1];
        
        // Common Akai manual file patterns
        const manualPatterns = [
          `https://www.akaipro.com/manuals/${fragment}_manual.pdf`,
          `https://www.akaipro.com/downloads/${fragment}_user_guide.pdf`,
          `https://d2xhy469pbt8hy.cloudfront.net/manuals/${fragment}_manual.pdf`,
          `https://d2xhy469pbt8hy.cloudfront.net/documentation/${fragment}_user_guide.pdf`
        ];
        
        // Return the first pattern - in a real implementation, 
        // we'd check which URL actually exists
        for (const pattern of manualPatterns) {
          this.logger.debug(`Trying Akai manual pattern: ${pattern}`);
          // In a real scraper, we'd make a HEAD request here
          return pattern;
        }
      }
      
      // If no fragment, try to scrape the actual page for PDF links
      // This is where we'd implement actual web scraping with axios + cheerio
      this.logger.debug('Akai page scraping not yet implemented - would need to parse HTML');
      return null;
      
    } catch (error) {
      this.logger.warn(`Failed to extract Akai download URL from ${pageUrl}`, error);
      return null;
    }
  }

  private determineSource(url: string): ManualSource {
    if (this.isLocalPath(url)) {
      return { type: 'local', strategy: 'local_file' };
    }

    const urlLower = url.toLowerCase();
    if (urlLower.includes('native-instruments.com')) {
      return { type: 'manufacturer', strategy: 'native_instruments' };
    } else if (urlLower.includes('behringer.com')) {
      return { type: 'manufacturer', strategy: 'behringer' };
    } else if (urlLower.includes('novationmusic.com')) {
      return { type: 'manufacturer', strategy: 'novation' };
    } else if (urlLower.includes('manualslib.com') || urlLower.includes('manualslib.de')) {
      return { type: 'database', strategy: 'manualslib' };
    } else {
      return { type: 'user', strategy: 'user_provided' };
    }
  }

  private isLocalPath(url: string): boolean {
    return !url.startsWith('http://') && !url.startsWith('https://');
  }

  private generateFileName(url: string, deviceId: string): string {
    const urlObj = new URL(url);
    let fileName = path.basename(urlObj.pathname);
    
    if (!fileName || fileName === '/') {
      fileName = `manual_${deviceId}_${Date.now()}`;
    }

    // Ensure filename has extension
    if (!path.extname(fileName)) {
      fileName += '.pdf'; // Default to PDF
    }

    // Sanitize filename
    fileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    
    return fileName;
  }

  private extractFormat(filePath: string): string {
    return path.extname(filePath).toLowerCase().slice(1) || 'pdf';
  }

  private generateTitle(sourceUrl: string, filePath: string): string {
    const fileName = path.basename(filePath, path.extname(filePath));
    return fileName.replace(/[_-]/g, ' ').replace(/\b\w/g, char => char.toUpperCase()) + ' Manual';
  }

  private async extractMetadata(filePath: string, format: string): Promise<ManualMetadata> {
    const metadata: ManualMetadata = {};

    try {
      const stats = await fs.stat(filePath);
      
      // Basic metadata
      if (format === 'pdf') {
        // For PDF files, estimate page count based on file size
        metadata.pageCount = Math.max(1, Math.floor(stats.size / 50000));
      }
      
      metadata.creationDate = stats.birthtime;
      
    } catch (error) {
      this.logger.warn(`Failed to extract metadata from ${filePath}`, error);
    }

    return metadata;
  }

  private generateManualId(sourceUrl: string, deviceId: string): string {
    const hash = this.simpleHash(sourceUrl + deviceId + Date.now());
    return `fetch_${hash}`;
  }

  private simpleHash(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash).toString(36);
  }

  public getSupportedManufacturers(): string[] {
    return Array.from(this.scrapers.keys());
  }

  public async testDownload(url: string): Promise<boolean> {
    try {
      // Test if URL is accessible without downloading
      const urlObj = new URL(url);
      const client = urlObj.protocol === 'https:' ? https : http;
      
      return new Promise((resolve) => {
        const request = client.request(url, { method: 'HEAD' }, (response) => {
          resolve(response.statusCode === 200);
        });
        
        request.on('error', () => resolve(false));
        request.setTimeout(10000, () => {
          request.destroy();
          resolve(false);
        });
        
        request.end();
      });
    } catch {
      return false;
    }
  }
}