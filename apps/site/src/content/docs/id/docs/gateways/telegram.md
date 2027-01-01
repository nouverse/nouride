---
title: Telegram
description: Membuat bot, privacy mode di grup, dan menjawab approval dari chat.
---

Telegram tersambung lewat Bot API dengan long polling. Mode webhook belum diimplementasikan.

## Menyiapkannya

1. Ngobrol dengan [`@BotFather`](https://t.me/BotFather), kirim `/newbot`, salin token-nya.
2. Simpan, file config cuma memuat *nama* sebuah secret:

   ```bash
   printf '%s' '123456:ABC-DEF...' | nouride secret set telegram-nouva --stdin
   ```

3. Tambahkan koneksinya:

   ```toml
   [gateways.telegram.nouva]
   enabled = true
   token = "telegram-nouva"
   agent = "nouva"
   ```

4. Restart daemon, lalu kirim pesan ke bot itu.

Atau lakukan semuanya dari dashboard: **Agents → agent kamu → Connections**.

![Menambahkan koneksi Telegram di dashboard](/media/gateway-telegram.png)

## Nama, bio, dan gambar bot

Bot baru cuma punya nama yang kamu kasih ke `@BotFather`, tanpa gambar. **Profile**, di kartu koneksinya di **Agents →
agent kamu → Connections**, memasang nama, headline, dan kucing agent-nya di bot itu (0.8.73): buka, lihat apa yang
bakal dikirim, lalu tekan **Update Telegram**. Bagian ini cuma kelihatan oleh admin, dan cuma selama koneksinya
tersambung.

| Di Telegram | Awalnya dari | Yang diterima Telegram |
|---|---|---|
| Nama | nama agent | 1 sampai 64 karakter |
| Bio, di profil bot | headline agent | paling banyak 120 karakter |
| Gambar | kucing agent | |

Nama dan bio bisa kamu ubah di sana khusus untuk Telegram. Kalau teksnya kepanjangan, kartunya bilang lebihnya berapa,
dan tombolnya mati sampai teksnya muat. Hapus centang kucingnya kalau kamu mau bot-nya tetap memakai gambar yang
sekarang. Berikutnya kartu itu terbuka dengan yang terakhir kamu pasang, dan **Use Nouride's** mengembalikan nama atau
headline milik agent.

Arahnya cuma satu, ke bot ini, waktu kamu menekan tombolnya. Nama dan headline agent di Nouride gak berubah, begitu juga
bot-nya di aplikasi lain. Gak ada yang terkirim otomatis: habis mengubah headline agent, atau yang dipakai kucingnya,
buka kartunya dan update lagi.

Yang gak pernah diubah sebuah update: `@username` bot, deskripsi lebih panjang yang tampil di chat kosong dengannya
(dua-duanya diubah di `@BotFather`), dan nama atau bio yang dipasang untuk satu bahasa lewat Bot API. Orang yang memakai
Telegram dalam bahasa itu tetap melihat yang itu.

Telegram membatasi seberapa sering semua ini boleh diganti. Kalau sudah kena, kartunya bilang kapan bisa dicoba lagi.
Update juga bisa masuk sebagian, misalnya namanya iya dan gambarnya gak: kartunya menyebut yang mana, dan menekan
tombolnya lagi cuma mengirim sisanya.

Sebagian browser menahan gambar yang dibuat sebuah halaman, supaya pemakainya gak bisa dilacak dari situ. Dari browser
seperti itu kucingnya gak bisa dikirim, dan kartunya bilang begitu. Nama dan bio-nya tetap bisa.

## Grup: privacy mode

Secara default, **Telegram nyaris gak mengantarkan apa pun dari grup ke bot kamu.** Bukan daemon-nya,
Telegram-nya. Dengan privacy mode menyala, bot yang bukan admin cuma menerima perintah dan balasan ke
pesannya sendiri, **bukan** pesan yang men-tag `@username`-nya. Dari sisi chat, itu kelihatan persis
seperti bot sedang mati. Dua cara mengubahnya:

- BotFather → `/setprivacy` → **Disable**, lalu keluarkan bot dari setiap grup dan tambahkan lagi, atau
- jadikan bot itu admin grup.

Daemon mencatat peringatan saat connect kalau privacy mode menyala. Sampai salah satunya dilakukan,
agent cuma menjawab balasan dan perintah di grup itu, dan `group_context_messages` gak punya bahan.

Telegram juga gak pernah mengantarkan pesan satu bot ke bot lain, privacy mode atau bukan. Dua agent
di grup yang sama bisa melihat balasan satu sama lain karena daemon sendiri yang meneruskannya.

## Grup yang jadi supergroup

Telegram mengubah grup jadi supergroup waktu grup itu diberi topik, diberi link publik, atau anggotanya lewat 200 orang,
dan id-nya ikut ganti. Gak ada yang perlu diatur ulang (0.8.75). Agent lanjut di grup yang sama dengan percakapan,
memori, jadwal, dan pengaturan yang sama.

Kalau kamu membalas pesan dari sebelum grupnya berubah, agent cuma menerima balasanmu, tanpa pesan yang kamu balas.
Sebutkan di situ apa yang kamu maksud.

Di mana pun id-nya tertulis, baik di dashboard, di `config.toml`, maupun di config milik agent, yang dipakai masih id
lamanya sampai restart berikutnya. Setelah itu id barunya.

## Approval

Ketika agent berhenti untuk minta izin, permintaannya tiba di chat sebagai pesan: apa yang ingin
dijalankan, dan kenapa ia bertanya. Jawab dari keyboard:

```
/approve
/approve always
/deny
```

`/approve always` cuma ditawarkan kalau permintaannya bisa jadi izin permanen. `/approve all` menjawab
semua yang sedang menunggu di chat itu.

[Approval →](/id/docs/manual/approvals/)

## Menu perintah

Daemon mendorong daftar perintah slash-nya ke menu bawaan Telegram untuk setiap bot setiap kali
koneksinya tersambung, jadi orang yang memakainya gak perlu hafal satu pun.

```
/commands
```

Melakukan hal yang sama secara manual, kalau menunya kelihatan basi.

Daftarnya dibuat dari registry yang sama yang menjawab perintahnya, karena daftar yang diketik ulang
adalah daftar yang bakal basi.

## Reconnect

Koneksi yang putus dicoba lagi sepuluh kali, jedanya berlipat dua dari satu detik sampai satu menit, dan
selama tersambung dicek tiap tiga puluh detik. Ritme itu milik adapter-nya sendiri; sampai 0.8.0 diatur
tabel `[resilience]` di bawah gateway, dan tabel yang masih ada di `config.toml` disebut di peringatan
lalu diabaikan.

Koneksi yang menghabiskan jatah percobaannya tidak ditinggalkan (0.8.46): ia mencoba lagi sendiri
tiap sepuluh menit, barisnya bilang kapan, dan ia tersambung lagi begitu jaringan atau platformnya
kembali. Ia memicu alert saat itu mulai dan sekali lagi saat tersambung, kalau kamu sudah menentukan
ke mana alert dikirim. Kalau belum, ia cuma satu baris di log, dan kamu baru tahu ketika sadar
agent-nya sudah lama diam. `nouride gateway restart <id>` mencoba saat itu juga. Koneksi yang
tokennya ditolak ditandai mati dan tetap begitu sampai ia punya token yang benar.

Pesan yang dikirim saat bot offline gak dibuang: Telegram menyimpannya, dan daemon menjawab yang masih
baru begitu tersambung lagi. [Saat daemon restart →](/id/docs/gateways/overview/#saat-daemon-restart)

```bash
nouride gateway                        # status setiap koneksi
nouride gateway restart telegram:nouva
```

## Beberapa bot Telegram

Satu koneksi per agent, masing-masing dengan token dan `@username`-nya sendiri:

```toml
[gateways.telegram.nouva]
enabled = true
token = "telegram-nouva"
agent = "nouva"

[gateways.telegram.nox]
enabled = true
token = "telegram-nox"
agent = "nox"
```

Di grup yang memuat keduanya, menyebut tujuan jadi wajib, pesan yang gak menyebut siapa pun gak
dijawab siapa pun, alih-alih dijawab keduanya.
[Kenapa, dan apa yang dihitung sebagai menyebut tujuan →](/id/docs/gateways/overview/#beberapa-bot-dalam-satu-channel)

## Membatasi siapa yang boleh memakainya

Akses diurus daemon, bukan Telegram. Secara default orang asing dapat kode pairing lalu menunggu.

```bash
nouride access
nouride access approve <kode>
```

[Siapa yang boleh bicara →](/id/docs/manual/access/)
