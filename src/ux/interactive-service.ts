import { EventEmitter } from 'events';
import { getLogger } from '../utils/logger.js';
import { 
  Config, 
  AudioDevice, 
  Manual,
  QueryResult,
  ManualError,
  RAGError
} from '../types/index.js';

export interface UserInteraction {
  id: string;
  type: 'manual_url_input' | 'device_selection' | 'manual_selection' | 'error_recovery' | 'confirmation';
  prompt: string;
  options?: InteractionOption[];
  required: boolean;
  timeout?: number;
  metadata?: Record<string, any>;
}

export interface InteractionOption {
  id: string;
  label: string;
  value: any;
  description?: string;
  recommended?: boolean;
}

export interface UserResponse {
  interactionId: string;
  optionId?: string;
  customValue?: any;
  timestamp: Date;
}

export interface ProgressEvent {
  operation: string;
  stage: string;
  progress: number; // 0-100
  message: string;
  details?: Record<string, any>;
  estimatedTimeRemaining?: number;
}

export interface ErrorRecoveryOption {
  id: string;
  action: 'retry' | 'skip' | 'manual_input' | 'fallback' | 'abort';
  label: string;
  description: string;
  confidence: number;
}

export interface SmartSuggestion {
  id: string;
  type: 'manual_url' | 'search_query' | 'device_match' | 'troubleshooting';
  suggestion: string;
  reasoning: string;
  confidence: number;
  metadata?: Record<string, any>;
}

export class InteractiveUserService extends EventEmitter {
  private logger = getLogger();
  private pendingInteractions = new Map<string, UserInteraction>();
  private interactionTimeouts = new Map<string, NodeJS.Timeout>();
  private userPreferences: Record<string, any> = {};
  private operationHistory: ProgressEvent[] = [];

  constructor(private config: Config) {
    super();
    this.loadUserPreferences();
  }

  public async requestManualUrl(
    device: AudioDevice,
    suggestedUrls: string[] = []
  ): Promise<string> {
    const interactionId = this.generateId();
    
    const options: InteractionOption[] = [
      ...suggestedUrls.map((url, index) => ({
        id: `suggested_${index}`,
        label: url,
        value: url,
        description: 'AI-suggested manual URL',
        recommended: index === 0
      })),
      {
        id: 'custom',
        label: 'Enter custom URL',
        value: null,
        description: 'Provide your own manual URL'
      },
      {
        id: 'skip',
        label: 'Skip manual acquisition',
        value: 'SKIP',
        description: 'Continue without adding a manual'
      }
    ];

    const interaction: UserInteraction = {
      id: interactionId,
      type: 'manual_url_input',
      prompt: `Please provide a manual URL for ${device.manufacturer} ${device.model}`,
      options,
      required: false,
      timeout: 300000, // 5 minutes
      metadata: { deviceId: device.id }
    };

    return this.requestUserInput<string>(interaction);
  }

  public async requestDeviceSelection(
    devices: AudioDevice[],
    context: string
  ): Promise<AudioDevice> {
    const interactionId = this.generateId();
    
    const options: InteractionOption[] = devices.map(device => ({
      id: device.id,
      label: `${device.manufacturer} ${device.model}`,
      value: device,
      description: `${device.type} - ${device.connectionType} - ${device.isConnected ? 'Connected' : 'Disconnected'}`
    }));

    const interaction: UserInteraction = {
      id: interactionId,
      type: 'device_selection',
      prompt: context,
      options,
      required: true,
      timeout: 60000, // 1 minute
    };

    return this.requestUserInput<AudioDevice>(interaction);
  }

  public async requestManualSelection(
    manuals: Manual[],
    device: AudioDevice
  ): Promise<Manual[]> {
    const interactionId = this.generateId();
    
    const options: InteractionOption[] = manuals.map(manual => ({
      id: manual.id,
      label: manual.title,
      value: manual,
      description: `${manual.format.toUpperCase()} - ${manual.source.type} - ${manual.language}`
    }));

    // Add option to select multiple
    options.push({
      id: 'all',
      label: 'Select all manuals',
      value: manuals,
      description: 'Download and index all found manuals'
    });

    const interaction: UserInteraction = {
      id: interactionId,
      type: 'manual_selection',
      prompt: `Select manuals to download for ${device.manufacturer} ${device.model}`,
      options,
      required: true,
      metadata: { deviceId: device.id, allowMultiple: true }
    };

    const result = await this.requestUserInput<Manual | Manual[]>(interaction);
    return Array.isArray(result) ? result : [result];
  }

  public async handleErrorWithRecovery(
    error: Error,
    context: string,
    recoveryOptions?: ErrorRecoveryOption[]
  ): Promise<string> {
    this.logger.warn(`Error occurred: ${error.message}`, { context });

    const defaultOptions: ErrorRecoveryOption[] = [
      {
        id: 'retry',
        action: 'retry',
        label: 'Retry operation',
        description: 'Attempt the operation again',
        confidence: 0.7
      },
      {
        id: 'skip',
        action: 'skip',
        label: 'Skip this step',
        description: 'Continue without completing this operation',
        confidence: 0.5
      },
      {
        id: 'abort',
        action: 'abort',
        label: 'Cancel operation',
        description: 'Stop the current process',
        confidence: 0.3
      }
    ];

    const options = recoveryOptions || defaultOptions;
    const interactionOptions: InteractionOption[] = options.map(opt => ({
      id: opt.id,
      label: opt.label,
      value: opt.action,
      description: opt.description,
      recommended: opt.confidence > 0.8
    }));

    const interaction: UserInteraction = {
      id: this.generateId(),
      type: 'error_recovery',
      prompt: `Error: ${error.message}\n\nHow would you like to proceed?`,
      options: interactionOptions,
      required: true,
      timeout: 120000, // 2 minutes
      metadata: { error: error.message, context }
    };

    return this.requestUserInput<string>(interaction);
  }

  public async generateSmartSuggestions(
    type: SmartSuggestion['type'],
    context: any
  ): Promise<SmartSuggestion[]> {
    const suggestions: SmartSuggestion[] = [];

    switch (type) {
      case 'manual_url':
        suggestions.push(...await this.generateManualUrlSuggestions(context));
        break;
      case 'search_query':
        suggestions.push(...await this.generateSearchQuerySuggestions(context));
        break;
      case 'device_match':
        suggestions.push(...await this.generateDeviceMatchSuggestions(context));
        break;
      case 'troubleshooting':
        suggestions.push(...await this.generateTroubleshootingSuggestions(context));
        break;
    }

    return suggestions.sort((a, b) => b.confidence - a.confidence);
  }

  public reportProgress(event: ProgressEvent): void {
    this.operationHistory.push(event);
    
    // Keep only recent history
    if (this.operationHistory.length > 1000) {
      this.operationHistory = this.operationHistory.slice(-1000);
    }

    this.emit('progress', event);
    
    this.logger.debug(`Progress: ${event.operation} - ${event.stage} (${event.progress}%): ${event.message}`);
  }

  public async withProgressReporting<T>(
    operation: string,
    stages: string[],
    fn: (reportStage: (stage: string, progress: number, message: string, details?: any) => void) => Promise<T>
  ): Promise<T> {
    const startTime = Date.now();
    let currentStageIndex = 0;

    const reportStage = (stage: string, progress: number, message: string, details?: any) => {
      const stageIndex = stages.indexOf(stage);
      if (stageIndex >= 0) {
        currentStageIndex = stageIndex;
      }

      const overallProgress = Math.floor(
        ((currentStageIndex / stages.length) * 100) + 
        ((progress / stages.length))
      );

      const elapsed = Date.now() - startTime;
      const estimatedTotal = overallProgress > 0 ? (elapsed / overallProgress) * 100 : 0;
      const estimatedTimeRemaining = estimatedTotal > elapsed ? estimatedTotal - elapsed : 0;

      this.reportProgress({
        operation,
        stage,
        progress: Math.min(overallProgress, 100),
        message,
        details,
        estimatedTimeRemaining
      });
    };

    try {
      const result = await fn(reportStage);
      
      this.reportProgress({
        operation,
        stage: 'completed',
        progress: 100,
        message: 'Operation completed successfully'
      });
      
      return result;
    } catch (error) {
      this.reportProgress({
        operation,
        stage: 'failed',
        progress: 0,
        message: `Operation failed: ${error instanceof Error ? error.message : String(error)}`
      });
      throw error;
    }
  }

  public setUserPreference(key: string, value: any): void {
    this.userPreferences[key] = value;
    this.saveUserPreferences();
  }

  public getUserPreference(key: string, defaultValue?: any): any {
    return this.userPreferences[key] ?? defaultValue;
  }

  public getOperationHistory(operation?: string, limit: number = 100): ProgressEvent[] {
    let history = this.operationHistory;
    
    if (operation) {
      history = history.filter(event => event.operation === operation);
    }
    
    return history.slice(-limit);
  }

  private async requestUserInput<T>(interaction: UserInteraction): Promise<T> {
    return new Promise((resolve, reject) => {
      this.pendingInteractions.set(interaction.id, interaction);
      
      // Set timeout if specified
      if (interaction.timeout) {
        const timeout = setTimeout(() => {
          this.pendingInteractions.delete(interaction.id);
          if (interaction.required) {
            reject(new Error(`User interaction timeout: ${interaction.prompt}`));
          } else {
            // Return default or null for optional interactions
            resolve(null as any);
          }
        }, interaction.timeout);
        
        this.interactionTimeouts.set(interaction.id, timeout);
      }

      // Emit interaction event for UI to handle
      this.emit('interaction_required', interaction);

      // Listen for response
      this.once(`response_${interaction.id}`, (response: UserResponse) => {
        this.pendingInteractions.delete(interaction.id);
        
        const timeout = this.interactionTimeouts.get(interaction.id);
        if (timeout) {
          clearTimeout(timeout);
          this.interactionTimeouts.delete(interaction.id);
        }

        try {
          const result = this.processUserResponse<T>(interaction, response);
          resolve(result);
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  private processUserResponse<T>(interaction: UserInteraction, response: UserResponse): T {
    if (response.optionId) {
      const option = interaction.options?.find(opt => opt.id === response.optionId);
      if (option) {
        return option.value;
      }
    }

    if (response.customValue !== undefined) {
      return response.customValue;
    }

    throw new Error('Invalid user response');
  }

  private async generateManualUrlSuggestions(device: AudioDevice): Promise<SmartSuggestion[]> {
    const suggestions: SmartSuggestion[] = [];
    
    // Generate manufacturer website URLs
    const manufacturerDomain = device.manufacturer.toLowerCase().replace(/\s+/g, '');
    suggestions.push({
      id: this.generateId(),
      type: 'manual_url',
      suggestion: `https://www.${manufacturerDomain}.com/support/`,
      reasoning: 'Official manufacturer support page',
      confidence: 0.8
    });

    // Generate manual database URLs
    const searchTerm = `${device.manufacturer} ${device.model}`.replace(/\s+/g, '+');
    suggestions.push({
      id: this.generateId(),
      type: 'manual_url',
      suggestion: `https://www.manualslib.com/search/${searchTerm}`,
      reasoning: 'Search on ManualsLib database',
      confidence: 0.7
    });

    return suggestions;
  }

  private async generateSearchQuerySuggestions(context: any): Promise<SmartSuggestion[]> {
    const suggestions: SmartSuggestion[] = [];
    
    if (context.device) {
      const device = context.device as AudioDevice;
      suggestions.push({
        id: this.generateId(),
        type: 'search_query',
        suggestion: `"${device.manufacturer}" "${device.model}" manual filetype:pdf`,
        reasoning: 'Specific search for PDF manuals',
        confidence: 0.9
      });
    }

    return suggestions;
  }

  private async generateDeviceMatchSuggestions(context: any): Promise<SmartSuggestion[]> {
    // This would analyze device characteristics and suggest similar devices
    return [];
  }

  private async generateTroubleshootingSuggestions(context: any): Promise<SmartSuggestion[]> {
    const suggestions: SmartSuggestion[] = [];
    
    if (context.error) {
      const error = context.error as Error;
      
      if (error instanceof ManualError) {
        suggestions.push({
          id: this.generateId(),
          type: 'troubleshooting',
          suggestion: 'Check if the manual URL is accessible and the file format is supported',
          reasoning: 'Common manual acquisition issue',
          confidence: 0.8
        });
      }
      
      if (error instanceof RAGError) {
        suggestions.push({
          id: this.generateId(),
          type: 'troubleshooting',
          suggestion: 'Verify that the OpenAI API key is configured and vector database is accessible',
          reasoning: 'Common RAG pipeline issue',
          confidence: 0.8
        });
      }
    }

    return suggestions;
  }

  public respondToInteraction(interactionId: string, response: UserResponse): void {
    const interaction = this.pendingInteractions.get(interactionId);
    if (!interaction) {
      throw new Error(`No pending interaction found with ID: ${interactionId}`);
    }

    response.interactionId = interactionId;
    response.timestamp = new Date();

    this.emit(`response_${interactionId}`, response);
  }

  private generateId(): string {
    return Math.random().toString(36).substr(2, 9);
  }

  private loadUserPreferences(): void {
    try {
      // In a real implementation, this would load from persistent storage
      this.userPreferences = {};
    } catch (error) {
      this.logger.warn('Failed to load user preferences', error);
      this.userPreferences = {};
    }
  }

  private saveUserPreferences(): void {
    try {
      // In a real implementation, this would save to persistent storage
      this.logger.debug('User preferences saved');
    } catch (error) {
      this.logger.warn('Failed to save user preferences', error);
    }
  }

  public getPendingInteractions(): UserInteraction[] {
    return Array.from(this.pendingInteractions.values());
  }

  public cancelInteraction(interactionId: string): void {
    const interaction = this.pendingInteractions.get(interactionId);
    if (interaction) {
      this.pendingInteractions.delete(interactionId);
      
      const timeout = this.interactionTimeouts.get(interactionId);
      if (timeout) {
        clearTimeout(timeout);
        this.interactionTimeouts.delete(interactionId);
      }
      
      this.emit(`response_${interactionId}`, { 
        interactionId, 
        customValue: 'CANCELLED',
        timestamp: new Date()
      });
    }
  }

  public stop(): void {
    // Clear all pending interactions and timeouts
    for (const timeout of this.interactionTimeouts.values()) {
      clearTimeout(timeout);
    }
    
    this.interactionTimeouts.clear();
    this.pendingInteractions.clear();
    this.removeAllListeners();
    
    this.logger.info('Interactive user service stopped');
  }
}

// Utility class for creating user-friendly error messages
export class ErrorMessageFormatter {
  public static formatError(error: Error, context?: string): string {
    let message = error.message;
    
    if (error instanceof ManualError) {
      message = `Manual Error: ${error.message}`;
      if (error.code === 'FETCH_FAILED') {
        message += '\n\nSuggestions:\n- Check if the URL is accessible\n- Verify file format is supported\n- Try a different manual source';
      }
    } else if (error instanceof RAGError) {
      message = `RAG Error: ${error.message}`;
      if (error.code === 'OPENAI_QUERY_FAILED') {
        message += '\n\nSuggestions:\n- Verify OpenAI API key is configured\n- Check internet connection\n- Try again in a few moments';
      }
    }
    
    if (context) {
      message = `${context}: ${message}`;
    }
    
    return message;
  }

  public static suggestRecoveryActions(error: Error): ErrorRecoveryOption[] {
    const actions: ErrorRecoveryOption[] = [];
    
    if (error instanceof ManualError) {
      actions.push({
        id: 'manual_input',
        action: 'manual_input',
        label: 'Provide manual URL manually',
        description: 'Enter a manual URL yourself',
        confidence: 0.8
      });
    }
    
    if (error.message.includes('network') || error.message.includes('timeout')) {
      actions.push({
        id: 'retry_with_delay',
        action: 'retry',
        label: 'Retry with delay',
        description: 'Wait a moment and try again',
        confidence: 0.7
      });
    }
    
    actions.push({
      id: 'skip',
      action: 'skip',
      label: 'Skip this operation',
      description: 'Continue without completing this step',
      confidence: 0.5
    });
    
    return actions;
  }
}