// 3.1 입력값 해석 규칙. 원본량·실제량·오늘 무게가 같은 규칙을 쓴다.

export type ParseResult =
  | { ok: true; value: string } // 점을 쓰는 정규화된 양의 십진수 문자열
  | { ok: false; reason: ParseError; message: string };

export type ParseError = 'empty' | 'zero' | 'negative' | 'incomplete' | 'ambiguous' | 'invalid';

const MESSAGES: Record<ParseError, string> = {
  empty: '숫자를 입력해 주세요',
  zero: '0보다 큰 숫자를 입력해 주세요',
  negative: '0보다 큰 숫자를 입력해 주세요',
  incomplete: '소수점 뒤 숫자를 마저 입력해 주세요',
  ambiguous: '천 단위는 1234, 소수는 1.234로 입력해 주세요',
  invalid: '숫자와 소수점만 입력해 주세요',
};

const fail = (reason: ParseError): ParseResult => ({ ok: false, reason, message: MESSAGES[reason] });

/** 정수부의 불필요한 앞 0과 소수부 끝의 0을 정리한다. */
export function normalizeDecimal(int: string, dec: string): string {
  const i = int.replace(/^0+(?=\d)/, '') || '0';
  const d = dec.replace(/0+$/, '');
  return d ? `${i}.${d}` : i;
}

export function parsePositive(raw: string): ParseResult {
  const s = raw.trim();
  if (s === '') return fail('empty');
  if (/^-/.test(s)) return /^-[\d.,]+$/.test(s) ? fail('negative') : fail('invalid');
  if (!/^[\d.,]+$/.test(s)) return fail('invalid');
  const seps = s.match(/[.,]/g) ?? [];
  if (seps.length > 1) return fail('invalid');
  if (seps.length === 0) {
    const v = normalizeDecimal(s, '');
    return v === '0' ? fail('zero') : { ok: true, value: v };
  }
  const sep = seps[0]!;
  const [int, dec] = s.split(sep);
  if (dec === '') return fail('incomplete');
  if (sep === ',' && /^[1-9]\d{0,2}$/.test(int) && /^\d{3}$/.test(dec)) return fail('ambiguous');
  const v = normalizeDecimal(int, dec);
  if (/^0(\.0*)?$/.test(v)) return fail('zero');
  return { ok: true, value: v };
}

/** g ↔ kg: 소수점을 정확히 세 자리 옮긴다. */
export function shiftDecimal(value: string, places: number): string {
  const [int, dec = ''] = value.split('.');
  let digits = int + dec;
  let point = int.length + places;
  if (point < 0) {
    digits = '0'.repeat(-point) + digits;
    point = 0;
  }
  if (point > digits.length) digits = digits + '0'.repeat(point - digits.length);
  return normalizeDecimal(digits.slice(0, point) || '0', digits.slice(point));
}

export const gToKg = (g: string) => shiftDecimal(g, -3);
export const kgToG = (kg: string) => shiftDecimal(kg, 3);
