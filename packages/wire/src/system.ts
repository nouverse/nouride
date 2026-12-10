/**
 * What the System page reads: what the machine is using, and the data folder to read.
 *
 * A figure nothing on the machine says is `null`, never 0: a page that drew 0 would say "none in use" where the
 * truth is "this install cannot tell".
 */

export interface SystemOverview {
  version: string;
  /** Seconds since the daemon started. */
  uptimeSeconds: number;
  /** The cores this install may run on, a container's limit counted. */
  cores: number;
  memory: {
    /** Nouride's own process, in bytes. */
    daemonBytes: number;
    /**
     * What the agents' commands hold together, and what they may hold where a cgroup of their own caps them. With no
     * such group it is what the daemon's own processes hold, summed, and `maxBytes` is null. Null where neither is read.
     */
    commands: { usedBytes: number; maxBytes: number | null } | null;
    /** In use of what Nouride may use: its container's or its service's own count where a limit is set, the machine's otherwise. */
    usedBytes: number | null;
    /** What there is to use: that limit, or the machine's memory. */
    totalBytes: number | null;
    /** Whether `totalBytes` is a limit set for Nouride here, below the machine's memory. */
    limited: boolean;
    /** The machine's own memory, where it says. */
    machineBytes: number | null;
  };
  /** The disk the data folder is on: in a container, its volume. */
  disk: { totalBytes: number; freeBytes: number } | null;
  /** Where the data folder is, as the machine names it. */
  folder: string;
}

/** How large the data folder is, by what is in it. Measured in the background, since a large folder takes a while. */
export interface SystemFolderSizes {
  state: "measuring" | "ready" | "unavailable";
  /** When the sizes below were measured, in milliseconds; null before the first measure has ended. */
  measuredAt: number | null;
  totalBytes: number | null;
  /** The folder's own entries, largest first. What is left out of Files is counted in the total and not named here. */
  entries: { name: string; bytes: number; kind: "folder" | "file" }[];
}

export interface SystemFileEntry {
  name: string;
  /** Its path under the data folder, `/` between its parts: what a listing or an opening of it is asked by. */
  path: string;
  kind: "folder" | "file";
  /** A file's size in bytes; null for a folder. */
  sizeBytes: number | null;
  /** When it was last changed, in milliseconds; null when the system will not say. */
  modifiedAt: number | null;
  /** Why a file does not open, where it does not. */
  closed?: "database";
  /** Set where an admin may delete it from the page: an agent's work, a chat's attachment, a tool's kept output, a job's log. */
  removable?: true;
}

/** Where the agents' workspace is among Nouride's files, as a listing's path; null where it is kept outside them. */
export interface SystemWorkspace {
  path: string | null;
}

export interface SystemFolderListing {
  path: string;
  entries: SystemFileEntry[];
  /** Entries past the ones listed. */
  more: number;
  /** Whether anything here is left out: credentials and secrets are not listed. */
  leftOut: boolean;
  /** Set where the path asked for is a file and not a folder: that file, and no entries. */
  file?: SystemFileEntry;
  /** Whether files may be uploaded into this folder, and why not where they may not. Absent from a daemon before it. */
  upload?: { ok: true } | { ok: false; why: string };
}

/** What a file of credentials would make, read for the person before anything is stored: names only, never a value. */
export interface SecretImportRead {
  kind: "env" | "file";
  /** Each secret it makes: the key (or the file) it is from, its line, its name, and whether the store has that name. */
  items: { key: string; line: number | null; name: string; exists: boolean; /** Why the store would not take this name. */ badName?: string }[];
  /** Lines refused, each by its number and why, never what it held. */
  refused: { line: number; why: string }[];
  notes: string[];
}

/** A file of credentials imported. */
export interface SecretImportDone {
  ok: true;
  imported: string[];
  replaced: string[];
  /** Names the store had, kept as they were: Skip, or no answer. */
  skipped: string[];
  /** Where it came from could not be said on them: the file's name looked like a credential. */
  fieldsLeft: boolean;
  note: string;
  plain: string;
}

/** A file put into the workspace from Files. */
export interface SystemFileUploaded {
  ok: true;
  path: string;
  bytes: number;
  /** A file of that name was there, and the person asked to replace it. */
  replaced: boolean;
}

/**
 * Why a path is not listed, opened, downloaded or deleted. The last three are a download's and a delete's alone:
 * `masked`, words in it look like a credential; `kept`, it is Nouride's own and not an admin's to delete here;
 * `in-use`, a running mission or job is working there.
 */
export type SystemFileRefusal = "outside" | "missing" | "left-out" | "not-a-folder" | "a-folder" | "database" | "masked" | "kept" | "in-use";

export interface SystemFileOpened {
  entry: SystemFileEntry;
  /**
   * `text`: its words are in `text`. `picture`, `video`, `audio`: fetched as that, and drawn or played in the page.
   * `pdf`: opened by the browser in a tab of its own. `other`: not something a page shows, and downloaded.
   */
  kind: "text" | "picture" | "video" | "audio" | "pdf" | "other";
  text?: string;
  /** Whether `text` is only the file's beginning. */
  truncated?: boolean;
  /** Whether something that looked like a credential was masked in `text`. A file like that is not downloaded. */
  masked?: boolean;
}

/** What a delete would take, for the question asked before it: how many files, and how much of the disk. */
export interface SystemFileWeight {
  entry: SystemFileEntry;
  /** The files in it, itself counted where it is one. */
  files: number;
  /** Whether there are more files than were counted. */
  more: boolean;
  /** What it takes on disk; null where that could not be measured. */
  bytes: number | null;
  /** Set where it is a link: the link is what goes, and what it leads to stays. */
  link?: true;
}

/** `POST /artifacts/ids`: how many text elements of an artifact were given an id to be edited by. */
export interface ArtifactIds {
  ok: true;
  given: number;
  note: string;
  plain: string;
}

/** `POST /artifacts/edit`: the elements saved, by id, and whether their lines reached `changes.jsonl`. */
export interface ArtifactSaved {
  ok: true;
  saved: string[];
  logged: boolean;
  note: string;
  plain: string;
}

/** `GET /artifacts/check`: what the engine's check found in an artifact. Findings, never a refusal. */
export interface ArtifactChecked {
  ok: true;
  textElements: number;
  findings: string[];
  note: string;
  plain: string;
}

/**
 * `GET /artifacts/about`: an artifact's name for a person (its `<title>`, null where it has none) and a hash of its
 * bytes, which changes with each write: the card under a reply names it, and its open page loads again on a change.
 */
export interface ArtifactAbout {
  ok: true;
  title: string | null;
  sha256: string;
}

/** `POST /artifacts/link`: an artifact's page, as a link where the dashboard has a public address, and its path always. */
export interface ArtifactLink {
  ok: true;
  /** Null where `[dashboard] public_url` is not set. */
  link: string | null;
  page: string;
  agent: string;
  path: string;
  given: number;
  textElements: number;
  findings: string[];
  note: string;
  plain: string;
}

/** `GET`/`PUT /sessions/:id/artifact`: the artifact a conversation points at, or none, and the agent's to switch to. */
export interface ActiveArtifact {
  path: string | null;
  /** Its folder's name under `artifacts/`, else the file's. */
  name: string | null;
  /** The artifact's page on the dashboard, under `/dashboard`. */
  page: string | null;
  choices: { path: string; name: string }[];
}
