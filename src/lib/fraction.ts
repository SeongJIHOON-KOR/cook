// 정확한 유리수 계산. 십진수 문자열 ↔ 기약분수, 표시 단계에서 한 번만 사사오입한다.

export interface Frac {
  n: bigint;
  d: bigint; // 항상 양수
}

export interface FracJSON {
  n: string;
  d: string;
}

function gcd(a: bigint, b: bigint): bigint {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b) [a, b] = [b, a % b];
  return a;
}

export function frac(n: bigint, d: bigint = 1n): Frac {
  if (d === 0n) throw new Error('분모가 0입니다');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

const DECIMAL_RE = /^-?\d+(\.\d+)?$/;

/** "730.55" 같은 정규화된 십진수 문자열(점 사용)을 분수로 바꾼다. */
export function fromDecimal(s: string): Frac {
  if (!DECIMAL_RE.test(s)) throw new Error(`십진수 형식이 아닙니다: ${s}`);
  const neg = s.startsWith('-');
  const body = neg ? s.slice(1) : s;
  const [int, dec = ''] = body.split('.');
  const n = BigInt(int + dec) * (neg ? -1n : 1n);
  return frac(n, 10n ** BigInt(dec.length));
}

export function isDecimalString(s: unknown): s is string {
  return typeof s === 'string' && DECIMAL_RE.test(s);
}

export const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
export const div = (a: Frac, b: Frac) => {
  if (b.n === 0n) throw new Error('0으로 나눌 수 없습니다');
  return frac(a.n * b.d, a.d * b.n);
};
export const cmp = (a: Frac, b: Frac) => {
  const l = a.n * b.d;
  const r = b.n * a.d;
  return l < r ? -1 : l > r ? 1 : 0;
};
export const isZero = (a: Frac) => a.n === 0n;

export const toJSON = (a: Frac): FracJSON => ({ n: a.n.toString(), d: a.d.toString() });
export const fromJSON = (j: FracJSON): Frac => frac(BigInt(j.n), BigInt(j.d));

/** 정수 스케일 값(값×10^k)을 문자열로. 끝의 0은 제거한다. */
function scaledToString(v: bigint, k: number): string {
  const neg = v < 0n;
  let s = (neg ? -v : v).toString();
  if (k > 0) {
    s = s.padStart(k + 1, '0');
    const int = s.slice(0, s.length - k);
    const dec = s.slice(s.length - k).replace(/0+$/, '');
    s = dec ? `${int}.${dec}` : int;
  }
  return (neg ? '-' : '') + s;
}

/** 소수 k자리에서 사사오입(절댓값 기준 half-up). */
export function roundScaled(a: Frac, k: number): bigint {
  const scale = 10n ** BigInt(k);
  const num = (a.n < 0n ? -a.n : a.n) * scale;
  const q = (2n * num + a.d) / (2n * a.d);
  return a.n < 0n ? -q : q;
}

export interface Rounded {
  text: string;
  rounded: boolean; // 실제로 반올림이 일어났는지
}

/**
 * 표시용 문자열. 소수 k자리에서 한 번만 사사오입하고 끝의 0은 생략.
 * 양수인데 0으로 보이게 되면 유효숫자 두 자리까지 표시한다.
 */
export function formatFrac(a: Frac, k: number): Rounded {
  let digits = k;
  let v = roundScaled(a, digits);
  if (v === 0n && a.n > 0n) {
    // 유효숫자 두 자리: a × 10^digits ≥ 10 이 되는 가장 작은 자리
    digits = 0;
    while ((a.n * 10n ** BigInt(digits)) / a.d < 10n) digits++;
    v = roundScaled(a, digits);
  }
  const exact = (a.n * 10n ** BigInt(digits)) % a.d === 0n;
  return { text: scaledToString(v, digits), rounded: !exact };
}

/** 분수를 정확한 십진수 문자열로(유한소수일 때만). 아니면 null. */
export function toExactDecimal(a: Frac): string | null {
  let d = a.d;
  let k = 0;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos++;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives++;
  }
  if (d !== 1n) return null;
  k = Math.max(twos, fives);
  const v = (a.n * 10n ** BigInt(k)) / a.d;
  return scaledToString(v, k);
}
