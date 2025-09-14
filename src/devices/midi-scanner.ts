import { EventEmitter } from 'events';
import { getLogger } from '../utils/logger.js';
import {
  AudioDevice,
  DeviceType,
  ConnectionType,
  MidiPort,
  Config,
  AudioDeviceError
} from '../types/index.js';
import type { Input as MidiInput, Output as MidiOutput } from 'midi';

export class MidiScanner extends EventEmitter {
  private logger = getLogger();
  private midiInput?: MidiInput;
  private midiOutput?: MidiOutput;
  private knownDevices: Map<string, AudioDevice> = new Map();

  constructor(private config: Config) {
    super();
    this.initializeMidi();
  }

  private async initializeMidi(): Promise<void> {
    try {
      // Dynamic import to handle optional dependency
      const midi = await import('midi');
      // The midi library exports Input/Output under default
      const { Input, Output } = midi.default || midi;
      this.midiInput = new Input();
      this.midiOutput = new Output();
      this.logger.debug('MIDI subsystem initialized');
    } catch (error) {
      this.logger.warn('MIDI support not available', error);
      // Continue without MIDI support
    }
  }

  public async scan(): Promise<AudioDevice[]> {
    const devices: AudioDevice[] = [];

    if (!this.midiInput || !this.midiOutput) {
      this.logger.debug('MIDI not available, skipping MIDI device scan');
      return devices;
    }

    try {
      // Scan input ports
      const inputCount = this.midiInput.getPortCount();
      for (let i = 0; i < inputCount; i++) {
        const portName = this.midiInput.getPortName(i);
        const device = this.createMidiDevice(portName, i, 'input');
        if (device) {
          devices.push(device);
        }
      }

      // Scan output ports
      const outputCount = this.midiOutput.getPortCount();
      for (let i = 0; i < outputCount; i++) {
        const portName = this.midiOutput.getPortName(i);
        const device = this.createMidiDevice(portName, i, 'output');
        if (device) {
          devices.push(device);
        }
      }

      // Merge input/output ports for the same device
      const mergedDevices = this.mergeInputOutputDevices(devices);
      
      this.logger.info(`MIDI scan completed. Found ${mergedDevices.length} MIDI devices`);
      return mergedDevices;

    } catch (error) {
      this.logger.error('MIDI device scan failed', error);
      throw new AudioDeviceError('MIDI scan failed', 'MIDI_SCAN_FAILED');
    }
  }

  private createMidiDevice(portName: string, portIndex: number, portType: 'input' | 'output'): AudioDevice | null {
    try {
      // Parse device information from port name
      const deviceInfo = this.parseMidiPortName(portName);
      
      if (!deviceInfo) {
        this.logger.debug(`Could not parse MIDI port: ${portName}`);
        return null;
      }

      const deviceId = this.generateDeviceId(deviceInfo.manufacturer, deviceInfo.model, portType);
      
      const device: AudioDevice = {
        id: deviceId,
        name: deviceInfo.name,
        manufacturer: deviceInfo.manufacturer,
        model: deviceInfo.model,
        type: this.determineMidiDeviceType(deviceInfo.name),
        connectionType: ConnectionType.MIDI,
        isConnected: true,
        lastSeen: new Date(),
        metadata: {
          portIndex,
          portType,
          originalPortName: portName
        }
      };

      return device;

    } catch (error) {
      this.logger.error(`Failed to create MIDI device from port ${portName}`, error);
      return null;
    }
  }

  private parseMidiPortName(portName: string): { name: string; manufacturer: string; model: string } | null {
    // Common MIDI port name patterns:
    // "MIDIFACE 2x2 Thru A"
    // "Arturia MiniLab mkII"
    // "Native Instruments Komplete Kontrol A25"
    // "System MIDI Out Port"

    // Skip system ports
    if (portName.toLowerCase().includes('system') || 
        portName.toLowerCase().includes('through') ||
        portName.toLowerCase().includes('thru')) {
      return null;
    }

    // Try to extract manufacturer and model
    const manufacturers = [
      'Arturia', 'Native Instruments', 'Novation', 'Akai', 'Roland', 'Korg', 
      'Yamaha', 'M-Audio', 'Behringer', 'Ableton', 'MOTU', 'RME', 'Focusrite',
      'PreSonus', 'Steinberg', 'TC Electronic', 'Boss', 'Elektron', 'Sequential'
    ];

    let manufacturer = 'Unknown';
    let model = portName;

    // Find manufacturer in port name
    for (const mfg of manufacturers) {
      if (portName.toLowerCase().includes(mfg.toLowerCase())) {
        manufacturer = mfg;
        // Extract model by removing manufacturer name
        model = portName.replace(new RegExp(mfg, 'gi'), '').trim();
        break;
      }
    }

    // Clean up model name
    model = model.replace(/^[-\s]+|[-\s]+$/g, ''); // Remove leading/trailing spaces and dashes
    if (!model) {
      model = portName;
    }

    return {
      name: portName,
      manufacturer,
      model
    };
  }

  private determineMidiDeviceType(deviceName: string): DeviceType {
    const name = deviceName.toLowerCase();
    
    // Common device type patterns
    if (name.includes('controller') || name.includes('keyboard') || 
        name.includes('pad') || name.includes('launchpad')) {
      return DeviceType.MIDI_CONTROLLER;
    }
    
    if (name.includes('interface') || name.includes('midiface') ||
        name.includes('midisport') || name.includes('usb midi')) {
      return DeviceType.MIDI_INTERFACE;
    }

    // Default to controller for most MIDI devices
    return DeviceType.MIDI_CONTROLLER;
  }

  private generateDeviceId(manufacturer: string, model: string, portType: string): string {
    // Create a consistent ID that will be the same for input/output ports of the same device
    const baseId = `midi-${manufacturer.toLowerCase().replace(/\s+/g, '-')}-${model.toLowerCase().replace(/\s+/g, '-')}`;
    return baseId;
  }

  private mergeInputOutputDevices(devices: AudioDevice[]): AudioDevice[] {
    const deviceMap = new Map<string, AudioDevice>();

    for (const device of devices) {
      const baseId = device.id;
      
      if (deviceMap.has(baseId)) {
        // Merge port information
        const existing = deviceMap.get(baseId)!;
        existing.metadata = existing.metadata || {};
        existing.metadata.ports = existing.metadata.ports || [];
        
        const portInfo = {
          index: device.metadata?.portIndex,
          type: device.metadata?.portType,
          name: device.metadata?.originalPortName
        };
        
        existing.metadata.ports.push(portInfo);
      } else {
        // First time seeing this device
        device.metadata = device.metadata || {};
        device.metadata.ports = [{
          index: device.metadata.portIndex,
          type: device.metadata.portType,
          name: device.metadata.originalPortName
        }];
        
        deviceMap.set(baseId, device);
      }
    }

    return Array.from(deviceMap.values());
  }

  public async getMidiPorts(deviceId: string): Promise<MidiPort[]> {
    const device = this.knownDevices.get(deviceId);
    if (!device || !device.metadata?.ports) {
      return [];
    }

    const ports: MidiPort[] = [];
    
    for (const portInfo of device.metadata.ports) {
      ports.push({
        id: `${deviceId}-${portInfo.type}-${portInfo.index}`,
        name: portInfo.name,
        type: portInfo.type,
        isOpen: false // Would need actual port state checking
      });
    }

    return ports;
  }

  public stop(): void {
    try {
      if (this.midiInput && this.midiInput.isPortOpen()) {
        this.midiInput.closePort();
      }
      if (this.midiOutput && this.midiOutput.isPortOpen()) {
        this.midiOutput.closePort();
      }
      this.logger.debug('MIDI scanner stopped');
    } catch (error) {
      this.logger.error('Error stopping MIDI scanner', error);
    }
  }
}