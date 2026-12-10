import { describe, expect, it } from 'vitest';
import { withParams } from '../src/ui/url-state';

describe('shareable address', () => {
  it('sets and removes parameters, keeping the others', () => {
    expect(withParams('?layout=wide&drill=hover', { skill: 'orbit', mode: 'practice', side: 'left', drill: null })).toBe('?layout=wide&skill=orbit&mode=practice&side=left');
    expect(withParams('?skill=orbit&mode=demo', { skill: null, mode: null })).toBe('');
    expect(withParams('', { lang: 'zh-TW' })).toBe('?lang=zh-TW');
  });
});
