import { afterEach, describe, expect, it } from 'vitest';
import { ConfigurationRegistryError, MathematicalModelError } from '../errors.js';
import { MATHEMATICAL_MODEL_VERSION } from '../types.js';
import { MathematicalModelConfigurationRegistry } from './mathematical-model-configuration.registry.js';

afterEach(() => {
  MathematicalModelConfigurationRegistry.resetForTests();
});

describe('MathematicalModelConfigurationRegistry', () => {
  it('singleton identity: getInstance() возвращает один и тот же объект', () => {
    const first = MathematicalModelConfigurationRegistry.getInstance();
    const second = MathematicalModelConfigurationRegistry.getInstance();
    expect(first).toBe(second);
  });

  it('прямое создание через конструктор запрещено в рантайме', () => {
    try {
      // @ts-expect-error — токен недоступен снаружи по замыслу
      new MathematicalModelConfigurationRegistry(Symbol('forged'));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationRegistryError);
    }
  });

  it('resetForTests создаёт новый экземпляр (только для тестов)', () => {
    const first = MathematicalModelConfigurationRegistry.getInstance();
    MathematicalModelConfigurationRegistry.resetForTests();
    const second = MathematicalModelConfigurationRegistry.getInstance();
    expect(first).not.toBe(second);
    expect(second.getCurrentVersion().version).toBe(MATHEMATICAL_MODEL_VERSION);
  });

  it('по умолчанию зарегистрирована текущая версия модели', () => {
    const registry = MathematicalModelConfigurationRegistry.getInstance();
    expect(registry.listVersions()).toContain(MATHEMATICAL_MODEL_VERSION);
    expect(registry.getCurrentVersion().pricingStrategy).toBe('promotional');
  });

  it('зарегистрированные версии иммутабельны (глубокая заморозка)', () => {
    const registry = MathematicalModelConfigurationRegistry.getInstance();
    const descriptor = registry.getCurrentVersion();
    expect(Object.isFrozen(descriptor)).toBe(true);
    expect(Object.isFrozen(descriptor.coefficients)).toBe(true);
    expect(Object.isFrozen(descriptor.estimationStrategies)).toBe(true);
    expect(() => {
      (descriptor as { description: string }).description = 'hack';
    }).toThrow();
  });

  it('переданный дескриптор копируется: мутация исходника не влияет на реестр', () => {
    const registry = MathematicalModelConfigurationRegistry.getInstance();
    const coefficients: Record<string, number> = { k: 1 };
    registry.registerVersion({
      version: '2.0.0',
      description: 'Следующая версия',
      pricingStrategy: 'standard',
      estimationStrategies: { PICKUP: 'pickup-estimation' },
      coefficients,
    });
    coefficients['k'] = 999;
    expect(registry.getVersion('2.0.0').coefficients['k']).toBe(1);
  });

  it('повторная регистрация версии → VERSION_ALREADY_REGISTERED', () => {
    const registry = MathematicalModelConfigurationRegistry.getInstance();
    try {
      registry.registerVersion(registry.getCurrentVersion());
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('VERSION_ALREADY_REGISTERED');
    }
  });

  it('неизвестная версия → VERSION_NOT_FOUND', () => {
    const registry = MathematicalModelConfigurationRegistry.getInstance();
    try {
      registry.getVersion('0.0.0');
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('VERSION_NOT_FOUND');
    }
  });

  it('setCurrentVersion переключает только на зарегистрированную версию', () => {
    const registry = MathematicalModelConfigurationRegistry.getInstance();
    registry.registerVersion({
      version: '2.0.0',
      description: 'Следующая версия',
      pricingStrategy: 'standard',
      estimationStrategies: { PICKUP: 'pickup-estimation' },
      coefficients: {},
    });
    registry.setCurrentVersion('2.0.0');
    expect(registry.getCurrentVersion().version).toBe('2.0.0');
    try {
      registry.setCurrentVersion('9.9.9');
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('VERSION_NOT_FOUND');
    }
  });
});
