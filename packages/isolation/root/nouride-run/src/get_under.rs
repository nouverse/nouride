//! `get --under`: files inside a tree read as whoever runs it, for the daemon to show an agent's artifact as the agent
//! itself could read it, and no more. Each path is reached from `--under` one folder at a time with no link followed
//! (the walk `put --under` uses), and the file at the end is opened with `O_NOFOLLOW`: a link the agent flips into
//! another agent's folder or the daemon's data at the right moment leads nowhere. Regular files only.
//!
//! The answer on stdout, a frame per path in the order asked: `ok <length>\n` and the bytes, or `no <why>\n` where why
//! is `missing`, `not-a-file`, `too-large` or `refused` (a link, no right to it, a name no path holds). `--max-bytes`
//! counts every file read together. Exit 0 once every frame is written; 2 for arguments it cannot take.

use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::path::PathBuf;

use crate::{fsafe, put_under};

pub struct Get {
    pub under: PathBuf,
    /// Each file by its path under `under`, its parts joined with `/`.
    pub paths: Vec<Vec<u8>>,
    pub max_bytes: u64,
}

pub fn get_under(ask: &Get) -> i32 {
    let stdout = io::stdout();
    let mut out = stdout.lock();
    let mut left = ask.max_bytes;
    for path in &ask.paths {
        let written = match read_one(ask, path, left) {
            Ok(bytes) => {
                left -= bytes.len() as u64;
                out.write_all(format!("ok {}\n", bytes.len()).as_bytes())
                    .and_then(|()| out.write_all(&bytes))
            }
            Err(why) => out.write_all(format!("no {why}\n").as_bytes()),
        };
        if written.is_err() {
            return 1;
        }
    }
    if out.flush().is_err() {
        return 1;
    }
    0
}

fn why_of(err: &io::Error) -> &'static str {
    match err.raw_os_error() {
        Some(libc::ENOENT) => "missing",
        _ => "refused",
    }
}

fn read_one(ask: &Get, path: &[u8], left: u64) -> Result<Vec<u8>, &'static str> {
    let (at, name) = match path.iter().rposition(|b| *b == b'/') {
        Some(cut) => (&path[..cut], &path[cut + 1..]),
        None => (&path[..0], path),
    };
    if !put_under::one_part(name) {
        return Err("refused");
    }
    let dir = put_under::walk_dir(&ask.under, at).map_err(|err| why_of(&err))?;
    let name = fsafe::cstr(name).map_err(|_| "refused")?;
    let fd = unsafe {
        libc::openat(
            dir.as_raw_fd(),
            name.as_ptr(),
            libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC,
        )
    };
    if fd < 0 {
        return Err(why_of(&io::Error::last_os_error()));
    }
    let file = unsafe { OwnedFd::from_raw_fd(fd) };
    let mut st: libc::stat = unsafe { std::mem::zeroed() };
    if unsafe { libc::fstat(file.as_raw_fd(), &mut st) } < 0 || st.st_mode & libc::S_IFMT != libc::S_IFREG {
        return Err("not-a-file");
    }
    if st.st_size as u64 > left {
        return Err("too-large");
    }
    let mut bytes = Vec::with_capacity(st.st_size as usize);
    let mut reader = std::fs::File::from(file);
    // Read to `left` and one byte past it: a file that grew since its size was read is still held to the count.
    (&mut reader)
        .take(left + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "refused")?;
    if bytes.len() as u64 > left {
        return Err("too-large");
    }
    Ok(bytes)
}
