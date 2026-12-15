//! Shared System 1 and System 0 kernels. No renderer, scene names or network.
pub mod depth;
pub mod ik;
pub mod trajectory;
pub const MAX_BATCH: usize = 150; // 150 ms at the fastest (2x) playback rate
pub const MAX_OUTPUTS: usize = 256;

// Expand a batch of actuator commands. Each actuator selects one input and
// applies offset + gain * input. This covers fixed, coupled and mirrored joints.
pub fn servo(
    inputs: usize,
    mapping: &[f64],
    samples: &[f64],
    output: &mut [f64],
) -> Result<(), &'static str> {
    let outputs = mapping.len() / 3;
    if !(1..=MAX_OUTPUTS).contains(&outputs)
        || !mapping.len().is_multiple_of(3)
        || !(1..=MAX_OUTPUTS).contains(&inputs)
        || samples.is_empty()
        || !samples.len().is_multiple_of(inputs)
        || samples.len() / inputs > MAX_BATCH
        || output.len() != samples.len() / inputs * outputs
    {
        return Err("invalid servo dimensions");
    }
    for m in mapping.chunks_exact(3) {
        if m[0].fract() != 0. || m[0] < 0. || m[0] >= inputs as f64 {
            return Err("invalid actuator index");
        }
    }
    if !samples.iter().all(|x| x.is_finite()) {
        return Err("nonfinite input");
    }
    for (row, out) in samples
        .chunks_exact(inputs)
        .zip(output.chunks_exact_mut(outputs))
    {
        for (m, slot) in mapping.chunks_exact(3).zip(out) {
            *slot = m[2] + m[1] * row[m[0] as usize];
            if !slot.is_finite() {
                return Err("nonfinite servo command");
            }
        }
    }
    Ok(())
}

// Return one-based first invalid axis. Zero means all limits held.
pub fn check(limits: &[f64], positions: &[f64]) -> usize {
    if limits.len() != positions.len() * 2 {
        return usize::MAX;
    }
    for (i, (&x, b)) in positions.iter().zip(limits.chunks_exact(2)).enumerate() {
        if !(x.is_finite() && x >= b[0] - 1e-8 && x <= b[1] + 1e-8) {
            return i + 1;
        }
    }
    0
}

// ABI: [input width, output width, mapping triples..., sample rows...]
pub fn batch(packet: &[f64]) -> Result<Vec<f64>, &'static str> {
    if packet.len() < 2
        || !packet[..2]
            .iter()
            .all(|&x| x.fract() == 0. && x >= 1. && x <= MAX_OUTPUTS as f64)
    {
        return Err("invalid servo header");
    }
    let (width, n) = (packet[0] as usize, packet[1] as usize);
    let start = 2 + n * 3;
    if packet.len() <= start || packet.len() - start > width * MAX_BATCH {
        return Err("invalid servo length");
    }
    let mut out = vec![0.; (packet.len() - start) / width * n];
    servo(width, &packet[2..start], &packet[start..], &mut out)?;
    Ok(out)
}

#[cfg(target_arch = "wasm32")]
mod wasm;
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn typed_bounds() {
        assert_eq!(check(&[-1., 1.], &[1.]), 0);
        assert_eq!(check(&[-1., 1.], &[f64::NAN]), 1);
        assert_eq!(check(&[-1., 1.], &[-1.0001]), 1);
    }
    #[test]
    fn coupled_servo() {
        let p = [2., 2., 0., 1., 0., 1., -2., 0.5, 0.1, 0.5, 0.4, 1.];
        assert_eq!(batch(&p).unwrap(), [0.1, -0.5, 0.4, -1.5]);
        for invalid in [
            &p[..1],
            &p[..9],
            &[1., 1., 1., 0., 1., 0.],
            &[1., 1., 0., 1., 0., f64::INFINITY],
        ] {
            assert!(batch(invalid).is_err());
        }
    }
}
