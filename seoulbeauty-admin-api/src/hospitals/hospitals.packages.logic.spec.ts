import {
  availableTreatmentsQuery, buildAvailableTreatments, buildMembership, buildPackageStats, buildPackages, buildPriceBook, canManagePackages, cheapestOption, deletePackageQuery,
  discountPercent, effectivePrice, insertPackageItemQuery, insertPackageQuery, lockPackageQuery, optionKey, optionRowsQuery, PACKAGE_DESCRIPTION_MAX, PACKAGE_NAME_MAX, PACKAGE_PRICE_MAX,
  PACKAGE_TREATMENT_LIMIT, packageItemsQuery, packageMembershipQuery, packageOwnerQuery, packagePriceProblem, packagesQuery, packageStatsQuery, packageTreatmentsQuery, parseCreateBody,
  parsePatchBody, parseTreatments, priceSelection, resolveOption, setPackageActiveQuery, updatePackageQuery,
} from './hospitals.packages.logic';

const marks = (sql: string): number => (sql.match(/\?/g) ?? []).length;
const t = (treatmentId: number, optionKey: string | null = null) => ({ treatmentId, optionKey });
const K = 'a'.repeat(40);
const K2 = 'b'.repeat(40);

/** An option row of optionRowsQuery. */
const row = (htId: number, treatmentId: number, hp: Record<string, unknown> | null, legacy: { min?: number; max?: number } = {}) => ({
  ht_id: htId, treatment_id: treatmentId, price_min: legacy.min ?? 0, price_max: legacy.max ?? 0,
  hp_id: hp ? hp.id : null, option_name: hp?.name ?? null, body_part: hp?.part ?? null, dosage_value: hp?.dose ?? null, dosage_unit: hp?.unit ?? null,
  regular_price: hp?.regular ?? null, price: hp?.price ?? null, is_representative: hp?.rep ?? 0,
});

describe('hospital packages: pure rules', () => {
  describe('canManagePackages', () => {
    it('a super admin and the hospital accounts may, any other admin may not', () => {
      expect(canManagePackages('super_admin')).toBe(true);
      expect(canManagePackages('hospital_super_admin')).toBe(true);
      expect(canManagePackages('hospital_admin')).toBe(true);
      for (const role of ['manager', 'staff', '', 'SUPER_ADMIN']) expect(canManagePackages(role)).toBe(false);
    });
  });

  describe('parseTreatments', () => {
    it('keeps distinct treatments in the order sent, the first entry of a repeated one wins', () => {
      expect(parseTreatments([{ treatmentId: 5 }, { treatmentId: 3, optionKey: K }, { treatmentId: 5, optionKey: K2 }])).toEqual([t(5), t(3, K)]);
    });
    it('an empty, missing or null / blank optionKey means the cheapest', () => {
      expect(parseTreatments([{ treatmentId: 1, optionKey: null }, { treatmentId: 2, optionKey: '' }, { treatmentId: 3 }])).toEqual([t(1), t(2), t(3)]);
    });
    it('none: not a list, empty, too long', () => {
      expect(parseTreatments([])).toBe('none');
      expect(parseTreatments('1')).toBe('none');
      expect(parseTreatments(undefined)).toBe('none');
      expect(parseTreatments(Array.from({ length: PACKAGE_TREATMENT_LIMIT + 1 }, (_, i) => ({ treatmentId: i + 1 })))).toBe('none');
      expect(parseTreatments(Array.from({ length: PACKAGE_TREATMENT_LIMIT }, (_, i) => ({ treatmentId: i + 1 })))).toHaveLength(PACKAGE_TREATMENT_LIMIT);
    });
    it('invalid: a plain number, a bad id or a bad key', () => {
      for (const bad of [7, null, 'x', [], { treatmentId: 0 }, { treatmentId: -1 }, { treatmentId: 1.5 }, { treatmentId: '3' }, { treatmentId: 2_147_483_648 }]) expect(parseTreatments([bad])).toBe('invalid');
      for (const key of ['abc', 'A'.repeat(40), 'g'.repeat(40), 5, 'a'.repeat(41)]) expect(parseTreatments([{ treatmentId: 1, optionKey: key }])).toBe('invalid');
    });
  });

  describe('parseCreateBody', () => {
    const ok = { name: '  윤곽 리프팅  ', description: ' 설명 ', price: 45000, treatments: [{ treatmentId: 1 }, { treatmentId: 2, optionKey: K }] };
    it('trims the text', () => {
      expect(parseCreateBody(ok)).toEqual({ ok: true, input: { name: '윤곽 리프팅', description: '설명', price: 45000, treatments: [t(1), t(2, K)] } });
    });
    it('the description is optional', () => {
      const r = parseCreateBody({ ...ok, description: undefined });
      expect(r.ok && r.input.description).toBe('');
    });
    it('names the first bad field', () => {
      expect(parseCreateBody(null)).toEqual({ ok: false, body: { error: 'invalid_field' } });
      expect(parseCreateBody([])).toEqual({ ok: false, body: { error: 'invalid_field' } });
      expect(parseCreateBody({ ...ok, name: '   ' })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'name' } });
      expect(parseCreateBody({ ...ok, description: 5 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'description' } });
      expect(parseCreateBody({ ...ok, price: 0 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'price' } });
      expect(parseCreateBody({ ...ok, price: '45000' })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'price' } });
      expect(parseCreateBody({ ...ok, treatments: [] })).toEqual({ ok: false, body: { error: 'no_treatments' } });
      expect(parseCreateBody({ ...ok, treatments: [3] })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'treatments' } });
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
      expect(parsePatchBody({ name: ' a ', description: '', treatments: [{ treatmentId: 2 }, { treatmentId: 2 }] })).toEqual({ ok: true, patch: { name: 'a', description: '', treatments: [t(2)] } });
    });
    it('names the bad field', () => {
      expect(parsePatchBody({ isActive: 1 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'isActive' } });
      expect(parsePatchBody({ name: '' })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'name' } });
      expect(parsePatchBody({ price: 0 })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'price' } });
      expect(parsePatchBody({ treatments: [] })).toEqual({ ok: false, body: { error: 'no_treatments' } });
      expect(parsePatchBody({ treatments: [{ treatmentId: 1, optionKey: 'zz' }] })).toEqual({ ok: false, body: { error: 'invalid_field', field: 'treatments' } });
    });
  });

  describe('option keys and prices', () => {
    it('effectivePrice is the regular price, else the sale price, else 0', () => {
      expect(effectivePrice(12000, 10000)).toBe(12000);
      expect(effectivePrice(0, 10000)).toBe(10000);
      expect(effectivePrice(0, 0)).toBe(0);
      expect(effectivePrice(-5, 7)).toBe(7);
    });
    it('optionKey is a stable sha1 of the identifying fields and ignores spaces around them', () => {
      const a = { optionName: '50U', bodyPart: '이마', dosageValue: '50', dosageUnit: 'U' };
      expect(optionKey(a)).toMatch(/^[0-9a-f]{40}$/);
      expect(optionKey({ ...a, optionName: ' 50U ' })).toBe(optionKey(a));
      expect(optionKey({ ...a, dosageValue: '100' })).not.toBe(optionKey(a));
      expect(optionKey({ ...a, bodyPart: '턱' })).not.toBe(optionKey(a));
    });

    const rows = [
      row(1, 10, { id: 1, name: '', part: '이마', dose: '1.00', unit: '회', regular: 10000, price: 8000 }),
      row(2, 20, { id: 2, name: '50U', part: '턱', dose: '50', unit: 'U', regular: 30000, price: 25000, rep: 1 }),
      row(2, 20, { id: 3, name: '100U', part: '턱', dose: '100', unit: 'U', regular: 0, price: 28000 }),
      row(3, 30, { id: 4, name: '', part: '', dose: '0', unit: '', regular: 12000, price: 10000 }),
      row(4, 40, null, { min: 0, max: 5000 }),
      row(5, 50, null),
      row(6, 60, { id: 5, name: 'x', part: '', dose: '0', unit: '', regular: 0, price: 0 }),
    ];
    const book = buildPriceBook(rows);
    it('buildPriceBook offers the priced options of each assignment, 정가 first', () => {
      expect(book.options.get(10)).toEqual([expect.objectContaining({ regularPrice: 10000, price: 8000, effectivePrice: 10000, dosageValue: '1', dosageUnit: '회' })]);
      expect(book.options.get(20)!.map((o) => o.effectivePrice)).toEqual([30000, 28000]);
      expect(book.options.get(30)![0].effectivePrice).toBe(12000);
    });
    it('an assignment without options offers its old single price under key "", without any price nothing', () => {
      expect(book.options.get(40)).toEqual([expect.objectContaining({ key: '', effectivePrice: 5000 })]);
      expect(book.options.get(50)).toEqual([]);
      expect(book.options.get(60)).toEqual([]);
    });
    it('every active assignment counts as assigned, priced or not', () => {
      expect([...book.assigned].sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50, 60]);
      expect(book.assigned.has(99)).toBe(false);
    });
    it('the same option of two assignments of one treatment counts once', () => {
      const dup = buildPriceBook([
        row(1, 10, { id: 1, name: 'A', part: '', dose: '1', unit: 'U', regular: 100, price: 90 }),
        row(2, 10, { id: 2, name: 'A', part: '', dose: '1', unit: 'U', regular: 100, price: 90 }),
        row(2, 10, { id: 3, name: 'B', part: '', dose: '2', unit: 'U', regular: 200, price: 190 }),
      ]);
      expect(dup.options.get(10)).toHaveLength(2);
    });
    it('cheapestOption prefers the representative one on a tie and returns null for nothing', () => {
      const o = (key: string, eff: number, rep = false) => ({ key, optionName: '', bodyPart: '', dosageValue: '', dosageUnit: '', regularPrice: eff, price: eff, effectivePrice: eff, isRepresentative: rep });
      expect(cheapestOption([o('a', 30), o('b', 20), o('c', 20, true)])!.key).toBe('c');
      expect(cheapestOption([o('a', 30), o('b', 20)])!.key).toBe('b');
      expect(cheapestOption([])).toBeNull();
    });
    it('resolveOption: the picked one, else the cheapest, and it says when a picked one is gone', () => {
      const opts = book.options.get(20)!;
      expect(resolveOption(opts, opts[0].key)).toEqual({ option: opts[0], changed: false });
      expect(resolveOption(opts, opts[1].key)).toEqual({ option: opts[1], changed: false });
      expect(resolveOption(opts, null).option!.effectivePrice).toBe(28000);
      expect(resolveOption(opts, K)).toEqual({ option: opts[1], changed: true });
      expect(resolveOption([], K)).toEqual({ option: null, changed: false });
    });
  });

  describe('priceSelection', () => {
    const botox = { id: 1, name: '', part: '', dose: '1', unit: '', regular: 10000, price: 10000 };
    const jaw = { id: 2, name: '', part: '', dose: '1', unit: '', regular: 30000, price: 30000 };
    const core = { id: 3, name: '', part: '', dose: '1', unit: '', regular: 12000, price: 10000 };
    const book = buildPriceBook([row(1, 1, botox), row(2, 2, jaw), row(3, 3, core), row(4, 4, null)]);
    it('adds the 정가 of the chosen options: 10000 + 30000 + 12000 = 52000', () => {
      expect(priceSelection([t(1), t(2), t(3)], book)).toEqual({ total: 52000, problem: null });
    });
    it('a package price of 45000 is fine (13.5% off), above the total is not', () => {
      expect(packagePriceProblem(52000, 45000)).toBeNull();
      expect(packagePriceProblem(52000, 52000)).toBeNull();
      expect(packagePriceProblem(52000, 52001)).toBe('price_above_total');
      expect(discountPercent(52000, 45000)).toBe(13.5);
    });
    it('a treatment without a priced option is "missing_price", one the hospital does not have is "invalid_treatment"', () => {
      expect(priceSelection([t(1), t(4)], book).problem).toBe('missing_price');
      expect(priceSelection([t(1), t(99)], book).problem).toBe('invalid_treatment');
    });
    it('a picked key that no longer exists is "invalid_option"', () => {
      expect(priceSelection([t(1, K)], book).problem).toBe('invalid_option');
      expect(priceSelection([t(1, book.options.get(1)![0].key)], book)).toEqual({ total: 10000, problem: null });
    });
    it('the picked option of a treatment sets its price', () => {
      const two = buildPriceBook([row(1, 7, { id: 1, name: 'A', part: '', dose: '50', unit: 'U', regular: 20000, price: 0 }), row(1, 7, { id: 2, name: 'B', part: '', dose: '100', unit: 'U', regular: 35000, price: 0 })]);
      const [a, b] = two.options.get(7)!;
      expect(priceSelection([t(7)], two).total).toBe(20000);
      expect(priceSelection([t(7, a.key)], two).total).toBe(20000);
      expect(priceSelection([t(7, b.key)], two).total).toBe(35000);
    });
  });

  describe('discountPercent', () => {
    it('has one decimal and is 0 without a total', () => {
      expect(discountPercent(105, 85)).toBe(19);
      expect(discountPercent(215, 168)).toBe(21.9);
      expect(discountPercent(0, 50)).toBe(0);
      expect(discountPercent(100, 100)).toBe(0);
    });
  });

  describe('SQL statements are parametrised', () => {
    it('every statement has as many placeholders as values', () => {
      const queries = [
        packagesQuery(3), packageItemsQuery(3, [10, 11, 12], true), packageItemsQuery(3, [10], false), packageStatsQuery(3), availableTreatmentsQuery(3), packageOwnerQuery(10),
        optionRowsQuery(3, null), optionRowsQuery(3, [1, 2, 4]), packageMembershipQuery(3), lockPackageQuery(3, 10), packageTreatmentsQuery(10),
        insertPackageQuery(3, { name: 'n', description: 'd', price: 5, treatments: [t(1)] }, 9), updatePackageQuery(3, 10, 'n', 'd', 5, 9),
        setPackageActiveQuery(3, 10, 0), deletePackageQuery(3, 10), insertPackageItemQuery(10, 1, 1, K), insertPackageItemQuery(10, 1, 2, null),
      ];
      for (const q of queries) expect(marks(q.sql)).toBe(q.values.length);
    });
    it('a client value never reaches the SQL text', () => {
      const evil = "x'; DROP TABLE t; --";
      const q = insertPackageQuery(3, { name: evil, description: evil, price: 5, treatments: [t(1)] }, 9);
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
    it('reads leave out deleted packages and other hospitals', () => {
      for (const q of [packagesQuery(3), packageStatsQuery(3), packageMembershipQuery(3)]) {
        expect(q.sql).toContain('deleted_at IS NULL');
        expect(q.sql).toContain('hospital_id = ?');
      }
      expect(optionRowsQuery(3, null).sql).toContain('ht.hospital_id = ?');
    });
    it('the item query only reads the key column when it exists', () => {
      expect(packageItemsQuery(3, [1], true).sql).toContain('price_option_key');
      expect(packageItemsQuery(3, [1], false).sql).not.toContain('price_option_key');
    });
    it('an empty treatment list reads nothing', () => {
      const q = optionRowsQuery(3, []);
      expect(q.values).toEqual([]);
      expect(q.sql).toContain('1 = 0');
    });
  });

  describe('the answers', () => {
    const book = buildPriceBook([
      row(1, 7, { id: 1, name: 'A', part: '', dose: '50', unit: 'U', regular: 25000, price: 20000 }),
      row(1, 7, { id: 2, name: 'B', part: '', dose: '100', unit: 'U', regular: 40000, price: 35000 }),
      row(2, 8, { id: 3, name: '', part: '', dose: '0', unit: '', regular: 80000, price: 80000 }),
    ]);
    const [optA, optB] = book.options.get(7)!;
    const pkgRows = [{ id: 1, name: 'A', description: null, package_price: 100000, original_price: 120000, is_active: 1, created_at: '2026-03-25 10:00:00', updated_at: '0000-00-00 00:00:00' }];
    it('buildPackages shows the counted option, the stored total and the total at today\'s prices', () => {
      const items = [
        { package_id: 1, treatment_id: 7, treatment_name: 'Botox', category_name: null, price_option_key: optB.key, assigned: 1 },
        { package_id: 1, treatment_id: 8, treatment_name: 'Filler', category_name: 'Inj', price_option_key: null, assigned: 1 },
        { package_id: 1, treatment_id: 9, treatment_name: null, category_name: 'x', price_option_key: null, assigned: 0 },
        { package_id: 2, treatment_id: 7, treatment_name: 'Other', category_name: 'x', price_option_key: null, assigned: 1 },
      ];
      const [p] = buildPackages(pkgRows, items, book);
      expect(p).toMatchObject({ id: 1, name: 'A', description: '', packagePrice: 100000, originalPrice: 120000, currentTotal: 120000, discountPercent: 16.7, isActive: true, createdAt: '2026-03-25 10:00:00', updatedAt: null });
      expect(p.treatments.map((x) => [x.treatmentId, x.name, x.categoryName, x.assigned, x.option?.effectivePrice ?? null, x.pickedKey, x.optionChanged])).toEqual([
        [7, 'Botox', '미분류', true, 40000, optB.key, false],
        [8, 'Filler', 'Inj', true, 80000, null, false],
        [9, '', 'x', false, null, null, false],
      ]);
    });
    it('a picked option that is gone falls back to the cheapest and says so; without the key column the cheapest counts', () => {
      const gone = [{ package_id: 1, treatment_id: 7, treatment_name: 'Botox', category_name: 'c', price_option_key: K, assigned: 1 }];
      const [p] = buildPackages(pkgRows, gone, book);
      expect(p.treatments[0]).toMatchObject({ optionChanged: true, pickedKey: K });
      expect(p.treatments[0].option!.key).toBe(optA.key);
      const noKey = [{ package_id: 1, treatment_id: 7, treatment_name: 'Botox', category_name: 'c', assigned: 1 }];
      expect(buildPackages(pkgRows, noKey, book)[0].treatments[0]).toMatchObject({ optionChanged: false, pickedKey: null });
    });
    it('a package without items still has an empty list', () => {
      expect(buildPackages([{ id: 4, name: 'B', package_price: 1, original_price: 0, is_active: 0 }], [], book)[0].treatments).toEqual([]);
    });
    it('buildPackageStats rounds the average to one decimal and survives no row', () => {
      expect(buildPackageStats({ total: '3', active_count: '2', avg_discount: '18.666' })).toEqual({ total: 3, active: 2, avgDiscount: 18.7 });
      expect(buildPackageStats(null)).toEqual({ total: 0, active: 0, avgDiscount: 0 });
    });
    it('buildAvailableTreatments lists the options and the default (the cheapest)', () => {
      const out = buildAvailableTreatments([
        { id: 7, name: 'Botox', category_name: 'Inj' },
        { id: 8, name: 'Filler', category_name: null },
        { id: 9, name: 'Laser', category_name: 'x' },
      ], book);
      expect(out[0]).toMatchObject({ id: 7, priced: true, defaultKey: optA.key, defaultPrice: 25000 });
      expect(out[0].options).toHaveLength(2);
      expect(out[1]).toMatchObject({ id: 8, categoryName: '미분류', priced: true, defaultPrice: 80000 });
      expect(out[2]).toMatchObject({ id: 9, priced: false, options: [], defaultKey: null, defaultPrice: 0 });
    });
    it('buildMembership lists the packages of each treatment once, in the order of the rows', () => {
      const m = buildMembership([
        { treatment_id: 7, package_id: 2, name: 'New' },
        { treatment_id: 7, package_id: 1, name: 'Old' },
        { treatment_id: 7, package_id: 1, name: 'Old' },
        { treatment_id: 8, package_id: 1, name: 'Old' },
      ]);
      expect(m.get(7)).toEqual([{ id: 2, name: 'New' }, { id: 1, name: 'Old' }]);
      expect(m.get(8)).toEqual([{ id: 1, name: 'Old' }]);
      expect(m.get(9)).toBeUndefined();
    });
  });
});
