import * as fs from 'fs/promises';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { getLogger } from '../utils/logger.js';
import {
  Config,
  DocumentChunk,
  RAGError,
  ManualMetadata
} from '../types/index.js';

export interface ProcessingResult {
  text: string;
  metadata: DocumentMetadata;
  chunks: DocumentChunk[];
}

export interface DocumentMetadata {
  pageCount?: number;
  author?: string;
  title?: string;
  creationDate?: Date;
  format: string;
  fileSize: number;
  language?: string;
  chapters?: string[];
  sections?: string[];
}

export interface ProcessingOptions {
  extractImages?: boolean;
  preserveFormatting?: boolean;
  chunkSize?: number;
  chunkOverlap?: number;
}

export class DocumentProcessor {
  private logger = getLogger();
  private readonly supportedFormats: Set<string>;

  constructor(private config: Config) {
    this.supportedFormats = new Set(config.manual.supportedFormats);
  }

  public async processDocument(
    filePath: string, 
    deviceId: string,
    options: ProcessingOptions = {}
  ): Promise<DocumentChunk[]> {
    this.logger.debug(`Processing document: ${filePath} for device: ${deviceId}`);

    try {
      // Verify file exists and get stats
      const stats = await fs.stat(filePath);
      const fileExtension = path.extname(filePath).toLowerCase().slice(1);

      if (!this.supportedFormats.has(fileExtension)) {
        throw new RAGError(`Unsupported file format: ${fileExtension}`, 'UNSUPPORTED_FORMAT');
      }

      // Extract text based on file type
      const result = await this.extractText(filePath, fileExtension, stats.size);
      
      // Create base metadata
      const baseMetadata = {
        deviceId,
        manualId: this.generateManualId(deviceId, filePath),
        source: filePath,
        ...result.metadata
      };

      // Create chunks from extracted text
      const chunks = this.createChunks(result.text, baseMetadata, options);

      this.logger.info(`Processed document: ${chunks.length} chunks created from ${filePath}`);
      return chunks;

    } catch (error) {
      this.logger.error(`Failed to process document ${filePath}`, error);
      throw new RAGError(`Document processing failed: ${error}`, 'PROCESSING_FAILED');
    }
  }

  public async extractText(filePath: string, format: string, fileSize: number): Promise<ProcessingResult> {
    switch (format) {
      case 'pdf':
        return await this.extractPdfText(filePath, fileSize);
      case 'html':
      case 'htm':
        return await this.extractHtmlText(filePath, fileSize);
      case 'txt':
        return await this.extractPlainText(filePath, fileSize);
      case 'md':
        return await this.extractMarkdownText(filePath, fileSize);
      default:
        throw new RAGError(`Unsupported format for text extraction: ${format}`, 'UNSUPPORTED_EXTRACTION');
    }
  }

  private async extractPdfText(filePath: string, fileSize: number): Promise<ProcessingResult> {
    try {
      this.logger.debug(`Extracting text from PDF: ${filePath}`);

      // Dynamic import for optional dependency - handle CommonJS module properly
      let pdfParse: any;
      try {
        // Use createRequire for CommonJS modules in ES module context
        const { createRequire } = await import('module');
        const require = createRequire(import.meta.url);
        pdfParse = require('pdf-parse');
        
        if (typeof pdfParse !== 'function') {
          throw new Error('pdf-parse module not found or invalid');
        }
      } catch (error) {
        this.logger.error('PDF parse import error:', error);
        throw new RAGError('PDF parsing not available. Install pdf-parse: npm install pdf-parse', 'PDF_PARSER_UNAVAILABLE');
      }

      const dataBuffer = await fs.readFile(filePath);
      const pdfData = await pdfParse(dataBuffer);

      // Extract metadata
      const metadata: DocumentMetadata = {
        pageCount: pdfData.numpages,
        title: pdfData.info?.Title || path.basename(filePath, '.pdf'),
        author: pdfData.info?.Author,
        creationDate: pdfData.info?.CreationDate ? new Date(pdfData.info.CreationDate) : undefined,
        format: 'pdf',
        fileSize,
        language: this.detectLanguage(pdfData.text),
        chapters: this.extractChapters(pdfData.text)
      };

      return {
        text: pdfData.text,
        metadata,
        chunks: [] // Will be created later
      };

    } catch (error) {
      this.logger.error(`Failed to extract PDF text from ${filePath}`, error);
      throw new RAGError(`PDF extraction failed: ${error}`, 'PDF_EXTRACTION_FAILED');
    }
  }

  private async extractHtmlText(filePath: string, fileSize: number): Promise<ProcessingResult> {
    try {
      this.logger.debug(`Extracting text from HTML: ${filePath}`);

      const htmlContent = await fs.readFile(filePath, 'utf-8');
      const $ = cheerio.load(htmlContent);

      // Remove script and style elements
      $('script, style, nav, footer, header, aside').remove();

      // Extract title
      const title = $('title').text().trim() || 
                   $('h1').first().text().trim() || 
                   path.basename(filePath, '.html');

      // Extract main content
      const mainContent = $('main, article, .content, #content').first();
      const textContent = mainContent.length > 0 ? 
        mainContent.text() : 
        $('body').text();

      // Clean up text
      const cleanText = textContent
        .replace(/\s+/g, ' ')
        .replace(/\n\s*\n/g, '\n\n')
        .trim();

      // Extract headings for chapters
      const chapters = $('h1, h2, h3')
        .map((_, el) => $(el).text().trim())
        .get()
        .filter(text => text.length > 0);

      const metadata: DocumentMetadata = {
        title,
        format: 'html',
        fileSize,
        language: this.detectLanguage(cleanText),
        chapters: chapters.length > 0 ? chapters : undefined
      };

      return {
        text: cleanText,
        metadata,
        chunks: []
      };

    } catch (error) {
      this.logger.error(`Failed to extract HTML text from ${filePath}`, error);
      throw new RAGError(`HTML extraction failed: ${error}`, 'HTML_EXTRACTION_FAILED');
    }
  }

  private async extractPlainText(filePath: string, fileSize: number): Promise<ProcessingResult> {
    try {
      this.logger.debug(`Extracting plain text: ${filePath}`);

      const textContent = await fs.readFile(filePath, 'utf-8');
      
      const metadata: DocumentMetadata = {
        title: path.basename(filePath, '.txt'),
        format: 'txt',
        fileSize,
        language: this.detectLanguage(textContent),
        chapters: this.extractChapters(textContent)
      };

      return {
        text: textContent,
        metadata,
        chunks: []
      };

    } catch (error) {
      this.logger.error(`Failed to extract plain text from ${filePath}`, error);
      throw new RAGError(`Plain text extraction failed: ${error}`, 'TEXT_EXTRACTION_FAILED');
    }
  }

  private async extractMarkdownText(filePath: string, fileSize: number): Promise<ProcessingResult> {
    try {
      this.logger.debug(`Extracting Markdown text: ${filePath}`);

      const markdownContent = await fs.readFile(filePath, 'utf-8');
      
      // Extract title from first heading or filename
      const titleMatch = markdownContent.match(/^#\s+(.+)$/m);
      const title = titleMatch ? titleMatch[1] : path.basename(filePath, '.md');

      // Extract headings for chapters
      const headingMatches = markdownContent.match(/^#{1,3}\s+(.+)$/gm);
      const chapters = headingMatches ? 
        headingMatches.map(match => match.replace(/^#+\s+/, '')) : 
        undefined;

      // Clean markdown for plain text (simple approach)
      const plainText = markdownContent
        .replace(/^#{1,6}\s+/gm, '') // Remove heading markers
        .replace(/\*\*(.*?)\*\*/g, '$1') // Remove bold markers
        .replace(/\*(.*?)\*/g, '$1') // Remove italic markers
        .replace(/`(.*?)`/g, '$1') // Remove code markers
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // Replace links with text
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '') // Remove images
        .trim();

      const metadata: DocumentMetadata = {
        title,
        format: 'md',
        fileSize,
        language: this.detectLanguage(plainText),
        chapters
      };

      return {
        text: plainText,
        metadata,
        chunks: []
      };

    } catch (error) {
      this.logger.error(`Failed to extract Markdown text from ${filePath}`, error);
      throw new RAGError(`Markdown extraction failed: ${error}`, 'MARKDOWN_EXTRACTION_FAILED');
    }
  }

  private createChunks(
    text: string, 
    baseMetadata: any, 
    options: ProcessingOptions
  ): DocumentChunk[] {
    const chunkSize = options.chunkSize || this.config.embedding.chunkSize;
    const chunkOverlap = options.chunkOverlap || this.config.embedding.chunkOverlap;

    const chunks: DocumentChunk[] = [];
    const paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 0);

    let currentChunk = '';
    let chunkIndex = 0;

    for (const paragraph of paragraphs) {
      // Check if adding this paragraph would exceed chunk size
      if (currentChunk.length + paragraph.length > chunkSize && currentChunk.length > 0) {
        // Create chunk from current text
        if (currentChunk.trim()) {
          chunks.push({
            id: `${baseMetadata.deviceId}_${baseMetadata.manualId}_chunk_${chunkIndex}`,
            content: currentChunk.trim(),
            metadata: {
              deviceId: baseMetadata.deviceId,
              manualId: baseMetadata.manualId,
              chunkIndex,
              source: baseMetadata.source,
              section: this.identifySection(currentChunk, baseMetadata.chapters)
            }
          });
          chunkIndex++;
        }

        // Start new chunk with overlap
        currentChunk = this.getOverlapText(currentChunk, chunkOverlap) + '\n\n' + paragraph;
      } else {
        currentChunk += (currentChunk ? '\n\n' : '') + paragraph;
      }
    }

    // Add final chunk if there's remaining text
    if (currentChunk.trim()) {
      chunks.push({
        id: `${baseMetadata.deviceId}_${baseMetadata.manualId}_chunk_${chunkIndex}`,
        content: currentChunk.trim(),
        metadata: {
          deviceId: baseMetadata.deviceId,
          manualId: baseMetadata.manualId,
          chunkIndex,
          source: baseMetadata.source,
          section: this.identifySection(currentChunk, baseMetadata.chapters)
        }
      });
    }

    return chunks;
  }

  private detectLanguage(text: string): string {
    // Simple language detection based on common words
    // In a production system, you'd use a proper language detection library
    const sample = text.toLowerCase().slice(0, 1000);
    
    const englishWords = ['the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by'];
    const englishCount = englishWords.reduce((count, word) => 
      count + (sample.split(' ').filter(w => w === word).length), 0);

    return englishCount > 5 ? 'en' : 'unknown';
  }

  private extractChapters(text: string): string[] {
    // Extract potential chapter headings
    const lines = text.split('\n');
    const chapters: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      
      // Look for chapter patterns
      if (trimmed.match(/^(chapter|section|\d+\.)\s+/i) ||
          (trimmed.length < 100 && trimmed.length > 5 && trimmed === trimmed.toUpperCase())) {
        chapters.push(trimmed);
      }
    }

    return chapters.slice(0, 20); // Limit to reasonable number
  }

  private identifySection(chunkText: string, chapters?: string[]): string {
    if (!chapters || chapters.length === 0) {
      return '';
    }

    // Find the most relevant chapter based on text content
    let bestMatch = '';
    let bestScore = 0;

    for (const chapter of chapters) {
      const chapterWords = chapter.toLowerCase().split(/\s+/);
      const chunkWords = chunkText.toLowerCase().split(/\s+/);
      
      let score = 0;
      for (const word of chapterWords) {
        if (chunkWords.includes(word)) {
          score++;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestMatch = chapter;
      }
    }

    return bestMatch;
  }

  private getOverlapText(text: string, overlapSize: number): string {
    if (text.length <= overlapSize) {
      return text;
    }

    // Get the last part of the text for overlap
    const overlapText = text.slice(-overlapSize);
    
    // Try to find a good break point (paragraph or sentence boundary)
    const paragraphIndex = overlapText.lastIndexOf('\n\n');
    if (paragraphIndex > overlapSize / 2) {
      return overlapText.slice(paragraphIndex + 2);
    }

    const sentenceIndex = overlapText.lastIndexOf('. ');
    if (sentenceIndex > overlapSize / 2) {
      return overlapText.slice(sentenceIndex + 2);
    }

    return overlapText;
  }

  private generateManualId(deviceId: string, filePath: string): string {
    const fileName = path.basename(filePath, path.extname(filePath));
    return `${deviceId}_${fileName}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  public getSupportedFormats(): string[] {
    return Array.from(this.supportedFormats);
  }

  public async validateDocument(filePath: string): Promise<{ valid: boolean; reason?: string }> {
    try {
      const stats = await fs.stat(filePath);
      const fileExtension = path.extname(filePath).toLowerCase().slice(1);

      if (!this.supportedFormats.has(fileExtension)) {
        return { valid: false, reason: `Unsupported format: ${fileExtension}` };
      }

      if (stats.size === 0) {
        return { valid: false, reason: 'Empty file' };
      }

      if (stats.size > 100 * 1024 * 1024) { // 100MB limit
        return { valid: false, reason: 'File too large (>100MB)' };
      }

      return { valid: true };

    } catch (error) {
      return { valid: false, reason: `File access error: ${error}` };
    }
  }
}