import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { AI_PROVIDERS, type AiProvider, type AiStatus } from '../shared/types.js';

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  aiProvider: AiProvider;
  ollamaBaseUrl: string;
  ollamaModel: string;
  geminiApiKey: string;
  geminiModel: string;
  defaultNtfyUrl: string;
  defaultDiscordUrl: string;
}

let envLoaded = false;

function loadDotEnvLocal(): void {
  if (envLoaded) return;
  envLoaded = true;
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, quiet: true });
  }
}

function parseAiProvider(raw: string | undefined): AiProvider {
  const normalized = (raw ?? 'OFF').trim().toUpperCase();
  return (AI_PROVIDERS as readonly string[]).includes(normalized)
    ? (normalized as AiProvider)
    : 'OFF';
}

function parsePort(raw: string | undefined): number {
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  return 3001;
}

export function loadConfig(): AppConfig {
  loadDotEnvLocal();
  const dataDir = path.resolve(process.cwd(), 'data');
  const rawDbPath = process.env.DB_PATH?.trim();
  const dbPath = rawDbPath
    ? path.resolve(process.cwd(), rawDbPath)
    : path.join(dataDir, 'dropscout.db');

  return {
    port: parsePort(process.env.PORT),
    host: (process.env.HOST ?? '127.0.0.1').trim() || '127.0.0.1',
    dataDir: path.dirname(dbPath),
    dbPath,
    aiProvider: parseAiProvider(process.env.AI_PROVIDER),
    ollamaBaseUrl: (process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434').trim(),
    ollamaModel: (process.env.OLLAMA_MODEL ?? 'llama3.2').trim(),
    geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-2.5-flash').trim(),
    defaultNtfyUrl: (process.env.NTFY_TOPIC_URL ?? '').trim(),
    defaultDiscordUrl: (process.env.DISCORD_WEBHOOK_URL ?? '').trim(),
  };
}

export function getPublicAiStatus(config: AppConfig = loadConfig()): AiStatus {
  if (config.aiProvider === 'OLLAMA') {
    return {
      provider: 'OLLAMA',
      configured: Boolean(config.ollamaBaseUrl),
      model: config.ollamaModel,
    };
  }
  if (config.aiProvider === 'GEMINI') {
    return {
      provider: 'GEMINI',
      configured: config.geminiApiKey.length > 0,
      model: config.geminiModel,
    };
  }
  return {
    provider: 'OFF',
    configured: false,
    model: null,
  };
}
