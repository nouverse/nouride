//! `put --under`: stdin into a new file inside a tree, as whoever runs it, for a person's upload into the workspace.
//!
//! The folder is reached from `--under` one part at a time, never following a link, so a link planted in the tree
//! (`shared/x -> ../../data`) or a folder swapped for one between the daemon's check and this write leads nowhere. It
//! must be the writer's own (`st_uid == geteuid`), read on the folder opened and not on its name. The file is written
//! beside its name under a temp of its own and put in place relative to the same folder: a new name by `linkat`, which
//! fails if the name appeared meanwhile, so "never replaced without asking" holds in the write itself; a replace by
//! `renameat`, and only over a regular file. The file at the name is never opened, so a hard link planted there cannot
//! carry the bytes into another inode. No mode with setuid, setgid or sticky.
//!
//! `--if-sha256 <hex>`, with `--replace`: the file at the name is read and hashed just before the new one is moved in,
//! and nothing is moved unless it is still the file the daemon read, so a write of the agent's in between is kept.
//!
//! Exit codes: 0 written; 17 the name is there and `--replace` was not given (or what is there is no regular file);
//! 18 the file at the name is not the one `--if-sha256` names; 1 anything else, said on stderr.

use std::ffi::CString;
use std::io::{self, Read};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::path::Path;

use crate::fsafe;

/// What the daemon asks to write.
pub struct Under {
    pub under: std::path::PathBuf,
    /// The folder under `under`, by its parts; empty for `under` itself.
    pub at: Vec<u8>,
    pub name: Vec<u8>,
    pub mode: u32,
    /// A group the new file is given, which the writer is in: `nr-agents` in `shared/`.
    pub group: Option<String>,
    pub replace: bool,
    pub max_bytes: u64,
    /// With `replace`: the hash the file at the name must still have.
    pub if_sha256: Option<[u8; 32]>,
}

pub const EXISTS: i32 = 17;
pub const CHANGED: i32 = 18;

pub fn put_under(ask: &Under) -> i32 {
    match write(ask) {
        Ok(()) => 0,
        Err(Refused::Exists) => EXISTS,
        Err(Refused::Changed) => CHANGED,
        Err(Refused::Io(err)) => {
            eprintln!("nouride-run: put --under: {err}");
            1
        }
    }
}

enum Refused {
    Exists,
    Changed,
    Io(io::Error),
}

impl From<io::Error> for Refused {
    fn from(err: io::Error) -> Self {
        Refused::Io(err)
    }
}

fn invalid(why: &str) -> Refused {
    Refused::Io(io::Error::new(io::ErrorKind::InvalidInput, why.to_string()))
}

/// One part of a path: not empty, not `.` or `..`, no `/`, `\`, NUL or control character, at most 255 bytes.
pub fn one_part(part: &[u8]) -> bool {
    !part.is_empty()
        && part != b"."
        && part != b".."
        && part.len() <= 255
        && !part
            .iter()
            .any(|b| *b == b'/' || *b == b'\\' || *b < 0x20 || *b == 0x7f)
}

/// One folder in `dir`, by name, with no link followed: a descriptor to look up through (`O_PATH`), which needs only
/// the right to pass through it, as the writer has for the folders above its tree and not the right to read them.
fn pass_at(dir: RawFd, name: &[u8]) -> io::Result<OwnedFd> {
    let name = fsafe::cstr(name)?;
    let fd = unsafe {
        libc::openat(
            dir,
            name.as_ptr(),
            libc::O_PATH | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
        )
    };
    Ok(unsafe { OwnedFd::from_raw_fd(fsafe::check(fd)?) })
}

/// `walk`, for `get --under`: the reason as the system said it.
pub fn walk_dir(under: &Path, at: &[u8]) -> io::Result<OwnedFd> {
    match walk(under, at) {
        Ok(dir) => Ok(dir),
        Err(Refused::Io(err)) => Err(err),
        Err(_) => Err(io::Error::from_raw_os_error(libc::EINVAL)),
    }
}

/// The folder asked for, from `/` through `under` and down `at`, one part at a time with no link followed, and none
/// missing: nothing is made here. Opened at the end to be read and written in.
fn walk(under: &Path, at: &[u8]) -> Result<OwnedFd, Refused> {
    if !under.is_absolute() {
        return Err(invalid("not an absolute path"));
    }
    let root = unsafe { libc::open(c"/".as_ptr(), libc::O_PATH | libc::O_DIRECTORY | libc::O_CLOEXEC) };
    let mut dir = unsafe { OwnedFd::from_raw_fd(fsafe::check(root)?) };
    for component in under.components() {
        match component {
            std::path::Component::RootDir => continue,
            std::path::Component::Normal(name) => {
                dir = pass_at(dir.as_raw_fd(), std::os::unix::ffi::OsStrExt::as_bytes(name))?
            }
            _ => return Err(invalid("a path with . or ..")),
        }
    }
    if !at.is_empty() {
        for part in at.split(|b| *b == b'/') {
            if !one_part(part) {
                return Err(invalid(
                    "a folder's path with an empty part, . or .., or a character no name holds",
                ));
            }
            dir = pass_at(dir.as_raw_fd(), part)?;
        }
    }
    let opened = unsafe {
        libc::openat(
            dir.as_raw_fd(),
            c".".as_ptr(),
            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_CLOEXEC,
        )
    };
    Ok(unsafe { OwnedFd::from_raw_fd(fsafe::check(opened)?) })
}

fn fstat(fd: RawFd) -> io::Result<libc::stat> {
    let mut st: libc::stat = unsafe { std::mem::zeroed() };
    fsafe::check(unsafe { libc::fstat(fd, &mut st) })?;
    Ok(st)
}

fn group_id(name: &str) -> io::Result<libc::gid_t> {
    let c = fsafe::cstr(name.as_bytes())?;
    let found = unsafe { libc::getgrnam(c.as_ptr()) };
    if found.is_null() {
        return Err(io::Error::new(io::ErrorKind::NotFound, format!("no group {name}")));
    }
    Ok(unsafe { (*found).gr_gid })
}

/// A temp name of its own beside the file: the writer's pid and a count, a leading dot so a listing passes it over.
fn temp_name(name: &[u8], n: u32) -> Vec<u8> {
    let mut temp = b".".to_vec();
    temp.extend_from_slice(&name[..name.len().min(200)]);
    temp.extend_from_slice(format!(".put-{}-{n}", std::process::id()).as_bytes());
    temp
}

/// A temp a killed `put` left in this folder: its writer's pid is no process any more.
fn sweep(dir: RawFd) {
    let Ok(names) = fsafe::entries(dir) else { return };
    for name in names {
        let text = String::from_utf8_lossy(&name);
        let Some(at) = text.rfind(".put-") else { continue };
        if !text.starts_with('.') {
            continue;
        }
        let pid: Option<i32> = text[at + 5..].split('-').next().and_then(|pid| pid.parse().ok());
        let Some(pid) = pid else { continue };
        let gone = unsafe { libc::kill(pid, 0) } < 0 && io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH);
        if gone {
            if let Ok(c) = CString::new(name) {
                unsafe { libc::unlinkat(dir, c.as_ptr(), 0) };
            }
        }
    }
}

fn write(ask: &Under) -> Result<(), Refused> {
    if !one_part(&ask.name) {
        return Err(invalid(
            "a file's name is one part: no /, \\, NUL or control character, not . or .., at most 255 bytes",
        ));
    }
    if ask.mode & !0o777 != 0 {
        return Err(invalid("a mode with setuid, setgid or sticky"));
    }
    if ask.if_sha256.is_some() && !ask.replace {
        return Err(invalid("--if-sha256 is for a replace"));
    }
    let dir = walk(&ask.under, &ask.at)?;
    let st = fstat(dir.as_raw_fd())?;
    if !fsafe::is_dir(&st) || st.st_uid != unsafe { libc::geteuid() } {
        return Err(Refused::Io(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the folder is not the writer's own",
        )));
    }
    let gid = ask.group.as_deref().map(group_id).transpose()?;
    sweep(dir.as_raw_fd());
    let name = fsafe::cstr(&ask.name)?;
    // What is at the name, the link itself where it is one: a new name refuses anything there, a replace anything but a
    // regular file. Held again by the write: `linkat` refuses a name that appears meanwhile.
    match fsafe::stat_at(dir.as_raw_fd(), &ask.name) {
        Ok(there) if !ask.replace || there.st_mode & libc::S_IFMT != libc::S_IFREG => return Err(Refused::Exists),
        Ok(_) => {}
        Err(err) if err.raw_os_error() == Some(libc::ENOENT) => {}
        Err(err) => return Err(err.into()),
    }
    let mut n = 0u32;
    let (temp, file) = loop {
        let temp = fsafe::cstr(&temp_name(&ask.name, n))?;
        let fd = unsafe {
            libc::openat(
                dir.as_raw_fd(),
                temp.as_ptr(),
                libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o600,
            )
        };
        if fd >= 0 {
            break (temp, unsafe { OwnedFd::from_raw_fd(fd) });
        }
        let err = io::Error::last_os_error();
        if err.raw_os_error() != Some(libc::EEXIST) || n > 16 {
            return Err(err.into());
        }
        n += 1;
    };
    let written = fill(&file, ask, gid)
        .and_then(|()| still(dir.as_raw_fd(), &name, ask.if_sha256))
        .and_then(|()| place(dir.as_raw_fd(), &temp, &name, ask.replace));
    // The temp goes either way: after a `linkat` the file has its name too, after a `renameat` it is gone already.
    unsafe { libc::unlinkat(dir.as_raw_fd(), temp.as_ptr(), 0) };
    written
}

/// Stdin into the temp, at most `max_bytes`, its group and mode set on the descriptor, on the disk before it is named.
fn fill(file: &OwnedFd, ask: &Under, gid: Option<libc::gid_t>) -> Result<(), Refused> {
    let mut out = unsafe { std::fs::File::from_raw_fd(file.as_raw_fd()) };
    let copied = io::copy(&mut io::stdin().lock().take(ask.max_bytes + 1), &mut out);
    // The descriptor is the caller's: this `File` must not close it.
    std::mem::forget(out);
    if copied? > ask.max_bytes {
        return Err(invalid("larger than it may be"));
    }
    if let Some(gid) = gid {
        fsafe::check(unsafe { libc::fchown(file.as_raw_fd(), u32::MAX, gid) })?;
    }
    fsafe::check(unsafe { libc::fchmod(file.as_raw_fd(), ask.mode & 0o777) })?;
    fsafe::check(unsafe { libc::fsync(file.as_raw_fd()) })?;
    Ok(())
}

/// The file at the name is still the one hashed `want`, read through no link; nothing asked, nothing to hold.
fn still(dir: RawFd, name: &CString, want: Option<[u8; 32]>) -> Result<(), Refused> {
    let Some(want) = want else { return Ok(()) };
    let fd = unsafe {
        libc::openat(
            dir,
            name.as_ptr(),
            libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC,
        )
    };
    if fd < 0 {
        return Err(Refused::Changed);
    }
    let mut file = std::fs::File::from(unsafe { OwnedFd::from_raw_fd(fd) });
    let mut hash = crate::sha256::Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    if hash.finish() != want {
        return Err(Refused::Changed);
    }
    Ok(())
}

/// The temp under its name, relative to the folder: a new one by `linkat`, a replace by `renameat`.
fn place(dir: RawFd, temp: &CString, name: &CString, replace: bool) -> Result<(), Refused> {
    if replace {
        fsafe::check(unsafe { libc::renameat(dir, temp.as_ptr(), dir, name.as_ptr()) })?;
        return Ok(());
    }
    if unsafe { libc::linkat(dir, temp.as_ptr(), dir, name.as_ptr(), 0) } < 0 {
        let err = io::Error::last_os_error();
        return Err(if err.raw_os_error() == Some(libc::EEXIST) {
            Refused::Exists
        } else {
            err.into()
        });
    }
    Ok(())
}
