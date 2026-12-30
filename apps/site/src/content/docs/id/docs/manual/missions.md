---
title: Misi
description: "Kerjaan panjang yang diselesaikan agent sendiri: cara mulainya, cara ia tetap di jalur, kapan dianggap selesai, dan apa yang ia tanyakan ke kamu."
---

**Misi** adalah kerjaan yang dikerjakan agent sendirian: kamu kasih tujuan, kamu tinggal pergi, lalu kembali ke
kerjaan yang sudah beres, atau ke satu pertanyaan yang jelas. Ia jalan giliran demi giliran, tetap jalan setelah
restart, dan baru dianggap selesai setelah dicek.

## Memulai

Biasanya kamu gak perlu. Kalau yang kamu minta itu kerja panjang, lebih dari sekitar satu jam, yang jalan dengan sedikit
input dari kamu (development panjang, analisis mendalam, scan panjang, riset dari banyak sumber, migrasi, menunggu
CI, kerjaan yang harus jalan terus waktu kamu pergi), agent membuat **draft** misi dan bilang apa yang akan dikerjakan
dan bagaimana ia dinilai selesai. Yang cuma beberapa menit ia kerjakan langsung di chat; yang lebih lama tapi kurang
dari sejam diserahkan ke helper atau agent lain di background, dan chat tetap bebas untukmu. Balasan di chat juga gak
dipotong di jam pertama ([jalan terus selama masih mengambil
langkah](/id/docs/manual/chatting/#berapa-lama-sebuah-balasan-boleh-berjalan)), tapi chat-nya tertahan selama itu:
kerja berjam-jam adalah urusan misi, yang gilirannya tahan restart dan jalan sendiri.

Draft tidak menjalankan apa pun sampai kamu memulainya. Notifikasinya berupa kartu (0.8.73):

```text
📝 Revise the RFC
Draft, not started

RFC-nya disesuaikan dengan jawabanmu hari ini, bagian per bagian, dengan satu baris di tiap bagian tentang yang berubah.

[Start it] [Drop it]
[Open page]
```

Isi kartunya ringkasan brief dari agent, dalam bahasamu. **Start it** memulainya, **Drop it** membuangnya, dan kartunya
lalu bilang yang mana, dan oleh siapa (0.8.74). **Open page** membuka halaman misinya di browser: goal, brief, cek dan
siapa yang mengesahkannya dibaca di sana, dan misinya juga bisa dimulai dari sana. Di chat yang tidak menggambar tombol
(WhatsApp), kartunya memuat alamat halaman itu dan minta dibalas di situ: bilang "mulai" atau "buang" dengan
kata-katamu sendiri, dan agent meneruskannya. Di chat dashboard kartunya cuma punya **Open**: halamannya terbuka di
samping percakapan, seperti artifact, dengan **Start it** di sana.

Aplikasi chat yang tidak bisa membuka halaman itu (alamat publiknya belum diatur, atau kamu tidak punya akun dashboard:
[Link dari chat](/id/docs/manual/dashboard/#link-dari-chat)) mendapat notifikasi dalam kata-kata, dengan perintah untuk
menjawabnya:

```text
📝 Draft msn_3f2a91 · Nix: Revise the RFC

Revise the RFC to the owner's answers of today, section by section, and say what changed in each.

5 checks · signed off by: its checks · brief: BRIEF.md, the file below

Start it: /mission accept msn_3f2a91 · drop it: /mission stop msn_3f2a91
[Start it] [Drop it]
📎 BRIEF.md
```

- **Namanya** adalah beberapa kata setelah nama agent (0.8.39), dan goal-nya utuh di bawahnya. Sejak itu misi
  disebut dengan namanya: di notifikasinya, di daftar, di kartu yang menunggu kamu. Agent memberi nama setiap misi yang
  ia draft atau mulai. Misi yang kamu mulai sendiri memakai **Name** yang kamu isi di form dashboard, atau dinamai dari
  kalimat pertama goal-nya. Misi yang dibuat sebelum 0.8.39 dinamai dengan cara itu waktu 0.8.39 dipasang.
- **Brief-nya** adalah `BRIEF.md` di folder misi: apa kerjaannya, kenapa, apa yang perlu dibaca, apa arti selesai.
  Setiap giliran misi dimulai dari situ. Kamu membacanya di halaman misi. Notifikasi yang berupa kata-kata membawanya
  sebagai file di bawahnya (0.8.47), dan lagi tiap kali agent mengubahnya, jadi kamu membaca apa yang akan dikerjakan di
  tempat kamu diminta memulainya; chat yang tidak bisa menerima file diberi tahu. Agent menulis brief bersama draft-nya,
  dan tidak lagi menutup goal dengan path file miliknya sendiri.
- **File bersama brief** (0.8.64): kirim screenshot atau dokumen dengan "buat misi untuk memperbaiki ini", dan agent
  memberikannya ke draft; di dashboard, **Add files** di form misi baru atau form draft (atau taruh file-nya di sana).
  Setiap file disimpan di `inputs/` di folder misi itu sendiri, di luar repo-nya, dan disebut di `BRIEF.md`; gambar
  ditunjukkan ke giliran pertamanya sebagai gambar. File bisa ditambah dan dihapus sampai misi dimulai. File yang
  namanya menunjukkan bisa berisi kredensial ditolak: simpan di secret store saja.
- **Ubah dulu** kalau belum pas: bilang ke agent ("cek-nya cuma grep, tambahkan yang menjalankan test") dan ia mengubah
  draft-nya, lalu notifikasinya bilang apa yang berubah; atau ubah di halaman misi di dashboard. Setelah jalan, goal-nya
  tetap, dan cek-nya juga, kecuali kamu setuju dengan [cek yang lebih benar](#cek-yang-salah).
- **Mulai** dengan tombol di bawah notifikasinya, di halamannya, dengan `/mission accept <id>`, atau dengan bilang ke
  agent untuk jalan; ia meneruskan kata-katamu, dan kata-kata itu disimpan bersama mulainya. **Drop it** membuangnya,
  beserta foldernya, begitu juga **Delete** di halamannya: draft langsung hilang, karena belum ada yang dijalankan. Di
  grup, yang bisa menekannya adalah yang memintanya dan admin.
- **Siapa yang mengesahkan** tertulis di draft: cek-nya, lalu pemeriksa, kecuali agent tidak memakainya karena kamu
  mengikuti kerjanya di chat. Misi tanpa cek selalu memakai pemeriksa. Itu bisa kamu ubah di draft
  ([Selesai berarti sudah dicek](#selesai-berarti-sudah-dicek)).
- **Batasnya sendiri** (0.8.46), kalau ada: satu baris di draft, `Its own limits before it asks you whether to go
  on: 24h of work (usually 12h) · 400M tokens (usually 250M)`. Agent mengisinya kalau kamu minta ("kasih dua hari")
  atau kalau kerjaannya memang butuh lebih banyak atau lebih sedikit; dengan memulainya, kamu setuju dengan batas itu.
  Draft tanpa baris itu mengikuti [batas](#batas) setelanmu. Ubah dengan bilang ke agent, atau di form draft di
  halamannya.
- Draft yang tidak dimulai siapa pun tetap ada di Backlog papan, sampai ada yang memulai atau membuangnya, berapa pun
  lamanya: draft tidak pernah kedaluwarsa. Ia tidak dihitung sebagai yang butuh kamu, dan kamu tidak diingatkan soal itu.
- **Notifikasi sebuah draft itu satu pesan.** Kalau agent mengubah draft-nya, pesan itu ditulis ulang di tempatnya,
  tombolnya tetap ada, di aplikasi chat yang bisa menulis ulang pesan (Telegram, Discord); kalau misinya dimulai atau
  dibuang dari tempat lain, pesan itu juga bilang begitu. Di tempat lain satu baris bilang apa yang berubah. Dulu seluruh
  draft dikirim lagi tiap kali berubah.

Bilang "kerjain sekarang, gw tidur dulu"? Setiap misi yang dimulai agent selalu jadi draft dulu (0.8.40): ia membuat
draft-nya dan bilang begitu, lalu kamu yang memulainya, atau kamu suruh jalan dan ia memulai draft-nya atas kata-katamu.
Catatan yang sudah ia tulis tentang tugas itu, dan rencananya, ikut pindah; chat-nya menyisakan satu baris,
`→ mission msn_3f2a91, running`, yang berubah jadi hasilnya waktu misi selesai. `/mission <tujuan>` meminta agent yang
kamu sapa membuat draft dari tujuan itu: ia membaca yang perlu, menulis brief dan cek-nya, atau bertanya dulu kalau
tujuannya belum jelas. `/goal` adalah perintah yang sama. Misi yang kamu tulis di form dashboard, dan langkah misi di
otomasi, tetap langsung jalan: yang pertama kamu sendiri yang menulis, dan yang kedua tidak ada orang yang bisa menekan
Start. Langkah otomasi bisa diatur supaya misinya ditinggal sebagai draft (0.8.46):
[mission di tengah](/id/docs/manual/schedule/#mission-di-tengah).

`/mission` tanpa kata lain menampilkan yang belum selesai, seperti di halaman Missions: **Needs you**, **Working**, dan
**Backlog** (draft yang belum dimulai), masing-masing dengan jumlahnya. Misi yang sudah selesai, gagal, atau dihentikan
tidak ditampilkan; `/mission show <id>` tetap bisa menampilkan satu misi. Di grup, yang tampil misi grup itu. Di chat
langsung, yang tampil misi agent itu di mana pun dimulainya: milik chat itu dan yang kamu mulai sendiri, dan semuanya
kalau kamu admin. Misi yang dimulai di tempat lain diberi keterangan, dan ditindak dari sana atau dari halaman Missions.

Agent-mu juga paham istilahnya. Tanya apa isi backlog-nya atau bagaimana kabar suatu task, ia melihat daftar misinya
dulu sebelum menjawab; minta sesuatu dimasukkan ke backlog, ia membuat draft misi.

Untuk memulai sendiri:

```
/mission cek 52 dokumen yang di-link di KK 1.1, tandai masing-masing, lalu salin workbook-nya balik
```

atau **Missions → New mission** di dashboard: **Save to backlog** menyimpannya sebagai draft sampai kamu memulainya,
dan **Start now** langsung menjalankannya. Form-nya menerima **Brief** dan batasnya sendiri, **Hours**, **Turns** dan
**Tokens** (dalam juta), saat kamu membuatnya (0.8.47); batas yang dikosongkan memakai batas yang dipakai setiap misi,
ditampilkan abu-abu. Agent yang kamu sapa yang menjalankannya, atas nama kamu, dan ia melapor ke chat tempat kamu
memulainya.

`/goal`, nama yang dipakai tool lain, juga memulai misi. Misi adalah tujuan yang disahkan pihak lain: ia selesai kalau
cek-nya lulus dan pemeriksa setuju, bukan waktu agent bilang sudah selesai.

Kerjaan yang gak diminta siapa pun (ide agent setelah sebuah job selesai) juga gak pernah mulai sendiri. Ia jadi
draft, dan menunggu "ya" dari kamu.

## Yang kamu dengar

Chat tetap sepi. Yang dikabarkan misi di sana berupa kartu (0.8.73): namanya, bagaimana keadaannya, beberapa kata, dan
**Open page** (**Open** di chat dashboard) yang membuka halamannya. Ia bilang:

- bahwa ia **mulai**, dengan model yang ia pakai (0.8.62), dan tentang apa misinya kalau kamu belum membaca draft-nya;
- bahwa ia **butuh kamu** (approval, pertanyaan, batas yang tercapai), dengan satu tombol per pilihan di pertanyaannya,
  atau untuk yang bisa kamu jawab: Continue, Accept as it is, Stop. Pertanyaan dikirim saat itu juga ketika ditanyakan
  (0.8.39), bukan di akhir giliran tempat ia ditanyakan;
- bahwa ia **bertanya, dan lanjut bekerja sambil menunggu** (0.8.39): pertanyaan yang jawabannya gak ditunggu oleh sisa
  pekerjaannya. Misinya jalan terus, dan jawaban kamu diteruskan ke pekerjaan yang sedang berjalan. Kalau gilirannya
  selesai dan pertanyaannya masih terbuka, kamu diberi tahu sekali bahwa ia sudah mengerjakan yang bisa dikerjakan dan
  sekarang menunggu jawabannya. Misi yang sudah menyelesaikan semua yang lain padahal pertanyaannya masih terbuka gak
  lanjut ke pengecekan (0.8.41): ia memberi tahu sekali bahwa sisanya sudah selesai lalu menunggu jawaban kamu, karena
  jawabannya bisa mengubah pekerjaannya. Begitu dijawab, ia mengerjakan yang berubah karena jawaban itu dan bilang
  selesai lagi. Menerimanya apa adanya tetap menutup misinya. Hanya satu pertanyaan yang terbuka dalam satu waktu;
- bahwa ia **tertahan** karena modelnya gak bisa menjawab, dan mencoba lagi sendiri;
- bahwa ia **di-pause** (0.8.41), oleh siapa, dengan tombol Resume dan Stop;
- bahwa ia **selesai**, dengan hasilnya dalam dua-tiga kalimat. Laporan utuhnya, file-nya dan branch-nya ada di
  halamannya;
- atau bahwa ia **berakhir**, dengan alasan gagalnya atau siapa yang menghentikannya.

Kalau halamannya gak bisa dibuka dari chat itu, hal yang sama disampaikan dalam kata-kata, dengan perintah untuk
menjawabnya, dan laporannya menyusul sebagai `report.md`.

### Dengan kata-kata agent-nya sendiri

Notifikasi itu dari Nouride, dan hasil yang disebutnya berbahasa Inggris. Jadi waktu misi berakhir, atau mulai menunggu
kamu, agent-nya ikut menyampaikan (0.8.73): di chat itu, dalam bahasamu dan dengan kata-katanya sendiri, apa hasilnya,
apa yang tersisa, dan apa yang ia butuhkan dari kamu. Itu satu giliran model lagi setiap kalinya. Restart di
tengah-tengah gak menghilangkannya: ia menyampaikannya begitu Nouride kembali, sampai enam jam sesudahnya.

Ia gak bilang apa-apa soal draft yang kamu buang, pause, model yang gak bisa menjawab, atau misi yang dibuat di halaman
Missions, yang gak punya chat; dan ia boleh diam soal hasil otomasi yang keluar seperti biasanya.

### File, dan bahasanya

Setiap file yang diserahkan misi ada di halamannya (0.8.64): gambar yang disebut laporannya digambar di tempatnya, file
lain didaftar di bawahnya untuk dibuka atau diunduh, yang dikirim ditandai. Agent-nya yang menentukan mana yang sampai
ke chat, dari apa yang kamu minta: bilang "kirim screenshot-nya" atau "buatkan laporan PDF", dan file itu dikirim; yang
ia buat cuma untuk mengecek kerjanya sendiri tetap di halaman. Paling banyak sepuluh yang dikirim, gambar sekaligus
sebagai satu album, masing-masing dengan kata-kata dari laporannya; lebih dari sepuluh, sisanya disebut dengan link
halamannya. Kalau tidak ada yang dikirim, satu baris bilang berapa file ada di halaman. File yang namanya menunjukkan
bisa berisi kredensial disebut di halaman, tapi tidak pernah dikirim atau dibuka. Semuanya ikut hilang bersama folder
misi, seminggu setelah misi berakhir, dan halamannya lalu bilang sejak kapan.

Brief, hasil, dan laporannya ditulis dalam bahasa Inggris, apa pun bahasamu, formal seperti dokumen: hasil atau
laporan dalam bahasa lain ditolak sebelum sampai ke kamu. Ringkasan di kartu draft, pertanyaan yang diajukan agent
selama bekerja, dan kata-kata agent tentang misinya memakai bahasamu.
Tidak ada yang kamu tulis dipotong di jalan: goal-nya, yang kamu sampaikan saat ia bekerja, dan yang ia laporkan.

Laporan bukan cuma teks (0.8.40). Kalau pekerjaannya punya bentuk, agent menggambarnya, menyerahkan gambarnya di
antara file-nya, dan menyebutnya di laporan; halaman misi menggambarnya di sana, di tempatnya. Daftar hal beserta statusnya ditulis sebagai tabel.

Di antara itu, satu baris progres yang ditulis dari checklist-nya ("3 dari 8 langkah selesai"), paling sering tiap
setengah jam, dan cuma kalau ada langkah yang selesai. Kalau ia menunggu kamu, ia mengingatkan sekali lagi setelah empat
jam; tidak pernah untuk draft, dan tidak pernah untuk misi yang kamu pause.

## Memantaunya

**Missions** di dashboard adalah sebuah papan (0.8.40). Tiga kolom berisi yang masih terbuka: **Backlog**,
draft-draft; **Working**, yang mengantre, jalan atau sedang dicek; **Needs you**, pertanyaan, approval, batas atau
hasil yang perlu diterima. Di bawahnya **Finished** mendaftar yang selesai, gagal atau dihentikan, satu baris
masing-masing. Tiap kartu punya namanya, bar progres checklist-nya, satu baris yang penting (kapan draft dianggap
selesai, langkah yang sedang dikerjakan, yang ditanyakan), kucing agent-nya dan waktunya; baris Finished menyebut
kenapa gagal atau siapa yang menghentikan. Arahkan kursor ke waktunya, atau capai dengan keyboard, untuk melihat
tanggal dan jam ia dibuat, dimulai dan selesai. **Start** di draft dan **Answer** di pertanyaan bisa langsung dari
kartunya.

Tiap kolom menampilkan lima yang terbaru, dengan **Show more** di bawahnya. Finished menampilkan 7, 14, 21 atau 30 hari
terakhir (7 kalau tidak dipilih), dengan Done, Failed dan Stopped untuk menyaringnya; yang masih terbuka ditampilkan
berapa pun umurnya. Kalau tidak ada yang terbuka, ketiga kolom jadi satu baris tipis dan Finished mengisi halamannya.
Pencarian dan filter per agent berlaku untuk semua kolom. Di HP papannya jadi empat tab dengan jumlahnya, Finished yang
keempat, terbuka di Needs you kalau ada isinya, dan tanggalnya tertulis di samping tiap waktu.

Hal yang sama bisa ditanyakan ke agent di chat-nya: "apa saja yang ada di backlog kamu?" Ia menjawab untuk mission
miliknya sendiri, yang ia kerjakan dan yang ia buatkan draft-nya untuk agent lain: semua yang masih terbuka berapa pun
umurnya, draft disebut sebagai draft yang belum dimulai, dan dua puluh yang terakhir selesai.

**Halaman sebuah misi** (0.8.73) menampilkan agent-nya di atas, dengan wajah dan namanya, apa yang bisa kamu lakukan
dengan misinya, dan tiga tab:

- **Progress**: langkah, giliran, jam dan token terhadap batasnya, lalu apa yang sedang ia kerjakan. Misi yang dijeda,
  menunggu atau berakhir sebelum selesai menyebutkannya di tempat yang sama, dan checklist-nya menandai langkah
  terakhirnya. Di bawahnya ada hasilnya, checklist dengan catatan tiap langkah, dan setiap gilirannya, yang terbaru di
  atas, masing-masing ditandai apa yang memulainya (langkah berikutnya, jawaban agent lain, job selesai, approval, coba lagi)
  dan bagaimana hasilnya, dengan jeda sebelumnya, dan kegagalan yang sama berturut-turut ditampilkan sekali. Checklist
  yang lebih dari delapan langkah menampilkan yang di sekitar langkah yang sedang dikerjakan, dan gilirannya lima yang
  terbaru; sisanya tinggal ditekan.
- **Follow-up**: semua yang dibicarakan antara kamu dan agent-nya. Yang menunggu kamu ada paling atas: pertanyaan dengan
  pilihannya dan kotak untuk kata-katamu sendiri, panggilan yang butuh "ya" dari kamu, cek yang mau ia ganti. Lalu kotak
  untuk [menyampaikan sesuatu](#menyampaikan-sesuatu-saat-ia-bekerja), dan di bawahnya riwayatnya, yang terbaru di atas:
  tiap pertanyaan dengan jawabanmu, tiap catatanmu berikut sudah dibaca agent-nya atau belum, tiap ya dan tidak.
- **Details**: brief-nya, folder dan branch-nya, dan apa yang menentukan ia selesai.

Halamannya terbuka di Follow-up kalau ada yang menunggu kamu. Pertanyaan yang datang waktu kamu membaca tab lain gak
memindahkanmu: angka di Follow-up bertambah, dan satu baris di atas Progress mengantarmu ke sana. Stop, Pause, Continue
dan **Accept as it is** ada di atas kalau berlaku. Halaman draft gak punya tab: isinya brief-nya, apa yang
menentukan ia selesai dan batasnya, dan **Change the draft** di bagian atas mengubahnya sebelum ia dimulai.

**Yang menunggu kamu bilang apa yang ditunggu** (0.8.39), di Home, di Work dan di daftar: pertanyaan dengan
pertanyaannya, hasil yang perlu diterima, batas yang tercapai. Misi yang bertanya sambil
lanjut bekerja ikut tampil di situ, ditandai **Working · asked a question**, dan halamannya memuat pertanyaannya dan
kotak untuk menjawab.

**Misi yang sedang bekerja kelihatan hidup** (0.8.39). Misi yang dikerjakan coding CLI (Claude Code, Codex) sering
berupa satu giliran yang berjam-jam. Kartunya bilang kapan langkah terakhirnya ("last step 7 min ago"), dan yang sudah
dipakai giliran yang sedang jalan ikut dihitung, sebagai perkiraan, di halamannya dan di `nouride mission show`.
Notifikasi 80% dari sebuah batas juga datang di tengah giliran seperti itu.

**Misi menunggu job yang selesai, tidak pernah menunggu server** (0.8.38). Build atau tes yang ia tinggalkan di latar
membangunkannya saat selesai. Server yang ia nyalakan untuk melihat hasil kerjanya (preview, server statis) jalan di
sampingnya dan tidak menahan apa-apa: misinya lanjut ke langkah berikutnya, dan server itu dimatikan saat misinya
selesai. Kalau sebuah misi sudah menunggu satu jam untuk sebuah job, ia diberi tahu job yang mana, satu kali, untuk
jaga-jaga kalau job itu memang tidak akan pernah selesai.

**Satu misi dimiliki satu orang** (0.8.35): yang memulainya, dari chat atau dari halaman ini, dan misi yang dimulai
sebuah automation jadi milik pemilik automation itu. Halaman ini menampilkan milikmu, dan hanya pemiliknya atau admin
yang bisa menyampaikan sesuatu, menghentikan, melanjutkan, menerima, menjawab, atau menghapusnya. Misi yang diusulkan
agent sendiri dijawab oleh siapa pun yang boleh membuka chat tempat ia diusulkan, lalu jadi milik orang itu. Kamu juga
melihat misi milik orang lain yang melapor ke chat-mu: ia menyebut milik siapa, dan bisa kamu baca tanpa mengubahnya.
Selain itu, operator atau viewer tidak melihat milik orang lain, tidak di daftar dan tidak lewat link-nya. Admin memilih
milik siapa lewat dropdown di samping pencarian, seperti di
[Automations](/id/docs/manual/schedule/#automation-ini-milik-siapa): Mine, Everyone yang dipisah per orang, satu orang,
atau Nobody's.

**Misi yang dihentikan tetap menyimpan pemakaian giliran terakhirnya** (0.8.39): misi yang dihentikan di tengah
giliran tetap dihitung gilirannya, tokennya dan token helper-nya. Notifikasinya menyebut berkas di foldernya yang
belum di-commit siapa pun, beserta branch-nya dan hari foldernya dihapus.

Sejak 0.8.13, misi yang sudah berakhir bisa dihapus (**Delete** di halamannya, atau `nouride mission delete <id>`)
beserta percakapannya, checklist-nya dan folder yang dibuat Nouride untuknya; folder yang kamu tentukan sendiri dan
branch-nya tetap ada. Misi yang masih terbuka harus di-stop dulu; tombol Delete baru muncul setelahnya. Kerja di
foldernya yang belum di-commit menahan penghapusan dan disebutkan; kalau tetap dihapus, kerja itu hilang.

## Bertanya ke agent-nya soal misi itu

**Ask** dan nama agent-nya, di atas halaman setiap misi (0.8.73), membuka chat yang mengambang di setiap
halaman, langsung dengan agent itu, dengan awal pesannya sudah ada di kotaknya. Tanya apa yang akan dikerjakan sebuah
draft, sudah sejauh mana kerjanya, kenapa ia memilih sesuatu, apa yang tersisa untuk kamu: selama halaman sebuah misi
terbuka, agent-nya diberi tahu bagaimana keadaan misi itu, dan menjawab dalam bahasa yang kamu pakai bertanya.
Pertanyaan gak mengubah apa pun di kerjanya.

- **Instruksi** ("pakai tab kedua") diteruskan ke misi sebagai catatan dari kamu, dan agent-nya bilang sudah
  meneruskannya. Di draft, itu mengubah draft-nya. Misi yang sudah berakhir gak menerimanya: agent-nya menunjukkan
  [Reopen atau Continue](#melanjutkan-misi-yang-sudah-berakhir).
- **Jawaban** atas yang ditanyakan misi sampai sebagai jawabanmu. Kalau kata-katamu belum tentu dimaksudkan sebagai
  jawaban, agent-nya tanya dulu.
- **Menghentikan, mem-pause, memulai draft**: kalau kamu bilang dengan jelas. "Ya" untuk sebuah panggilan, penggantian
  cek dan accept gak pernah diberikan atas namamu: itu tetap di tombol halamannya.

Ini chat sehari-harimu dengan agent itu, yang dibuka barisnya di Chats. Di samping chat dengan agent lain, halaman
misinya gak punya **Ask**: buka halaman misinya sendiri untuk itu.

## Menyampaikan sesuatu saat ia bekerja

Sejak 0.8.10, `/mission tell <id> <pesan>` (atau **Tell** dan nama agent-nya di halamannya, atau `nouride mission tell`)
kasih misi yang lagi jalan sesuatu untuk diketahui: "pakai tab kedua", "klien maunya PDF", "berhenti setelah langkah tiga terus
lapor". Agent-nya mengikutinya: kata-kata kamu yang terbaru menang atas detail tujuannya. Tujuannya sendiri, cek, dan
batasnya tetap seperti semula: cek tetap yang menentukan kapan misi selesai, dan kalau pesan kamu bikin ceknya gagal,
atau minta pekerjaan yang sama sekali lain, agent-nya nanya ke kamu. Mau ganti tujuan? Stop, lalu mulai misi baru. Satu
catatan paling panjang 4.000 karakter; yang lebih panjang taruh di file yang ikut dikirim.

- **Lagi bekerja:** dibaca sebelum langkah berikutnya. Misi yang dikerjakan agent ber-Claude Code atau Codex
  menerimanya di tengah prompt yang sedang jalan; kalau ada perintahnya yang lagi jalan, pesan kamu nunggu perintah itu
  selesai, paling lama setengah menit.
- **Lagi menunggu atau antre:** disimpan untuk giliran berikutnya, dan balasannya bilang apa yang bikin misinya jalan
  lagi: jawaban kamu, continue, atau accept. Tell gak pernah menjawab pertanyaan dan gak pernah bikin misi yang menunggu
  jalan sendiri.
- **Lagi dicek:** kalau cek gagal, giliran berikutnya membacanya. Kalau lolos, ia jalan satu giliran lagi untuk
  membacanya, lalu dicek ulang.

Setiap catatan disimpan di misinya, lengkap dengan giliran yang membacanya, dan muncul di setiap halaman sesudahnya, jadi
giliran-giliran berikutnya, dan pemeriksanya, tahu apa yang kamu bilang.

**Dengan file** (0.8.73). Catatan, dan jawaban, bisa membawa hal yang dibicarakannya:

- **Di halamannya**: gambar atau file, dilampirkan, ditaruh atau di-paste di kotaknya, dan untuk admin file atau folder
  di mesin Nouride.
- **Di aplikasi chat**: kirim `/mission tell <id> <pesan>` bersama gambar atau file-nya, atau sebagai balasan ke pesan itu.
- **Link** ditulis di kata-katanya.

File disalin ke folder misinya, jadi tetap ada walaupun salinan di chat sudah hilang. Folder cuma disebut: kalau agent
misinya gak boleh membukanya, kamu diberi tahu. Paling banyak sepuluh per catatan.

**Agent bisa menulis dan mengirimkannya untuk kamu** (0.8.73): "bilangin ke misi laporan, bikin kayak di gambar ini". Ia
menuliskan yang kamu minta supaya bisa diikuti agent yang gak pernah membaca chat-mu, menyertakan file-nya, dan bilang di
chat apa yang ia kirim. Itu catatanmu, sama seperti yang kamu ketik sendiri. Ini jalan dari agent jenis apa pun ke misi
jenis apa pun, internal maupun di coding CLI. Agent cuma mengirimnya kalau kamu memintanya di chat itu, cuma untuk misi
yang boleh kamu atur, dan gak pernah menyampaikan apa pun atas kemauannya sendiri.

## Model yang ia pakai

Misi bekerja di model agent yang lebih kuat (0.8.62): setiap giliran pekerjaannya jalan di
[tingkat](/id/docs/reference/config/#tiga-tingkat-model) `high` agent itu, karena gak ada yang ikut membaca untuk
menangkap langkah yang salah. Kalau model yang lebih kuat gak diatur, `high` ya model agent itu sendiri, dan misi jalan
seperti sebelumnya. Agent di [coding CLI](/id/docs/manual/external-agents/) punya sesi misinya sendiri yang diatur ke
**Stronger model** CLI itu, sementara chat-nya tetap di **Model**. Kalau CLI-nya gak bisa mengganti model sebuah sesi
(ia gak menawarkan model untuk dipilih, atau menolak namanya), misi bekerja di model agent itu sendiri, dan halamannya
bilang begitu.

Misi berpikir dengan effort model yang lebih kuat itu (0.8.64): `high_effort` agent itu sendiri, kalau gak ada yang
dipasang untuk semua agent, kalau gak ada juga effort agent itu sendiri.

Model yang lebih kuat lebih mahal, jadi notifikasi mulai dan halaman misi menyebut modelnya, dengan effort-nya di
belakang kalau ada yang diminta ("Works on Opus 5.5 at xhigh"). Pengecekan, reviewer dan
helper yang dimulai misi tetap di tingkatnya masing-masing: reviewer di `high` karena aturannya sendiri, dan helper
jalan di tingkat tempat ia dimulai.

Kamu bisa memilih model lain untuk satu misi (0.8.64), dan effort lain (0.8.65): **Change** di samping modelnya di
halaman misi, selama ia masih draft dan selama ia masih terbuka. Untuk agent di model, nama dari daftar provider-nya
atau nama yang kamu ketik, dan salah satu dari lima level; untuk agent di coding CLI, salah satu model dan salah satu
level yang ditawarkan CLI itu. **Back to what it takes by itself** membatalkan modelnya, dan chip pertama effort,
**Its own**, membatalkan effort-nya. Pilihan itu cuma untuk misi itu: chat agent dan misi-misinya yang lain tetap di
miliknya masing-masing. Draft mulai dengan pilihan itu; misi yang sedang jalan memakainya dari giliran berikutnya, dan
giliran yang sedang jalan selesai dengan yang ia pakai waktu mulai. Halamannya dan notifikasi mulainya bilang "chosen
for this mission". Pilihan itu hilang kalau yang menjawab agent diganti, dan model misi yang sudah berakhir gak
diubah.

Keduanya juga bisa dipilih waktu misinya dibuat (0.8.65). **Missions → New mission** punya kolom **Model** dan chip
**Effort**-nya di bawah agent, ditawarkan dari provider atau coding CLI agent itu; kalau dibiarkan, misi memakai model
agent yang lebih kuat dan effort model itu. Agent yang membuatkan draft misi untuk kamu juga bisa menyebut keduanya,
kalau kamu memintanya ("jalanin di model yang gede, mikirnya yang dalem"), dan mengubahnya di draft-nya sebelum kamu
mulai.

## Cara ia tetap di jalur

Setiap giliran misi mulai dari **halamannya** (tujuan, cara ia dicek, checklist dan catatannya, folder-nya, cek
terakhir yang gagal, pertanyaan yang ia ajukan dan jawaban kamu), gak pernah dari giliran-giliran sebelumnya. Misi lima
puluh giliran membawa lima puluh halaman, bukan satu percakapan yang terus memanjang sampai agent kehilangan arah.

## Selesai berarti sudah dicek

Waktu agent bilang selesai:

1. **Cek-nya dijalankan.** Perintah yang ia sebut di awal (`bun test`, skrip yang membaca balik workbook lewat ssh,
   `test -s summary.txt`) dijalankan di folder-nya, seperti perintah agent sendiri. Yang gagal jadi giliran berikutnya,
   dengan output-nya. Cek jalan tanpa ada yang bisa ditanya dan tanpa kredensial yang terikat ke programnya, jadi ia
   membaca apa yang ada di disk: file, branch lokal, test di worktree. Cek yang butuh approval kamu ditolak waktu misi
   dimulai, supaya agent langsung menulis cek lain.
2. **Pemeriksa melihat.** Pembaca kedua dengan konteks bersih yang gak ikut mengerjakan, di model `high` milik agent,
   yang cuma memegang tool untuk membaca, mengecek hasilnya terhadap tujuan. Laporan agent adalah klaim yang ia cek,
   bukan bukti. Kalau ia bilang gagal, itu juga jadi giliran berikutnya. Tiap pemeriksaan punya waktu sepuluh menit:
   yang kehabisan waktu belum menilai apa-apa, jadi gak pernah dihitung gagal; pemeriksaan berikutnya melanjutkan dari
   catatannya, tiga kali paling banyak, lalu kamu yang memutuskan, dengan apa yang sudah ia cek. Misi yang punya cek
   boleh tanpa pemeriksa, seperti yang dibuat agent waktu kamu mengikuti kerjanya di chat. **Misi tanpa cek selalu
   memakainya** (0.8.73): kalau gak ada perintah yang bisa membuktikan kerjanya (riset, ringkasan, dokumen), "ya" dari
   pemeriksa yang membuatnya selesai.
3. **Selesai** (0.8.73). Gak perlu ada yang menerimanya. Dulu sebuah misi bisa menunggu "ya" dari kamu setelah cek-nya
   lolos; misi yang sedang menunggu waktu kamu update tetap punya **Accept**.

Ternyata bukan itu maksudmu? [Buka lagi misinya](#melanjutkan-misi-yang-sudah-berakhir) dengan apa yang masih kurang.

Kegagalan yang sama tiga kali berturut-turut menghentikan misi dan bertanya ke kamu, daripada menghabiskan giliran di
lingkaran yang sama, begitu juga kalau pemeriksa menolaknya tiga kali berturut-turut, apa pun temuannya tiap kali.

**Misi yang menunggu kamu bisa kamu terima apa adanya** (pertanyaan, cek yang gak bisa ia lewati, batas):
`/mission accept <id>` menutupnya sebagai selesai, dan notifikasinya bilang cek-nya gak lulus. Pekerjaan yang selesai
lewat jalan lain ditutup dengan catatan: `/mission accept <id> --outside "<di mana>"`.

### Cek yang salah

Cek ditulis sebelum kerja yang dinilainya, dan bisa saja salah: ia membaca halaman yang keliru, atau file yang memang gak
akan ditinggalkan kerjanya. Agent gak bisa mengubah cek-nya sendiri, karena ia bisa membuatnya lolos. Sejak 0.8.73 ia
mengusulkan cek lain sebagai gantinya, dan bertanya ke kamu: kenapa, cek yang ada dan cek yang baru, masing-masing utuh,
dengan **Agree** dan **Refuse**, di halamannya dan di bawah notifikasinya, atau `/mission answer <id> agree` (atau
`refuse`).

Kalau disetujui, yang baru jadi cek misi itu dan harus lolos seperti yang lain. Kalau ditolak, yang lama tetap. Halaman
misinya bilang tiap cek menggantikan apa dan siapa yang menyetujuinya. Gak ada agent yang menjawab ini untuk kamu, dan
di misi yang dijalankan otomasi, penggantinya cuma berlaku untuk kali itu.

## Melanjutkan misi yang sudah berakhir

Sejak 0.8.73, **Reopen** di halaman misi yang sudah selesai, atau **Continue** di yang gagal atau dihentikan, membukanya
lagi dengan apa yang menurutmu masih kurang. `/mission continue <id> <apa yang kurang>` sama saja. Ia lanjut di foldernya
sendiri dan di branch-nya sendiri, masuk antrean seperti yang lain, dicek lagi, dan hasil serta laporannya yang baru
menggantikan yang terakhir. Jam sejak ia berakhir gak dihitung, dan batas yang hampir tercapai dinaikkan.

Itu bisa selama foldernya masih disimpan, seminggu setelah ia berakhir; lewat dari itu, mulai misi baru. Cuma orang yang
bisa membukanya lagi: pesan yang disampaikan ke misi yang sudah berakhir gak membukanya, dan agent juga gak bisa.

## Kalau modelnya gak bisa menjawab

Batas pemakaian, rate limit, provider yang sedang down: misinya **tertahan** dan mencoba lagi sendiri,
setelah 2, 10 dan 30 menit, lalu tiap jam, selama kira-kira sehari. Kamu diberi tahu sekali waktu ia tertahan dan sekali
waktu ia jalan lagi; waktu menunggunya gak dihitung ke batas jamnya. **Retry now** mencoba saat itu juga, **Stop**
mengakhirinya. Setelah sehari, misinya bertanya ke kamu.

Selama tertahan gak ada yang diminta dari kamu, jadi ia gak ada di Needs you: di board ia tetap di **Working** dengan
tanda **Held up**, dan kartu serta halamannya bilang kapan percobaan berikutnya ("It tries again by itself in 43 min").
Misi yang sempat bekerja lagi setelah satu percobaan lalu tertahan lagi, seperti misi di paket yang punya batas tiap
beberapa jam, memberi tahu kamu lagi dan mulai lagi dari 2 menit.

## Mem-pause misi

Misi yang sedang jalan atau masih antre bisa di-pause (0.8.41): **Pause** di halamannya, `/mission pause <id>` di
chatnya, atau `nouride mission pause <id>`. Gilirannya yang sedang jalan dipotong dan job-job latar belakangnya
dihentikan, sama seperti waktu kena batas. Gak ada yang hilang: checklist, folder dan kerjanya sejauh ini disimpan, dan
agent-nya bebas mengerjakan yang lain. Misi yang di-pause di sebuah repo tetap memegang repo itu, jadi misi lain di
repo yang sama menunggu sampai ia lanjut atau dihentikan.

Ia tetap di-pause selama yang kamu mau. Waktu selama di-pause gak dihitung ke batas mana pun, dan kamu gak diingatkan
soal itu. **Resume** di halamannya atau di kartunya di Needs you, tombol **Resume** di bawah notifikasinya, atau
`/mission continue <id>`, membuatnya lanjut dari checklist-nya; misi yang di-pause waktu masih antre kembali masuk
antrean. **Stop** mengakhirinya.

Siapa pun yang boleh menghentikan misi boleh mem-pause-nya. Orchestrator bisa mem-pause misi agent mana pun kalau kamu
memintanya, dan cuma bisa melanjutkan misi yang ia pause sendiri: misi yang kamu pause, kamu yang melanjutkan. Misi
yang sedang dicek, yang sudah menunggu kamu, dan draft gak bisa di-pause, karena gak ada yang sedang jalan di situ.

## Satu setelah yang lain

Draft bisa disuruh mulai setelah misi lain (0.8.64): **Starts after** di form draft-nya, pilihan di antara misimu yang
masih terbuka, atau draft agent yang menyebut misi yang ia ikuti. Begitu kamu memulainya, ia **antre, belum jalan**: gak
memakai giliran, gak memegang slot dan gak membuat folder, dan notifikasinya, kartunya dan halamannya menyebut nama misi
yang ia tunggu ("waits for The gate"). Halamannya menautkan misi yang ia ikuti.

Kalau misi itu berakhir **done**, ia mulai sendiri, dan notifikasi mulainya bilang misi pertama sudah selesai. Kalau
misi itu **gagal atau dihentikan**, atau dihapus, ia gak mulai: kamu ditanya sekali, dengan **Start it anyway** dan
**Drop it**, karena kerja yang butuh misi pertama kemungkinan salah tanpanya. Kalau tetap dimulai, ia gak mengikuti apa
pun lagi dan mulai seperti misi biasa; `/mission continue <id>` sama saja, `/mission stop <id>` membuangnya.

Misi gak bisa mengikuti dirinya sendiri, misi yang mengikutinya, atau misi yang berakhir gagal atau dihentikan; misi yang
mengikuti misi yang sudah selesai langsung mulai. Ia mengikuti satu misi: beberapa bagian dari satu kerjaan tetap
dibagikan oleh misi induknya, dan bagian yang dibagikan dari dalam sebuah misi gak mengikuti apa pun.

## Pertanyaannya

Kalau mentok di hal yang mungkin diketahui agent kamu yang lain, misi bertanya ke agent itu dulu, dan baru ke kamu kalau
belum terjawab juga (0.8.74). Yang memang keputusan kamu langsung ditanyakan ke kamu: izin, biaya, data orang, rilis.

Misi bertanya lewat pertanyaannya sendiri, bukan lewat pesan yang ia kirim. Pertanyaan sampai ke chat tempat misi itu
melapor, dengan satu tombol per pilihan, dan dijawab di sana dengan kata-katamu sendiri, dengan tombol, dengan
`/mission answer <id> <jawaban>`, di halaman misinya, atau dengan bilang ke agent-nya. Agent menaruh yang perlu ia tahu di
baris pertama dan penjelasannya sesudahnya (0.8.73). Di halamannya kamu bisa memilih satu pilihan dan menambahkan kata-kata,
dan jawaban untuk pertanyaan yang sudah bukan yang terbuka ditolak di sana, dengan alasannya, bukan dipakai untuk
pertanyaan berikutnya. Kalau dijawab di luar chat itu, pertanyaan di sana menampilkan jawabannya dan tombolnya hilang
(0.8.74).

Pesan yang dikirim misi sendiri tetap pesan biasa, dan jawaban atas pesan itu gak kembali ke misinya. Karena itu chat
tempat misi melapor ada di urutan pertama daftar chat yang bisa dikirimi agent, dan ditandai sebagai milik misi itu
(0.8.39), dan percakapan yang dipakai misi untuk kerjanya sendiri bukan chat yang bisa dikirimi apa pun.

## Approval

Misi gak berhenti di satu pertanyaan. Panggilan yang butuh approval kamu **diparkir**: promptnya datang ke chat kamu,
misi jalan terus dengan apa pun yang gak bergantung padanya, dan jawaban kamu (kapan pun dalam sehari) jadi giliran
berikutnya. Ia menunggu kamu begitu satu giliran gak menyelesaikan satu langkah pun (mengecek approval bukan kemajuan), dan misi
yang berakhir menarik apa yang ia parkir. Ia jalan di level approval kamu, atas nama kamu.

Pertanyaan soal sebuah perintah punya satu tombol lagi, **Approve similar from this mission**: ya untuk perintah ini dan
yang sejenis, khusus misi itu, sampai misinya berakhir. Pertanyaannya bilang apa saja yang tercakup: misalnya `bun test`
untuk file lain mana pun, atau semua perintah yang cuma membaca. Mulai 0.8.74 ini berlaku untuk satu baris utuh, jadi
`cd site && bun test a.test.ts | tail` adalah ya yang sama dengan `bun test b.test.ts` di sana. Perintah di belakang sebuah
`export` tercakup di belakang `export` yang sama itu, bukan kalau berdiri sendiri. Di baris yang berisi perintah lain,
perintah yang menghapus, mengirim atau memasang sesuatu cuma tercakup persis seperti yang tertulis, dan baris yang berisi
variabel, loop atau file yang ditulisi ditanyakan setiap kali. Ya yang sama juga menjawab pertanyaan sejenis dari misi itu
yang sudah menunggu, dan menyebut ada berapa.

## Batas

| | Default | Yang dibatasi |
|---|---|---|
| `per_agent` | 1 | misi yang bekerja bersamaan untuk satu agent, sebanyak yang kamu isi; yang sedang dicek tidak dihitung, karena pemeriksanya bukan agent itu. Tiap agent bisa punya angkanya sendiri |
| `max_running` | sesuai kemampuan mesin, 1 sampai 4 | misi yang jalan bersamaan di box |
| `limit_hours` | 12 | jam kerja; waktu menunggu kamu gak dihitung |
| `limit_turns` | 2.500 | giliran (tiap giliran sampai `max_tool_iterations` langkah), termasuk milik pemeriksa dan cek yang gagal |
| `limit_tokens` | 250.000.000 | token input dan output, termasuk milik pemeriksa |

Semuanya ada di `[missions]` di `config.toml`, dan di **Limits** pada halaman Missions di dashboard, tanpa restart. Misi mengambil batasnya saat dibuat: perubahan
berlaku untuk misi yang dimulai atau dibuat draft-nya setelah itu. Misi yang menunggu kamu gak memakai slot; yang
berikutnya menunggu di antrean dan bilang sedang menunggu apa. Begitu kamu menjawabnya, ia langsung lanjut, juga kalau
semua slot sudah dipakai misi lain: sampai salah satunya selesai atau menunggu, yang bekerja satu lebih banyak dari
angkanya. Sebelum 0.8.46 tiga batas itu 8 jam, 100 giliran dan
100.000.000 token, dan sebelum 0.8.73 gilirannya 250, maksimal 1.000. Nilai yang kamu isi sendiri tetap dipakai.

**Batas milik satu misi** (0.8.46) gak mengubah setelan di atas. Agent mengisinya di draft (`limit_hours`,
`limit_turns`, `limit_tokens`), masing-masing dalam rentang yang boleh untuk setelannya (seperempat jam sampai 168
jam, 1 sampai 100.000 giliran, 100.000 token atau lebih), dan draft menunjukkannya ke kamu sebelum kamu mulai. Untuk
misi yang kamu buat sendiri, kamu mengisinya di form New mission (0.8.47), baik disimpan ke backlog maupun langsung
dijalankan, dan mengubahnya di form draft: **Hours**, **Turns** dan **Tokens**, dalam juta. Bagian kerja yang diserahkan sebuah misi
ke agent lain, dan langkah misi di sebuah automation, mulai tanpa ada yang bilang ya, jadi tetap memakai setelan. Misi
yang ditinggal sebuah automation sebagai draft juga memakai setelan, dan kamu mengubahnya di form draft-nya sebelum
memulainya.

**Batas misi yang sudah jalan** (0.8.73) diubah di halamannya: **Change limits**, di kanan tab-nya (di HP, ikon
penggeser di situ), selama misi itu antre, jalan, dijeda atau menunggu. Angka barunya berlaku sejak pengecekan batas
berikutnya, dan giliran yang sedang jalan gak diputus. Angka yang sama dengan atau di bawah yang sudah terpakai ditolak,
dengan keterangan minimal berapa. Misi yang menunggu di batasnya lanjut sendiri begitu gak ada batas yang masih kena,
jadi gak perlu menekan apa pun lagi; **Continue** tetap menambah sebesar setelannya. Misi yang dikerjakan coding CLI gak
punya **Turns** di situ, karena gak ada batas giliran untuknya. Cuma kamu atau admin yang bisa: agent gak bisa mengubah
batas misi yang sudah mulai, termasuk misinya sendiri.

**Jumlah misi bersamaan untuk satu agent** diatur di halaman Settings agent itu, **Missions at once**, atau
`[missions] per_agent` di `config.toml` miliknya sendiri: tiga untuk agent yang mengerjakan pekerjaan panjang, satu
untuk yang lain. Isinya bilangan bulat berapa pun mulai dari 1 (sebelum 0.8.73 maksimal 4). Kamu juga bisa memintanya
ke orchestrator di chat (0.8.73): dia
[bertanya dulu sebelum menyimpannya](/id/docs/manual/approvals/#saat-agent-minta-mengubah-setelan). `max_running` milik
box tetap membatasi semuanya. Kalau angkanya lebih kecil, halaman itu bilang berapa yang jalan dan memberi tautan ke
**Limits**, tempat menaikkannya lewat **On this server**. Dua misi di satu repo tetap bergantian, berapa pun angkanya:
mereka bisa saling menimpa file.

Kalau `max_running` gak diisi, nilainya ikut mesin: satu untuk tiap core selain satu, dan satu untuk tiap GiB memori
yang boleh dipakai perintah agent, diambil yang lebih kecil, minimal 1 dan maksimal 4, dan gak pernah lebih dari yang
bisa dijalankan agent-agentnya sekaligus. Box 4 core 2 GB menjalankan 1, 4 core 4 GB menjalankan 2, 6 core 8 GB
menjalankan 4. Isi sendiri kalau mau lebih, sampai sebanyak semua agent. Angka di atas kemampuan mesin tetap disimpan,
dengan peringatan di sebelahnya (0.8.73): dengan misi sebanyak itu, mesin bisa melambat atau kehabisan memori. Di form
Limits, kotak yang kosong berarti default-nya, yang tampil abu-abu, dan kedua angka bisa dinaikkan dalam sekali simpan;
**Back to defaults** mengosongkan semuanya.

Kalau satu batas tercapai, job-job misi dihentikan dan ia bertanya: `/mission continue <id>` menaikkan batas yang
tercapai sebesar setelannya, dihitung dari posisinya sekarang (`limit_tokens` token lagi setelah batas token), dan
batas lain tetap; `/mission stop <id>` mengakhirinya. Gak dijawab seminggu, ia berakhir.

## Setelah restart

Misi yang sedang jalan lanjut dari halamannya, selama apa pun daemon mati. Kalau restart memotong sebuah panggilan di
tengah jalan, sejak 0.8.73 restart yang direncanakan juga, bukan cuma crash, misi diberi tahu yang mana: yang cuma
membaca dijalankan lagi kalau perlu; yang mungkin sudah mengubah sesuatu dicek dulu sebelum diulang; yang ditanyakan
approval (hapus, kirim) gak diulang, dan misi menunggu kamu. Misi yang terus mati di setiap restart tanpa satu langkah
pun selesai akan berhenti.

## Folder, file, dan memorinya

Setiap misi dapat folder di bawah folder privat agent-nya, dihapus seminggu setelah misi berakhir. Kalau dimulai dengan
`workdir` (folder atau repositori yang sudah ada), ia bekerja di sana, atau di repositori git di worktree-nya sendiri
(lihat di bawah), dan folder yang diberikan itu gak pernah dihapus.

**Folder milik misi itu meja kerja, bukan tempat menyimpan (0.8.55).** Folder itu dihapus seminggu setelah misi
berakhir beserta apa pun isinya, dan apa yang dijalankan dari sana dihentikan saat misi berakhir. Yang mau disimpan
harus keluar dari sana sebelum misi berakhir, dan agent diberi tahu ke mana tiap hal pergi: kode lewat commit ke
branch misi, hasil sebagai berkas yang diserahkan saat misi berakhir, berkas atau alat yang akan dipakai lagi ke
foldernya sendiri di luar `missions/` atau ke folder bersama, hal yang perlu diingat ke memorinya. Program yang harus
terus berjalan bukan urusan misi: itu dipasang sebagai layanan di mesinnya. Kalau misi berakhir dengan berkas yang
belum di-commit, notifikasinya menyebut berkas itu dan hari foldernya dihapus: minta agent meng-commit yang perlu
disimpan sebelum hari itu. Sebelum 0.8.55 folder seperti itu ditahan selamanya, dan begitulah beberapa berkas hasil
generate bisa memakan bergiga-giga; folder yang ditahan dari masa itu punya waktu seminggu sejak pertama kali jalan di
0.8.55, dan chat misinya diberi tahu sekali berkas apa isinya dan harinya. Kalau disk hampir penuh, folder dihapus sejam setelah misinya berakhir, dan hanya
kalau gak ada yang belum di-commit di dalamnya. Folder yang misinya sudah gak tercatat sama sekali dihapus setelah
seminggu gak disentuh (0.8.36). Waktu misi berakhir, ia dicatat sekali di memori agent-nya, dari laporannya.

Misi punya percakapan sendiri, bukan percakapanmu: `/new`, `/reset` atau menghapus chat tempat ia dimulai gak
menghentikannya, dan ia tetap melapor ke sana. Percakapan itu ada di halaman misinya, bukan di daftar Chat. Setelah
berakhir, misi disimpan selama percakapan disimpan, `[retention] session_days` (30 hari), lalu dihapus; misi yang
masih berjalan gak pernah dihapus, selama apa pun ia berjalan.

Semua yang dikabarkan misi ke chat-nya dikirim atas nama agent-nya: ia antre atau mulai, sudah sampai mana, hampir
kena batas, butuh apa dari kamu, lanjut lagi, selesai, dengan hasilnya. Agent di chat itu membaca kabar yang sama
bersama pesanmu berikutnya di sana (0.8.42), sekali, persis seperti yang kamu baca: apa pun yang dikabarkan sejak ia
terakhir menjawabmu di sana. Sebelumnya ia hanya tahu pernah memulai misi, dan bisa menjawab bahwa misi yang sudah
selesai masih berjalan. Dari baris progres sebuah misi ia membaca yang terbaru. Setelah `/new` ia mulai dari nol,
seperti hal lainnya, dan bisa melihat daftar misinya sendiri.

Saat misi berakhir, yang sedang dijalankannya ikut berakhir: job latar belakangnya, dan (0.8.42) apa pun yang
dimulai salah satu perintahnya tanpa ditunggu, misalnya worker build yang tertinggal. Masing-masing diminta berhenti
dan, sesaat kemudian, dihentikan, lalu chat-nya diberi tahu apa yang dihentikan. Program yang memisahkan diri dari
perintah milik Nouride sendiri, yaitu daemon di sesinya sendiri, tidak terlihat di sana dan tetap jalan. Supaya sesuatu
tetap hidup setelah misi selesai, pasang sebagai layanan di mesinnya: container, atau service sistem.

Agent di coding CLI menjalankan perintahnya dari shell CLI itu sendiri, jadi Nouride gak memegang satu pun
perintahnya. Sejak 0.8.43 yang dimulai misi seperti itu tetap diikuti: proses yang melayani sesi misi itu ditaruh
di kelompoknya sendiri, dan saat misi berakhir dan sesinya ditutup, apa pun yang dimulai sebuah perintahnya tanpa
ditunggu ikut dihentikan bersama yang lain, dalam pemberitahuan yang sama. Sejak 0.8.55 itu termasuk yang memisahkan
diri, misalnya daemon milik build atau server adb sebuah HP: dulu program seperti itu dibiarkan jalan dan disebut
namanya, dan satu pernah bertahan berhari-hari di folder misi yang sudah lama selesai. Ia dibiarkan, dan disebut
namanya, hanya kalau process group-nya dipakai bersama sesuatu di luar misi. Ini butuh instalasi yang service-nya menyerahkan control
group-nya, seperti instalasi systemd; di container, dan di tempat lain, perintah coding CLI gak diikuti, dan yang
ditinggalkannya dibiarkan. CLI yang melayani semua sesinya dari satu proses juga gak diikuti: di sana gak ada yang
milik satu misi saja.

Di dalam misi, agent bisa menyerahkan satu bagian terpisah ke agent lain sebagai misi tersendiri (satu tingkat, gak
lebih dalam), dan diberi tahu bagaimana hasilnya. Misinya menunggu selama bagian itu belum selesai, jadi misi itu gak
dihitung terhadap bagiannya: bagian itu mulai di sampingnya, juga kalau diserahkan ke agent yang sama dengan
`per_agent` 1.

## Di dalam repo

Misi yang `workdir`-nya ada di repositori git, di box yang cukup lega, kerja di worktree-nya sendiri:
`workspace/private/<agent>/missions/<id>/worktree`, di branch `mission/<id>`, dibuat dari commit terakhir repositori
itu. Cukup lega artinya perintah agent kebagian 512 MiB, sama seperti kebutuhan agent eksternal, dan disk yang kosong
dua kali ukuran file repositori yang ter-checkout. Yang belum di-commit gak diambil dan gak disentuh, jadi commit dulu
apa yang mau dijadikan titik mulai misi. Dengan begitu dua misi di repositori yang sama bisa kerja berdampingan.

Halaman misi menyebut branch-nya, dan notifikasi yang berupa kata-kata juga. Merge atau push
branch itu keputusan agent, lewat approval gate seperti push lainnya. Seminggu setelah misi berakhir, folder-nya dihapus
beserta worktree di dalamnya dan apa pun yang belum di-commit di sana, yang disebut di notifikasi akhir misinya
(0.8.55). Branch-nya tetap ada di repositori.

Kalau box gak cukup lega, misi kerja di folder yang diberikan, dan satu repositori dikerjakan satu misi dalam satu
waktu: yang berikutnya menunggu di antrean dan bilang misi mana yang ditunggunya. Misi yang sedang menunggu kamu tetap
memegang repositori-nya.

Di misi yang kerja di worktree, `delegate` dengan `isolated` memberi tiap helper worktree dari worktree misi itu, di
branch sendiri, `mission/<id>-helper-<n>`; hasilnya menyebut branch-branch itu, untuk di-merge oleh misinya. Di luar
itu, `isolated` ditolak.

## Perintah

| Di chat | |
|---|---|
| `/mission <tujuan>` | agent yang kamu sapa membuat draft dari tujuanmu; jalan setelah kamu memulainya |
| `/mission` | yang jalan dan menunggu di sini, yang butuh kamu paling atas |
| `/mission stop <id>` | akhiri |
| `/mission pause <id>` | tahan di tempatnya: gilirannya dipotong, job-nya dihentikan, kerjanya disimpan |
| `/mission continue <id> [catatan]` | lanjut melewati batas, keluar dari macet atau setelah di-pause; membuka lagi yang sudah berakhir, dengan apa yang kurang (0.8.73); tetap memulai misi yang misi pertamanya gak berakhir done |
| `/mission accept <id>` | mulai sebuah draft; di misi yang menunggu apa pun, terima apa adanya |
| `/mission accept <id> --outside "<di mana>"` | tutup sebagai selesai lewat jalan lain, cek-nya gak dijalankan |
| `/mission answer <id> <jawaban>` | jawab pertanyaannya; `agree` atau `refuse` kalau ia mau mengganti sebuah cek |
| `/mission tell <id> <pesan>` | sampaikan sesuatu saat ia bekerja, dengan gambar atau file kalau perlu; dibaca sebelum langkah berikutnya lalu diikuti, bukan tujuan baru |

Id-nya yang pendek seperti di notifikasi, `msn_3f2a91`. Di grup, orang yang memulai misi atau admin yang bisa
mengaturnya. Dari shell: `nouride mission [list|show|stop|continue|accept|answer|tell]`.
