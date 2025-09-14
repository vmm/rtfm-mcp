import { EventEmitter } from 'events';
import { getLogger } from '../utils/logger.js';
import { 
  AudioDevice, 
  DeviceType, 
  ConnectionType, 
  Config,
  AudioDeviceError 
} from '../types/index.js';

// USB device class codes for audio devices
const USB_AUDIO_CLASS = 0x01;
const USB_VIDEO_CLASS = 0x0E;
const USB_HID_CLASS = 0x03;

// Type definitions for USB detection
interface USBDevice {
  deviceDescriptor: {
    idVendor: number;
    idProduct: number;
    bDeviceClass: number;
    bDeviceSubClass: number;
    bDeviceProtocol: number;
    iManufacturer: number;
    iProduct: number;
    iSerialNumber: number;
  };
  portNumbers?: number[];
  deviceAddress: number;
  manufacturer?: string;
  product?: string;
  serialNumber?: string;
}

export class USBScanner extends EventEmitter {
  private logger = getLogger();
  private knownDevices: Map<string, AudioDevice> = new Map();
  private usbDetection?: any;

  constructor(private config: Config) {
    super();
    this.initializeUSBDetection();
  }

  private async initializeUSBDetection(): Promise<void> {
    try {
      // Dynamic import to handle optional dependency
      this.usbDetection = await import('usb-detection');
      this.logger.debug('USB detection initialized');
      
      // Set up USB device monitoring
      this.usbDetection.on('add', this.handleUSBDeviceAdded.bind(this));
      this.usbDetection.on('remove', this.handleUSBDeviceRemoved.bind(this));
      
    } catch (error) {
      this.logger.warn('USB detection not available', error);
      // Continue without USB detection
    }
  }

  public async scan(): Promise<AudioDevice[]> {
    const devices: AudioDevice[] = [];

    if (!this.usbDetection) {
      this.logger.debug('USB detection not available, skipping USB device scan');
      return devices;
    }

    try {
      // Get list of connected USB devices
      const usbDevices = await this.getUSBDevices();
      
      for (const usbDevice of usbDevices) {
        if (this.isAudioDevice(usbDevice)) {
          const audioDevice = await this.createAudioDevice(usbDevice);
          if (audioDevice) {
            devices.push(audioDevice);
          }
        }
      }

      this.logger.info(`USB scan completed. Found ${devices.length} USB audio devices`);
      return devices;

    } catch (error) {
      this.logger.error('USB device scan failed', error);
      throw new AudioDeviceError('USB scan failed', 'USB_SCAN_FAILED');
    }
  }

  private async getUSBDevices(): Promise<USBDevice[]> {
    try {
      // This would use the usb-detection library or system USB APIs
      // For now, return mock data structure
      return await this.usbDetection.find() || [];
    } catch (error) {
      this.logger.error('Failed to get USB devices', error);
      return [];
    }
  }

  private isAudioDevice(device: USBDevice): boolean {
    const descriptor = device.deviceDescriptor;
    
    // Check device class for audio devices
    if (descriptor.bDeviceClass === USB_AUDIO_CLASS) {
      return true;
    }

    // Check for video devices with audio (webcams)
    if (descriptor.bDeviceClass === USB_VIDEO_CLASS) {
      return true;
    }

    // Check for composite devices that might include audio
    if (descriptor.bDeviceClass === 0x00) {
      // Composite device - would need to check interfaces
      return this.isKnownAudioVendor(descriptor.idVendor);
    }

    return false;
  }

  private isKnownAudioVendor(vendorId: number): boolean {
    // Known audio device vendor IDs
    const knownVendors = new Set([
      0x0763, // M-Audio
      0x08BB, // Texas Instruments (audio interfaces)
      0x0582, // Roland
      0x0944, // Korg
      0x0499, // Yamaha
      0x054C, // Sony
      0x041E, // Creative
      0x0B05, // ASUS
      0x0D8C, // C-Media
      0x17CC, // Native Instruments
      0x1235, // Novation
      0x09E8, // AKAI
      0x1397, // BEHRINGER International
      0x0A92, // Presonus
      0x0A4E, // Steinberg
    ]);

    return knownVendors.has(vendorId);
  }

  private async createAudioDevice(usbDevice: USBDevice): Promise<AudioDevice | null> {
    try {
      const descriptor = usbDevice.deviceDescriptor;
      
      // Get device strings
      const manufacturer = await this.getManufacturerName(usbDevice) || this.getVendorName(descriptor.idVendor);
      const product = await this.getProductName(usbDevice) || 'Unknown Device';
      const serialNumber = await this.getSerialNumber(usbDevice);
      
      const deviceId = this.generateUSBDeviceId(descriptor.idVendor, descriptor.idProduct, serialNumber);
      
      const device: AudioDevice = {
        id: deviceId,
        name: product,
        manufacturer,
        model: product,
        type: this.determineDeviceType(usbDevice),
        connectionType: ConnectionType.USB,
        vendorId: descriptor.idVendor,
        productId: descriptor.idProduct,
        serialNumber,
        isConnected: true,
        lastSeen: new Date(),
        metadata: {
          deviceClass: descriptor.bDeviceClass,
          deviceSubClass: descriptor.bDeviceSubClass,
          deviceProtocol: descriptor.bDeviceProtocol,
          deviceAddress: usbDevice.deviceAddress
        }
      };

      return device;

    } catch (error) {
      this.logger.error('Failed to create audio device from USB device', error);
      return null;
    }
  }

  private async getManufacturerName(device: USBDevice): Promise<string | undefined> {
    return device.manufacturer;
  }

  private async getProductName(device: USBDevice): Promise<string | undefined> {
    return device.product;
  }

  private async getSerialNumber(device: USBDevice): Promise<string | undefined> {
    return device.serialNumber;
  }

  private getVendorName(vendorId: number): string {
    // Map of known vendor IDs to names
    const vendorMap: { [key: number]: string } = {
      0x0763: 'M-Audio',
      0x08BB: 'Texas Instruments',
      0x0582: 'Roland',
      0x0944: 'Korg',
      0x0499: 'Yamaha',
      0x054C: 'Sony',
      0x041E: 'Creative',
      0x0B05: 'ASUS',
      0x0D8C: 'C-Media',
      0x17CC: 'Native Instruments',
      0x1235: 'Novation',
      0x09E8: 'AKAI',
      0x1397: 'BEHRINGER',
      0x0A92: 'PreSonus',
      0x0A4E: 'Steinberg',
      0x046D: 'Logitech',
      0x1B3F: 'Generalplus',
    };

    return vendorMap[vendorId] || `Unknown (0x${vendorId.toString(16).toUpperCase()})`;
  }

  private determineDeviceType(device: USBDevice): DeviceType {
    const descriptor = device.deviceDescriptor;
    const vendorId = descriptor.idVendor;
    const productName = device.product?.toLowerCase() || '';

    // Check by device class first
    if (descriptor.bDeviceClass === USB_VIDEO_CLASS) {
      return DeviceType.WEBCAM;
    }

    // Check by vendor and product name patterns
    if (productName.includes('interface') || productName.includes('audio')) {
      return DeviceType.AUDIO_INTERFACE;
    }

    if (productName.includes('mixer')) {
      return DeviceType.USB_MIXER;
    }

    if (productName.includes('microphone') || productName.includes('mic')) {
      return DeviceType.MICROPHONE;
    }

    if (productName.includes('headphone') || productName.includes('headset')) {
      return DeviceType.HEADPHONES;
    }

    if (productName.includes('speaker')) {
      return DeviceType.SPEAKERS;
    }

    // Check by known vendor patterns
    switch (vendorId) {
      case 0x0763: // M-Audio
      case 0x0582: // Roland
      case 0x0A92: // PreSonus
        return DeviceType.AUDIO_INTERFACE;
      
      case 0x17CC: // Native Instruments
      case 0x1235: // Novation
      case 0x09E8: // AKAI
        if (productName.includes('audio') || productName.includes('interface')) {
          return DeviceType.AUDIO_INTERFACE;
        }
        return DeviceType.MIDI_CONTROLLER;
      
      case 0x1397: // BEHRINGER
        if (productName.includes('mixer')) {
          return DeviceType.USB_MIXER;
        }
        return DeviceType.AUDIO_INTERFACE;
      
      default:
        // Default classification based on device class
        if (descriptor.bDeviceClass === USB_AUDIO_CLASS) {
          return DeviceType.AUDIO_INTERFACE;
        }
        return DeviceType.UNKNOWN;
    }
  }

  private generateUSBDeviceId(vendorId: number, productId: number, serialNumber?: string): string {
    const base = `usb-${vendorId.toString(16).padStart(4, '0')}-${productId.toString(16).padStart(4, '0')}`;
    return serialNumber ? `${base}-${serialNumber}` : base;
  }

  private handleUSBDeviceAdded(device: any): void {
    if (this.isAudioDevice(device)) {
      this.createAudioDevice(device).then(audioDevice => {
        if (audioDevice) {
          this.knownDevices.set(audioDevice.id, audioDevice);
          this.emit('deviceFound', audioDevice);
          this.logger.debug(`USB audio device connected: ${audioDevice.name}`);
        }
      }).catch(error => {
        this.logger.error('Failed to process added USB device', error);
      });
    }
  }

  private handleUSBDeviceRemoved(device: any): void {
    const deviceId = this.generateUSBDeviceId(
      device.vendorId || device.deviceDescriptor?.idVendor,
      device.productId || device.deviceDescriptor?.idProduct,
      device.serialNumber
    );

    if (this.knownDevices.has(deviceId)) {
      this.knownDevices.delete(deviceId);
      this.emit('deviceLost', deviceId);
      this.logger.debug(`USB audio device disconnected: ${deviceId}`);
    }
  }

  public stop(): void {
    try {
      if (this.usbDetection) {
        this.usbDetection.stopMonitoring();
      }
      this.logger.debug('USB scanner stopped');
    } catch (error) {
      this.logger.error('Error stopping USB scanner', error);
    }
  }
}