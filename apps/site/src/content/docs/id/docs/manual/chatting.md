---
title: Mengobrol dengan agent
description: Perintah slash, sesi, grup, restart, dan membuat dua agent bekerja sama.
---

Di mana pun kamu bicara dengannya, Telegram, Discord, WhatsApp, dashboard atau `nouride chat`:
pesannya melewati jalur yang sama. Hanya gateway-nya yang berbeda.

## Perintah slash

Ketik ini alih-alih pesan biasa. Yang menjawab adalah daemon, bukan model, jadi gratis dan selalu
jalan. Semuanya dijawab saat itu juga, bahkan ketika sebuah giliran sedang jalan: `/stop` atau
`/approve` gak menunggu di belakang giliran yang justru mau dihentikan atau dijawabnya.

| | |
|---|---|
| `/help` | Daftar perintah yang tersedia |
| `/status` | Agent sedang ngapain dan apa saja yang jalan dari chat ini, satu baris tiap hal, lalu model, uptime, dan ukuran konteks ([di bawah](#yang-sedang-dijalankan-agent-dilihat-dari-chat-nya)) |
| `/new` | Mulai percakapan baru |
| `/compact` | Ringkas percakapan sejauh ini, giliran terbaru tetap utuh |
| `/reset` | Reset keras: bersihkan percakapan, kedaluwarsakan approval, muat ulang config |
| `/stop` | Hentikan yang sedang dikerjakan agent ini, lalu tidurkan |
| `/sleep` | Tidurkan agent ini: ia gak menerima kerjaan sampai `/wake` |
| `/wake` | Bangunkan agent ini (`/start` juga bisa) |
| `/mission` | Mulai kerjaan panjang yang ia selesaikan sendiri, atau lihat yang belum selesai: yang butuh kamu, yang sedang jalan, dan backlog. [Misi →](/id/docs/manual/missions/) |
| `/helpers` | Siapa yang sedang bekerja untuk agent ini di latar (helper-nya, agent lain yang ia mintai tolong), dan agent ini sedang bekerja untuk siapa |
| `/backgrounds` | Perintah yang ditinggalkan agent ini berjalan di latar, termasuk server |
| `/model` | Ganti model untuk chat ini |
| `/effort` | Seberapa lama model berpikir, untuk chat ini; `/effort <level> lock` untuk semua chat dan misi |
| `/btw` | Tanya sesuatu di samping pekerjaan: agent menjawab sebagai dirinya sendiri, tidak melakukan apa pun, dan tidak masuk ke percakapan |
| `/agents` | Daftar agent |
| `/prompt` | Tampilkan system prompt yang sedang dipakai agent ini (cuma di DM: isinya memuat memorinya) |
| `/reload` | Muat ulang file persona dan config dari disk |
| `/approvals` | Seberapa banyak kamu ditanya sebelum tool jalan (`careful` atau `balanced`); mengikuti kamu, bukan chat-nya |
| `/approve` | Setujui satu tool call; tambahkan `always` supaya berhenti ditanya, atau `all` untuk semua yang menunggu |
| `/deny` | Tolak satu tool call |
| `/grants` | Daftar izin permanen, atau cabut: `/grants revoke <id\|all>` |
| `/drafts` | Skill yang diusulkan agent dan menunggu keputusan kamu, `show`, `approve`, `deny` |
| `/secret` | Kata sandi dan kunci yang dikirim di chat ini: apa yang dipegang, `undo`, `set <nama> <nilai>`, `guard off`. Lihat [di bawah](#mengirim-kata-sandi-atau-kunci) |
| `/mention` | Siapa yang menjawab pesan di grup ini yang gak men-tag siapa pun; `<agent>`, `required`, atau `default` untuk mengubahnya (admin). Lihat [di bawah](#grup) |
| `/daemon-restart` | Restart seluruh daemon setelah tidak ada yang berjalan, atau `now`; chat ini dikabari begitu daemon kembali |
| `/commands` | Sinkronkan daftar ini ke menu perintah bawaan platform |

`/commands` layak dijalankan sekali per bot Telegram: ia mendorong daftarnya ke menu asli, supaya orang
yang memakainya gak perlu tahu semua ini. Di dashboard, mengetik `/` menampilkan daftarnya.

`/daemon-restart` dipakai untuk perubahan yang butuh restart, misalnya edit `config.toml`. Ia menunggu
sampai tidak ada giliran atau approval yang berjalan, paling lama sepuluh menit, dan sampai setiap
background job selesai, berapa lama pun itu: balasannya menyebutkan job yang ditunggu, dan
`/daemon-restart now` menghentikannya lalu langsung restart. Setelah itu chat-nya menerima
"✓ Restarted, I'm back." Dari chat, hanya admin yang bisa memakainya: orang yang sudah di-pair
dengan bot atau ada di allowlist, dan person-nya di **People** tertaut ke akun dashboard dengan role
admin. Di menu Telegram ia tampil sebagai `/daemon_restart`, karena nama perintah Telegram tidak
boleh memakai tanda hubung. Kedua ejaan sama-sama jalan.

`/effort high` mengatur seberapa lama model berpikir di chat ini, mulai pesan berikutnya, di atas `[llm] effort` milik
agent. Agent yang dijawab model-nya sendiri mengirim level itu di setiap request. Model yang menolaknya ditanya ulang
tanpa level itu, dan jawabannya ditutup satu baris yang menyebutkannya, sekali saja; `/effort` tanpa argumen juga
menyebutnya. Model yang menerima level tapi mengabaikannya tidak bisa dibedakan dari yang mematuhinya, jadi yang
disebut Nouride adalah apa yang ia kirim. `/effort default` mengembalikan level milik agent, yang dipilih di tab Brain-nya. Claude Code dan Codex
memasangnya di sesi mereka sendiri: [Agent eksternal →](/id/docs/manual/external-agents/)

`/model` dan `/effort` sebuah chat tetap ada setelah restart, termasuk restart karena update, sampai
`/model default`, `/effort default`, `/reset` atau rollover menghapusnya; `/new` mempertahankannya.

**Di dashboard, dua perintah itu ada tombolnya** (sejak 0.8.35). Di bar atas percakapan dengan satu agent, tombol
bertuliskan nama model membuka panel: pilih model dari daftar atau ketik namanya, dan pilih effort. Ini pilihan yang
sama dengan yang dibuat perintahnya, hanya untuk percakapan itu dan mulai pesan berikutnya, dan masing-masing membaca
apa yang dipasang yang lain. **Back to the agent's own** membatalkannya. Model yang dipilih sebelum pesan pertama
sebuah percakapan ikut terkirim bersama pesan itu. Chat yang mengambang di atas halaman lain punya tombol yang sama
di bar-nya (0.8.46), berupa ikonnya saja: arahkan pointer ke sana untuk membaca model dan effort percakapan itu.
Agent yang dijawab coding CLI memilih di antara model yang
ditawarkan CLI-nya, setelah CLI itu menyebutkannya. Room dan chat di aplikasi chat tetap memakai perintahnya.

Level sebuah chat hanya berlaku di chat itu, dan misi berjalan di percakapannya sendiri. `/effort max lock` menjadikan
level itu milik agent: ditulis ke config-nya seperti yang dilakukan tab Brain-nya, untuk semua chat dan semua misi, dan tetap
ada setelah restart. `/effort lock` mengunci level yang dipasang chat ini, dan `/effort unlock` menghapus level milik
agent. Hanya admin yang bisa, yaitu orang yang di **People** terhubung ke akun dashboard admin, sama seperti
`/daemon-restart`.

`/btw port-nya tadi berapa?` mengajukan pertanyaan sampingan, saat agent sedang bekerja atau tidak. Agent menjawab
sebagai dirinya sendiri, dalam bahasamu, dari percakapan sejauh ini dan pekerjaan yang sedang berjalan, di modelnya
sendiri dengan berpikir singkat, dalam satu menit. Dari sana ia tidak melakukan apa pun: tanpa alat, tidak ada yang
dijalankan atau diubah. Minta ia mengerjakan sesuatu, dan ia bilang dengan kata-katanya sendiri bahwa itu lebih baik
disampaikan di chat utama, tempat ia bisa mengerjakannya. Jawabannya diawali `btw:` dan tidak masuk ke percakapan:
pekerjaan berjalan seperti semula, dan pesan berikutnya dijawab seolah pertanyaan itu tidak pernah ada. Dashboard
menampilkannya di samping giliran. Satu per chat dalam satu waktu. Kirim sebagai balasan (reply) ke sebuah pesan, dan
pertanyaannya tentang pesan itu (0.8.73): `/btw ini maksudnya apa?`

Kirim gambar atau file dengan `/btw ...` sebagai caption-nya, dan pertanyaannya juga tentang file itu. Di sana agent
gak punya tool, jadi Nouride yang membacakan file-nya dulu, dalam satu menit yang sama. Gambar ditunjukkan ke agent di
samping pertanyaan, atau dideskripsikan untuknya kalau instalasi ini membaca gambar dengan model terpisah. File teks (log, Markdown, CSV, kode), PDF, dan file Word, Excel atau PowerPoint diberikan sebagai
teksnya, sampai 20.000 karakter: yang lebih panjang dipotong di situ, dan agent diberi tahu berapa banyak yang ia baca,
supaya gak menjawab untuk sisanya. Video, file suara, arsip, file yang lebih besar dari batas ukuran, dan dokumen yang
pembacanya butuh program yang belum ada di mesin ini gak dibaca: agent diberi tahu yang mana dan kenapa, lalu bilang
lebih baik dikirim di chat utama. Paling banyak empat gambar yang ditunjukkan. Seperti pertanyaannya, file itu gak
disimpan: gak masuk ke daftar file percakapan, dan pesan berikutnya dijawab seolah file itu gak pernah dikirim.

## Sesi, dan apa yang sebenarnya dibersihkan `/new`

Percakapan disimpan per agent per chat. `/new` memulai yang baru, agent berhenti melihat pesan-pesan
sebelumnya. Gak ada yang memulai percakapan baru otomatis kecuali kamu set `[rollover] mode` ke
`daily` atau `idle`; default-nya mati.

Dikirim saat agent masih bekerja, `/new` gak menghentikan pekerjaannya: jawabannya tetap datang, dan jadi
isi pertama percakapan yang baru.

Yang selamat dari `/new`:

- **`MEMORY.md`**: catatan kurasi milik agent sendiri.
- **People**: siapa kamu, dipanggil apa, dan apa yang ditulis operator tentang kamu.
- **Skill**: kumpulan bersama.
- **Memori**, kalau menyala: percakapan yang dibersihkan `/new` tetap disimpan dan diarsipkan malam
  harinya, jadi yang penting darinya bisa muncul lagi nanti. [Memori →](/id/docs/architecture/memory/)

Jadi solusi untuk "dia lupa nama adikku setelah `/new`" bukanlah menghindari `/new`. Solusinya adalah
menuliskan fakta itu di salah satu tempat di atas, di mana ia permanen.

## Ketika percakapan jadi panjang

Daemon melakukan pemadatan, bukan pemotongan: bagian lama percakapan diringkas dan giliran terbaru
disimpan apa adanya. Itu terjadi otomatis, dan `/compact` memaksanya lebih awal.

Sebelum itu, apa yang dicetak sebuah tool lebih dari dua giliran lalu keluar dari percakapan (sejak 0.8.13): setiap
hasilnya diganti satu baris yang menyebut di mana teks lengkapnya disimpan, yang dibuka agent dengan `read` bila perlu
lagi. Ini terjadi saat cache model untuk percakapan itu memang sudah hilang (prompt, model atau tool agent berubah,
atau chat diam satu jam), atau saat jumlahnya cukup besar untuk layak ditulis ulang, jadi chat yang sedang aktif
tetap kena cache.

Satu tugas yang panjang dijaga dengan cara yang sama (sejak 0.8.35). Kalau satu giliran sudah mengambil begitu banyak
langkah sampai langkah-langkah itu sendiri memenuhi konteks model, agent merangkum langkah-langkah awalnya dan lanjut
dari catatan itu. Sebelumnya giliran seperti itu berhenti di situ, dengan pekerjaan yang belum selesai.

`max_context_ratio` menentukan seberapa banyak jendela konteks model diisi sebelum itu berjalan.
[Referensi konfigurasi →](/id/docs/reference/config/)

## Mengirim pesan selagi ia bekerja

Di chat satu lawan satu kamu gak perlu menunggu giliran selesai. Kirim pesan selagi agent bekerja dan
giliran itu membacanya di langkah berikutnya. Gak pernah di tengah langkah: apa pun yang sedang jalan,
sebuah tool atau panggilan model, selesai dulu, lalu pesan kamu ditaruh di depan model sebelum
panggilan berikutnya. Agent tahu ini bisa terjadi, jadi "pakai database staging" atau "berhenti di
situ" mengubah apa yang sedang dikerjakannya, bukan menunggu di belakangnya. Kamu langsung dikabari:

> ↪ Got it, I'll read that before my next step.

Sedetik dua detik kemudian agent menambahkan satu kalimat dari dirinya sendiri, dalam bahasa kamu,
tentang apa yang akan ia lakukan dengan pesan itu, seperti rekan kerja yang menjawab tanpa berhenti
bekerja:

> Siap, abis command ini selesai gw pindah ke database staging.

Kalimat itu cuma satu panggilan model kecil. Isinya persona agent, supaya gayanya tetap gayanya
sendiri, notes kamu di People, supaya kamu dipanggil sesuai keinginanmu, bagian terakhir percakapan,
supaya "yang itu" di pesanmu berarti sama seperti maksudmu, lalu permintaan yang sedang dikerjakan
giliran itu, beberapa langkah terakhirnya dan pesan kamu. Giliran itu diberi tahu apa yang sudah ia
katakan sebagai tebakan cepat, dan mengikuti kata-katamu kalau tebakannya salah tangkap.

Kalimat itu bicara atas nama giliran yang belum membaca pesan kamu, jadi ia gak menjanjikan apa-apa
(0.8.60). Ia diberi tahu langkah mana yang masih jalan dan sudah berapa lama, lalu bilang apa yang akan
dicek atau dikerjakan agent begitu langkah itu selesai: gak pernah bilang sedang dikerjakan sekarang,
dan gak pernah bilang sesuatu sudah dihentikan. Kalau kamu minta menahan sesuatu yang sudah berjalan,
misalnya sebuah rilis, jawabannya: ia akan cek dulu sudah sampai mana, lalu menghentikan yang masih
bisa dihentikan.

Kalau giliran itu lebih cepat dari kalimatnya, membaca pesan kamu, menjawab atau selesai sebelum
kalimatnya siap, panggilannya dihentikan dan gak ada lagi yang dikirim: yang dilakukan giliran itu
dengan pesan kamu itulah jawabannya. Sama halnya kalau panggilannya gagal atau lebih lama dari
`steer_reply_timeout_ms` (15 detik). Selama satu kalimat sedang ditulis, pesan berikutnya cuma dapat
"Got it".

`[queue] steer_reply = false` tetap mengirim "Got it" tanpa kalimat itu. `steer_reply_model` memilih
model yang lebih cepat di provider agent untuk kalimat itu: model reasoning bisa butuh sepuluh detik
untuk satu kalimat.

Di platform yang tidak bisa mengedit pesan, WhatsApp salah satunya, "Got it" tidak dikirim duluan:
kalimat itu dikirim sendiri, dan "Got it" hanya kalau kalimatnya gagal atau terlambat (0.8.39).
`[queue] steer_ack = false` mengirim kalimat itu saja di semua platform, dan tidak ada apa-apa kalau
kalimatnya tidak ada. Kedua sakelar itu juga ada di dashboard, di Agents, Agent Settings, "While an agent
works" (0.8.40).

Kalau giliran itu sedang menunggu approval di chat tersebut, balasannya bilang pesan kamu dibaca
begitu approval-nya dijawab, dengan `/approve` atau `/deny` (di room, cara menjawabnya diserahkan ke
pesan approval itu sendiri). "Iya" yang diketik sebagai pesan gak menjawabnya.

- **Beberapa pesan** yang dikirim sebelum langkah berikutnya dibaca bersama, sebagai satu. Satu
  giliran membaca lima dengan cara ini; setelah itu, pesan menunggu gilirannya selesai, dan kamu diberi
  tahu sekali: "⏳ Nouva is still working on "…": this message waits for it, and is answered next."
- **Giliran yang sudah menulis jawaban akhirnya** gak punya langkah berikutnya. Pesan kamu gak hilang:
  ia memulai giliran berikutnya begitu giliran ini selesai, sebelum file atau apa pun yang kamu kirim
  setelahnya. Kalau daemon mati duluan, restart-nya yang menjawab; setelah `/stop`, ia diperlakukan
  seperti pesan apa pun ke agent yang dijeda.
- **Cuma kata-kata yang dibaca begini.** File atau gambar menunggu gilirannya, dan perintah slash
  dijawab saat itu juga, seperti biasa.
- **Agent yang dijawab Claude Code atau Codex** (sejak 0.8.10) menerima pesan kamu di tengah prompt yang
  sedang jalan, lewat CLI-nya. Kalau ada perintahnya yang lagi jalan, pesannya nunggu perintah itu selesai,
  paling lama setengah menit (lima menit sebelum 0.8.60), supaya perintah yang sebentar lagi selesai gak
  tergeser. Lewat dari itu pesannya diserahkan selagi perintahnya tetap jalan: Claude Code memindahkan
  perintah itu ke latar, membaca pesan kamu, dan tetap membaca hasil perintahnya waktu selesai; Codex membacanya
  di samping perintahnya, yang tetap jalan sampai selesai kecuali pesan kamu minta dihentikan. Perintah milik helper yang dinyalakan Claude Code di latar bukan
  perintah agent itu sendiri, jadi gak ditunggu (0.8.39). Begitu agent selesai dengan bagiannya dan tinggal
  helper itu yang kerja, gilirannya selesai: chat bebas, pesan kamu berikutnya jadi giliran sendiri, dan agent
  bilang hasil helper-nya waktu mereka selesai. CLI yang gak bisa menerima pesan di tengah prompt membacanya
  begitu prompt-nya selesai, dan "Got it"-nya bilang begitu: "I'll read that once what I'm running now ends."
- **Agent yang dijawab Antigravity** (sejak 0.8.49) menerima pesan kamu dengan cara yang sama, termasuk menunggu
  perintahnya yang lagi jalan: pesannya masuk sebagai pesan kedua ke pekerjaan yang sedang dikerjakannya, lalu dia
  lanjut dengan pesan itu. Selagi dia menunggu approval kamu, dia gak menerima pesan, jadi pesannya dibaca begitu
  prompt-nya selesai.

Apa yang dibaca giliran itu tetap ada di percakapan. Di dashboard pesan kamu langsung muncul di bawah
langkah-langkah agent, dengan "Got it" dan kalimat dari agent di bawahnya, dan langkah-langkahnya
menandai kapan giliran itu membacanya: `read a message sent while working: "…"`. Di room pesan kamu
tetap di tempatnya sendiri, dan kartu agent mengutipnya di atas kalimat yang menjawabnya.
`[queue] steer = false` mematikannya, dan pesan yang dikirim di tengah giliran lalu menunggu gilirannya.

### Di room

Orang yang memulai giliran itu bisa mengarahkannya dengan cara yang sama, asal pesannya memang untuk
agent tersebut: menyebut namanya (`@nouva …`, `nouva: …`), membalas sesuatu yang ia katakan, atau tanpa
menyebut siapa pun di room tempat agent itu yang menjawab pesan tanpa sebutan (front desk room itu).
Orang lain yang menyapa agent yang sedang sibuk dapat jawaban singkat, bukan diam, sekali per giliran:

> ⏳ Nouva is still working on "migrate the database" (4m so far): ask again once it's done.

Yang dikutip adalah permintaan yang sedang dikerjakan giliran itu, satu baris dan tanpa `@`, jadi
balasannya gak membangunkan siapa pun. Ia menyebut kalau giliran itu sedang menunggu approval, dan gak
pernah menyarankan `/stop`, yang menjeda agent di semua chat. Pesan orang lain yang gak menyapa agent,
orang-orang yang ngobrol sendiri di room dengan satu bot, gak dapat apa-apa, seperti sebelumnya.

Agent lain yang menyerahkan pekerjaan ke agent yang sibuk juga gak pernah mengarahkannya, tapi serah
terimanya disimpan (0.8.33). Room dikabari sekali:

> ⏳ Nox is still working on "deploy the shop" (4m so far): this message waits for it, and is answered next.

Begitu giliran itu selesai, agent yang tadi sibuk mengambil serah terima itu sebagai giliran
berikutnya, selama apa pun ia menunggu. Serah terima kedua dari agent yang sama digabung ke yang pertama,
jadi dua-duanya dikerjakan dalam satu giliran.

## Ketika agent memintamu memilih

Agent yang butuh kamu memilih salah satu dari beberapa jawaban bertanya dengan tombol (0.8.55), di Telegram dan
Discord: satu tombol per baris, masing-masing berisi kata-kata jawabannya. Tekan satu dan itulah jawabanmu:
pertanyaannya ditulis ulang dengan apa yang kamu pilih, tombolnya hilang, dan agent menjawabnya sebagai pesanmu
berikutnya. Menulis jawabanmu sendiri juga tetap bisa.

- **Pertanyaannya untukmu.** Di grup, tombol yang ditekan orang lain dibalas bahwa pertanyaan itu untukmu, dan tidak
  terjadi apa-apa.
- **Sekali.** Pertanyaan yang sudah dijawab, atau dari sebelum restart, meminta dijawab dengan kata-kata.
- **Ditanya lagi.** Saat agent menanyakan hal baru di chat itu, pertanyaan lama yang masih menunggu di sana ditutup:
  tombolnya akan menjawab sesuatu yang tidak ditanyakan lagi.
- **Di chat dashboard** pertanyaannya tampil dengan satu tombol per jawaban (0.8.56). Menekannya mengirim kata-katanya
  sebagai pesanmu, dan tombolnya tertahan selama agent menjawab. Pada pertanyaan yang sudah disusul pesan lain,
  tombolnya tetap terlihat, untuk dibaca.
- **Tanpa tombol** (WhatsApp, `nouride chat`), jawabannya muncul sebagai daftar bernomor di bawah pertanyaan: balas
  dengan nomornya, atau dengan kata-katamu sendiri.

## Mengedit pesan yang sudah kamu kirim

Di Telegram, Discord dan WhatsApp sebuah edit sampai ke agent, dan posisi pesan kamu menentukan apa yang
terjadi:

- **Belum dijawab** (masih menunggu gilirannya): agent menjawabnya sesuai koreksimu, sekali.
- **Sedang dijawab** (giliran itu sedang mengerjakannya): edit-nya sampai ke giliran itu di langkah
  berikutnya, seperti pesan yang dikirim selagi ia bekerja, sebagai koreksimu. Kamu dikabari
  "↪ Got your edit, I'll go by it from my next step."
- **Sudah dijawab**: agent ditanya lagi, diberi tahu bahwa itu edit dan apa isi pesan sebelumnya, supaya
  ia bisa bilang apa yang berubah. Cuma untuk edit dalam lima belas menit sejak pesan itu dikirim,
  seperempat jam yang sama setelah mana sebuah pesan terlalu lama untuk dijawab sama sekali: typo yang
  dirapikan di pesan lama gak memulai apa-apa.

Edit yang gak mengubah apa pun yang terlihat juga gak memulai apa-apa (Telegram dan Discord mengirim
ulang pesan ketika preview link-nya termuat), dan edit yang sekarang berbunyi perintah gak dijalankan:
kirim perintahnya sebagai pesan tersendiri. Di room, edit diarahkan seperti pesan apa pun: yang sekarang
menyebut agent sampai ke agent itu, dan yang gak menyebut siapa pun cuma mengubah apa yang didengar
para agent. Edit itu kata-kata: gambar yang diganti lewat edit gak dikirim ulang ke agent.

Balasan agent untuk sebuah edit mengutip pesan kamu. Di chat dashboard, pesan yang dijawab sebagai edit
diberi tanda kecil *edited* di bawahnya, begitu juga pesan yang diedit selagi giliran bekerja. `nouride turns`
menandai gilirannya `edited`, `nouride turns show` menyebut pesan yang mana, dan `nouride events` menutup
barisnya dengan `(edited)`; di stream tercatat sebagai `editOf`.

## Mengirim kata sandi atau kunci

Tempel kredensial ke chat dan daemon mengambilnya dari pesan kamu sebelum apa pun menyimpannya atau
model membacanya. Sebagai gantinya agent melihat sebuah handle, `$TMP_SECRET_` dan dua belas karakter,
dan daemon langsung mengabari kamu, di chat dan di dashboard:

> 🔒 Taken out of your message before anything stored or read it: a GitHub token ($TMP_SECRET_3F9A1C2B7D4E).
> The agent can use it in commands for an hour without seeing it.

Yang dikenali: format layanan yang paling banyak dipakai (penyedia model, Nougate, GitHub dan GitLab,
token bot Telegram dan Discord, cloud, Stripe, Midtrans dan Xendit, private key, web token, kata sandi
di dalam URL), dan nilai yang kamu berikan ke key yang bernama rahasia: `password: …`, `TOKEN=…`,
`"api_key": "…"`, `kata sandi: …`. Kata biasa, nama, path, atau potongan kode di situ tetap seperti yang
kamu tulis. Kata sandi yang ditulis di dalam kalimat tanpa `:` atau `=` tidak dicari (cara orang
menyebutnya tak terbatas), jadi kirim sebagai `password: …`, atau simpan dengan `/secret set`. Yang kamu
kutip juga dihitung: balasan ke pesan yang memuatnya ikut diambil dari kutipannya.

Agent memakai handle itu di dalam perintah, `curl -H "Authorization: Bearer $TMP_SECRET_…"`, dan
perintahnya menemukan nilainya di environment; apa pun yang dicetak perintah itu disamarkan. Nilainya
cuma ada di memori daemon (tidak pernah di riwayat percakapan, dashboard, baris log, atau request ke
model), dan hilang satu jam setelah kamu kirim, atau ketika daemon restart. Supaya tersimpan, minta agent
menyimpannya dengan sebuah nama, atau lakukan sendiri dengan `/secret set`. Agent yang menyimpannya mencatat untuk apa
secret itu di sampingnya (0.8.19): situsnya, username atau email pasangannya, apa yang memakainya. Keterangan itu bukan
rahasia, dan bisa kamu ubah di halaman Secrets dashboard; nilainya sendiri cuma bisa diganti.

Perintah yang mencetak file kredensial atau environment memberi handle yang sama, satu per nilai (lihat
[file kredensial](/id/docs/manual/approvals/#secret-yang-boleh-dipakai-agent-tapi-gak-pernah-dibacanya)), jadi `/secret` bisa
menampilkan `DB_URL in box:/srv/app/.env` di samping yang kamu kirim.

| | |
|---|---|
| `/secret` | Apa yang dipegang chat ini: tiap handle, jenisnya, dan sisa menitnya |
| `/secret undo` | Itu bukan rahasia: pesan terakhirmu kembali seperti yang kamu tulis, sebagai edit dari dirinya sendiri, dalam lima belas menit |
| `/secret set <nama> <nilai>` | Simpan nilai dengan sebuah nama, permanen, dan berikan ke semua perintah agent di chat ini sebagai `$NAMA`; `/secret replace` menimpa yang sudah ada. Nilainya juga diambil dari perintah itu, apa pun bentuknya |

Menyimpan nilai dengan nama hanya untuk admin, sama seperti `/daemon-restart`. [Secret guard](/id/docs/manual/approvals/#secret-guard) gak punya saklar sejak 0.8.0.
Platform kamu masih memegang pesan seperti yang kamu kirim, jadi hapus di sana kalau itu penting buatmu;
salinan milik Nouride tidak pernah memuatnya.

## Berapa lama sebuah balasan boleh berjalan

Selama kerjanya memang butuh (0.8.73). Sebuah giliran jalan terus selama masih mengambil langkah: yang ditulis agent,
tiap perintah atau tool yang ia jalankan dan hasilnya, dan langkah helper atau agent lain yang ia tunggu. Sama saja
untuk agent yang jalan di model dan yang jalan [di coding CLI](/id/docs/manual/external-agents/#cara-jalannya).

Yang menghentikannya adalah diam: satu jam tanpa satu langkah pun secara default, yang juga angka tertinggi yang bisa
diatur (`[llm.limits] max_turn_duration_ms`, atau **Turn budget** di Settings agent itu). `/stop`, atau Stop di
dashboard, menghentikannya saat itu juga. Sebelum 0.8.73 giliran dipotong satu jam setelah dimulai, sedang bekerja
atau tidak.

Giliran yang dihentikan karena diam bilang begitu, lalu lanjut sendiri dengan yang sudah dikerjakannya:

> ⚠️ I was stopped after 1 hour without a step. What I did so far is kept, and I'm carrying on now. If I
> don't, say "continue".

Agent diberi tahu perintah mana yang menggantung, jadi ia bisa memberinya batas waktu atau menjalankannya di
background. Ia lanjut sendiri sekali saja. Kalau dihentikan lagi, kerjanya diserahkan ke kamu: barisnya bilang
kerjanya disimpan, dengan tombol **Continue** di Telegram dan Discord, di chat satu lawan satu juga. Di kali
pertama pun kerjanya langsung diserahkan ke kamu kalau yang terpotong adalah perintah yang ia tanyakan dulu sebelum
dijalankan, misalnya menghapus sesuatu: cek dulu hasil perintah itu, lalu bilang "continue".

Di grup, atau di room dashboard, barisnya menyuruh men-tag agent itu dengan "continue": pesan di sana yang gak
men-tag siapa pun dijawab agent lain, atau gak dijawab sama sekali. Membalas (reply) baris itu juga bisa.

Coding CLI yang berhenti di tengah gilirannya dilanjutkan dengan cara yang sama. Run terjadwal gak: ia
[dicatat gagal](/id/docs/manual/schedule/#pagar-pengaman) dan jadwalnya yang menjalankannya lagi. Dan yang kamu hentikan
sendiri gak pernah lanjut sendiri, juga kalau agent baru saja bilang ia akan melanjutkan.

Agent yang jalan di model juga punya jumlah langkah: 250 kali pakai tool dalam satu balasan secara default (**Tool
budget**), dan setelah itu ia bilang sudah sampai mana.

## Ketika daemon restart di tengah giliran

Setiap langkah giliran disimpan saat itu juga: pesan kamu, setiap balasan model, setiap hasil tool.
Kalau daemon berhenti di tengah jalan, karena update, crash, atau listrik mati, gak ada yang hilang dari
kerja giliran itu, dan agent memberi tahu sampai mana ia tadi:

> ⚠️ I was interrupted by a restart while working on "deploy the site". Done: `read site.toml`,
> `git status`. Cut off: `exec ./deploy.sh` (it may have partly run). Everything I did is kept. If
> I'm back within 15 minutes I'll carry on by myself; after that I'll ask you first.

Kalau daemon kembali dalam 15 menit, agent melanjutkan sendiri dengan semua yang sudah dimilikinya.
Tool yang terpotong ditandai begitu, jadi agent mengecek dulu apa yang sudah dikerjakan tool itu
sebelum mengulang apa pun yang mengubah sesuatu. Kalau giliran itu terpotong sebelum mengerjakan apa
pun, agent bilang begitu dan menjawab pesan kamu setelah daemon kembali.

Kalau yang terpotong adalah perintah yang ia tanyakan dulu sebelum dijalankan, misalnya menghapus atau
mengirim sesuatu, ia gak melanjutkan sendiri (0.8.73), secepat apa pun daemon kembali: dikerjakan dua
kali lebih buruk daripada menunggu. Barisnya menyebut perintah itu dan menyerahkan kerjanya ke kamu.
Cek dulu hasilnya, lalu bilang "continue" kalau sisanya boleh dilanjutkan.

Ia melanjutkan sekali saja. Giliran yang justru sedang melanjutkan kerja yang terpotong gak
dilanjutkan lagi, jadi giliran yang bikin daemon crash gak bisa berputar terus: ia bilang kerjanya
disimpan, dengan tombol **Continue**. Run terjadwal gak dilanjutkan sama sekali.

Kalau daemon baru kembali lebih dari 15 menit kemudian, gak ada yang jalan sendiri: perintah yang
dijalankan sejam terlambat bisa jadi sudah bukan yang kamu mau. Sebagai gantinya agent bertanya ke
kamu, sekali, di chat tempat kerja itu berlangsung:

> I was cut off 1 hour ago while working on "deploy the site". I have not carried on by myself,
> since it was a while ago. Say "continue" and I will pick it up.

Bilang "continue" dan ia melanjutkan dari yang sudah disimpannya. Di Telegram dan Discord
pertanyaannya punya tombol **Continue** yang melakukan hal yang sama; di grup, yang menekannya orang
yang meminta kerja itu atau admin, dan kata-katanya menyuruh men-tag agent itu. Setelah listrik mati
atau crash, gak ada yang bisa disampaikan saat itu, jadi pertanyaannya datang bersama daftar apa yang
sudah selesai dan apa yang terpotong. Pertanyaan itu gak diajukan kalau kamu sudah menulis lagi di chat
itu, kalau kerjanya run terjadwal, atau kalau terpotongnya sudah lebih dari dua hari. Kalau mau kerjanya
benar-benar berhenti, pakai `/stop`, bukan restart.

Pesan dicatat begitu tiba, jadi pesan yang dikirim selama restart juga gak hilang. Yang dikirim dalam
15 menit terakhir dijawab begitu daemon kembali; yang lebih lama mendapat catatan singkat bahwa pesan
itu masuk saat daemon offline, bukan jawaban telat untuk pertanyaan kemarin. Pesan yang dikirim dua
kali oleh platform dijawab sekali, dan balasan yang terputus di tengah gak dikirim dua kali.

## Grup

Dua pengaturan menentukan perilaku agent di ruangan tempat ia gak sedang diajak bicara langsung:

- **`groups_require_mention`**: mati secara default. Kalau dinyalakan, agent mengabaikan obrolan di grup
  Telegram, Discord, dan WhatsApp yang gak menyebutnya. DM tetap menjawab semuanya, begitu juga room yang
  kamu buat di dashboard, yang ikut anggotanya: pesan tanpa tag dijawab orchestrator kalau ia ada di room
  itu, atau oleh satu-satunya agent di room itu, dan selain itu gak dijawab siapa pun.
- **`group_context_messages`**: 20 secara default. Ketika agent *memang* dipanggil, sekian pesan
  terakhir ikut serta, sehingga `@nouva ini gimana?` tiba bersama percakapan yang ditunjuknya.

Obrolan biasa tetap gak memicu apa pun. Ia diingat, bukan dijawab, dan agent gak mengungkitnya kecuali
kamu tanya.

Di grup, setiap baris yang dibaca agent berbentuk `Nama: …`, termasuk pesan yang men-tag-nya. Orang yang
ada di `[[people]]` disebut dengan namanya di sana, dari akun mana pun ia menulis; orang lain dengan nama
yang ditampilkan platformnya.

Keduanya berlaku untuk seluruh daemon, di `[agents]`, karena keduanya soal ruangan, bukan soal satu
agent; `group_context_messages` juga ada di halaman **Agents → Settings**. Satu koneksi bisa menimpa
keduanya, dan kolom group context di form koneksi menyatakan dengan jelas bahwa ia sebuah penimpaan.

Sebuah grup juga bisa menjawab satu pertanyaan untuk dirinya sendiri, dari dalam grup itu: **pesan di
sini yang gak men-tag siapa pun, siapa yang menjawabnya?**

- `/mention` menjawabnya dalam satu kalimat: apakah tag diperlukan, siapa yang menjawab pesan tanpa tag,
  dan dari mana setelannya (grup ini, gateway, atau daemon; di room yang dibuat di dashboard: aturan room
  itu sendiri, di atas).
- `/mention @NovelistBot` memberikan grup itu ke agent tersebut: tag gak diperlukan, dan ia menjawab
  setiap pesan di sini yang gak men-tag siapa pun. Agent-nya bisa disebut dengan nama bot-nya, id-nya,
  atau namanya (`/mention novelist`), dan di Discord dengan men-tag bot-nya.
- `/mention required`: tag diperlukan, dan pesan yang gak men-tag siapa pun gak dijawab siapa pun.
- `/mention default` menghapus setelan milik grup, jadi gateway dan daemon yang menentukan lagi, atau,
  di room dashboard, anggotanya.

Tag dan reply tetap menang: di grup yang diberikan ke novelis, `@Alice …` atau reply ke ucapan Alice
tetap milik Alice. Setelan ini hanya menentukan pesan yang gak menyebut siapa pun.

Di Telegram, satu topik adalah ruangan sendiri, jadi `/mention @NovelistBot` yang dikirim di dalam satu
topik memberikan topik itu ke novelis, dan topik lain tetap seperti semula.

Setelan milik grup menang atas setelan koneksi dan daemon, dan tetap tersimpan setelah restart. Ia milik
grupnya, bukan milik satu bot: kalau ada beberapa bot kita di grup itu, semuanya membaca setelan yang
sama, dan perintahnya dijawab sekali. Mengubahnya hak admin, sama seperti `/daemon-restart`; orang lain
diberi tahu begitu dan gak ada yang berubah. Di DM perintah ini gak berbuat apa-apa: DM selalu dijawab.
Pilihan yang sama ada di halaman **Groups** di dashboard, satu daftar per grup, dan yang dikatakan satu
tempat terlihat di tempat lainnya. Room yang dibuat di dashboard juga punya pilihan ini di **Room
settings**-nya: **Who answers a message with no tag**, untuk admin, di antara agent room itu sendiri.

`/mention@NovelistBot`, cara menu perintah Telegram menulis perintah untuk satu bot, dijawab oleh bot
itu: ia bilang siapa yang menjawab di sini sekarang, dan cara memberikan grup itu kepadanya.

Kalau agent yang disebut sebuah grup kemudian dihapus atau dimatikan, grup itu mengikuti orchestrator
lagi, dan `/mention` mengatakannya.

Di grup yang berisi beberapa bot kita, pesan yang gak menyebut siapa pun gak pernah dijawab oleh setiap
bot: ia dijawab sekali, oleh agent yang disebut grup itu, atau kalau gak ada, oleh orchestrator
([Gateway → Orchestrator adalah meja depan](/id/docs/gateways/overview/#orchestrator-adalah-meja-depan)).

Sampai 0.8.34 kata-katanya `/mention on` dan `/mention off`. Keduanya masih dibaca: `on` sama dengan
`required`, dan `off` berarti tag gak diperlukan tanpa agent yang disebut, yang dijawab orchestrator.

### Nama grup

Ruangan adalah satu chat di satu platform: grup WhatsApp atau Telegram, channel Discord, thread Discord
(ruangan sendiri), atau ruangan yang dibuat di dashboard. Masing-masing punya percakapan sendiri,
setelan `/mention` sendiri, dan memorinya sendiri.

Nama ruangan adalah nama dari platformnya: subject grup WhatsApp, judul grup Telegram, channel Discord
sebagai `#nama`, dan thread dengan namanya sendiri. Agent diberi tahu nama itu, dan nama itulah yang
dipakai `send`: "kirim ini ke Keluarga Besar". **Groups**, di samping People di dashboard,
menampilkan semua ruangan tempat agent bicara, beserta agent-nya dan siapa yang bicara di sana; admin
bisa mengganti namanya di situ, dan mengosongkannya mengembalikan nama dari platform. Dua ruangan
dengan nama yang sama gak ditebak: agent diperlihatkan keduanya dan memilih lewat alamatnya.

File grup di memori (`groups/<…>.md`) adalah tempat menyimpan apa yang dipelajari di sana, bukan
namanya. Mengganti nama file itu gak mengganti nama grup.

### Thread

Di thread Discord, jawaban pertama agent di sana tahu pesan yang memulai thread itu: pesan itu datang
di depan pertanyaan, sebagai `[This thread was started from a message in #channel by Nama: …]`.

:::caution
Semua yang diucapkan di sebuah ruangan menjadi konteks bagi agent di dalamnya, termasuk dari pengirim
yang belum kamu pasangkan. Kalau itu masalah, set `group_context_messages = 0`.
:::

**Di Telegram, semua ini gak berlaku sampai privacy mode dimatikan.** BotFather → `/setprivacy` →
Disable, atau jadikan bot admin. Kalau gak, Telegram memang gak mengantarkan pesannya.

## Dua agent dalam satu ruangan

Agent memanggil satu sama lain dengan tag. Nouva menulis `@nox benerin build ini`, Nox melihatnya dan
mengerjakannya. Room di dashboard bekerja dengan cara yang sama: kamu memilih agent-nya saat membuat
room, dan tag adalah cara sebuah pesan sampai ke salah satunya.

**Tag itulah serah terimanya.** Balasan *tanpa* tag gak sampai ke siapa pun, dan begitulah sebuah
pertukaran berakhir dengan wajar. Rem lunak itu bergantung pada model yang memilih untuk gak nge-tag,
jadi ada rem kerasnya juga: hanya sebuah mention yang merutekan pesan dari agent, bukan channel
binding, bukan pemilik gateway, bukan orchestrator, dan setelah `mention_max_hops` serah terima (5
secara default) daemon mengatakannya di chat lalu berhenti mengantarkan. Manusia yang bicara apa pun
mereset hitungannya, karena batas ini ada untuk membatasi obrolan *tanpa pengawasan*. Di aplikasi chat
yang punya tombol (Telegram, Discord), baris itu membawa tombol **Continue** (0.8.33): sekali tekan,
serah terima yang tadi dihentikan diantarkan dan hitungannya mulai lagi.

Kedua agent berbagi direktori kerja (`workspace/shared/`), dan itulah yang membuat serah terima
bermakna: build yang diminta diperbaiki Nox ada di tempat yang benar-benar bisa dibuka Nox.

**Tiap agent diberi tahu apa yang sedang dikerjakan yang lain (0.8.33).** Di room, pesan yang dijawab
sebuah agent menyebut agent lain mana yang sedang bekerja di situ, permintaan apa dan sudah berapa
lama, dan mana yang sedang tidur. Jadi sebelum nge-tag, ia sudah tahu pekerjaannya bakal menunggu. Ia
juga diberi tahu apa lagi yang jalan di box: gilirannya sendiri di chat lain, helper, misi, dan
perintah latar beserta foldernya, paling banyak enam dan sisanya dihitung. Pekerjaan yang diminta
orang lain di chat pribadi disebut tanpa isinya, cuma jenisnya, foldernya, dan lamanya. Ini memberi
tahu agent dan gak mengunci apa pun: menghindari tabrakan tetap keputusan agent.

**Yang dikerjakan satu agent untuk agent lain sampai ke keduanya (0.8.38).** Saat sebuah agent
meminta sesuatu ke agent lain, atau memulai misi untuknya, laporannya kembali ke agent yang meminta.
Dulu cuma itu: agent yang mengerjakan gak punya jejaknya di chat miliknya sendiri, jadi saat kamu
menyebutnya di sana ia membacanya sebagai kabar baru dan mulai dari nol. Sekarang, selama sehari
setelah pekerjaan seperti itu selesai, agent yang mengerjakan diberi tahu di chat miliknya apa yang
ia kerjakan, untuk agent mana, dan bagaimana hasilnya. Dan begitu ia menjawab kamu di chat pribadi
miliknya, agent yang meminta diberi tahu, di giliran berikutnya untuk kamu, bahwa kalian sudah
bicara dan bagaimana jawaban itu dimulai. Isinya cuma sampai di tempat orangnya sama, atau di chat
tempat pekerjaan itu diminta; di tempat lain agent cuma diberi tahu bahwa ia mengerjakan sesuatu
untuk agent lain, dan kapan. Yang dikatakan di room gak pernah dibawa keluar dari room itu.

**Agent yang ditanya agent lain menjawab sendiri di room (0.8.39).** Saat sebuah agent bertanya ke agent
lain dengan `ask_agent` dan agent itu ada di room yang sama, jawabannya juga muncul di situ sebagai
pesannya sendiri: di room yang dibuat di dashboard, di atas balasan agent yang bertanya; di grup
Telegram, Discord atau WhatsApp, dari bot-nya sendiri. Agent yang bertanya tahu room sudah membacanya,
jadi ia cukup menambahkan bagiannya sendiri tanpa mengulang. Tag di dalam jawaban seperti itu gak
menyerahkan pekerjaan ke siapa pun. Agent yang gak ada di room itu, atau gak punya bot sendiri di grupnya,
tetap bekerja di belakang chat seperti sebelumnya, dan kata-katanya sampai ke kamu lewat agent yang
bertanya.

Di aplikasi chat, agent yang ditanya agent lain punya baris langkahnya di chat, lewat bot agent yang
bertanya: `[nox] ✓ 2 steps · 16s`. Di chat satu lawan satu, baris itu satu-satunya tanda agent yang
ditanya ikut bekerja, jadi tetap ada. Di tempat agent yang ditanya menjawab sendiri, jawabannya sudah
jadi tandanya dan baris itu gak dikirim. Baris itu tetap dikirim kalau jawabannya ternyata gak bisa
disampaikan: bot-nya gak bisa mengirim ke situ, atau ia selesai tanpa ada yang dikatakan.

**Jawaban agent yang ditanya, di chat dashboard (0.8.56).** Di atas balasan agent yang bertanya ke agent
lain, chat di dashboard punya satu baris untuk tiap agent yang ditanya: wajah agent itu dan "Answer from
Nox", tertutup sampai kamu buka, lalu apa yang ditanyakan dan jawabannya dengan kata-katanya sendiri. Kalau
beberapa agent ditanya sekaligus, masing-masing punya barisnya sendiri. Jawaban yang datang dari background
ada di turn yang dibangunkannya, di bawah catatan yang menyebutkannya. Jawaban yang sudah tampil di room
sebagai pesan agent itu sendiri gak dapat baris kedua. Telegram, Discord dan WhatsApp tetap seperti
sebelumnya.

**Apa yang sedang ditunggu chat, di atas kotak ketik (0.8.56).** Selama sebuah agent menunggu agent lain
yang ditanyanya, atau menunggu helper, chat di dashboard menampilkannya sejak detik pertama, di strip yang
juga mendaftar job background: wajah dan nama agent yang ditanya, apa yang ditanyakan, dan keadaannya:
working, needs you (ada approval darinya yang menunggu di chat ini), done atau failed. Masing-masing punya
tombol Stop sendiri: agent yang bertanya diberi tahu bahwa yang itu dihentikan, lalu lanjut tanpanya. Begitu
sebuah pertanyaan atau helper pindah ke background, ia tampil sebagai job, dengan Stop yang sama.

**Agent yang ditanya lagi tahu apa yang ditanyakan sebelumnya (0.8.56).** Agent yang ditanya agent lain
jalan tanpa percakapannya sendiri. Kalau ditanya lagi di percakapan yang sama, ia diberi apa yang agent itu
tanyakan padanya di sana sebelumnya dan apa jawabannya, sebagai pekerjaan yang sudah selesai, jadi "cek lagi"
mulai dari apa yang sudah ditemukannya. Paling banyak 12.000 karakter, yang terbaru didahulukan. Hanya
pertanyaan dari agent yang sedang bertanya, di percakapan ini: pertanyaan agent lain gak diberikan, dan
`/new` ikut membawa pergi pertanyaan-pertanyaan itu bersama percakapannya. Apa yang ditanyakan dan dijawab
disimpan di memory chat atas nama agent yang ditanya, dan bisa ditemukan mulai besok seperti isi chat lainnya.

**Kalau pekerjaan hasil serah terima gagal.** Kalau agent yang menerima pekerjaan gagal, atau dihentikan
karena diam untuk kedua kalinya, baris yang ditinggalkannya membawa tombol **Continue** dan **Hand to**
untuk paling banyak tiga agent lain di room (0.8.33). Continue membuat agent yang sama melanjutkannya. Hand to memberi agent
lain apa yang tadi diminta ke agent pertama. Siapa pun yang boleh bicara dengan agent itu di room
bisa menekannya, sekali, dan baris itu lalu menyebut siapa memilih apa. Tanpa tombol, baris itu
mengatakan hal yang sama dengan kata-kata: tag agent itu dengan "continue", atau tag agent lain.

**Kalau permintaanmu sendiri gagal di room.** Kalau agent sudah mengerjakan sebagian, baris yang ditinggalkannya
bilang begitu dan membawa tombol **Continue** (sejak 0.8.35), jadi kamu gak perlu men-tag-nya lagi. Kamu, atau
admin, bisa menekannya, sekali. Di chat satu lawan satu bilang "continue" sama pendeknya, jadi tombolnya cuma ada
di bawah kerja yang sudah pernah lanjut sendiri sekali, atau yang terpotong di perintah yang agent tanyakan dulu
(0.8.73).

**Di chat satu lawan satu ini gak bekerja begitu, dan memang gak bisa.** Setiap bot punya
percakapan pribadinya sendiri dengan kamu, jadi tag yang ditulis di DM gak sampai ke siapa pun, bot
agent yang di-tag gak pernah melihat pesannya. Di sana agent menyerahkan pekerjaan lewat tool
`ask_agent`: agent yang lain berjalan di belakang percakapan dengan skill dan izinnya sendiri,
progresnya muncul berlabel `[nox]`, dan jawabannya kembali ke agent yang bertanya. Yang sedang kamu ajak
bicara tetap satu-satunya yang berbicara. Kalau agent lain itu butuh lebih dari semenit, yang sedang kamu
ajak bicara bilang ia masih mengerjakannya dan kamu bisa lanjut ngobrol; jawabannya datang sendiri begitu
siap, lengkap dengan keterangan itu soal apa.

Gak ada yang perlu dikonfigurasi. Prompt memberi tahu setiap agent mana dari dua ini yang berlaku di
chat tempatnya berada, dan `mentions_enabled = false` mematikan keduanya. Sakelar itu dan batas hop-nya
ada di **Agents → Settings**.

## Yang sedang dijalankan agent, dilihat dari chat-nya

Dulu chat cuma bilang "Working": perintah yang ditinggal jalan di background, server yang dinyalakan agent,
dan mission tampilnya di halaman lain, dan dari chat kamu tahu cuma dari kata-kata agent-nya sendiri. Sejak
0.8.63 strip yang sama di atas kotak ketik mendaftar semua yang sedang jalan atau menunggu dari percakapan
itu:

- perintah di background, dengan barisnya sendiri;
- perintah yang ditinggal jalan oleh CLI coding agent setelah jawabannya (`run_in_background` Claude Code), dengan nama
  CLI-nya, "left running", dan perintahnya seperti yang ditulis agent, secret-nya disamarkan (0.8.64). Itu milik CLI-nya
  sendiri: gak ada Stop, selesai sendiri, dan CLI-nya bilang hasilnya di chat. Dibaca di Linux dan macOS;
- helper yang dinyalakan Claude Code sendiri dan ditinggal kerja di background (tool `Agent`-nya), sebagai "Claude
  Code's helper", "working", dan untuk apa ia dinyalakan (0.8.71). Itu juga milik CLI-nya sendiri, gak ada Stop, dan
  agent bilang hasilnya di chat. Restart atau update yang diminta menunggunya, seperti perintah yang ditinggal jalan;
- server (dev server, tunnel), yang bilang ia melayani sampai dihentikan;
- helper dengan goal-nya, dan agent yang ditanya dengan namanya dan apa yang ditanyakan;
- mission dengan namanya: working, needs you, atau draft yang belum dimulai.

Tiap baris bilang sejak kapan dan keadaannya, dan kalau ditekan membuka halamannya sendiri: halaman mission-nya, atau
[halaman job-nya](/id/docs/manual/dashboard/#helpers), termasuk yang ditinggal jalan oleh CLI coding (0.8.72). Yang masih ditunggu sebuah giliran belum punya halaman. Stop bertanya sekali, lalu
menghentikannya. Tombolnya gak digambar kalau kamu gak boleh menghentikannya: akun yang cuma bisa membaca gak
menghentikan apa-apa, dan mission dihentikan oleh yang boleh mengubahnya. Baris strip-nya menghitung tiap
jenis dan bisa melipat daftarnya. Ia mengikuti apa yang mulai dan selesai dengan sendirinya, tanpa reload.

Chat cuma menampilkan pekerjaannya sendiri. Yang dijalankan agent yang sama dari percakapan lain dihitung
di satu baris paling bawah, "2 more from other chats", yang membuka Work. Di situ gak pernah disebut apa
isinya: sebuah perintah atau goal bisa memuat apa yang dikatakan chat lain itu.

Di Telegram, Discord, dan WhatsApp, `/status` menyebut daftar yang sama di bawah baris state-nya:

```
State: working (3 jobs, 2 missions)
Running from this chat (4):
- A command · 4m: `bun run build`
- A server · 2h 10m · serves until stopped: `bun run dev`
- A command Claude Code left running · 3m: `whisper talk.mp3 --model small`
- A mission · 35m · working: Tidy the old logs
And 2 more from other chats.
```

`/helpers` dan `/backgrounds` menyebut lebih banyak tentang masing-masing, beserta job-nya.

## File

Kirim file ke agent dan file itu disimpan untuk percakapan tersebut, lalu agent diberi path-nya. File
yang dikirim di satu chat gak bisa dibuka dari chat lain. Gambar dilihat kalau `read_images` menyala,
oleh model milik agent itu sendiri kecuali kamu menyebut yang lebih murah di `[media] image_model`.
Dokumen **gak** dikirim ke model sama sekali: agent membukanya dengan `read` atau sebuah perintah, jadi
sebuah PDF gak berbiaya apa pun sampai agent benar-benar melihatnya. Voice note dikirim ke model hanya
kalau model itu bisa mendengarnya (`read_audio`).

Gambar yang sangat besar, tangkapan layar panjang atau foto langsung dari kamera, dikirim ke model sebagai
salinan yang lebih kecil: gak ada sisi yang lebih dari 2.576 piksel, sebanyak yang dibaca model (0.8.35).
File kamu gak diubah. Nouride membuat salinannya dengan ffmpeg; di mesin yang gak punya ffmpeg gambar itu
gak ikut dikirim, dan agent diberi tahu ukurannya dan bahwa gambarnya terlalu besar, jadi ia bisa minta
yang lebih kecil. Sebelumnya, satu gambar seperti itu bisa membuat semua giliran berikutnya di
percakapannya gagal, karena penyedia model menolak seluruh permintaannya. `[media] max_image_side`
mengatur angkanya, untuk model yang membaca lebih besar.

Agent mengirim file balik dengan `send`. Ia gak akan mengirim file kredensial, atau file apa pun
yang memuat nilai salah satu secret agent itu, karena file di platform chat gak bisa disamarkan.

File untuk chat lain dikirim dengan `send` dan `to` (0.8.69): "kirim PDF ini ke Keluarga Besar". File itu
sampai di sana di bawah kata-kata agent sebagai caption-nya, beberapa file sebagai satu kiriman, dan
kamu ditanya dulu, seperti pesan apa pun ke chat lain; pertanyaannya menyebut nama file-nya. File-nya
diperiksa seperti `send` memeriksanya, sebelum kamu ditanya. Chat tujuannya menyimpan satu salinan
bersama file-filenya sendiri, jadi agent di sana, kalau ditanya soal "file yang kamu kirim", tahu file
yang mana dan bisa membukanya. Kalau tujuannya chat di dashboard, pesan itu tampil di sana sebagai
pesan agent, di bawah catatan bahwa ia dikirim dari chat lain, dengan file-nya yang bisa dibuka.
`send` tanpa `to` cuma menjangkau chat tempat ia diminta, dan karena itu ia gak bertanya ke siapa pun.

File Markdown yang dikirim sendirian ke aplikasi chat datang dengan satu baris tambahan, **Open it as a
page**, dan sebuah link (0.8.39). Aplikasi chat menampilkan file seperti itu sebagai teks mentahnya;
link itu membukanya di Workspace dashboard, dengan judul, tabel dan diagramnya digambar. Link-nya ditulis
Nouride, untuk orang yang admin dan kalau `[dashboard] public_url` diisi
([Link dari chat](/id/docs/manual/dashboard/#link-dari-chat)).

Beberapa file yang satu kesatuan, slide carousel atau halaman hasil scan, dikirim dalam satu kiriman, berurutan:
satu album di Telegram dan satu pesan di Discord, masing-masing sampai sepuluh file, dan satu per satu di
WhatsApp. Tiap file dicek dulu, jadi satu set sampai utuh atau tidak sama sekali. Di dashboard, gambar dan video
dari satu pesan jadi satu album, paling banyak empat kotak dengan jumlah sisanya di kotak terakhir (0.8.50);
semuanya terbuka sebagai satu set, dan **Download all** menyimpan file satu balasan sebagai satu `.zip` (0.8.39).

### Stiker, lokasi, kontak, dan polling

Di Telegram dan WhatsApp, semua ini sampai ke agent seperti pesan lainnya (0.8.75):

| Yang kamu kirim | Yang diterima agent |
|---|---|
| Stiker | Gambarnya. Dari stiker yang bergerak, satu gambar diam |
| Lokasi | Koordinatnya, ditambah nama dan alamat kalau itu sebuah tempat di peta |
| Live location | Tempat yang ditunjukkannya waktu kamu mengirimnya. Agent gak diberi tahu waktu kamu berpindah |
| Kontak | Nama, perusahaan, nomor telepon, dan alamat email. Foto, tanggal lahir, atau alamat rumah di kartunya gak diteruskan |
| Polling | Pertanyaannya, pilihannya, dan apakah satu orang boleh memilih lebih dari satu. Hasil pemilihannya gak ikut |

Gak satu pun bisa memuat tag. Di grup yang agent-nya cuma menjawab kalau di-tag, balas lokasinya dengan tag dan
pertanyaanmu, atau kirim lokasinya sebagai balasan ke pesan agent itu. Nama agent di dalam polling atau di kartu
kontak gak memanggilnya.

Sebagian stiker WhatsApp adalah gambar yang diputar sendiri oleh ponsel, tanpa gambar di dalam file-nya. Agent diberi
tahu bahwa stiker seperti itu dikirim, dan apa yang ditunjukkannya kalau WhatsApp menyebutkannya.

## Dari terminal

```bash
nouride chat            # orchestrator
nouride chat nouva      # panggil satu per nama
```

Pesan lewat gateway `local` sungguhan milik daemon yang sedang jalan, jadi routing, hook, antrean, tool
loop dan penyimpanan sesi berjalan persis seperti untuk platform chat. Perintah slash jalan. Approval
muncul di tempat dan dijawab dengan satu tombol: `y`, `a` untuk selalu, atau `n`.

Ia juga jalan non-interaktif, stdin yang di-pipe terdeteksi, dan approval dicetak alih-alih
ditanyakan, dan begitulah tes end-to-end berbicara dengan daemon.

[Chat lewat terminal →](/id/docs/gateways/cli-chat/)
