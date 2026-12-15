// Serial-chain IK. Robot coordinates are metres, quaternions are xyzw.
// A fixed frame can appear anywhere in the chain, including after the TCP.
type V = [f64; 3];
type Q = [f64; 4];
const MAX_AXES: usize = 16;
const WEIGHT: f64 = 0.18;
pub const LINK: usize = 13;

fn cross([x, y, z]: V, [a, b, c]: V) -> V {
    [y * c - z * b, z * a - x * c, x * b - y * a]
}
fn add(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] + b[i])
}
fn sub(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] - b[i])
}
fn scale(a: V, n: f64) -> V {
    a.map(|x| x * n)
}
fn len(a: V) -> f64 {
    a.iter().map(|x| x * x).sum::<f64>().sqrt()
}
fn rotate([x, y, z, w]: Q, v: V) -> V {
    let t = scale(cross([x, y, z], v), 2.);
    add(add(v, scale(t, w)), cross([x, y, z], t))
}
fn mul([x, y, z, w]: Q, [a, b, c, d]: Q) -> Q {
    [
        x * d + w * a + y * c - z * b,
        y * d + w * b + z * a - x * c,
        z * d + w * c + x * b - y * a,
        w * d - x * a - y * b - z * c,
    ]
}
fn vec3(row: &[f64]) -> V {
    [row[0], row[1], row[2]]
}

// Solve (J J^T + lambda I) y = residual. Damping keeps the system
// positive definite even when the arm is straight or has fewer than 6 axes.
fn damped(columns: &[[f64; 6]], residual: [f64; 6]) -> [f64; 6] {
    let mut a = [[0.; 7]; 6];
    for i in 0..6 {
        for j in 0..6 {
            a[i][j] = columns.iter().map(|c| c[i] * c[j]).sum::<f64>();
        }
        a[i][i] += 0.00004;
        a[i][6] = residual[i];
    }
    for i in 0..6 {
        let pivot = a[i][i];
        for value in &mut a[i][i..] {
            *value /= pivot;
        }
        let normalized = a[i];
        for (k, row) in a.iter_mut().enumerate() {
            if i == k {
                continue;
            }
            let factor = row[i];
            for (value, coefficient) in row[i..].iter_mut().zip(&normalized[i..]) {
                *value -= coefficient * factor;
            }
        }
    }
    a.map(|row| row[6])
}

// Rows: kind (fixed/revolute/prismatic), offset3, rotation4, axis3, min, max.
// Expose a result only on convergence. Failed probes must never change a seed.
pub fn inverse(links: &[f64], tcp: V, goal: V, seed: &mut [f64]) -> bool {
    let n = seed.len();
    if n == 0
        || n > MAX_AXES
        || !links.len().is_multiple_of(LINK)
        || links.len() > LINK * 258
        || links.chunks_exact(LINK).filter(|l| l[0] != 0.).count() != n
        || !seed.iter().chain(&tcp).chain(&goal).all(|v| v.is_finite())
    {
        return false;
    }
    let mut limits = [[0.; 2]; MAX_AXES];
    for (i, l) in links.chunks_exact(LINK).filter(|l| l[0] != 0.).enumerate() {
        if !((l[0] == 1. || l[0] == 2.) && l[11] <= l[12]) {
            return false;
        }
        limits[i] = [l[11], l[12]];
    }
    let mut angles = [0.; MAX_AXES];
    angles[..n].copy_from_slice(seed);
    let mut axes = [([0.; 3], [0.; 3], false); MAX_AXES];
    let mut columns = [[0.; 6]; MAX_AXES];
    for _ in 0..65 {
        let mut p = [0.; 3];
        let mut r = [0., 0., 0., 1.];
        let mut k = 0;
        for l in links.chunks_exact(LINK) {
            p = add(p, rotate(r, vec3(&l[1..])));
            r = mul(r, [l[4], l[5], l[6], l[7]]);
            if l[0] == 0. {
                continue;
            }
            let axis = vec3(&l[8..]);
            let world = rotate(r, axis);
            let slide = l[0] == 2.;
            axes[k] = (world, p, slide);
            if slide {
                p = add(p, scale(world, angles[k]));
            } else {
                let (s, c) = (angles[k] * 0.5).sin_cos();
                let [x, y, z] = scale(axis, s);
                r = mul(r, [x, y, z, c]);
            }
            k += 1;
        }
        p = add(p, rotate(r, tcp));
        let dp = sub(goal, p);
        let angle = 2. * r[3].clamp(-1., 1.).abs().acos();
        if len(dp) < 0.000035 && angle < 0.0003 {
            seed.copy_from_slice(&angles[..n]);
            return true;
        }
        let axis = [r[0], r[1], r[2]];
        let magnitude = len(axis);
        let w = if magnitude > 0. {
            scale(
                axis,
                if r[3] < 0. {
                    angle * WEIGHT / magnitude
                } else {
                    -angle * WEIGHT / magnitude
                },
            )
        } else {
            [0.; 3]
        };
        for i in 0..n {
            let (a, pivot, slide) = axes[i];
            let v = if slide { a } else { cross(a, sub(p, pivot)) };
            let b = if slide { [0.; 3] } else { scale(a, WEIGHT) };
            columns[i] = [v[0], v[1], v[2], b[0], b[1], b[2]];
        }
        let y = damped(&columns[..n], [dp[0], dp[1], dp[2], w[0], w[1], w[2]]);
        for i in 0..n {
            let dq = columns[i].iter().zip(y).map(|(u, v)| u * v).sum::<f64>();
            angles[i] = (angles[i] + dq.clamp(-0.25, 0.25)).clamp(limits[i][0], limits[i][1]);
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slide_and_unreachable() {
        let l = [2., 0., 0., 0., 0., 0., 0., 1., 1., 0., 0., -1., 1.];
        let mut q = [0.];
        assert!(inverse(&l, [0.; 3], [0.5, 0., 0.], &mut q));
        assert!((q[0] - 0.5).abs() < 0.000035);
        let old = q;
        assert!(!inverse(&l, [0.; 3], [2., 0., 0.], &mut q));
        assert_eq!(old, q);
        assert!(!inverse(&l, [0.; 3], [f64::NAN, 0., 0.], &mut q));
    }
}
