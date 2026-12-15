// One synchronous call per instance, with input and result in the same
// private scratch buffer. No borrowed pointer survives a resize.
use std::cell::RefCell;
thread_local! { static DATA: RefCell<Vec<f64>> = const {RefCell::new(Vec::new())}; }
#[no_mangle]
pub extern "C" fn buffer(size: usize) -> *mut f64 {
    if size > 100_000 {
        return std::ptr::null_mut();
    }
    DATA.with_borrow_mut(|b| {
        if b.len() < size {
            b.resize(size, 0.);
        }
        b.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn solve(links: usize, n: usize) -> bool {
    if links > 258 || n > 16 {
        return false;
    }
    DATA.with_borrow_mut(|b| {
        let end = links * super::ik::LINK;
        if b.len() < end + 6 + n {
            return false;
        }
        let (rows, tail) = b.split_at_mut(end);
        super::ik::inverse(
            rows,
            tail[..3].try_into().unwrap(),
            tail[3..6].try_into().unwrap(),
            &mut tail[6..6 + n],
        )
    })
}
#[no_mangle]
pub extern "C" fn solve_pose(links: usize, n: usize, yaw_only: bool) -> bool {
    if links > 258 || n > 16 {
        return false;
    }
    DATA.with_borrow_mut(|b| {
        let end = links * super::ik::LINK;
        if b.len() < end + 10 + n {
            return false;
        }
        let (rows, tail) = b.split_at_mut(end);
        super::ik::solve(
            rows,
            tail[..3].try_into().unwrap(),
            tail[3..6].try_into().unwrap(),
            tail[6..10].try_into().unwrap(),
            &mut tail[10..10 + n],
            yaw_only,
        )
    })
}
#[no_mangle]
pub extern "C" fn check_joints(n: usize) -> usize {
    DATA.with_borrow(|b| {
        if n > super::MAX_OUTPUTS || b.len() < 3 * n {
            return usize::MAX;
        }
        super::check(&b[..2 * n], &b[2 * n..3 * n])
    })
}
#[no_mangle]
pub extern "C" fn expand(size: usize) -> usize {
    DATA.with_borrow_mut(|b| {
        if size > b.len() {
            return 0;
        }
        let Ok(out) = super::batch(&b[..size]) else {
            return 0;
        };
        if out.len() > b.len() {
            return 0;
        }
        b[..out.len()].copy_from_slice(&out);
        out.len()
    })
}
#[no_mangle]
pub extern "C" fn velocity(n: usize, seconds: f64, first: bool) -> usize {
    DATA.with_borrow_mut(|b| {
        if n > super::MAX_OUTPUTS || b.len() < n * 3 {
            return usize::MAX;
        }
        if let Some((i, ratio)) =
            super::trajectory::excess(&b[..n], &b[n..2 * n], &b[2 * n..3 * n], seconds, first)
        {
            b[0] = ratio;
            return i + 1;
        }
        0
    })
}

// Camera input: two RGBA images. Output overwrites the input with little-endian
// u16 depth, followed by up to 24 region rows of six u32 values each.
use super::depth::{self, PIXELS};
thread_local! { static FRAME: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) }; }
#[no_mangle]
pub extern "C" fn frame_buffer() -> *mut u8 {
    FRAME.with_borrow_mut(|f| {
        f.resize(PIXELS * 8, 0);
        f.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn analyze_depth(near: f64, far: f64) -> usize {
    FRAME.with_borrow_mut(|f| {
        if f.len() != PIXELS * 8 {
            return 0;
        }
        let depth = depth::decode(&f[PIXELS * 4..], near, far);
        let rows = depth::regions(&f[..PIXELS * 4], &depth);
        for (v, dst) in depth.into_iter().zip(f.chunks_exact_mut(2)) {
            dst.copy_from_slice(&v.to_le_bytes());
        }
        for (v, dst) in rows
            .iter()
            .flatten()
            .zip(f[PIXELS * 2..].chunks_exact_mut(4))
        {
            dst.copy_from_slice(&v.to_le_bytes());
        }
        rows.len()
    })
}
