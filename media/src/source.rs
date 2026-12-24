use std::{error::Error, process::Command};

#[derive(Clone, Copy)]
pub struct Size {
    pub width: usize,
    pub height: usize,
}

/// * `output` - ffmpeg options for the result
/// * `input` - ffmpeg options for reading the file
///
/// Returns one byte of sRGB brightness per pixel, cropped to fill the size.
pub fn decode(
    path: &str,
    Size { width, height }: Size,
    output: &[&str],
    input: &[&str],
) -> Result<Vec<u8>, Box<dyn Error>> {
    let filter = format!(
        "scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos,crop={width}:{height},format=gray"
    );
    let result = Command::new("ffmpeg")
        .args(["-v", "error"])
        .args(input)
        .args(["-i", path, "-an", "-vf", &filter])
        .args(output)
        .args(["-f", "rawvideo", "-"])
        .output()?;
    match result.status.success() {
        true => Ok(result.stdout),
        false => Err(String::from_utf8_lossy(&result.stderr).into()),
    }
}
