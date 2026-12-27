---
title: Nouride Pro
description: Apa yang ditambahkan Pro ke Community, cara install Community jadi Pro, dan cara memindahkan lisensinya ke mesin lain.
---

Nouride Pro dibuat untuk keluarga atau tim yang memakai satu Nouride bersama. Pro datang dengan lisensi yang dijual di
Nouverse Vault, dan install Community jadi Pro dari dashboard-nya sendiri, di **System**, lalu **License**. Semua yang
ada di dalamnya tetap.

## Yang ditambahkan Pro

| | Community | Pro |
|---|---|---|
| Akun di dashboard | Satu | Satu untuk tiap orang, dengan nama dan password sendiri |
| Yang dilihat sebuah akun | Semuanya | Chat, automation, dan misi miliknya sendiri. Admin bisa melihat milik semua orang |
| Peran | Gak ada | Admin, operator, atau viewer, untuk tiap akun |
| [Masuk dengan Nouverse](/id/docs/deployment/sign-in/) | Gak ada | Ada, di install yang terdaftar di Nouverse |

Selain itu keduanya sama: para agent, semua aplikasi chat, memori, automation, misi, dan
[gateway Nougate](/id/docs/providers/nougate/). Nouride Cloud dan Nouride Box sudah menjalankan Pro, jadi halaman
License di sana gak menawarkan apa-apa.

## Mendapatkan Pro

Masuk ke dashboard sebagai admin, lalu buka **System** dan **License**. Di sana Community dan Pro bersebelahan, lengkap
dengan isi dan harganya masing-masing.

1. Tekan **Get Pro in the Vault**. Nouride Pro terbuka di Nouverse Vault, di tab baru. Beli pakai akun Nouverse-mu.
2. Nouverse lalu bertanya apakah lisensinya dipasang di Nouride ini. Ia menyebut nama mesinnya dan menampilkan sebuah
   kode, dan halaman License menampilkan kode yang sama. Cocokkan keduanya, lalu tekan yes.

Gak ada yang perlu diketik atau disalin. Halaman License lanjut sendiri.

Setelah itu Community berganti jadi Pro. Ia mengunduh Pro, memeriksa bahwa Nouverse yang menandatanganinya, memasangnya,
dan restart sekali, saat gak ada yang sedang jalan. Agent, chat, file, dan pengaturanmu tetap, dan kamu masuk seperti
sebelumnya. Kalau Pro gak mau start, Community kembali sendiri dan halaman License bilang begitu.

Kalau Pro gak bisa jalan di mesinmu, halamannya bilang kenapa di tempat tombolnya:
[Kalau halamannya gak bisa](#kalau-halamannya-gak-bisa).

### Berapa harganya, dan apa itu NOU

Kamu bayar sekali, untuk satu mesin. Halamannya menulis harganya dalam NOU, lalu dalam dolar AS dan rupiah, misalnya
`500 NOU · $50 or Rp500.000`. Tekan **NOU** di sampingnya untuk membaca apa itu:

- **NOU adalah kredit Nouverse.** Kamu mengisinya di Nouverse, lalu memakainya untuk membayar apa pun di sana.
- **10 NOU harganya $1, atau Rp10.000.** Ini harga per wilayah: harga rupiahnya ditetapkan untuk Indonesia dan gak
  mengikuti kurs.
- **Kredit yang kamu beli gak kedaluwarsa** selama akunmu aktif. Saat membayar bisa ada tambahan biaya pembayaran.

Selengkapnya ada di [halaman Nouverse tentang NOU](https://www.nouverse.com/credits).

## Memakai lisensi yang sudah kamu punya

Tekan **I have a license, connect it**. Nouverse terbuka di tab baru dan bertanya soal mesin ini. Masuk dengan akun yang
punya lisensinya, cocokkan nama mesin dan kodenya dengan halaman License, lalu tekan yes.

- **Yang dipakai adalah lisensi yang belum ada di mesin mana pun.** Kamu bisa punya beberapa, satu untuk tiap mesin.
- **Kalau semuanya sudah terpakai, kamu memilih**: beli satu lagi, atau pindahkan satu ke sini dari mesin lain.
  [Apa akibatnya di mesin itu](#memindahkannya-ke-mesin-lain).
- **Di HP-mu atau komputer lain**: buka `app.nouverse.tech/connect` di sana, lalu ketik kodenya. Halaman License
  menampilkan keduanya.

Kodenya berlaku setengah jam. Begitu halaman Nouverse kamu buka dan kamu sudah masuk, waktunya jadi sehari, jadi
pembayaran yang agak lama gak masalah.

**Tekan yes hanya di halaman yang kamu buka sendiri.** Nouverse gak pernah mengirimimu link ke halaman itu. Yes di link
kiriman orang lain akan memasang lisensimu di mesin mereka.

**Use a license code instead**, di bagian bawah halamannya, untuk perangkat yang gak bisa membuka Nouverse. Di Library-mu,
tekan **Get a code** pada lisensinya, lalu ketik kodenya di halaman License. Satu kode bisa dipakai sekali, selama tujuh
hari.

Pro yang belum punya lisensi memasangnya dengan cara yang sama. Gak ada yang berganti dan gak ada yang restart: lisensi
itulah yang membawa update Pro kepadanya.

**Di mesin yang belum punya Nouride**, beli di [Nouverse Vault](https://app.nouverse.tech/vault), lalu pakai perintah
yang ditampilkan Library-mu di samping kodenya. Jalankan di mesin itu, Linux atau Mac, dan ia memasang Pro berikut
lisensinya.

## Memindahkannya ke mesin lain

Satu lisensi dipakai di satu mesin pada satu waktu. Ada dua cara memakainya di mesin lain:

- **Dari mesin yang lain itu**, buka halaman License-nya dan tekan **I have a license, connect it**. Kalau gak ada lisensi
  yang bebas, Nouverse bertanya mau dipindahkan dari mesin mana, dan bilang apa akibatnya di sana.
- **Dari Library-mu**, tekan **Move to another machine** pada lisensinya. Kamu mendapat kode untuk mesin yang lain.

Satu lisensi bisa dipindahkan sampai 3 kali dalam 3 bulan. Setiap kali sebelum memindahkan, Nouverse menyebut sisanya, dan
kalau sudah habis, tanggal kamu bisa memindahkannya lagi. Kalau mesinnya rusak dan kamu gak bisa menunggu, tulis ke
`contact@nouverse.tech`.

**Mesin yang ditinggalkan kembali ke satu akun.** Pro mati sendiri di sana, dalam waktu sekitar satu jam (0.8.73):

- Cuma admin pertama yang bisa masuk. Yang lain membaca di halaman masuk bahwa Pro mati, dan untuk bertanya ke admin itu.
- Akun yang lain berikut chat dan automation-nya tetap disimpan. Semua orang bisa masuk lagi begitu Nouride itu punya
  lisensi.
- Agent, aplikasi chat, dan automation tetap jalan, dan gak ada yang dihapus. Update Pro gak datang lagi ke sana.

Yang pindah cuma lisensinya. Untuk membawa agent dan chat-mu juga, lihat
[Pindahkan Nouride ke mesin lain](/id/docs/deployment/move-to-another-machine/).

Kode yang sudah dipakai sebuah mesin ditolak di mesin lain, dan halamannya bilang untuk memindahkan lisensinya dulu.

## Update

Pro yang punya lisensi memasang versi baru sendiri, antara jam 2 dan 5 pagi menurut jam mesinnya, selama gak ada yang
memakainya. **Install updates automatically** di halaman License mematikannya, dan **System**, lalu **Update** memasangnya
saat kamu mau ([Memperbarui](/id/docs/deployment/updating/)). Versi yang ditandai penting oleh Nouverse dipasang jam berapa
pun, begitu gak ada yang sedang jalan, juga saat pilihan itu dimatikan.

## Kalau lisensinya berakhir

- **Lisensinya di-refund.** Pro mati, sama seperti [setelah dipindahkan](#memindahkannya-ke-mesin-lain): cuma admin
  pertama yang bisa masuk, dan gak ada yang dihapus.
- **Nouverse mengakhiri atau menangguhkannya.** Gak ada yang berhenti. Nouride tetap jalan sebagai Pro yang sekarang,
  dengan akun semua orang, dan gak menerima update Pro lagi.

Halaman License bilang apa yang terjadi dan apa yang bisa kamu lakukan: ambil lisensi lain, atau tulis ke
`contact@nouverse.tech` kalau lisensinya ditangguhkan atau seharusnya gak berakhir.

Mesin yang gak bisa menghubungi Nouverse gak kehilangan apa pun karenanya. Pro cuma mati kalau Nouverse sendiri bilang
lisensinya pindah atau di-refund.

## Kalau halamannya gak bisa

- **Di dalam container.** Pro gak punya image yang bisa kamu pull. [Pindah ke Pro](/id/docs/deployment/docker/#pindah-ke-pro)
  membawa isi container-mu ke install di mesin yang sama.
- **Di Nouride Home**, di Mac atau perangkat Android. Aplikasinya membawa Nouride sendiri, dan Pro belum ada di dalamnya.
- **Di install yang gak bisa [memperbarui dirinya](/id/docs/deployment/updating/#install-yang-gak-bisa-memperbarui-dirinya-sendiri).**
  Jalankan perintah dari Library-mu sekali saja. Semua isi install-nya tetap.
- **Di mesin yang belum ada Pro-nya.** Pro dibuat untuk Linux dan macOS, di x64 dan ARM64.
- **Di Nouride yang lebih baru dari Pro terbaru.** Versi baru keluar untuk Community dulu, lalu Pro menyusul. Pro yang
  lebih lama gak bisa membuka semua yang ditulis versi baru, jadi tombolnya menunggu Pro yang baru.
- **Tanpa internet.** Lisensi dan Pro yang dibawanya sama-sama datang dari `service.nouverse.tech`. Halamannya tetap
  menampilkan isi tiap edisi seperti terakhir kali dibaca dari Vault, berikut tanggal harganya dibaca. Kalau Nouride ini
  belum pernah menghubungi Vault, yang tampil adalah isi yang ikut dengan versinya, dan link ke harganya. Tekan
  **Try again** begitu mesinnya online lagi (0.8.73).

## Kembali ke Community

Dua hal mengembalikan Community ke tempat Pro, dan dua-duanya menyimpan isi install-nya:

- `nouride update --rollback --apply`, dengan Nouride berhenti, kembali ke build yang jalan sebelum Pro
  ([Kalau versi barunya salah](/id/docs/deployment/updating/#kalau-versi-barunya-salah)).
- Installer publik, dijalankan lagi, memasang Community terbaru.

Akun yang sudah kamu buat tetap bisa masuk, dan akun baru gak bisa ditambah. Lisensinya tetap di mesin ini, dan halaman
License lalu punya tombol **Change to Pro**.

Community dari sebelum 0.8.72 gak mau start di samping sebuah lisensi. Rollback ke sana menyisihkan lisensinya sendiri,
dan versi berikutnya yang bisa memakainya mengambilnya lagi. Installer gak begitu, jadi jangan pasang yang setua itu di
atas Nouride berlisensi dengan `--version`.

## Yang diketahui Nouverse

Selama seorang admin membuka halaman License, Nouride bertanya ke Nouverse apa isi dan harga tiap edisi, berikut
gambarnya. Ia menyebut versinya dan jenis mesin tempatnya jalan, dan dari situ halamannya tahu apakah ada Pro untuk mesin
itu. Jawaban terakhirnya disimpan di mesin ini, untuk saat Nouverse gak bisa dihubungi. Selain itu Community gak bertanya
apa pun ke Nouverse soal Pro.

Mendapatkan Pro di sana, atau memasang lisensi, juga mengirim nama mesinnya dan sebuah rahasia yang dibuat mesin itu
sendiri, yang sejak itu dipakai Nouverse untuk mengenalinya. Halaman yang meminta yes darimu menampilkan nama itu, dan
alamat asal permintaannya.

Pro yang punya lisensi bertanya ke Nouverse soal update-nya tiap dua puluh menit, dan soal lisensinya tiap jam. Yang
dikirim adalah nomor lisensi dan rahasia itu, versinya, nama dan jenis mesinnya, sidik jari yang membedakan mesin ini
dari yang lain, alamatnya di jaringanmu sendiri, dan bagaimana update terakhirnya berjalan. Gak ada yang dikirim tentang
agent, chat, file, atau pengaturanmu.
