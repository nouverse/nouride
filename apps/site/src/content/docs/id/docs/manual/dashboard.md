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
  Helpers           yang diserahkan agent satu sama lain atau ditinggal jalan: hasilnya, langkahnya, Stop
Agents
  Agents            Office, tiap agent sebagai satu baris di bawahnya, New Agent (admin), dan Settings seluruh daemon
    └ <agent>
        Files           IDENTITY.md, SOUL.md, AGENTS.md, MEMORY.md, config.toml
        Model           provider profile dan model yang dipakai agent ini
        Brain           milik agent eksternal, menggantikan Model: CLI, akun, preset, dan model-nya,
                        plus model Nouride sendiri untuknya
        Workspace       folder miliknya sendiri, untuk dilihat-lihat          (admin)
        Connections     bot dan nomor tempat ia menjawab, serta nama, bio, dan gambar bot-nya (admin)
        Access          apakah ia menerima pengirim baru, seberapa banyak ia bertanya, jumlah pengirimnya
                        (terbuka untuk semua: jumlah percakapan dan orang hari ini, dan jalan ke daftarnya)
        Skills          semua skill di kumpulan, dan mana yang dibawa agent ini
        Connectors      server MCP instalasi yang dipakai agent ini
        Settings        batas tool dan turn-nya, job senyap, dan tool apa saja yang dimilikinya
        Look            kucingnya di Office
  Workspace         tempat para agent bekerja: folder tiap agent, dan folder bersama   (admin)

Skills              Skills Workshop: Live · Off · Built-ins · Pending · Explore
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
  License           Nouride Pro: mendapatkannya, lisensi milik Nouride ini, memindahkannya

Settings
  Models and keys
    Models          Model providers: endpoint, wire format, kredensial;       (admin)
                    Coding CLIs: akun tiap CLI dan login-nya;
                    Model tiers (tombol): tiga tingkat, milik tiap helper
                    Open Nougate (tombol): halaman Nougate di dalam daemon:
                    nyala atau mati, akun, pemakaian
    Secrets         kredensial, untuk apa masing-masing, password backup,     (admin)
                    dan situs tempat agent kamu sudah sign in
  Reaching out
    Connected apps  aplikasi AI lain yang memakai agent kamu, izin tiap aplikasi (admin)
    Web Search      tempat agent mencari: sumber gratis, Brave, Exa, SearXNG, sendiri (admin)
  People and sign-in
    Access          siapa yang boleh bicara dengan agent: Pending · Approved · Denied · Blocked · History
    Open agents     agent yang boleh ditulis siapa saja, satu per satu: siapa yang menulis, yang diizinkan, yang diblokir
    Users           akun dan peran (Pro)                                      (admin)
    My Account      username, nama, password
  This box
    My Box          perangkatnya sendiri (hanya Box yang sudah dipasangkan)   (admin)
    Logs            Schedule · Helpers, untuk yang bukan admin
    Update          halaman yang sama, untuk yang bukan admin
```

Work, Agents, Memory, dan System masing-masing berisi beberapa halaman, tampil sebagai tab di bagian atas tiap halamannya.
Setiap tab tetap punya alamat sendiri, jadi link ke salah satunya tetap membukanya. Work terbuka di **Overview**,
dan angka di sebelah Work di menu, yang juga ada di tab itu, adalah jumlah yang menunggu di sana.

**Overview** dibaca dari atas ke bawah. Sapaannya bilang dalam satu kalimat berapa hal yang menunggu kamu dan apa yang
sedang jalan, dengan tombol yang membuka chat dengan orchestrator untuk menitipkan tugas. Di bawahnya ada satu kartu
untuk tiap hal yang menunggu, dijawab langsung di kartunya: tool call dengan **Allow once** dan **Deny** (**Allow**
kalau izinnya berlaku terus, misalnya untuk folder atau pengaturan), langkah automation dengan **Continue** dan
**Stop**, pertanyaan misi dengan **Answer**. **On the road** menggambar tiap misi yang sedang dikerjakan sebagai
jalan: siapa yang mengerjakan, sudah berapa lama, sedang di langkah mana, dan sudah sejauh apa checklist-nya, dengan
nama langkah-langkahnya di bawah misi yang pertama. **Helping out** berisi satu kartu untuk tiap helper, job di
background, agent yang ditanya, dan service yang jalan, lengkap dengan punya siapa dan untuk apa. **Automations
today** adalah satu garis hari ini: yang sudah jalan dan hasilnya (yang gagal dengan baris pertama alasannya),
sekarang, dan yang jalan berikutnya, dalam timezone yang dipakai automation-mu. Kalau gak ada yang menunggu dan gak
ada yang jalan, halamannya bilang begitu.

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

**Menunya bisa dilipat jadi ikon saja** di halaman mana pun (0.8.71): tekan tombol di bagian atasnya, di samping nama
Nouride. **Expand** di bawah menu yang terlipat mengembalikan nama-namanya. Browser mengingat pilihan terakhirmu, jadi
reload atau tab baru terbuka dengan keadaan yang sama. Waktu terlipat, menunya berisi halaman yang sama dengan urutan
yang sama, masing-masing dengan jumlah yang sedang menunggu di sana, lalu **Expand** dan di bawahnya **More**, yang
membuka tampilan siang atau malam, Reload dan Sign out. HP lipat yang dibuka atau tablet kecil selalu memakai menu
terlipat di samping halamannya, tanpa **Expand**. HP tetap dengan bar tab-nya.

**Di Chats** menunya terlipat sendiri, supaya daftar chat dan percakapannya muat berdampingan. Begitu juga waktu kamu
membuat atau mengubah automation (0.8.54), supaya kanvasnya lega. Expand tetap bisa dipakai di sana selama kamu masih
di halaman itu: yang diingat browser gak berubah, dan halaman berikutnya terbuka sesuai pilihan terakhirmu.

Di jendela yang terlalu pendek untuk semua halaman, menu yang terlipat menampilkan **Home**, **Chats**, **Work** dan
**Agents** saja, seperti bar tab di HP, dan sisanya ada di More: Skills, Connectors, Memory, System dan Settings,
masing-masing dengan jumlahnya, dan di bawah garis ada tampilan, Reload dan Sign out. Titik di More berarti ada yang
menunggu di salah satu halamannya.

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
sedang bekerja tetap lanjut. Yang sudah kamu tulis tapi belum dikirim masih ada di kotaknya waktu kamu buka lagi,
begitu juga file yang kamu lampirkan ([Tulisanmu menunggu kamu](#tulisanmu-menunggu-kamu)).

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
  tanpa menulis apa-apa, ia terbuka lagi di percakapan terbarumu. Kalau sudah ada yang ditulis, ia terbuka di
  percakapan baru itu, sampai kamu mengirimnya atau memilih nama agent itu lagi.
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

## Helpers

**Work → Helpers** mendaftar pekerjaan yang diserahkan agent-mu satu sama lain atau ditinggal jalan, dan apa hasilnya:
helper yang dinyalakan sebuah agent, agent yang ditanya agent lain, perintah atau server yang ditinggal jalan, dan apa
yang dinyalakan sendiri oleh CLI coding. Tiap baris bilang siapa menyerahkannya ke siapa, apa namanya, apa hasilnya atau
sudah sampai mana, dan kapan. Kalau belum benar-benar beres, baris itu bilang keadaannya: Running, Needs you, Failed,
Not finished, atau Stopped. Yang sedang jalan ada di atas, lalu sisanya menurut hari selesainya. Namanya adalah beberapa
kata dari model kecil si agent saat pekerjaan itu mulai (0.8.72); selama belum ada, barisnya dibuka dengan apa yang
diminta.

**Running** dan **Needs a look** menyempitkan daftarnya ke yang sedang jalan, dan ke yang menunggu orang atau tidak
sampai selesai. **Search** mencari di semua yang ditulis barisnya dan di apa yang diminta. Kalau agent-nya lebih dari
satu, kamu juga bisa memilih satu. Tekan baris sebuah agent di halaman Agents, dan jumlah background job-nya adalah link
yang membuka daftar ini untuk agent itu, di bawah **Running**.

Tekan satu baris untuk membacanya, di samping daftar di jendela yang lebar, dan menggantikannya di jendela yang lebih
sempit atau di HP. Dari atas:

- **What came of it**, dengan kata-kata yang mengerjakannya, atau **So far** selagi masih jalan. Kalau tidak sampai
  selesai, judul dan baris pertamanya bilang begitu dan kenapa. Yang bisa kamu lakukan ada di sini: pertanyaan yang
  ditunggunya dijawab di tempat; **Answer** membuka chat dengan agent-nya di atas halaman, pesanmu sudah dimulai;
  **Open the chat** menuju tempat ia melapor, atau ke mission atau automation-nya; **Stop it** menghentikan yang masih
  jalan. Setelah kamu menulis ke agent-nya, dari sini atau di chat itu, barisnya gak lagi bilang **Needs you**.
- **What it was given**: brief sebuah helper, apa yang ditanyakan ke agent lain, atau perintahnya.
- **How it went**, untuk helper atau agent yang ditanya: tiap langkah dalam kata biasa, misalnya "Read 6 files", dengan
  berapa lama. Untuk apa sebuah perintah menurut Claude Code jadi kata-kata langkahnya: "Run the test suite". Buka satu
  langkah untuk baris log-nya dan halaman yang dibuatnya.
- **Technical details**, dilipat: id-nya, chat tempat ia melapor, folder tempat ia bekerja, file yang ditulisnya,
  bagaimana sebuah perintah berakhir, log lengkapnya, dan catatan gilirannya.

Apa yang dinyalakan sendiri oleh CLI coding ada di daftar selagi jalan. Halamannya bilang apa yang diketahui soal itu,
tanpa log dan tanpa **Stop it**: keduanya dipegang CLI-nya. Admin melihat pekerjaan semua agent di sini, dan akun lain
melihat pekerjaan dari chat yang boleh dibukanya. Yang sudah selesai disimpan selama `[retention] job_log_days`, 3 hari
kalau gak diubah, juga diatur di **System → Logs → Helpers**.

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

### Brain versus Models

Perbedaan yang nyata, bukan kebetulan penamaan. **Profil** adalah infrastruktur, endpoint, wire
format, kredensial, didefinisikan sekali di *Models* lalu dipakai bersama. **Model** adalah pilihan
satu agent di dalamnya, di tab *Brain* milik agent itu. Memisahkan keduanya adalah yang membuat satu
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

**Test Connection** meminta daftar model ke layanannya dengan isi form itu: alamat, key, dan extra headers, sama
seperti request lewat profil itu membawanya. Di profil yang sudah tersimpan gak ada yang perlu diketik ulang: kolom key
yang dikosongkan dan baris header yang dibiarkan dites dengan yang tersimpan. Yang tersimpan hanya dikirim ke alamat
tempat ia disimpan, jadi untuk mengetes alamat lain, ketik key-nya dan nilai setiap header.

### Brain

Setiap agent punya satu tab **Brain** (0.8.65), dengan susunan yang sama, entah yang menjawabnya model atau coding
CLI. Sebelumnya agent di model punya tab *Model* dan agent di coding CLI punya tab *Brain*, masing-masing dengan
kartu dan tombolnya sendiri. Urutannya:

- **Answered by**: apa yang menjawab agent itu, model atau coding app, dengan **Change** untuk admin.
- **How it runs**: satu form, tiga model berdampingan, masing-masing dengan effort-nya sendiri berupa deretan chip
  di bawahnya. **Model** adalah yang dipakai agent untuk menjawab. **Lighter model, for small jobs** dan **Stronger
  model, for hard jobs** untuk kerjaan yang ia serahkan, dan misinya bekerja di yang lebih kuat. Satu tombol **Save**
  menyimpan apa pun yang berubah.
- **Fallbacks**: siapa yang menjawab kalau modelnya gak bisa, berurutan.

**Effort** adalah seberapa lama model berpikir sebelum menjawab, yang diminta di setiap request-nya di semua chat.
`/effort` di sebuah chat memasang level chat itu sendiri di atasnya, dan `/effort <level> lock` dari admin di sebuah
chat mengatur yang ini. Chip pertama adalah jalan baliknya: **Default** di bawah model mengikuti effort yang dipasang
untuk semua agent, dan **Same as Effort** di bawah model yang lebih ringan dan yang lebih kuat membuat keduanya
berpikir selama model utamanya (**Default**, dengan levelnya, kalau ada yang dipasang untuk tingkat itu bagi semua
agent). Model yang lebih ringan atau lebih kuat yang dibiarkan kosong mengikuti yang dipasang untuk semua agent di
halaman Models, atau model agent itu sendiri.

Tab Brain [agent eksternal](/id/docs/manual/external-agents/) punya form yang sama, berisi model-model coding
CLI-nya dan level yang ditawarkan CLI itu, dan di sekitarnya apa yang dibutuhkan coding CLI: CLI-nya dan versinya,
akun yang dipakai untuk menjawab, **What it may do without asking**, akun-akun yang dipakainya
[begitu satu akun kena limit](/id/docs/manual/external-agents/#kalau-sebuah-akun-kena-limit), dan di bagian bawah,
terlipat, **Nouride's own model** untuknya. Akun-akunnya ada di *Models → Coding CLIs*, tempat tiap CLI disebut
dengan versinya sendiri, beserta semua yang dipakainya untuk jalan dan apakah ada versi yang lebih baru (0.8.38).

Di halaman Models, **Model tiers** memasang tiga hal yang sama untuk setiap agent yang gak punya miliknya sendiri:
model default, yang lebih ringan dan yang lebih kuat, masing-masing dengan effort-nya, dipilih lewat chip yang sama.

![Tab Brain milik sebuah agent](/media/dashboard-agent-brain.png)

### Memilih agent, model atau provider

Di mana pun satu agent dipilih (misi baru, kepada siapa sebuah secret diberikan, filter sebuah daftar, memulai
chat), daftarnya menampilkan wajah dan nama tiap agent dan punya kolom untuk mengetik nama (0.8.65). Kalau yang
dipilih beberapa (agent sebuah room, filter memory graph, key sebuah connector, koleksi knowledge), yang sudah
dipilih jadi chip dan daftar yang sama menambah berikutnya. Kolom model menyarankan model dari provider-nya dan
menerima nama apa pun yang diketik, dan provider juga dipilih dari daftar yang bisa diketik.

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

Folder masuk lewat dua cara yang sama (0.8.68): diseret dan dilepas ke daftar, atau dipilih dengan **Upload folder**,
yang muncul kalau browser-nya bisa memilih folder. Folder itu masuk utuh, tiap berkas di folder tempatnya semula,
dengan satu baris untuk foldernya dan satu baris untuk tiap berkas yang gak masuk. Berkas di dalamnya yang namanya
tampak seperti kredensial ditolak seperti berkas di sebelahnya, dan sisa foldernya tetap masuk. Folder dengan nama
yang sudah ada ditanyakan sekali, sebelum ada yang dikirim: **Keep both** menaruhnya di samping yang sudah ada dengan
nama kosong berikutnya, **Merge** memasukkan berkasnya ke folder yang sudah ada dan menimpa berkas bernama sama di
dalamnya, **Skip** gak mengirim apa-apa. Satu folder paling banyak 500 berkas dan 500 MB seluruhnya, tiap berkas
sampai 100 MB, paling dalam 32 folder; kalau lebih, halamannya bilang begitu dan gak ada yang dikirim. Folder tanpa
berkas di dalamnya gak dibuat. Di server yang tiap agent-nya berjalan sebagai user sendiri, ini butuh root helper dari
rilis ini: kalau sebuah update meninggalkan helper yang lebih lama, halamannya bilang untuk
[menjalankan installer sekali sebagai root](/id/docs/deployment/updating/#jalankan-installer-sekali-sebagai-root).

### Halaman artifact

Artifact adalah folder yang ditulis agent di foldernya sendiri: `artifacts/<nama>/index.html` adalah halaman pertamanya,
dan halaman lain, script, library (`lib/`), gambar, dan file data (`data/`) ada di sebelahnya. Halamannya di dashboard,
`/dashboard/artifacts/<agent>/<path>`, menampilkannya di frame sandbox, selebar desktop atau ponsel (390 px) lewat satu
tombol. Bar di atas halaman berisi, berurutan, **Preview** dan **Edit**, tombol lebar, zoom, **Sources**, **Share**,
folder-nya (untuk admin: Workspace agent itu, terbuka di folder artifact-nya), muat ulang, layar penuh, dan tutup. Muat
ulang memuat halamannya lagi, script-nya dari awal; di Edit ia membuka halamannya lagi seperti digambar Preview, dan
menunggu selama ada kata-katamu yang belum disimpan.

**Halaman bisa menyimpan file** (0.8.70): link dengan `download` ke file di folder artifact, di mana pun letaknya, atau
file yang dibuat script halamannya (tabel yang diekspor jadi CSV), tersimpan ke komputermu, di Preview maupun di link
yang dibagikan. Di Edit gak ada yang tersimpan. Browser gak membuka file yang disimpannya, dan halamannya tetap gak bisa
membaca apa pun milik dashboard.

**Zoom** (0.8.69) dipakai untuk halaman yang lebih lebar dari tempat ia ditampilkan, misalnya halaman berlebar tetap
yang dibuka di sebelah chat: zoom out menggambarnya lebih kecil sampai kelihatan utuh, zoom in menggambarnya lebih
besar, dari 25% sampai 200%, dan menekan angka di antara keduanya mengembalikannya ke 100%. Halamannya ditata ulang
untuk ukuran barunya dan gak dimuat ulang, di Preview maupun di Edit, dan di Edit yang kamu tekan tetap elemen yang
ada di bawah pointer. Browser kamu menyimpan level zoom tiap halaman. Di ponsel, zoom ada di satu baris di **More**
(⋯) milik bar itu. Hanya halaman HTML yang punya zoom.

**Halaman gak harus HTML** (0.8.69). File markdown, PDF, CSV atau TSV yang ada langsung di folder artifact itu juga
halamannya, begitu juga gambar, video atau suara kalau foldernya gak punya halaman HTML (di sebelah halaman HTML,
itu bahan yang ditampilkan halaman tersebut). Halaman pertama artifact adalah `index.html`, kalau gak ada `index.md`,
kalau gak ada juga file pertama yang ditulis di sana, dan **‹ 1 / n ›** di bar berpindah antar halamannya. Tombolnya
mengikuti halaman yang sedang terbuka:

| Halaman | Digambar sebagai | Tombolnya |
|---|---|---|
| HTML | frame sandbox | Preview dan Edit, tombol lebar, zoom, Share |
| Markdown | halaman, seperti chat membaca markdown | Preview dan Edit, Ask, Share |
| PDF | pembaca PDF browser kamu sendiri | Share, Download |
| Gambar, video, suara | gambarnya, atau pemutar | Share, Download |
| CSV, TSV | tabel, seperti di Files | Share, Download |

Semua jenis punya **Sources** kalau folder artifact-nya menyebutnya, dan layar penuh. **Edit** di halaman markdown
adalah teks filenya sendiri di satu kolom isian, dengan **Save** dan **Discard**; **Ask** di sana mengambil halamannya
secara utuh. Kalau browsernya gak punya pembaca PDF, seperti di kebanyakan HP, halamannya menawarkan **Open it** dan
**Download**, sama seperti Files. File Word, Excel dan PowerPoint gak digambar: agent menjadikan PDF-nya halaman.

**Preview** dan **Edit** adalah dua mode dari halaman yang sama, dan halaman selalu terbuka di Preview. Yang cuma boleh
membaca gak punya Edit. Preview menjalankan halamannya: script-nya jalan, dan link ke halaman lain di foldernya
berfungsi.

**Edit** menampilkan layar yang sama dengan yang ditinggalkan Preview, dengan script halaman itu sendiri dimatikan, jadi
gak ada yang bergerak selagi kamu bekerja. Edit menunggu selama agent masih mengerjakan halaman itu di percakapannya,
dan tombolnya bilang begitu. Arahkan ke sebuah elemen, atau tekan di ponsel, lalu bar kecil menyebut namanya dan
menawarkan dua hal. Namanya adalah label yang diberikan agent (`data-label`, yang dipasang agent di tiap kartu, grafik,
tabel, dan bagian grafik), atau tag-nya kalau gak ada, beserta tempat elemen itu berada. Tekan di mana saja di luar
halaman, dan bar itu hilang.

- **Ask** menambahkan elemen itu ke daftar di atas kotak chat, dengan catatan untuknya ("What should change here?").
  Belum ada yang terkirim: elemennya tinggal di daftar, bernomor seperti pin di halaman, sampai kamu mengirim pesan,
  lalu semuanya dikirim ke agent bersama sebagai satu pesan, dengan apa pun yang kamu ketik di kotak. Daftarnya
  disimpan di browser ini untuk percakapan itu.
- **Edit words** membuat teks elemen itu bisa diubah langsung: ketik. Label di grafik SVG membuka kotak kecil di
  atasnya. Yang berubah cuma kata-kata: gak pernah tag, gambar, link, atau tata letak. Elemen yang katanya bukan dari
  file (ditulis script, atau dirahasiakan) gak punya **Edit words**, dan menyuruh pakai **Ask**.

**Save** dan **Discard** muncul begitu ada kata yang diubah, dan Preview menunggu sampai kamu menekan salah satunya.
**Save** menulis kata-kata baru ke file sebagai agent itu, sisanya tetap sama persis per byte, dan menambah satu baris
per perubahan ke `changes.jsonl` di sebelahnya (siapa, kapan, kata sebelum dan sesudah), yang dibaca agent sebelum ia
mengubah halaman itu lagi. Kalau agent sudah mengubah kata yang sama di antaranya, gak ada yang disimpan dan halaman
menampilkan isinya sekarang, dengan kata-katamu di sebelahnya. Angka yang dihitung script agent bilang begitu sebelum
kamu mengubahnya: yang berubah kata di halaman, bukan datanya.

Halaman hanya memakai file di foldernya sendiri: library, gambar, font, suara, dan datanya (`fetch` ke file di
sebelahnya jalan). Gak ada yang dimuat dari internet atau CDN, dan API daemon di luar jangkauan halaman. Dua batas yang
perlu kamu tahu:

- Policy halaman gak mengatur WebRTC milik browser. Diukur di Chromium, halaman masih bisa membuat peer connection ke
  server yang disebutnya. Jadi pagarnya kuat untuk kesalahan yang jujur dan kebanyakan halaman jahat, dan bukan bukti
  bahwa gak ada satu byte pun yang bisa keluar.
- Secret yang tersimpan disembunyikan di kata-kata halaman, sejak 0.8.74 juga yang di-encode (base64, hex, URL-escaped).
  Itu bukan batas: nilai yang dipecah kecil-kecil atau ditulis terbalik lolos. Jangan taruh secret di artifact.

Kalau folder artifact punya `sources.json`, bar menampilkan **Sources**, dengan jumlah file data. Ia membuka panel di
samping halaman (di bawahnya di ponsel) dengan dua tab. **Files** mendaftar tiap file data dengan jumlah baris, kolom,
ukuran, dan beberapa baris pertamanya. **Calculations** mendaftar tiap angka di halaman dengan hasilnya dan perhitungan
di baliknya (query atau rumus); memilih satu menandai angka itu di halaman dengan garis tepi. Angkanya kata-kata artifact
itu sendiri, yang ditulis agent: Nouride gak menghitung satu pun, dan menyebut dengan kata-kata apa di daftar yang salah
atau gak ada di folder.

Artifact sebuah percakapan dihitung di header-nya, di samping model: tombol dengan jumlahnya, yang membuka daftar,
terbaru dulu. Kalau belum ada yang dibuat, gak ada tombolnya. Tiap baris punya gambar halamannya, judulnya, kapan dibuat
atau diubah, dan **Open**. Yang ditunjuk percakapan itu (halaman yang terakhir ditulis agent di sana, atau di-link
dengan `nouride artifact link`, atau yang kamu buka) ditandai "The page it is working on", dan punya **Let go** untuk
yang boleh menulis di chat. Agent diberi tahu halaman itu di setiap pesan, jadi "ganti judulnya" gak perlu menyebut
file. Aplikasi chat lain gak punya header: `/status` yang menyebutnya. Halaman yang dihapus atau dipindah lepas dari
percakapan dengan sendirinya.

Selama ada yang terbuka di samping chat (0.8.69), yang diberi tahu ke agent di setiap pesan yang kamu tulis di sana
adalah itu: halaman artifact-nya, atau filenya, dan untuk video atau suara detik tempat ia berhenti. Jadi "ini apa?"
atau "potong dari sini" gak perlu menyebut apa pun. Begitu kamu tutup, agent diberi tahu lagi halaman yang ditunjuk
percakapan itu.

Semua yang visual yang dibuat agent buat kamu (mockup, desain, diagram, chart, slide) jadi halaman seperti ini, dengan
kartu di bawah jawabannya di chat dashboard. Kalau skill halaman itu menggambar gambarnya, `preview.png` di samping
halamannya (layar pertama mockup, slide pertama, diagram atau chart-nya), kartu menampilkan gambar itu; menekannya
membuka halamannya, sama seperti **Open**. Di Telegram, Discord dan WhatsApp, yang gak menggambar kartu, agent
mengirim gambar halamannya, yang disebut skill-nya (satu untuk diagram atau chart, versi desktop dan ponsel untuk
mockup, PDF untuk slide), dan link-nya, dan Nouride menambahkan **Open page** di bawah jawaban yang langkahnya menulis
halaman, apa pun yang dikatakan agent: tombol di Telegram dan Discord, satu baris di WhatsApp. Itu membuka halamannya
layar penuh, dengan chat itu di sampingnya. Ini cuma ada kalau `[dashboard] public_url` diisi, dan di chat pribadi cuma
buat yang punya akun dashboard, sama seperti setiap link dashboard yang Nouride kasih di chat.

Admin membuka `.html` mana pun di folder agent dengan cara ini. Orang lain yang masuk membuka dan mengedit isi folder
`artifacts` agent yang sedang aktif; viewer cuma melihat tanpa mengedit.

<a id="a-link-for-a-guest"></a>

#### Link untuk tamu

**Share** memberi orang yang gak punya akun sebuah link ke salinan halaman itu. Ia membuka panel dengan empat bagian:

- **What goes.** Salinan folder artifact seperti sekarang: file yang dipakai halamannya, dengan tiap file data disebut
  namanya dan ukurannya, plus peringatan bahwa siapa pun yang punya link bisa membaca file data itu. Perubahan yang
  dibuat kemudian, oleh kamu atau agent, gak ada di salinan. Yang tertinggal didaftar beserta alasannya: file jenis yang
  gak dipakai halaman, halaman lebih dari 2 MB, file lain lebih dari 25 MB, yang ditulis pemeriksaan halaman ke
  foldernya (`check.json` dan gambarnya), dan gambar kartu halaman. File yang namanya diawali titik, sebuah link, dan
  yang disembunyikan halaman Files gak ikut.
- **How long.** 1, 7 atau 14 hari.
- **Password**, opsional, 8 sampai 200 karakter. Tamu mengetiknya sebelum halamannya terbuka. Kirim terpisah dari
  link-nya.
- **Create link.** Tekanannya adalah ya-nya: daemon langsung membuat link dan panel menampilkannya untuk disalin,
  beserta tanggal berakhirnya.

Link-nya adalah `[dashboard] public_url` diikuti `/s/artifacts/` dan sebuah kode, dan server yang sama ini yang
menjawabnya. Gak ada tunnel dan gak ada server kedua yang dijalankan, dan agent gak diminta melakukan apa pun. Tamu
melihat halaman di bawah bar tipis dengan judulnya dan hari link itu berakhir, dengan **Sources** untuk dibaca kalau
artifact-nya punya. Tamu gak punya Edit dan gak punya chat. Halaman tamu tetap menjalankan script-nya, dan tetap cuma
memuat file miliknya sendiri. Link dengan password lebih dulu menampilkan halaman yang memintanya, dan link yang sudah
berakhir atau salah alamat menampilkan halaman yang bilang begitu; dua-duanya gak menyebut apa pun tentang artifact-nya.

Link berakhir pada tanggalnya, atau langsung lewat **Revoke**, yang bertanya sekali. Dua-duanya menghapus salinannya
(salinan link yang sudah berakhir paling lambat di pembersihan per jam berikutnya). Setelah password salah, percobaan
berikutnya di link itu menunggu makin lama tiap kali, sampai 4 detik: diperlambat, gak pernah dikunci. Create ditolak,
dengan menyebut file-nya, kalau sebuah file di folder memuat secret yang tersimpan (apa adanya, atau base64, hex, atau
URL-escaped). Create juga ditolak di atas batas ini, masing-masing dengan kalimatnya sendiri: salinan lebih dari 2.000
file atau 100 MB, 20 link aktif untuk satu artifact, 200 link aktif di instalasi, atau 1 GB di seluruh salinan link
aktif bersama. Revoke satu dulu kalau salah satu dari tiga yang terakhir berlaku.

Pemeriksaan secret tersimpan itu menangkap keteledoran, bukan orang yang sengaja menyembunyikan. Secret yang ditulis
dengan cara lain (dipecah dua, dikompres, encoding lain) gak ketemu. Baca dulu apa yang ikut sebelum kamu share.

Secret yang disimpan setelah link-nya dibuat dicari di salinan setiap link yang masih aktif saat secret itu disimpan,
dan sekali lagi tiap daemon mulai. Di file teks salinan itu nilainya diganti `[REDACTED:secret]`, sejak 0.8.74 juga yang
di-encode. Itu tanda yang dashboard tampilkan ke kamu, tapi tanpa nama secret-nya, dan link-nya tetap bisa dibuka. Link
yang salinannya memuat nilai itu di tempat yang gak bisa diganti, yaitu file yang bukan teks, di-revoke, karena link
seperti itu sekarang gak akan bisa dibuat; audit log menyebut artifact-nya. File artifact-nya sendiri gak diubah.

Kalau banyak tamu membuka halaman di saat yang sama, sebuah file atau password bisa dijawab "try again in a moment":
server cuma menahan sejumlah tertentu untuk tamu sekaligus.

Kalau alamat publiknya `http` biasa, browser tamu juga bisa membuka halaman di dalam bar itu di tab sendiri. Di sana
ia tetap di-sandbox, tapi pakai `https` untuk alamat yang dijangkau tamu.

Member (operator) atau admin yang membuat dan me-revoke link. Viewer melihat apa yang ikut dan link-nya, dan gak membuat
apa pun. Panelnya juga mendaftar link aktif halaman itu, masing-masing dengan siapa yang membuat, kapan berakhir, ada
passwordnya atau tidak, dan berapa kali dibuka, dengan **Copy** dan **Revoke**. Bar menulis **Shared** dengan jumlah
link aktif.

Link butuh alamat yang bisa dijangkau tamu. Tanpa `[dashboard] public_url` gak ada link yang bisa dibuat dan panelnya
bilang begitu: yang menjalankan server mengisinya di `config.toml` milik daemon, kartu terakhir
**Agents → Settings** ([referensi](/id/docs/reference/config/)), lalu me-restart daemon. Kunjungan yang sedang berjalan
berakhir saat daemon restart: tamu membuka link-nya lagi.

Di tempat agent berjalan sebagai user milik daemon sendiri (instalasi tanpa user terpisah), agent bisa menulis di data
daemon, jadi salinannya gak di luar jangkauan agent di instalasi seperti itu. Salinan di luar jangkauan hanya di tempat
tiap agent punya user sendiri.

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
| **Memory proposals** | Home, dan Knowledge & Memory → *Proposals*, dengan angka di sebelah Memory di menu | Proses malam ingin mengubah sesuatu yang sebaiknya diputuskan orang, menemukan dua fakta yang bertentangan, atau ada rencana lama yang masih tersimpan |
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

Untuk yang mengurus box, **System** di menu berisi lima tab: System, Files, Update, License, dan Logs. Hanya admin yang
punya; untuk yang lain, **Logs** tetap ada di bawah Settings dengan dua tabnya, dan **Update** di sebelahnya.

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

**License** (0.8.72) adalah tempat Community jadi Pro, dan tempat Pro menyebut lisensinya. Community dan Pro bersebelahan
di sana (0.8.73), lengkap dengan isi dan harganya, dan yang sedang kamu pakai ditandai. **Get Pro in the Vault** untuk
membelinya, dan **I have a license, connect it** untuk memakai yang sudah kamu punya: keduanya membuka Nouverse, yang
cuma meminta yes, tanpa ada yang diketik. Kalau lisensinya sudah ada di sini, halamannya bilang itu milik siapa dan untuk
mesin mana, dan mengantar ke cara memindahkannya. Langkahnya ada di [Nouride Pro](/id/docs/deployment/pro/).

Kalau lisensinya pindah ke mesin lain atau di-refund, Pro mati (0.8.73). Sebuah baris di atas setiap halaman
memberitahukannya ke admin, dan cuma admin pertama yang bisa masuk.
[Apa yang tetap, dan cara mengembalikannya](/id/docs/deployment/pro/#memindahkannya-ke-mesin-lain).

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

**CSV atau TSV adalah tabel** (0.8.69), di sini, di samping chat dan sebagai halaman artifact: baris pertamanya jadi
header yang tetap terlihat, tiap baris punya nomornya, dan tabel yang lebar digulir ke samping, di HP juga. Satu kolom
isian menyaring barisnya, dan **Table | Text** menampilkan filenya seperti ditulis. Pemisahnya dibaca dari baris
pertama: koma, titik koma atau tab. Yang digambar 1.000 baris pertama, dengan "1,000 of 2,400 rows" dan **Download**
untuk sisanya. File yang gak terbaca sebagai tabel (ada baris yang lebih panjang dari baris pertamanya, atau tanda
kutip yang gak ditutup) ditampilkan sebagai teks, dan bilang begitu.

**File terbuka di satu halaman dashboard, gak pernah di tab baru** (0.8.64). File di chat (di halaman Chats ia terbuka
di samping chat dulu, dan **Open in a tab** di sana membawanya ke sini), **open** pada gambar, dan
halaman HTML semuanya terbuka di satu halaman: **Back**, nama file, ukurannya dan **Download** di atas, lalu filenya di
bawah, seperti Files menampilkannya. **Back** kembali ke tempat kamu tadi, atau ke Home kalau alamatnya kamu buka
langsung. Di aplikasi desktop Nouride Home, yang cuma punya satu jendela, file dulu mengambil alih jendelanya tanpa
jalan kembali. Link ke luar Nouride tetap terbuka di tab baru.

**Full screen** (0.8.65), di samping **Download** di layar lebar, bikin PDF atau halaman HTML makan seluruh jendela:
menu samping dilipat jadi ikon dan margin halamannya hilang, sementara **Back**, **Download** dan **Exit full screen**
tetap di atas. **Esc** juga keluar dari situ, kecuali kalau tombolnya lagi dipegang pembaca PDF, begitu juga
**Expand** di menu yang dilipat. Browser kamu mengingat pilihannya, jadi PDF berikutnya terbuka seperti yang terakhir
kamu tinggalkan. Gambar, halaman di HP, dan file yang gak bisa dibaca di sini gak punya tombol ini: mereka udah selebar
mungkin.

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

Saat ditanya soal misi, automation, atau approval, agent memberimu link ke halamannya di sini, dan yang disampaikan
sebuah misi ke chat-nya adalah kartu dengan **Open page**, yang membawamu ke halaman misi itu (0.8.73). Link dibangun dari
`[dashboard] public_url`, alamat dashboard dari luar. Tanpa itu aplikasi chat tidak mendapat link, karena alamat
`localhost` tidak bisa dibuka dari HP: di sana misi menuliskan kabarnya, dengan brief dan laporannya sebagai file. Link
tamu sebuah artifact juga dibangun darinya.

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
anggotanya yang menjawab. Grup WhatsApp juga punya satu tombol, mati sampai admin menyalakannya, yang memberi tahu
agent-nya saat ada yang masuk atau keluar, jadi dia bisa menyambut ([WhatsApp → Grup](/id/docs/gateways/whatsapp/#grup)).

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

**Siapa agent ini, langsung dari chat** (0.8.71). Di sebuah percakapan, tekan kucing agent, namanya di atas pesan, atau
tag-nya di dalam pesan (`@nox`): kartunya terbuka di situ, di bawah yang kamu tekan, dan di HP sebagai lembar yang naik
dari bawah layar. Isinya kucing dan nama agent, **Orchestrator** kalau memang ia orchestrator-nya, tag-nya, untuk apa
ia ada, dan apa yang sedang ia kerjakan: pil yang sama dengan di halaman Agents, ditambah di mana ia bekerja dan sudah
berapa lama ("In Telegram, 2 min"), apa yang menunggu kamu, kenapa ia gak bisa bekerja, atau kapan terakhir ia
bekerja. Selama terbuka, kartunya dibaca ulang tiap beberapa detik. Satu tombol membawa ke halaman agent itu. Tekan
Escape atau tekan di luar kartu untuk menutupnya.

Daftarnya punya dua bagian, dipilih di atasnya:

- **Chats** berisi semua yang bisa kamu ajak bicara dari dashboard. Orchestrator kamu selalu paling atas, lalu agent yang
  kamu [pin](/id/docs/manual/office/#pin-agent-dan-atur-urutannya), sesuai urutan yang kamu atur: tempatnya tetap, apa
  pun pesan terakhirnya, dan yang belum pernah kamu ajak bicara pun ada di situ (0.8.72). Di bawah garis tipis ada agent
  lain dan room yang pernah kamu ajak bicara, yang terbaru di atas. Tiap baris menampilkan kucing agent-nya, pesan
  terakhir, dan jamnya. **Working** tampil selagi agent bekerja, plus berapa helper yang sedang jalan, dan titik menandai
  balasan yang belum kamu baca. Agent lain yang belum pernah kamu ajak bicara menunggu di bawah, di **Not talked to yet**.
- **Groups** berisi grup tempat agent kamu ada di Telegram, Discord, dan WhatsApp, satu baris per grup meski beberapa
  bot agent kamu ada di grup yang sama, masing-masing dengan nama aplikasinya dalam warna aplikasi itu (WhatsApp hijau,
  Telegram biru, Discord nila), dan room yang kamu buat di dashboard. Chip per aplikasi menyaring daftarnya,
  **Dashboard** menyaring ke room kamu, dan yang diam dua minggu atau lebih dilipat jadi satu baris di bawah. Titik di
  **Groups** artinya ada grup yang ramai sejak terakhir kamu lihat.

Tombol **+** di atas memulai chat dengan agent atau membuat room, dan kolom cari menemukan chat dari namanya atau pesan
terakhirnya.

### Tulisanmu menunggu kamu

Pesan yang belum kamu kirim tetap di kotak chat-nya, beserta file yang kamu lampirkan (0.8.72) dan pesan yang
dijawabnya. Buka halaman lain atau chat lain, tutup tab-nya, kembali lagi nanti: masih ada. Tiap chat menyimpan punyanya sendiri, termasuk chat baru
dengan tiap agent dan sebuah room, dan chat kecil di atas halaman menampilkan kotak yang sama dengan Chats untuk
percakapan yang sama. Isinya hilang setelah kamu kirim atau kosongkan, dan ikut terhapus kalau percakapannya kamu
hapus.

- **Disimpannya di browser ini, untuk akunmu.** Browser lain gak punya, dan orang lain yang login di browser ini gak
  melihatnya.
- **File menunggu tujuh hari.** Lewat dari itu pesannya gak dikirim tanpa file itu: Nouride menyebut nama filenya, dan
  kamu lampirkan lagi. Setelah halaman dimuat ulang, file masih terlampir, tapi gak bisa lagi dibuka dari kotaknya.
- **Pesan yang gagal terkirim kembali ke kotaknya,** lengkap dengan filenya, dan alasannya tampil di atasnya: agent-nya
  sedang tidur, atau koneksinya putus. Kalau waktu itu kamu sudah di halaman lain, sebuah notifikasi menyebut chat mana.

### Chat yang pernah kamu baca langsung terbuka

Browser kamu menyimpan chat yang terakhir kamu buka (0.8.75). Buka lagi salah satunya, atau muat ulang halamannya, dan
pesan-pesannya sudah ada sebelum Nouride menjawab, juga waktu kamu jauh dari rumah atau koneksinya lambat. Satu baris di
atas bilang pesan itu per jam berapa, **As of 14:05 · updating**, dan hilang begitu jawabannya datang. Di koneksi yang
bagus kamu hampir gak akan melihatnya. Kalau gak ada koneksi, tulisannya **no connection**, dan yang tersimpan tetap bisa
dibaca.

- **Yang disimpan:** pesan-pesan terbaru dari 50 chat yang terakhir kamu buka, daftar chat kamu, serta nama dan angka di
  sekitarnya. Pesan yang lebih lama dan langkah-langkah agent dibaca dari Nouride waktu kamu membukanya.
- **Sampai kamu sign out.** Sign out menghapus semuanya dari browser. Begitu juga login yang sudah habis masanya, seminggu
  tanpa membuka dashboard di situ, akun lain yang login di situ, dan versi Nouride berikutnya. Kalau kamu ganti password,
  perangkatmu yang lain ikut sign out, dan chat di masing-masing baru hilang begitu perangkat itu tersambung ke Nouride.
  Percakapan yang kamu hapus langsung ikut hilang; yang dihapus dari tempat lain hilang begitu browser ini tahu.
- **Kalau gak mau ada yang disimpan,** buka **Settings → My Account** dan matikan **Keep chats on this device**. Yang sudah
  tersimpan dihapus, dan chat dibuka dari Nouride saja seperti dulu. Lakukan ini di komputer yang dipakai bersama. Pilihan
  ini berlaku untuk browser itu saja: tiap perangkat punya pilihannya sendiri.
- **Ini salinan.** Percakapanmu ada di mesin tempat Nouride jalan, dan jawabannya menggantikan salinan itu.

Gambar dan file gak termasuk. Browser sendiri yang menyimpan gambar dan file yang pernah ditampilkannya sampai seminggu,
seperti di situs mana pun, dan menampilkannya lagi cuma untuk login yang membukanya. Menghapus data browser ikut
menghapusnya.

Di **Nouride Home** cara kerjanya sama, dan menutup atau meng-update aplikasinya gak menghapus apa pun.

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
- **Gambar**: blok bernama `svg` jadi gambarnya, di atas kartu putih di kedua tampilan. `<svg>` yang ditulis langsung
  di tulisannya, tanpa blok, digambar dengan cara yang sama.
- Gambar terbuka besar kalau ditekan, dan bisa disimpan dari situ.
- **Tabel yang lebar** di-scroll ke samping di dalam kotaknya, tiap kolom tetap punya lebar yang enak dibaca, dan
  tepinya diberi bayangan di sisi yang masih ada lanjutannya.
- Yang gak bisa digambar (gambar yang ada salahnya) tetap kode, tanpa pesan error.

Ini berlaku di semua tempat tulisan agent dibaca: hasil misi, laporan job, catatan, file di Files dan Workspace,
dokumen memory. **Save as PDF** di file Markdown ikut membawa gambar dan rumusnya. Blok `svg` ditampilkan
sebagai gambar, jadi script yang ditulis di dalamnya gak berbuat apa-apa.

**Halaman HTML** (0.8.39). Blok `html` di sebuah balasan digambar di chat sebagai halamannya, setelah balasannya
selesai: di dalam balasan itu sendiri, setinggi halamannya sampai batas tertentu, dengan pilihan **Preview** dan **Code**
di kepalanya dan link yang membukanya di halaman sendiri di dashboard. HTML yang ditulis agent langsung di balasannya, tanpa blok
kode, juga jadi blok seperti itu. File `.html` di Files dan Workspace punya **Preview**, yang membuka halamannya di
atas dashboard saat kamu tekan. Halaman itu milik agent, jadi dipisahkan dari Nouride. Script-nya sendiri jalan. Ia gak
bisa membaca login kamu atau dashboard di sekitarnya, gak bisa menghubungi Nouride atau internet, dan gak bisa membuka
jendela atau mengirim form. Halaman yang mengambil gambar, font atau script dari web tampil tanpa itu semua: yang
ditampilkan adalah yang tertulis di halamannya. Halaman di atas 2 MB gak digambar, dan laporan misi tetap menampilkan
bloknya sebagai kode.

**File terbuka di samping chat** (0.8.69). Di halaman Chats, setiap file percakapan yang bisa digambar dashboard
(gambar, video, suara, PDF, file markdown atau teks, CSV atau TSV), yang dikirim agent maupun yang kamu lampirkan,
punya **Open**. Ia terbuka di panel di samping percakapan, tempat halaman artifact juga terbuka: garis di antara
keduanya mengatur selebar apa chat-nya. Bar panel itu menyebut nama filenya, jenisnya, ukurannya, siapa yang mengirim
dan kapan, dan berisi **‹ 1 / n ›** untuk file-file di pesan itu, **Download**, **Open in a tab** (halaman dashboard
untuk file itu) dan tutup. File yang gak bisa digambar dashboard tetap berupa baris yang mengunduhnya. Kalau agent
mengirim lagi file dengan nama yang sama selagi ia terbuka, panel menampilkan yang baru dan bilang "Changed by <agent>
just now". Alamatnya menyebut apa yang terbuka (`?pane=file:…` atau `?pane=artifact:…`), jadi muat ulang
mengembalikannya. Di HP panelnya selayar penuh, dengan panah kembali ke chat di bar-nya dan kolom chat di bawahnya;
bar-nya di sana gak punya **Open in a tab**, karena filenya sudah selayar penuh. Chat yang mengambang di halaman lain
dan room gak punya panel: yang mereka buka terbuka di halamannya sendiri, seperti sebelumnya.

**Misi juga terbuka di sana** (0.8.73). **Open** di kartu sebuah misi membawa halaman misi itu ke panel yang sama, dan
tab, tombol serta jawabannya bekerja di sana seperti di halamannya sendiri. Bar panelnya menyebut misi siapa itu dan
berisi jalan ke halaman misinya sendiri. Kalau misinya kamu hapus di sana, panelnya tertutup. Alamatnya menyebutnya
sebagai `?pane=mission:…`.

**File yang kamu pilih bisa dibuka sebelum dikirim.** Di halaman Chats selebar laptop, file yang dilampirkan ke pesan
yang sedang kamu tulis terbuka di panel yang sama saat ditekan, dibaca dari browser-mu, di bawah bar yang bilang "Not
sent yet": gambar, video, suara, PDF, markdown, teks atau tabel. Chat baru juga membukanya, sebelum pesan pertamanya
dikirim. Di HP file itu tetap berupa baris, karena panelnya akan menutupi pesan yang sedang kamu tulis.

**File yang dikirim dari artifact di balasan yang sama ditampilkan sekali.** Agent yang membuat dokumen lalu mengirim
PDF-nya menaruh file yang sama dua kali di balasan itu: sebagai file kiriman, dan sebagai halaman artifact yang dibuka
kartunya. Di halaman Chats file itu lalu gak punya baris sendiri. Kartunya menyebut file itu di bawah judulnya, beserta
jumlah halaman artifact-nya ("2 pages · report.pdf"), dan namanya membuka panel di halaman itu. File yang dikirim dari
tempat lain tetap punya barisnya, begitu juga file yang artifact-nya gak punya kartu di balasan itu. Di aplikasi chat
gak ada yang berubah: di sana file itu lampiran biasa.

**File dari satu balasan adalah satu set** (0.8.39). Di halaman Chats, file-file itu jadi halaman-halaman panel di
samping chat. Kalau gak ada panel, gambar yang dikirim dalam satu balasan terbuka bersama: tombol panah di keyboard,
tombol di tiap sisi dan geseran pindah ke gambar berikutnya, dan "4 / 8" bilang kamu di mana. Di bawah balasan dengan
dua file atau lebih, **Download all** menyimpannya sebagai satu `.zip`.

**Dua gambar dan video atau lebih dalam satu pesan jadi satu album** (0.8.50): kotak-kotak persegi, paling banyak
empat, dan kotak terakhir bilang berapa lagi sisanya ("+4"). Menekan satu kotak membuka set itu di gambar tersebut,
dan video diputar di sana. Satu gambar atau satu video saja digambar seperti sebelumnya, video dengan pemutarnya di
tempat.

**Gambar datang begitu kamu sampai di sana** (0.8.75), dua sekaligus dan yang terdekat dulu, dengan bentuk polos di
tempatnya selama belum datang. Selusin foto gak lagi menahan pesan yang sedang kamu kirim. Video baru diambil waktu kamu
memutarnya: di album, kotaknya menampilkan namanya. Pesan suara bilang berapa lama durasinya sebelum kamu putar, rekaman di
atas 1 MB baru waktu kamu memutarnya.

**Chat kamu milik kamu.** Tiap akun melihat miliknya sendiri: percakapannya dengan tiap agent di sini, chat pribadinya
dengan agent di Telegram, Discord, dan WhatsApp (lewat orang yang jadi akun itu di People), grup tempat orang itu pernah
bicara, dan room yang ia buat atau pernah bicara di dalamnya. Dua akun yang bicara dengan agent yang sama masing-masing
punya percakapan sendiri. Viewer membaca chat-nya dan gak memulai yang baru: gak ada kotak untuk menulis, **New chat**,
atau room baru. Operator atau viewer tidak pernah melihat milik orang lain: tidak di daftar, tidak juga lewat
link-nya. Admin memilih chat siapa lewat dropdown di sebelah kolom cari, di daftar dan di History: **Mine** (bawaannya),
**Everyone**, yang menampilkan semua percakapan dipisah per orang, lalu yang dikatakan jadwal sendirian, lalu chat
pribadi orang yang belum ada di People, satu orang (ketik sebagian namanya untuk mencarinya), atau **Not known**. Namamu
sendiri tidak ada di daftar itu: **Mine** memang sudah milikmu (0.8.33). Percakapan milik sebuah automation dan milik sebuah misi mengikuti automation dan misinya (0.8.35): yang melihatnya bisa membaca percakapannya, yang lain tidak.

**Percakapan terbuka di pesan terbarunya** dan tetap di situ selama jawaban ditulis. Scroll ke atas untuk membaca, dan
posisinya tetap di tempat kamu berhenti; panah kecil di kaki percakapan membawamu kembali ke pesan terbaru. Mengirim
pesan juga membawamu ke sana, di mana pun kamu sedang membaca. Chat yang melayang di halaman lain bekerja sama, tanpa
panahnya.

Yang dibuka duluan adalah bagian terbarunya, dan pesan yang lebih lama datang waktu kamu scroll ke atas, tanpa menggeser
yang sedang kamu baca (0.8.75). Langkah-langkah agent tetap terlipat dengan jumlahnya (**12 steps**) dan dibaca waktu kamu
membukanya.

**Chat dengan agent** membuka percakapan terakhirnya, jadi kamu lanjut dari yang tadi. **History** di header-nya hanya
berisi percakapan agent itu: yang di dashboard, dan chat pribadinya di aplikasi chat, masing-masing dengan asalnya.
**New chat** memulai yang baru. Di HP, dan saat chat-nya berdiri di samping sesuatu yang terbuka, keduanya ada di menu
header itu sendiri (**…**), supaya nama agent-nya tetap muat.

Setiap percakapan punya nama di History: beberapa kata yang diberikan agent-nya setelah jawaban pertama. Untuk
memberinya nama pilihanmu, tekan **Rename** di menu (**…**) pada barisnya, atau di menu chat itu sendiri saat sedang
dibuka (0.8.72). Nama darimu tetap ada sampai kamu ubah, juga saat percakapannya dimulai lagi dengan `/new`; kosongkan,
dan nama otomatisnya kembali. Chat pribadi di aplikasi chat juga bisa diganti namanya di sini, dan di aplikasinya gak
ada yang berubah. **Delete conversation** ada di dua menu yang sama; kamu ditanya dulu, dan gak ada yang bisa
membatalkannya.

**Pin** di menu sebuah baris di History menyimpan percakapan itu di paling atas, di bawah **Pinned**, setua apa pun
(0.8.73). **Unpin** mengembalikannya ke harinya. Kamu bisa pin sampai 10 percakapan dengan tiap agent. Pin itu milikmu
sendiri: gak ada orang lain yang melihatnya di History mereka.

Percakapan yang di-pin juga disimpan. Yang lain dihapus kalau sudah gak ada yang menulis di situ selama batas waktu
percakapan disimpan, 30 hari kecuali admin mengubahnya (**Agents**, **Settings**, **Conversation history**); yang di-pin
tetap utuh, dengan apa yang dikerjakan agent-nya dan file yang dikirim di situ, selama masih ada yang mem-pin-nya.
Setelah orang terakhir menekan **Unpin**, percakapan itu dihapus menurut umurnya seperti yang lain. **Delete
conversation** menghapus yang di-pin juga.

**Room** adalah satu percakapan dengan beberapa agent. Pilih agent-nya waktu membuat room, lalu tag yang kamu maksud
(`@nox`): tag adalah cara sebuah pesan sampai ke agent tertentu. Selagi agent mengerjakan permintaanmu, tag lagi untuk
[menambahkan sesuatu](/id/docs/manual/chatting/#mengirim-pesan-selagi-ia-bekerja): ia membacanya di langkah berikutnya.
Agent yang sedang bekerja untuk orang lain, atau pesan berisi file, harus menunggu sampai ia selesai, dan daftar namanya
bilang begitu. Pesan tanpa tag dijawab orchestrator kalau ia ada di room itu, atau satu-satunya agent di room itu;
baris di bawah kotak ketik bilang siapa yang akan menjawab, atau bahwa gak ada yang menjawab. Kalau satu agent di room
bertanya ke agent lain yang juga ada di situ, jawabannya jadi pesan agent itu sendiri, di atas balasan agent yang
bertanya (0.8.39).

**Room settings** adalah tombol di ujung header room, dan nama room-nya juga membukanya (0.8.73). Semua tentang room itu
ada di situ, dan tiap perubahan langsung tersimpan:

- **Name.** Kosongkan, dan room itu memakai nama agent di dalamnya.
- **Who answers a message with no tag.** Admin yang memilih: **Default**, **A tag is needed**, atau satu agent di room
  itu. `/mention` yang diketik di room berbuat sama. Setelan yang membuat grup di aplikasi chat menunggu tag gak berlaku
  di sini.
- **Agents in this room.** Tambah agent dari daftarnya, atau keluarkan dengan ✕ di sebelah namanya. Yang sudah ia
  katakan tetap ada di room.
- **Delete room.** Kamu ditanya dulu, sama seperti sebelum mengeluarkan agent.

Topic punya semuanya juga, di **Topic settings**, ditambah **Mark as done**. Setelah **Delete topic** kamu kembali ke
room tempat topic itu dibuat. Akun yang hanya boleh melihat bisa membaca semuanya dan gak bisa mengubah apa pun.

**Yang bisa kamu lakukan dengan sebuah pesan** ada di bawah pesannya (0.8.73): **Reply**, **Copy** dan, di room, **…**
yang isinya **Start topic** dan **Pin**. Tombolnya ikon saja, dan namanya muncul waktu ikonnya kamu tunjuk. Di komputer
tombolnya muncul waktu pesannya kamu tunjuk, dan selalu ada di bawah pesan terbaru. Di HP tombolnya selalu ada di bawah pesan agent, dan menahan jari di pesan mana pun, pesanmu sendiri juga,
membuka semuanya. Klik kanan tetap membuka menu browser-mu.

**Reply** menjawab satu pesan di antara yang banyak (0.8.73). Pesan itu muncul di atas kotak ketik, dengan nama yang
menulisnya, dan yang kamu kirim berikutnya menjawab pesan itu: agent membaca keduanya bersama. **✕** membatalkannya. Di
room, agent yang pesannya kamu jawab adalah yang menjawabmu, tanpa tag. Kalau di situ kamu tag agent lain, keduanya
menjawab. Setelah terkirim, pesan yang dijawab ada di sebaris di atas kata-katamu: tekan baris itu untuk menuju ke sana.
Chat di aplikasi chat dijawab di aplikasinya, jadi pesannya gak punya **Reply** di sini.

**Pins, Topics, dan Scheduled** ada di atas chat sebuah room, jadi room yang panjang bisa dibaca dari yang penting saja.

- **Topic** adalah satu bahasan dengan riwayatnya sendiri: agent di dalamnya membaca topic itu, bukan seluruh room. Beri
  nama, tag kalau perlu, dan pilih agent room yang ikut. Kalau dimulai dari sebuah pesan, pesan itu menunggu di kotak
  ketik topic untuk kamu kirim. **Mark as done** di **Topic settings** memindahkannya ke bawah topic yang masih jalan. Di Chats,
  topic ada di baris room-nya, dan kolom cari menemukannya dari namanya. Kalau room-nya dihapus, topic-nya tetap ada,
  masing-masing jadi room sendiri.
- **Pin** menyimpan sebuah pesan di atas untuk semua orang di room itu, lengkap dengan isinya, meski pesannya sendiri
  sudah tidak ada. Di chat-nya, pesan itu ditandai **Pinned**, di sebelah nama agent-nya atau di atas pesanmu sendiri.
- **Scheduled** menampilkan automation yang melapor ke room ini, dan **New schedule** membuat yang baru.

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
yang sedang jalan di langkah berikutnya. Pesan berisi file menunggu gilirannya sendiri, begitu juga yang dikirim saat
jawabannya sudah mulai ditulis. Sampai saat itu pesannya tetap tampil di percakapan seperti waktu kamu kirim, juga di
tab kedua dan setelah reload, dan yang menunggu dijawab sesuai urutan kamu mengirimnya.

Di atas kotak ketik, plan agent untuk percakapan itu tampil selagi ia bekerja: berapa langkah yang sudah
selesai dan langkah yang sedang dikerjakan, dengan daftar lengkapnya sekali tekan. Plan-nya dipegang agent;
baris itu hanya membacanya, dan hilang begitu plan-nya selesai. Mission yang dimulai dari percakapan itu
jadi baris di daftar yang sedang jalan, di atas plan, masing-masing bilang apakah ia bekerja atau butuh kamu.
[Mengobrol dengan agent →](/id/docs/manual/chatting/)
