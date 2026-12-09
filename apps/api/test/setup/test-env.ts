/**
 * Окружение для интеграционных тестов.
 * Импортируется ПЕРВЫМ в каждом тестовом файле — до создания Nest-приложения,
 * потому что ConfigModule валидирует process.env при инициализации модуля.
 */

const TEST_DATABASE_URL =
  'postgresql://anime_pizza:anime_pizza@localhost:55432/anime_pizza_test?schema=public';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? TEST_DATABASE_URL;
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ?? 'integration-test-access-secret-0123456789abcdef-0123456789abcdef';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ?? 'integration-test-refresh-secret-fedcba9876543210-fedcba9876543210';
process.env.WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
process.env.TELEGRAM_MODE = process.env.TELEGRAM_MODE ?? 'DEMO';

// Защита от случайного запуска против демонстрационной базы.
if (!process.env.DATABASE_URL.includes('anime_pizza_test')) {
  throw new Error(
    `Integration tests must run against anime_pizza_test, got DATABASE_URL=${process.env.DATABASE_URL}`,
  );
}
