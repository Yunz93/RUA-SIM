//! System 1 speed checks use measured joint displacement per knot interval.
//! Preview stops on the first error. Closed-loop execution needs the largest
//! violation so that a single retiming can correct the complete segment.
pub fn excess(
    previous: &[f64],
    next: &[f64],
    limits: &[f64],
    seconds: f64,
    first: bool,
) -> Option<(usize, f64)> {
    let slack = if first { 0.0002 } else { 1e-9 };
    let mut worst = None;
    for (i, ((&a, &b), &limit)) in previous.iter().zip(next).zip(limits).enumerate() {
        let delta = (a - b).abs();
        if delta <= limit * seconds + slack {
            continue;
        }
        let ratio = delta / seconds / limit;
        if first {
            return Some((i, ratio));
        }
        if worst.is_none_or(|(_, prior)| ratio > prior) {
            worst = Some((i, ratio));
        }
    }
    worst
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn distinguishes_preview_from_retiming() {
        let a = [0., 0.];
        let limits = [1., 2.];
        let b = [0.12, 0.4];
        assert_eq!(excess(&a, &b, &limits, 0.1, true).unwrap().0, 0);
        assert_eq!(excess(&a, &b, &limits, 0.1, false), Some((1, 2.)));
        assert!(excess(&a, &[0.1001, 0.2], &limits, 0.1, true).is_none());
        assert!(excess(&a, &[0.1001, 0.2], &limits, 0.1, false).is_some());
    }
}
