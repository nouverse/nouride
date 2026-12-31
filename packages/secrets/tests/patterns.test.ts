/**
 * The registry, held to its own rows: each rule takes its examples — that rule and not another, the value exact —
 * and nothing takes a near-miss or ordinary chat. What redaction masks is checked against the same rows.
 */

import { describe, expect, test } from "bun:test";
import { SECRET_PATTERNS } from "../src/patterns.ts";
import { plausibleSecret } from "../src/plausible.ts";
import { redact } from "../src/redact.ts";
import { sample } from "../src/rule.ts";
import { findSecrets } from "../src/scan.ts";

describe("the registry", () => {
  test("a token that Markdown slants or thickens is one, and the middle of a longer word is none", () => {
    const token = sample("ghp_", 36);
    const found = (text: string) => findSecrets(text, "ingress").map(({ value }) => value);
    for (const form of ["_@_", "__@__", "**_@_**", "Use _@_, then."]) expect([form, found(form.replace("@", token))]).toEqual([form, [token]]);
    for (const form of ["my_@", "@_old", "x-@"]) expect([form, found(form.replace("@", token))]).toEqual([form, []]);
  });

  test("ids are unique and kebab-case, and every rule is global with an example", () => {
    const ids = SECRET_PATTERNS.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of SECRET_PATTERNS) {
      expect(rule.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(rule.pattern.flags).toContain("g");
      expect(rule.examples.length).toBeGreaterThan(0);
    }
  });

  for (const rule of SECRET_PATTERNS) {
    test(`${rule.id} takes its examples, value exact — in its own reader and in redaction's`, () => {
      const modes = rule.tier === "eager" ? (["eager"] as const) : (["ingress", "eager"] as const);
      for (const example of rule.examples) {
        for (const mode of modes) {
          const found = findSecrets(example.text, mode);
          expect({ mode, found: found.map((match) => [match.pattern.id, match.value]) }).toEqual({ mode, found: [[rule.id, example.value]] });
        }
      }
    });
  }

  test("nothing takes a near-miss from a message", () => {
    const misses = SECRET_PATTERNS.flatMap((rule) => (rule.nearMisses ?? []).map((text) => ({ rule: rule.id, text })));
    expect(misses.length).toBeGreaterThan(30);
    for (const miss of misses) {
      expect({ ...miss, found: findSecrets(miss.text, "ingress").map((match) => match.pattern.id) }).toEqual({ ...miss, found: [] });
    }
  });
});

/** Messages people send an agent, none of which holds a credential — and each of which a careless rule would cut. */
const ORDINARY = [
  "Run `kubectl rollout restart deployment/api` and wait for the pods.",
  "tolong cek kenapa deploy kemarin gagal, log nya ada di /var/log/nouride",
  "token budget per turn sekarang 128000, naikin ke 200000 ya",
  "the access token expired yesterday, can you refresh it?",
  "lupa password wifi kantor, minta tolong reset dong",
  "Password policy: at least 12 characters, one digit, one symbol.",
  'api_key = "nougate"',
  'exec_secrets = ["github_token", "openai_main"]',
  "[providers.main]\napi_key = \"openai_main\"\nmodel = \"gpt-5\"",
  "const token = process.env.GITHUB_TOKEN ?? '';",
  "export OPENAI_API_KEY=$OPENAI_API_KEY",
  "password: z.string().min(12).max(128)",
  "def login(username: str, password: str) -> Token:",
  "curl -H \"Authorization: Bearer $TOKEN\" https://api.github.com/user",
  "git checkout 3f9a1c2b7d4e5f60718293a4b5c6d7e8f9012345 -- src/index.ts",
  "id event 123e4567-e89b-12d3-a456-426614174000 gagal diproses",
  "kirim ke budi@example.com sama https://example.com/docs?page=2",
  "jalankan `nouride secrets set nougate` lalu restart",
  "pip install scikit-learn sk-video && python train.py",
  "branch sk-hynix-memory-prices-2025 udah di-merge belum?",
  "versi sekarang v0.7.16, token sudah dirotasi minggu lalu",
  "SECRET_KEY=change-me-in-production",
  "the bearer of this letter is my colleague",
  "Basic authentication is disabled on this endpoint.",
  "meeting jam 10:30:45 tanggal 2026-10-18 di ruang 4B",
  "token listrik 1234 5678 9012 3456 7890 sudah masuk",
];

describe("ordinary chat", () => {
  test("loses nothing on the way in", () => {
    for (const text of ORDINARY) {
      expect({ text, found: findSecrets(text, "ingress").map((match) => `${match.pattern.id}: ${match.value}`) }).toEqual({ text, found: [] });
    }
  });
});

describe("findSecrets", () => {
  test("where two rules claim one value, the surer and more specific one wins", () => {
    const github = sample("ghp_", 36);
    const [header] = findSecrets(`curl -H "Authorization: Bearer ${github}"`, "ingress");
    expect(header?.pattern.id).toBe("github-token");
    const [inUrl] = findSecrets(`git clone https://x-access-token:${github}@github.com/org/repo.git`, "ingress");
    expect(inUrl?.pattern.id).toBe("github-token");
    const [assigned] = findSecrets(`GITHUB_TOKEN=${github}`, "ingress");
    expect([assigned?.pattern.id, assigned?.value]).toEqual(["github-token", github]);
  });

  test("every credential in a message, in order", () => {
    const openai = sample("sk-proj-", 100, "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    const telegram = `${sample("", 10, "0123456789")}:AA${sample("", 33)}`;
    const text = `ini key openai ${openai}\ndan bot token ${telegram}\npassword: Hunter2024!`;
    expect(findSecrets(text, "ingress").map((match) => match.value)).toEqual([openai, telegram, "Hunter2024!"]);
  });

  test("a vendor's format wins over a rule that would take more — the value held is the token, not the sentence's full stop", () => {
    const github = sample("ghp_", 36);
    const found = findSecrets(`token: ${github}.`, "ingress");
    expect(found.map((match) => [match.pattern.id, match.value])).toEqual([["github-token", github]]);
  });

  test("a value turned down is looked into: a token in a URL that is itself no secret", () => {
    // The URL is what `WEBHOOK_TOKEN_URL` holds, and a URL is not a credential; the token in its query string is — and
    // short enough that only `token=` assigning it says so.
    const found = findSecrets("WEBHOOK_TOKEN_URL=https://hooks.example.com/in?token=k3y9x2m7", "ingress");
    expect(found.map((match) => [match.pattern.id, match.value])).toEqual([["assigned-secret", "k3y9x2m7"]]);
  });

  test("a git SHA stays in a message and goes from a draft", () => {
    const sha = sample("", 40, "0123456789abcdef");
    expect(findSecrets(`revert ${sha}`, "ingress")).toEqual([]);
    expect(findSecrets(`revert ${sha}`, "eager").map((match) => match.pattern.id)).toEqual(["long-hex"]);
  });

  test("a private key cut inside a line leaves nothing of that line, and a word after a key is no line of it", () => {
    const lines = `-----BEGIN PRIVATE KEY-----\n${sample("MIIEvQ", 58)}\n${sample("", 64)}`;
    const cut = sample("Q7", 13);
    for (let kept = 2; kept <= cut.length; kept += 1) {
      for (const end of ["", "…", " …", "..."]) expect(redact(`${lines}\n${cut.slice(0, kept)}${end}`).text).toBe(`[redacted:private-key]${end}`);
      expect(redact(`{"key":"${lines.replaceAll("\n", "\\n")}\\n${cut.slice(0, kept)}…`).text).toBe('{"key":"[redacted:private-key]…');
    }
    for (const after of ["\nThanks", "\nthanks", "\nOK", "\nQ7 is the next one", "\n\nQ7"]) expect(redact(`${lines}${after}`).text).toBe(`[redacted:private-key]${after}`);
  });

  test("a private key is one secret, not a key and a run of hex inside it", () => {
    const key = `-----BEGIN OPENSSH PRIVATE KEY-----\n${sample("", 64, "0123456789abcdef")}\n-----END OPENSSH PRIVATE KEY-----`;
    expect(findSecrets(key, "eager").map((match) => match.pattern.id)).toEqual(["private-key"]);
  });
});

describe("a text made to be slow to look through", () => {
  /** The quickest of five goes, for a machine that is busy with something else; what is far too slow is not tried again. */
  const took = (look: () => unknown): number => {
    const once = () => {
      const began = performance.now();
      look();
      return performance.now() - began;
    };
    let best = once();
    for (let more = 4; more > 0 && best >= 200 && best <= 2_000; more -= 1) best = Math.min(best, once());
    return best;
  };

  /** What a rule looks for, whole, cut short, and up to the credential, in a row or with a long run of something after it. */
  const madeOf = (rule: (typeof SECRET_PATTERNS)[number], size: number): string[] => {
    const pieces = rule.examples.flatMap(({ text, value }) => [text, text.slice(0, -1), text.slice(0, text.indexOf(value)), text.slice(0, 24), value.slice(0, 8)]).filter(Boolean);
    const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
    return pieces.flatMap((piece) => [fill(piece), fill(`${piece} `), ...["a", "a-", "a.", " ", "\n"].map((run) => piece + fill(run))]);
  };

  // From short to long, and no further than the first that is slow: what grows with the square or the cube of a text's
  // length is seen at a length where it still ends.
  const SIZES = [2_000, 8_000, 32_000, 128_000, 400_000];

  test("is not: no rule goes over what it has read again and again", () => {
    const slow: string[] = [];
    for (const rule of SECRET_PATTERNS) {
      const text = SIZES.flatMap((size) => madeOf(rule, size)).find((made) => took(() => made.match(rule.pattern)) > 200);
      if (text) slow.push(`${rule.id}: ${text.length} characters of ${JSON.stringify(text.slice(0, 40))}`);
    }
    expect(slow).toEqual([]);
    // Each look has its own limit above; all of them together, on a busy machine, take longer than a test is given.
  }, 60_000);

  test("is not, whatever it repeats", () => {
    const units = ["a", "A", "1", "-", " ", "\n", ".", ":", "=", "/", "'", '"', "%", "a.", "a-", "A-", "a ", "a=", "a:", "a1", "%41", "://", "X-Key-", "X-Key: ", "token=", "Bearer ", "http://a:", "eyJ", "|", "| ", "|\n", "--|\n", "| password | x |\n", "|:--|\n| token |\n", "token is ", "token ", "curl ", "mysql ", "docker login ", "name: token\n", "login: a/", "*", "\\"];
    const slow = SIZES.flatMap((size) => units.map((unit) => unit.repeat(size / unit.length))).find((text) => took(() => findSecrets(text, "eager")) > 1_000);
    expect(slow?.slice(0, 40)).toBeUndefined();
  }, 60_000);

  test("is not with a quote opened and never closed, over and over", () => {
    const units = ['password="', "password='aaaaaaaa", 'PASSWORD="a ', 'PASSWORD="', `TOKEN="${"a ".repeat(200)}`, "A_TOKEN", 'SECRET="aaaaaa,'];
    for (const unit of units) {
      const text = unit.repeat(Math.ceil(200_000 / unit.length));
      expect({ unit: unit.slice(0, 20), slow: took(() => findSecrets(text, "eager")) > 200 }).toEqual({ unit: unit.slice(0, 20), slow: false });
    }
  });

  test("is not as a long row of commands: each is looked at up to the next", () => {
    const rule = SECRET_PATTERNS.find(({ id }) => id === "password-of-a-command")!;
    for (const program of ["curl ", "mysql ", "redis-cli ", "docker login "]) {
      const row = program.repeat(Math.ceil(400_000 / program.length));
      const look = () => took(() => row.match(rule.pattern));
      expect({ program, slow: Math.min(look(), look()) > 40 }).toEqual({ program, slow: false });
    }
  });

  test("is not as a table with a title as long as a page, which is read once and not for every row", () => {
    const text = `| ${"token.".repeat(10_000)} |\n|--|\n${"|x\n".repeat(20_000)}`;
    expect(took(() => findSecrets(text, "eager"))).toBeLessThan(500);
  });

  test("is not as the heads of private keys with nothing in them", () => {
    const rule = SECRET_PATTERNS.find(({ id }) => id === "private-key")!;
    const text = "-----BEGIN PRIVATE KEY-----\nVersion: ".repeat(7_000);
    const look = () => took(() => text.match(rule.pattern));
    expect(Math.min(look(), look())).toBeLessThan(200);
  });

  test("is not with a credential in every word", () => {
    const text = Array.from({ length: 40_000 }, (_, n) => `password=Hunter${n}!x`).join(" ");
    let found = 0;
    expect(took(() => (found = findSecrets(text, "ingress").length))).toBeLessThan(1_500);
    expect(found).toBe(40_000);
  });
});

describe("what a value named as a secret has to look like", () => {
  test("a credential", () => {
    for (const value of ["Hunter2024!", "a8f5f167f44f4964e6c998dee827110c", "Rumah#2024", "p4ss-w0rd", "123e4567-e89b-12d3-a456-426614174000", "Zq9xW2vB_nM4kL8p"]) {
      expect({ value, plausible: plausibleSecret(value) }).toEqual({ value, plausible: true });
    }
  });

  test("not a word, a name, a reference, a path, a number or code", () => {
    for (const value of ["expired", "openai_main", "your-secret-key", "TokenType", "e2e_saved_token", "AWS_S3_BUCKET", "openai-v2", "${API_KEY}", "$TOKEN", "%TOKEN%", "<your-key>", "{{ secrets.KEY }}", "xxxxxxxx", "********", "./secrets/token", "/run/secrets/db", "https://example.com/x", "budi@example.com", "12345678", "2026-10-18", "192.0.2.10:3000", "v1.2.3-beta", "process.env.TOKEN", "getenv(KEY", "z.string().min(8"]) {
      expect({ value, plausible: plausibleSecret(value) }).toEqual({ value, plausible: false });
    }
  });
});

describe("redact", () => {
  test("keeps what names a secret and where it lives; only the value goes", () => {
    const out = redact(`DB_PASSWORD="hunter2hunter2"\ngit clone https://gading:s3cr3tpw@git.example.com/repo.git\nAuthorization: Bearer ${sample("", 32)}`);
    expect(out.text).toBe(
      'DB_PASSWORD="[redacted:assigned-secret]"\ngit clone https://gading:[redacted:url-credentials]@git.example.com/repo.git\nAuthorization: Bearer [redacted:bearer-token]',
    );
    expect(out.hits).toEqual(["assigned-secret", "url-credentials", "bearer-token"]);
  });

  test("a quoted value goes whole, up to its closing quote", () => {
    const text = `DB_PASSWORD="Tr0ub4dor,Horse9!"\npassword: 'Kp9;vQ2m#Lx7'\nDB_PASSWORD="my Secret pass 99!"\n{"token":"abc,123;DEF)","user":"budi"}`;
    const masked = `DB_PASSWORD="[redacted:assigned-secret]"\npassword: '[redacted:assigned-secret]'\nDB_PASSWORD="[redacted:assigned-secret]"\n{"token":"[redacted:assigned-secret]","user":"budi"}`;
    for (const mode of ["ingress", "eager"] as const) expect(redact(text, mode).text).toBe(masked);
  });

  test("a value that is not quoted ends where it did, and a quote that is never closed opens nothing", () => {
    expect(redact("password=Abcd1234,EfGh5678").text).toBe("password=[redacted:assigned-secret],EfGh5678");
    expect(redact("getToken(token=Zq9xW2vB7nM4)", "ingress").text).toBe("getToken(token=[redacted:assigned-secret])");
    expect(redact('password="abcDEF123,xyz', "ingress").text).toBe('password="abcDEF123,xyz');
  });

  test("takes what a message keeps: a weak password assigned, a loose sk- name, long hex", () => {
    const out = redact(`password=hunter\nsk-this-is-a-kebab-name-2025\n${sample("", 40, "0123456789abcdef")}`);
    expect(out.text).toBe("password=[redacted:assigned-secret]\n[redacted:api-key]\n[redacted:long-hex]");
  });

  test("read as a message is (`ingress`), a git SHA a person names stays, and a credential goes all the same", () => {
    const sha = sample("", 40, "0123456789abcdef");
    const words = `Go on from ${sha}, and push with token: Zq9xW2vB7nM4`;
    expect(redact(words, "ingress")).toEqual({ text: `Go on from ${sha}, and push with token: [redacted:assigned-secret]`, hits: ["assigned-secret"] });
    expect(redact(words).text).not.toContain(sha);
  });

  test("a bare key is masked: `password=`, `token:` and `api_key` name a secret on their own", () => {
    // The rule used to need something before the word — `DB_PASSWORD` was masked and `password` was not.
    expect(redact("password=s3cr3t-value").text).toBe("password=[redacted:assigned-secret]");
    expect(redact("token: abc123def456").text).toBe("token: [redacted:assigned-secret]");
    expect(redact('api_key = "Zq9xW2vB7nM4"').text).toBe('api_key = "[redacted:assigned-secret]"');
  });

  test("a token with a percent-escape in it is masked whole, not up to the `%`", () => {
    // A client that escapes `+`, `/` and `=` sends `%2B`, `%2F` and `%3D`: one token, whose tail used to stay in the row.
    const escaped = `${sample("", 14)}%2B${sample("", 9)}%2F${sample("", 7)}%3D`;
    expect(redact(`curl -H "Authorization: Bearer ${escaped}" https://api.example.com/user`).text).toBe(
      'curl -H "Authorization: Bearer [redacted:bearer-token]" https://api.example.com/user',
    );
    expect(redact(`X-Api-Key: ${escaped}`).text).toBe("X-Api-Key: [redacted:bearer-token]");
    expect(findSecrets(`Authorization: Bearer ${escaped}`, "ingress").map((match) => match.value)).toEqual([escaped]);
  });

  test("a percent sign that escapes nothing ends a token, as a sentence's does", () => {
    expect(redact("Bearer plan-is-now-at-50%-off-for-teams").text).toBe("Bearer [redacted:bearer-token]%-off-for-teams");
    expect(findSecrets("Basic plan-is-now-at-50%-off-for-teams", "ingress")).toEqual([]);
  });

  test("text with nothing in it comes back as it was", () => {
    const text = "Run `kubectl rollout restart deployment/api` and wait for the pods.";
    expect(redact(text)).toEqual({ text, hits: [] });
  });
});
