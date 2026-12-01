import {
  actualPricesQuery, assignedTreatmentIdsQuery, availableTreatmentsQuery, buildAvailableTreatments, buildPackageStats, buildPackages, deletePackageQuery, discountPercent,
  insertPackageItemQuery, insertPackageQuery, lockPackageQuery, PACKAGE_DESCRIPTION_MAX, PACKAGE_NAME_MAX, PACKAGE_PRICE_MAX, PACKAGE_TREATMENT_LIMIT, packageItemsQuery, packageOwnerQuery,
  packagesQuery, packageStatsQuery, parseCreateBody, parsePatchBody, parseTreatmentIds, priceMap, priceProblem, setPackageActiveQuery, totalOf, updatePackageQuery,
} from './hospitals.packages.logic';

const marks = (sql: string): number => (sql.match(/\?/g) ?? []).length;

describe('hospital packages: pure rules', () => {
  describe('parseTreatmentIds', () => {
    it('keeps distinct positive integers in the order sent', () => {
      expect(parseTreatmentIds([5, 3, 5, 9, 3])).toEqual([5, 3, 9]);
    });
    it('rejects none, too many, and anything that is not a positive integer', () => {
      expect(parseTreatmentIds([])).toBeNull();
      expect(parseTreatmentIds('1')).toBeNull();
      expect(parseTreatmentIds(Array.from({ length: PACKAGE_TREATMENT_LIMIT + 1 }, (_, i) => i + 1))).toBeNull();
      expect(parseTreatmentIds(Array.from({ length: PACKAGE_TREATMENT_LIMIT }, (_, i) => i + 1))).toHaveLength(PACKAGE_TREATMENT_LIMIT);
      for (const bad of [0, -1, 1.5, '3', null, NaN, 2_147_483_648]) expect(parseTreatmentIds([1, bad])).toBeNull();
    });
  });

  describe('parseCreateBody', () => {
    const ok = { name: '  윤곽 리프팅  ', description: ' 설명 ', price: 110, treatmentIds: [1, 2, 2] };
    it('trims the text and drops duplicate treatments', () => {
      expect(parseCreateBody(ok)).toEqual({ ok: true, input: { name: '윤곽 리프팅', description: '설명', price: 110, treatmentIds: [1, 2] } });
    });
    it('the description is optional', () => {
      const r = parseCreateBody({ ...ok, description: undefined });
      expect(r.ok && r.input.description).toBe('');
    });
    it('names the first bad field', () => {
      expect(parseCreateBody(null)).toEqual({ ok: false, body: { error: 'invalid_field' } });
      expect(parseCreateBody([])).toEqual({ ok: false, body: { error: 'invalid_field' } });
      expect(parseCreateBody({ ...ok, name: '   ' })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'name' } });
      expect(parseCreateBody({ ...ok, name: 5 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'name' } });
      expect(parseCreateBody({ ...ok, description: 5 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'description' } });
      expect(parseCreateBody({ ...ok, price: 0 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'price' } });
      expect(parseCreateBody({ ...ok, price: '110' })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'price' } });
      expect(parseCreateBody({ ...ok, treatmentIds: [] })).toEqual({ ok: false, body: { error: 'no_treatments' } });
    });
    it('the name and the description are counted in characters', () => {
      expect(parseCreateBody({ ...ok, name: '가'.repeat(PACKAGE_NAME_MAX) }).ok).toBe(true);
      expect(parseCreateBody({ ...ok, name: '가'.repeat(PACKAGE_NAME_MAX + 1) }).ok).toBe(false);
      expect(parseCreateBody({ ...ok, name: '😀'.repeat(PACKAGE_NAME_MAX) }).ok).toBe(true);
      expect(parseCreateBody({ ...ok, description: 'a'.repeat(PACKAGE_DESCRIPTION_MAX) }).ok).toBe(true);
      expect(parseCreateBody({ ...ok, description: 'a'.repeat(PACKAGE_DESCRIPTION_MAX + 1) }).ok).toBe(false);
    });
    it('the price is an integer from 1 to the INT maximum', () => {
      expect(parseCreateBody({ ...ok, price: PACKAGE_PRICE_MAX }).ok).toBe(true);
      expect(parseCreateBody({ ...ok, price: PACKAGE_PRICE_MAX + 1 }).ok).toBe(false);
      expect(parseCreateBody({ ...ok, price: 1.5 }).ok).toBe(false);
      expect(parseCreateBody({ ...ok, price: -3 }).ok).toBe(false);
    });
  });

  describe('parsePatchBody', () => {
    it('needs at least one field', () => {
      expect(parsePatchBody({})).toEqual({ ok: false, body: { error: 'invalid_field' } });
      expect(parsePatchBody('x')).toEqual({ ok: false, body: { error: 'invalid_field' } });
    });
    it('takes any subset, isActive as an explicit boolean', () => {
      expect(parsePatchBody({ isActive: false })).toEqual({ ok: true, patch: { isActive: 0 } });
      expect(parsePatchBody({ isActive: true, price: 7 })).toEqual({ ok: true, patch: { isActive: 1, price: 7 } });
      expect(parsePatchBody({ name: ' a ', description: '', treatmentIds: [2, 2] })).toEqual({ ok: true, patch: { name: 'a', description: '', treatmentIds: [2] } });
    });
    it('names the bad field', () => {
      expect(parsePatchBody({ isActive: 1 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'isActive' } });
      expect(parsePatchBody({ name: '' })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'name' } });
      expect(parsePatchBody({ price: 0 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'price' } });
      expect(parsePatchBody({ treatmentIds: [] })).toEqual({ ok: false, body: { error: 'no_treatments' } });
    });
  });

  describe('price rules', () => {
    const prices = new Map([[1, 25], [2, 80], [3, 0]]);
    it('totalOf adds the hospital prices and ignores a missing one', () => {
      expect(totalOf([1, 2], prices)).toBe(105);
      expect(totalOf([1, 9], prices)).toBe(25);
    });
    it('every chosen treatment needs a price', () => {
      expect(priceProblem([1, 3], prices, 10)).toBe('missing_price');
      expect(priceProblem([9], prices, 10)).toBe('missing_price');
    });
    it('the package price may equal the total but not exceed it', () => {
      expect(priceProblem([1, 2], prices, 105)).toBeNull();
      expect(priceProblem([1, 2], prices, 100)).toBeNull();
      expect(priceProblem([1, 2], prices, 106)).toBe('price_above_total');
    });
    it('discountPercent has one decimal and is 0 without a total', () => {
      expect(discountPercent(105, 85)).toBe(19);
      expect(discountPercent(215, 168)).toBe(21.9);
      expect(discountPercent(0, 50)).toBe(0);
      expect(discountPercent(100, 100)).toBe(0);
    });
  });

  describe('SQL statements are parametrised', () => {
    it('every statement has as many placeholders as values', () => {
      const queries = [
        packagesQuery(3), packageItemsQuery(3, [10, 11, 12]), packageStatsQuery(3), availableTreatmentsQuery(3), packageOwnerQuery(10),
        assignedTreatmentIdsQuery(3, [1, 2]), actualPricesQuery(3, [1, 2, 4]), lockPackageQuery(3, 10),
        insertPackageQuery(3, { name: 'n', description: 'd', price: 5, treatmentIds: [1] }, 9), updatePackageQuery(3, 10, 'n', 'd', 5, 9),
        setPackageActiveQuery(3, 10, 0), deletePackageQuery(3, 10), insertPackageItemQuery(10, 1, 1),
      ];
      for (const q of queries) expect(marks(q.sql)).toBe(q.values.length);
    });
    it('a client value never reaches the SQL text', () => {
      const evil = "x'; DROP TABLE t; --";
      const q = insertPackageQuery(3, { name: evil, description: evil, price: 5, treatmentIds: [1] }, 9);
      expect(q.sql).not.toContain('DROP');
      expect(q.values).toContain(evil);
    });
    it('writes are limited to the hospital and to live packages', () => {
      for (const q of [updatePackageQuery(3, 10, 'n', 'd', 5, 9), setPackageActiveQuery(3, 10, 1), deletePackageQuery(3, 10), lockPackageQuery(3, 10)]) {
        expect(q.sql).toContain('hospital_id = ?');
        expect(q.sql).toContain('deleted_at IS NULL');
      }
      expect(deletePackageQuery(3, 10).sql).toContain('deleted_at = NOW()');
      expect(lockPackageQuery(3, 10).sql).toContain('FOR UPDATE');
    });
    it('the list and the stats leave out deleted packages', () => {
      expect(packagesQuery(3).sql).toContain('deleted_at IS NULL');
      expect(packageStatsQuery(3).sql).toContain('deleted_at IS NULL');
    });
  });

  describe('the answers', () => {
    it('buildPackages joins the treatments and computes the discount', () => {
      const rows = [{ id: 1, name: 'A', description: null, package_price: 85, original_price: 105, is_active: 1, created_at: '2026-03-25 10:00:00', updated_at: '0000-00-00 00:00:00' }];
      const items = [
        { package_id: 1, treatment_id: 7, treatment_name: 'Botox', category_name: null, actual_price: 25, assigned: 1 },
        { package_id: 1, treatment_id: 8, treatment_name: null, category_name: 'Filler', actual_price: -3, assigned: 0 },
        { package_id: 2, treatment_id: 9, treatment_name: 'Other', category_name: 'x', actual_price: 5, assigned: 1 },
      ];
      expect(buildPackages(rows, items)).toEqual([{
        id: 1, name: 'A', description: '', packagePrice: 85, originalPrice: 105, discountPercent: 19, isActive: true,
        treatments: [
          { treatmentId: 7, name: 'Botox', categoryName: '미분류', price: 25, assigned: true },
          { treatmentId: 8, name: '', categoryName: 'Filler', price: 0, assigned: false },
        ],
        createdAt: '2026-03-25 10:00:00', updatedAt: null,
      }]);
    });
    it('a package without items still has an empty list', () => {
      expect(buildPackages([{ id: 4, name: 'B', package_price: 1, original_price: 0, is_active: 0 }], [])[0].treatments).toEqual([]);
    });
    it('buildPackageStats rounds the average to one decimal and survives no row', () => {
      expect(buildPackageStats({ total: '3', active_count: '2', avg_discount: '18.666' })).toEqual({ total: 3, active: 2, avgDiscount: 18.7 });
      expect(buildPackageStats(null)).toEqual({ total: 0, active: 0, avgDiscount: 0 });
    });
    it('buildAvailableTreatments marks the ones without a price', () => {
      expect(buildAvailableTreatments([
        { id: 1, name: 'Botox', category_name: 'Inj', actual_price: '25' },
        { id: 2, name: 'Laser', category_name: null, actual_price: 0 },
      ])).toEqual([
        { id: 1, name: 'Botox', categoryName: 'Inj', price: 25, priced: true },
        { id: 2, name: 'Laser', categoryName: '미분류', price: 0, priced: false },
      ]);
    });
    it('priceMap keys the prices by treatment', () => {
      expect([...priceMap([{ treatment_id: 1, actual_price: 25 }, { treatment_id: 2, actual_price: null }])]).toEqual([[1, 25], [2, 0]]);
    });
  });
});
