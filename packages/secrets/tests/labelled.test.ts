/**
 * What a text on its way somewhere is read for beside `NAME=value`: a password or a key as a coding app and the person
 * beside it write one, in Markdown, in a table, on a command line, in a manifest (`labelled.ts`, `tables.ts`). Each form
 * left whole what it held, so a session saved from another computer carried it here. And what stands after the same words
 * and is none.
 */

import { describe, expect, test } from "bun:test";
import { LABELLED } from "../src/labelled.ts";
import { redact } from "../src/redact.ts";
import { sample } from "../src/rule.ts";
import { findSecrets } from "../src/scan.ts";

const KEY = sample("", 16);

/** Each with `@` where the secret stands. */
const FORMS = [
  // Under a label, with the marks inside it or around it, and with the value marked.
  "**Password:** @",
  "**Password**: @",
  "- **Admin password:** `@`",
  "*Password:* @",
  "__Password:__ @",
  "`DB_PASSWORD`: `@`",
  "Password: **@**",
  "**token** = @",
  "**Kata sandi:** @",
  "**Password** (change it after the first login): `@`",
  "API key for staging: @",
  "password of staging = @",
  "Your API key:\n```bash\n@\n```",
  "<b>Password:</b> @",
  "<password>@</password>",
  "The WiFi password is @",
  "token → @",
  ":password => \"@\"",
  "ansible_ssh_pass: @",
  "pwd=@",
  "I signed in as `admin` with the password `@`, and it works.",
  "Login: admin / @",
  "Default login: `admin` / `@`",
  // A quote in a quote, once and twice.
  "{\\\"password\\\":\\\"@\\\"}",
  "{\\\\\\\"password\\\\\\\": \\\\\\\"@\\\\\\\"}",
  // In a table, by its column or by the cell before.
  "| User | Password |\n|------|:--------:|\n| admin | @ |",
  "| Service | API key | Notes |\n|---|---|---|\n| maps | `@` | old |",
  " user  | password \n-------+----------\n admin | @",
  "| Field | Value |\n|---|---|\n| Username | admin |\n| **Password** | @ |",
  "| Password | `@` |",
  // Given to a program.
  "curl -u admin:@ https://example.com",
  "curl https://example.com \\\n  -H 'Accept: text/plain' \\\n  --user 'admin:@'",
  "mysql -u root -p@ app",
  "mysqldump --password=@ app",
  "sshpass -p '@' ssh box",
  "redis-cli -h db -a @ ping",
  "docker login docker.io -u me -p @",
  "curl https://curl.example.com/get -o curl.zip -u me:@",
  "deploy --api-key @ --now",
  // A name and its value apart.
  "env:\n  - name: DB_PASSWORD\n    value: \"@\"",
  "[{\"name\": \"DB_PASSWORD\", \"value\": \"@\"}]",
  "machine example.com\n  login me\n  password @",
];

describe("a password or a key by the word for one", () => {
  test("is taken out however it is written, and nothing beside it", () => {
    const left = FORMS.flatMap((form) => {
      const { text } = redact(form.replace("@", KEY));
      // The marks right around it may go with it.
      const [before, after] = form.split("@").map((part, n) => part.replace(n === 0 ? /[*]+$/ : /^[*\\]+/, ""));
      return text.startsWith(before!) && text.endsWith(after!) && /\[redacted:[a-z-]+\]/.test(text) && !text.includes(KEY) ? [] : [{ form, text: text.replaceAll(KEY, "@") }];
    });
    expect(left).toEqual([]);
  });

  // What `openssl rand -hex 4` makes has the shape git cuts a commit's name to. A name lost is a small thing beside it.
  test("is taken out where it is a few hex digits, as a commit's short name is", () => {
    for (const value of ["9f3c2ab4", "4e1d08c7b2", "7a0b19cd5e3f"]) expect(FORMS.filter((form) => redact(form.replace("@", value)).text.includes(value))).toEqual([]);
  });

  test("is taken out of every row of a table, a word under a column of passwords too", () => {
    const table = `| User | Password | Role |\n|---|---|---|\n| admin | ${KEY} | owner |\n| sam | hunterhunter | reader |\n\nThe roles are | as they were | before.`;
    expect(redact(table).text).toBe("| User | Password | Role |\n|---|---|---|\n| admin | [redacted:assigned-secret] | owner |\n| sam | [redacted:assigned-secret] | reader |\n\nThe roles are | as they were | before.");
  });

  test("is a word too where a program takes one, or alone after its label", () => {
    for (const form of ["curl -u admin:@ https://example.com", "sshpass -p @ ssh box", "**Password:** @", "Password = `@`\nThen sign in."]) expect({ form, left: redact(form.replace("@", "hunterhunter")).text.includes("hunter") }).toEqual({ form, left: false });
  });

  test("a message a person sends is read by none of it: they may be asking about just that", () => {
    for (const form of FORMS.filter((one) => /^(?:\*|\||curl|mysql -|sshpass|redis|docker|deploy|I signed|Login)/.test(one))) expect({ form, found: findSecrets(form.replace("@", KEY), "ingress").map((match) => match.pattern.id) }).toEqual({ form, found: [] });
  });
});

/** As somebody tells it to an app, each with `@` where the password stands. */
const SENTENCES = [
  "passwordnya @ ya",
  "Password wifi-nya @, jangan disebar",
  "sandinya sekarang @",
  "ganti passwordnya jadi @",
  "udah gw ganti password wifi ke @",
  "The password is now @.",
  "the password for the router was @ until today",
  "I changed the password to @, tell the others",
  "username admin and password @",
  "user admin, pass @",
  "the router's login is admin / @.",
  "Log in with admin / @",
  "The credentials are `admin` / `@`",
  "masuk pakai budi@example.com / @",
];

/** What stands where the `@` is that is no address's. */
const put = (form: string, what: string) => form.replace(/(?<![a-z])@/, what);

describe("a password a sentence tells", () => {
  test("is taken out, and nothing around it", () => {
    for (const password of ["Rumah#2024", "Kopi-Tubruk-92", "rumahku2024!"]) {
      const told = SENTENCES.map((form) => redact(put(form, password)).text);
      expect(told).toEqual(SENTENCES.map((form) => put(form, "[redacted:assigned-secret]")));
    }
  });

  test("a message a person sends keeps it", () => {
    for (const form of SENTENCES) expect({ form, found: findSecrets(put(form, "Rumah#2024"), "ingress").map((match) => match.pattern.id) }).toEqual({ form, found: [] });
  });
});

const BY_ITS_WORD = new Set([...LABELLED.map((rule) => rule.id), "secret-in-a-table"]);

/** What a coding app writes all day about passwords, tokens and keys, with none in it. */
const ORDINARY = [
  "**Token usage:** 12,400 of 200,000, and 12.4k of it for the plan.",
  "Token usage: 12,345in/678out, token limit: 200k-in, and the auth key: Ctrl+K2.",
  "**Token refresh:** `src/auth/refresh.ts:42` renews it, then `refreshToken()` is called again.",
  "**Access token:** expires in 15 minutes. **Refresh token:** 30 days.",
  "The password is hashed with argon2id, and the token is signed with HS256.",
  "The password is not kept anywhere.",
  "- **Secret store:** packages/secrets/src/store.ts",
  "- **Credentials file:** `~/.aws/credentials`, read by `load-credentials.py`",
  "Tests pass: 3,363 of 3,366. The second pass → `dist/index.js`. It passed: Node22/Linux, Node24/macOS.",
  "We pass `status.data?.pass` on, and `{ pass: !isSkipped }`.",
  "Credentials fetched 04:53:00, token count at 05:10:22Z.",
  "The API key is read from `process.env.API_KEY`, never written down.",
  "tokenize = 'unicode61'",
  "Set `TOKEN=$DEPLOY_TOKEN`, or give it as `--token \"$DEPLOY_TOKEN\"`.",
  "Run `deploy --token <your-token>`; the secret is called `openai_main`.",
  "curl -u \"$USER:$PASS\" https://example.com",
  "sshpass -p \"$SSH_PASS\" ssh box, or curl -u admin:<password> https://example.com",
  "**Forgot your password:** https://example.com/reset\nThen sign in.",
  "mysql -h db -P 3306 -u root -p app",
  "docker run -p 8080:8080 app, after a docker login.",
  "| Token | Light | Dark |\n|---|---|---|\n| `--accent-500` | #0ea5e9 | #38bdf8 |",
  "| Name | Type | Notes |\n|---|---|---|\n| password | string | At least 8 characters |\n| token | string | Optional |",
  "| Password | Updated |\n|---|---|\n| unset | 2026-12-30 |",
  "ps aux | grep password | awk '{print $2}'",
  "cat ./password | sha256sum",
  "machine learning, then a login page and a password field",
  "Login: src/pages/login.tsx",
  "It runs with no secret LANG=C.UTF-8 and CLAUDE_TOKEN='' NOUGATE_KEY='' in its environment.",
  "`DELETE /secrets/:name/uses?agent=nova4` takes the secret from one agent.",
  "The password form: LoginForm.tsx:42, the account is described in docs/SPEC.md:1049:",
  "let pwd: libc::passwd = read();",
  "The credentials are in C:\\Users\\Budi\\.aws, the token in D:/Keys2/id.",
  "ssh -i /srv/agents/.credentials/id_ed25519_ci -o Conn…dItem D:\\projects\\Voice2\\voices",
  "ssh -i /srv/agents/.credentials/id_ed25519_ci -o Conn…older: Voice2/voices",
  // Where a sentence goes on after the word, and none is told.
  "passwordnya udah gw ganti kemarin, jadi login lagi aja",
  "The password is now kept in Settings-2, and the password TextField2 is gone.",
  "Pass the token to OAuth2-Client.v2, then the password to TLS1.3.",
  "Log in with Chrome / Firefox128, or sign in with OAuth2.0 / SAML2.0.",
  "Give the password minLength=8 next to the password Show/Hide button, with user 5 pass 3,363/3,366.",
  "I changed every password to pbkdf2-sha256.",
  "Sam has the password to Router-5G, dan password ke Router-5G ada di Nestor.",
  "The account page / Settings2 and the user stories / Sprint12 are done.",
  "Tests pass Node22/Linux, the password **TextField2** too, and user_id=42.",
];

describe("ordinary words about them", () => {
  test("stay", () => {
    for (const text of ORDINARY) {
      const found = findSecrets(text, "eager").filter((match) => BY_ITS_WORD.has(match.pattern.id));
      expect({ text, found: found.map((match) => `${match.pattern.id}: ${match.value}`) }).toEqual({ text, found: [] });
    }
  });
});
