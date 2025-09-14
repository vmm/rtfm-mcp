import * as winston from 'winston';
import * as fs from 'fs';
import * as path from 'path';
import { Config } from '../types/index.js';

let logger: winston.Logger;

export function initializeLogger(config: Config): winston.Logger {
  const logFormat = winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  );

  const transports: winston.transport[] = [];

  // In production mode, disable all console logging to prevent stdout contamination
  const isProduction = process.env.NODE_ENV === 'production';
  
  if (!isProduction) {
    // Only add console transport in non-production
    transports.push(new winston.transports.Console({
      stderrLevels: ['error', 'warn', 'info', 'verbose', 'debug', 'silly'],
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    }));
  }

  // Try to add file transport, but don't fail if it doesn't work
  try {
    const logFile = path.resolve(config.logging.file);
    const logDir = path.dirname(logFile);
    
    // Try to create directory
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true });
    }
    
    // Try to add file transport
    transports.push(new winston.transports.File({
      filename: logFile,
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }));
    
    // Only log file info in non-production mode
    if (!isProduction) {
      console.error(`File logging enabled: ${logFile}`);
    }
  } catch (error) {
    // Silently continue - no console output in production
    if (!isProduction) {
      console.error('Using console-only logging (file logging unavailable)');
    }
  }

  // In production with no transports, create a silent logger
  if (transports.length === 0) {
    logger = winston.createLogger({
      level: 'silent',
      transports: []
    });
  } else {
    logger = winston.createLogger({
      level: isProduction ? 'error' : (config.logging.level || 'info'),
      format: logFormat,
      transports
    });
  }

  return logger;
}

export function getLogger(): winston.Logger {
  if (!logger) {
    // Fallback logger if not initialized
    const isProduction = process.env.NODE_ENV === 'production';
    
    if (isProduction) {
      // Silent logger in production
      logger = winston.createLogger({
        level: 'silent',
        transports: []
      });
    } else {
      // Console logger in development
      logger = winston.createLogger({
        level: 'info',
        format: winston.format.simple(),
        transports: [new winston.transports.Console({
          stderrLevels: ['error', 'warn', 'info', 'verbose', 'debug', 'silly']
        })]
      });
    }
  }
  return logger;
}

export { logger };