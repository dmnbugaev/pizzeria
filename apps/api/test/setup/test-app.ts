import './test-env.js';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import request from 'supertest';
// ВАЖНО: импорты из скомпилированного dist, а не из src.
// esbuild-трансформер Vitest не эмитит design:paramtypes (decorator metadata),
// поэтому Nest DI не может разрешить зависимости контроллеров из src-исходников.
// dist собирается tsc с emitDecoratorMetadata: true — перед прогоном нужен
// актуальный `npx nest build` (см. отчёт интеграционных тестов).
import { AppModule } from '../../dist/app.module.js';
import { ApiExceptionFilter } from '../../dist/common/api-exception.filter.js';
import { ZodValidationPipe } from '../../dist/common/zod-validation.pipe.js';
import { PrismaService } from '../../dist/infrastructure/prisma/prisma.service.js';

/**
 * Создаёт Nest-приложение поверх реального AppModule с HTTP-слоем,
 * повторяющим bootstrap из main.ts (prefix, cookie-parser, глобальные pipe/filter).
 *
 * Отличие от production bootstrap: ThrottlerGuard заменён no-op,
 * иначе лимит 120 req/мин на IP делает прогон нестабильным
 * (supertest шлёт все запросы с одного адреса).
 */
export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideGuard(ThrottlerGuard)
    .useValue({ canActivate: () => true })
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  return app;
}

export function prismaOf(app: INestApplication): PrismaService {
  return app.get(PrismaService) as PrismaService;
}

/** Обёртка над supertest (независимые запросы с явными заголовками). */
export function api(app: INestApplication): request.SuperTest<request.Test> {
  return request(app.getHttpServer()) as unknown as request.SuperTest<request.Test>;
}
