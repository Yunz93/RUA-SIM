// Keep the actuator calculation off the Tauri event loop. The input has no
// filesystem or network capability. Only little-endian f64 packets are accepted.
use tauri::ipc::{InvokeBody, Request, Response};

fn run(bytes: &[u8]) -> Result<Vec<u8>, &'static str> {
    if !bytes.len().is_multiple_of(8)
        || bytes.len() > 8 * (2 + rua_motion::MAX_OUTPUTS * (3 + rua_motion::MAX_BATCH))
    {
        return Err("invalid servo payload");
    }
    let packet: Vec<_> = bytes
        .chunks_exact(8)
        .map(|x| f64::from_le_bytes(x.try_into().unwrap()))
        .collect();
    Ok(rua_motion::batch(&packet)?
        .into_iter()
        .flat_map(f64::to_le_bytes)
        .collect())
}

#[tauri::command]
pub async fn servo_batch(request: Request<'_>) -> Result<Response, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected binary servo packet".into());
    };
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || run(&bytes))
        .await
        .map_err(|e| e.to_string())?
        .map(Response::new)
        .map_err(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn serializes_actuator_rows() {
        let input: Vec<_> = [1., 1., 0., -2., 0.5, 0.25, 0.5]
            .into_iter()
            .flat_map(f64::to_le_bytes)
            .collect();
        let expected: Vec<_> = [0., -0.5].into_iter().flat_map(f64::to_le_bytes).collect();
        assert_eq!(run(&input).unwrap(), expected);
        assert!(run(&input[1..]).is_err());
    }
}
