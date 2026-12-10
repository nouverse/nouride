//! `get --under`, against the real binary, as whoever runs the tests: an artifact's files read as the agent could read
//! them, from the folder down with no link followed, regular files only, every file counted against one size; and
//! `put --if-sha256`, which replaces only the file the daemon read.

#![cfg(target_os = "linux")]

use std::fs;
use std::io::Write;
use std::os::unix::fs::symlink;
use std::path::PathBuf;
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_nouride-run");

struct Tree {
    root: PathBuf,
}

impl Tree {
    fn new(name: &str) -> Tree {
        let root = std::env::temp_dir().join(format!("nr-get-under-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("agent/artifacts/site")).unwrap();
        fs::create_dir_all(root.join("other")).unwrap();
        fs::write(root.join("agent/artifacts/site/index.html"), b"<h1>Hi</h1>").unwrap();
        fs::write(root.join("agent/artifacts/site/logo.png"), b"\x89PNG....").unwrap();
        fs::write(root.join("other/secret.txt"), b"another agent's").unwrap();
        Tree { root }
    }
    fn under(&self) -> PathBuf {
        self.root.join("agent")
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

/// The frames `get` answers, each `Ok(bytes)` or `Err(why)`, and its exit code.
fn get(tree: &Tree, max: Option<u64>, paths: &[&str]) -> (Vec<Result<Vec<u8>, String>>, i32) {
    let mut cmd = Command::new(BIN);
    cmd.args(["get", "--under"]).arg(tree.under());
    if let Some(max) = max {
        cmd.args(["--max-bytes", &max.to_string()]);
    }
    let out = cmd.arg("--").args(paths).stderr(Stdio::null()).output().unwrap();
    let mut frames = vec![];
    let mut rest = &out.stdout[..];
    while !rest.is_empty() {
        let end = rest.iter().position(|b| *b == b'\n').unwrap();
        let head = String::from_utf8(rest[..end].to_vec()).unwrap();
        rest = &rest[end + 1..];
        if let Some(len) = head.strip_prefix("ok ") {
            let len: usize = len.parse().unwrap();
            frames.push(Ok(rest[..len].to_vec()));
            rest = &rest[len..];
        } else {
            frames.push(Err(head.strip_prefix("no ").unwrap().to_string()));
        }
    }
    (frames, out.status.code().unwrap())
}

#[test]
fn the_page_and_its_pictures_in_one_call_in_the_order_asked() {
    let tree = Tree::new("order");
    let (frames, code) = get(
        &tree,
        None,
        &[
            "artifacts/site/logo.png",
            "artifacts/site/index.html",
            "artifacts/site/gone.png",
        ],
    );
    assert_eq!(code, 0);
    assert_eq!(
        frames,
        vec![
            Ok(b"\x89PNG....".to_vec()),
            Ok(b"<h1>Hi</h1>".to_vec()),
            Err("missing".into())
        ]
    );
}

#[test]
fn no_link_is_followed_at_the_name_or_on_the_way() {
    let tree = Tree::new("links");
    symlink(
        tree.root.join("other/secret.txt"),
        tree.under().join("artifacts/site/flip.html"),
    )
    .unwrap();
    symlink(tree.root.join("other"), tree.under().join("artifacts/out")).unwrap();
    let (frames, _) = get(
        &tree,
        None,
        &[
            "artifacts/site/flip.html",
            "artifacts/out/secret.txt",
            "../other/secret.txt",
            "/etc/passwd",
            "artifacts//site/index.html",
        ],
    );
    assert_eq!(frames.len(), 5);
    for frame in &frames {
        assert!(
            matches!(frame, Err(why) if why == "refused" || why == "missing"),
            "{frame:?}"
        );
        assert!(!matches!(frame, Ok(bytes) if bytes == b"another agent's"));
    }
    assert_eq!(frames[0], Err("refused".into()));
}

#[test]
fn only_a_regular_file() {
    let tree = Tree::new("kinds");
    let fifo = std::ffi::CString::new(tree.under().join("artifacts/site/pipe").to_str().unwrap()).unwrap();
    assert_eq!(unsafe { libc_mkfifo(fifo.as_ptr(), 0o600) }, 0);
    let (frames, _) = get(&tree, None, &["artifacts/site/pipe", "artifacts/site"]);
    assert_eq!(frames, vec![Err("not-a-file".into()), Err("not-a-file".into())]);
}

extern "C" {
    #[link_name = "mkfifo"]
    fn libc_mkfifo(path: *const std::os::raw::c_char, mode: u32) -> i32;
}

#[test]
fn every_file_counts_against_one_size() {
    let tree = Tree::new("size");
    let (frames, _) = get(
        &tree,
        Some(12),
        &["artifacts/site/index.html", "artifacts/site/logo.png"],
    );
    assert_eq!(frames, vec![Ok(b"<h1>Hi</h1>".to_vec()), Err("too-large".into())]);
}

/// `put --under --replace --if-sha256` on the page: its exit code.
fn put_if(tree: &Tree, sha: &str, bytes: &[u8]) -> i32 {
    let mut child = Command::new(BIN)
        .args(["put", "--under"])
        .arg(tree.under())
        .args([
            "--at",
            "artifacts/site",
            "--name",
            "index.html",
            "--replace",
            "--mode",
            "644",
            "--if-sha256",
            sha,
        ])
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let _ = child.stdin.take().unwrap().write_all(bytes);
    child.wait().unwrap().code().unwrap()
}

#[test]
fn a_replace_only_of_the_file_that_was_read() {
    let tree = Tree::new("ifsha");
    let page = tree.under().join("artifacts/site/index.html");
    let other = "00".repeat(32);
    let read = other.as_str();
    let real = {
        let out = Command::new("sha256sum").arg(&page).output().unwrap();
        String::from_utf8(out.stdout).unwrap()[..64].to_string()
    };
    assert_eq!(
        put_if(&tree, read, b"<h1>Hello</h1>"),
        18,
        "a hash that is not the file's moves nothing"
    );
    assert_eq!(fs::read(&page).unwrap(), b"<h1>Hi</h1>");
    assert_eq!(put_if(&tree, &real, b"<h1>Hello</h1>"), 0);
    assert_eq!(fs::read(&page).unwrap(), b"<h1>Hello</h1>");
    // The agent wrote in between: the hash the daemon holds is the old file's.
    assert_eq!(put_if(&tree, &real, b"<h1>Again</h1>"), 18);
    assert_eq!(fs::read(&page).unwrap(), b"<h1>Hello</h1>");
    let names: Vec<_> = fs::read_dir(tree.under().join("artifacts/site"))
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(names.len(), 2, "no temp left: {names:?}");
}

#[test]
fn a_link_flipped_a_thousand_times_never_serves_its_target() {
    let tree = Tree::new("flip");
    let site = tree.under().join("artifacts/site");
    fs::write(site.join("real.html"), b"<p>the page</p>").unwrap();
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let flipping = {
        let (site, secret, stop) = (site.clone(), tree.root.join("other/secret.txt"), stop.clone());
        std::thread::spawn(move || {
            for n in 0..1000 {
                // Swapped in by a rename, as an agent would: the name is always a file or a link, never missing.
                let next = site.join(format!(".next-{n}"));
                if n % 2 == 0 {
                    symlink(&secret, &next).unwrap();
                } else {
                    fs::copy(site.join("real.html"), &next).unwrap();
                }
                fs::rename(&next, site.join("flip.html")).unwrap();
            }
            stop.store(true, std::sync::atomic::Ordering::SeqCst);
        })
    };
    let mut tries = 0;
    loop {
        let (frames, _) = get(&tree, None, &["artifacts/site/flip.html"]);
        if let Some(Ok(bytes)) = frames.first() {
            assert_eq!(bytes, b"<p>the page</p>", "only the page itself is ever served");
        }
        tries += 1;
        if stop.load(std::sync::atomic::Ordering::SeqCst) && tries >= 20 {
            break;
        }
    }
    flipping.join().unwrap();
}
