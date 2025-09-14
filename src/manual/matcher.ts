import { getLogger } from '../utils/logger.js';
import { 
  Config, 
  AudioDevice, 
  Manual,
  ManualMatch,
  ManualSource,
  ManualError
} from '../types/index.js';
import { LocalFile } from './local-scanner.js';

export interface LLMResponse {
  matches: Array<{
    fileIndex: number;
    confidence: number;
    reasoning: string;
  }>;
  strategy: string;
}

export class ManualMatcher {
  private logger = getLogger();
  private readonly llmConfig;

  constructor(private config: Config) {
    this.llmConfig = config.llm;
  }

  public async matchManuals(device: AudioDevice, localFiles: LocalFile[]): Promise<ManualMatch[]> {
    this.logger.info(`Matching manuals for device: ${device.name} (${device.manufacturer} ${device.model})`);

    if (localFiles.length === 0) {
      this.logger.debug('No local files to match');
      return [];
    }

    try {
      // Use multiple matching strategies
      const strategies = [
        this.exactMatch.bind(this),
        this.fuzzyMatch.bind(this),
        this.llmMatch.bind(this)
      ];

      const allMatches: ManualMatch[] = [];

      for (const strategy of strategies) {
        try {
          const matches = await strategy(device, localFiles);
          allMatches.push(...matches);
        } catch (error) {
          this.logger.warn(`Matching strategy failed`, error);
        }
      }

      // Deduplicate and sort by confidence
      const uniqueMatches = this.deduplicateMatches(allMatches);
      const sortedMatches = uniqueMatches.sort((a, b) => b.confidence - a.confidence);

      this.logger.info(`Found ${sortedMatches.length} potential matches for ${device.name}`);
      return sortedMatches;

    } catch (error) {
      this.logger.error(`Manual matching failed for device ${device.id}`, error);
      throw new ManualError(`Manual matching failed: ${error}`, 'MATCH_FAILED');
    }
  }

  private async exactMatch(device: AudioDevice, localFiles: LocalFile[]): Promise<ManualMatch[]> {
    const matches: ManualMatch[] = [];

    for (const file of localFiles) {
      let confidence = 0;
      const reasons: string[] = [];

      // Exact manufacturer match
      if (file.extractedInfo.manufacturer?.toLowerCase() === device.manufacturer.toLowerCase()) {
        confidence += 0.4;
        reasons.push('exact manufacturer match');
      }

      // Exact model match
      if (file.extractedInfo.model?.toLowerCase() === device.model.toLowerCase()) {
        confidence += 0.4;
        reasons.push('exact model match');
      }

      // Device name similarity
      if (file.extractedInfo.deviceName) {
        const similarity = this.stringSimilarity(
          file.extractedInfo.deviceName.toLowerCase(),
          device.name.toLowerCase()
        );
        if (similarity > 0.8) {
          confidence += 0.3 * similarity;
          reasons.push(`device name similarity (${Math.round(similarity * 100)}%)`);
        }
      }

      // Only include if we have reasonable confidence
      if (confidence >= 0.5) {
        const manual = await this.createManualFromFile(file, device.id);
        matches.push({
          manual,
          confidence,
          reasoning: `Exact matching: ${reasons.join(', ')}`,
          strategy: 'exact_match'
        });
      }
    }

    return matches;
  }

  private async fuzzyMatch(device: AudioDevice, localFiles: LocalFile[]): Promise<ManualMatch[]> {
    const matches: ManualMatch[] = [];

    for (const file of localFiles) {
      let confidence = 0;
      const reasons: string[] = [];

      // Fuzzy manufacturer match
      if (file.extractedInfo.manufacturer) {
        const similarity = this.stringSimilarity(
          file.extractedInfo.manufacturer.toLowerCase(),
          device.manufacturer.toLowerCase()
        );
        if (similarity > 0.6) {
          confidence += 0.3 * similarity;
          reasons.push(`manufacturer similarity (${Math.round(similarity * 100)}%)`);
        }
      }

      // Fuzzy model match
      if (file.extractedInfo.model) {
        const similarity = this.stringSimilarity(
          file.extractedInfo.model.toLowerCase(),
          device.model.toLowerCase()
        );
        if (similarity > 0.6) {
          confidence += 0.3 * similarity;
          reasons.push(`model similarity (${Math.round(similarity * 100)}%)`);
        }
      }

      // Check filename for device keywords
      const deviceKeywords = this.extractKeywords(device);
      const fileKeywords = this.extractKeywords({
        name: file.name,
        manufacturer: file.extractedInfo.manufacturer || '',
        model: file.extractedInfo.model || file.extractedInfo.deviceName || ''
      } as any);

      const keywordOverlap = this.calculateKeywordOverlap(deviceKeywords, fileKeywords);
      if (keywordOverlap > 0.3) {
        confidence += 0.2 * keywordOverlap;
        reasons.push(`keyword overlap (${Math.round(keywordOverlap * 100)}%)`);
      }

      // Use extracted confidence from local scanner
      confidence += file.confidence * 0.2;

      // Only include if we have reasonable confidence
      if (confidence >= 0.4) {
        const manual = await this.createManualFromFile(file, device.id);
        matches.push({
          manual,
          confidence,
          reasoning: `Fuzzy matching: ${reasons.join(', ')}`,
          strategy: 'fuzzy_match'
        });
      }
    }

    return matches;
  }

  private async llmMatch(device: AudioDevice, localFiles: LocalFile[]): Promise<ManualMatch[]> {
    if (!this.llmConfig.localModels.enabled && !process.env.OPENAI_API_KEY) {
      this.logger.debug('LLM matching skipped: no LLM configuration available');
      return [];
    }

    try {
      const prompt = this.buildLLMPrompt(device, localFiles);
      const response = await this.queryLLM(prompt);
      
      const matches: ManualMatch[] = [];
      
      for (const match of response.matches) {
        if (match.fileIndex >= 0 && match.fileIndex < localFiles.length) {
          const file = localFiles[match.fileIndex];
          const manual = await this.createManualFromFile(file, device.id);
          
          matches.push({
            manual,
            confidence: Math.min(1, match.confidence),
            reasoning: `LLM analysis: ${match.reasoning}`,
            strategy: 'llm_match'
          });
        }
      }

      return matches;

    } catch (error) {
      this.logger.warn('LLM matching failed', error);
      return [];
    }
  }

  private buildLLMPrompt(device: AudioDevice, localFiles: LocalFile[]): string {
    const deviceInfo = `Device: ${device.manufacturer} ${device.model} (${device.name})
Type: ${device.type}
Connection: ${device.connectionType}`;

    const fileList = localFiles.map((file, index) => {
      const extracted = file.extractedInfo;
      return `${index}: ${file.name}
  - Format: ${file.format}
  - Extracted manufacturer: ${extracted.manufacturer || 'unknown'}
  - Extracted model: ${extracted.model || extracted.deviceName || 'unknown'}
  - Confidence: ${file.confidence.toFixed(2)}`;
    }).join('\n\n');

    return `You are an expert at matching audio devices with their instruction manuals.

DEVICE TO MATCH:
${deviceInfo}

AVAILABLE MANUAL FILES:
${fileList}

Please analyze which files are most likely to be manuals for the specified device. Consider:
1. Manufacturer name matches (exact or similar)
2. Model name matches (exact or similar) 
3. Device type compatibility
4. File naming conventions
5. Extracted metadata confidence

Respond with a JSON object containing:
{
  "matches": [
    {
      "fileIndex": <number>,
      "confidence": <0.0-1.0>,
      "reasoning": "<brief explanation>"
    }
  ],
  "strategy": "llm_analysis"
}

Only include matches with confidence >= 0.5. Order by confidence (highest first).`;
  }

  private async queryLLM(prompt: string): Promise<LLMResponse> {
    if (this.llmConfig.localModels.enabled) {
      return this.queryLocalLLM(prompt);
    } else {
      return this.queryOpenAI(prompt);
    }
  }

  private async queryLocalLLM(prompt: string): Promise<LLMResponse> {
    // This would implement local LLM querying (e.g., Ollama)
    // For now, return empty response
    this.logger.debug('Local LLM querying not yet implemented');
    return { matches: [], strategy: 'llm_local' };
  }

  private async queryOpenAI(prompt: string): Promise<LLMResponse> {
    // This would implement OpenAI API querying
    // For now, return empty response since we're avoiding external dependencies
    this.logger.debug('OpenAI LLM querying not yet implemented');
    return { matches: [], strategy: 'llm_openai' };
  }

  private stringSimilarity(str1: string, str2: string): number {
    // Simple Jaccard similarity
    const set1 = new Set(str1.toLowerCase().split(/\s+/));
    const set2 = new Set(str2.toLowerCase().split(/\s+/));
    
    const intersection = new Set(Array.from(set1).filter(x => set2.has(x)));
    const union = new Set([...Array.from(set1), ...Array.from(set2)]);
    
    return union.size === 0 ? 0 : intersection.size / union.size;
  }

  private extractKeywords(item: { name: string; manufacturer: string; model: string }): Set<string> {
    const text = `${item.name} ${item.manufacturer} ${item.model}`.toLowerCase();
    const words = text.split(/[\s\-_]+/).filter(word => word.length > 2);
    return new Set(words);
  }

  private calculateKeywordOverlap(keywords1: Set<string>, keywords2: Set<string>): number {
    const intersection = new Set(Array.from(keywords1).filter(x => keywords2.has(x)));
    const union = new Set([...Array.from(keywords1), ...Array.from(keywords2)]);
    
    return union.size === 0 ? 0 : intersection.size / union.size;
  }

  private deduplicateMatches(matches: ManualMatch[]): ManualMatch[] {
    const seen = new Set<string>();
    const unique: ManualMatch[] = [];

    for (const match of matches) {
      const key = match.manual.filePath || match.manual.url || match.manual.id;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(match);
      } else {
        // If we see the same manual again, keep the one with higher confidence
        const existingIndex = unique.findIndex(m => 
          (m.manual.filePath || m.manual.url || m.manual.id) === key
        );
        if (existingIndex >= 0 && match.confidence > unique[existingIndex].confidence) {
          unique[existingIndex] = match;
        }
      }
    }

    return unique;
  }

  private async createManualFromFile(file: LocalFile, deviceId: string): Promise<Manual> {
    const source: ManualSource = {
      type: 'local',
      confidence: file.confidence,
      strategy: 'matcher_analysis'
    };

    const manual: Manual = {
      id: this.generateManualId(file),
      deviceId,
      title: this.generateTitle(file),
      source,
      format: file.format,
      filePath: file.path,
      downloadDate: new Date(),
      fileSize: file.size,
      language: file.extractedInfo.language || 'en',
      version: file.extractedInfo.version,
      isIndexed: false,
      metadata: {
        topics: [
          file.extractedInfo.manufacturer,
          file.extractedInfo.model || file.extractedInfo.deviceName
        ].filter(Boolean) as string[]
      }
    };

    return manual;
  }

  private generateManualId(file: LocalFile): string {
    const hash = this.simpleHash(file.path + file.size);
    return `match_${hash}`;
  }

  private generateTitle(file: LocalFile): string {
    const { manufacturer, model, deviceName } = file.extractedInfo;
    
    if (manufacturer && (model || deviceName)) {
      return `${manufacturer} ${model || deviceName} Manual`;
    }
    
    if (manufacturer) {
      return `${manufacturer} Manual`;
    }
    
    return `${file.name} Manual`;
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

  public async matchSingleFile(device: AudioDevice, file: LocalFile): Promise<ManualMatch | null> {
    const matches = await this.matchManuals(device, [file]);
    return matches.length > 0 ? matches[0] : null;
  }

  public getMatchingStrategies(): string[] {
    return ['exact_match', 'fuzzy_match', 'llm_match'];
  }
}