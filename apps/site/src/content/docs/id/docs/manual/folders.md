---
title: Folder kerja agent
description: Beri agent satu folder kamu untuk dibaca dan ditulis, atau cuma dibaca, dalam satu langkah, dan bagaimana ia memintanya sendiri.
---

Setiap agent punya folder sendiri, dan workspace bersama tempat semua agent menyerahkan hasil kerja. Untuk
mengerjakan salah satu project kamu, ia butuh folder project itu juga. Kamu memberikannya dalam satu langkah, dan
agent yang menemui folder yang gak bisa dibukanya akan memintanya ke kamu, sekali.

## Beri agent sebuah folder

Di dashboard: **Agents → agent-nya → Workspace → Folders → Add a folder**. Pilih folder di browser, atau tempel
path-nya, pilih **Read and write** atau **Read only**, lalu tekan **Add**. Dari lebar tablet ke atas ia terbuka sebagai
dialog di tengah halaman, dan di ponsel sebagai sheet dari bawah; daftar folder bergulir di dalamnya, jadi **Add**
tetap terlihat. Kalau sudah selesai, ia bilang begitu dalam satu baris: "Nouva can read and write /home/you/projects."

Dari terminal:

```bash
nouride agent folder add nouva /home/you/projects            # read and write
nouride agent folder add nouva /home/you/photos --read-only  # read, never write
nouride agent folder list nouva
nouride agent folder rm nouva /home/you/photos
```

Agent baru bisa langsung diberi folder project-nya saat dibuat: New Agent bertanya "A project folder for it?
(optional)", begitu juga `nouride setup` (atau `nouride setup --folder <path>`).

Tiap folder di card menampilkan statusnya: **Ready**, atau satu kalimat yang bilang apa yang menghalangi, beserta
satu jalan keluarnya. Kalau agent-nya gak lagi diizinkan masuk, **Fix** mengizinkannya lagi. **Remove** mengambil
folder itu kembali, berikut hak aksesnya.

## Saat agent memintanya

Agent yang butuh folder di luar miliknya akan memintanya, bukan menulis instruksi untuk kamu. Tool file-nya meminta
sendiri saat ditolak di sebuah folder; perintah yang dijalankannya meminta lewat tool `folder`. Kamu mendapat satu
pertanyaan, untuk foldernya (root repository kalau path-nya ada di dalam salah satunya), bukan satu per file:

> Nouva asks to read and write /home/you/projects.

**Allow** (**Approve** di chat) memberikan folder yang disebut pertanyaannya dan gak lebih, dan agent melanjutkan apa
yang tadi dikerjakannya. Berlakunya seterusnya: folder itu ada di card sejak saat itu, dan **Remove** mengambilnya
kembali. **Deny** diingat selama percakapan: gak ditanyakan lagi di sana. Pertanyaannya datang ke mana pun approval
menjangkau kamu: tombol di chat, approval di dashboard, halaman sebuah mission. Ia ditanyakan di setiap level approval,
`trusted` juga, dan cuma admin yang menjawabnya, karena agent yang meminta folder sedang memperluas jangkauannya
sendiri. Admin yang menambahkan satu dari card atau CLI gak ditanya lagi.

## Apa yang berubah saat folder diberikan

Di instalasi Linux dari installer, tiap agent menjalankan perintahnya sebagai user-nya sendiri, `nr-<agent>`, dengan
nomor sendiri yang gak pernah dikasih ke apa pun lagi: dari 65536 sampai 99999, atau, di container yang cuma dikasih
65536 id (LXC unprivileged), dari 60706 sampai 61183, yaitu total 478 agent sepanjang umur mesin itu. Lewat dari itu,
perintah agent baru ditolak dengan "no number is left in 60706..=61183 for another agent's user". Menambahkan folder
mengizinkan user itu masuk, dan gak ada yang lain yang berubah:

- user agent mendapat read dan write (atau read) pada folder itu dan apa yang kamu miliki di dalamnya, begitu juga
  untuk apa yang dibuat di dalamnya nanti;
- folder di atasnya yang menutup akses orang lain (home yang `0750`, seperti di Ubuntu) tetap bisa dilewati agent:
  ia gak bisa melihat isi folder itu, dan membuka file di sana cuma lewat namanya dan cuma kalau hak file itu sendiri
  membolehkan siapa saja membacanya, seperti siapa pun bisa di home yang `0755`;
- apa yang dibuat agent di sana tetap bisa kamu edit;
- user Nouride sendiri boleh membaca di sana juga, seperti tool file-nya: apa yang mereka tulis ditulis sebagai
  agent;
- gak ada file kamu yang berganti owner, group, atau hak yang dimiliki kamu, group kamu dan orang lain. `ls -l`
  menampilkan mask ACL di kolom group, seperti untuk file apa pun yang punya ACL;
- apa yang dibuat di folder itu nanti gak lebih terbuka untuk group kamu dan orang lain daripada yang dibiarkan umask
  sistem (`/etc/login.defs`): umask shell kamu sendiri yang lebih ketat bukan yang dibaca default ACL.

Ini dilakukan dengan ACL, oleh root helper Nouride (`nouride-run`), yang memutuskan sendiri apa yang ia berikan:
path diselesaikan dulu, jadi link gak bisa mengarahkannya ke tempat lain, dan ia menolak, masing-masing dalam satu
kalimat:

- `/`, folder sistem (`/etc`, `/usr`, `/root`, `/tmp`…), dan `/home`, `/srv`, `/mnt`, `/opt`, `/var` itu sendiri;
- seluruh home, `/home/you`: sebut folder di dalamnya yang dibutuhkan agent;
- folder yang bukan milik seseorang: milik root, akun sistem, user Nouride sendiri, atau agent lain;
- folder berisi key (`.ssh`, `.gnupg`, `.aws`, `.kube`, `.docker`, `.config/gh`, password store);
- folder tersembunyi di puncak sebuah home (`~/.config`, `~/.local`, `~/.cargo`…) dan `~/bin`, beserta isinya: di
  situ ada apa yang berjalan sebagai orang itu, setting-nya, hook-nya, dan apa yang ada di `PATH`-nya. Project yang
  disimpan di situ juga ditolak: dotfiles di `~/.dotfiles`, setup editor di `~/.vim` atau `~/.emacs.d`, script di
  `~/bin`. Supaya agent bisa mengerjakannya, kasih dia clone di tempat lain (`git clone ~/.dotfiles ~/projects/dotfiles`)
  lalu bawa sendiri perubahannya kembali, setelah kamu baca dulu: apa yang ada di folder-folder itu berjalan sebagai
  kamu;
- `.nouride` milik Nouride sendiri, dan folder yang memuatnya. Itu termasuk folder pribadi agent lain: yang dikerjakan
  agent bersama-sama ditaruh di workspace bersama, dan file atau sign-in milik agent lain
  [diminta sebagai salinan](/id/docs/manual/sign-ins/);
- folder di dalam folder yang sudah dimiliki agent, dan folder yang melingkupi folder yang boleh ditulisnya
  sementara kamu cuma memberi hak baca;
- filesystem yang gak menyimpan ACL (beberapa flash disk USB dan network share): Nouride gak pernah mengubah siapa
  pemilik file kamu untuk menyiasatinya.

File di dalam folder yang milik orang lain, folder berisi key di dalamnya, dan mount di dalamnya dibiarkan apa
adanya. Menghapus sebuah folder, atau menghapus agent-nya, mengambil kembali persis apa yang diberikan.

**Folder yang dipindah atau diganti namanya.** Helper mengenali folder yang ia berikan dari apa folder itu (drive-nya,
inode-nya, dan kapan folder itu dibuat), bukan cuma dari path-nya, jadi hak agent gak tertinggal di folder yang kamu
pindahkan. Barisnya bilang "/home/you/projects is not where Nouva was let into it: moved, renamed or deleted. Remove
looks for where it went." **Remove** mencarinya di drive yang sama, di home kamu (atau dari puncak drive tempatnya),
selama beberapa detik, lalu mengambilnya kembali di tempatnya sekarang. Kalau gak ketemu, gak ada yang berubah, dan
barisnya bertanya di mana folder itu sekarang, atau apakah sudah dihapus. Dari terminal:

```bash
nouride agent folder rm nouva /home/you/projects --now-at /home/you/archive/projects
nouride agent folder rm nouva /home/you/projects --gone    # sudah dihapus
```

Folder itu diambil kembali cuma di tempat folder yang sama persis: folder lain yang disebut di sana ditolak. Agent yang
punya folder yang dipindah dan belum diambil kembali gak bisa dihapus sampai Remove mengambilnya kembali.

**Folder di drive yang lagi gak terhubung** (NAS atau disk USB yang dicabut) gak dibilang dipindah: barisnya bilang
folder itu "is on a drive that is not connected now", dan **Remove** serta `nouride agent folder rm` bilang untuk
menyambungkan drive-nya lalu menekan Remove lagi. Disk yang dicolok lagi di port lain, atau share yang di-mount lagi,
tetap drive yang sama: helper mengenali disk dari UUID-nya dan share dari sumber mount-nya. Folder itu gak bisa dibilang
sudah dihapus selama drive-nya gak ada, dan agent-nya gak bisa dihapus sampai folder itu diambil kembali: begitu
drive-nya balik, hak agent itu ikut balik.

Drive yang gak bakal balik lagi (rusak, atau sudah di-wipe) bisa dibilang hilang untuk selamanya: setelah Remove bilang
drive-nya gak terhubung, barisnya menawarkan **The drive is gone for good**, dan dari terminal:

```bash
nouride agent folder rm nouva /mnt/usb/photos --drive-gone
```

Barisnya hilang, dan agent-nya bisa dihapus. Bilang begitu cuma untuk drive yang memang sudah gak ada: drive yang
ternyata balik lagi masih membawa hak agent itu di folder tersebut, dan barisnya muncul lagi untuk di-Remove saat itu.
Ditolak selama drive-nya terhubung.

Helper cuma menjawab user Nouride sendiri dan root, dan ia gak bisa melihat siapa yang menjawab sebuah approval:
pertanyaannya diajukan oleh daemon. Jadi daemon yang sudah diambil alih orang bisa mengizinkan agent masuk ke folder
milik seseorang mana pun yang gak ditolak di halaman ini, tapi gak pernah ke milik root atau sistem.

**Folder di luar `/home` dan milik Nouride sendiri.** Service cuma menulis di `/home` dan instalasinya sendiri;
untuk folder di tempat lain, misalnya `/srv/data`, helper membukanya untuk service, dan Nouride restart sekali,
saat gak ada yang berjalan, supaya melihatnya. Kamu diberi tahu sebelum itu terjadi: "Nouride restarts once to open
/srv/data, when nothing is running (about 10 s)." Membaca gak butuh restart.

## Di Mac

Agent jalan sebagai user kamu sendiri, jadi folder langsung siap begitu ditambahkan. macOS menahan proses di
background dari Documents, Desktop, Downloads dan iCloud Drive apa pun hak aksesnya. Untuk folder di sana, card-nya
bilang:

> macOS keeps Documents from apps in the background. System Settings → Privacy & Security → Full Disk Access → turn on Nouride, then press Check.

## Di Docker

Di dalam container-nya, Nouride cuma melihat apa yang kamu mount. Untuk folder mesin yang gak di-mount, card-nya
menampilkan satu baris yang me-mount-nya:

> This folder is not inside Nouride's container. Start it with `-v /srv/data:/srv/data`, then add it here.

## Di config agent

Card dan perintahnya menulis `config.toml` agent:

```toml
[workspace]
roots = ["/home/you/projects"]          # read and write
read_only_roots = ["/home/you/photos"]  # read only
```

Baris yang ditulis tangan di sana ditampilkan di card beserta statusnya; kalau user agent-nya belum diizinkan masuk,
**Fix** melakukannya. Setelah update dari dashboard, root helper dan unit service masih milik rilis sebelumnya sampai
installer dijalankan lagi: card bilang begitu kalau itu yang menghalangi.
