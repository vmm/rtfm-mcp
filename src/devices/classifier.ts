import { getLogger } from '../utils/logger.js';
import { AudioDevice, DeviceType } from '../types/index.js';

export class DeviceClassifier {
  private logger = getLogger();

  public async classify(device: AudioDevice): Promise<AudioDevice> {
    try {
      // If device already has a type, validate it
      if (device.type && device.type !== DeviceType.UNKNOWN) {
        const validatedType = this.validateDeviceType(device);
        if (validatedType !== device.type) {
          this.logger.debug(`Device type corrected from ${device.type} to ${validatedType} for ${device.name}`);
          device.type = validatedType;
        }
        return device;
      }

      // Classify based on available information
      device.type = this.classifyDevice(device);
      this.logger.debug(`Classified device ${device.name} as ${device.type}`);
      
      return device;

    } catch (error) {
      this.logger.error(`Failed to classify device ${device.name}`, error);
      device.type = DeviceType.UNKNOWN;
      return device;
    }
  }

  private validateDeviceType(device: AudioDevice): DeviceType {
    // Re-classify to ensure accuracy
    return this.classifyDevice(device);
  }

  private classifyDevice(device: AudioDevice): DeviceType {
    const name = device.name.toLowerCase();
    const manufacturer = device.manufacturer.toLowerCase();
    const model = device.model.toLowerCase();
    
    // Combine all text for analysis
    const deviceText = `${name} ${manufacturer} ${model}`.toLowerCase();

    // MIDI Controllers
    if (this.isMidiController(deviceText, device)) {
      return DeviceType.MIDI_CONTROLLER;
    }

    // MIDI Interfaces
    if (this.isMidiInterface(deviceText, device)) {
      return DeviceType.MIDI_INTERFACE;
    }

    // Audio Interfaces
    if (this.isAudioInterface(deviceText, device)) {
      return DeviceType.AUDIO_INTERFACE;
    }

    // USB Mixers
    if (this.isUSBMixer(deviceText, device)) {
      return DeviceType.USB_MIXER;
    }

    // Webcams
    if (this.isWebcam(deviceText, device)) {
      return DeviceType.WEBCAM;
    }

    // Microphones
    if (this.isMicrophone(deviceText, device)) {
      return DeviceType.MICROPHONE;
    }

    // Headphones
    if (this.isHeadphones(deviceText, device)) {
      return DeviceType.HEADPHONES;
    }

    // Speakers
    if (this.isSpeakers(deviceText, device)) {
      return DeviceType.SPEAKERS;
    }

    // Default classification
    return this.getDefaultClassification(device);
  }

  private isMidiController(text: string, device: AudioDevice): boolean {
    const controllerKeywords = [
      'controller', 'keyboard', 'piano', 'keys', 'pad', 'launchpad',
      'control', 'minilab', 'keylab', 'mikro', 'maschine', 'push',
      'kontrol', 'oxygen', 'axiom', 'code', 'impulse', 'launch',
      'beatstep', 'drumpad', 'mpd', 'lpd', 'apc', 'novation'
    ];

    const midiControllerBrands = [
      'arturia', 'native instruments', 'novation', 'akai', 'ableton',
      'm-audio', 'nektar', 'korg', 'roland', 'yamaha'
    ];

    // Check for controller-specific keywords
    for (const keyword of controllerKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Check manufacturer + common controller patterns
    for (const brand of midiControllerBrands) {
      if (text.includes(brand)) {
        // If it's from a controller brand and doesn't explicitly say interface/mixer
        if (!text.includes('interface') && !text.includes('mixer') && !text.includes('audio')) {
          return true;
        }
      }
    }

    return false;
  }

  private isMidiInterface(text: string, device: AudioDevice): boolean {
    const interfaceKeywords = [
      'midi interface', 'midiface', 'midisport', 'usb midi', 'midi usb',
      'midi hub', 'midi thru', 'midi merger', 'midi splitter'
    ];

    for (const keyword of interfaceKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Some devices are clearly MIDI interfaces based on model numbers
    const interfacePatterns = [
      /midi.*sport/i,
      /midi.*face/i,
      /uno.*midi/i,
      /\d+x\d+.*midi/i // Pattern like "2x2 MIDI"
    ];

    for (const pattern of interfacePatterns) {
      if (pattern.test(text)) {
        return true;
      }
    }

    return false;
  }

  private isAudioInterface(text: string, device: AudioDevice): boolean {
    const interfaceKeywords = [
      'audio interface', 'usb interface', 'recording interface',
      'soundcard', 'sound card', 'audio device', 'preamp',
      'audiophile', 'studio', 'recording', 'podcast', 'broadcast'
    ];

    for (const keyword of interfaceKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Audio interface manufacturers and their patterns
    const audioInterfaceBrands = [
      'focusrite', 'presonus', 'steinberg', 'rme', 'motu', 'apogee',
      'universal audio', 'zoom', 'tascam', 'behringer', 'mackie'
    ];

    for (const brand of audioInterfaceBrands) {
      if (text.includes(brand)) {
        // If from audio interface brand and mentions audio/interface/studio
        if (text.includes('audio') || text.includes('interface') || 
            text.includes('studio') || text.includes('usb')) {
          return true;
        }
      }
    }

    // Model number patterns common in audio interfaces
    const audioInterfacePatterns = [
      /scarlett/i,
      /audiobox/i,
      /ur\d+/i, // Steinberg UR series
      /babyface/i,
      /fireface/i,
      /clarett/i
    ];

    for (const pattern of audioInterfacePatterns) {
      if (pattern.test(text)) {
        return true;
      }
    }

    return false;
  }

  private isUSBMixer(text: string, device: AudioDevice): boolean {
    const mixerKeywords = [
      'mixer', 'mixing', 'console', 'mix', 'xenyx', 'qu-', 'x32',
      'mg', 'analog mixer', 'digital mixer', 'usb mixer'
    ];

    for (const keyword of mixerKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Check for mixer model patterns
    const mixerPatterns = [
      /xenyx/i,
      /qu-\d+/i,
      /x32/i,
      /mg\d+/i,
      /\d+.*channel.*mixer/i
    ];

    for (const pattern of mixerPatterns) {
      if (pattern.test(text)) {
        return true;
      }
    }

    return false;
  }

  private isWebcam(text: string, device: AudioDevice): boolean {
    const webcamKeywords = [
      'webcam', 'camera', 'video', 'cam', 'streaming', 'capture',
      'brio', 'logitech', 'facetime', 'obs'
    ];

    // Check USB device class if available
    if (device.metadata?.deviceClass === 0x0E) { // USB Video Class
      return true;
    }

    for (const keyword of webcamKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    return false;
  }

  private isMicrophone(text: string, device: AudioDevice): boolean {
    const micKeywords = [
      'microphone', 'mic', 'podcast', 'vocal', 'condenser',
      'dynamic', 'ribbon', 'usb mic', 'studio mic', 'broadcast',
      'yeti', 'snowball', 'podcaster', 'procaster'
    ];

    for (const keyword of micKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Popular USB microphone models
    const micPatterns = [
      /yeti/i,
      /snowball/i,
      /podcaster/i,
      /procaster/i,
      /at\d+usb/i, // Audio-Technica USB mics
      /sm\d+.*usb/i // Shure USB mics
    ];

    for (const pattern of micPatterns) {
      if (pattern.test(text)) {
        return true;
      }
    }

    return false;
  }

  private isHeadphones(text: string, device: AudioDevice): boolean {
    const headphoneKeywords = [
      'headphone', 'headphones', 'headset', 'earphone', 'earphones',
      'earbud', 'earbuds', 'gaming headset', 'studio headphones',
      'monitoring', 'dt 770', 'dt 880', 'dt 990', 'hd 600', 'hd 650'
    ];

    for (const keyword of headphoneKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Popular headphone models
    const headphonePatterns = [
      /dt\s*\d+/i, // Beyerdynamic
      /hd\s*\d+/i, // Sennheiser
      /ath-/i, // Audio-Technica
      /k\d+/i, // AKG (when combined with audio brands)
    ];

    for (const pattern of headphonePatterns) {
      if (pattern.test(text) && 
          (text.includes('sennheiser') || text.includes('beyerdynamic') || 
           text.includes('audio-technica') || text.includes('akg'))) {
        return true;
      }
    }

    return false;
  }

  private isSpeakers(text: string, device: AudioDevice): boolean {
    const speakerKeywords = [
      'speaker', 'speakers', 'monitor', 'monitors', 'studio monitor',
      'active speaker', 'powered speaker', 'bookshelf', 'woofer',
      'tweeter', 'nearfield', 'hs5', 'hs7', 'hs8', 'krk', 'rokit'
    ];

    for (const keyword of speakerKeywords) {
      if (text.includes(keyword)) {
        return true;
      }
    }

    // Popular studio monitor models
    const speakerPatterns = [
      /hs\d+/i, // Yamaha HS series
      /rokit/i, // KRK Rokit
      /lsr\d+/i, // JBL LSR series
      /alpha/i, // Focal Alpha series
    ];

    for (const pattern of speakerPatterns) {
      if (pattern.test(text)) {
        return true;
      }
    }

    return false;
  }

  private getDefaultClassification(device: AudioDevice): DeviceType {
    // Use USB device class as fallback
    if (device.metadata?.deviceClass === 0x01) { // USB Audio Class
      return DeviceType.AUDIO_INTERFACE;
    }

    if (device.metadata?.deviceClass === 0x0E) { // USB Video Class
      return DeviceType.WEBCAM;
    }

    // Use connection type as hint
    switch (device.connectionType) {
      case 'midi':
        return DeviceType.MIDI_CONTROLLER;
      case 'usb':
        return DeviceType.AUDIO_INTERFACE;
      default:
        return DeviceType.UNKNOWN;
    }
  }
}