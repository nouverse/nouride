---
title: Aplikasi terhubung
description: Pakai agent kamu, dan yang mereka ingat, dari ChatGPT, Claude, Zed, OpenBot, dan aplikasi AI lain. Cara menghubungkannya, apa yang boleh dilakukannya, dan cara mencabutnya.
---

Aplikasi AI yang sudah kamu pakai bisa memberi kerjaan ke agent kamu, membaca jawabannya, dan mencari apa yang mereka
ingat. Kamu menghubungkannya di dashboard, dan di sana juga kamu menentukan apa yang boleh dilakukannya. Agent-nya
bekerja di tempat biasa, dengan tool, approval, dan memorinya sendiri.

Ada dua cara memakai agent kamu di sebuah aplikasi:

- **Sebagai sesuatu yang bisa dipakai aplikasinya.** Kamu ngobrol dengan aplikasinya, dan ia bertanya ke agent kamu
  saat kamu minta. Aplikasinya harus bisa menerima server MCP. Halaman ini tentang cara yang ini.
- **Sebagai agent yang kamu ajak bicara.** Agent kamu yang menjawab di chat milik aplikasi itu. Aplikasinya harus bisa
  bicara ACP, seperti Zed dan OpenBot: [Nouride di editor kamu](/id/docs/manual/external-agents/#nouride-di-editor-kamu).

![Connected apps: aplikasi yang diizinkan masuk, dan apa yang boleh dilakukan salah satunya](/media/dashboard-connected-apps.png)

## Menghubungkan aplikasi

Kamu harus admin. Buka **Settings → Connected apps** dan tekan **Connect an app**.

1. **Aplikasi yang mana.** Pilih aplikasinya, atau **Another app** untuk aplikasi lain yang bisa menerima server MCP
   lewat HTTP.
2. **Apa yang boleh dilakukannya.** Aplikasi baru cuma boleh bertanya ke satu agent. Nyalakan apa lagi yang mau kamu
   izinkan ([arti tiap tombolnya](#apa-yang-boleh-dilakukannya)). Di bawahnya kamu menentukan atas nama siapa ia
   bekerja (**Acts for**: kamu, atau orang lain yang punya akun di sini), dengan agent mana saja, dan berapa lama
   aksesnya berlaku (**Access lasts**): 90 hari kalau gak kamu ganti.
3. **Memasangnya.** Tempel teks dari halaman itu ke aplikasinya. Lalu tempel teks kedua, beberapa baris yang memberi
   tahu aplikasinya kapan memakai Nouride, ke bagian instruksi milik aplikasi itu. Tanpa itu, aplikasinya bisa saja
   terhubung tapi gak pernah terpikir untuk bertanya. Halamannya menunggu panggilan pertama, menawarkan satu
   pertanyaan untuk dicoba, dan bilang kalau aplikasinya sudah terhubung.

Key di teks pertama cuma ditampilkan sekali. Kalau hilang, **Set it up again** membuat yang baru.

Alamat di dalamnya adalah alamat dashboard yang sedang terbuka di browser kamu. Untuk aplikasi di perangkat lain, buka
dashboard lewat alamat yang bisa dijangkau perangkat itu, misalnya `http://192.168.0.7:@@PORT@@`, bukan `localhost`.

## Di mana memasangnya

| Aplikasi | Menghubungkannya | Memberi tahu kapan memakai Nouride |
|---|---|---|
| **ChatGPT** | Di chatgpt.com: **Plugins**, tombol plus, **Add custom MCP server**. Alamatnya masuk ke **Server URL**. Pilih **OAuth** | **Settings → Personalization → Custom instructions** |
| **Claude** | **Customize → Connectors → Add → Add custom connector**, lalu alamatnya | **Settings → Your Claude → Instructions** |
| **Claude Code** | Perintahnya, di terminal di komputer tempat kamu memakainya | `CLAUDE.md` di project kamu |
| **Codex** | Teksnya masuk ke bagian akhir `config.toml` di folder milik Codex, `~/.codex`. Setelah itu buka ulang Codex | `AGENTS.md` di project kamu |
| **Zed** | Teksnya masuk ke `settings.json` | `.rules` di project kamu |
| **T3 Code** | **Settings → Tools → Add server**: nama `nouride`, **URL**, alamatnya, header dan isinya | `AGENTS.md` di project kamu |
| **Orca** | **Settings → MCP servers → Add a server → Custom server**, lalu teksnya | `AGENTS.md` di project kamu |
| **OpenBot** | **Marketplace → Apps → Add custom → Streamable HTTP**: nama `nouride`, alamatnya, header dan isinya | **Agent settings → Instructions** |
| **Hermes** | Perintahnya, di terminal tempat Hermes ter-install. Ia menanyakan key-nya | `SOUL.md` di folder milik Hermes |
| **OpenClaw** | Perintahnya, di terminal tempat OpenClaw ter-install | `AGENTS.md` di folder workspace OpenClaw |
| **Another app** | Server MCP lewat HTTP (ada yang menyebutnya "Streamable HTTP"), dengan alamatnya, dan key-nya sebagai bearer token | Instruksi atau aturan milik aplikasi itu |

ChatGPT dan Claude masuk lewat internet dan sign in sendiri, tanpa key yang ditempel. Untuk keduanya Nouride kamu butuh
alamat publik: [Aplikasi di luar jaringan kamu](#aplikasi-di-luar-jaringan-kamu). Di paket perusahaan, bisa jadi
pengelola workspace-nya yang harus menambahkan atau mengizinkan Nouride di sana.

Kalau Nouride kamu punya alamat publik, **Claude Code** juga bisa sign in, tanpa key yang ditempel:

```bash
claude mcp add --scope user --transport http nouride https://nouride.example.com/mcp
claude mcp login nouride
```

Browser kamu membuka dashboard, dan kamu mengizinkannya di sana.

## Apa yang boleh dilakukannya

| Tombol | Yang diberikannya ke aplikasi |
|---|---|
| **Ask your agents** | Memberi kerjaan ke agent, dengan file, mengikuti jalannya, menulis lagi, menghentikannya, dan membaca jawaban beserta file-nya. Ini yang menyala dari awal |
| **Read memory** | Mencari di percakapan lama dan di yang diketahui tentang orang yang diwakilinya, dan membaca siapa tiap agent |
| **Save conversations** | Menyimpan pokok-pokok sebuah sesi untuk agent kamu, diarsipkan malam itu |
| **Save sessions automatically** | Untuk Claude Code dan Codex: menyimpan tiap sesi tanpa kamu minta ([caranya](#sesi-yang-tersimpan-otomatis)) |
| **Missions and automations** | Melihatnya, dan membuat draft misi, yang menunggu kamu memulainya |

**More access** berisi hal yang sebaiknya cuma kamu nyalakan untuk aplikasi yang kamu percaya dengan seluruh Nouride
kamu:

| Tombol | Yang diberikannya ke aplikasi |
|---|---|
| **Start missions** | Memulai draft tanpa menunggu kamu |
| **Answer approvals** | Menjawab ya atau tidak atas nama kamu, satu pertanyaan sekali jalan |
| **Run commands** | Menjalankan perintah di mesin Nouride, sebagai agent yang disebutnya dan di tingkat approval agent itu |
| **Change settings** | Mengubah agent, koneksi, orang, akses, skill, dan pengaturan |
| **Use saved secrets** | Memakai secret yang tersimpan lewat namanya, dan menyimpan yang baru. Isinya dikosongkan dari yang dibaca aplikasi |

Dua yang terakhir cuma bisa diberikan ke aplikasi yang mewakili admin. **Run commands** juga begitu di tempat agent kamu
[gak punya user sendiri](/id/docs/architecture/overview/#tiap-agent-punya-user-sendiri), seperti di Docker atau di Mac:
perintah di sana bisa menjangkau yang disimpan Nouride untuk dirinya sendiri. Siapa pun yang mendapatkan aplikasinya,
atau key-nya, bisa melakukan semua yang boleh dilakukan aplikasi itu.

Yang dibaca aplikasi di sini sampai ke aplikasi itu dan ke model di belakangnya. Kalau **Read memory** menyala, itu bisa
berarti apa pun yang diketahui agent tentang kamu.

## Sesi yang tersimpan otomatis

Yang kamu kerjakan di Claude Code atau Codex di komputer lain bisa masuk sendiri ke memori agent kamu (0.8.74). Nyalakan
**Save sessions automatically** waktu menghubungkan aplikasinya, atau belakangan lewat **Change access**.

1. Halamannya menampilkan satu perintah. Jalankan sekali, di terminal di komputer tempat kamu memakai aplikasinya. Bisa
   di macOS, Linux, dan WSL, dengan Node.js 18 ke atas, atau Bun. Komputer itu gak perlu punya Nouride.
2. Buka Codex dan percayai empat hook yang ditambahkan Nouride. Kalau dia gak menanyakannya waktu mulai, ketik `/hooks`.
   Sebelum itu Codex gak menjalankannya. Claude Code gak butuh apa-apa lagi.
3. Halamannya bilang kalau komputer itu sudah siap. Mulai sesi berikutnya, semuanya tersimpan.

Komputer lain, atau profil lain di komputer yang sama, butuh perintahnya sendiri: **Add a computer**, di halaman
aplikasinya. Perintah baru yang kamu jalankan di tempat yang lama menggantikannya, dan key yang lama gak bisa membuka
apa-apa lagi.

- **Yang dikirim.** Yang kamu tulis di aplikasinya dan yang dijawabnya, setelah sebuah sesi selesai. Sesi yang kamu buka
  berjam-jam dikirim tiap jam, dan Codex menganggap sesi selesai setengah jam setelah kamu tutup. Yang dicetak
  perintah-perintahnya gak pernah dikirim. Sesi yang panjang dipendekkan dulu.
- **Key dan password** dikosongkan di komputer itu, sebelum apa pun ditulis atau dikirim. Keduanya dikenali dari
  bentuknya dan dari kata di sebelahnya, misalnya `password:`. Yang ada di tengah kalimat bisa saja terlewat.
- **Satu profil.** Perintahnya berlaku untuk satu profil aplikasi itu: `~/.claude` atau `~/.codex`, atau folder yang
  disebut `CLAUDE_CONFIG_DIR` atau `CODEX_HOME` waktu kamu menjalankannya. Profil yang kamu lewati gak mengirim apa-apa.
  Lewati profil yang kamu pakai untuk kerjaan klien.
- **Jadinya apa di agent kamu.** Tiap sesi diarsipkan malam itu seperti percakapan biasa, dengan nama aplikasinya, dan
  sejak itu mereka bisa menemukannya. Yang mau mereka ingat tentang kamu dari situ menunggu izin kamu di
  [Proposals](/id/docs/architecture/memory/#halaman-knowledge--memory).
- **Awal sesi berikutnya.** Kalau **Read memory** menyala, aplikasinya diberi tahu beberapa baris yang diingat Nouride:
  tentang kamu, tentang hari-hari ke depan, dan apa yang dibicarakan belakangan ini. Kalau Nouride gak bisa dijangkau,
  aplikasinya mulai seperti biasa, dan yang belum terkirim menyusul waktu kamu membukanya lagi nanti.

Untuk berhenti, matikan tombolnya. Sejak itu gak ada yang disimpan, dan yang tadi dipasang di aplikasinya mencopot
dirinya sendiri waktu kamu memakainya lagi di sana. Bisa juga dicopot sendiri, dengan
`sh ~/.claude/nouride/hook.sh remove` atau `sh ~/.codex/nouride/hook.sh remove`. Hook milik kamu sendiri gak berubah.

Agent kamu yang berupa Claude Code atau Codex gak butuh ini, karena percakapannya memang sudah tersimpan. Aplikasi lain
memakai **Save conversations**, dengan baris-baris yang kamu tempel ke instruksinya.

## Yang berlaku untuk semua aplikasi

- **Ia mewakili satu orang.** Ia melihat misi, automation, dan approval milik orang itu, dengan agent yang kamu pilih,
  dan bukan milik orang lain. Kalau orang itu cuma boleh melihat-lihat di dashboard, aplikasinya cuma bisa membaca.
  Kalau akunnya dihapus, aplikasinya ikut diputus, dan selama orang itu gak bisa sign in di sini, aplikasinya
  **Stopped**: gak membaca dan gak melakukan apa-apa. Tekan aplikasinya di daftar untuk melihat sebabnya.
- **Percakapannya sendiri.** Ia membaca percakapan yang ia mulai dan gak ada yang lain. Kamu menemukannya di
  **History** agent itu, dengan nama aplikasinya.
- **Yang butuh izin kamu ditanyakan ke kamu,** di chat kamu dan di **Work**, dengan nama aplikasinya, dan aplikasinya
  diberi tahu bahwa itu menunggu. Aplikasi dengan **Answer approvals** bisa menjawab sebagian besarnya. Yang cuma boleh
  dijawab admin, yang [ditanyakan di semua tingkat](/id/docs/manual/approvals/#daftar-tetap), dan yang ditanyakan oleh
  perintah aplikasi itu sendiri tetap kamu yang jawab.
- **Tulisannya gak dianggap kata-katamu.** Isinya gak pernah jadi perintah seperti `/approve`. Apa yang mau diingat
  agent gara-gara tulisan itu menunggu izin kamu, di chat kamu atau di
  [Proposals](/id/docs/architecture/memory/#halaman-knowledge--memory) pada **Memory**, dan percakapannya, kalau dibaca
  lagi nanti, menyebut bahwa itu lewat aplikasi. Agent yang kamu set ke `trusted` tetap menulis catatannya tanpa bertanya.
- **Isi secret dikosongkan.** Kalau ada di sebuah jawaban, utuh, di-encode, atau sebagian besarnya, aplikasinya cuma
  membaca nama secret-nya. Itu menangkap keteledoran dan bukan tembok: perintah yang diberi sebuah secret bisa dibuat
  mencetaknya terbalik. Nyalakan **Run commands** dan **Use saved secrets** bersamaan cuma untuk aplikasi yang memang
  mau kamu beri secret-nya.
- **Semuanya tercatat.** Tiap panggilan jadi satu baris di [audit log](/id/docs/manual/approvals/#audit-log), dengan
  nama aplikasinya dan tool yang dipakainya.

## Mengubah atau mencabutnya

Tekan sebuah aplikasi di daftarnya untuk melihat apa yang boleh dilakukannya, dan tiga hal ini:

- **Change access** mengubah apa yang boleh dilakukannya, untuk siapa, dengan agent mana, dan berapa lama. Key-nya tetap
  sama, dan panggilan berikutnya sudah mengikuti perubahannya. Kalau kamu memberikannya ke orang lain, komputer yang
  tadinya menyimpan sesinya berhenti, dan komputer orang itu butuh perintah baru.
- **Set it up again** membuat key baru yang berlaku selama yang sebelumnya. Key lama tetap jalan sampai aplikasinya
  pertama kali memakai yang baru.
- **Disconnect** mengakhiri aksesnya saat itu juga. Yang sudah disimpannya tetap ada di memori kamu.

**Let connected apps in**, di atas daftarnya, menghentikan semua aplikasi untuk sementara kalau kamu matikan. Gak ada
yang dihapus, dan semuanya bisa masuk lagi begitu kamu nyalakan.

## Aplikasi di luar jaringan kamu

Di rumah, aplikasi menjangkau Nouride lewat alamatnya di sana. Aplikasi di tempat lain butuh alamat yang terbuka ke
internet dan diawali `https://`. Isi sebagai `[dashboard] public_url`, lewat tunnel atau reverse proxy:
[cara mendapatkannya](/id/docs/manual/schedule/#supaya-webhook-bisa-dipanggil-dari-internet).

ChatGPT dan Claude selalu masuk lewat jalan ini, di HP dan di komputer kamu sendiri juga, karena yang memanggil adalah
server mereka. Keduanya sign in: aplikasinya mengarahkan browser kamu ke satu halaman dashboard, **Let ChatGPT in?**,
yang bilang ke mana jawaban kamu dikirim dan apa yang akan didapat aplikasinya. Tekan **Let it in** cuma kalau kamu
sendiri yang memulainya. Setelah itu aplikasinya memperpanjang sign-in itu sendiri sampai aksesnya habis atau kamu
mencabutnya.

Bagian dashboard yang lain boleh tetap tertutup dari internet. Ini semua alamat yang dibutuhkan aplikasi:

```text
/mcp
/.well-known/oauth-protected-resource
/.well-known/oauth-protected-resource/mcp
/.well-known/oauth-authorization-server
/oauth/register
/oauth/authorize
/oauth/token
/oauth/revoke
```

Loloskan persis alamat-alamat ini, masing-masing utuh. Aturan untuk semua yang diawali `/mcp` juga meloloskan
`/mcp/../dashboard`, dan itu dashboard kamu. Untuk Cloudflare Tunnel, ini isi `config.yml`-nya:

```yaml
ingress:
  - hostname: nouride.example.com
    path: '^/(mcp|\.well-known/oauth-(protected-resource(/mcp)?|authorization-server)|oauth/(register|authorize|token|revoke))$'
    service: http://localhost:@@PORT@@
  - service: http_status:404
```

Halaman tempat kamu mengizinkannya terbuka di `public_url`, jadi alamat itu harus bisa dijangkau browser kamu sendiri.
Boleh juga alamat di rumah: hubungkan aplikasinya dari rumah, dan ketik sendiri alamat publiknya, dengan `/mcp` di
ujungnya, di aplikasi itu.

Sebut proxy atau tunnel-nya di `[dashboard] trusted_proxies`, karena seberapa sering aplikasi boleh mencoba sign in
dihitung per alamat: [Mengekspos dashboard](/id/docs/deployment/production/#mengekspos-dashboard).

Tanpa `https://`, cuma aplikasi di mesin Nouride sendiri yang bisa sign in. Yang lain diberi key.

## Di terminal

`nouride mcp-server` menampilkan aplikasi-aplikasinya, mengizinkan semuanya masuk atau gak sama sekali, dan membuat
serta mencabut key-nya: [perintah-perintahnya](/id/docs/cli/reference/#mcp).

## Kalau gak jalan

| Yang terjadi | Penyebabnya, dan yang membantu |
|---|---|
| Aplikasinya bilang sudah gak terhubung, atau `401` | Aksesnya dicabut, masanya habis, atau key-nya gak tersalin utuh. Tekan **Set it up again** |
| Aplikasinya gak menemukan apa-apa di alamat itu, atau `404` | Semua aplikasi sedang dihentikan, atau alamatnya salah: ujungnya `/mcp`. Nyalakan **Let connected apps in** |
| Sudah terhubung, tapi menjawab tanpa bertanya ke agent kamu | Tempel baris-baris dari teks kedua ke instruksinya, atau sebut nama agent-nya: "Tanya Nouva di Nouride lagi mengerjakan apa" |
| Ia bilang Nouride menunggu izin kamu | Pertanyaannya ada di chat kamu dan di **Work** |
| Gak ada sesi Claude Code atau Codex yang masuk | Di Codex, ketik `/hooks` dan percayai empat hook yang ditambahkan Nouride. Di keduanya, lihat apakah kamu memakai profil yang sama dengan waktu menjalankan perintahnya, dan apakah hook di sana sedang dimatikan (`disableAllHooks` di Claude Code, `hooks` di bawah `[features]` di Codex) |
| ChatGPT atau Claude gak bisa memakai alamatnya | Alamatnya harus diawali `https://` dan terbuka ke internet. Nama yang cuma dikenal router atau Tailscale kamu gak bisa dipakai |
