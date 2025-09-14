import OpenAI from 'openai';
import axios from 'axios';
import { getLogger } from '../utils/logger.js';
import {
  Config,
  DocumentChunk,
  RAGError
} from '../types/index.js';

export interface LLMResponse {
  answer: string;
  tokensUsed: number;
  model: string;
  confidence?: number;
}

export interface QueryContext {
  deviceId: string;
  deviceName?: string;
  deviceType?: string;
  relevantChunks: DocumentChunk[];
}

export interface SummaryOptions {
  maxLength?: number;
  style?: 'technical' | 'simple' | 'detailed';
  includeReferences?: boolean;
}

export class LLMService {
  private logger = getLogger();
  private openai: OpenAI;
  private readonly model: string;
  private readonly temperature: number;
  private readonly maxTokens: number;
  private readonly localModelsEnabled: boolean;
  private readonly localEndpoint: string;
  private readonly localModel: string;

  constructor(private config: Config) {
    this.model = config.llm.model;
    this.temperature = config.llm.temperature;
    this.maxTokens = config.llm.maxTokens;
    this.localModelsEnabled = config.llm.localModels.enabled;
    this.localEndpoint = config.llm.localModels.endpoint;
    this.localModel = config.llm.localModels.model;

    // Initialize OpenAI client
    this.openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY
    });
  }

  public async generateAnswer(query: string, chunks: DocumentChunk[]): Promise<string> {
    this.logger.debug(`Generating answer for query: ${query.substring(0, 100)}...`);

    try {
      // Build context from relevant chunks
      const context = this.buildContext(chunks);
      
      // Create the prompt
      const prompt = this.buildAnswerPrompt(query, context, chunks[0]?.metadata?.deviceId);

      // Try local model first if enabled, fallback to OpenAI
      let response: LLMResponse;
      if (this.localModelsEnabled) {
        try {
          response = await this.queryLocalModel(prompt);
          this.logger.debug('Used local model for answer generation');
        } catch (error) {
          this.logger.warn('Local model failed, falling back to OpenAI', error);
          response = await this.queryOpenAI(prompt);
        }
      } else {
        response = await this.queryOpenAI(prompt);
      }

      this.logger.info(`Generated answer using ${response.model} (${response.tokensUsed} tokens)`);
      return response.answer;

    } catch (error) {
      this.logger.error('Failed to generate answer', error);
      throw new RAGError(`Answer generation failed: ${error}`, 'ANSWER_GENERATION_FAILED');
    }
  }

  public async generateSummary(
    topic: string, 
    chunks: DocumentChunk[], 
    options: SummaryOptions = {}
  ): Promise<string> {
    this.logger.debug(`Generating summary for topic: ${topic}`);

    try {
      const context = this.buildContext(chunks);
      const prompt = this.buildSummaryPrompt(topic, context, options);

      let response: LLMResponse;
      if (this.localModelsEnabled) {
        try {
          response = await this.queryLocalModel(prompt);
        } catch (error) {
          this.logger.warn('Local model failed for summary, falling back to OpenAI', error);
          response = await this.queryOpenAI(prompt);
        }
      } else {
        response = await this.queryOpenAI(prompt);
      }

      this.logger.info(`Generated summary using ${response.model} (${response.tokensUsed} tokens)`);
      return response.answer;

    } catch (error) {
      this.logger.error('Failed to generate summary', error);
      throw new RAGError(`Summary generation failed: ${error}`, 'SUMMARY_GENERATION_FAILED');
    }
  }

  public async generateDeviceContext(
    deviceId: string,
    deviceInfo: any,
    chunks: DocumentChunk[]
  ): Promise<string> {
    this.logger.debug(`Generating device context for: ${deviceId}`);

    try {
      const context = this.buildContext(chunks);
      const prompt = this.buildDeviceContextPrompt(deviceId, deviceInfo, context);

      const response = await this.queryOpenAI(prompt);
      return response.answer;

    } catch (error) {
      this.logger.error(`Failed to generate device context for ${deviceId}`, error);
      throw new RAGError(`Device context generation failed: ${error}`, 'DEVICE_CONTEXT_FAILED');
    }
  }

  private async queryOpenAI(prompt: string): Promise<LLMResponse> {
    try {
      const completion = await this.openai.chat.completions.create({
        model: this.model,
        messages: [
          {
            role: 'system',
            content: 'You are a helpful assistant that answers questions about audio devices based on their manuals. Provide accurate, concise, and practical answers.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: this.temperature,
        max_tokens: this.maxTokens
      });

      if (!completion.choices || completion.choices.length === 0) {
        throw new RAGError('No response from OpenAI', 'NO_OPENAI_RESPONSE');
      }

      const choice = completion.choices[0];
      if (!choice.message || !choice.message.content) {
        throw new RAGError('Empty response from OpenAI', 'EMPTY_OPENAI_RESPONSE');
      }

      return {
        answer: choice.message.content.trim(),
        tokensUsed: completion.usage?.total_tokens || 0,
        model: this.model
      };

    } catch (error) {
      this.logger.error('OpenAI query failed', error);
      throw new RAGError(`OpenAI query failed: ${error}`, 'OPENAI_QUERY_FAILED');
    }
  }

  private async queryLocalModel(prompt: string): Promise<LLMResponse> {
    try {
      const response = await axios.post(`${this.localEndpoint}/api/generate`, {
        model: this.localModel,
        prompt,
        options: {
          temperature: this.temperature,
          num_predict: this.maxTokens
        }
      }, {
        timeout: 30000 // 30 second timeout
      });

      if (!response.data || !response.data.response) {
        throw new RAGError('Invalid response from local model', 'INVALID_LOCAL_RESPONSE');
      }

      return {
        answer: response.data.response.trim(),
        tokensUsed: response.data.eval_count || 0,
        model: this.localModel
      };

    } catch (error) {
      this.logger.error('Local model query failed', error);
      throw new RAGError(`Local model query failed: ${error}`, 'LOCAL_MODEL_FAILED');
    }
  }

  private buildContext(chunks: DocumentChunk[]): string {
    if (chunks.length === 0) {
      return 'No relevant documentation found.';
    }

    let context = 'Relevant information from device manual:\n\n';
    
    chunks.forEach((chunk, index) => {
      context += `--- Section ${index + 1} ---\n`;
      if (chunk.metadata.section) {
        context += `Section: ${chunk.metadata.section}\n`;
      }
      if (chunk.metadata.page) {
        context += `Page: ${chunk.metadata.page}\n`;
      }
      context += `Content: ${chunk.content}\n\n`;
    });

    return context;
  }

  private buildAnswerPrompt(query: string, context: string, deviceId?: string): string {
    return `Based on the following device manual content, please answer the user's question.

Device ID: ${deviceId || 'Unknown'}
User Question: ${query}

${context}

Please provide a helpful, accurate answer based on the manual content above. If the manual doesn't contain enough information to answer the question, say so clearly. Focus on practical information that would help the user.

Answer:`;
  }

  private buildSummaryPrompt(
    topic: string, 
    context: string, 
    options: SummaryOptions
  ): string {
    const style = options.style || 'technical';
    const maxLength = options.maxLength || 200;
    
    let styleInstruction = '';
    switch (style) {
      case 'simple':
        styleInstruction = 'Use simple, non-technical language that anyone can understand.';
        break;
      case 'detailed':
        styleInstruction = 'Provide a comprehensive, detailed summary with technical specifications.';
        break;
      case 'technical':
      default:
        styleInstruction = 'Use appropriate technical terminology for audio professionals.';
        break;
    }

    return `Please create a summary about "${topic}" based on the following device manual content.

${context}

Requirements:
- Maximum length: approximately ${maxLength} words
- Style: ${styleInstruction}
- Focus on the most important and practical information
${options.includeReferences ? '- Include references to specific sections/pages when relevant' : ''}

Summary:`;
  }

  private buildDeviceContextPrompt(
    deviceId: string,
    deviceInfo: any,
    context: string
  ): string {
    return `Generate a comprehensive overview of this audio device based on its manual content.

Device Information:
- ID: ${deviceId}
- Name: ${deviceInfo?.name || 'Unknown'}
- Type: ${deviceInfo?.type || 'Unknown'}
- Manufacturer: ${deviceInfo?.manufacturer || 'Unknown'}

Manual Content:
${context}

Please provide:
1. A brief description of the device
2. Key features and capabilities
3. Main use cases
4. Important technical specifications
5. Notable setup or usage considerations

Overview:`;
  }

  public async testConnection(): Promise<{ openai: boolean; local: boolean }> {
    const results = { openai: false, local: false };

    // Test OpenAI connection
    try {
      await this.queryOpenAI('Test connection');
      results.openai = true;
      this.logger.debug('OpenAI connection test successful');
    } catch (error) {
      this.logger.warn('OpenAI connection test failed', error);
    }

    // Test local model connection if enabled
    if (this.localModelsEnabled) {
      try {
        await this.queryLocalModel('Test connection');
        results.local = true;
        this.logger.debug('Local model connection test successful');
      } catch (error) {
        this.logger.warn('Local model connection test failed', error);
      }
    }

    return results;
  }

  public getModelInfo(): { 
    primary: string; 
    local: string | null; 
    temperature: number; 
    maxTokens: number;
  } {
    return {
      primary: this.model,
      local: this.localModelsEnabled ? this.localModel : null,
      temperature: this.temperature,
      maxTokens: this.maxTokens
    };
  }

  public async estimateTokenUsage(text: string): Promise<number> {
    // Rough estimation: 1 token ≈ 4 characters for English text
    // This is an approximation - for precise counting, use tiktoken library
    return Math.ceil(text.length / 4);
  }
}