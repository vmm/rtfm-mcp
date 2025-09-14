import { EventEmitter } from 'events';
import { getLogger } from '../utils/logger.js';
import { 
  AudioDevice, 
  DetailedDeviceInfo, 
  DeviceType, 
  ConnectionType, 
  Config,
  AudioDeviceError 
} from '../types/index.js';
import { MidiScanner } from './midi-scanner.js';
import { USBScanner } from './usb-scanner.js';
import { DeviceClassifier } from './classifier.js';

export class DeviceDiscovery extends EventEmitter {
  private logger = getLogger();
  private devices: Map<string, AudioDevice> = new Map();
  private midiScanner: MidiScanner;
  private usbScanner: USBScanner;
  private classifier: DeviceClassifier;
  private scanInterval?: NodeJS.Timeout;
  private isScanning = false;

  constructor(private config: Config) {
    super();
    this.midiScanner = new MidiScanner(config);
    this.usbScanner = new USBScanner(config);
    this.classifier = new DeviceClassifier();

    // Set up event listeners
    this.midiScanner.on('deviceFound', this.handleDeviceFound.bind(this));
    this.midiScanner.on('deviceLost', this.handleDeviceLost.bind(this));
    this.usbScanner.on('deviceFound', this.handleDeviceFound.bind(this));
    this.usbScanner.on('deviceLost', this.handleDeviceLost.bind(this));

    // Start auto-refresh if enabled
    if (config.device.autoRefresh) {
      this.startAutoRefresh();
    }

    // Initial scan
    this.refresh().catch(error => {
      this.logger.error('Initial device scan failed', error);
    });
  }

  public async getDevices(): Promise<AudioDevice[]> {
    if (this.devices.size === 0) {
      await this.refresh();
    }
    return Array.from(this.devices.values());
  }

  public async getDeviceInfo(deviceId: string): Promise<DetailedDeviceInfo> {
    const device = this.devices.get(deviceId);
    if (!device) {
      throw new AudioDeviceError(`Device not found: ${deviceId}`, 'DEVICE_NOT_FOUND');
    }

    // Get additional device information
    const detailedInfo = await this.getDetailedDeviceInfo(device);
    return detailedInfo;
  }

  public async refresh(): Promise<void> {
    if (this.isScanning) {
      this.logger.debug('Scan already in progress, skipping');
      return;
    }

    this.isScanning = true;
    this.logger.info('Starting device discovery scan');

    try {
      // Clear existing devices
      this.devices.clear();

      // Scan for MIDI devices
      const midiDevices = await this.midiScanner.scan();
      this.logger.debug(`Found ${midiDevices.length} MIDI devices`);

      // Scan for USB audio devices
      const usbDevices = await this.usbScanner.scan();
      this.logger.debug(`Found ${usbDevices.length} USB audio devices`);

      // Merge and deduplicate devices
      const allDevices = [...midiDevices, ...usbDevices];
      const uniqueDevices = this.deduplicateDevices(allDevices);

      // Classify and store devices
      for (const device of uniqueDevices) {
        const classifiedDevice = await this.classifier.classify(device);
        this.devices.set(device.id, classifiedDevice);
      }

      this.logger.info(`Device scan completed. Found ${this.devices.size} unique devices`);
      this.emit('scanComplete', Array.from(this.devices.values()));

    } catch (error) {
      this.logger.error('Device scan failed', error);
      throw new AudioDeviceError('Device scan failed', 'SCAN_FAILED');
    } finally {
      this.isScanning = false;
    }
  }

  private deduplicateDevices(devices: AudioDevice[]): AudioDevice[] {
    const deviceMap = new Map<string, AudioDevice>();
    
    for (const device of devices) {
      // Create a unique key based on vendor/product ID or name
      const key = device.vendorId && device.productId 
        ? `${device.vendorId}:${device.productId}:${device.serialNumber || ''}`
        : `${device.manufacturer}:${device.model}:${device.name}`;
      
      if (!deviceMap.has(key)) {
        deviceMap.set(key, device);
      } else {
        // Merge connection types if the same device is found via different methods
        const existing = deviceMap.get(key)!;
        if (existing.connectionType !== device.connectionType) {
          // Device supports multiple connection types
          existing.metadata = existing.metadata || {};
          existing.metadata.connectionTypes = existing.metadata.connectionTypes || [existing.connectionType];
          if (!existing.metadata.connectionTypes.includes(device.connectionType)) {
            existing.metadata.connectionTypes.push(device.connectionType);
          }
        }
      }
    }

    return Array.from(deviceMap.values());
  }

  private async getDetailedDeviceInfo(device: AudioDevice): Promise<DetailedDeviceInfo> {
    try {
      // Get capabilities based on device type and connection
      const capabilities = await this.getDeviceCapabilities(device);
      
      // Get MIDI ports if applicable
      const ports = device.connectionType === ConnectionType.MIDI || 
                   device.type === DeviceType.MIDI_CONTROLLER ||
                   device.type === DeviceType.MIDI_INTERFACE
                   ? await this.midiScanner.getMidiPorts(device.id)
                   : undefined;

      // Get audio channel info if applicable
      const audioChannels = this.isAudioDevice(device)
        ? await this.getAudioChannelInfo(device)
        : undefined;

      const detailedInfo: DetailedDeviceInfo = {
        ...device,
        capabilities,
        ports,
        audioChannels,
        specifications: await this.getDeviceSpecifications(device)
      };

      return detailedInfo;
    } catch (error) {
      this.logger.error(`Failed to get detailed info for device ${device.id}`, error);
      throw new AudioDeviceError(`Failed to get device info: ${error}`, 'INFO_FETCH_FAILED');
    }
  }

  private async getDeviceCapabilities(device: AudioDevice) {
    return {
      midiInput: this.hasMidiInput(device),
      midiOutput: this.hasMidiOutput(device),
      audioInput: this.hasAudioInput(device),
      audioOutput: this.hasAudioOutput(device),
      sampleRates: this.getSupportedSampleRates(device),
      bitDepths: this.getSupportedBitDepths(device)
    };
  }

  private hasMidiInput(device: AudioDevice): boolean {
    return device.type === DeviceType.MIDI_CONTROLLER ||
           device.type === DeviceType.MIDI_INTERFACE ||
           device.connectionType === ConnectionType.MIDI;
  }

  private hasMidiOutput(device: AudioDevice): boolean {
    return device.type === DeviceType.MIDI_INTERFACE ||
           device.connectionType === ConnectionType.MIDI;
  }

  private hasAudioInput(device: AudioDevice): boolean {
    return device.type === DeviceType.AUDIO_INTERFACE ||
           device.type === DeviceType.USB_MIXER ||
           device.type === DeviceType.MICROPHONE ||
           device.type === DeviceType.WEBCAM;
  }

  private hasAudioOutput(device: AudioDevice): boolean {
    return device.type === DeviceType.AUDIO_INTERFACE ||
           device.type === DeviceType.USB_MIXER ||
           device.type === DeviceType.HEADPHONES ||
           device.type === DeviceType.SPEAKERS;
  }

  private isAudioDevice(device: AudioDevice): boolean {
    return this.hasAudioInput(device) || this.hasAudioOutput(device);
  }

  private getSupportedSampleRates(device: AudioDevice): number[] {
    // Default common sample rates - could be enhanced with actual device querying
    if (this.isAudioDevice(device)) {
      return [44100, 48000, 88200, 96000, 176400, 192000];
    }
    return [];
  }

  private getSupportedBitDepths(device: AudioDevice): number[] {
    // Default common bit depths
    if (this.isAudioDevice(device)) {
      return [16, 24, 32];
    }
    return [];
  }

  private async getAudioChannelInfo(device: AudioDevice) {
    // This would need platform-specific implementation
    // For now, return reasonable defaults based on device type
    switch (device.type) {
      case DeviceType.AUDIO_INTERFACE:
        return { inputs: 2, outputs: 2, maxSampleRate: 96000, bitDepth: 24 };
      case DeviceType.USB_MIXER:
        return { inputs: 8, outputs: 2, maxSampleRate: 48000, bitDepth: 24 };
      case DeviceType.MICROPHONE:
        return { inputs: 1, outputs: 0, maxSampleRate: 48000, bitDepth: 16 };
      case DeviceType.HEADPHONES:
      case DeviceType.SPEAKERS:
        return { inputs: 0, outputs: 2, maxSampleRate: 48000, bitDepth: 16 };
      default:
        return { inputs: 0, outputs: 0, maxSampleRate: 44100, bitDepth: 16 };
    }
  }

  private async getDeviceSpecifications(device: AudioDevice) {
    // This could be enhanced with a database of device specifications
    return {
      driverRequired: device.type !== DeviceType.WEBCAM && 
                     device.type !== DeviceType.MICROPHONE &&
                     device.type !== DeviceType.HEADPHONES,
      operatingSystem: ['macOS']
    };
  }

  private handleDeviceFound(device: AudioDevice): void {
    this.logger.debug(`Device found: ${device.name}`);
    this.devices.set(device.id, device);
    this.emit('deviceFound', device);
  }

  private handleDeviceLost(deviceId: string): void {
    this.logger.debug(`Device lost: ${deviceId}`);
    const device = this.devices.get(deviceId);
    if (device) {
      this.devices.delete(deviceId);
      this.emit('deviceLost', device);
    }
  }

  private startAutoRefresh(): void {
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
    }

    this.scanInterval = setInterval(() => {
      this.refresh().catch(error => {
        this.logger.error('Auto-refresh scan failed', error);
      });
    }, this.config.device.scanInterval);

    this.logger.debug(`Auto-refresh started with ${this.config.device.scanInterval}ms interval`);
  }

  public stop(): void {
    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = undefined;
    }

    this.midiScanner.stop();
    this.usbScanner.stop();
    this.logger.info('Device discovery stopped');
  }
}