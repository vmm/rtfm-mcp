import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import { getLogger } from '../utils/logger.js';
import { 
  Config, 
  Manual,
  ManualError,
  ManualMetadata
} from '../types/index.js';

export interface StorageStats {
  totalManuals: number;
  totalSize: number;
  byFormat: Record<string, number>;
  bySource: Record<string, number>;
  lastUpdated: Date;
}

export interface StorageIndex {
  manuals: Record<string, Manual>;
  deviceIndex: Record<string, string[]>; // deviceId -> manualIds
  fileIndex: Record<string, string>; // filePath -> manualId
  stats: StorageStats;
  version: string;
}

export class ManualStorage {
  private logger = getLogger();
  private readonly storagePath: string;
  private readonly indexPath: string;
  private readonly manualPath: string;
  private index: StorageIndex;
  private indexDirty = false;

  constructor(private config: Config) {
    // Use absolute path to avoid working directory issues
    const __filename = new URL(import.meta.url).pathname;
    const __dirname = path.dirname(__filename);
    this.storagePath = path.resolve(__dirname, '..', '..', 'data', 'storage');
    this.indexPath = path.join(this.storagePath, 'index.json');
    this.manualPath = path.join(this.storagePath, 'manuals');
    
    this.index = {
      manuals: {},
      deviceIndex: {},
      fileIndex: {},
      stats: {
        totalManuals: 0,
        totalSize: 0,
        byFormat: {},
        bySource: {},
        lastUpdated: new Date()
      },
      version: '1.0.0'
    };

    this.initializeStorage();
  }

  private async initializeStorage(): Promise<void> {
    try {
      // Create storage directories
      await fs.mkdir(this.storagePath, { recursive: true });
      await fs.mkdir(this.manualPath, { recursive: true });

      // Load existing index
      await this.loadIndex();
      
      // Verify integrity
      await this.verifyIntegrity();

      this.logger.info(`Manual storage initialized with ${this.index.stats.totalManuals} manuals`);
    } catch (error) {
      this.logger.error('Failed to initialize manual storage', error);
    }
  }

  public async saveManual(manual: Manual): Promise<void> {
    this.logger.debug(`Saving manual: ${manual.id}`);

    try {
      // Verify file exists if it's a local file
      if (manual.filePath) {
        await this.verifyFile(manual.filePath);
      }

      // Store manual in index
      const existingManual = this.index.manuals[manual.id];
      this.index.manuals[manual.id] = manual;

      // Update device index
      if (!this.index.deviceIndex[manual.deviceId]) {
        this.index.deviceIndex[manual.deviceId] = [];
      }
      if (!this.index.deviceIndex[manual.deviceId].includes(manual.id)) {
        this.index.deviceIndex[manual.deviceId].push(manual.id);
      }

      // Update file index
      if (manual.filePath) {
        this.index.fileIndex[manual.filePath] = manual.id;
      }

      // Update stats
      if (!existingManual) {
        this.updateStats(manual, 'add');
      } else {
        this.updateStats(existingManual, 'remove');
        this.updateStats(manual, 'add');
      }

      this.indexDirty = true;
      await this.saveIndex();

      this.logger.debug(`Manual saved: ${manual.id}`);
    } catch (error) {
      this.logger.error(`Failed to save manual ${manual.id}`, error);
      throw new ManualError(`Failed to save manual: ${error}`, 'SAVE_FAILED');
    }
  }

  public async loadManuals(): Promise<Manual[]> {
    await this.loadIndex();
    return Object.values(this.index.manuals);
  }

  public async getManual(manualId: string): Promise<Manual | undefined> {
    return this.index.manuals[manualId];
  }

  public async getManualsByDevice(deviceId: string): Promise<Manual[]> {
    const manualIds = this.index.deviceIndex[deviceId] || [];
    return manualIds.map(id => this.index.manuals[id]).filter(Boolean);
  }

  public async deleteManual(manualId: string): Promise<void> {
    this.logger.debug(`Deleting manual: ${manualId}`);

    try {
      const manual = this.index.manuals[manualId];
      if (!manual) {
        throw new ManualError(`Manual not found: ${manualId}`, 'NOT_FOUND');
      }

      // Remove from device index
      if (this.index.deviceIndex[manual.deviceId]) {
        this.index.deviceIndex[manual.deviceId] = this.index.deviceIndex[manual.deviceId]
          .filter(id => id !== manualId);
        
        if (this.index.deviceIndex[manual.deviceId].length === 0) {
          delete this.index.deviceIndex[manual.deviceId];
        }
      }

      // Remove from file index
      if (manual.filePath && this.index.fileIndex[manual.filePath] === manualId) {
        delete this.index.fileIndex[manual.filePath];
      }

      // Update stats
      this.updateStats(manual, 'remove');

      // Remove from main index
      delete this.index.manuals[manualId];

      this.indexDirty = true;
      await this.saveIndex();

      this.logger.debug(`Manual deleted: ${manualId}`);
    } catch (error) {
      this.logger.error(`Failed to delete manual ${manualId}`, error);
      throw new ManualError(`Failed to delete manual: ${error}`, 'DELETE_FAILED');
    }
  }

  public async copyManual(manual: Manual, targetPath?: string): Promise<string> {
    if (!manual.filePath) {
      throw new ManualError('Cannot copy manual without file path', 'NO_FILE_PATH');
    }

    try {
      const fileName = path.basename(manual.filePath);
      const destination = targetPath || path.join(this.manualPath, fileName);
      
      // Ensure destination directory exists
      await fs.mkdir(path.dirname(destination), { recursive: true });

      // Copy file
      await fs.copyFile(manual.filePath, destination);

      // Verify copy
      const sourceStats = await fs.stat(manual.filePath);
      const destStats = await fs.stat(destination);
      
      if (sourceStats.size !== destStats.size) {
        throw new ManualError('File copy verification failed', 'COPY_VERIFICATION_FAILED');
      }

      this.logger.debug(`Manual copied to: ${destination}`);
      return destination;

    } catch (error) {
      this.logger.error(`Failed to copy manual ${manual.id}`, error);
      throw new ManualError(`Failed to copy manual: ${error}`, 'COPY_FAILED');
    }
  }

  public async verifyIntegrity(): Promise<{ valid: number; invalid: string[] }> {
    this.logger.info('Verifying manual storage integrity');
    
    const results = { valid: 0, invalid: [] as string[] };
    
    for (const [manualId, manual] of Object.entries(this.index.manuals)) {
      try {
        if (manual.filePath) {
          await this.verifyFile(manual.filePath);
          
          // Verify file hash if available
          if (manual.metadata?.fileHash) {
            const currentHash = await this.calculateFileHash(manual.filePath);
            if (currentHash !== manual.metadata.fileHash) {
              results.invalid.push(`${manualId}: file hash mismatch`);
              continue;
            }
          }
        }
        
        results.valid++;
      } catch (error) {
        results.invalid.push(`${manualId}: ${error}`);
      }
    }

    if (results.invalid.length > 0) {
      this.logger.warn(`Storage integrity check found ${results.invalid.length} issues`);
    } else {
      this.logger.info(`Storage integrity verified: ${results.valid} manuals`);
    }

    return results;
  }

  public async cleanupOrphanedFiles(): Promise<string[]> {
    this.logger.info('Cleaning up orphaned files');
    
    const orphanedFiles: string[] = [];
    
    try {
      const files = await this.getAllFilesInStorage();
      const indexedPaths = new Set(Object.keys(this.index.fileIndex));
      
      for (const filePath of files) {
        if (!indexedPaths.has(filePath)) {
          try {
            await fs.unlink(filePath);
            orphanedFiles.push(filePath);
            this.logger.debug(`Removed orphaned file: ${filePath}`);
          } catch (error) {
            this.logger.warn(`Failed to remove orphaned file ${filePath}`, error);
          }
        }
      }
      
      this.logger.info(`Cleanup completed: removed ${orphanedFiles.length} orphaned files`);
    } catch (error) {
      this.logger.error('Cleanup failed', error);
    }

    return orphanedFiles;
  }

  public getStats(): StorageStats {
    return { ...this.index.stats };
  }

  public async searchManuals(query: string): Promise<Manual[]> {
    const queryLower = query.toLowerCase();
    const results: Manual[] = [];

    for (const manual of Object.values(this.index.manuals)) {
      if (this.matchesQuery(manual, queryLower)) {
        results.push(manual);
      }
    }

    return results.sort((a, b) => {
      // Sort by relevance (simple scoring based on where match was found)
      const scoreA = this.calculateRelevanceScore(a, queryLower);
      const scoreB = this.calculateRelevanceScore(b, queryLower);
      return scoreB - scoreA;
    });
  }

  private async loadIndex(): Promise<void> {
    try {
      const indexData = await fs.readFile(this.indexPath, 'utf-8');
      this.index = JSON.parse(indexData);
      
      // Convert date strings back to Date objects
      this.index.stats.lastUpdated = new Date(this.index.stats.lastUpdated);
      for (const manual of Object.values(this.index.manuals)) {
        manual.downloadDate = new Date(manual.downloadDate);
        if (manual.metadata?.creationDate) {
          manual.metadata.creationDate = new Date(manual.metadata.creationDate);
        }
      }
      
      this.indexDirty = false;
    } catch (error) {
      if ((error as any).code === 'ENOENT') {
        this.logger.info('No existing index found, starting fresh');
      } else {
        this.logger.warn('Failed to load index, starting fresh', error);
      }
    }
  }

  private async saveIndex(): Promise<void> {
    if (!this.indexDirty) {
      return;
    }

    try {
      this.index.stats.lastUpdated = new Date();
      const indexData = JSON.stringify(this.index, null, 2);
      await fs.writeFile(this.indexPath, indexData, 'utf-8');
      this.indexDirty = false;
      this.logger.debug('Index saved successfully');
    } catch (error) {
      this.logger.error('Failed to save index', error);
      throw new ManualError(`Failed to save index: ${error}`, 'INDEX_SAVE_FAILED');
    }
  }

  private async verifyFile(filePath: string): Promise<void> {
    try {
      await fs.access(filePath, fs.constants.F_OK);
    } catch {
      throw new ManualError(`File not accessible: ${filePath}`, 'FILE_NOT_ACCESSIBLE');
    }
  }

  private async calculateFileHash(filePath: string): Promise<string> {
    const fileBuffer = await fs.readFile(filePath);
    return crypto.createHash('sha256').update(fileBuffer).digest('hex');
  }

  private async getAllFilesInStorage(): Promise<string[]> {
    const files: string[] = [];
    
    async function scanDirectory(dirPath: string): Promise<void> {
      const items = await fs.readdir(dirPath, { withFileTypes: true });
      
      for (const item of items) {
        const fullPath = path.join(dirPath, item.name);
        
        if (item.isDirectory()) {
          await scanDirectory(fullPath);
        } else {
          files.push(fullPath);
        }
      }
    }
    
    try {
      await scanDirectory(this.manualPath);
    } catch (error) {
      this.logger.warn('Failed to scan storage directory', error);
    }
    
    return files;
  }

  private updateStats(manual: Manual, operation: 'add' | 'remove'): void {
    const multiplier = operation === 'add' ? 1 : -1;
    
    // Update totals
    this.index.stats.totalManuals += multiplier;
    this.index.stats.totalSize += manual.fileSize * multiplier;
    
    // Update format counts
    if (!this.index.stats.byFormat[manual.format]) {
      this.index.stats.byFormat[manual.format] = 0;
    }
    this.index.stats.byFormat[manual.format] += multiplier;
    
    // Update source counts
    const sourceType = manual.source.type;
    if (!this.index.stats.bySource[sourceType]) {
      this.index.stats.bySource[sourceType] = 0;
    }
    this.index.stats.bySource[sourceType] += multiplier;
    
    // Clean up zero counts
    if (operation === 'remove') {
      if (this.index.stats.byFormat[manual.format] <= 0) {
        delete this.index.stats.byFormat[manual.format];
      }
      if (this.index.stats.bySource[sourceType] <= 0) {
        delete this.index.stats.bySource[sourceType];
      }
    }
  }

  private matchesQuery(manual: Manual, query: string): boolean {
    const searchFields = [
      manual.title,
      manual.deviceId,
      manual.format,
      manual.source.type,
      manual.language,
      ...(manual.metadata?.topics || []),
      ...(manual.metadata?.chapters || [])
    ];

    return searchFields.some(field => 
      field && field.toLowerCase().includes(query)
    );
  }

  private calculateRelevanceScore(manual: Manual, query: string): number {
    let score = 0;
    
    // Title match (highest weight)
    if (manual.title.toLowerCase().includes(query)) {
      score += 10;
    }
    
    // Device ID match
    if (manual.deviceId.toLowerCase().includes(query)) {
      score += 8;
    }
    
    // Topics match
    if (manual.metadata?.topics?.some(topic => topic.toLowerCase().includes(query))) {
      score += 5;
    }
    
    // Format match
    if (manual.format.toLowerCase().includes(query)) {
      score += 2;
    }
    
    return score;
  }

  public async addFileHash(manualId: string): Promise<void> {
    const manual = this.index.manuals[manualId];
    if (!manual || !manual.filePath) {
      return;
    }

    try {
      const hash = await this.calculateFileHash(manual.filePath);
      
      if (!manual.metadata) {
        manual.metadata = {};
      }
      
      manual.metadata.fileHash = hash;
      this.indexDirty = true;
      await this.saveIndex();
      
      this.logger.debug(`Added file hash for manual ${manualId}`);
    } catch (error) {
      this.logger.warn(`Failed to add file hash for manual ${manualId}`, error);
    }
  }
}