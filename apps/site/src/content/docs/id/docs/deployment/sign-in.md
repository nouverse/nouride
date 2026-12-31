---
title: Masuk dengan Nouverse
description: Edisi self-hosted masuk dengan password lokal; masuk dengan Nouverse hanya ada di edisi Pro.
---

Community, edisi self-hosted, masuk ke dashboard dengan password lokal, dan CLI menjangkau
daemon dengan control token yang disimpan di `.nouride/data`. Gak ada urusan login yang keluar dari
mesin kamu.

Integrasi **OAuth (Sign in with Nouverse)** gak ada di dalamnya: alurnya gak ikut dikompilasi, dan menyetel `NOURIDE_OAUTH_ISSUER` membuat daemon menolak boot, bukan mengabaikannya. Fitur ini hanya ada di [edisi Pro](/id/docs/deployment/pro/), yang dijual di [Nouverse Vault](@@PRO_URL@@).
Di Pro, akunnya dicari lewat alamat email yang diberikan Nouverse untuk orang yang masuk. Sejak 0.8.74, alamat yang
kata Nouverse belum terverifikasi gak membuka akun mana pun, dan halaman masuk meminta pemiliknya memverifikasinya dulu.

Kalau kamu menjalankan Nouride secara mandiri, pengelolaan akses sepenuhnya ada di tangan kamu: akun lokal di dashboard, siapa yang boleh ngobrol dengan agent (`nouride access`), dan approval tool (`nouride approvals`, atau dashboard).
