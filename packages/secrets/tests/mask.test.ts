import { describe, expect, test } from "bun:test";
import { containsSecret, maskSecrets, SecretMasker } from "../src/mask.ts";

const env = { GITHUB_TOKEN: "ghp_abc123:xyz", NOURIDE_CREDENTIALS_DIR: "/data/credentials", PIN: "1234" };

describe("maskSecrets", () => {
  test("replaces the raw, base64 and URL-encoded forms of an injected value", () => {
    const b64 = Buffer.from("ghp_abc123:xyz").toString("base64");
    const out = maskSecrets(`token=ghp_abc123:xyz\nAuthorization: Basic ${b64}\n?t=ghp_abc123%3Axyz`, env);
    expect(out).not.toContain("ghp_abc123");
    expect(out).not.toContain(b64);
    expect(out.match(/\[REDACTED:GITHUB_TOKEN\]/g)?.length).toBe(3);
  });

  test("leaves paths and values too short to be credentials alone", () => {
    expect(maskSecrets("see /data/credentials, pin 1234", env)).toBe("see /data/credentials, pin 1234");
  });

  test("the start of a value is masked as the value — a print that stops short still printed the secret", () => {
    // `echo "${KEY:0:10}..."` on a live box: the whole value never appeared, so exact matching let the
    // part that is secret through.
    const key = { NOUGATE: "sk-nou-3A0b9F2kQ7xL1mZ8" };
    expect(maskSecrets(`NOUGATE env: ${key.NOUGATE.slice(0, 10)}...`, key)).toBe("NOUGATE env: [REDACTED:NOUGATE]...");
    expect(maskSecrets(`cut at ${key.NOUGATE.slice(0, 15)}`, key)).toBe("cut at [REDACTED:NOUGATE]");
  });

  test("what is masked already stays as it is, also where a value stands in its own secret's name", () => {
    const named = { "bench-mock_api_key": "bench-mock", GITHUB_TOKEN: env.GITHUB_TOKEN };
    const once = maskSecrets(`bench-mock_api_key store, ${env.GITHUB_TOKEN}`, named);
    expect(once).toBe("[REDACTED:bench-mock_api_key]_api_key store, [REDACTED:GITHUB_TOKEN]");
    expect(maskSecrets(once, named)).toBe(once);
    expect(containsSecret(once, named)).toBe(false);
    // Only a marker of its own: the value inside anything that merely looks like one is masked.
    expect(maskSecrets("[REDACTED:bench-mock]", named)).toBe("[REDACTED:[REDACTED:bench-mock_api_key]]");
  });

  test("but not a fixed prefix: seven characters are what every key of that kind starts with", () => {
    const key = { NOUGATE: "sk-nou-3A0b9F2kQ7xL1mZ8" };
    expect(maskSecrets("keys look like sk-nou-…", key)).toBe("keys look like sk-nou-…");
  });
});

describe("masking a stream", () => {
  const env = { API_TOKEN: "ghp_abcdefghijklmnop", SHORT: "abc" };
  const text = `start ${env.API_TOKEN} middle ${Buffer.from(env.API_TOKEN).toString("base64")} cut ${env.API_TOKEN.slice(0, 10)}, end ghp_abc`;

  /** Feed `text` in pieces cut at `cuts` and join what comes out. */
  const streamed = (cuts: number[]) => {
    const masker = new SecretMasker(env);
    let out = "";
    let from = 0;
    for (const cut of [...cuts, text.length]) {
      out += masker.push(text.slice(from, cut));
      from = cut;
    }
    return out + masker.end();
  };

  test("a value split across two chunks is still masked, wherever the split falls", () => {
    // The whole reason the masker holds text back. Every cut position is tried, because the one that
    // matters is whichever lands inside the value.
    const whole = maskSecrets(text, env);
    expect(whole).not.toContain(env.API_TOKEN);
    for (let cut = 0; cut <= text.length; cut += 1) {
      expect(streamed([cut])).toBe(whole);
    }
  });

  test("one character at a time gives the same answer as the whole text", () => {
    expect(streamed(Array.from({ length: text.length }, (_, i) => i))).toBe(maskSecrets(text, env));
  });

  test("a prefix of a value that never completes is released untouched at the end", () => {
    // `ghp_abc` at the tail looks like the start of the token until the stream ends. Holding it forever
    // would lose output; masking it would redact text that is not a secret.
    expect(streamed([text.length - 3])).toEndWith("end ghp_abc");
  });

  test("the start of a value at the very end of the stream is masked when the stream ends", () => {
    const masker = new SecretMasker(env);
    const out = masker.push(`last ${env.API_TOKEN.slice(0, 12)}`);
    expect(out).toBe("last ");
    expect(masker.end()).toBe("[REDACTED:API_TOKEN]");
  });

  test("with nothing to mask, text passes straight through with nothing held", () => {
    const masker = new SecretMasker({});
    expect(masker.push("abc")).toBe("abc");
    expect(masker.end()).toBe("");
  });
});

describe("a value that starts as every URL or path does", () => {
  test("is masked whole only: its start is no secret, and every later URL or path shares it", () => {
    const env = { TMP_SECRET_DB: "postgres://postgres:Hunter2024x@10.0.0.3:5432/app", TMP_SECRET_HOME: "/home/gading/projects" };
    expect(maskSecrets("see postgres://app:other@db:5432/x and /home/gading/notes", env)).toBe("see postgres://app:other@db:5432/x and /home/gading/notes");
    expect(maskSecrets("DB is postgres://postgres:Hunter2024x@10.0.0.3:5432/app", env)).toBe("DB is [REDACTED:TMP_SECRET_DB]");
  });

  test("anything else still loses its start — a slice of a token is a leak", () => {
    expect(maskSecrets("first ten: ghp_abcdef12", { TOKEN: "ghp_abcdef1234567890abcdef" })).toBe("first ten: [REDACTED:TOKEN]");
  });
});

/** Not a real key: signs of every kind, so that each way of writing it down changes it. */
const KEY = "Zq8-the/key+that=is~saved-91";
/** In a conversation, where the start of a value alone is not enough. */
const said = (text: string, known: Record<string, string> = { DEPLOY: KEY }) => maskSecrets(text, known, { whole: true });

describe("what a value is written down as", () => {
  const spaced = (hex: string, bytes: number) => hex.match(new RegExp(`.{1,${bytes * 2}}`, "g"))!.join(" ");
  const hex = Buffer.from(KEY).toString("hex");

  test("base64 of it, whatever was encoded with it: the letters that are its own go, in either alphabet", () => {
    for (const before of ["", "u", "me", "user:", "a longer name:"])
      for (const after of ["", "\n", "&next=1"])
        for (const alphabet of ["base64", "base64url"] as const) {
          const text = Buffer.from(before + KEY + after).toString(alphabet);
          const masked = said(`Authorization: Basic ${text}`);
          expect(masked, `${before}|${after}`).toContain("[REDACTED:DEPLOY]");
          // What is left is of the letters around it, and at most two of its own.
          const left = masked.replace("Authorization: Basic ", "").split("[REDACTED:DEPLOY]");
          expect(left).toHaveLength(2);
          expect(Buffer.from(left[0]!, alphabet).toString().slice(before.length).length, `${before}|${after}`).toBeLessThanOrEqual(2);
          expect(left[1]!.length, `${before}|${after}`).toBeLessThanOrEqual(Math.ceil((after.length * 4) / 3) + 4);
        }
  });

  test("hex, in small letters and capitals, in one run and as `od` and `xxd` print it", () => {
    expect(said(`it is ${hex}.`)).toBe("it is [REDACTED:DEPLOY].");
    expect(said(`it is ${hex.toUpperCase()}.`)).toBe("it is [REDACTED:DEPLOY].");
    const od = [KEY.slice(0, 16), KEY.slice(16)].map((line) => ` ${spaced(Buffer.from(line).toString("hex"), 1)}\n`).join("");
    expect(said(od).replaceAll(" ", "")).toBe("[REDACTED:DEPLOY]\n[REDACTED:DEPLOY]\n");
    const xxd = [KEY.slice(0, 16), KEY.slice(16)].map((line, n) => `000000${n}0: ${spaced(Buffer.from(line).toString("hex"), 2)}  ${line}\n`).join("");
    expect(said(xxd).replaceAll(" ", "")).toBe("00000000:[REDACTED:DEPLOY][REDACTED:DEPLOY]\n00000010:[REDACTED:DEPLOY][REDACTED:DEPLOY]\n");
  });

  test("percent-encoded, by each rule in use for which signs are and with either hex", () => {
    const pass = "p@ss w0rd!*'(x)~9Kd";
    const ways = ["p%40ss%20w0rd!*'(x)~9Kd", "p%40ss%20w0rd%21%2A%27%28x%29~9Kd", "p%40ss%20w0rd%21%2a%27%28x%29~9Kd", "p%40ss+w0rd%21*%27%28x%29%7E9Kd"];
    for (const way of ways) expect(said(`?p=${way}&n=1`, { db_password: pass }), way).toBe("?p=[REDACTED:db_password]&n=1");
    expect(said("?k=Zq8-the%2fkey%2bthat%3dis~saved-91")).toBe("?k=[REDACTED:DEPLOY]");
    // Its first letter lost, and still one marker and not a piece of it between two.
    expect(said("?k=q8-the%2Fkey%2Bthat%3Dis~saved-91")).toBe("?k=[REDACTED:DEPLOY]");
  });

  test("as JSON has it, its quotes, line ends and `&` escaped", () => {
    const pass = 'say "hi" & go\nK9';
    expect(said(JSON.stringify({ pass }), { db_password: pass })).toBe('{"pass":"[REDACTED:db_password]"}');
    expect(said('{"pass":"say \\"hi\\" \\u0026 go\\nK9"}', { db_password: pass })).toBe('{"pass":"[REDACTED:db_password]"}');
  });

  test("a value stored with a line's end is known without it", () => {
    expect(said(`it is ${KEY}, and so on`, { DEPLOY: `${KEY}\n` })).toBe("it is [REDACTED:DEPLOY], and so on");
  });

  test("an ordinary value is known in each of them too, and by a line of a long one", () => {
    const words = "the-orders-of-a-small-bakery-in-bandung-and-its-two-sisters-by-the-sea";
    const known = { TMP_SECRET_0123456789AB: words };
    for (const text of [words, Buffer.from(words).toString("hex"), Buffer.from(words).toString("base64")]) expect(said(`x ${text} y`, known)).toBe("x [REDACTED:TMP_SECRET_0123456789AB] y");
    const wrapped = Buffer.from(`${words} and more`).toString("base64").replace(/.{76}/g, "$&\n");
    expect(said(wrapped, known)).toStartWith("[REDACTED:TMP_SECRET_0123456789AB]");
  });
});

describe("a piece of a value", () => {
  test("eight characters of one a program made up are that value's alone, wherever they stand in it", () => {
    for (const piece of [KEY.slice(1), KEY.slice(8), KEY.slice(0, 14), KEY.slice(14), KEY.slice(3, 15)]) expect(said(`it is ${piece}`), piece).toBe("it is [REDACTED:DEPLOY]");
    expect(said(`${KEY.slice(0, 14)}\n${KEY.slice(14)}`)).toBe("[REDACTED:DEPLOY]\n[REDACTED:DEPLOY]");
    expect(said(`it is ${KEY.slice(3, 10)}`)).toBe(`it is ${KEY.slice(3, 10)}`);
  });

  test("a word in a made-up value is a word, and so is what every key of a kind begins with", () => {
    const known = {
      live: "nouride-live-8Kd92jfLs02QmZx7",
      anthropic: "sk-ant-api03-Zq9xW2vB7nM4kL8pR3sT6uY1aD5fG0hJ",
      image: "ghcr.io/bakery/till:1.4.0@sha256:9f2c1e7ab04d5836",
      // The first two parts of a signed token say what it is for: the third is what it is worth.
      token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MiIsInJvbGUiOiJhbm9uIn0.Q2x3vT9kLm4Zp8Rw1Yb6Nc0Hs5",
    };
    for (const text of ["nouride-live is up", "a key begins with sk-ant-api03-", "ghcr.io/bakery/till:1.4.0 runs", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MiIsInJvbGUiOiJhbm9uIn0.another"]) expect(said(text, known), text).toBe(text);
    expect(said("live-8Kd92jfLs02 sk-ant-api03-Zq9xW2vB7 vT9kLm4Zp8Rw", known)).toBe("[REDACTED:live] [REDACTED:anthropic] [REDACTED:token]");
  });

  test("a short hash is in any long list of them: of a value in hex digits, twelve", () => {
    const known = { TMP_SECRET_0123456789AB: "4be1c09f7a3d52e86b10f4c7d92a35e80c617bd4" };
    expect(said("4be1c09f7a3 fix: a crumb", known)).toBe("4be1c09f7a3 fix: a crumb");
    expect(said("4be1c09f7a3d fix: a crumb", known)).toBe("[REDACTED:TMP_SECRET_0123456789AB] fix: a crumb");
  });

  test("a piece of an ordinary value is ordinary text: a name, a version, a model, a host", () => {
    const ordinary = ["bakery-prod-2026", "ghcr.io/bakery/till:1.4.0-rc4", "claude-haiku-4-5-20251001", "arn:aws:iam::123456789012:role/deploy", "till-worker-01.bakery.lan", "till@bakery-482913.iam.gserviceaccount.com", "2026-12-28T14:45:25Z", "--max-old-space-size=4096", "setMentionActiveAgain", "readFileStreamWriteQueue"];
    for (const value of ordinary) {
      const known = { TMP_SECRET_0123456789AB: value };
      expect(said(`x ${value} y`, known), value).toBe("x [REDACTED:TMP_SECRET_0123456789AB] y");
      for (const piece of [value.slice(1), value.slice(0, -1), value.slice(0, 12)]) expect(said(`x ${piece} y`, known), piece).toBe(`x ${piece} y`);
    }
  });

  test("a password somebody thought of is known by its name: most of it goes, a word of it stays", () => {
    const known = { db_password: "correct-horse-battery-staple", smtp_pass: "Bakery2024!Bandung" };
    expect(said("orrect-horse-battery-staple, akery2024!Bandung", known)).toBe("[REDACTED:db_password], [REDACTED:smtp_pass]");
    expect(said("the horse-battery of Bandung", known)).toBe("the horse-battery of Bandung");
    // The same under a name that says nothing of the kind.
    expect(said("orrect-horse-battery-staple", { password_file: known.db_password })).toBe("orrect-horse-battery-staple");
  });
});

describe("a value of several parts", () => {
  test("an address gives up who signs in, and stays one: its host and its scheme are no secret", () => {
    const known = { database_url: "postgres://till:p%40ss-9Kd2@db.bakery.lan:5432/orders" };
    expect(said("till:p%40ss-9Kd2 or p@ss-9Kd2 at postgres://db.bakery.lan:5432/orders", known)).toBe("till:[REDACTED:database_url] or [REDACTED:database_url] at postgres://db.bakery.lan:5432/orders");
    expect(said(`Basic ${Buffer.from("till:p@ss-9Kd2").toString("base64")}`, known)).toContain("[REDACTED:database_url]");
    expect(said("clone with ghs_Zq9xW2vB7nM4kL8p", { remote: "https://ghs_Zq9xW2vB7nM4kL8p@github.com/bakery/till.git" })).toBe("clone with [REDACTED:remote]");
    expect(said("the postgres user", { database_url: "postgres://postgres:postgres@db:5432/x" })).toBe("the postgres user");
  });

  test("a key's lines go one by one, and what every key begins with stays", () => {
    const lines = ["MC4CAQAwBQYDK2VwBCIEIFh2N3kLm9Qp0Rs1Tu2Vw3Xy4Za5Bc6De7Fg8Hi9Jk0", "q7Wm3Zx9Ty2Lb5Vn8Kc4Rd1Sf6Gh0Jp"];
    const tls = `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----\n`;
    for (const known of [{ tls }, { tls: JSON.stringify({ type: "service_account", private_key: tls }) }]) {
      expect(said(`-----BEGIN PRIVATE KEY-----\n${lines[0]}\n`, known)).toBe("-----BEGIN PRIVATE KEY-----\n[REDACTED:tls]\n");
      expect(said(`{"k":"${lines[1]}\\n"}`, known)).toBe('{"k":"[REDACTED:tls]\\n"}');
      expect(said("MC4CAQAwBQYDK2VwBCIEIA and service_account", known)).toBe("MC4CAQAwBQYDK2VwBCIEIA and service_account");
    }
    expect(maskSecrets("-----BEGIN CERTIFICATE-----", { tls })).toBe("-----BEGIN CERTIFICATE-----");
  });

  test("settings in a row give up the made-up ones", () => {
    const known = { storage: "AccountName=bakerytill;AccountKey=Zq9xW2vB7nM4kL8pR3sT6uY1aD5fG0hJ==;EndpointSuffix=core.windows.net" };
    expect(said("Zq9xW2vB7nM4kL8pR3sT6uY1aD5fG0hJ on core.windows.net of bakerytill", known)).toBe("[REDACTED:storage] on core.windows.net of bakerytill");
  });
});

describe("the credentials looked for", () => {
  test("are those of the moment: one added to the same set counts at the next text", () => {
    const known: Record<string, string> = { DEPLOY: KEY };
    expect(said("till-Zq9xW2vB7nM4", known)).toBe("till-Zq9xW2vB7nM4");
    known.TILL = "till-Zq9xW2vB7nM4";
    expect(said("till-Zq9xW2vB7nM4", known)).toBe("[REDACTED:TILL]");
    known.TILL = "till-Aa1Bb2Cc3Dd4";
    expect(said("till-Zq9xW2vB7nM4 till-Aa1Bb2Cc3Dd4", known)).toBe("till-Zq9xW2vB7nM4 [REDACTED:TILL]");
  });

  test("may be called one name for a reader their own would tell too much", () => {
    const known = { STRIPE_LIVE: KEY, TILL: `${KEY}-and-more-7Yx` };
    expect(maskSecrets(`${KEY} ${known.TILL}`, known, { whole: true, as: "secret" })).toBe("[REDACTED:secret] [REDACTED:secret]");
  });

  test("a text made to be slow to look through is not", () => {
    const began = performance.now();
    for (const [value, text] of [
      [`${"a".repeat(10_000)}b`, "a".repeat(200_000)],
      ["a1".repeat(5_000), "a1".repeat(100_000)],
      ["-".repeat(20_000), Buffer.from("-".repeat(150_000)).toString("base64")],
    ] as const)
      said(text, { K: value, L: KEY });
    expect(performance.now() - began).toBeLessThan(10_000);
  });
});

describe("a stream of what is no whole value", () => {
  const streamed = (text: string, cuts: number[], known: Record<string, string> = { DEPLOY: KEY }) => {
    const masker = new SecretMasker(known, { whole: true });
    let out = "";
    for (const [n, cut] of cuts.entries()) out += masker.push(text.slice(cuts[n - 1] ?? 0, cut));
    return out + masker.push(text.slice(cuts.at(-1) ?? 0)) + masker.end();
  };

  test("each way of writing it down is masked as in one piece, wherever the split falls, but for three letters", () => {
    const texts = [Buffer.from(`user:${KEY}`).toString("base64"), Buffer.from(KEY).toString("hex"), encodeURIComponent(KEY).replace(/%../g, (code) => code.toLowerCase())];
    for (const text of texts) {
      const whole = said(`x ${text} y`);
      expect(whole).toContain("[REDACTED:DEPLOY]");
      for (let cut = 0; cut <= text.length + 4; cut += 1) {
        const out = streamed(`x ${text} y`, [cut]);
        expect(out.length - whole.length, `${text} at ${cut}`).toBeLessThanOrEqual(3);
        expect(out.match(/\[REDACTED/g), `${text} at ${cut}`).toHaveLength(1);
      }
    }
  });

  test("a piece split between two shows seven characters at most, and has one marker", () => {
    const text = `x ${KEY.slice(1)} y`;
    for (let cut = 0; cut <= text.length; cut += 1) {
      const out = streamed(text, [cut]);
      expect(out, `at ${cut}`).toMatch(/^x .{0,7}\[REDACTED:DEPLOY\] y$/);
    }
    expect(streamed(text, Array.from({ length: text.length }, (_, n) => n + 1))).toMatch(/^x .{0,7}\[REDACTED:DEPLOY\] y$/);
  });
});
