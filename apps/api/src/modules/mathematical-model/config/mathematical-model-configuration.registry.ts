import { ConfigurationRegistryError } from '../errors.js';
import { MATHEMATICAL_MODEL_VERSION } from '../types.js';

/** Неизменяемое описание версии математической модели. */
export interface ModelVersionDescriptor {
  readonly version: string;
  readonly description: string;
  readonly pricingStrategy: string;
  readonly estimationStrategies: Readonly<Record<string, string>>;
  readonly coefficients: Readonly<Record<string, number>>;
}

const REGISTRY_TOKEN: unique symbol = Symbol('MathematicalModelConfigurationRegistry');

function freezeDescriptor(descriptor: ModelVersionDescriptor): ModelVersionDescriptor {
  return Object.freeze({
    ...descriptor,
    estimationStrategies: Object.freeze({ ...descriptor.estimationStrategies }),
    coefficients: Object.freeze({ ...descriptor.coefficients }),
  });
}

/**
 * Управляемый Singleton реестра конфигураций математической модели.
 * - Экземпляр создаётся только через getInstance(); конструктор защищён
 *   приватным токеном (контроль и на этапе компиляции, и в рантайме).
 * - Зарегистрированные версии глубоко замораживаются (immutable).
 * - resetForTests() предназначен ТОЛЬКО для изоляции модульных тестов.
 */
export class MathematicalModelConfigurationRegistry {
  private static instance: MathematicalModelConfigurationRegistry | null = null;

  private readonly versions = new Map<string, ModelVersionDescriptor>();
  private currentVersion: string;

  constructor(token: typeof REGISTRY_TOKEN) {
    if (token !== REGISTRY_TOKEN) {
      throw new ConfigurationRegistryError(
        'VERSION_NOT_FOUND',
        'Реестр конфигурации создаётся только через MathematicalModelConfigurationRegistry.getInstance()',
      );
    }
    const defaults = freezeDescriptor({
      version: MATHEMATICAL_MODEL_VERSION,
      description: 'Базовая версия математической модели Anime Pizza',
      pricingStrategy: 'promotional',
      estimationStrategies: { PICKUP: 'pickup-estimation', DELIVERY: 'delivery-estimation' },
      coefficients: {
        minItemQuantity: 1,
        maxItemQuantity: 20,
        forecastMinRecords: 1,
        confirmMinutes: 3,
        queueItemMinutes: 1,
        prepMinutes: 7,
        bakeMinutes: 12,
        qualityMinutes: 3,
        packMinutes: 4,
        courierSpeedKmh: 25,
        courierWaitMinutes: 5,
        handoffMinutes: 2,
        customerHandoffMinutes: 3,
      },
    });
    this.versions.set(defaults.version, defaults);
    this.currentVersion = defaults.version;
  }

  static getInstance(): MathematicalModelConfigurationRegistry {
    if (MathematicalModelConfigurationRegistry.instance === null) {
      MathematicalModelConfigurationRegistry.instance =
        new MathematicalModelConfigurationRegistry(REGISTRY_TOKEN);
    }
    return MathematicalModelConfigurationRegistry.instance;
  }

  /**
   * Сбрасывает singleton. ТОЛЬКО для тестов: вызов вне тестового
   * окружения разрушает гарантию единственности конфигурации процесса.
   */
  static resetForTests(): void {
    MathematicalModelConfigurationRegistry.instance = null;
  }

  /** Регистрирует новую версию модели; дубликаты версий запрещены. */
  registerVersion(descriptor: ModelVersionDescriptor): void {
    if (this.versions.has(descriptor.version)) {
      throw new ConfigurationRegistryError(
        'VERSION_ALREADY_REGISTERED',
        `Версия модели «${descriptor.version}» уже зарегистрирована`,
      );
    }
    this.versions.set(descriptor.version, freezeDescriptor(descriptor));
  }

  getVersion(version: string): ModelVersionDescriptor {
    const descriptor = this.versions.get(version);
    if (!descriptor) {
      throw new ConfigurationRegistryError(
        'VERSION_NOT_FOUND',
        `Версия математической модели «${version}» не найдена`,
      );
    }
    return descriptor;
  }

  getCurrentVersion(): ModelVersionDescriptor {
    return this.getVersion(this.currentVersion);
  }

  setCurrentVersion(version: string): void {
    this.getVersion(version);
    this.currentVersion = version;
  }

  listVersions(): readonly string[] {
    return [...this.versions.keys()];
  }
}
