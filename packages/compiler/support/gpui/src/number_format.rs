//! Exact ECMA-262 §6.1.6.1.20 (`Number::toString`) shortest-decimal formatter for IEEE-754 `f64`.
//!
//! Uses Dragon4 with exact arbitrary-precision integer arithmetic, closed/open boundary inclusion
//! based on IEEE-754 round-half-to-even significand parity, and round-half-to-even tie-breaking on
//! exact decimal midpoints so GPUI Rust output matches JavaScript/Web and Dart identically.

use std::cmp::Ordering;

#[derive(Clone, Debug, PartialEq, Eq)]
struct BigUint(Vec<u32>);

impl BigUint {
    fn from_u64(v: u64) -> Self {
        if v == 0 {
            return Self(Vec::new());
        }
        let lo = v as u32;
        let hi = (v >> 32) as u32;
        if hi == 0 {
            Self(vec![lo])
        } else {
            Self(vec![lo, hi])
        }
    }

    fn trim(&mut self) {
        while self.0.last() == Some(&0) {
            self.0.pop();
        }
    }

    fn shl_assign(&mut self, shift: u32) {
        if self.0.is_empty() || shift == 0 {
            return;
        }
        let word_shift = (shift / 32) as usize;
        let bit_shift = shift % 32;
        if bit_shift == 0 {
            let mut next = vec![0u32; word_shift + self.0.len()];
            next[word_shift..].copy_from_slice(&self.0);
            self.0 = next;
            return;
        }
        let mut next = vec![0u32; word_shift + self.0.len() + 1];
        let mut carry = 0u32;
        for (i, &limb) in self.0.iter().enumerate() {
            next[word_shift + i] = (limb << bit_shift) | carry;
            carry = limb >> (32 - bit_shift);
        }
        if carry != 0 {
            next[word_shift + self.0.len()] = carry;
        }
        self.0 = next;
        self.trim();
    }

    fn mul_u32(&mut self, factor: u32) {
        if self.0.is_empty() || factor == 1 {
            return;
        }
        if factor == 0 {
            self.0.clear();
            return;
        }
        let f = u64::from(factor);
        let mut carry = 0u64;
        for limb in &mut self.0 {
            let prod = u64::from(*limb) * f + carry;
            *limb = prod as u32;
            carry = prod >> 32;
        }
        if carry != 0 {
            self.0.push(carry as u32);
        }
    }

    fn mul_pow10(&mut self, mut exp: u32) {
        while exp >= 9 {
            self.mul_u32(1_000_000_000);
            exp -= 9;
        }
        if exp > 0 {
            self.mul_u32(10u32.pow(exp));
        }
    }

    fn add(&self, other: &Self) -> Self {
        let len = self.0.len().max(other.0.len());
        let mut out = Vec::with_capacity(len + 1);
        let mut carry = 0u64;
        for i in 0..len {
            let a = u64::from(self.0.get(i).copied().unwrap_or(0));
            let b = u64::from(other.0.get(i).copied().unwrap_or(0));
            let sum = a + b + carry;
            out.push(sum as u32);
            carry = sum >> 32;
        }
        if carry != 0 {
            out.push(carry as u32);
        }
        Self(out)
    }

    fn sub_assign(&mut self, other: &Self) {
        let mut borrow = 0i64;
        for i in 0..self.0.len() {
            let a = i64::from(self.0[i]);
            let b = i64::from(other.0.get(i).copied().unwrap_or(0));
            let mut diff = a - b - borrow;
            if diff < 0 {
                diff += 1i64 << 32;
                borrow = 1;
            } else {
                borrow = 0;
            }
            self.0[i] = diff as u32;
        }
        debug_assert_eq!(borrow, 0);
        self.trim();
    }

    fn div_rem_digit(&mut self, divisor: &Self) -> u8 {
        let mut q = 0u8;
        while (*self).cmp(divisor) != Ordering::Less {
            self.sub_assign(divisor);
            q += 1;
        }
        q
    }
}

impl Ord for BigUint {
    fn cmp(&self, other: &Self) -> Ordering {
        self.0.len().cmp(&other.0.len()).then_with(|| {
            for i in (0..self.0.len()).rev() {
                let ord = self.0[i].cmp(&other.0[i]);
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            Ordering::Equal
        })
    }
}

impl PartialOrd for BigUint {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Format an IEEE-754 `f64` identically to ECMAScript `String(value)` (ECMA-262 §6.1.6.1.20).
pub fn format_number(value: f64) -> String {
    if value.is_nan() {
        return String::from("NaN");
    }
    if value == 0.0 {
        return String::from("0");
    }
    let negative = value.is_sign_negative();
    let abs = if negative { -value } else { value };
    if abs.is_infinite() {
        return String::from(if negative { "-Infinity" } else { "Infinity" });
    }

    let bits = abs.to_bits();
    let exp_bits = ((bits >> 52) & 0x7ff) as i32;
    let frac_bits = bits & ((1u64 << 52) - 1);
    let (mantissa, e, lower_boundary_is_closer) = if exp_bits == 0 {
        (frac_bits, -1074i32, false)
    } else {
        ((1u64 << 52) | frac_bits, exp_bits - 1075, frac_bits == 0 && exp_bits > 1)
    };
    let accept_bounds = (mantissa & 1) == 0;

    let (mut r, mut s, mut m_minus, mut m_plus) = if e >= 0 {
        let ue = e as u32;
        if !lower_boundary_is_closer {
            let mut r = BigUint::from_u64(mantissa);
            r.shl_assign(ue + 1);
            let s = BigUint::from_u64(2);
            let mut m = BigUint::from_u64(1);
            m.shl_assign(ue);
            (r, s, m.clone(), m)
        } else {
            let mut r = BigUint::from_u64(mantissa);
            r.shl_assign(ue + 2);
            let s = BigUint::from_u64(4);
            let mut m_minus = BigUint::from_u64(1);
            m_minus.shl_assign(ue);
            let mut m_plus = BigUint::from_u64(1);
            m_plus.shl_assign(ue + 1);
            (r, s, m_minus, m_plus)
        }
    } else {
        let ne = (-e) as u32;
        if !lower_boundary_is_closer {
            let r = BigUint::from_u64(mantissa << 1);
            let mut s = BigUint::from_u64(2);
            s.shl_assign(ne);
            (r, s, BigUint::from_u64(1), BigUint::from_u64(1))
        } else {
            let r = BigUint::from_u64(mantissa << 2);
            let mut s = BigUint::from_u64(4);
            s.shl_assign(ne);
            (r, s, BigUint::from_u64(1), BigUint::from_u64(2))
        }
    };

    let log2_floor = e + (63 - mantissa.leading_zeros() as i32);
    let mut n = (i64::from(log2_floor) * 30103).div_euclid(100_000) as i32 + 1;
    if n > 0 {
        s.mul_pow10(n as u32);
    } else if n < 0 {
        let p = (-n) as u32;
        r.mul_pow10(p);
        m_minus.mul_pow10(p);
        m_plus.mul_pow10(p);
    }

    let above_one = |r_val: &BigUint, mp_val: &BigUint, s_val: &BigUint| -> bool {
        let sum = r_val.add(mp_val);
        if accept_bounds {
            sum >= *s_val
        } else {
            sum > *s_val
        }
    };

    while above_one(&r, &m_plus, &s) {
        s.mul_u32(10);
        n += 1;
    }
    loop {
        let mut r10 = r.clone();
        r10.mul_u32(10);
        let mut mp10 = m_plus.clone();
        mp10.mul_u32(10);
        if above_one(&r10, &mp10, &s) {
            break;
        }
        r = r10;
        m_minus.mul_u32(10);
        m_plus = mp10;
        n -= 1;
    }

    let mut digits = Vec::with_capacity(20);
    loop {
        r.mul_u32(10);
        m_minus.mul_u32(10);
        m_plus.mul_u32(10);
        let d = r.div_rem_digit(&s);
        let low = if accept_bounds {
            r <= m_minus
        } else {
            r < m_minus
        };
        let high = above_one(&r, &m_plus, &s);
        match (low, high) {
            (false, false) => digits.push(d),
            (true, false) => {
                digits.push(d);
                break;
            }
            (false, true) => {
                digits.push(d + 1);
                break;
            }
            (true, true) => {
                let r2 = r.add(&r);
                match r2.cmp(&s) {
                    Ordering::Less => digits.push(d),
                    Ordering::Greater => digits.push(d + 1),
                    Ordering::Equal => digits.push(if (d & 1) == 0 { d } else { d + 1 }),
                }
                break;
            }
        }
    }

    let k = digits.len() as i32;
    let mut out = String::with_capacity(24);
    if negative {
        out.push('-');
    }
    let push_digits = |buf: &mut String, slice: &[u8]| {
        for &d in slice {
            buf.push((b'0' + d) as char);
        }
    };

    if k <= n && n <= 21 {
        push_digits(&mut out, &digits);
        for _ in 0..(n - k) {
            out.push('0');
        }
    } else if 0 < n && n <= 21 {
        let split = n as usize;
        push_digits(&mut out, &digits[..split]);
        out.push('.');
        push_digits(&mut out, &digits[split..]);
    } else if -6 < n && n <= 0 {
        out.push_str("0.");
        for _ in 0..(-n) {
            out.push('0');
        }
        push_digits(&mut out, &digits);
    } else {
        out.push((b'0' + digits[0]) as char);
        if digits.len() > 1 {
            out.push('.');
            push_digits(&mut out, &digits[1..]);
        }
        let exp = n - 1;
        out.push('e');
        if exp > 0 {
            out.push('+');
            out.push_str(&exp.to_string());
        } else {
            out.push_str(&exp.to_string());
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::format_number;

    #[test]
    fn ecma_exact_tie_breaking_vectors() {
        assert_eq!(
            format_number(f64::from_bits(0x4310_0000_0000_0001)),
            "1125899906842624.2"
        );
        assert_eq!(
            format_number(f64::from_bits(0x430d_b353_1b0d_e00a)),
            "1044992980270081.2"
        );
        assert_eq!(
            format_number(f64::from_bits(0xc31c_6bf4_8061_0c01)),
            "-1999999304483584.2"
        );
        assert_eq!(
            format_number(f64::from_bits(0x4310_0000_0000_0002)),
            "1125899906842624.5"
        );
        assert_eq!(
            format_number(f64::from_bits(0x4310_0000_0000_0003)),
            "1125899906842624.8"
        );
        assert_eq!(
            format_number(f64::from_bits(0x3ff0_0000_0000_0001)),
            "1.0000000000000002"
        );
    }

    #[test]
    fn ecma_special_subnormal_and_boundary_values() {
        assert_eq!(format_number(f64::NAN), "NaN");
        assert_eq!(format_number(f64::INFINITY), "Infinity");
        assert_eq!(format_number(f64::NEG_INFINITY), "-Infinity");
        assert_eq!(format_number(0.0), "0");
        assert_eq!(format_number(-0.0), "0");
        assert_eq!(format_number(50.0), "50");
        assert_eq!(format_number(-42.0), "-42");
        assert_eq!(format_number(12.5), "12.5");
        assert_eq!(format_number(-3.25), "-3.25");
        assert_eq!(format_number(1e-4), "0.0001");
        assert_eq!(format_number(1e-6), "0.000001");
        assert_eq!(format_number(1e-7), "1e-7");
        assert_eq!(format_number(1e20), "100000000000000000000");
        assert_eq!(format_number(1e21), "1e+21");
        assert_eq!(format_number(-1.5e21), "-1.5e+21");
        assert_eq!(format_number(f64::from_bits(1)), "5e-324");
        assert_eq!(format_number(f64::MIN_POSITIVE), "2.2250738585072014e-308");
        assert_eq!(format_number(f64::MAX), "1.7976931348623157e+308");
    }
}
