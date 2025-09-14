import * as fs from 'fs/promises';
import * as path from 'path';
import { getLogger } from '../utils/logger.js';
import { 
  Config, 
  Manual, 
  ManualSource, 
  ManualError,
  ManualMetadata 
} from '../types/index.js';

export interface LocalFile {
  path: string;
  name: string;
  size: number;
  format: string;
  extractedInfo: {
    manufacturer?: string;
    model?: string;
    deviceName?: string;
    version?: string;
    language?: string;
  };
  confidence: number;
}

export class LocalScanner {
  private logger = getLogger();
  private readonly supportedFormats: string[];

  constructor(private config: Config) {
    this.supportedFormats = config.manual.supportedFormats;
  }

  public async scanFolders(): Promise<LocalFile[]> {
    this.logger.info('Starting local folder scan for manuals');
    const allFiles: LocalFile[] = [];

    for (const folderPath of this.config.manual.localPaths) {
      try {
        const expandedPath = this.expandPath(folderPath);
        const files = await this.scanFolder(expandedPath);
        allFiles.push(...files);
        this.logger.debug(`Scanned ${expandedPath}: found ${files.length} files`);
      } catch (error) {
        this.logger.warn(`Failed to scan folder ${folderPath}`, error);
      }
    }

    this.logger.info(`Local scan completed: found ${allFiles.length} manual files`);
    return allFiles;
  }

  public async scanFolder(folderPath: string): Promise<LocalFile[]> {
    const files: LocalFile[] = [];

    try {
      const items = await fs.readdir(folderPath, { withFileTypes: true });

      for (const item of items) {
        const fullPath = path.join(folderPath, item.name);

        if (item.isDirectory()) {
          // Recursively scan subdirectories
          const subFiles = await this.scanFolder(fullPath);
          files.push(...subFiles);
        } else if (item.isFile()) {
          const localFile = await this.processFile(fullPath);
          if (localFile) {
            files.push(localFile);
          }
        }
      }
    } catch (error) {
      throw new ManualError(`Failed to scan folder ${folderPath}: ${error}`, 'SCAN_FAILED');
    }

    return files;
  }

  private async processFile(filePath: string): Promise<LocalFile | null> {
    try {
      const stats = await fs.stat(filePath);
      const ext = path.extname(filePath).toLowerCase().slice(1);
      
      // Check if file format is supported
      if (!this.supportedFormats.includes(ext)) {
        return null;
      }

      const fileName = path.basename(filePath, path.extname(filePath));
      const extractedInfo = this.extractDeviceInfo(fileName);
      const confidence = this.calculateConfidence(extractedInfo, fileName);

      return {
        path: filePath,
        name: fileName,
        size: stats.size,
        format: ext,
        extractedInfo,
        confidence
      };
    } catch (error) {
      this.logger.warn(`Failed to process file ${filePath}`, error);
      return null;
    }
  }

  private extractDeviceInfo(fileName: string): LocalFile['extractedInfo'] {
    const info: LocalFile['extractedInfo'] = {};
    
    // Normalize filename for extraction
    const normalized = fileName.toLowerCase()
      .replace(/[-_]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Extract manufacturer patterns
    const manufacturers = [
      'native instruments', 'ni', 'novation', 'behringer', 'roland', 'korg', 
      'yamaha', 'akai', 'arturia', 'moog', 'access', 'waldorf', 'sequential',
      'elektron', 'teenage engineering', 'ableton', 'focusrite', 'presonus',
      'steinberg', 'rme', 'universal audio', 'ua', 'mackie', 'allen heath',
      'pioneer', 'denon', 'numark', 'serato', 'traktor'
    ];

    for (const manufacturer of manufacturers) {
      if (normalized.includes(manufacturer)) {
        info.manufacturer = this.capitalizeWords(manufacturer);
        break;
      }
    }

    // Extract model patterns
    const modelPatterns = [
      /(?:maschine|mk|mikro|studio|jam|kontrol|komplete|massive|reaktor|battery)/i,
      /(?:launchpad|launchkey|circuit|bass station|peak|summit)/i,
      /(?:deepmind|x32|model d|neutron|pro one|crave)/i,
      /(?:tr|tb|jv|jp|jd|sh|mc|sp|mv)/i,
      /(?:minilogue|volca|electribe|kronos|triton)/i,
      /(?:motif|modx|mx|psr|cvp)/i,
      /(?:mpc|mpk|lpk|lpd)/i,
      /(?:keylab|beatstep|drumbrute|microbrute)/i
    ];

    for (const pattern of modelPatterns) {
      const match = fileName.match(pattern);
      if (match) {
        info.model = match[0];
        break;
      }
    }

    // Extract version information
    const versionMatch = fileName.match(/v?(\d+(?:\.\d+)*)/i);
    if (versionMatch) {
      info.version = versionMatch[1];
    }

    // Extract language
    const languages = ['en', 'english', 'de', 'german', 'fr', 'french', 'es', 'spanish', 'jp', 'japanese'];
    for (const lang of languages) {
      if (normalized.includes(lang)) {
        info.language = lang.length <= 2 ? lang : lang.slice(0, 2);
        break;
      }
    }

    // If no specific model found, try to extract device name from context
    if (!info.model && info.manufacturer) {
      const parts = normalized.split(' ');
      const manufacturerIndex = parts.findIndex(part => 
        info.manufacturer!.toLowerCase().includes(part)
      );
      
      if (manufacturerIndex >= 0 && manufacturerIndex < parts.length - 1) {
        const potentialModel = parts.slice(manufacturerIndex + 1, manufacturerIndex + 3).join(' ');
        info.deviceName = this.capitalizeWords(potentialModel);
      }
    }

    return info;
  }

  private calculateConfidence(extractedInfo: LocalFile['extractedInfo'], fileName: string): number {
    let confidence = 0;

    // Base confidence for having a supported file format
    confidence += 0.2;

    // Boost confidence for manufacturer detection
    if (extractedInfo.manufacturer) {
      confidence += 0.3;
    }

    // Boost confidence for model detection
    if (extractedInfo.model) {
      confidence += 0.25;
    }

    // Boost confidence for device name
    if (extractedInfo.deviceName) {
      confidence += 0.15;
    }

    // Boost confidence for version
    if (extractedInfo.version) {
      confidence += 0.1;
    }

    // Boost confidence for explicit manual indicators
    const manualIndicators = ['manual', 'guide', 'instruction', 'handbook', 'reference'];
    const lowerFileName = fileName.toLowerCase();
    for (const indicator of manualIndicators) {
      if (lowerFileName.includes(indicator)) {
        confidence += 0.15;
        break;
      }
    }

    // Reduce confidence for very generic names
    if (fileName.length < 5) {
      confidence *= 0.5;
    }

    // Ensure confidence is between 0 and 1
    return Math.min(1, Math.max(0, confidence));
  }

  private capitalizeWords(str: string): string {
    return str.replace(/\b\w/g, char => char.toUpperCase());
  }

  private expandPath(folderPath: string): string {
    if (folderPath.startsWith('~/')) {
      const homeDir = process.env.HOME || process.env.USERPROFILE || '';
      return path.join(homeDir, folderPath.slice(2));
    }
    
    if (folderPath.startsWith('./')) {
      return path.resolve(folderPath);
    }
    
    return folderPath;
  }

  public async createManualFromFile(localFile: LocalFile, deviceId: string): Promise<Manual> {
    const id = this.generateManualId(localFile);
    
    let metadata: ManualMetadata | undefined;
    try {
      metadata = await this.extractMetadata(localFile);
    } catch (error) {
      this.logger.warn(`Failed to extract metadata from ${localFile.path}`, error);
    }

    const source: ManualSource = {
      type: 'local',
      confidence: localFile.confidence,
      strategy: 'local_scan'
    };

    const manual: Manual = {
      id,
      deviceId,
      title: this.generateTitle(localFile),
      source,
      format: localFile.format,
      filePath: localFile.path,
      downloadDate: new Date(),
      fileSize: localFile.size,
      language: localFile.extractedInfo.language || 'en',
      version: localFile.extractedInfo.version,
      isIndexed: false,
      metadata
    };

    return manual;
  }

  private generateManualId(localFile: LocalFile): string {
    const hash = this.simpleHash(localFile.path + localFile.size);
    return `local_${hash}`;
  }

  private generateTitle(localFile: LocalFile): string {
    const { manufacturer, model, deviceName } = localFile.extractedInfo;
    
    if (manufacturer && (model || deviceName)) {
      return `${manufacturer} ${model || deviceName} Manual`;
    }
    
    if (manufacturer) {
      return `${manufacturer} Manual`;
    }
    
    return `${localFile.name} Manual`;
  }

  private async extractMetadata(localFile: LocalFile): Promise<ManualMetadata> {
    const metadata: ManualMetadata = {};

    // For PDF files, we could use a PDF parser to extract metadata
    // For now, provide basic metadata
    if (localFile.format === 'pdf') {
      // Estimate page count based on file size (rough heuristic)
      metadata.pageCount = Math.max(1, Math.floor(localFile.size / 50000));
    }

    // Set topics based on extracted device info
    const topics: string[] = [];
    if (localFile.extractedInfo.manufacturer) {
      topics.push(localFile.extractedInfo.manufacturer);
    }
    if (localFile.extractedInfo.model || localFile.extractedInfo.deviceName) {
      topics.push(localFile.extractedInfo.model || localFile.extractedInfo.deviceName!);
    }
    
    if (topics.length > 0) {
      metadata.topics = topics;
    }

    return metadata;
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
}