---
title: Agent Eksternal
description: Agent yang dijawab oleh CLI coding (Claude Code, Codex, Antigravity, Grok Build, atau yang kamu tambahkan sendiri), dengan channel, misi, dan approval dari Nouride; plus agent Nouride di editor kamu.
---

**Agent eksternal** adalah agent Nouride yang giliran kerjanya dijawab oleh CLI coding. Kamu ngobrol dengannya seperti
agent lain (lewat bot Telegram atau Discord-nya, di room, di dashboard, di misi), dan CLI-nya yang mengerjakan, pakai
model dan login-nya sendiri. Nouride kasih channel, approval, misi, memori, dan tool-nya; CLI tetap pegang yang bikin
dia jago ngoding: context-nya sendiri, prompt-nya sendiri, tool file dan shell-nya sendiri.

Ada dua bawaan: **Claude Code** dari Anthropic dan **Codex** dari OpenAI. Nouride menjangkau keduanya lewat
[Agent Client Protocol](https://agentclientprotocol.com) (ACP), melalui adapter yang terdaftar untuk masing-masing di
[registry ACP](https://agentclientprotocol.com/registry), adapter yang sama yang dipakai editor Zed dan JetBrains:

- [`claude-agent-acp`](https://github.com/agentclientprotocol/claude-agent-acp), yang penulisnya di registry adalah
  Anthropic, Zed Industries, dan JetBrains;
- [`codex-acp`](https://github.com/agentclientprotocol/codex-acp), dari OpenAI, JetBrains, dan Zed Industries.

Tiap adapter membawa CLI aslinya, login pakai login CLI itu sendiri, jadi langganan Claude atau ChatGPT kamu dipakai
dengan cara yang didukung pembuatnya, bukan lewat akal-akalan: Nouride gak mengubahnya jadi API, gak meniru CLI-nya, dan
gak menyerahkan login-nya ke program lain. Satu-satunya yang Nouride tanyakan dengan login itu adalah berapa banyak
pemakaian akunnya, pertanyaan yang sama yang ditanyakan halaman pemakaian CLI itu ke pembuatnya. Apa yang boleh
dilakukan sebuah langganan tetap ditentukan oleh ketentuan pembuatnya.

Dua lagi sudah bawaan, masing-masing bicara ACP sendiri, tanpa adapter: **Antigravity** dari Google (`agy`) dan
**Grok Build** dari xAI (`grok`). Keduanya sudah menjawab di akun sungguhan. Grok Build gak punya mode yang bisa diatur
Nouride untuk bertanya dulu sebelum menjalankan perintah: dia bertanya atau gak, itu pilihan setelannya sendiri, dan
dashboard bilang begitu di tempat dia dipilih. Agent mana pun boleh memakainya, orchestrator juga.

Cursor CLI sempat jadi bawaan dari 0.8.49 sampai 0.8.51, sekarang tidak lagi. Agent yang pack-nya masih menyebutnya
tidak akan dimuat: pilih coding app lain di tab **Brain**-nya sebelum upgrade, atau tambahkan Cursor CLI sendiri
sebagai baris milikmu ([CLI tambahan](#cli-tambahan)).

## Di model, atau di coding app

Yang bisa dilakukan agent hampir sama di dua-duanya. Bedanya ada di sini, di satu tempat; tiap baris dijelaskan lengkap
di bagian bawah halaman ini.

| | Agent di model | Agent di coding app |
|---|---|---|
| Yang menjawab | Model yang kamu pilih, lewat provider dan key-nya | App-nya, dengan modelnya sendiri, login pakai langganan kamu |
| Tool Nouride: memory, plan, notes, jadwal, misi, pesan, skill, connector | Yang dinyalakan untuknya | Sama, dipinjamkan selama satu giliran jalan, di Claude Code, Codex dan Antigravity; di Grok Build kalau dia menerimanya |
| File, shell, web | Tool Nouride, tiap panggilan lewat tingkat approval agent | Tool milik app-nya. Satu dari tiga pilihan menentukan seberapa sering ia bertanya: Free in its folder, Ask when risky, Ask for everything. Tool Nouride sendiri dipinjamkan di sampingnya kalau Tools agent-nya menyalakannya, untuk yang gak bisa dilakukan tool app: perintah yang butuh secret yang disimpan untuknya |
| Helper, proses memori malam, belajar skill | Di modelnya, atau di tier yang kamu atur untuk kerjaan ringan | Lewat app-nya kalau itu satu-satunya model agent, di model yang kamu pilih untuknya, atau di model yang lebih ringan atau lebih kuat yang kamu sebut di sampingnya |
| Kalau gak bisa menjawab | Model cadangannya, berurutan | Model Nouride-nya, kalau ada provider. Hanya dengan langganan, gak ada yang menjawab sampai app-nya bisa |
| Biayanya | Dihitung per token, di dalam batas harian kamu | Dibayar dari paketnya. Token chat di luar batas harian dan gak ada harga yang ditampilkan; yang dipakai kerjaan malam ikut dihitung |
| Misi | Dibatasi jam, giliran dan token | Dibatasi jam dan token |
| Restart atau update Nouride | Tool `nouride` dan command line, kalau dinyalakan | Command line, kalau dinyalakan, dan restart menunggu gilirannya selesai |
| Pencarian memory | Dengan kata kunci, dan dengan makna kalau model embedding diatur | Sama. Coding app gak menyediakan model embedding, jadi pencarian dengan makna butuh provider untuk itu |
| Di server | Nouride saja | Ditambah memori app-nya sendiri: saat diam, sekitar 330 MB untuk Claude Code dan 190 MB untuk Codex |

## Meng-install CLI

Nouride gak ikut membawa CLI apa pun. Masing-masing di-install lewat npm, sebagai adapter-nya, yang sudah membawa CLI
itu sendiri:

| CLI | Paket | Perintah yang dijalankan Nouride | Butuh |
|---|---|---|---|
| Claude Code | `@agentclientprotocol/claude-agent-acp` | `claude-agent-acp` | Node 22 ke atas |
| Codex | `@agentclientprotocol/codex-acp` | `codex-acp` | npm |

Antigravity dan Grok Build di-install dengan skrip pembuatnya sendiri. Admin bisa meng-install keempatnya
dari dashboard (0.8.50): **Install** di baris CLI itu di **Models → Coding CLIs**, atau di tab **Brain** agent yang
bekerja di dalamnya, lalu server yang menjalankannya dan bilang hasilnya. Kalau manual cukup satu perintah, dijalankan
root seperti `nouride tools run`:

| CLI | Install | Perintah yang dijalankan Nouride |
|---|---|---|
| Antigravity | `sudo nouride agents install antigravity` | `agy acp` |
| Grok Build | `sudo nouride agents install grok` | `grok --no-auto-update agent stdio` |

Perintah itu menjalankan installer pembuatnya sebagai user daemon, lalu menyalin hasilnya ke `.nouride/opt` dan
menautkannya ke `.nouride/bin`, tempat user setiap agent menjalankannya: installer-nya menaruh CLI di folder home user
yang menjalankannya, yang gak bisa dibaca user para agent. Updater bawaan mereka dimatikan: milik Antigravity lewat
sebuah setelan, milik Grok lewat sebuah switch di setiap perintah yang dijalankan Nouride. Nouride gak mengecek
versinya ke registry npm, karena dua-duanya gak rilis di sana.

- **Linux**, yang di-install pakai `install.sh`: `sudo nouride tools run -- npm i -g @agentclientprotocol/claude-agent-acp`
  (atau `@agentclientprotocol/codex-acp`). `nouride tools run` menjalankan installer sebagai user daemon, menaruh
  program-nya di `.nouride/bin`, dan membuatnya bisa dijalankan semua agent; `nouride` di `PATH` jalan sebagai akun
  layanan kalau dijalankan root. Node dan npm diambil dari sistem: cek `node --version`, karena paket bawaan sebuah
  distro bisa lebih tua dari 22.
- **macOS**: `npm i -g @agentclientprotocol/claude-agent-acp` sebagai dirimu sendiri, dengan Node dari Homebrew
  (`brew install node`). Daemon jalan sebagai kamu, dengan Homebrew paling depan di `PATH`-nya. **Install** di dashboard
  menemukan Node dari Homebrew, proto, Volta, mise, atau asdf. Node dari nvm atau fnm cuma ketemu dari terminal-mu
  sendiri.
- **Docker**: Node.js dan npm sudah ada di image (0.8.46; Node 24, dari paket Alpine di image itu). Install
  adapter-nya ke volume, supaya tetap ada setelah container dibuat ulang:
  `docker exec -u bun -e NPM_CONFIG_PREFIX=/app/.nouride nouride npm i -g @agentclientprotocol/claude-agent-acp`.
  Image sebelum 0.8.46 gak punya Node: di sana, `docker exec nouride nouride pkg install nodejs npm` dulu (tetap ada
  setelah container dibuat ulang).

Atau minta orchestrator lewat chat: dia meng-install yang mana pun untuk semua agent, setelah admin bilang ya (cuma
admin yang menjawabnya, di chat satu-satu juga: install-nya jalan sebagai user daemon). CLI yang kamu tambahkan sendiri
gak punya **Install**: kalau dia di-install lewat package manager, barisnya punya tombol **Ask Nouva to set it up**
(dengan nama orchestrator-mu), yang membuka chat di atas halaman itu dengan permintaannya sudah tertulis, untuk kamu baca
lalu kirim.

`nouride agents scan` menampilkan CLI yang ada di box, masing-masing dengan perintah yang dijalankan Nouride dan semua
yang dipakainya untuk jalan (0.8.38): Node, adapter-nya, CLI yang dibawa adapter itu, dan paket-paket lain milik
adapter, masing-masing dengan versinya. Versi CLI-nya sendiri bukan versi adapter: `claude-agent-acp 0.107.0` membawa
Claude Code 2.1.323, dan versi CLI itulah yang menentukan model apa saja yang dia punya. Jadi halaman **Models** dan tab
**Brain** agent-nya menyebut CLI dengan versinya sendiri, sisanya di bawah Details, dan `/status` di chat juga
menyebutnya. Agent-nya pun diberi tahu apa yang menjalankannya, dibaca dari berkas yang ter-install, jadi kalau ditanya
"kamu pakai Claude Code versi berapa?" dia gak menebak dari salinan lain yang ada di box.

Tiap CLI bawaan juga bilang posisi versinya dibanding versi terbaru yang sudah rilis, yang Nouride tanyakan ke registry
npm sehari sekali, dan dibanding versi paling lama yang didukung Nouride ini: sudah terbaru, ada versi baru, atau lebih
lama dari yang didukung. Versi baru ditawarkan begitu rilis, dan kamu yang memutuskan mau ambil atau tidak. Sejak 0.8.50
tidak ada lagi keterangan soal sudah dites atau belum: versi terbaru dulu bertuliskan **newer than tested**, berwarna
kuning, di install yang baru saja memasangnya. Kalau ada CLI lebih baru yang belum dibawa adapter mana pun, badge-nya
bertuliskan **newest you can get**, tanpa tombol apa pun. **Home** memberi tahu admin kalau CLI yang dipakai sebuah
agent punya update. Tiap minggu CI Nouride sendiri meng-install versi terbaru tiap CLI dan mengecek handshake-nya tanpa
login.

**Update to** versinya, di dua tempat yang sama, membuat server meng-update-nya untuk admin (0.8.50), setelah satu
pertanyaan: agent-agent CLI itu berhenti satu dua menit. Dari terminal perintahnya `nouride agents update <cli>`. Dia
menunggu sampai gak ada giliran yang jalan di CLI itu, paling lama sepuluh menit, dan gak memulai yang baru selama
menunggu; meng-install versi yang ditawarkan, yaitu yang terbaru, seperti `nouride tools run` meng-install; lalu
menyalakan CLI-nya lagi dan mengecek handshake-nya untuk hal yang dipakai Nouride: steering, dan mode yang dipasang
preset-nya. Pengecekannya gak mengirim prompt. Versi yang gak lolos cuma menghentikan agent-agent CLI itu, dengan
alasannya, dan versi sebelumnya ditawarkan kembali: **Go back to** versi itu, di tempat Update tadi, atau
`nouride agents update <cli> <versi>`. Setelah update, daftar model tiap agent dibaca ulang dari versi baru, di sesi
berikutnya. Updater bawaan CLI-nya tetap mati. Agent di coding CLI memulai update itu sendiri kalau dia memegang tool
`nouride` (orchestrator sejak 0.8.50, agent mana pun yang tool-nya dinyalakan sejak 0.8.54): update itu menghentikan
CLI-nya sendiri, jadi dia menunggu giliran agent itu selesai, lalu agent itu diberi tahu hasilnya. Agent yang gak
memegang tool itu minta ke orchestrator, atau menyuruh kamu.

Apa yang dicetak installer ada di bawah **Details** baris itu, bersama nomor versinya, selama dia jalan dan sepuluh
menit sesudahnya. Details itu terbuka sendiri kalau install atau update-nya gak selesai.

### Mencopot CLI

**Uninstall** di baris sebuah CLI di **Models → Coding CLIs** mencopot programnya dari server, untuk admin (0.8.50);
dari terminal, `nouride agents uninstall <cli>`. **Akun-akunnya tetap login.** Login disimpan Nouride terpisah dari
programnya (token di secret store, atau folder milik akun itu sendiri), jadi kalau CLI-nya di-install lagi, setiap akun
ada seperti semula. Pembuat CLI bisa mengakhiri login yang lama gak dipakai; kalau begitu tinggal **Sign in again**.
Untuk menghapus sebuah login, hapus akunnya lewat tombol tempat sampahnya, setelah gak ada agent yang memakainya.

Agent-agent yang bekerja di CLI itu gak bisa menjawab sampai dia di-install lagi, dan pertanyaan sebelum uninstall
menyebut nama mereka. Yang sedang mengerjakan sesuatu diselesaikan dulu, seperti sebelum update. CLI yang ada di server
lewat cara lain (di-install oleh yang menjalankan server, atau bawaan image-nya) gak punya **Uninstall**: Nouride cuma
mencopot yang dia pasang sendiri.

## Membuat agent eksternal

**Agents → New Agent** membuatnya seperti agent lain (nama, headline, dan persona), lalu di **Answered by** ada
CLI yang terpasang di box, kemudian **akun** yang dipakai. Membuat agent itu urusan admin; operator melihat New Agent
dalam keadaan nonaktif. Dari terminal, `nouride agent external <id> <cli>` mengubah agent yang sudah ada jadi agent
eksternal, dan `nouride agent internal <id>` mengembalikannya ke model-nya.

Di dashboard, **Answered by** di bagian atas tab **Brain** agent bilang apa yang menjawabnya, dan
**Change** memindahkannya, untuk admin (0.8.50): dari model ke coding app, dari satu coding app ke yang lain, atau
kembali ke model. Ada tiga langkah. Jenisnya dulu; lalu yang mana, di mana coding app dipasang dan di-sign-in di
tempat seperti di setup, atau provider dan model dipilih; lalu apa yang berubah, sebelum **Switch**. Chat, memory,
file, dan skill-nya tetap. Yang diingat coding app itu sendiri dari sesi-sesinya gak ikut pindah. Agent yang dibuat
hanya dengan coding app belum punya model sendiri, jadi memindahkannya ke model akan meminta satu, dan kalau install
belum punya provider dengan key, itu dibilang dan diberi link ke **Models**. Model dan effort-nya tetap diganti di tab
itu sendiri, seperti sebelumnya.

Atau minta ke orchestrator lewat chat. Dia menanyakan agent itu untuk apa dan seperti apa, meng-install CLI-nya kalau
box belum punya (setelah kamu bilang ya), membuat agent-nya, lalu mengirim link ke tab Brain-nya: login-nya kamu yang
lakukan, di sana, bukan di chat. Model Nouride untuk agent itu adalah default install, atau model orchestrator kalau
install gak punya default.

Box kecil mungkin gak cukup. Diukur dengan satu sesi terbuka dan diam, sebelum mengerjakan apa pun, Claude Code makan
sekitar 330 MB dan Codex sekitar 190 MB, dan saat kerja lebih dari itu. Kalau perintah agent cuma kebagian di bawah
512 MiB, daftarnya bilang begitu dan gak menawarkan apa-apa; `nouride agents scan` bilang hal yang sama.

## Login

Satu akun adalah satu login ke sebuah CLI. **Models → Coding CLIs** menampilkan daftar CLI, masing-masing satu baris
yang bisa dibuka, satu per satu (0.8.50): saat tertutup, baris itu bilang versi CLI-nya atau bahwa dia belum dipasang,
apakah akun-akunnya sudah login, dan update yang sudah rilis; saat terbuka, isinya akun CLI itu, agent di tiap akun, dan
apakah mereka bisa menjawab. Link dari tab Brain sebuah agent atau dari Home langsung membuka CLI yang dimaksud.
**Ask Nouva about coding CLIs**, di atas daftar, menuliskan pertanyaan umum ke orchestrator-mu untuk kamu kirim: apa itu
coding CLI, dan untuk apa agent bekerja di dalamnya. Setiap akun di-login-kan di situ, sekali: **Add an account**, atau **Sign in** di akun yang
sudah ada, menjalankan login milik CLI itu sendiri di box, dan halamannya menampilkan apa yang dicetak. Setelah itu
agent tinggal dipasang ke akun itu, di tab **Brain**-nya atau waktu dibuat, dan menjawab pakai login tersebut. Agent di
akun yang sama berbagi limit akun itu, termasuk jendela lima jam-nya. Login dan menyimpan tab Brain sebuah agent itu
urusan admin.

Bisa atau gaknya sebuah agent menjawab ditanyakan ke CLI-nya, dan itu makan sedetik atau lebih per CLI. Daftarnya gak
menunggu itu: dia langsung tampil dengan jawaban terakhir tiap CLI, dan CLI yang jawabannya sudah lebih dari sepuluh
menit ditanya lagi di belakangnya. Agent yang CLI-nya sedang ditanya bilang **checking…** di sebelah namanya sampai
jawabannya masuk, tanpa reload; yang belum pernah ditanya menampilkan spinner sebagai ganti jawaban. Arahkan pointer
ke sebuah agent untuk membaca kapan terakhir dicek. Yang ditemukan disimpan melewati restart, jadi tampilan pertama
setelah update gak perlu menunggu. **Check again** menanyai semua CLI sekarang, dan tab **Brain** sebuah agent
menampilkan akun-akunnya sendiri dengan cara yang sama.

- **Claude Code** menjalankan `setup-token` miliknya sendiri. Buka link yang dicetak, login pakai langganan Claude kamu,
  lalu tempel balik kode yang ditunjukkan halaman itu. Nouride menyimpan token jangka panjang yang dicetaknya di secret
  store, gak pernah di halaman, dan memberikannya ke Claude Code tiap agent di akun itu waktu dinyalakan.
- **Codex** mencetak link dan kode sekali pakai: buka link-nya, login ke ChatGPT, ketik kodenya di halaman OpenAI, dan
  login-nya selesai sendiri. Login device-code harus dinyalakan dulu, di pengaturan keamanan akun ChatGPT kamu.
- **Antigravity** login dengan akun Google yang berlangganan Google AI Pro atau Ultra: dia mencetak link,
  dan kamu tempel balik kode yang ditampilkan halaman Google.
- **Grok Build** login dengan akun Grok yang berlangganan SuperGrok atau X Premium+: dia mencetak link dan kode untuk
  diketik di halaman xAI. Akunnya harus di **Privacy Mode** milik xAI: akun yang masih di *Legacy (no storage)* tetap
  bisa login, tapi menolak setiap pesan dengan "Switch to Privacy Mode to use Grok Build".

Login bisa saja beres tapi akunnya tetap menolak setiap pesan, seperti itu. Chat-nya lalu menyebut alasannya, dengan
kata-kata CLI-nya sendiri, dan model agent itu sendiri yang menjawab kalau dia punya. Tab **Brain** agent itu dan kartu
akunnya di halaman Models juga menyebutnya, sampai ada pesan yang berhasil.

Semua CLI selain Claude Code menyimpan login-nya dalam file, bukan mencetak token. File itu disimpan di folder milik
akun, di folder data Nouride yang gak bisa dibaca agent, lalu ditulis ke folder agent waktu CLI-nya dinyalakan. Sebuah
CLI sesekali memperbarui login-nya; setelah tiap gilirannya, yang diperbarui disalin balik ke akun, jadi agent
berikutnya yang menyala di akun itu dapat yang terbaru. Dua agent di satu akun yang bekerja di saat yang sama bisa
saling menimpa pembaruannya. Agent yang tertinggal dengan login lama, lalu ditolak karena dianggap belum login,
dinyalakan lagi dengan login terbaru milik akun itu dan pesannya dikirim ulang, satu kali (0.8.50); dulu dia diminta
login lagi. Agent yang dulu login sendiri (`nouride agents login <id>` di terminal masih bisa) tetap memakai login itu
sampai akunnya di-login-kan di halaman.

CLI yang kamu tambahkan sendiri login pakai kata-kata `login`-nya sendiri. Kalau login lewat browser-nya berakhir di
halaman di box yang gak bisa dibuka dari mesin kamu, tempel balik alamat halaman itu, dan Nouride membukanya di box.

### Kalau sebuah akun kena limit

Satu agent bisa punya lebih dari satu akun untuk menjawab (0.8.38). Di tab **Brain**-nya, **When its account reaches its
limit** berisi akun-akun lanjutannya, berurutan, dipilih dari akun yang sudah login di **Models → Coding CLIs**. Begitu
akun yang sedang dipakai kena limit pemakaian, Nouride menyalakan CLI-nya di akun berikutnya dan mengirim ulang pesan
itu, satu kali. Percakapannya berlanjut: sesi CLI disimpan di folder agent, dan yang berganti cuma login yang dipakai
saat menyala. Chat-nya mendapat satu baris yang menyebut akun mana yang kena limit, sampai kapan, dan akun mana yang
dipakai agent selanjutnya.

Agent di semua CLI bawaan sekarang bisa pindah (0.8.50); dulu cuma agent Claude Code. Limit diketahui dengan salah satu
dari dua cara:

- **Dari pesan yang ditolak.** Claude Code dan Codex menandai pesan yang ditolak karena limit akun sebagai limit.
- **Dari pemakaian akun, ditanyakan saat itu juga.** Kalau sebuah pesan ditolak dan gak ada yang menandai alasannya,
  atau penolakannya gak bilang sampai kapan, Nouride bertanya sekali ke pembuat akun seberapa banyak akun itu sudah
  terpakai. Limit yang sudah habis untuk model yang dipakai pesan itu dianggap alasannya, apa pun kata penolakannya.
  Begini cara Antigravity dan Grok Build pindah, dan Codex juga kalau penolakannya gak bilang apa-apa. Kalau
  pembuatnya bilang gak ada lagi yang tersisa di luar limit itu, akunnya dilewati sampai limit itu mulai lagi; kalau
  gak bilang, selama satu jam, karena sebuah paket bisa saja lanjut melewati limitnya dengan kredit.

Perpindahan di akun asli yang kena limit sudah pernah dilihat untuk Claude Code. Untuk yang lain, ini dijaga oleh tes
atas apa yang benar-benar dikatakan tiap CLI; Grok Build sudah menjawab di sebuah akun di sini, tapi belum pernah
terlihat kena limit.

- Limit sering cuma milik satu model, jadi dicatat per akun dan per model: akun yang kena limit untuk satu model masih
  menjawab di model lain. Kalau helper yang dimulai Claude Code sendiri, di model lain, kena limit model itu, agent-nya
  tetap di akunnya dan diberi tahu Claude Code bahwa helper itu berhenti.
- Akun yang kena limit dilewati sampai limitnya berakhir, kalau CLI menyebut kapan. Kalau tidak, akun itu bisa dicoba
  lagi setelah satu jam. Catatan ini bertahan setelah restart.
- Agent yang sudah pindah tetap di akun tujuannya, selama akun itu sendiri belum kena limit. Setelah Nouride restart,
  dia mulai lagi dari atas daftarnya, di akun pertama yang tidak kena limit.
- Tiap agent pindah menurut daftarnya sendiri. Agent-agent yang berbagi satu akun sama-sama tahu akun itu kena limit,
  dan masing-masing pindah ke akun berikutnya miliknya; gak ada yang diganti untuk semua agent sekaligus, dan login
  satu agent gak pernah jadi milik agent lain.
- Kalau semua akun di daftar kena limit, gak ada yang dikirim. Kalau tiap limit menyebut kapan berakhirnya, pesan itu
  ditahan sampai yang pertama berakhir, seperti di bawah. Kalau ada yang gak menyebut, model agent itu sendiri yang
  menjawab pesan tersebut dan menyebut akun mana saja yang habis, dan sampai kapan.

**Kalau agent sedang mengerjakan hal lain.** Kena limit gak memotong pekerjaan lain agent itu (0.8.72), baik
percakapannya yang lain maupun perintah yang ia tinggal di background:

- **Claude Code** langsung lanjut di akun berikutnya, di Claude Code kedua di samping yang pertama. Yang sedang
  dikerjakan di yang pertama jalan terus di sana sampai selesai, atau sampai ikut ditolak karena limit lalu pindah
  juga; setelah itu yang pertama ditutup. Percakapan yang meninggalkan perintah di background juga lanjut di akun
  berikutnya, dan diberi tahu begitu perintah itu selesai. Claude Code lalu melanjutkan sendiri dari hasil perintah itu:
  kalau di situ dia ditolak karena limit, dia juga lanjut di akun berikutnya.
- **CLI lainnya** membaca login dari folder agent, jadi masing-masing cuma bisa jalan di satu akun dalam satu waktu.
  Pesannya menunggu sampai pekerjaan lain agent itu selesai, dan chat-nya menyebut apa yang ditunggu. Agent lain yang
  bertanya ke agent ini sementara itu langsung diberi tahu.

**Sebelum kena limit.** Agent juga bisa pindah sebelum ada pesan yang ditolak. Di tab Brain-nya, di bawah daftar akun,
nyalakan **Move on before the limit** dan atur berapa bagian dari limit yang terpakai saat dia pindah, awalnya 90%.
Claude Code menyebut seberapa banyak limit sebuah akun sudah terpakai selama bekerja (limit lima jam dan limit
mingguan, masing-masing dengan kapan mulai lagi). Begitu yang paling penuh sudah mencapai angka agent itu, dia
menyelesaikan pesan yang sedang dijawab, dan pesan berikutnya mulai di akun selanjutnya, dengan satu baris di chat yang
bilang begitu. Gak ada yang terpotong atau terkirim dua kali. Fitur ini mati kecuali kamu nyalakan, dan hanya
ditawarkan kalau CLI-nya menyebut pemakaian akun.

- Akun itu dilewati, oleh agent-agent yang meminta fitur ini, sampai limit tersebut mulai lagi.
- Tiap agent memakai angkanya sendiri: yang gak meminta tetap di akun itu, dan yang angkanya lebih tinggi tetap di sana
  sampai angkanya sendiri tercapai.
- Kalau semua akun lain juga sudah dekat limit, atau sudah kena, agent tetap di tempatnya sampai limit itu sendiri.

### Berapa banyak pemakaian sebuah akun

**Models → Coding CLIs** menampilkan, di bawah tiap akun, berapa banyak paketnya sudah terpakai: tiap limit dengan
persentase yang terpakai, sebuah bar, dan kapan limit itu mulai lagi. Nouride menanyakannya ke pembuat akun paling
sering tiap lima menit, pertanyaan yang sama yang ditanyakan halaman pemakaian CLI-nya, dengan login akun itu sendiri,
dan di antara pembacaan itu memakai apa yang dikatakan CLI-nya selagi bekerja, kalau dia mengatakannya, dan menyebutnya
begitu. Kalau gak ada yang mengatakannya, akun itu bertuliskan **How much of its plan is used is not known**. Akun yang
login di halaman ini dibaca sekali, dengan login-nya sendiri, untuk semua agent di akun itu (0.8.50). Agent yang login
sendiri, lewat terminal, pemakaiannya ditampilkan di bawah namanya.

**Di chat** (0.8.65), sebuah ring di samping model di header chat dengan agent yang pakai coding CLI menampilkan satu
limit dari akun yang sedang dipakainya: yang paling pendek yang berlaku untuk model agent itu (yang lima jam kalau ada,
kalau gak ada yang mingguan), atau yang lebih panjang begitu yang itu habis. Limit yang cuma punya satu model, seperti
limit mingguan Fable di Claude, dihitung selama agent-nya jalan di model itu. Persentasenya ditulis di dalam ring, di HP
maupun di layar lebar. Ungu, kuning mulai 80%, dan merah kalau sudah penuh, dan di layar lebar jam mulainya lagi ditulis
di sampingnya ("until 21:00").
Tekan untuk melihat limit akun itu, masing-masing dengan bar-nya, dan, kalau agent-nya punya lebih dari satu akun,
akun yang dipakai berikutnya sesuai urutannya, masing-masing siap dengan persentasenya atau penuh sampai jam tertentu.
Akunnya diatur di tab **Brain**, yang ditautkan di situ. Agent yang pakai model gak punya ring, begitu juga member yang
gak boleh melihat akun. Ring-nya membaca yang dibaca halaman ini, jadi gak menanyakan ke pembuat akun lebih sering.

| CLI | Yang ditampilkan |
|---|---|
| Claude Code | Limit lima jam dan mingguan, dan limit mingguan milik sebuah model kalau ada |
| Codex | Limit pendek dan mingguan, dan apakah masih ada kredit di luar limit itu |
| Grok Build | Kredit paket yang terpakai di periode ini, dibaca dari Grok Build selagi ada agent di akun itu yang berjalan |
| Antigravity | Limit tiap kelompok model, mingguan dan lima jam kalau kelompok itu punya, seperti yang dicetak perintah pemakaian Antigravity sendiri; gak ada model yang dipanggil untuk itu (0.8.50) |

Akun yang login sekali untuk agent-agentnya dilewati sampai sebuah limit mulai lagi, sebelum ada pesan yang dikirim ke
sana lalu ditolak, kalau pembuatnya bilang limit itu sudah habis dan gak ada kredit lagi di luarnya (kredit Codex, extra
usage Claude). Limit milik sebuah model melewatinya hanya untuk model itu. Antigravity gak bilang apakah masih ada AI
credits Google di luar sebuah limit, jadi akunnya baru dilewati setelah ada pesan yang ditolak di sana, satu jam setiap
kalinya. Kalau pembuatnya bilang masih ada kredit, atau
gak bilang apa-apa soal itu, akunnya gak dilewati: dulu dia menjawab, dan sekarang tetap menjawab. Pembacaan berikutnya
yang menunjukkan ada ruang lagi (kredit dibeli, extra usage dinyalakan, limit yang mulai lagi lebih awal) membuatnya
langsung bisa menjawab lagi.

Pesan yang ditolak karena limit akun yang menyebut kapan berakhirnya, saat agent gak punya akun lain untuk lanjut,
ditahan: chat diberi tahu bahwa agent akan lanjut sendiri begitu limit itu berakhir, dan saat itu dia memang lanjut,
seolah kamu bilang "continue". Ini berlaku entah CLI-nya sudah mulai menjawab atau belum. Ini tetap tersimpan meski
Nouride restart. Pesan itu gak ditahan kalau kamu sudah mengatakan sesuatu di chat itu sejak saat itu (orang lain di
sebuah room, atau job terjadwal, gak dihitung), atau kalau limitnya baru berakhir lebih dari delapan hari lagi; di situ,
bilang "continue" sendiri. CLI yang belum login gak ditahan: itu langsung disebut, dengan kartunya untuk login.

**Models → Coding CLIs** juga menyebut, di bawah tiap akun, limit yang sedang mengenainya atau yang sudah dekat, dan di
samping agent yang pindah dari akun itu, di mana agent tersebut sekarang. `/status` di chat menyebut akun yang sedang
dipakai agent. Di pack-nya, ini satu field yang sama, berupa daftar, dengan angkanya di sampingnya:

```toml
[external]
cli = "claude-code"
profile = ["work", "second"]
move_at = 90                        # opsional: pindah begitu 90% dari sebuah limit terpakai
```

CLI yang kamu tambahkan sendiri gak bilang apa-apa soal limit, jadi daftarnya gak ditawarkan untuk CLI itu.

Akun mana yang masuk daftar, kamu yang memutuskan. Satu langganan itu milik satu orang, dan ketentuan pembuatnya yang
mengatur boleh dipakai untuk apa: berpindah-pindah di antara akun beberapa orang untuk melewati limit mereka bisa
melanggar ketentuan itu.

## Cara jalannya

Satu proses CLI per agent, dinyalakan di giliran pertamanya dan dimatikan setelah lima menit diam; pesan berikutnya
menyalakannya lagi. Untuk sementara bisa ada dua, kalau agent di Claude Code
[pindah ke akun berikutnya](#kalau-sebuah-akun-kena-limit) saat masih ada yang dikerjakan di akun yang ditinggalkan. CLI
yang masih menjalankan perintah yang ia tinggal di background tidak dimatikan, dan update atau restart menunggu perintah itu
seperti menunggu job background. Tiap percakapan punya sesi CLI-nya sendiri, dibuka lagi setelah restart kalau CLI-nya bisa.
Kalau tiap agent [punya user sendiri](/id/docs/architecture/overview/#tiap-agent-punya-user-sendiri), CLI jalan sebagai user
itu, dengan folder agent sebagai HOME-nya.

Sebuah giliran jalan terus selama CLI-nya masih mengambil langkah, sama seperti
[agent mana pun](/id/docs/manual/chatting/#berapa-lama-sebuah-balasan-boleh-berjalan): berjam-jam, kalau kerjanya memang
berjam-jam. Yang menghentikannya satu jam diam, atau kamu, saat itu juga, lewat `/stop` atau Stop.

Kalau dihentikan karena diam, atau karena CLI-nya sendiri berhenti di tengah giliran, ia lanjut sendiri, sekali
(0.8.73): chat diberi tahu, yang sudah ditulisnya dikirim, dan CLI-nya, dinyalakan lagi kalau perlu, diberi tahu apa
yang terjadi dan tadi sampai mana. Kedua kalinya, barisnya bilang cara melanjutkan, dengan **Continue** di bawahnya.

Sesi yang mulai baru di percakapan yang sudah punya giliran diberi tahu apa yang sudah dibicarakan (0.8.55): sesinya
tidak bisa dibuka lagi, persona agent berubah, agent pindah ke CLI lain atau dari model ke CLI. Pesan pertamanya diawali
giliran-giliran terbaru, pesan yang masuk dan jawaban agent, sekitar sepuluh, disebut sebagai obrolan sebelumnya, bukan
pesan untuk dijawab; yang tidak muat dihitung, dan agent bisa mencarinya dengan `memory`. Tidak ada model yang
ditanya untuk memilihnya. Percakapan yang dimulai ulang dengan `/new` tetap mulai kosong, seperti sebelumnya.

Mulai 0.8.70 sesi itu juga diberi tahu di mana hasil kerjanya: folder tempat ia bekerja, dan langkah-langkahnya di
percakapan itu yang menulis file, seperti tercatat di catatan giliran (dua puluh yang terbaru), supaya ia melihat dulu
apa yang sudah ada sebelum mengulang langkah. Update Nouride yang hanya mengubah baris milik Nouride sendiri di file
instruksi juga gak memulai sesi baru: sesinya dipertahankan, dan pesan berikutnya memberi tahu bahwa barisnya berubah
dan di mana membacanya. Perubahan pada file persona agent tetap membuka sesi baru, begitu juga `nouride agent reload`.

Restart yang memutus CLI di tengah perintah juga diberi tahu ke sesinya (0.8.70). CLI menutup perintah itu dengan
kata-katanya sendiri, dan kata-kata Claude Code terbaca seperti penolakan dari orang, jadi pesan berikutnya di sesi itu
diawali catatan dari Nouride: daemon restart, langkah mana yang terputus, dan gak ada yang menolaknya.

Yang dibilang CLI sendiri di antara giliran sampai ke chat. Claude Code lanjut tanpa pesan saat perintah yang ia
tinggal di background selesai: ia baca hasilnya dan bilang apa jadinya. Itu datang sebagai pesan agent sendiri,
seperti hasil job background. Selama perintah itu jalan, chat menampilkannya di atas kotak ketik, dengan nama CLI-nya,
"left running", dan barisnya (0.8.64; lihat [yang sedang dijalankan agent](/id/docs/manual/chatting/#yang-sedang-dijalankan-agent-dilihat-dari-chat-nya)). Begitu juga helper yang dinyalakan Claude Code di background (0.8.39): giliran agent di
chat selesai begitu ia selesai dengan bagiannya, chat bebas selama helper kerja, dan hasilnya datang sebagai pesan
agent sendiri. Selama helper itu kerja, chat juga menampilkannya, sebagai "Claude Code's helper" dengan untuk apa ia dinyalakan, dan restart yang diminta menunggunya (0.8.71). Giliran sebuah misi tetap menunggu helper seperti itu. Kalau kamu nulis duluan, pesan itu datang sebelum jawaban buat pesanmu. Kalau Nouride
dihentikan langsung atau crash waktu perintah itu masih jalan, agent bilang begitu setelah restart.

Tab **Brain** agent eksternal berisi CLI-nya, akun yang dipakai (**In use**; akun lain dipilih
lewat **Use for …**), dan yang ditulis ke `[external]` di `config.toml` agent:

- **Model**: sesuai nama dari CLI-nya; setelah satu sesi terbuka, kolomnya menampilkan model yang ditawarkan CLI itu.
  Kosong berarti default CLI.
- **Lighter model** dan **Stronger model** (0.8.52): dua model lain dari CLI yang sama, untuk kerjaan di sebuah
  [tingkat](/id/docs/reference/config/#tiga-tingkat-model). Agent lain yang bertanya ke agent ini lewat `ask_agent`
  dengan `tier = "small"` atau `"high"` dijawab di model itu, dan kalau CLI itu satu-satunya model agent, begitu juga
  helper yang dimulainya lewat `delegate` di tingkat itu. [Misi](/id/docs/manual/missions/#model-yang-ia-pakai) agent
  ini bekerja di **Stronger model** (0.8.62), di sesi miliknya sendiri. Kalau kosong, tingkat itu jalan di **Model**,
  seperti semuanya dulu. Kalau CLI itu satu-satunya modelnya, begitu salah satunya diisi agent diberi tahu ketiga tingkatnya di file
  instruksinya, dengan kata-kata yang sama seperti yang dibaca agent di model; percakapan yang sedang jalan tetap di
  sesinya dan membacanya saat sesi berikutnya dibuka.
- **Effort**, di bawah masing-masing dari ketiganya (0.8.65): seberapa lama model itu berpikir, dipilih dari level
  yang ditawarkan CLI untuk model yang sedang dipakainya. Di bawah **Model** itu effort agent yang satu
  (`[llm] effort`), dan chip pertamanya, **Default**, mengikuti yang dipasang untuk semua agent. Di bawah model yang
  lebih ringan dan yang lebih kuat itu milik tingkat itu sendiri (`[llm] small_effort`, `high_effort`), dan chip
  pertamanya, **Same as Effort**, mengikuti milik agent. Level yang gak ditawarkan CLI-nya tampil redup, dan
  menyimpannya untuk sebuah tingkat ditolak dengan menyebut level yang ditawarkan.
- **Apa yang boleh dilakukan tanpa nanya**: salah satu dari tiga preset, masing-masing adalah mode CLI itu sendiri:

| Preset | `permissions` | Mode Claude Code | Mode Codex | Mode Antigravity |
|---|---|---|---|---|
| Free in its folder | `folder` | `bypassPermissions` | `agent-full-access` | `auto` |
| Ask when risky | `risky` | `acceptEdits` | `workspace-write` | `accept-edits` |
| Ask for everything | `all` | `default` | `read-only` | `default` |

Grok Build belum punya mode yang diatur Nouride: dia mulai di mode-nya sendiri. Di *Free in its
folder*, apa pun yang masih ditanyakan CLI sebelum bertindak langsung diizinkan Nouride tanpa nanya kamu (mode `auto`
Antigravity masih nanya sebelum hal yang gak bisa dibatalkan); di dua preset lainnya, pertanyaan itu lewat approval
Nouride.

*Free in its folder* gak nanya apa-apa, termasuk sebelum push, POST, atau `ssh`. Kalau tiap agent punya user sendiri,
yaitu service Linux dengan helper `nouride-run`, sistem operasi menjaga CLI dari semua yang bukan milik agent-nya, dan
itulah arti "its folder". Di Docker, di macOS, atau tanpa helper, CLI jalan sebagai user daemon, yang bisa membaca
database dan secret store: di sana gak ada yang menahannya di satu folder. Kalau dipilih di sana, *Free in its folder*
tetap bebas sejak 0.8.50 (sebelumnya dia nanya seperti *Ask when risky*, apa pun yang dipilih), dan tab Brain bilang
apa artinya di server seperti itu: dia bisa melakukan apa pun yang Nouride bisa. Kalau apa yang dia kirim keluar itu
penting, atau kalau orang yang gak kamu kenal bisa menjangkau agent itu, pilih *Ask when risky*. Pack yang gak menyebut
preset dapat *Free in its folder* kalau tiap agent punya user sendiri, dan *Ask when risky* di tempat lain. Preset atau
model yang diubah berlaku di percakapan yang sedang jalan mulai pesan berikutnya.

Di bawahnya, terlipat, ada model Nouride sendiri untuk agent itu, beserta fallback-nya: model yang menjawab pesan yang
gak bisa dijawab CLI, dan yang menjalankan review sebuah misi serta helper yang dimulai agent itu. Kerja sampingan
Nouride untuk agent itu gak jalan di sana: proses memori malam, belajar skill, membaca gambar, balasan cepat untuk
pesan yang dikirim saat dia bekerja, `/btw`, dan nama percakapan jalan di model default install beserta model ringan
dan kuatnya, yang diatur di **Models**, dan lewat CLI-nya kalau install gak menyebut satu pun. Sebelum 0.8.70
semuanya jalan di model terlipat ini, yang bisa saja masih model yang menjawab agent itu sebelum dia pindah ke coding
CLI: kalau provider-nya sudah gak melayani model itu, semuanya gagal, dan halaman ini gak bilang apa-apa.

Kalau salah satu kerja sampingan itu gak bisa dijawab karena sebab yang gak akan hilang sendiri (kredensial ditolak,
model yang sudah gak dilayani provider-nya, kredit habis), bagian atas tab **Brain** agent itu bilang begitu
(0.8.70), juga untuk agent di model: sekali per kerja, dengan berapa kali dalam 24 jam terakhir, kapan terakhir, dan
di model mana, berapa pun pesan yang kena, dan `nouride doctor` menampilkan hal yang sama beserta kata-kata dari
provider-nya. Catatan itu hilang begitu kerjanya dijawab lagi, paling lambat 24 jam setelah gagal terakhir. Timeout
atau provider yang sedang sibuk gak dicatat. Proses memori malam tetap dibilang di tempat lamanya: di **Memory**,
**Settings**, dan oleh `nouride doctor`.

```toml
[external]
cli = "claude-code"
profile = "work"
permissions = "risky"
model = "sonnet"
small_model = "haiku"               # opsional: untuk kerjaan di tingkat small
high_model = "opus"                 # opsional: untuk kerjaan di tingkat high
```

### Persona, login, dan skill-nya

Siapa dia diambil dari file persona-nya, di tab Files seperti agent lain: `IDENTITY.md`, `SOUL.md`, `AGENTS.md`,
`MEMORY.md` di pack-nya. Tiap sesi dibuka, Nouride menuliskannya ke file instruksi CLI itu, di antara penanda yang
Nouride jaga: `workspace/private/<id>/CLAUDE.md` untuk Claude Code, dan untuk Codex `AGENTS.md` di folder profilnya
(di bawah), yang dibaca Codex di folder mana pun ia bekerja, termasuk mission di repository kamu (mulai 0.8.4;
sebelumnya mission di sana berjalan tanpa persona agent-nya). Baris kamu sendiri di file itu, di atas atau di bawah
penanda, tetap utuh; `AGENTS.md` yang di sana milik CLI, bukan milik pack.

CLI bisa punya memori sendiri, karena prompt bawaan Claude Code menyuruhnya begitu. Nouride dan agent lain gak membacanya, jadi
blok itu memberi tahu CLI bahwa yang perlu bertahan disimpan di `MEMORY.md` lewat `memory_write`, dan yang ia pelajari
tentang seseorang di fakta orang itu (mulai 0.8.10). Pesan pertama tiap giliran juga memberi tahu jam sekarang di
`[daemon] timezone`, dan (sekali per percakapan, termasuk percakapan job terjadwal, lalu lagi kalau berubah) cara
menulis di tempat kata-katanya dikirim: di Telegram, tanpa tabel.

Login dan pengaturan tiap akun adalah satu folder profil, `workspace/private/<id>/.cli/<cli>/<profile>`
(`.cli/codex/default`), yang ditunjuk ke CLI lewat `CLAUDE_CONFIG_DIR`, `CODEX_HOME` atau `GROK_HOME`. Akun Claude
Code yang login di halaman Models disimpan sebagai token di secret store. Antigravity gak punya folder seperti itu:
dia menyimpan miliknya di bawah folder home-nya, `.gemini`.

Skill-nya (yang menyala di tab Skills) disalin ke tempat CLI membaca skill-nya sendiri, di folder mana pun dia kerja,
termasuk repo sebuah misi: saat sebuah skill dinyalakan atau dimatikan, dan sebelum tiap pesan. Tempatnya folder
`skills` di profil untuk Claude Code, Codex dan Grok Build, dan `.gemini/config/skills` di folder agent itu sendiri
untuk Antigravity. Skill yang kamu taruh sendiri di folder itu tetap utuh, dan skill yang butuh tool Nouride yang gak
bisa dipanggil CLI-nya gak ikut disalin.

Antigravity membaca skill dari folder home-nya, jadi skill sampai ke dia kalau home itu folder agent-nya sendiri: di
instalasi yang tiap agent-nya jalan sebagai user sendiri, dan di mana pun begitu Antigravity login sebagai akun di
halaman Models. Kalau login dari tab agent-nya sendiri di instalasi yang agent-nya berbagi satu user (Docker, Mac),
home-nya dipakai bersama semua agent, di Mac itu home kamu sendiri, dan Nouride gak menaruh skill agent mana pun di
sana. CLI yang kamu tambahkan sendiri dapat skill kalau barisnya menyebut folder tempat ia membaca skill-nya sendiri
(`skills_dir`, [di bawah](#cli-tambahan)), dengan aturan yang sama: di folder profilnya, atau di folder home-nya kalau
home itu folder agent-nya sendiri. Baris yang gak menyebut folder gak dapat skill. Kalau skill gak sampai ke sebuah
agent, tab Skills-nya bilang begitu.

CLI membaca daftar skill-nya saat sebuah percakapan dimulai dan memakai daftar itu terus, jadi perubahan baru berlaku di
percakapan yang baru mulai: di chat yang sedang jalan, kirim `/new` atau `/reset`. Keduanya juga memulai ulang sisi CLI
(sesi baru, tanpa sisa percakapan sebelumnya), sama seperti rollover dan hapus percakapan dari dashboard.

### Tool Nouride yang dipinjamkan

Selama satu giliran jalan, dan hanya saat itu, CLI dipinjami tool Nouride lewat MCP: `ask_agent`, `agent_search`, `delegate`,
`memory`, `memory_analyze`, `memory_write`, `person`, `notes`,
`schedule`, `mission`, `work`, `send`, `ask_choice`, `folder`, `agent_configure`, `persona`, `skill_root`, `agent_create`, tool skill
(`skill_write`, `skill_search`, `skill_install`), `secret_save`, dan
`attachment_read`, juga server MCP milik agent itu dari library, dengan kredensial yang tetap di Nouride. Yang
dipinjamkan cuma yang diizinkan saklar tool agent-nya, plus satu lagi: `secret_save`, yang dipegang agent di coding CLI
apa pun isi saklarnya (0.8.63), karena kredensial yang dikirim di chat baru sampai ke shell-nya sendiri setelah
disimpan. Tiap panggilan lewat gate, approval level, dan audit yang sama seperti panggilan model. Panggilan yang
datang di antara giliran ditolak. Claude Code, Codex, dan Antigravity dipinjami tool ini (Antigravity
sejak 0.8.50: ia menerimanya tanpa menyebutkannya saat mulai, dan sebelumnya agent di sana tidak punya satu pun);
Grok Build kalau saat mulai dia bilang bisa menerimanya. Coding app yang bertanya dulu sebelum
memanggil tool (mode-nya di **Ask when risky**) dijawab oleh Nouride untuk tool-tool ini (0.8.50), karena tiap
panggilan diputuskan gate Nouride sendiri saat sampai; kalau ditanyakan ke kamu juga, satu panggilan ditanya dua kali.
Di **Ask for everything** pertanyaan itu tetap milikmu. Connector claude.ai milik Claude Code,
yaitu tool Gmail, Drive, dan Docs yang ikut terbawa login claude.ai, dimatikan: tool itu menjangkau keluar gate.

Sejak 0.8.61 tool shell, file, dan web milik Nouride dipinjamkan dengan cara yang sama, di samping tool yang sudah
dimiliki CLI: `exec`, `session`, `read`, `write`, `edit`, `glob`, `grep`, `web_fetch`, dan `web_search`,
masing-masing kalau tab Tools agent-nya (atau `[tools] enabled`) menyalakannya. Sebelumnya tool itu ditahan karena CLI
punya sendiri, dan agent yang dipindah dari model ke coding CLI kehilangan hal yang cuma bisa dilakukan tool Nouride.
Tool milik CLI tetap dipakai untuk kerja sehari-hari, dan agent-nya diberi tahu begitu. Tool Nouride untuk sisanya:

- `exec` menjalankan perintah yang butuh secret [yang disimpan untuk perintah itu](#secret-di-coding-cli) atau yang
  dikirim di chat, dan memulai job atau service yang hidup lebih lama dari gilirannya lalu memberi tahu agent saat
  selesai.
- `session` memegang program yang bertanya balik.
- `web_search` bertanya ke layanan pencarian yang dipasang di instalasi ini.

Coding CLI memberi satu panggilan ke tool pinjaman kira-kira satu menit. Jadi perintah yang dijalankan dengan `exec`
Nouride ditunggu paling lama 45 detik: yang diberi waktu lebih lama, karena panggilannya meminta begitu atau karena
jenis perintahnya (push), dimulai sebagai job dan selesainya membangunkan agent. `session` yang menunggu kembali di
detik ke-45 dan bilang programnya masih jalan. Waktu menunggu jawabanmu atas sebuah pertanyaan ikut dihitung: seluruh
panggilan menjawab dalam 55 detik, jadi setelah jawaban yang lama, perintahnya ditunggu selama sisa waktunya, atau
dimulai sebagai job. Tiap skema tool yang dipinjamkan ikut dibaca CLI saat percakapan dimulai: sembilan tool itu
bersama-sama kira-kira 12.000 karakter. Matikan di tab Tools yang gak dibutuhkan agent-nya.

Session tiap percakapan menjangkau tool ini dengan kunci miliknya sendiri, yang tetap sama saat Nouride restart.
Coding app yang melanjutkan percakapan setelah restart tetap punya tool-nya dengan nama yang sama seperti sebelumnya
(Antigravity menamai tool dengan kunci itu: sebelum 0.8.56 percakapan seperti itu memanggil nama lama, diberi tahu
tool-nya tidak ada, lalu bilang tool Nouride hilang sampai percakapannya dimulai ulang dengan `/new`).

Yang bisa dilakukan CLI lewat tool itu, yang tidak bisa ia lakukan sendiri:

- **Skill yang ia buat** masuk ke pool skill rumah seperti skill agent lain: dicek seperti draft, menyala untuk dirinya
  sendiri, muncul di tab Skills supaya agent lain bisa menyalakannya, dan disalin ke folder skill CLI-nya. Skill yang ia
  tulis langsung ke folder itu tetap miliknya sendiri, tidak ada di pool agent lain.
- **File yang dikirim sebelumnya di percakapan** (sebelum `/new`, atau ke agent lain di ruang yang sama) dikembalikan
  `attachment_read` sebagai path di foldernya sendiri, yang bisa dibuka tool file-nya, gambar pun tampil sebagai gambar.
- **Kredensial yang dikirim di chat** tidak pernah sampai ke shell CLI: prosesnya memakai environment saat ia dimulai,
  jadi handle-nya kosong di sana, dan ia diberi tahu soal itu. Kalau `exec` Nouride menyala, handle itu adalah
  kredensialnya di perintah yang dijalankan dengan tool tersebut, di giliran yang sama (0.8.61). Kalau diminta
  menyimpannya, ia memakai `secret_save`,
  dan CLI dimulai ulang dengan kredensial itu di giliran agent berikutnya, setelah tidak ada pekerjaan lain dari agent
  itu yang berjalan, jadi tidak ada percakapan lain yang terpotong. Ia memegang `secret_save` apa pun yang disebut tab
  Tools-nya (atau `[tools] enabled`) (0.8.63). Sebelumnya, agent yang saklarnya gak menyebut kedua tool itu disuruh
  minta baris `/secret set <nama> <nilai>` ke kamu, jadi password yang sudah kamu tempel harus dikirim dua kali.
  Percakapannya berlanjut dari tempat CLI menyimpannya. Giliran yang datang saat giliran lain masih berjalan (misi
  yang dimulai agent di giliran yang menyimpan
  key itu) menunggu giliran tersebut selesai, paling lama dua menit, supaya ia mulai dengan key-nya; lewat dari itu, atau
  kalau ada perintah yang ditinggal berjalan oleh CLI, ia diberi tahu variabel mana yang belum ada di shell-nya, alih-alih
  meminta key itu lagi ke orangnya.
- **Di grup**, ia diberi tahu setiap agent di sana beserta teks persis untuk men-tag-nya (di Discord, id bot-nya), apa
  tugas masing-masing, dan berapa kali tugas boleh dioper: tag menyerahkan pekerjaan di tempat semua orang melihatnya.
  Di DM ia diberi tahu bahwa `ask_agent` menjangkau mereka dan tag tidak, dan yang disebut paling banyak dua belas agent,
  termasuk yang [di-pin orang itu](/id/docs/manual/office/#pin-agent-dan-atur-urutannya): kalau agent-nya lebih banyak
  dari itu, satu baris bilang berapa yang disebut dan bahwa `agent_search` mencari sisanya. Disampaikan sekali per
  percakapan, dan lagi kalau agent di ruang itu berubah atau sebuah pin mengubah siapa yang disebut.

Helper yang dimulai lewat `delegate` jalan di model milik agent itu sendiri, atau, untuk agent yang
[hanya memakai langganan](#hanya-dengan-langganan), lewat coding CLI-nya (0.8.50), di model CLI yang lebih ringan atau
lebih kuat kalau helper itu dimulai di tingkat tersebut dan tab Brain menyebutnya (0.8.52). Dari `work`, aksi `status` cuma milik agent di model Nouride: ia melaporkan sesi model itu, yang bukan milik CLI, jadi panggilan yang dipinjamkan ditolak dengan alasan itu. `nouride`, command line milik Nouride
sendiri, dipinjamkan seperti tool lain: ke agent yang menyalakannya di tab Tools-nya (0.8.54). Sejak 0.8.50
dia cuma dipinjamkan ke orchestrator, dan dinyalakan untuk agent lain di coding CLI gak berefek apa-apa. Restart atau
update Nouride yang diminta agent seperti itu menunggu gilirannya selesai, seperti agent lain; kalau diminta langsung
saat itu juga, ditolak, karena itu akan mematikan CLI-nya sendiri di tengah giliran. Memasang program untuk semua agent
tetap urusan orchestrator, sama seperti di antara agent yang memakai model Nouride.

### Secret di coding CLI

Secret yang disimpan pack agent untuk semua perintah (`["*"]`) ada di shell CLI sendiri, sebagai environment
variable, sejak CLI dimulai. Begitu juga secret yang disimpan untuk program yang dipakai menjalankan CLI itu sendiri.
Secret yang disimpan [untuk beberapa perintah saja](/id/docs/manual/approvals/#secret-yang-boleh-dipakai-agent-tapi-gak-pernah-dibacanya)
(`["curl", "wrangler"]`) tidak: shell CLI bukan salah satu perintah itu, dan `$CLOUDFLARE_API_KEY` kosong di sana.
`exec` Nouride yang memberikannya ke perintah yang cocok, sama seperti untuk agent di model: ditanya dulu di level yang
bertanya, nilainya gak pernah diperlihatkan, output-nya di-mask.

Sejak 0.8.61 agent diberi tahu mana yang mana di awal percakapan, dan lagi saat secret-nya berubah: variabel yang ada
di shell-nya sendiri, dan yang cuma diberikan `exec` Nouride, masing-masing dengan perintahnya. Sebelumnya ia ketemu
variabel kosong, mencoba jalan lain ke layanan yang sama, lalu meminta key yang sebenarnya sudah disimpan.

Kalau `exec` mati untuk agent seperti itu, gak ada yang memberikan secret tersebut. Nouride bilang di tiga tempat:
saat mulai (jadi juga di `nouride doctor` dan di **Setup notes** pada Home dashboard), sebagai catatan di baris secret
itu di halaman **Secrets**, dan di `nouride secret list`. Agent-nya bilang apa yang menghalangi, bukan meminta key itu
lagi. Nyalakan `exec` di tab Tools-nya, atau simpan secret itu untuk semua perintah.

Yang dikatakan CLI di-mask dari semua secret yang disimpan sebelum Nouride menyimpannya (0.8.61): langkahnya,
rencananya, dan jawabannya, di catatan giliran, event stream, dan percakapan. Perintah di shell CLI sendiri yang
mencetak secret tetap bisa dibaca CLI itu, dan tinggal di session milik CLI.

## Yang diputuskan Nouride, dan yang diputuskan CLI

Tool milik CLI sendiri (file, shell, web) urusan CLI. Approval level agent, daftar tetap, dan `[tools]`-nya gak
menyentuh tool itu; yang menyentuh adalah preset, sebagai mode CLI itu sendiri. Tool shell, file, dan web milik
Nouride, yang dipinjamkan di sampingnya, dipegang ketiganya seperti untuk agent di model: pola di `[tools] blocked`
menghentikan perintah yang dijalankan dengan `exec` Nouride, dan gak pernah perintah yang dijalankan CLI di shell-nya
sendiri. Yang ditanyakan CLI di bawah preset-nya
datang ke kamu sebagai approval Nouride, di chat atau di dashboard, dan di dalam misi di-park seperti approval lain.
Approval level gak pernah menjawabnya atas nama kamu. **Always** cuma ditawarkan kalau CLI-nya punya pilihan always
sendiri, dan aturan itu disimpan oleh CLI, bukan oleh Nouride.

Satu hal yang dikerjakan CLI dengan tool-nya sendiri ikut dihitung oleh gate Nouride (0.8.63): halaman yang ia fetch,
atau web search yang ia jalankan, dengan tool web miliknya sendiri adalah konten dari luar untuk giliran itu, sama
seperti halaman yang dibaca dengan `web_fetch` Nouride. Nouride gak membaca halamannya. Yang ia lihat adalah langkah
yang dilaporkan CLI: langkah yang disebut CLI sebagai fetch, `WebFetch` dan `WebSearch` milik Claude Code lewat
namanya, web search milik Codex sendiri, atau `search_web` milik Antigravity. Dari langkah itu sampai giliran selesai, perintah yang dijalankan dengan `exec` Nouride dan memakai kredensial
yang dikirim di chat akan bertanya dulu ([secret guard](/id/docs/manual/approvals/#secret-guard)), dan `memory_write`,
atau perubahan pada record atau catatan seseorang, menunggu jawaban orang. Sebelumnya, perintah seperti itu cuma
ditahan oleh approval level. Yang gak dihitung: halaman yang diambil CLI lewat shell-nya sendiri (`curl`), sama
seperti agent di model, dan fetch oleh helper yang dimulai CLI sendiri kalau CLI-nya bilang langkah itu milik siapa
(Claude Code begitu).

`/model <nama>` di chat memindahkan CLI ke model itu untuk chat tersebut; model milik agent, untuk semua chat, diatur di
tab Brain. Nama itu dicek ke daftar model yang ditawarkan CLI (0.8.38), dan balasannya menyebut nama itu maksudnya apa:
`fable` adalah Fable yang mana pun yang dimiliki versi yang ter-install. Nama yang gak dimiliki CLI ditolak beserta
daftar yang dia punya, bukan baru ketahuan saat pesan berikutnya gagal. `/model` saja menyebut model sekarang dan
pilihannya, dan `/model default` kembali ke model milik agent. Selama CLI belum menyebut daftarnya (sebelum sesi
pertamanya, atau setelah update), nama diterima apa adanya dan balasannya bilang belum dicek. Pemilih model di dashboard
dan model sebuah misi menanyai CLI-nya dulu, yang membuka sesi tanpa memanggil model, jadi keduanya menampilkan daftar
yang ditawarkan.

`/effort high` mengatur seberapa lama CLI berpikir di chat itu, mulai pesan berikutnya, di atas effort milik agent;
sesinya diubah selagi berjalan, jadi CLI tetap memegang percakapannya. Hanya level yang ditawarkan CLI untuk model yang
sedang dipakai yang diterima, dengan nama apa pun yang dipakai CLI itu: Codex menawarkan `ultra` untuk salah satu
modelnya, dan `/effort ultra` memasangnya. `/effort` saja menyebut level sekarang dan pilihannya. `/effort default` kembali ke
effort milik agent, atau ke bawaan CLI kalau agent tidak mengaturnya. Effort milik agent diatur di tab CLI-nya, untuk
semua chat, atau dari chat dengan `/effort <level> lock` oleh admin.

`/status` menyebut CLI mana yang menjawab dan model-nya, dan bahwa konteks percakapannya disimpan CLI itu sendiri,
dengan ukuran seperti yang terakhir dilaporkan CLI. Token-nya adalah yang dilaporkan CLI di akhir tiap prompt, termasuk
cache. Token itu dicatat sebagai pemakaian CLI itu sendiri, di luar `max_daily_cost_usd` dan `max_daily_tokens`: CLI
jalan pakai langganannya sendiri.

## Kalau dia gak bisa menjawab

Kalau CLI-nya gak bisa menjawab sebuah pesan (belum login, belum ter-install, atau gagal), model agent itu sendiri yang
menjawab pesan tersebut, diawali satu baris yang bilang begitu, dan CLI menjawab lagi pesan berikutnya begitu bisa. Pesan
yang sudah mulai dikerjakan CLI, dengan sepatah kata atau satu langkah, gak diberikan ke model itu, karena kerjanya akan
dilakukan dua kali (0.8.73), begitu juga yang kamu hentikan. Baris itu membedakan CLI yang gak menyala dari
CLI yang menyala lalu menolak pesannya (limit akun, misalnya), dan kalau chat itu sedang di model yang dipilih lewat
`/model`, baris itu bilang begitu dan cara kembalinya.

Status-nya bilang kenapa: CLI belum ter-install (beserta cara install-nya), belum login, atau gagal start. CLI sering
update, dan versi baru bisa mengubah hal yang dipakai Nouride: pertama kali sebuah versi start, bagaimanapun cara
install-nya, Nouride mengecek handshake-nya (steering, mode preset-nya; sejak 0.8.24, menggantikan pertanyaan satu baris
yang memakai satu prompt). Versi yang gak lolos menghentikan agent-nya, dengan pesan bahwa versi itu gak lolos pengecekan
Nouride dan versi mana untuk kembali, sampai kamu kembali atau update Nouride. Agent lain tetap jalan.

Agent eksternal bisa jadi orchestrator (0.8.50), di CLI mana pun. Tombol **Make orchestrator** di halamannya yang
melakukannya.
Orchestrator adalah agent yang dijangkau siapa pun di room, dan level approval serta fixed list Nouride gak membaca
perintah milik CLI-nya sendiri. Jadi apa yang ditanyakan CLI-nya cuma admin yang bisa menjawab, di chat
satu-lawan-satu sekalipun. Tiap admin dapat pertanyaannya di chat mereka sendiri. Seberapa banyak ia bertanya adalah
setelannya sendiri di tab **Brain**, **Free in its folder** secara default seperti agent lain di coding CLI: di setelan
itu ia gak bertanya apa-apa, jadi pilih **Ask when risky** untuk orchestrator yang bisa dijangkau orang yang gak kamu
kenal. CLI yang gak bisa Nouride atur untuk bertanya (Grok Build, CLI tambahanmu yang gak menyebut mode) bertanya
sesuai setelannya sendiri; dashboard bilang begitu di tempat dia dipilih, dan apa yang dia tanyakan dijawab admin,
seperti di atas.

## Hanya dengan langganan

Nouride bisa jalan tanpa provider model sama sekali (0.8.50): semua agent di coding CLI, login dengan langganan yang
sudah kamu bayar, tanpa API key. [Setup pertama](/id/docs/start/first-run/) menawarkannya di bawah form key, lewat kartu
**Use a subscription you already have**, dan `nouride setup --cli <id>` melakukan hal yang sama dari terminal. Agent
pertama dibuat di CLI yang kamu pilih, dan dialah orchestrator-nya.

Yang bisa dilakukan agent kamu tetap sama, begitu juga yang dikerjakan Nouride di sekitarnya: tanpa provider, modelnya
adalah model yang dijalankan coding CLI agent itu, yang kamu pilih untuknya.

- **Proses memori malam, belajar skill, dan review mingguan pustaka skill** masing-masing bertanya ke coding CLI milik
  agent itu, satu prompt per pertanyaan, di sesi tersendiri, tanpa tool Nouride, dan setiap pertanyaan dari CLI-nya
  dijawab tidak.
- **Helper yang dimulai lewat `delegate`** jalan lewat CLI yang sama sebagai giliran tersendiri, di sesi di samping
  sesi chat-nya, dengan tool yang dipinjamkan Nouride ke helper dan approval yang sama.
- **Semua itu jalan di model yang kamu pilih untuk agent-nya**; sebelum 0.8.52 jalannya di default CLI, apa pun
  yang tertulis di tab Brain. Isi **Lighter model** dan **Stronger model** di sana, dan kerjaan di sebuah tingkat
  jalan di model itu: helper yang dimulai di `small` atau `high`, dan kerja sampingan yang setelannya sendiri menyebut
  tingkat itu, misalnya `[memory] pass_model = "small"` untuk proses malam. Kalau dua-duanya kosong, helper dan proses
  malam biayanya sama dengan giliran agent itu sendiri.
- **Memory dicari dengan kata kunci.** Pencarian dengan makna butuh model embedding, dan coding CLI gak menyediakannya.
  Tambahkan provider untuk itu (model kecil di mesin kamu sendiri cukup) lalu
  [nyalakan](/id/docs/architecture/memory/): agent-nya tetap di coding CLI masing-masing.
- **Semuanya dibayar dari paket akunnya.** Jumlah yang dilaporkan CLI untuk satu prompt ikut dihitung, ke batas malam
  proses memori dan batas harian kamu; kalau CLI gak menyebut angka, perkiraan Nouride yang dipakai, ditandai sebagai
  perkiraan.
- **Gak ada yang menjawab selama CLI-nya gak bisa.** Kalau belum login, atau paketnya kena limit, agent menyampaikan
  apa yang dikatakan CLI-nya dan menjawab lagi begitu CLI-nya bisa: CLI itu satu-satunya modelnya.
  [Beberapa akun](#kalau-sebuah-akun-kena-limit) membuatnya tetap menjawab setelah limit satu paket.

Halaman **Models** bilang begitu saat daftar provider-nya kosong. Provider yang ditambahkan di sana belakangan
mengambil kerja sampingan itu (proses memori, belajar skill, review mingguan) begitu salah satu modelnya jadi default
install di **Models**. Kalau diberikan ke agent lewat **Nouride's own model** di tab **Brain**-nya, ia menjawab saat
CLI-nya gak bisa dan menjalankan helper yang dimulai agent itu.

**Satu langganan menjawab semua orang.** Orchestrator mengambil setiap pesan yang gak menyebut agent, termasuk dari
grup dan room, jadi siapa pun yang kamu izinkan menjangkaunya dijawab dari paket satu akun tempat CLI-nya login, dan
ikut memakai limitnya. Boleh dipakai untuk apa sebuah langganan itu urusan pembuatnya: ketentuan mereka layak
dibaca sebelum kamu memasangkan orang kedua atau memasukkan bot ke grup.

**Codex, kalau disetel untuk bertanya, gak memberi perintahnya jaringan dan folder lain sampai ia memintanya.** Di *Ask
when risky* dan *Ask for everything* Codex menjalankan tiap perintah di sandbox-nya sendiri, yang gak punya jaringan. Di
*Ask when risky* sebuah perintah cuma bisa menulis di folder tempat ia bekerja dan di `/tmp`: gak di folder bersama atau
folder sebuah proyek, walaupun itu milik agent-nya sendiri. Di *Ask for everything* ia gak bisa menulis di mana pun, jadi
edit pun ditanyakan. Perintah yang butuh lebih, misalnya helper sebuah skill yang membaca halaman, sebuah instalasi, atau
file untuk folder bersama, gagal di sana pada percobaan pertama; Codex lalu memintanya untuk satu perintah itu,
pertanyaannya muncul di chat seperti pertanyaan lain, dan perintahnya jalan setelah kamu bilang ya. Kalau kamu bilang
gak, Codex berhenti di situ tanpa bilang apa-apa lagi: tulis apa yang harus ia lakukan sebagai gantinya. Nouride memberi
tahu agent di Codex untuk meminta di awal percakapan, untuk jaringan dan, sejak 0.8.73, untuk folder lain: kalau
dibiarkan, Codex lebih sering bilang halamannya gak bisa dijangkau daripada bertanya, dan menyerah di sebuah misi yang
file-nya harus ada di folder bersama. Di *Free in its folder* gak ada sandbox, dan gak ada yang ditanyakan.

Sebelum 0.8.73, *Ask when risky* di Codex memakai *Auto review* miliknya (`agent`). Di sana sebuah model milik Codex
sendiri yang menjawab apa yang Codex minta, menggantikan kamu: sebuah perintah yang menghapus folder di luar folder
agent-nya jalan tanpa bertanya ke siapa pun. Mulai 0.8.73 agent di tingkat itu lebih sering bertanya ke kamu, juga di
misinya.

**Codex, kalau sandbox-nya sendiri gak bisa start.** Kalau disetel untuk bertanya, Codex menjalankan perintahnya di
sandbox-nya sendiri. Di satu virtual machine sandbox itu gak start (`bwrap: loopback: Failed RTM_NEWADDR: Operation not
permitted`), dan setiap perintah gagal sebelum Codex sempat bertanya: orchestrator di Codex yang disetel untuk bertanya
gak punya shell yang jalan di sana. Container bisa berperilaku sama. Claude Code sebagai orchestrator, disetel untuk
bertanya, menjalankan perintahnya di Mac, tiap perintah ditanyakan dulu.

Sandbox itu butuh user namespace yang dibuat user biasa, dan Ubuntu 24.04 menolaknya secara default
(`kernel.apparmor_restrict_unprivileged_userns = 1`). Nouride mencoba membuatnya waktu mencari coding CLI, dan kalau
host menolak, meminta Codex menjalankan satu perintah kosong di sandbox-nya. Kalau itu juga gagal, kartu Codex di halaman
**Models** dan `nouride doctor` bilang begitu, beserta setelan mana yang gagal. Setel agent-agent itu ke *Free in its
folder*, yang menjalankan Codex tanpa sandbox-nya, atau minta yang mengelola server untuk mengizinkannya
(`sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`, dan baris yang sama di file di bawah `/etc/sysctl.d/`
supaya tetap berlaku setelah restart).

Cara yang lebih sempit: izinkan hanya `bwrap` bawaan Codex yang membuatnya, dan program lain tetap ditolak. Caranya
profil AppArmor di `/etc/apparmor.d/codex-bwrap`, dimuat dengan `sudo apparmor_parser -r /etc/apparmor.d/codex-bwrap`.
Sandbox Codex lalu bisa start, dan Nouride gak bilang apa-apa.

```
abi <abi/4.0>,
include <tunables/global>

profile codex-bwrap /**/codex-resources/bwrap flags=(unconfined) {
  userns,
  include if exists <local/codex-bwrap>
}
```

Antigravity juga punya sandbox terminal sendiri, tempat mode *auto*-nya, yang dipakai *Free in its folder*, menjalankan
setiap perintah. Sandbox itu butuh user namespace apa saja. Kalau AppArmor di Ubuntu 24.04 membatasinya, Antigravity
sendiri gak menemukan sandbox dan gak menawarkan mode *auto*. Ada dua hal lain yang menolaknya: container tanpa nesting,
dan service Nouride sendiri, yang membatasi namespace (`RestrictNamespaces=true` di `nouride.service`). Di sana setiap
perintah bakal gagal sekali dengan `fork/exec …/agy: operation not permitted` sebelum Antigravity menjalankannya lagi di
luar sandbox. Nouride memeriksa itu, dan kalau ditolak, agent di *Free in its folder* jalan di mode *accept-edits*
Antigravity, tanpa sandbox itu; setelannya tetap yang memutuskan tiap perintah. Kartu Antigravity dan `nouride doctor`
bilang yang mana dari keduanya yang menolak. Gak ada yang perlu diubah. Kalau mau sandbox Antigravity di container tanpa
nesting, nyalakan nesting (Proxmox dan LXD sama-sama punya); di bawah service Nouride sendiri sandbox itu tetap mati.

## Di dalam misi

Satu misi memakai satu sesi CLI dari awal sampai akhir dan kerja di folder misi; checklist-nya adalah plan CLI itu. Di
repo git, di box yang cukup lega, misi kerja di worktree-nya sendiri dengan branch `mission/<id>`, jadi dua misi di repo
yang sama gak saling tunggu, dan misi selesai dengan branch itu. Merge-nya keputusan agent, lewat approval gate seperti
push. Helper yang dikasih kerja lewat `delegate` dengan `isolated` masing-masing dapat worktree dari worktree misi itu,
dengan branch sendiri, untuk di-merge oleh misinya.
[Misi di dalam repo →](/id/docs/manual/missions/#di-dalam-repo)

Misi sebuah CLI dibatasi jam dan token-nya, bukan jumlah turn: ia kerja dalam satu-dua turn panjang dengan banyak
langkah, jadi halaman misinya dan dashboard menghitung turn dan langkahnya tanpa angka batas di sampingnya. Jam dan
token-nya menghentikan turn yang sedang jalan: CLI diminta berhenti, dan misi menunggu kamu. CLI baru bilang berapa
token yang dipakai sebuah prompt saat prompt itu selesai, jadi selama jalan token-nya diperkirakan dari ukuran konteks
yang dilaporkan CLI tiap langkah; angka dari CLI di akhir menggantikan perkiraan itu. Kalau CLI-nya gak melaporkan
token sama sekali, token-nya tampil sebagai unknown. Di preset `folder`, gak ada yang bertanya sebelum ia menghapus
sesuatu, di dalam folder misi maupun di luarnya. Satu-satunya batas adalah hak user Linux-nya, dan halaman misinya
bilang begitu ke CLI itu.

## CLI tambahan

CLI apa pun yang bicara Agent Client Protocol bisa ditambahkan di `config.toml` daemon:

```toml
[[external_clis]]
id = "opencode"
name = "OpenCode"
command = "opencode"
args = ["acp"]
install = "npm i -g opencode-ai"
login = ["auth", "login"]
status = ["auth", "status"]       # keluar 0 kalau sudah login; tanpa ini: dilihat dari sesi yang dibuka
profile_env = "OPENCODE_HOME"   # kalau gak diisi: profilnya adalah HOME-nya
skills_dir = "skills"           # tempat ia membaca skill-nya, di dalam folder profilnya; kalau gak diisi: gak dapat skill
modes = { folder = "build", all = "plan" }
```

Secret yang dia butuhkan diikat ke perintahnya di `[security.exec_secrets]`; baris ini gak punya `env`. `id` yang sama
dengan CLI bawaan (`claude-code`, `codex`) ditolak saat dimuat. `id` milik dua CLI yang baru dibawakan belakangan
(`antigravity`, `grok`) jadi milikmu: baris kamu dipakai menggantikannya, dan start menyebutnya sekali, sama
seperti `nouride config check`. CLI tambahan jalan sebagai user agent itu sendiri hanya
kalau tiap agent punya user sendiri dan, kalau punya `login`, di-login-kan di akun seperti yang lain. Skill agent-nya
sampai ke CLI itu kalau barisnya mengisi `skills_dir`, folder tempat CLI itu membaca skill-nya sendiri: path di dalam
folder profilnya, atau kalau gak ada `profile_env` di dalam folder home-nya, asal home itu folder agent-nya sendiri.
Path yang keluar dari folder itu ditolak saat dimuat.
[Semua key →](/id/docs/reference/config/#external_clis)

## Nouride di editor kamu

Arah sebaliknya: agent kamu jadi agent di Zed, di OpenBot, atau di aplikasi lain yang bicara ACP. Aplikasinya
menjalankan `nouride acp` dan menampilkan pikiran agent, tiap panggilan tool, dan jawabannya selagi terjadi. Agent-nya
tetap bekerja di tempat biasa, dengan tool, approval, dan memorinya sendiri.

**Di mesin tempat Nouride jalan**, cukup ini di `settings.json` milik Zed:

```json
{
  "agent_servers": {
    "Nouride": { "type": "custom", "command": "nouride", "args": ["acp", "--agent", "nouva"] }
  }
}
```

Tanpa `--agent`, orchestrator yang menjawab. Orang yang menjalankan editornya harus bisa membaca control token install
ini: di install Linux, masuk ke grup `nouride`. Di chat ini ia admin.

Buka editornya di folder mana saja. Agent bekerja di folder miliknya dan diberi tahu folder mana yang sedang kamu buka.
Kalau ia butuh folder itu dan belum boleh memakainya, ia memintanya, dan kamu mengizinkannya di dashboard.

**Di komputer lain** (0.8.74) aplikasinya butuh dua hal:

- program `nouride`, diekstrak dari [unduhan](/id/docs/deployment/binaries/#unduh-binary-langsung) untuk komputer itu.
  Gak ada yang perlu disiapkan, dan gak ada Nouride yang jalan di sana;
- sebuah key. Di **Settings → Connected apps** hubungkan **Another app**, lalu salin alamat dan key-nya:
  [Aplikasi terhubung](/id/docs/manual/connected-apps/).

```json
{
  "agent_servers": {
    "Nouride": {
      "type": "custom",
      "command": "/path/to/nouride",
      "args": ["acp", "--agent", "nouva", "--url", "https://nouride.example.com"],
      "env": { "NOURIDE_TOKEN": "nmcp_..." }
    }
  }
}
```

Chat di sana cuma bisa melakukan yang diizinkan untuk koneksi itu. Agent gak pernah melihat komputer kamu: file ikut
terkirim kalau kamu lampirkan ke pesan atau kamu sebut di sana dengan `@`, dan file dari agent datang sebagai link yang
bisa dibuka selama satu jam.

**Di OpenBot** isinya sama, di **Settings → Local server settings → Providers → Custom agents → Add agent**: perintahnya,
argumennya, dan `NOURIDE_TOKEN` sebagai variable. Taruh alamatnya di argumen: OpenBot mengosongkan isi setiap variable
di mana pun agent menuliskannya, dan bersama alamat itu setiap link ke file.

- **Panggilan yang butuh izin kamu** ditanyakan di aplikasinya: sekali, selalu kalau memang bisa disimpan, atau tidak.
  Dengan key, aplikasinya cuma bertanya kalau ia punya **Answer approvals**, dan gak pernah untuk "selalu". Kalau ia gak
  bertanya, jawabannya bilang bahwa Nouride menunggu izin kamu, dan kamu memberikannya di chat atau di **Work**. Begitu
  juga dengan yang cuma boleh dijawab admin dan yang [ditanyakan di semua tingkat](/id/docs/manual/approvals/#daftar-tetap),
  di mana pun aplikasinya jalan.
- **Izin milik OpenBot sendiri menentukan duluan.** Di "Full access" ia menjawab ya sendiri untuk setiap pertanyaan yang
  sampai kepadanya. Atur ke "Ask first" supaya kamu ditanya.
- **Satu entri untuk satu agent.** Tambah entri lagi untuk agent lain. Thread tetap dengan agent yang memulainya.
- **OpenBot juga bertanya sendiri ke agent-nya.** Setelah sebuah pesan, ia bisa bertanya sampai tiga kali lagi, misalnya
  apakah pekerjaannya sudah selesai dan apa yang masih perlu ditindaklanjuti. Masing-masing jadi percakapan sendiri di
  **History** dan memakai model agent itu.
