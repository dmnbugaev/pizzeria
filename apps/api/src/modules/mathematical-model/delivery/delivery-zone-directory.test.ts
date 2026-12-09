import { describe, expect, it } from 'vitest';
import { DeliveryZoneError, MathematicalModelError } from '../errors.js';
import { LocalDeliveryZoneDirectory, type DeliveryZone } from './delivery-zone-directory.js';

const zones: DeliveryZone[] = [
  { zoneId: 'center', name: 'Центр', minDistanceKm: 0, maxDistanceKm: 3, active: true },
  { zoneId: 'city', name: 'Город', minDistanceKm: 3, maxDistanceKm: 10, active: true },
  { zoneId: 'suburb', name: 'Пригород', minDistanceKm: 10, maxDistanceKm: 25, active: false },
];

describe('LocalDeliveryZoneDirectory', () => {
  const directory = new LocalDeliveryZoneDirectory(zones);

  it('находит зону по расстоянию (полуинтервал [min, max))', () => {
    expect(directory.findZone(0).zoneId).toBe('center');
    expect(directory.findZone(2.999).zoneId).toBe('center');
    expect(directory.findZone(3).zoneId).toBe('city');
    expect(directory.findZone(9.999).zoneId).toBe('city');
  });

  it('нулевое расстояние — ближайшая зона', () => {
    expect(directory.findZone(0).name).toBe('Центр');
  });

  it('расстояние вне всех зон → ZONE_NOT_FOUND с русским сообщением', () => {
    try {
      directory.findZone(100);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DeliveryZoneError);
      expect((error as MathematicalModelError).code).toBe('ZONE_NOT_FOUND');
      expect((error as Error).message).toContain('вне зон доставки');
    }
  });

  it('граница 10 км попадает только в неактивную зону → ZONE_INACTIVE', () => {
    try {
      directory.findZone(10);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('ZONE_INACTIVE');
      expect((error as Error).message).toContain('Пригород');
    }
  });

  it.each([-0.1, Number.NaN, Number.POSITIVE_INFINITY])(
    'некорректное расстояние %s → ZONE_DISTANCE_INVALID',
    (distanceKm) => {
      try {
        directory.findZone(distanceKm);
        expect.unreachable();
      } catch (error) {
        expect((error as MathematicalModelError).code).toBe('ZONE_DISTANCE_INVALID');
      }
    },
  );

  it('пустой справочник: любое расстояние → ZONE_NOT_FOUND', () => {
    const empty = new LocalDeliveryZoneDirectory([]);
    try {
      empty.findZone(0);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('ZONE_NOT_FOUND');
    }
  });

  it('дубликаты zoneId → ZONE_DUPLICATE', () => {
    try {
      new LocalDeliveryZoneDirectory([zones[0]!, { ...zones[0]!, name: 'Копия' }]);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('ZONE_DUPLICATE');
    }
  });

  it('некорректные границы зоны → ZONE_DISTANCE_INVALID', () => {
    try {
      new LocalDeliveryZoneDirectory([
        { zoneId: 'bad', name: 'Битая', minDistanceKm: 5, maxDistanceKm: 5, active: true },
      ]);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('ZONE_DISTANCE_INVALID');
    }
  });

  it('список зон иммутабелен', () => {
    const listed = directory.listZones();
    expect(Object.isFrozen(listed)).toBe(true);
    expect(listed).toHaveLength(3);
  });

  it('validateDeliverable возвращает активную зону', () => {
    expect(directory.validateDeliverable(1).zoneId).toBe('center');
  });
});
