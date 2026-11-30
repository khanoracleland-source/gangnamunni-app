import { DEFAULT_KEYS, keyOf, listQuery, stateQuery, visibleKeys } from './menu-favorites.logic';

describe('menu favorites logic', () => {
  it('accepts only plain menu keys', () => {
    expect(keyOf('hospitals')).toBe('hospitals');
    expect(keyOf('site_settings_main')).toBe('site_settings_main');
    expect(keyOf('a'.repeat(80))).toBe('a'.repeat(80));
    for (const bad of ['', 'a'.repeat(81), 'Hospitals', 'a-b', 'a b', '../x', "x'; DROP", 'a\n', undefined, null, 5, {}, ['hospitals']]) expect(keyOf(bad)).toBeNull();
  });

  it('shows the defaults to an admin who never starred anything, and only the stored keys after that', () => {
    expect(visibleKeys([], false)).toEqual([...DEFAULT_KEYS]);
    expect(visibleKeys(['points', 'hospitals'], false)).toEqual(['hospitals', 'bookings', 'booking_revenue', 'points']);
    expect(visibleKeys([], true)).toEqual([]);
    expect(visibleKeys(['points'], true)).toEqual(['points']);
  });

  it('binds the admin id and nothing else', () => {
    expect(listQuery(7)).toEqual({ sql: expect.stringContaining('WHERE admin_id = ?'), values: [7] });
    expect(listQuery(7).sql).toContain('ORDER BY sort_order ASC, id ASC');
    expect(stateQuery(7)).toEqual({ sql: expect.stringContaining('WHERE admin_id = ?'), values: [7] });
  });
});
