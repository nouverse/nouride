---
title: Office
description: Status agent-agent kamu dalam bentuk kantor kecil berisi kucing (siapa yang kerja, siapa yang nunggu kamu, siapa yang santai atau tidur), dan tampilan sendiri untuk tiap agent.
---

**Agents** dibuka dengan Office di atas (0.8.38; dulu tab tersendiri): apa yang sedang dikerjakan agent-agent kamu
sebagai kantor kecil pixel art, ruang kerja, lobi, dan kamar tidur, berjejer di atas lorong. Tiap agent adalah kucing Nouride dengan meja sendiri, kursi
sofa sendiri, dan kasur sendiri (meja orchestrator sendirian di depan ruang kerja, dengan mahkota di namanya).
Home menampilkan office yang sama, kecil dan diam, di **Your agents**, dengan tiap agent di sebelahnya sebagai chip.

![Agents, dibuka dengan Office: Nouva, sang orchestrator, dan Ember sedang kerja, Kira, Pip, dan Wren di sofa, Moss tidur, dan Codey di kasur karena gak bisa kerja; di bawahnya filter dan baris-baris agent yang pertama](/media/dashboard-office.png)

## Di mana kucingnya

Tiap kucing ada di tempat yang sesuai status agent-nya. Kalau lebih dari satu berlaku, yang paling atas di tabel ini
yang dipakai (0.8.73; dulu Nunggu kamu yang paling atas, dan menutupi kerjaan di sebelahnya).

| Status | Di mana | Di atasnya | Kapan |
|---|---|---|---|
| Kerja | Di mejanya, di balik laptop | `…` | Ada yang jalan: turn di chat, job di latar, perintah yang ditinggal jalan di latar oleh CLI coding-nya (Claude Code, Codex), atau misi yang sedang dikerjakan, termasuk di jeda antar turn misi itu dan saat ia mencoba model-nya lagi sendiri. Kerjaan yang berhenti sampai kamu menjawab approval-nya gak dihitung jalan. |
| Tidur | Di kasurnya | `z` | Kamu menidurkannya. Agent yang gak bisa kerja juga ada di sana, tapi dengan tanda `!` merah di atasnya sebagai ganti `z` (lihat di bawah). |
| Nunggu kamu | Di mejanya, angkat tangan | `?` | Gak ada lagi yang jalan, dan ada approval, atau pertanyaan dari turn-nya, yang nunggu jawaban orang; atau salah satu misinya butuh kamu: pertanyaan yang harus dijawab, hasil yang harus diterima, macet, atau kena batas. |
| Santai | Di kursinya, di lobi | gak ada | Bangun, gak ada yang jalan. |

**Agent yang lagi kerja dan juga butuh kamu** menunjukkan dua-duanya (0.8.73). Pilnya tetap **Working**, dan di
sebelahnya ada **1 needs you** warna kuning: tekan untuk menuju ke yang menunggu. Kucingnya tetap di mejanya, dengan `?`
di atasnya. Agent yang tidur atau gak bisa kerja punya tanda yang sama. Di Home tandanya titik kedua di chip agent-nya.

**Misi yang kamu pause** gak mengubah apa pun di sini: agent-nya kerja atau santai seperti kalau misi itu gak ada.
*2 missions paused* disebut di bawah barisnya, di kartunya, dan di atas chat dengannya.

**Agent yang gak bisa kerja** punya tanda **`!`** merah di atasnya, di mana pun ia berada (0.8.71): pack yang gagal
dimuat atau dimatikan, model tanpa kredensial, CLI coding yang belum terpasang atau belum login. Kalau gak ada yang
jalan, ia rebahan di kasurnya sampai bisa kerja lagi, dan tanda `!` itu yang membedakannya dari agent yang kamu
tidurkan. Label dan kartunya bilang kenapa, misalnya "Codey, unavailable: Codex is not signed in". Kalau ia masih kerja
atau nunggu kamu saat jadi gak bisa kerja (key dihapus di tengah tugas, CLI-nya logout), ia tetap di mejanya dengan
tanda `!` di atasnya, lalu pindah ke kasur begitu itu selesai. Baris di atas office di Home menghitungnya sebagai
unavailable, terpisah dari agent yang tidur.

Kalau status berubah, kucingnya jalan ke tempat barunya
lewat pintu dan lorong, namanya ikut jalan. Di HP ruangannya tersusun atas-bawah, lorongnya di sebelah kiri.
Jendelanya menunjukkan langit sesuai jam di tempatmu, siang atau malam.

Satu office muat dua belas agent: orchestrator selalu ada, lalu agent yang kamu pin, sesuai urutannya, lalu sisanya
dari A sampai Z sampai penuh. Kalau lebih, sisanya ada di office lain (pintu di ujung lorong menyebut berapa), dan
baris di atas office menghitung semuanya, termasuk berapa dari yang di office lain sedang nunggu kamu.

Tab di atas daftar sekaligus jadi keterangan gambar office. Setelah **All** ada lima keadaan agent, dan di sebelah
kata tiap keadaan ada gambar kecil cara office menggambarnya: **Working** kucing di mejanya dengan tiga titik di
atasnya, **Waiting for you** kucing yang angkat tangan dengan tanda tanya, **Idle** kucing di sofa, **Asleep** kucing
di kasur dengan `z`, dan **Unavailable** kucing di kasur dengan tanda seru merah, yaitu agent yang gak bisa kerja
kalau diminta, apa pun yang sedang ia lakukan. Tiap tab menghitung agent-nya dan menyaring daftar ke keadaan itu.
Agent yang lagi kerja dan juga butuh kamu ada di dua tab. Pil yang sama dipakai di mana-mana untuk keadaan agent: di barisnya, di
halamannya, dan di atas chat dengannya.

Di bawahnya, tiap agent jadi satu baris: kucingnya, namanya, apa yang menjawabnya, di mana ia bisa dihubungi, dan
apa yang sedang ia kerjakan.

## Pin agent dan atur urutannya

Barisnya terbagi dua. **Pinned** dimulai dari orchestrator, yang selalu paling atas, lalu agent yang kamu pin, sesuai
urutan yang kamu atur. **Others** berisi sisanya, dari A sampai Z: dua puluh pertama, dan **Show 15 more** di
bawahnya kalau masih ada. Dengan lebih dari lima agent, **Find an agent** di atas mencari di semuanya lewat nama,
id, kegunaan atau modelnya; pencarian atau tab menampilkan semua yang ditemukannya, tanpa tombol yang menghalangi. Satu
kata juga menemukan bentuk lainnya: ketik "finance" dan Financial Strategist ikut muncul. Semua daftar tempat kamu
memilih agent mencari dengan cara yang sama, lewat nama, id, dan kegunaan agent-nya.

- Tekan pin di ujung baris untuk mem-pin agent itu; tekan lagi untuk melepasnya.
- Seret baris yang di-pin lewat pegangan di awal barisnya, pakai mouse atau jari, untuk memindahkannya. Pakai
  keyboard, panah atas dan bawah di pegangan itu memindahkannya satu tempat.
- Paling banyak sebelas agent bisa di-pin, sebanyak kursi office di samping orchestrator. Kalau sudah sebelas, lepas
  satu dulu untuk mem-pin yang lain.

Pin kamu milik kamu sendiri (0.8.72). Tiap akun dashboard mem-pin untuk dirinya sendiri, apa pun role-nya, dan daftar
orang lain gak ikut berubah. Semua daftar agent yang kamu lihat mengikutinya: kursi di office,
[Chats](/id/docs/manual/dashboard/#chat), tempat agent yang di-pin tetap di atas, menu yang muncul saat kamu mengetik @
di grup, dan daftar tempat kamu memilih agent (di misi, di automation, **Every agent** di atas daftar). Pencarian
mengikuti urutan yang sama. Selama tab atau pencarian menyaring barisnya, pegangannya gak bisa dipakai: tampilkan semua
agent dulu untuk memindahkan.

Sebelum 0.8.72 urutannya satu untuk seluruh box, dan admin yang mengaturnya. Semua akun yang sudah ada saat update
mulai dari urutan itu, lalu mengubahnya untuk dirinya sendiri. Akun yang dibuat sesudahnya mulai tanpa pin.

Pin kamu juga menentukan agent lain mana yang diberitahukan ke agent yang kamu ajak bicara. Di chat satu lawan satu,
paling banyak dua belas: orchestrator, agent yang di-pin oleh orang yang sedang chat dengannya, dan,
selama masih ada tempat, yang pertama dari sisanya, dari A sampai Z. Di aplikasi chat pin kamu juga dipakai, kalau di
**People** kamu terhubung ke akun dashboard kamu. Di chat dengan orang yang gak punya akun, pin siapa pun gak dipakai.
Di grup, ia diberi tahu semua agent di grup itu, di-pin atau gak. Agent lain ia cari saat butuh, berdasarkan nama atau
kegunaannya, lalu ia tanya seperti yang lain, jadi agent yang gak kamu pin tetap bisa kamu minta. Kalau agent kamu lebih
dari dua belas, pin yang perlu diingat agent kamu lebih dulu.

Klik kucing dan kartu agent itu terbuka tepat di bawah office, di atas daftar: agent-nya lagi ngapain dan di mana,
dengan link ke tiap chat dan misi, lalu **Details** untuk halamannya, **Open chat** untuk chat terakhirnya (sama seperti
barisnya di Chats), **Sleep** atau **Wake**, dan **Edit look**. Admin juga punya **Workspace** di sana, yang membuka
[folder milik agent itu](/id/docs/manual/dashboard/#workspace). Kartunya ditutup dengan **×**, dengan klik kucing itu
sekali lagi, atau saat kamu memilih kucing lain. Menekan baris agent di daftar, di mana saja, membuka hal yang sama di
bawah baris itu. Tekanan cuma membuka, gak pindah ke mana-mana: halaman agent ada di **Details**. Halamannya gak pernah
bergeser sendiri.

Halaman ini menanyakan status agent tiap lima detik selama terbuka dan terlihat, dan gak menanyakan apa-apa kalau
tidak. Gak ada yang bergerak kalau sistem kamu minta gerakan dikurangi, dan di HP kantornya mengecil supaya muat.

## Tampilan tiap agent

Halaman tiap agent punya tab **Look** dengan kucingnya digambar seperti nanti. Pilih bagian mana pun; bagian yang
kamu biarkan diambil dari id agent itu, jadi agent yang gak pernah diatur tetap punya tampilan yang sama, dan gak ada
dua agent kembar dalam satu kantor. Seluruh badan kucingnya kelihatan di kantor, di tab ini, dan di chat yang masih
kosong. Di tempat lain di dashboard yang tampil wajahnya: kepala dan bahu kucing yang sama (0.8.73).

| Bagian | Key | Kata |
|---|---|---|
| Fur | `fur` | ginger, grey, black, white, brown, cream |
| Pattern | `pattern` | plain, tabby, tuxedo |
| Outfit | `outfit` | none, hoodie, tee, jacket |
| Outfit colour | `outfit_color` | blue, lime, peach, charcoal, sage, lilac, white; topi (kecuali helm) dan syal ikut warna ini; white hanya kalau dipilih |
| Hat | `hat` | none, beanie, cap, beret, headband, headphones, helmet |
| Accessory | `accessory` | none, glasses, sunglasses, scarf, photochromic |
| Eyes | `eyes` | round, sleepy, sparkly |

Tuxedo, helm (selalu abu-abu tua) dan kacamata photochromic adalah milik maskot: kucing tuxedo dengan ketiganya dan
hoodie lilac berpakaian seperti maskot, dan begitulah **Nourider** baru mulai, dengan bulu abu-abu. Agent yang dibuat sebelumnya tetap dengan
tampilannya sampai kamu memilih ini di tab Look-nya.

Tampilan disimpan di `[look]` dalam `config.toml` agent itu, jadi ikut terbawa bersama pack-nya:

```toml
[look]
fur = "black"
outfit = "hoodie"
outfit_color = "lime"
hat = "beanie"
```

Kata yang bukan salah satu kata bagiannya bikin agent itu gagal dimuat, dan error-nya menyebut kata apa saja yang
diterima bagian itu; agent lain tetap dimuat. Kalau di-rollback ke 0.8.0, yang belum punya Office, `[look]` agent
diabaikan dengan peringatan soal key yang gak dikenal, lalu dibaca lagi begitu 0.8.1 balik.
