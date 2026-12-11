---
title: Dashboard
description: Berkeliling antarmuka web, untuk apa setiap halaman, dan antrean-antrean yang sering tertukar.
---

Dashboard adalah aplikasi React yang disajikan langsung oleh daemon, di port yang sama dengan
segalanya:

```
@@DASHBOARD_URL@@
```

Ini antarmuka operator untuk apa pun yang dimiliki **agent**. Ia bukan versi murahan dari CLI: wizard
setup dan `nouride setup` menjalankan kode yang sama, dan halaman Skills menulis file yang sama dengan
`nouride skills on|off`.

![Home: yang butuh kamu, yang sedang jalan, dan Quick chat](/media/dashboard-overview.png)

## Peta

Menunya diurutkan menurut seberapa sering halamannya dibuka: **Home, Chats, Work, dan Agents** tiap hari, **Skills**,
**Connectors** dan **Memory** sesekali, **System** untuk admin, dan semua yang cukup diatur sekali ada di balik
**Settings**.

```
Home                yang menunggumu · yang sedang di jalan · automation hari ini · agent kamu · box-nya · pemakaian AI hari ini
Chats               agent dan room kamu dalam satu daftar, plus grup tempat mereka ada di aplikasi chat
Work
  Overview          yang menunggu kamu, dijawab di situ; misi yang sedang jalan; helper, job dan
                    service yang jalan; automation hari ini dalam satu garis
  Automations       semua yang jalan sendiri, sesuai jadwal, saat webhook dipanggil, atau manual:
                    buat, ubah langkahnya, jalankan sekarang, lihat hasil tiap run
  Missions          kerjaan panjang yang diselesaikan agent sendiri: yang butuh kamu, yang jalan, yang selesai; Limits
  Helpers           helper, perintah dan agent yang ditanya, yang dibiarkan agent jalan: langkahnya, Stop
Agents
  Agents            Office, tiap agent sebagai satu baris di bawahnya, New Agent (admin), dan Settings seluruh daemon
    └ <agent>
        Files           IDENTITY.md, SOUL.md, AGENTS.md, MEMORY.md, config.toml
        Model           provider profile dan model yang dipakai agent ini
        Brain           milik agent eksternal, menggantikan Model: CLI, akun, preset, dan model-nya,
                        plus model Nouride sendiri untuknya
        Workspace       folder miliknya sendiri, untuk dilihat-lihat          (admin)
        Connections     bot dan nomor tempat ia menjawab
        Access          apakah ia menerima pengirim baru, seberapa banyak ia bertanya, jumlah pengirimnya
                        (terbuka untuk semua: jumlah percakapan dan orang hari ini, dan jalan ke daftarnya)
        Skills          semua skill di kumpulan, dan mana yang dibawa agent ini
        Connectors      server MCP instalasi yang dipakai agent ini
        Settings        batas tool dan turn-nya, job senyap, dan tool apa saja yang dimilikinya
        Look            kucingnya di Office
  Workspace         tempat para agent bekerja: folder tiap agent, dan folder bersama   (admin)

Skills              Skills Workshop: Live · Off · Pending · Explore
Connectors          server MCP instalasi: Installed · Explore, saklar per agent
Memory
  Knowledge & Memory   Knowledge · Agent notes · People · Timeline · Shared · Proposals · Settings, dan graph
  People            nama dan catatan untuk manusia yang mereka ajak bicara
  Groups            ruangan tempat mereka bicara: nama tiap ruangan, agent-nya, siapa yang bicara di sana
System                                                                        (admin)
  System            apa yang sedang dipakai mesin ini: RAM, disk, apa yang makan tempat
  Logs              Daemon · Audit · Schedule · Helpers
  Files             apa yang disimpan Nouride di mesin ini: dibaca, diunduh, dibersihkan
  Update            versi yang jalan, rilis terbaru, dan cara memasangnya

Settings
  Models and keys
    Models          Model providers: endpoint, wire format, kredensial;       (admin)
                    Coding CLIs: akun tiap CLI dan login-nya;
                    Model tiers (tombol): tiga tingkat, milik tiap helper
                    Open Nougate (tombol): halaman Nougate di dalam daemon:
                    nyala atau mati, akun, pemakaian
    Secrets         kredensial, untuk apa masing-masing, password backup      (admin)
  Reaching out
    Integrations    aplikasi AI lain yang menjangkau memori, satu key per aplikasi (admin)
    Web Search      tempat agent mencari: sumber gratis, Brave, Exa, SearXNG, sendiri (admin)
  People and sign-in
    Access          siapa yang boleh bicara dengan agent: Pending · Approved · Denied · Blocked · History
    Open agents     agent yang boleh ditulis siapa saja, satu per satu: siapa yang menulis, yang diizinkan, yang diblokir
    Users           akun dan peran (edisi Pro)                                (admin)
    My Account      username, nama, password
  This box
    My Box          perangkatnya sendiri (hanya Box yang sudah dipasangkan)   (admin)
    Logs            Schedule · Helpers, untuk yang bukan admin
    Update          halaman yang sama, untuk yang bukan admin
```

Work, Agents, Memory, dan System masing-masing berisi beberapa halaman, tampil sebagai tab di bagian atas tiap halamannya.
Setiap tab tetap punya alamat sendiri, jadi link ke salah satunya tetap membukanya. Work terbuka di **Overview**,
dan angka di sebelah Work di menu, yang juga ada di tab itu, adalah jumlah yang menunggu di sana.

**Overview** dibaca dari atas ke bawah. Sapaannya bilang dalam satu kalimat berapa hal yang menunggu kamu dan apa
yang sedang jalan, dengan tombol yang membuka chat dengan orchestrator untuk menitipkan tugas. Di bawahnya ada satu
kartu untuk tiap hal yang menunggu, dijawab langsung di kartunya: tool call dengan **Allow once** dan **Deny**,
langkah automation dengan **Continue** dan **Stop**, pertanyaan misi dengan **Answer**. **On the road** menggambar
tiap misi yang sedang dikerjakan sebagai jalan: siapa yang mengerjakan, sudah berapa lama, sedang di langkah mana,
dan sudah sejauh apa checklist-nya, dengan nama langkah-langkahnya di bawah misi yang pertama. **Helping out** berisi
satu kartu untuk tiap helper, job di background, agent yang ditanya, dan service yang jalan, lengkap dengan punya
siapa dan untuk apa. **Automations today** adalah satu garis hari ini: yang sudah jalan dan hasilnya (yang gagal
dengan baris pertama alasannya), sekarang, dan yang jalan berikutnya, dalam timezone yang dipakai automation-mu.
Kalau gak ada yang menunggu dan gak ada yang jalan, halamannya bilang begitu.

**Settings** adalah halaman berisi kartu dalam empat kelompok, tiap kartu dengan satu baris tentang gunanya halaman
itu, plus kotak pencarian yang menemukan halaman dari namanya atau baris itu. **Restart**, **Documentation**, dan
**Community** (server Discord Nouride) ada di bagian bawahnya. Di sidebar, halaman-halaman milik Settings cuma tampil di bawahnya selagi kamu sedang di Settings atau
di salah satunya.

Halaman khusus admin **gak muncul** di menu maupun di Settings bagi yang gak boleh memakainya, bukan muncul lalu
menolak.

Di bagian bawah sidebar, **Your box** menunjukkan apakah box-nya jalan dengan baik dan versi berapa yang jalan, plus
keterangan kalau ada versi yang lebih baru. Seluruh kartunya membuka halaman Update, ada versi baru atau tidak. Di
bawahnya, di samping namamu: tampilan siang atau malam, **Reload** (0.8.50), dan Sign out. Reload memuat ulang
dashboard, seperti reload di browser, untuk tempat yang gak punya tombol itu: jendela Nouride Home, dashboard yang
dipasang di HP. Kamu kembali ke halaman yang tadi kamu buka.

Judul tab browser menghitung semua yang menunggu kamu, `(2) Nouride`, jadi tab yang ditinggal di belakang tetap
memberi tahu.

**Di HP**, ada bar tab di bagian bawah berisi Home, Chats, Work, dan Agents, dengan angka milik Work di situ, plus
**More**, yang membuka sisa menunya sebagai lembar yang naik dari bawah. Header dengan nama Nouride ikut naik bersama
halamannya saat kamu scroll ke bawah, dan baris tab dan filter milik halaman itu tetap di atas (0.8.39). Panel yang naik dari bawah layar (More, form untuk menambah
langkah automation, daftar untuk memulai chat) punya nama dan tombol tutup di bagian atasnya, dan geser ke bawah di
bagian atas itu menutupnya. Semua yang kamu tekan di sana minimal 32 piksel lebar dan tingginya, di setiap halaman menu.
Di chat, Enter membuat baris baru di HP atau tablet dan tombol kirim yang mengirim (0.8.39); dengan keyboard, Enter
mengirim dan Shift+Enter membuat baris baru.

**Di layar utama HP**, dashboard terbuka seperti aplikasi: ikonnya kucing Nouride, Chats tampil duluan, di jendelanya
sendiri. Buka dashboard di alamat `https://`-nya. Chrome atau Edge menawarkan **Install** (di bilah alamat, atau di menu
browser sebagai **Add to Home screen**). Di iPhone, buka di Safari, tekan **Share**, lalu **Add to Home Screen**.
Aplikasinya punya login sendiri, jadi kamu login sekali di dalamnya. Setelah box di-update, aplikasinya langsung membuka
versi baru, sama seperti di browser.

**Di Chats** menunya dilipat jadi ikon saja, supaya daftar chat dan percakapannya muat berdampingan. **Expand** di bawah
menu yang terlipat membukanya lagi, dan browser mengingat pilihan itu. Menunya juga terlipat sendiri waktu kamu membuat
atau mengubah automation (0.8.54), supaya kanvasnya lega, dan pilihan di sana diingat terpisah dari Chats. Halaman lain
tetap dengan menu penuh, dan HP tetap dengan bar tab-nya.

**Tampilannya** krem lembut di siang hari dan ungu keabuan di malam hari. Ia mengikuti setelan perangkatmu sampai kamu
memilih sendiri lewat tombol matahari atau bulan di sebelah namamu. Kucing Nouride menyapa kamu di Home, menemani
di halaman yang masih kosong, dan duduk di sebelah judul halaman seperti Automations dan Secrets. Selama halaman dimuat,
kamu melihat kerangkanya: bentuk abu-abu di tempat isinya nanti muncul.

**Update** adalah tab di **System** untuk admin, dan kartu di Settings untuk yang lain. Versi di bawah logo menampilkan
titik kalau ada rilis yang lebih baru, dan badge di bagian atas Home, **Your box**, serta tombol di sebelah versi pada
halaman System masing-masing membuka halamannya. Cek, unduh, dan pasang adalah tiga
langkah terpisah, karena cuma yang terakhir yang me-restart daemon, dan itu pun menunggu sampai gak ada yang jalan.
[Update →](/id/docs/deployment/updating/)

**Restart**, di sebelah badge update di bagian atas Home, me-restart daemon untuk perubahan yang membutuhkannya. Ia
bertanya dulu, menunggu sampai gak ada yang jalan, menawarkan **Restart now** selama menunggu, dan memberi tahu begitu
daemon kembali. Cuma admin atau operator yang melihatnya, di situ dan di bagian bawah Settings.

## Home

Home dibuka dengan sapaan dan satu baris tentang apa yang sedang terjadi: berapa agent yang bangun, berapa misi yang
sedang di jalan, dan apa yang menunggumu menurut jenisnya (*2 answers and 12 facts wait for you*). Di pojok sapaan, box-nya bilang apakah semua berjalan baik, versinya, dan
sudah berapa lama nyala, di sebelah badge update dan **Restart**; hal yang perlu dicek tampil sebagai kartu tepat di
bawahnya. Kalau CLI coding yang dipakai salah satu agent kamu punya update, admin melihat badge kedua di sana, misalnya
**Claude Code update out** (0.8.38), yang membuka **Models → Coding CLIs**. Lalu, berurutan:

- **Waiting for you.** Siapa yang bertanya (*Claude and Nix each asked you something*) dan dua hitungan: jawaban, dan
  fakta memory yang ingin disimpan atau diubah oleh proses malam. Home gak menjawab satu pun. Kartunya membuka Work,
  tempat tool call yang ditunggu agent, pertanyaan sebuah misi, dan langkah automation dijawab; hitungan faktanya
  membuka Memory. Permintaan untuk bicara dengan agent, skill yang perlu ditinjau, atau dokumen yang disimpan agent
  untuk sebuah koleksi ikut dihitung bersama jawaban dan disebut di bawahnya, masing-masing satu baris yang membuka
  halamannya. Fakta dan dokumen ditampilkan ke yang boleh memutuskannya: admin atau operator.
- **On the road.** Misi pertama yang sedang dikerjakan, digambar sebagai jalan: kucingnya melaju sejauh checklist-nya
  sudah jalan, menuju bendera. Di bawahnya, langkah yang sedang dikerjakan dan berapa helper yang jalan bersamanya
  (*at the upgrade run · 3 helpers alongside*), plus berapa misi lain yang juga di jalan. Namanya membuka misinya.
- **Automations today.** Automation terakhir yang jalan beserta hasilnya, sekarang, dan yang berikutnya, dari atas ke
  bawah. Namanya membuka automation-nya.
- **Your agents.** Office versi kecil, dan di sebelahnya tiap agent sebagai chip: kucingnya, namanya, mahkota di
  orchestrator, dan titik untuk apa yang sedang ia kerjakan. Chip membuka agent-nya; gambarnya membuka Agents, tempat Office berada.
- Lalu pemakaian AI hari ini, dilipat jadi satu baris, dan catatan setup kalau saat terakhir dinyalakan ada yang
  ditemukan.

Tiap kartu tetap di tempatnya apa pun isinya, dan membuka Work, yang overview-nya bilang hal yang sama lebih panjang.
Kartu yang gak punya apa-apa untuk dibilang, bilang begitu. Kalau gak ada yang menunggu, kucingnya bilang *Nothing is
waiting for you*: lagi tidur, lagi ngopi, atau bersandar di skuternya, gambarnya beda tiap kali kamu buka Home. Chat
dimulai dari **New chat** di sapaan, atau dari tombol chat yang melayang di setiap halaman.

## Chat di setiap halaman

Di setiap halaman selain Chats, ada tombol bulat bergambar wajah agent di pojok jendela; di HP letaknya di atas bar
tab. Tekan, dan chat kecil terbuka di atas halaman: kartu di pojok kalau di laptop atau tablet, lembar yang naik dari
bawah layar kalau di HP. Halamannya tetap di tempat, jadi kamu bisa sambil melihatnya waktu bertanya. Tekan tombolnya
lagi, tekan Escape, atau pakai tombol minimize di panel untuk menyembunyikannya: gak ada yang berakhir, dan agent yang
sedang bekerja tetap lanjut. Yang sudah kamu tulis tapi belum dikirim masih
ada di kotaknya waktu kamu buka lagi.

- **Agent yang mana.** Pertama kali, chat terbuka dengan orchestrator-mu; setelah itu dengan agent yang terakhir kamu
  pakai di situ. Di halaman milik satu agent, chat terbuka dengan agent itu. Tekan nama agent di atas panel untuk
  memilih yang lain.
- **Percakapan yang sama dengan di Chats.** Untuk tiap agent, panel menampilkan percakapan satu-lawan-satu terbarumu
  dengannya, yang dibuka barisnya di Chats, dan memulai yang baru kalau belum ada. Yang kamu kirim di panel ada di
  Chats, begitu juga sebaliknya, lengkap dengan langkah agent, file-nya, izin yang ia tunggu, dan **Stop**, seperti di
  Chats. Tombol panah di atas panel membuka percakapan yang sama di halaman Chats. Room dan grup tetap di Chats.
- **Model dan effort-nya.** Ikon kilau di atas panel membuka panel yang sama dengan yang dimiliki percakapan di Chats
  (0.8.46): pilih model dan effort hanya untuk percakapan ini, mulai pesan berikutnya. Tombolnya berwarna selama
  percakapan itu memakai pilihannya sendiri.
- **Percakapan baru.** Ikon balon chat dengan tanda plus, di atas panel, memulai percakapan baru dengan agent yang
  sedang dipilih di panel. Pesan pertamamu yang memulainya, dan panel tetap di percakapan itu. Kalau panel ditutup
  tanpa menulis apa-apa, ia terbuka lagi di percakapan terbarumu.
- **Halaman mengikuti agent.** Saat agent membuat atau mengubah sesuatu yang punya halaman sendiri, misalnya
  automation yang ia usulkan atau mission yang ia mulai, halaman di bawah chat memuat ulang datanya sendiri, dan
  sekali lagi setelah agent selesai menjawab. Tombol di bawah jawabannya, **Open in Automations** untuk automation,
  membawamu ke yang ia buat. Di halaman untuk membuat automation baru, yang dibuat agent untukmu langsung terbuka
  di situ dengan langkah-langkahnya; kalau form-nya sudah kamu isi, halamannya tetap dan tombol itu jalannya.
- **Agent tahu halaman mana yang sedang kamu buka.** Tiap pesan dari panel memberi tahu agent halaman tempat pesan itu
  ditulis: nama halamannya, alamatnya, dan tentang apa halaman itu kalau memang tentang satu hal, misalnya sebuah misi
  atau sebuah agent. Jadi "yang ini lagi nunggu apa?" yang ditanyakan di halaman sebuah misi artinya misi itu. Pesan
  yang ditulis di halaman Chats tidak menyebut halaman apa pun.
- **Agent bisa mengubah automation yang sedang kamu buka** (0.8.46). Di halaman sebuah automation, agent juga
  diperlihatkan automation itu seperti yang dipegang halaman, lengkap dengan perubahan yang belum disimpan, dan
  perubahan yang kamu minta digambar di atasnya untuk kamu terapkan atau buang. Caranya ada di
  [Automations](/id/docs/manual/schedule/).
- **Agent bisa membawamu ke halaman lain.** Di percakapan dari panel, agent juga diberi tahu daftar halaman dashboard,
  jadi "bawa aku ke memory graph" dijawab dengan sebuah link. Tekan, dan halaman itu terbuka di bawah chat, yang tetap
  terbuka; di HP chat-nya disembunyikan supaya halamannya terlihat. Link ke tempat lain terbuka di tab baru, seperti
  sebelumnya.

Tombolnya ada untuk yang boleh chat (admin atau operator). Selama panelnya tertutup, ia tidak meminta apa pun ke
server.

## Tanya orchestrator dari halaman mana pun

Kebanyakan halaman punya tombol di header-nya, **Ask** dan nama orchestrator-mu: *Ask Nouva to create an agent* di
Agents, *to make an automation* di Automations, *to change it* di halaman satu automation, *to add a model* di Models, dan seterusnya. Tombol itu membuka chat di atas halaman yang sedang kamu buka, dengan orchestrator-mu, dan menaruh
permintaan untuk halaman itu di kotaknya, dengan bagian kosong (…) untuk yang kamu mau. Kamu tetap di halaman itu.
Lengkapi lalu kirim: tidak ada yang terkirim sebelum kamu menekan kirim, dan agent tetap minta izin untuk hal yang
berisiko. Apa pun yang sudah ada di kotaknya diganti oleh permintaan itu, termasuk permintaan dari halaman lain. Tombolnya ada untuk
yang boleh chat (admin atau operator), dan hanya kalau orchestrator sudah dipilih. Di HP tulisannya **Ask Nouva**.

## Automations

**Work → Automations** adalah satu daftar untuk semua yang jalan sendiri: yang mulai pada waktu tertentu, yang mulai
saat webhook dipanggil, dan yang kamu mulai sendiri. Apa itu automation, dan apa yang dikerjakan tiap jenis langkah,
ada di [Automations](/id/docs/manual/schedule/). Yang ini tentang halamannya.

**Daftarnya.** Tiap automation tampil sebagai kartu: namanya, apa yang memulainya dalam kata-kata (*every day at
07:00*), langkah-langkahnya sebagai deretan kotak kecil (enam yang pertama, lalu berapa sisanya), agent yang
menjalankannya, hasil run terakhirnya, kapan ia jalan lagi, dan tombol untuk menjedanya. Automation yang cuma punya
satu langkah menuliskan langkah itu dalam satu baris, jadi pengingat lama terbaca sebagai apa yang ia kerjakan. Kotak
pencarian mencari di nama, agent, dan isi langkahnya, dan satu dropdown, **Starts**, menyaring daftarnya jadi
**Scheduled**, **Webhooks**, atau **Manual**. Automation yang diusulkan agent membawa tombol **Turn on** dan
**Discard**. **New automation** membuka halaman kosong untuk diisi, atau minta saja ke agent lewat chat.

**Halaman satu automation** berisi namanya di atas (tekan untuk mengganti nama), **Ask Nouva to change it**, tombol
nyala atau jeda, **Run now**, dan **Delete** di menu di sebelahnya. Di bawahnya:

- **Start**: kapan ia jalan, ditulis ulang dalam kata-kata selagi kamu mengaturnya. Webhook menampilkan alamatnya
  dengan tombol salin, contoh cara memanggilnya, **Send a test**, dan **New address** kalau alamat lamanya bocor.
- **Steps**: kartu sesuai urutan jalannya, disambung satu garis. Tekan kartu untuk mengubahnya di tempat. Tekan tanda
  plus di antara dua kartu untuk menambah langkah di situ dan memilih apa yang dikerjakannya. Seret kartu lewat
  pegangannya untuk memindahkannya, atau pakai **Move up** dan **Move down** di menu kartu, tempat **Duplicate** dan
  **Delete** juga berada. Langkah yang dihapus bisa dikembalikan dengan **Undo** selama beberapa detik.
- **Ke mana run berlanjut**: di bawah tiap kartu, label kecil bilang ke mana run pergi setelah langkahnya selesai,
  kalau gagal, dan kalau gak ada yang dikatakan. Di laptop, langkah yang melompat ke depan disambung ke langkah
  tujuannya dengan garis melengkung, dan garis itu menyala saat labelnya ditunjuk. Run hanya bergerak maju, jadi
  kalau memindah atau menghapus langkah membuat lompatan mengarah ke belakang, halamannya mengembalikan lompatan itu
  ke cara biasa dan bilang begitu di kartunya. Langkah terakhir gak punya label itu dan gak ada yang perlu dipilih: run
  selesai setelahnya, dan kartunya bilang bagaimana akhir itu dihitung.
- **Who and where**: agent-nya, chat yang dikabari hasil tiap run, dan apa yang ia ingat di antara run.

Gak ada yang tersimpan selagi kamu mengetik. Begitu ada yang berubah, sebuah bar di bawah halaman menawarkan **Save**
dan **Discard changes**, dan bilang apa yang masih kurang. Kalau server menolak sebuah langkah, kartu langkah itu
ditandai dengan alasannya dalam kata-kata sehari-hari.

**Run.** Pindah dari **Steps** ke **Last run**, dan kartu yang sama menunjukkan jalannya run itu: langkah mana yang
selesai dan berapa lama, mana yang gagal dan kenapa, dan mana yang gak pernah dicapai. Run yang masih jalan digambar
selagi ia bergerak. Langkah yang menunggu kamu punya **Continue** dan **Stop** di kartunya, untuk yang boleh mengubah
automation, dan langkah yang memulai mission punya link ke mission itu. **Recent runs** berisi dua puluh run
terakhir, dan menekan salah satunya menggambar run itu di atas langkah-langkahnya.

**Perubahan yang diusulkan agent** menunggu di atas halaman sebagai **Suggested**, dengan apa yang ditambah, diubah,
dan dihapus, serta tombol **Accept** dan **Discard**. **Current** dan **Suggested** menukar kartunya di antara
keduanya, dengan langkah yang berubah ditandai.

Schedule dan Webhooks dulu dua halaman. Sekarang keduanya jadi satu halaman ini, dan alamat lamanya masih membukanya.

## Agent adalah modulnya

Ini satu keputusan struktural yang layak dijelaskan. Semua tentang satu agent, file, model, bot, siapa
yang boleh menjangkaunya, apa yang dibawanya, ada di bawah agent itu, bukan tersebar di empat halaman
tingkat atas yang harus kamu gabungkan sendiri.

Itu juga menutup satu kegagalan. Koneksi dibuat dari halaman agent itu sendiri, jadi formulirnya gak
perlu menanyakan kepemilikan dan dashboard gak bisa membuat gateway yang gak dimiliki siapa pun. Gateway
yang ditulis manual di `config.toml` tanpa pemilik ditandai di bagian atas halaman Agents.

**Agents** dibuka dengan [Office](/id/docs/manual/office/) di atas, dan di bawahnya tiap agent jadi satu baris
(0.8.38): kucingnya, namanya, apa yang menjawabnya, di mana ia bisa dihubungi, dan apa yang sedang ia kerjakan. Tekan
barisnya untuk membuka halaman agent itu. Panah di ujung baris, atau klik kucingnya di Office, membuka apa yang bisa
kamu lakukan dengannya tanpa meninggalkan daftar: **Details**, **Open chat**, **Sleep** atau **Wake**, **Workspace**
untuk admin, dan **Edit look**. Filter di atas daftar menyaringnya ke agent yang aktif, santai, tidur, atau gak bisa
kerja.

![Para agent sebagai baris di bawah Office, dengan baris Wren terbuka: Details, Open chat, Sleep, Workspace, Edit look](/media/dashboard-agents.png)

### Mengganti nama agent

Nama agent diganti di bagian atas tab **Settings**-nya (0.8.50): namanya di chat dan di dashboard, disimpan dengan
**Save name** dan berlaku mulai pesan berikutnya. Nama itu ditulis di pack-nya dan sebagai baris `Name:` di
IDENTITY.md, jadi agent menyebut dirinya dengan nama itu. ID-nya gak pernah berubah: itu tag-nya di room (`@id`),
alamat halamannya, dan kunci semua yang disimpan untuknya, dan kedua form pembuat agent bilang begitu di tempat ID
dipilih. Nama bot di Telegram atau Discord diatur di sana, bukan di sini.

### Menghapus agent

Admin menghapus agent di bagian bawah tab **Settings**-nya (0.8.41), atau dengan `nouride agent delete <id>`. Ini
permanen. Semua yang membuat agent itu jalan ikut hilang: file dan folder pribadinya beserta sign-in CLI coding-nya,
automation-nya, izin tetap dan sign-in ke connector-nya, koneksi yang cuma dia yang menjawab, kursinya di room, job
latar belakangnya, dan user-nya sendiri di mesin kalau agent punya user sendiri. Misi yang masih terbuka dihentikan
dulu. Automation agent lain yang salah satu langkahnya diberikan ke dia dimatikan, dengan alasannya tertulis. Token
sebuah koneksi tetap ada di Secrets, bisa kamu hapus atau pakai lagi.

Yang sudah terjadi tetap disimpan: chat-nya, yang dia ingat, catatan misinya, audit log, dan pemakaian. Chat-nya
muncul di bagian paling bawah **Chats**, di bawah **Deleted agents**, dengan id agent-nya: bisa dibaca, tapi gak bisa
ditulisi lagi. Kalau nanti kamu membuat agent dengan id yang sama, agent baru itu tersambung ke chat dan memori
tersebut, apa pun tujuan agent barunya, dan chat-nya bisa ditulisi lagi.

Pertanyaannya berlapis, karena gak ada yang bisa dikembalikan: daftar yang akan hilang, dengan jumlah dan besar
foldernya; id agent yang harus diketik; lalu hitungan mundur sepuluh detik di tombolnya sebelum bisa ditekan. Di
terminal cuma id yang diminta, tanpa hitungan mundur. Orchestrator gak bisa dihapus: jadikan agent lain orchestrator
dulu. Gak ada agent yang bisa menghapus agent.

### Model versus Models

Perbedaan yang nyata, bukan kebetulan penamaan. **Profil** adalah infrastruktur, endpoint, wire
format, kredensial, didefinisikan sekali di *Models* lalu dipakai bersama. **Model** adalah pilihan
satu agent di dalamnya, di tab *Model* milik agent itu. Memisahkan keduanya adalah yang membuat satu
agent bisa pindah deployment tanpa menyentuh yang lain.

Saat menambah profil, di bawah kolom key ada **How to get an API key** yang bisa dibuka: daftar layanan yang paling
sering dimaksud, masing-masing link ke halaman tempat key-nya dibuat, beserta biayanya: **Pay per use** (OpenAI,
Anthropic, Google Gemini, DeepSeek, Z.ai, OpenCode Zen; langganan ChatGPT atau Claude gak mencakup API-nya) atau **In
your plan** (OpenCode Go; Command Code, di semua paket kecuali Go). **Use it** mengisi nama, jenis, dan base URL-nya;
nama yang kamu ketik sendiri gak diubah, dan profil yang sudah tersimpan tetap dengan namanya. Setup pertama punya
daftar yang sama.

Di bawahnya, **Extra headers** memuat apa yang diminta provider selain key-nya, satu per baris sebagai `Name: value`.
Kebanyakan gak minta apa-apa. **Use it** untuk OpenCode Go mengisi `x-opencode-session: {session}`, dengan `{session}`
diganti id percakapan di setiap request, dan setiap baris tetap bisa kamu ubah, tambah, atau hapus. Header yang sudah
tersimpan hanya menampilkan namanya: biarkan barisnya supaya nilainya tetap.

Tab *Model* juga mengatur seberapa lama model agent berpikir (**Effort**), yang diminta di setiap request-nya di semua
chat; `/effort` di sebuah chat memasang level chat itu sendiri di atasnya, dan `/effort <level> lock` dari admin di
sebuah chat mengatur yang ini.

[Agent eksternal](/id/docs/manual/external-agents/) punya tab **Brain** sebagai ganti *Model*: CLI coding yang
menjawabnya, akun, preset, dan model CLI-nya, dengan model Nouride sendiri untuknya terlipat di bawah. Akun-akunnya ada
di *Models → Coding CLIs*, tempat tiap CLI disebut dengan versinya sendiri, beserta semua yang dipakainya untuk jalan
dan apakah ada versi yang lebih baru (0.8.38). Tab Brain juga berisi akun-akun yang dipakai agent itu
[begitu satu akun kena limit](/id/docs/manual/external-agents/#kalau-sebuah-akun-kena-limit).

![Tab Model milik sebuah agent](/media/dashboard-agent-model.png)

### Files

Persona pack, diedit di browser. File Markdown terbuka di pratinjaunya, dengan **Edit** di sebelahnya, dan
keduanya setinggi yang sama dan di-scroll di dalamnya, jadi pindah di antara keduanya gak menggeser halaman.

![Tab Files milik sebuah agent](/media/dashboard-agent-files.png)

Pratinjaunya membangun elemen React dan gak ada rendering HTML mentah di mana pun dalam aplikasi ini.
Agent bisa menulis `MEMORY.md`-nya sendiri dan membuat skill-nya sendiri; merender itu sebagai HTML
akan mengubah "model menuliskan tag script" menjadi script yang berjalan di browser admin, same-origin,
dengan cookie sesi. Halaman HTML yang ditulis agent dilihat dengan cara lain, di bingkai yang terpisah dari
dashboard: **Halaman HTML**, di bagian [Chat](#chat).

`config.toml` di sini milik agent itu sendiri. Milik daemon ada di kartu terakhir
**Agents → Settings**.

### Workspace

Admin bisa melihat-lihat apa yang disimpan para agent selama bekerja (0.8.38), di tiga tempat yang sebenarnya satu
tampilan berkas, sama dengan **System → Files**:

- Tab **Workspace** sebuah agent, di samping Model, menampilkan folder milik agent itu sendiri, dan gak ada yang lain:
  path di atasnya mulai dari folder itu, jadi gak ada jalan naik atau keluar darinya. Agent yang belum menyimpan
  apa-apa punya folder yang masih kosong.
- **Agents → Workspace**, di samping Agents, dibuka di workspace dan masuk ke dua foldernya: `private`,
  berisi satu folder untuk tiap agent, dan `shared`, folder yang dibaca dan ditulis semua agent.
- Di **Agents**, baris sebuah agent yang dibuka punya **Workspace**, yang membuka tab agent itu.

Berkas dibuka, diunduh, dan dihapus di sana seperti di Files, dan apa pun yang menyimpan kredensial tetap gak
ditampilkan. Yang bukan admin gak punya ketiganya. Kalau sebuah install menyimpan workspace-nya di luar folder Nouride
sendiri, halamannya bilang workspace itu gak bisa dilihat dari sini.

Admin juga bisa menaruh berkas di sana dari perangkat yang dipegang (0.8.64): **Upload** di samping path folder, yang
membuka pemilih berkas perangkat, atau seret dan lepas ke daftar dari komputer. Berkas masuk ke `shared` dan folder di
dalamnya, dan ke folder milik sebuah agent di `private` beserta folder di dalamnya; di tempat lain tombolnya mati
beserta alasannya, termasuk workspace itu sendiri dan `private`. Berkas di folder sebuah agent menjadi milik agent itu,
seolah ia yang menulisnya, jadi perintahnya bisa mengubah atau menghapusnya; berkas di `shared` bisa dibaca dan diubah
semua agent. Nama yang sudah ada gak pernah ditimpa tanpa ditanya: halamannya bertanya sekali untuk semuanya, dengan
**Keep both**, **Replace** atau **Skip** untuk tiap berkas, dan berkas yang ditimpa hilang. Berkas yang namanya
tampak seperti kredensial (`.env`, sebuah key) gak ditaruh di sana: simpan di halaman **Secrets** saja. Paling banyak
sepuluh berkas sekaligus, masing-masing sampai 100 MB. Agent-nya gak diberi tahu: bilang ke dia, atau minta dia
melihatnya.

### Halaman artifact

Artifact adalah halaman HTML statis yang ditulis agent di foldernya sendiri, `artifacts/<nama>/index.html` menurut
kebiasaan skill-nya (0.8.64). Halamannya di dashboard, `/dashboard/artifacts/<agent>/<path>`, menampilkannya di frame
sandbox yang sama dengan preview lain, selebar desktop atau ponsel (390 px) lewat satu tombol. Gambar di sebelahnya
(`logo.png`) dimasukkan ke halaman; hal lain yang disebutnya gak diambil.

**Edit** bikin kata-katanya bisa diubah langsung: tekan judul, paragraf, harga, label tombol, lalu ketik. Label di
grafik SVG membuka kotak kecil di atasnya. Yang berubah cuma kata-kata: gak pernah tag, gambar, link, atau tata letak,
dan script halaman itu sendiri gak jalan selama diedit. **Save** menulis kata-kata baru ke file sebagai agent itu,
sisanya tetap sama persis per byte, dan menambah satu baris per perubahan ke `changes.jsonl` di sebelahnya (siapa,
kapan, kata sebelum dan sesudah), yang dibaca agent sebelum ia mengubah halaman itu lagi. Kalau agent sudah mengubah
kata yang sama di antaranya, gak ada yang disimpan dan halaman menampilkan isinya sekarang, dengan kata-katamu di
sebelahnya. Angka yang dihitung script agent bilang begitu sebelum kamu mengubahnya: yang berubah kata di halaman,
bukan datanya. Kata yang memuat secret yang tersimpan disembunyikan dan gak bisa diedit.

Sebuah percakapan menyimpan satu **artifact aktif**: halaman yang terakhir ditulis agent di sana, atau di-link dengan
`nouride artifact link`, atau yang kamu pilih. Chat menampilkannya di bawah header-nya (**Active artifact: menu**,
dengan **Open**, dan menu untuk pindah ke halaman lain milik agent itu atau mengosongkannya), dan agent diberi tahu
di setiap pesan, jadi "ganti judulnya" gak perlu menyebut file. Aplikasi chat lain gak punya baris itu: `/status`
yang menyebutnya. Halaman yang dihapus atau dipindah lepas dari percakapan dengan sendirinya.

Semua yang visual yang dibuat agent buat kamu (mockup, desain, diagram, chart, slide) jadi halaman seperti ini, dengan
kartu di bawah jawabannya di chat dashboard. Di Telegram, Discord dan WhatsApp, yang gak menggambar kartu, agent
mengirim gambar halamannya dan link-nya, dan Nouride menambahkan **Open page** di bawah jawaban yang langkahnya menulis
halaman, apa pun yang dikatakan agent: tombol di Telegram dan Discord, satu baris di WhatsApp. Itu membuka halamannya
layar penuh, dengan chat itu di sampingnya. Ini cuma ada kalau `[dashboard] public_url` diisi, dan di chat pribadi cuma
buat yang punya akun dashboard, sama seperti setiap link dashboard yang Nouride kasih di chat.

Admin membuka `.html` mana pun di folder agent dengan cara ini. Orang lain yang masuk membuka dan mengedit isi folder
`artifacts` agent yang sedang aktif; viewer cuma melihat tanpa mengedit.

### Settings, untuk semua agent

**Agents → Settings** memuat yang berlaku untuk semua agent: boleh atau gak pengirim baru minta masuk,
group context, path kredensial, mention antar agent, batas biaya harian, batas tool dan turn, berapa
lama percakapan disimpan, dan `config.toml` milik daemon untuk apa pun yang belum punya form. Tab
*Settings* milik satu agent hanya memuat apa yang ditimpa agent itu.

![Agents → Settings: siapa yang boleh minta masuk, dan seberapa banyak isi grup yang diikuti agent](/media/dashboard-agents-settings.png)

## Yang menunggu kamu, dan di mana

Beberapa hal menunggu keputusan orang, dan masing-masing punya tempatnya sendiri. Mencampurkan dua yang
pertama pernah memakan waktu satu jam seorang operator, dan pilihan katanya dibuat supaya itu gak
terulang.

| | Di mana | Artinya |
|---|---|---|
| **Approvals** | Home, Work → *Overview*, dan di bawah percakapan di Chats, hanya kalau gak kosong | Agent berhenti di tengah giliran, ingin menjalankan sesuatu |
| **Permintaan pairing** | **Settings → Access** → *Pending*, dengan angka di sebelah Settings di menu | Seseorang meminta izin masuk sama sekali |
| **Skill drafts** | Skills Workshop → *Pending*, dengan angka di sebelah Skills di menu | Agent *mengusulkan* sebuah skill, atau kamu mengambilnya dari hub |
| **Memory proposals** | Home, dan Knowledge & Memory → *Proposals*, dengan angka di sebelah Memory di menu | Proses malam ingin mengubah sesuatu yang sebaiknya diputuskan orang |
| **Dokumen untuk ditambahkan** | Home, dan kartu koleksinya di Knowledge & Memory → *Knowledge*, dengan angka di sebelah Memory | Agent menyimpan dokumen untuk sebuah koleksi, dan dokumen itu menunggu kamu tambahkan atau tolak |
| **Langkah yang menunggu persetujuanmu** | Home, Work → *Overview*, dan halaman automation itu sendiri, dengan **Continue** dan **Stop** | Sebuah run automation sampai di langkah yang bertanya ke orang sebelum lanjut |

Approval adalah giliran yang berhenti di tengah jalan dengan timer. Draft atau proposal adalah usulan
tentang pekerjaan yang sudah selesai: gak menghalangi apa pun dan menunggu kamu. Menyatukan mereka
dalam satu antrean akan memberi salah satunya siklus hidup yang salah.

**Approval adalah milik chat tempat ia ditanyakan** (0.8.35). Operator melihat dan menjawab permintaan yang ditanyakan
di chat yang boleh ia buka: percakapannya sendiri, grup tempat ia pernah bicara, dan yang ditanyakan automation dan
misi miliknya. Permintaan milik orang lain gak ada di halamannya, dan menjawabnya lewat alamatnya gak menjawab
apa-apa: permintaan itu tetap menunggu orang yang ditanya. Admin melihat dan menjawab semuanya.

**Log daemon dan log audit hanya dibaca admin** (0.8.35). Isinya setiap baris dari chat, perintah dan keputusan semua
orang. Di **Logs**, yang lain punya dua tab sisanya: apa yang jalan terjadwal, dan perintah yang masih berjalan di
latar belakang.

**Export and import** (0.8.41, khusus admin) membawa semua isi Nouride ini ke mesin lain sebagai satu file, atau
memasukkan file seperti itu ke sini. Halamannya bilang apa isi file sebelum dibuat, dan menghitung besarnya waktu
kamu menekan **Count how large it will be** (0.8.46; sebelumnya dihitung begitu halaman dibuka, yang di install
besar bikin semua halaman lambat sampai selesai); secret cuma ikut kalau dikunci dengan password yang kamu ketik,
dan folder milik agent cuma kalau dicentang. File yang dimasukkan ditampilkan di
samping isi yang ada sebelum ada yang diganti, meminta kata `replace` dan sepuluh detik, lalu menggantikan semuanya:
gak ada yang digabung. Setelah itu halamannya dibuka dengan apa yang ikut dan apa yang gak, dan koneksi serta
automation menunggu **Go live**.
[Pindahkan Nouride ke mesin lain](/id/docs/deployment/move-to-another-machine/) berisi langkah-langkahnya.

## System

Untuk yang mengurus box, **System** di menu berisi empat tab: System, Files, Update, dan Logs. Hanya admin yang punya;
untuk yang lain, **Logs** tetap ada di bawah Settings dengan dua tabnya, dan **Update** di sebelahnya.

**System** bilang apa yang sedang dipakai mesin sekarang, tiap angka berupa batang dengan satu kalimat di sebelahnya:

- **RAM**: berapa yang terpakai dari yang boleh dipakai Nouride, lalu siapa yang memegangnya: Nouride sendiri, dan
  perintah para agent, dengan plafonnya kalau service memberinya satu. Di Mac angka terpakainya mendekati "Memory
  Used" di Activity Monitor. Di dalam container, atau di bawah service yang memasang batas, plafonnya
  adalah batas itu dan angka terpakainya milik container itu sendiri, sama dengan yang ditunjukkan `docker stats`,
  bukan milik mesin di sekelilingnya. Kartunya bilang yang mana.
- **Disk**: disk tempat berkas Nouride berada (di container, volume-nya), berapa yang kosong, dan berapa yang dipakai
  berkas Nouride sendiri, folder terbesar dulu. Tekan salah satunya untuk membukanya di Files. Folder besar butuh
  semenit atau lebih untuk dihitung, dan halamannya bilang begitu selama menghitung.
- **Nouride here**: versinya dan edisinya, Community atau Pro, sudah berapa lama jalan, core prosesor yang boleh
  dipakai, dan di mana berkasnya. Kalau ada rilis yang lebih baru, tombol di sebelah versi membuka halaman Update.

Mulai tiga perempat penuh, batangnya berubah dan bilang **Getting full**; mulai sembilan persepuluh, **Nearly full**.
Angka yang gak diberikan mesin ditulis sebagai gak diketahui. Gak pernah digambar sebagai batang kosong.

**Logs** juga bilang kenapa sebuah percakapan jadi lebih mahal dari sebelumnya (0.8.36). Penyedia model menyimpan
bagian depan percakapan, jadi request berikutnya hanya membayar sebagian kecil untuk yang sudah pernah dibacanya; kalau
ada yang berubah di bagian depan itu, semua yang sesudahnya dibayar penuh lagi. Kalau itu terjadi saat penyedia
seharusnya masih menyimpannya, satu baris bilang bagian mana yang berubah: tool-nya, modelnya, atau satu bagian prompt
menurut namanya, misalnya berkas memory agent, beserta seberapa banyak percakapan yang ditulis ulang. Cari
`cached prefix` di tab Daemon.

**Files** menunjukkan apa yang disimpan Nouride di mesin: para agent, workspace mereka, kiriman orang, pengaturannya.
Buka folder dengan menekannya, dan kembali lewat jejak di atas atau tombol Back browser. Di jendela lebar, daftar dan
berkas yang terbuka digulir di dalam kartunya, jadi jejak dan tombolnya tetap di tempat; di ponsel halamannya yang
digulir. Berkas terbuka sesuai jenisnya: halaman markdown sebagai halaman (**Show its source** untuk teks aslinya),
kode dengan warnanya dan tombol **Copy**, gambar sebagai gambar, video atau suara di pemutar. PDF digambar di
halaman itu oleh pembaca PDF browser kamu sendiri (0.8.64; sebelumnya terbuka di tab sendiri). Kalau browsernya gak
punya pembaca PDF, seperti di kebanyakan HP, **Open it** menyerahkan PDF-nya ke perangkat. Yang lain bilang apa
jenisnya, dengan **Download** di tengahnya.

**File terbuka di satu halaman dashboard, gak pernah di tab baru** (0.8.64). File di chat, **open** pada gambar, dan
halaman HTML semuanya terbuka di satu halaman: **Back**, nama file, ukurannya dan **Download** di atas, lalu filenya di
bawah, seperti Files menampilkannya. **Back** kembali ke tempat kamu tadi, atau ke Home kalau alamatnya kamu buka
langsung. Di aplikasi desktop Nouride Home, yang cuma punya satu jendela, file dulu mengambil alih jendelanya tanpa
jalan kembali. Link ke luar Nouride tetap terbuka di tab baru.

**Download** menyimpan salinan berkas yang terbuka ke komputermu, apa adanya. Berkas teks yang panjang dibaca seluruhnya
dulu, jadi log yang besar butuh sebentar.

**Delete** hanya untuk yang ditinggalkan agent dan chat: isi workspace para agent, berkas yang dikirim orang di chat,
keluaran panjang yang disimpan sebuah tool, dan log job latar. Baris folder seperti itu punya tombolnya di ujung, begitu
juga berkas yang terbuka. Halamannya bertanya dulu, menyebut berapa berkas dan berapa besar disk yang akan hilang, dan
gak bisa dibatalkan. Berkas Nouride sendiri gak punya tombol itu: pengaturannya, database-nya, berkas persona dan memory
para agent, folder yang ia siapkan untuk tiap agent, dan di dalamnya folder coding CLI agent itu beserta akun-akunnya
(`.cli`), yang menyimpan login dan percakapannya. Sejak 0.8.55, yang berada di antara folder para agent dan bukan
milik agent mana pun juga bisa dihapus: berkas yang tertinggal di sana, dan folder milik agent yang sudah dihapus.
Folder seperti itu yang sudah tidak berisi berkas dihapus sendiri oleh Nouride, saat pembersihan hariannya. Selama
sebuah mission atau job latar masih bekerja di sebuah
folder, folder itu dan isinya menunggu sampai selesai, dan halamannya bilang yang mana dari keduanya. Setiap
penghapusan dicatat di audit log (**Logs**, **Audit**) beserta siapa yang melakukannya.

**Kredensial dan rahasia gak ditampilkan.** Yang menyimpannya dikeluarkan dari setiap daftar, namanya juga: kunci
Nouride sendiri dan brankas rahasianya, folder kredensial, sesi aplikasi chat, berkas `.env`, kunci SSH dan kunci
lainnya, serta login yang disimpan alat-alat di home para agent. Kalau diminta lewat alamatnya, berkas seperti itu
bilang bahwa ia dirahasiakan. Di dalam berkas biasa, sesuatu yang mirip kredensial disembunyikan di tempatnya, dan
halamannya bilang begitu; berkas seperti itu dibaca di halaman dan gak diunduh. Database tampil dengan ukurannya, dan
gak bisa dibuka maupun diunduh.

**Path adalah link.** Kalau agent menulis path di dalam berkas Nouride (`.nouride/workspace/…/report.md`, atau path
lengkapnya di mesin ini) di balasan, di halaman mission di antara berkas hasilnya, atau di perintah yang dijalankan
sebuah giliran, admin bisa menekannya untuk membuka berkas itu di Files.

### Apa yang Home katakan tentang yang lain

Approval dijawab langsung di Home, paling depan di antara yang butuh kamu, dan di *Overview* milik Work, karena
agent-nya memang terhenti dan jawabannya adalah alasan kenapa ia ditampilkan. Antrean yang gak bisa ditemukan siapa
pun adalah giliran yang akhirnya kedaluwarsa.

Permintaan pairing dan skill draft hanya *diumumkan* di sana, satu kartu masing-masing, berisi berapa
yang menunggu dan membuka tempat ia dijawab:

> 2 people ask to talk to your agents. **See who is asking →**
> A new skill waits for your review. **Review them →**

Keduanya hanya muncul kalau antreannya gak kosong, dan gak satu pun membawa tombol approve. Mengizinkan
orang asing masuk, atau menerbitkan skill yang ditulis agent, bukan keputusan yang diambil dari
halaman yang cuma kamu lirik, jadi jumlahnya di sini, permintaannya dibaca di tempat ia diputuskan.
Misi yang menunggu jawaban juga tampil sebagai kartu, yang membuka misinya. Langkah automation yang
menunggu persetujuanmu dijawab langsung di sana, dengan **Continue** dan **Stop**, dan kartunya membuka
automation itu. Memory proposals tampil sebagai angka di tab *Proposals*.

![Kartu approval](/media/dashboard-approvals.png)

## Link dari chat

Saat ditanya soal misi, automation, atau approval, agent memberimu link ke halamannya di sini, dan notifikasi misi
*mulai*, *butuh kamu*, dan *selesai* juga membawanya. Link dibangun dari `[dashboard] public_url`, alamat dashboard dari
luar. Tanpa itu tidak ada link: alamat `localhost` tidak bisa dibuka dari HP.

- **Di chat pribadi**, link hanya diberikan ke orang yang punya akun dashboard: id `web:<akun>` di entri People-nya.
  Yang lain tetap mendapat jawaban, laporan, dan file yang sama, tanpa link.
- **Di grup**, link tetap ditulis siapa pun yang ada di sana. Orang tanpa akun yang membukanya hanya melihat halaman
  login.
- **Dibuka saat belum masuk**, link membawa ke halaman login, lalu setelah masuk, ke halaman yang dimaksud.
- **Tanpa kartu pratinjau.** Pesan yang berisi link dikirim dengan pratinjau dimatikan, jadi chat tidak menampilkan kartu
  halaman login.
- **File Markdown.** File Markdown yang dikirim agent ke aplikasi chat datang dengan **Open it as a page** dan link ke
  halaman Workspace yang menggambarnya (0.8.39). Workspace milik admin, jadi link-nya ditulis untuk orang yang admin.
- **Satu automation.** Link untuk automation yang diusulkan agent membuka halaman automation itu sendiri,
  `/automations/<id>`. Link dari sebelum Automations jadi satu halaman, `/schedule?job=<id>`, tiba di halaman yang
  sama, dan alamat lama Schedule dan Webhooks membuka daftar Automations.

## Skills ada di tingkat atas *dan* sebagai tab

Keduanya penting. Sebuah skill gak dimiliki agent, ada satu kumpulan dan semua agent ditawari
seluruhnya, jadi pertanyaan "siapa yang punya ini, dan apakah mesin ini punya `dot` yang dibutuhkan?"
gak punya agent untuk ditempati. Itulah Workshop. Tab agent menjawab arah sebaliknya: apa yang dibawa
*yang satu ini*.

Dua tampilan untuk satu sakelar, itu sebabnya baris di Workshop membawa badge per agent alih-alih
tautan ke lima halaman. *Explore* memasang skill yang ditulis orang lain; ia mendarat di *Pending*
seperti draft lain.

![Skills Workshop](/media/dashboard-skills.png)

Sebuah baris terbuka menjadi `SKILL.md`-nya di tempat, diambil hanya saat dibuka. Memutuskan apakah
sebuah agent perlu membawa sesuatu dan membaca isinya adalah pekerjaan satu layar.

[Skill & pembelajaran →](/id/docs/manual/skills/)

## Knowledge & Memory

Apa yang diketahui dan diingat para agent, khusus operator. **Knowledge** berisi dokumen yang kamu simpan untuk mereka,
dalam koleksi: siapa yang boleh dijawab dari masing-masing, file yang diseret atau ditulis di sana, yang menunggu
persetujuan admin, pencarian di dalamnya, dan dokumen terkait tiap dokumen ([Knowledge base →](/id/docs/manual/knowledge/)).
Tab lainnya memori: catatan milik tiap agent, apa yang diketahui tentang tiap orang (beserta dokumen tentang mereka),
setiap percakapan di timeline, apa yang diketahui semua agent, dan perubahan yang menunggu kamu. **Tidy tags** dan kartu tag di atas tab menjaga kosakata tag tetap ringkas, dan **Graph view**
(`/memories/graph`) menampilkan memori yang sama sebagai bentuk: percakapan yang terhubung ke orang, tag,
dan agent di dalamnya, dan kalau **Documents** dinyalakan, koleksi, dokumennya, link di antaranya, dan dokumen yang
maknanya berdekatan.

**Groups**, di sebelah Memory dan People, menampilkan ruangan tempat agent kamu bicara. Admin bisa mengganti nama
ruangan di sana, dan memilih siapa yang menjawab pesan di dalamnya yang gak men-tag siapa pun: tag diperlukan, salah
satu agent (orchestrator diberi tanda), atau **Default**, yang mengikuti koneksi dan server. Ini setelan yang sama
dengan yang diubah `/mention` dari dalam grup, jadi perubahan di satu tempat terlihat di tempat lainnya
([Ngobrol dengan agent → Grup](/id/docs/manual/chatting/#grup)). Room yang dibuat di dashboard gak punya daftar ini:
anggotanya yang menjawab.

[Memori →](/id/docs/architecture/memory/)

## Hal-hal yang selalu dilakukan UI ini

Bukan preferensi gaya, masing-masing adalah bug yang pernah ditulis, atau yang dicegah oleh bentuk
kodenya.

**Halaman digulir sebagai satu halaman** (0.8.38). Kalau sebuah halaman punya tab, filter, atau pencarian sendiri,
baris itu tetap di atas jendela sementara daftarnya bergulir di bawahnya, jadi selalu terjangkau. Daftar panjang yang
masih punya kartu lain di bawahnya dipotong, baris terakhirnya memudar, dan **Show all** membukanya sampai habis.
Daftar yang bergulir di dalam kartunya hanya ada di tiga tempat, mulai dari lebar laptop: **Files**, **Workspace**,
dan **Logs**, karena path atau filter di atas daftarnya harus tetap terlihat; kartunya memanjang sampai kaki jendela,
dan tombol chat mengambang di sudutnya. Chat menggulir percakapannya sendiri. Sebelumnya, kebanyakan halaman menahan
daftarnya di kartu pendek yang bergulir di dalam halaman.

**Halaman terbuka dari atas** (0.8.50). Halaman lain, tab lain dari satu halaman, dan langkah lain di setup
masing-masing ditampilkan dari atas, di mana pun yang sebelumnya sedang digulir. Pencarian, filter, atau baris yang
dibuka di tab yang sama gak memindahkan halaman dari tempatmu.

**Aksi destruktif bertanya, dan menyebutkan akibatnya.** Item mana, berapa agent yang terpengaruh, dan
bahwa gak ada yang bisa membatalkannya. Tombolnya memuat kata kerjanya, "Delete", bukan "OK".

**Kredensial bersifat tulis-saja.** Kolom token pada koneksi yang ada selalu kosong, dan kosong berarti
*biarkan*, bukan *hapus*. Gak ada yang membaca kredensial kembali, jadi kolom itu gak pernah memuat
nilai tersimpan untuk dipilih lalu ditimpa orang; placeholder-nya cuma bilang *unchanged*.

**Gateway yang tersimpan bukan gateway yang berjalan.** Adapter dibangun saat boot, jadi koneksi
tersimpan yang belum berjalan menyebutkan perlunya restart dan menyediakan tombolnya.

**Ia menyebutkan keadaan yang benar.** Koneksi yang ada tapi belum pernah start ditampilkan sebagai
"not started", bukan "disconnected", melabelinya disconnected mengirim orang mengejar masalah jaringan
yang gak ada.

**Gak ada yang bisa mengunci instance ini.** Gak ada yang bisa menghapus akunnya sendiri, dan admin
terakhir gak bisa diturunkan, jadi selalu ada yang tersisa untuk mengelola akun.

**Tiap akun adalah seseorang di People.** Membuat akun menanyakan **Who is this?**: seseorang yang sudah ada di People dan
belum punya akun, atau orang baru yang namanya diambil dari akun itu. Akun yang dibuat sebelumnya masing-masing diberi
orangnya sendiri saat Nouride start; tidak ada yang dicocokkan ke orang lewat nama, jadi tautkan ke orang yang benar di
Users kalau ternyata orang yang sudah ada.

## Chat

**Chats** adalah satu daftar di sebelah percakapan yang sedang kamu buka. Di HP, daftarnya tampil dulu, dan percakapan
terbuka memenuhi layar dengan panah untuk kembali ke daftar.

Di kepala percakapan dengan satu agent, kucing dan namanya membawa ke agent itu di halaman **Agents** (0.8.50):
terbuka di sana seperti agent yang dipilih di Office, kartunya di bawah Office dan kucingnya tersorot. Agent yang gak
dapat tempat di Office tetap terbuka. Alamatnya menyebut agent itu (`/agents?agent=<id>`), jadi link-nya bisa disimpan.

Daftarnya punya dua bagian, dipilih di atasnya:

- **Chats** berisi semua yang bisa kamu ajak bicara dari dashboard. Orchestrator kamu selalu paling atas. Sesudahnya
  agent dan room yang pernah kamu ajak bicara, yang terbaru di atas, masing-masing dengan kucingnya, pesan terakhir, dan
  jamnya. **Working** tampil selagi agent bekerja, plus berapa helper yang sedang jalan, dan titik menandai balasan yang
  belum kamu baca. Agent yang belum pernah kamu ajak bicara menunggu di bawah, di **Not talked to yet**.
- **Groups** berisi grup tempat agent kamu ada di Telegram, Discord, dan WhatsApp, satu baris per grup meski beberapa
  bot agent kamu ada di grup yang sama, masing-masing dengan nama aplikasinya dalam warna aplikasi itu (WhatsApp hijau,
  Telegram biru, Discord nila), dan room yang kamu buat di dashboard. Chip per aplikasi menyaring daftarnya,
  **Dashboard** menyaring ke room kamu, dan yang diam dua minggu atau lebih dilipat jadi satu baris di bawah. Titik di
  **Groups** artinya ada grup yang ramai sejak terakhir kamu lihat.

Tombol **+** di atas memulai chat dengan agent atau membuat room, dan kolom cari menemukan chat dari namanya atau pesan
terakhirnya.

**Kode di jawaban.** Blok kode diwarnai sesuai bahasanya, memakai warna tema, dan punya tombol **Copy** di atasnya:
kodenya masuk clipboard persis seperti ditulis. Blok yang gak menyebut bahasa, atau bahasanya gak diwarnai Nouride,
tetap polos.

**Tulisan agent dibaca sebagai Markdown** (0.8.39), seperti GitHub dan aplikasi chat yang kamu kenal membacanya. Di
luar heading, tebal, link dan kode:

- **Daftar di dalam daftar**, berbutir maupun bernomor, dan **tugas** (`- [x]`) dengan kotaknya, dicentang atau belum.
- **Kutipan di dalam kutipan**, dan catatan ala GitHub (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`,
  `[!CAUTION]`) sebagai kotak yang menyebut jenisnya.
- **Kolom tabel** rata kiri, tengah atau kanan sesuai baris keduanya (`:--`, `:-:`, `--:`), dan garis tegak di dalam
  sel ditulis `\|`.
- **Kata-kata**: tebal di dalam miring, `~~dicoret~~`, `==ditandai==`, `_garis bawah_` seperti bintang, karakter yang
  di-escape dengan garis miring terbalik, akhir baris sebagai akhir baris. Nama yang memuat garis bawah tetap apa
  adanya.
- **Link** segala bentuk: di dalam kurung sudut, lewat rujukan (`[teks][ref]`), alamat email, alamat yang memuat
  kurung.
- **Catatan kaki** (`[^1]`) jadi nomornya di tempat ia disebut, dan isinya di akhir tulisan.
- **Yang bisa dilipat**: `<details>` dengan `<summary>`-nya digambar sebagai sesuatu yang kamu tekan untuk membuka,
  isinya dibaca sebagai Markdown. Beberapa tag yang cuma mengatur rupa kata juga digambar (`<kbd>`, `<sub>`, `<sup>`,
  `<mark>`, `<u>`, `<br>`), tanpa apa pun lain yang dibawanya. Tag lain di dalam kalimat ditampilkan seperti ditulis,
  dan komentar gak ditampilkan.
- **Istilah dengan definisinya** di bawahnya (baris yang diawali `: `), heading yang digarisbawahi `===` atau `---`,
  kode yang ditulis menjorok empat spasi, emoji lewat nama yang dipakai GitHub (`:rocket:`).
- **Gambar** (`![isinya](alamat)`). Yang alamatnya adalah gambarnya sendiri (`data:`) langsung tampil. Yang ada di web
  tampil setelah kamu tekan **Show picture**, dengan asalnya di sampingnya: alamat itu ditulis agent, dan halaman
  atau email yang dibacanya bisa membuatnya menulis alamat yang membawa keluar apa yang ia tahu, begitu gambarnya
  diminta.

Baris yang ditulis tepat di bawah sebuah daftar, di tepi, adalah hal berikutnya yang dikatakan, bukan lanjutan butir
terakhir.

**Yang ditulis agent digambar** (0.8.39). Beberapa blok ditampilkan sebagai wujud aslinya. Kepala bloknya berpindah
antara gambarnya dan **Code**, dan **Copy** menyalin yang ditulis agent, mana pun yang sedang tampil.

- **Rumus** ditata seperti di buku: `$..$` atau `\(..\)` di dalam satu baris, `$$..$$` atau `\[..\]` di baris
  sendiri, atau blok bernama `math` atau `latex`. Harga tetap teks: "$5 and $10" bukan rumus.
- **Diagram**: blok bernama `mermaid` jadi diagramnya, dengan warna tampilan yang sedang kamu pakai.
- **Gambar**: blok bernama `svg` jadi gambarnya, di atas kartu putih di kedua tampilan. `<svg>` yang ditulis langsung
  di tulisannya, tanpa blok, digambar dengan cara yang sama.
- Diagram atau gambar terbuka besar kalau ditekan, dan bisa disimpan dari situ.
- **Tabel yang lebar** di-scroll ke samping di dalam kotaknya, tiap kolom tetap punya lebar yang enak dibaca, dan
  tepinya diberi bayangan di sisi yang masih ada lanjutannya.
- Yang gak bisa digambar (diagram yang ada salahnya) tetap kode, tanpa pesan error.

Ini berlaku di semua tempat tulisan agent dibaca: hasil misi, laporan job, catatan, file di Files dan Workspace,
dokumen memory. **Save as PDF** di file Markdown ikut membawa gambar dan rumusnya. Gambar dan diagram ditampilkan
sebagai gambar, jadi script yang ditulis di dalamnya gak berbuat apa-apa. Penampil diagram baru dimuat saat pertama
kali sebuah halaman memuat diagram.

**Halaman HTML** (0.8.39). Blok `html` di sebuah balasan digambar di chat sebagai halamannya, setelah balasannya
selesai: di dalam balasan itu sendiri, setinggi halamannya sampai batas tertentu, dengan pilihan **Preview** dan **Code**
di kepalanya dan link yang membukanya di halaman sendiri di dashboard. HTML yang ditulis agent langsung di balasannya, tanpa blok
kode, juga jadi blok seperti itu. File `.html` di Files dan Workspace punya **Preview**, yang membuka halamannya di
atas dashboard saat kamu tekan. Halaman itu milik agent, jadi dipisahkan dari Nouride. Script-nya sendiri jalan. Ia gak
bisa membaca login kamu atau dashboard di sekitarnya, gak bisa menghubungi Nouride atau internet, dan gak bisa membuka
jendela atau mengirim form. Halaman yang mengambil gambar, font atau script dari web tampil tanpa itu semua: yang
ditampilkan adalah yang tertulis di halamannya. Halaman di atas 2 MB gak digambar, dan laporan misi tetap menampilkan
bloknya sebagai kode.

**File dari satu balasan adalah satu set** (0.8.39). Gambar yang dikirim dalam satu balasan terbuka bersama: tombol
panah di keyboard, tombol di tiap sisi dan geseran pindah ke gambar berikutnya, dan "4 / 8" bilang kamu di mana. Di
bawah balasan dengan dua file atau lebih, **Download all** menyimpannya sebagai satu `.zip`.

**Dua gambar dan video atau lebih dalam satu pesan jadi satu album** (0.8.50): kotak-kotak persegi, paling banyak
empat, dan kotak terakhir bilang berapa lagi sisanya ("+4"). Menekan satu kotak membuka set itu di gambar tersebut,
dan video diputar di sana. Satu gambar atau satu video saja digambar seperti sebelumnya, video dengan pemutarnya di
tempat.

**Chat kamu milik kamu.** Tiap akun melihat miliknya sendiri: percakapannya dengan tiap agent di sini, chat pribadinya
dengan agent di Telegram, Discord, dan WhatsApp (lewat orang yang jadi akun itu di People), grup tempat orang itu pernah
bicara, dan room yang ia buat atau pernah bicara di dalamnya. Dua akun yang bicara dengan agent yang sama masing-masing
punya percakapan sendiri. Operator atau viewer tidak pernah melihat milik orang lain: tidak di daftar, tidak juga lewat
link-nya. Admin memilih chat siapa lewat dropdown di sebelah kolom cari, di daftar dan di History: **Mine** (bawaannya),
**Everyone**, yang menampilkan semua percakapan dipisah per orang, lalu yang dikatakan jadwal sendirian, lalu chat
pribadi orang yang belum ada di People, satu orang (ketik sebagian namanya untuk mencarinya), atau **Not known**. Namamu
sendiri tidak ada di daftar itu: **Mine** memang sudah milikmu (0.8.33). Percakapan milik sebuah automation dan milik sebuah misi mengikuti automation dan misinya (0.8.35): yang melihatnya bisa membaca percakapannya, yang lain tidak.

**Percakapan terbuka di pesan terbarunya** dan tetap di situ selama jawaban ditulis. Scroll ke atas untuk membaca, dan
posisinya tetap di tempat kamu berhenti; panah kecil di kaki percakapan membawamu kembali ke pesan terbaru. Mengirim
pesan juga membawamu ke sana, di mana pun kamu sedang membaca. Chat yang melayang di halaman lain bekerja sama, tanpa
panahnya.

**Chat dengan agent** membuka percakapan terakhirnya, jadi kamu lanjut dari yang tadi. **History** di header-nya hanya
berisi percakapan agent itu: yang di dashboard, dan chat pribadinya di aplikasi chat, masing-masing dengan asalnya.
**New chat** memulai yang baru. Untuk menghapus percakapan, pakai menu (**…**) di barisnya di History, atau menu chat
itu sendiri saat sedang dibuka; kamu ditanya dulu, dan gak ada yang bisa membatalkannya.

**Room** adalah satu percakapan dengan beberapa agent. Pilih agent-nya waktu membuat room, lalu tag yang kamu maksud
(`@nox`): tag adalah cara sebuah pesan sampai ke agent tertentu. Header room menampilkan anggotanya sebagai tag yang kamu
ketik, dan bilang siapa yang menjawab pesan tanpa tag, kalau memang ada: orchestrator kalau ia ada di room itu, atau
satu-satunya agent di room itu. Admin memilihnya di situ (0.8.39): **Who answers with no tag**, di sebelah tag-tagnya,
menawarkan bawaannya, **A tag is needed** dan tiap agent di room itu; di HP pilihannya ada di menu room. `/mention` yang
diketik di room itu berbuat sama, dan setelan yang membuat grup di aplikasi chat menunggu tag gak berlaku di sini.
**Add agent** memasukkan agent lain; menu room untuk mengganti nama, mengeluarkan agent, atau
menghapus room. Kalau satu agent di room bertanya ke agent lain yang juga ada di situ, jawabannya jadi pesan agent itu
sendiri, di atas balasan agent yang bertanya (0.8.39).

**Semua yang dari aplikasi chat hanya bisa dibaca di sini.** Grup, atau chat pribadi dengan agent di Telegram, Discord,
atau WhatsApp, menampilkan nama aplikasinya dan **Read-only**, dan di tempat kotak ketik ada catatan: balasnya di
aplikasinya sendiri. Orang-orang di sana tampil di kiri, masing-masing dengan namanya (nama di People, kalau tidak ada,
nama dari aplikasinya), dan grup menampilkan pesan orang meski tidak ada agent yang menjawab. **Pin to Chats** menyimpan
grup yang sering kamu baca di Chats, di browser ini.

![Chats: daftar di samping percakapan, jawaban dengan langkahnya terbuka](/media/dashboard-chat.png)

Selagi agent bekerja, langkah-langkahnya dilipat jadi satu baris: apa yang sedang ia kerjakan, sudah berapa langkah, dan
berapa lama. Tekan barisnya untuk membuka langkah-langkah terbaru, dengan durasi tiap langkah dan reasoning model; yang
lebih awal tinggal satu tekan lagi. Tekan barisnya lagi untuk melipatnya. Begitu gilirannya selesai, langkahnya tetap
bisa dibaca di bawah jawabannya. Ini cara tercepat melihat *mengapa* sebuah jawaban berbentuk seperti itu.

Gilirannya tinggal di Nouride, bukan di browser, jadi reload atau tab kedua tetap melihat giliran yang masih jalan.
Approval menunggu di bawah percakapan, yang sedang dijalankan percakapan itu tampil selama jalan (perintah di background,
server, helper, mission, masing-masing dengan halamannya sendiri dan Stop-nya), dan mengetik `/` menampilkan perintah slash.
`/stop` dan `/approve` langsung bertindak, gak menunggu di belakang giliran yang mau dihentikan atau dijawabnya. Di chat
satu lawan satu, **Send** tetap ada di sebelah **Stop** selagi agent bekerja: yang kamu kirim saat itu dibaca giliran
yang sedang jalan di langkah berikutnya.

Di atas kotak ketik, plan agent untuk percakapan itu tampil selagi ia bekerja: berapa langkah yang sudah
selesai dan langkah yang sedang dikerjakan, dengan daftar lengkapnya sekali tekan. Plan-nya dipegang agent;
baris itu hanya membacanya, dan hilang begitu plan-nya selesai. Mission yang dimulai dari percakapan itu
jadi baris di daftar yang sedang jalan, di atas plan, masing-masing bilang apakah ia bekerja atau butuh kamu.
[Mengobrol dengan agent →](/id/docs/manual/chatting/)
