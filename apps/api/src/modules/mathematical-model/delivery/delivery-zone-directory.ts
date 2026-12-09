import { DeliveryZoneError } from '../errors.js';

/**
 * Зона доставки: полуинтервал [minDistanceKm, maxDistanceKm).
 * Последняя зона может иметь maxDistanceKm = Number.POSITIVE_INFINITY.
 */
export interface DeliveryZone {
  readonly zoneId: string;
  readonly name: string;
  readonly minDistanceKm: number;
  readonly maxDistanceKm: number;
  readonly active: boolean;
}

/**
 * Локальный справочник зон доставки (in-memory, без БД).
 * Проверяет, что расстояние попадает в активную зону.
 */
export class LocalDeliveryZoneDirectory {
  private readonly zones: readonly DeliveryZone[];

  constructor(zones: readonly DeliveryZone[]) {
    const seen = new Set<string>();
    for (const zone of zones) {
      if (seen.has(zone.zoneId)) {
        throw new DeliveryZoneError(
          'ZONE_DUPLICATE',
          `Дублирующийся идентификатор зоны доставки: «${zone.zoneId}»`,
        );
      }
      seen.add(zone.zoneId);
      if (
        !Number.isFinite(zone.minDistanceKm) ||
        zone.minDistanceKm < 0 ||
        !(zone.maxDistanceKm > zone.minDistanceKm)
      ) {
        throw new DeliveryZoneError(
          'ZONE_DISTANCE_INVALID',
          `Некорректные границы зоны «${zone.zoneId}»`,
        );
      }
    }
    this.zones = Object.freeze([...zones]);
  }

  /** Находит активную зону, покрывающую расстояние, или бросает доменную ошибку. */
  findZone(distanceKm: number): DeliveryZone {
    if (!Number.isFinite(distanceKm) || distanceKm < 0) {
      throw new DeliveryZoneError(
        'ZONE_DISTANCE_INVALID',
        'Расстояние доставки должно быть неотрицательным конечным числом километров',
      );
    }
    const covering = this.zones.filter(
      (zone) => distanceKm >= zone.minDistanceKm && distanceKm < zone.maxDistanceKm,
    );
    if (covering.length === 0) {
      throw new DeliveryZoneError(
        'ZONE_NOT_FOUND',
        `Адрес находится вне зон доставки (расстояние ${distanceKm} км)`,
      );
    }
    const active = covering.find((zone) => zone.active);
    if (!active) {
      const first = covering[0];
      throw new DeliveryZoneError(
        'ZONE_INACTIVE',
        `Зона доставки «${first ? first.name : 'неизвестно'}» временно недоступна`,
      );
    }
    return active;
  }

  /** Проверяет возможность доставки, возвращает зону. */
  validateDeliverable(distanceKm: number): DeliveryZone {
    return this.findZone(distanceKm);
  }

  listZones(): readonly DeliveryZone[] {
    return this.zones;
  }
}
