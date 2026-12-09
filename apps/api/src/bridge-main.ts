import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClinovaBridgeController, ClinovaBridgeService } from './clinova-bridge';

@Module({ controllers: [ClinovaBridgeController], providers: [ClinovaBridgeService] })
export class BridgeModule {}

async function bootstrap() {
  if (process.env.CLINOVA_BRIDGE_ENABLED !== 'true') throw new Error('CLINOVA_BRIDGE_ENABLED must be true');
  const origins = (process.env.BRIDGE_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origins.length || origins.some(origin => {
    try {
      const url = new URL(origin);
      const local = ['localhost', '127.0.0.1'].includes(url.hostname);
      return url.origin !== origin || !(url.protocol === 'https:' || (local && url.protocol === 'http:'));
    } catch { return true; }
  })) throw new Error('BRIDGE_ALLOWED_ORIGINS requires explicit web origins');

  const app = await NestFactory.create(BridgeModule, { cors: {
    origin: origins, methods: ['GET', 'POST'], allowedHeaders: ['Authorization', 'Content-Type'], credentials: false,
  } });
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use((_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  await app.listen(Number(process.env.PORT || 3002), process.env.BRIDGE_HOST || '127.0.0.1');
}

if (require.main === module) void bootstrap();
