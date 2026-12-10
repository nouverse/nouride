//! `put --under`, against the real binary, as whoever runs the tests: a person's upload into the workspace, written one
//! folder at a time from the tree's root with no link followed, never over a name without being asked, and never
//! through what is at the name. The one case that needs another user's folder runs only as root (the container).

#![cfg(target_os = "linux")]

use std::fs;
use std::io::Write;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const BIN: &str = env!("CARGO_BIN_EXE_nouride-run");

struct Tree {
    root: PathBuf,
}

impl Tree {
    fn new(name: &str) -> Tree {
        let root = std::env::temp_dir().join(format!("nr-put-under-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("tree/shared/reports")).unwrap();
        fs::create_dir_all(root.join("outside")).unwrap();
        fs::write(root.join("outside/data.db"), b"the daemon's own").unwrap();
        Tree { root }
    }
    fn under(&self) -> PathBuf {
        self.root.join("tree")
    }
    fn at(&self, rel: &str) -> PathBuf {
        self.root.join("tree").join(rel)
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

/// `put --under` with these arguments and this stdin: its exit code.
fn put(tree: &Tree, at: &str, name: &str, extra: &[&str], bytes: &[u8]) -> i32 {
    let mut child = Command::new(BIN)
        .args(["put", "--under"])
        .arg(tree.under())
        .args(["--at", at, "--name", name])
        .args(extra)
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    // A refusal before the read closes stdin first: a write to it then is no failure of the test.
    let _ = child.stdin.take().unwrap().write_all(bytes);
    child.wait().unwrap().code().unwrap()
}

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn lands_where_asked_as_its_writer_with_the_mode_asked_and_never_more() {
    let tree = Tree::new("lands");
    assert_eq!(put(&tree, "shared/reports", "laporan Q4 – final.pdf", &[], b"%PDF"), 0);
    let file = tree.at("shared/reports/laporan Q4 – final.pdf");
    assert_eq!(fs::read(&file).unwrap(), b"%PDF");
    let meta = fs::metadata(&file).unwrap();
    assert_eq!(meta.permissions().mode() & 0o7777, 0o664);
    assert_eq!(meta.uid(), unsafe { libc::geteuid() });
    // Into the root itself too, where the caller allows it; and no temp is left beside either.
    assert_eq!(put(&tree, "", "top.txt", &["--mode", "640"], b"x"), 0);
    assert_eq!(
        fs::metadata(tree.at("top.txt")).unwrap().permissions().mode() & 0o7777,
        0o640
    );
    assert_eq!(names(&tree.at("shared/reports")), vec!["laporan Q4 – final.pdf"]);
    // setuid, setgid and sticky are never a file's: refused, nothing written.
    for mode in ["4755", "2775", "1777"] {
        assert_eq!(put(&tree, "", "suid", &["--mode", mode], b"x"), 1, "{mode}");
    }
    assert!(!tree.at("suid").exists());
}

#[test]
fn a_name_there_is_not_replaced_without_asking_and_never_through_what_is_there() {
    let tree = Tree::new("exists");
    fs::write(tree.at("shared/a.txt"), b"first").unwrap();
    assert_eq!(put(&tree, "shared", "a.txt", &[], b"second"), 17);
    assert_eq!(fs::read(tree.at("shared/a.txt")).unwrap(), b"first");
    // Asked: replaced, as a new file at the name.
    assert_eq!(put(&tree, "shared", "a.txt", &["--replace"], b"second"), 0);
    assert_eq!(fs::read(tree.at("shared/a.txt")).unwrap(), b"second");
    // A link, a folder or a FIFO at the name: never replaced, even when asked, and the link's target untouched.
    std::os::unix::fs::symlink(tree.root.join("outside/data.db"), tree.at("shared/link")).unwrap();
    fs::create_dir(tree.at("shared/folder")).unwrap();
    let fifo = std::ffi::CString::new(tree.at("shared/fifo").into_os_string().into_encoded_bytes()).unwrap();
    assert_eq!(unsafe { libc::mkfifo(fifo.as_ptr(), 0o600) }, 0);
    for name in ["link", "folder", "fifo"] {
        assert_eq!(put(&tree, "shared", name, &["--replace"], b"x"), 17, "{name}");
    }
    assert_eq!(
        fs::read(tree.root.join("outside/data.db")).unwrap(),
        b"the daemon's own"
    );
    assert!(fs::symlink_metadata(tree.at("shared/link"))
        .unwrap()
        .file_type()
        .is_symlink());
}

#[test]
fn a_hard_link_at_the_name_carries_nothing_into_the_file_it_shares() {
    let tree = Tree::new("hardlink");
    fs::hard_link(tree.root.join("outside/data.db"), tree.at("shared/notes.txt")).unwrap();
    assert_eq!(put(&tree, "shared", "notes.txt", &["--replace"], b"overwritten?"), 0);
    // The entry was swapped; the inode it shared with the daemon's file was never opened for writing.
    assert_eq!(
        fs::read(tree.root.join("outside/data.db")).unwrap(),
        b"the daemon's own"
    );
    assert_eq!(fs::read(tree.at("shared/notes.txt")).unwrap(), b"overwritten?");
}

#[test]
fn the_name_that_appears_after_the_check_is_kept_the_write_itself_refuses() {
    let tree = Tree::new("race");
    let mut child = Command::new(BIN)
        .args(["put", "--under"])
        .arg(tree.under())
        .args(["--at", "shared", "--name", "late.txt"])
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    stdin.write_all(b"mine").unwrap();
    // `put` checked the name and is reading stdin: the name appears now, between its check and its write.
    let mut waited = 0;
    while !names(&tree.at("shared"))
        .iter()
        .any(|n| n.starts_with(".late.txt.put-"))
        && waited < 200
    {
        std::thread::sleep(std::time::Duration::from_millis(10));
        waited += 1;
    }
    fs::write(tree.at("shared/late.txt"), b"theirs").unwrap();
    drop(stdin);
    assert_eq!(child.wait().unwrap().code(), Some(17));
    assert_eq!(fs::read(tree.at("shared/late.txt")).unwrap(), b"theirs");
    assert_eq!(names(&tree.at("shared")), vec!["late.txt", "reports"]);
}

#[test]
fn nothing_leaves_the_tree_by_a_link_a_dot_dot_or_a_folder_that_is_not_there() {
    let tree = Tree::new("walk");
    std::os::unix::fs::symlink("../../outside", tree.at("shared/x")).unwrap();
    for (at, name) in [
        ("shared/x", "data.db"),
        ("shared/x", "new.txt"),
        ("shared/../../outside", "new.txt"),
        ("shared//reports", "a"),
        ("/etc", "a"),
        ("shared/missing", "a"),
        ("shared", "../escape"),
        ("shared", "a/b"),
        ("shared", ".."),
        ("shared", ""),
        ("shared", "bad\u{1}name"),
        ("shared", "bad\nname"),
    ] {
        assert_eq!(put(&tree, at, name, &["--replace"], b"escaped"), 1, "{at} {name}");
    }
    assert_eq!(names(&tree.root.join("outside")), vec!["data.db"]);
    assert_eq!(
        fs::read(tree.root.join("outside/data.db")).unwrap(),
        b"the daemon's own"
    );
    // A folder that is not there is not made.
    assert!(!tree.at("shared/missing").exists());
}

#[test]
fn past_its_size_nothing_is_left_and_a_temp_a_killed_put_left_is_swept() {
    let tree = Tree::new("size");
    assert_eq!(put(&tree, "shared", "big.bin", &["--max-bytes", "4"], b"12345"), 1);
    assert_eq!(names(&tree.at("shared")), vec!["reports"]);
    // A temp of a writer that is gone (no process has this pid), as a kill would leave it.
    fs::write(tree.at("shared/.old.txt.put-2147483646-0"), b"half").unwrap();
    assert_eq!(put(&tree, "shared", "ok.txt", &["--max-bytes", "4"], b"1234"), 0);
    assert_eq!(names(&tree.at("shared")), vec!["ok.txt", "reports"]);
}

#[test]
fn the_group_asked_for_is_the_new_files() {
    let tree = Tree::new("group");
    // As root (the container), a group that is not its own, so a file left on its writer's group is told apart.
    let gid = if unsafe { libc::geteuid() } == 0 {
        65534
    } else {
        unsafe { libc::getegid() }
    };
    let name = unsafe { std::ffi::CStr::from_ptr((*libc::getgrgid(gid)).gr_name) }
        .to_str()
        .unwrap()
        .to_string();
    assert_eq!(put(&tree, "shared", "g.txt", &["--group", &name], b"x"), 0);
    assert_eq!(fs::metadata(tree.at("shared/g.txt")).unwrap().gid(), gid);
    assert_eq!(
        put(&tree, "shared", "h.txt", &["--group", "no-such-group-here"], b"x"),
        1
    );
    assert!(!tree.at("shared/h.txt").exists());
}

#[test]
fn a_folder_that_is_not_the_writers_own_is_refused() {
    if unsafe { libc::geteuid() } != 0 {
        eprintln!("skipped: making another user's folder needs root (the container runs it)");
        return;
    }
    let tree = Tree::new("owner");
    let theirs = tree.at("shared/theirs");
    fs::create_dir(&theirs).unwrap();
    std::os::unix::fs::chown(&theirs, Some(65534), Some(65534)).unwrap();
    assert_eq!(put(&tree, "shared/theirs", "a.txt", &[], b"x"), 1);
    assert!(names(&theirs).is_empty());
}
