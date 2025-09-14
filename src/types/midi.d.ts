// Type declarations for the 'midi' package
declare module 'midi' {
  export class Input {
    constructor();
    getPortCount(): number;
    getPortName(port: number): string;
    openPort(port: number): void;
    closePort(): void;
    isPortOpen(): boolean;
    on(event: 'message', callback: (deltaTime: number, message: number[]) => void): void;
    ignoreTypes(sysex: boolean, timing: boolean, activeSensing: boolean): void;
  }

  export class Output {
    constructor();
    getPortCount(): number;
    getPortName(port: number): string;
    openPort(port: number): void;
    closePort(): void;
    isPortOpen(): boolean;
    sendMessage(message: number[]): void;
  }
}