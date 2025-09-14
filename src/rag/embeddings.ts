import OpenAI from 'openai';
import { getLogger } from '../utils/logger.js';
import {
  Config,
  DocumentChunk,
  RAGError
} from '../types/index.js';
import { ChunkWithEmbedding } from './vectordb.js';

export interface ChunkingOptions {
  chunkSize: number;
  chunkOverlap: number;
  maxTokens: number;
  preserveNewlines?: boolean;
}

export class EmbeddingService {
  private logger = getLogger();
  private openai: OpenAI;
  private readonly model: string;
  private readonly chunkingOptions: ChunkingOptions;

  constructor(private config: Config) {
    this.model = config.embedding.model;
    this.chunkingOptions = {
      chunkSize: config.embedding.chunkSize,
      chunkOverlap: config.embedding.chunkOverlap,
      maxTokens: config.embedding.maxTokens,
      preserveNewlines: true
    };

    // Initialize OpenAI client
    this.openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY
    });
  }

  public async initialize(): Promise<void> {
    try {
      this.logger.info('Initializing OpenAI embeddings service');
      
      // Test the connection with a simple embedding
      await this.generateQueryEmbedding('test');
      
      this.logger.info(`Embeddings service initialized with model: ${this.model}`);
    } catch (error) {
      this.logger.error('Failed to initialize embeddings service', error);
      throw new RAGError(`Embeddings service initialization failed: ${error}`, 'EMBEDDINGS_INIT_FAILED');
    }
  }

  public async generateEmbeddings(chunks: DocumentChunk[]): Promise<ChunkWithEmbedding[]> {
    this.logger.debug(`Generating embeddings for ${chunks.length} chunks`);

    try {
      const chunksWithEmbeddings: ChunkWithEmbedding[] = [];
      
      // Process chunks in batches to avoid rate limits
      const batchSize = 100;
      for (let i = 0; i < chunks.length; i += batchSize) {
        const batch = chunks.slice(i, i + batchSize);
        const batchResults = await this.processBatch(batch);
        chunksWithEmbeddings.push(...batchResults);
        
        this.logger.debug(`Processed batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(chunks.length / batchSize)}`);
        
        // Add small delay between batches to respect rate limits
        if (i + batchSize < chunks.length) {
          await this.delay(100);
        }
      }

      this.logger.info(`Generated embeddings for ${chunksWithEmbeddings.length} chunks`);
      return chunksWithEmbeddings;

    } catch (error) {
      this.logger.error('Failed to generate embeddings', error);
      throw new RAGError(`Embedding generation failed: ${error}`, 'EMBEDDING_FAILED');
    }
  }

  public async generateQueryEmbedding(query: string): Promise<number[]> {
    try {
      this.logger.debug(`Generating query embedding for: "${query.substring(0, 100)}..."`);
      this.logger.debug(`Using model: ${this.model}`);

      const response = await this.openai.embeddings.create({
        model: this.model,
        input: query,
        encoding_format: 'float'
      });

      if (!response.data || response.data.length === 0) {
        this.logger.error('OpenAI returned no embedding data');
        throw new RAGError('No embedding returned from OpenAI', 'NO_EMBEDDING');
      }

      const embedding = response.data[0].embedding;
      this.logger.debug(`Generated embedding with ${embedding.length} dimensions`);
      this.logger.debug(`Embedding sample (first 5 values): [${embedding.slice(0, 5).map(v => v.toFixed(4)).join(', ')}...]`);

      return embedding;

    } catch (error) {
      this.logger.error('Failed to generate query embedding', error);
      if (error instanceof Error) {
        this.logger.error(`Error details: ${error.message}`);
        if (error.message.includes('API key')) {
          this.logger.error('Check your OPENAI_API_KEY environment variable');
        }
      }
      throw new RAGError(`Query embedding failed: ${error}`, 'QUERY_EMBEDDING_FAILED');
    }
  }

  public chunkText(text: string, metadata: any = {}): DocumentChunk[] {
    this.logger.debug(`Chunking text of length ${text.length}`);

    const chunks: DocumentChunk[] = [];
    const { chunkSize, chunkOverlap } = this.chunkingOptions;

    // Split into sentences first for better chunk boundaries
    const sentences = this.splitIntoSentences(text);
    
    let currentChunk = '';
    let currentChunkIndex = 0;
    
    for (const sentence of sentences) {
      // Check if adding this sentence would exceed chunk size
      if (currentChunk.length + sentence.length > chunkSize && currentChunk.length > 0) {
        // Create chunk from current text
        if (currentChunk.trim()) {
          chunks.push({
            id: `${metadata.deviceId || 'unknown'}_${metadata.manualId || 'unknown'}_chunk_${currentChunkIndex}`,
            content: currentChunk.trim(),
            metadata: {
              deviceId: metadata.deviceId || '',
              manualId: metadata.manualId || '',
              page: metadata.page,
              chapter: metadata.chapter,
              section: metadata.section,
              chunkIndex: currentChunkIndex,
              source: metadata.source || ''
            }
          });
          currentChunkIndex++;
        }

        // Start new chunk with overlap
        currentChunk = this.getOverlapText(currentChunk, chunkOverlap) + sentence;
      } else {
        currentChunk += sentence;
      }
    }

    // Add final chunk if there's remaining text
    if (currentChunk.trim()) {
      chunks.push({
        id: `${metadata.deviceId || 'unknown'}_${metadata.manualId || 'unknown'}_chunk_${currentChunkIndex}`,
        content: currentChunk.trim(),
        metadata: {
          deviceId: metadata.deviceId || '',
          manualId: metadata.manualId || '',
          page: metadata.page,
          chapter: metadata.chapter,
          section: metadata.section,
          chunkIndex: currentChunkIndex,
          source: metadata.source || ''
        }
      });
    }

    this.logger.debug(`Created ${chunks.length} chunks from text`);
    return chunks;
  }

  private async processBatch(chunks: DocumentChunk[]): Promise<ChunkWithEmbedding[]> {
    const texts = chunks.map(chunk => chunk.content);
    
    try {
      const response = await this.openai.embeddings.create({
        model: this.model,
        input: texts,
        encoding_format: 'float'
      });

      if (!response.data || response.data.length !== chunks.length) {
        throw new RAGError(`Embedding count mismatch: expected ${chunks.length}, got ${response.data?.length || 0}`, 'EMBEDDING_COUNT_MISMATCH');
      }

      return chunks.map((chunk, index) => ({
        ...chunk,
        embedding: response.data[index].embedding
      }));

    } catch (error) {
      this.logger.error('Failed to process embedding batch', error);
      throw error;
    }
  }

  private splitIntoSentences(text: string): string[] {
    // Simple sentence splitting - could be enhanced with more sophisticated NLP
    const sentences = text
      .split(/[.!?]+/)
      .map(s => s.trim())
      .filter(s => s.length > 0)
      .map(s => s + '. '); // Add back the period

    // Handle edge cases where text doesn't end with punctuation
    if (sentences.length > 0) {
      const lastSentence = sentences[sentences.length - 1];
      if (!lastSentence.match(/[.!?]\s*$/)) {
        sentences[sentences.length - 1] = lastSentence.trim();
      }
    }

    return sentences;
  }

  private getOverlapText(text: string, overlapSize: number): string {
    if (text.length <= overlapSize) {
      return text;
    }

    // Try to find a good break point (word boundary) near the overlap size
    const overlapText = text.slice(-overlapSize);
    const spaceIndex = overlapText.indexOf(' ');
    
    if (spaceIndex > 0) {
      return overlapText.slice(spaceIndex + 1);
    }
    
    return overlapText;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  public async estimateTokens(text: string): Promise<number> {
    // Rough estimation: 1 token ≈ 4 characters for English text
    // This is an approximation - for precise counting, use tiktoken library
    return Math.ceil(text.length / 4);
  }

  public validateChunkSize(text: string): boolean {
    const estimatedTokens = Math.ceil(text.length / 4);
    return estimatedTokens <= this.chunkingOptions.maxTokens;
  }

  public getChunkingOptions(): ChunkingOptions {
    return { ...this.chunkingOptions };
  }

  public async generateEmbeddingForSingleText(text: string): Promise<number[]> {
    try {
      if (!this.validateChunkSize(text)) {
        throw new RAGError(`Text too long for embedding: ${text.length} chars`, 'TEXT_TOO_LONG');
      }

      const response = await this.openai.embeddings.create({
        model: this.model,
        input: text,
        encoding_format: 'float'
      });

      if (!response.data || response.data.length === 0) {
        throw new RAGError('No embedding returned from OpenAI', 'NO_EMBEDDING');
      }

      return response.data[0].embedding;

    } catch (error) {
      this.logger.error('Failed to generate single text embedding', error);
      throw new RAGError(`Single text embedding failed: ${error}`, 'SINGLE_EMBEDDING_FAILED');
    }
  }

  public getModelInfo(): { model: string; dimensions: number; maxTokens: number } {
    // Model dimensions for OpenAI embedding models
    const modelDimensions: Record<string, number> = {
      'text-embedding-3-small': 1536,
      'text-embedding-3-large': 3072,
      'text-embedding-ada-002': 1536
    };

    return {
      model: this.model,
      dimensions: modelDimensions[this.model] || 1536,
      maxTokens: this.chunkingOptions.maxTokens
    };
  }
}