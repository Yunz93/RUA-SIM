//! RGB-D assistance. Only rendered image buffers and camera planes enter here.
pub const W: usize = 640;
pub const H: usize = 480;
pub const PIXELS: usize = W * H;

// Three.js packs depth into bottom-up RGBA. Return optical depth in mm, in
// top-left pixel order. A background pixel has no usable range.
pub fn decode(packed: &[u8], near: f64, far: f64) -> Vec<u16> {
    let mut depth = Vec::with_capacity(PIXELS);
    for row in packed.rchunks_exact(W * 4) {
        for p in row.chunks_exact(4) {
            let z = (p[0] as f64
                + (p[1] as f64 + (p[2] as f64 + p[3] as f64 / 255.) / 256.) / 256.)
                / 256.;
            let mm = 300. * near * far / (far - z * (far - near));
            depth.push(if mm < 5000. { mm.round() as u16 } else { 0 });
        }
    }
    depth
}

fn tone(pixel: &[u8], d: u16) -> u8 {
    if d == 0 || d > 2000 {
        return 0;
    }
    let (r, g, b) = (pixel[0], pixel[1], pixel[2]);
    let high = r.max(g).max(b);
    if high - r.min(g).min(b) > 36 {
        if r == high {
            1
        } else if b == high {
            2
        } else {
            3
        }
    } else if high > 70 && high < 200 {
        4
    } else {
        0
    }
}

// The original wire format uses inclusive bounding boxes. Retain scan order
// when components have the same area so region ordering is deterministic.
pub fn regions(rgb: &[u8], depth: &[u16]) -> Vec<[u32; 6]> {
    if rgb.len() != 4 * PIXELS || depth.len() != PIXELS {
        return Vec::new();
    }
    let mut tags: Vec<u8> = rgb
        .chunks_exact(4)
        .zip(depth)
        .map(|(p, d)| tone(p, *d))
        .collect();
    let mut queue = Vec::new();
    let mut out = Vec::new();
    for i in 0..PIXELS {
        let label = tags[i];
        if label == 0 {
            continue;
        }
        tags[i] = 0;
        queue.clear();
        queue.push(i);
        let (mut l, mut r, mut t, mut b) = (W, 0, H, 0);
        let mut k = 0;
        while k < queue.len() {
            let n = queue[k];
            k += 1;
            let (x, y) = (n % W, n / W);
            l = l.min(x);
            r = r.max(x);
            t = t.min(y);
            b = b.max(y);
            let mut visit = |j: usize| {
                if tags[j] == label && depth[j].abs_diff(depth[n]) < 32 {
                    tags[j] = 0;
                    queue.push(j);
                }
            };
            if x > 0 {
                visit(n - 1);
            }
            if x + 1 < W {
                visit(n + 1);
            }
            if y > 0 {
                visit(n - W);
            }
            if y + 1 < H {
                visit(n + W);
            }
        }
        if k >= 60
            && r - l >= 6
            && b - t >= 6
            && depth[(t + b).div_ceil(2) * W + (l + r).div_ceil(2)] != 0
        {
            out.push([
                l as u32,
                t as u32,
                r as u32,
                b as u32,
                label as u32,
                k as u32,
            ]);
        }
    }
    out.sort_by_key(|v| std::cmp::Reverse(v[5]));
    out.truncate(24);
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn flips_and_clips() {
        let mut packed = vec![255; PIXELS * 4];
        packed[4 * (PIXELS - W)..].fill(0);
        let values = decode(&packed, 0.1, 100.);
        assert_eq!(values[0], 30);
        assert_eq!(values[W], 0);
    }
    #[test]
    fn separates_depth_edges() {
        let mut rgb = vec![0; PIXELS * 4];
        let mut d = vec![0; PIXELS];
        for y in 0..10 {
            for x in 0..16 {
                let i = y * W + x;
                rgb[4 * i] = 200;
                d[i] = if x < 8 { 100 } else { 132 };
            }
        }
        assert_eq!(
            regions(&rgb, &d),
            [[0, 0, 7, 9, 1, 80], [8, 0, 15, 9, 1, 80]]
        );
    }
}
