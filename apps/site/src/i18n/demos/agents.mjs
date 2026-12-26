// @ts-check
/**
 * The words of the Agents demo. `backticks` are code. What a character answers is ours, written beforehand: each answer
 * does what one line of that character's SOUL.md says (`shows` in `demos/agents.mjs`).
 */

export const en = {
  title: 'Make an agent, and hear it answer',
  note: 'A simulation: no model is asked, and nothing is sent anywhere. The answers were written beforehand, to show what one line of a SOUL.md does.',
  cat: 'Its cat in the Office',
  name: 'Its name',
  headline: 'What it is for',
  character: 'Its character',
  ask: 'Ask it something',
  asks: {
    missed: 'What did I miss?',
    slow: 'Why is the site slow?',
    note: 'Make a sign: closed Monday.',
  },
  answers: {
    nourider: {
      missed: 'All fine again. The backup failed at 02:00, so I ran it a second time and it went through. Left for you: two mails to answer, and one invoice to sign.',
      slow: 'A report has been reading the whole database since 14:00. If I stop it the site is quick again, but the report is lost. Shall I?',
      note: '“Closed on Monday. Open again on Tuesday at 9.” I was not sure of your hours, so I looked them up on your site.',
    },
    researcher: {
      missed: 'In short: the new tax form starts in March, not in January. The detail: the tax office moved the date this morning, and its page lists who may use the old form until June.',
      slow: 'What I checked: your host has reported a slow network since 13:40. What I only think: that it is the whole reason. I would call that likely, not certain.',
      note: "“Closed on Monday, a public holiday.” The government's calendar and the city's both have it on that day, and I kept both links for you.",
    },
    assistant: {
      missed: 'A quiet day! Mira asks whether you can meet on Saturday. You once told me Saturdays are for the kids, so I have not said yes.',
      slow: 'Oh no! Your host is working on it, and promises to be done by 16:00. Shall I remind you to look again then?',
      note: '“Closed on Monday. See you on Tuesday!”',
    },
    developer: {
      missed: 'The build broke at noon, because a package changed a name. I pinned the version from yesterday. The build is green again, and all 214 tests pass.',
      slow: "I read the page's code first. It asks the database once for every row, 240 times for one page, where one query would do. I have not changed anything yet.",
      note: '“Closed on Monday. Back on Tuesday.” Your site still said open, so I changed one line in `hours.json` and opened the page: it says closed now.',
    },
  },
  chat: 'The chat',
  behind: 'The line of its `SOUL.md` behind this: “{rule}”',
  peers: 'What the other agents read of it',
  folder: 'An agent is a folder. This one is `.nouride/agents/{id}/`. **New Agent** on the dashboard asks for the same things and for a model, and writes these files.',
};

/** @type {typeof en} */
export const id = {
  title: 'Bikin agent, dan dengar jawabannya',
  note: 'Ini simulasi: gak ada model yang ditanya, dan gak ada yang dikirim ke mana pun. Jawabannya ditulis lebih dulu, untuk menunjukkan apa yang dilakukan satu baris SOUL.md.',
  cat: 'Kucingnya di Office',
  name: 'Namanya',
  headline: 'Untuk apa ia ada',
  character: 'Karakternya',
  ask: 'Tanya sesuatu',
  asks: {
    missed: 'Aku kelewatan apa?',
    slow: 'Kenapa situsnya lambat?',
    note: 'Tulis di pintu: Senin tutup.',
  },
  answers: {
    nourider: {
      missed: 'Semua sudah beres lagi. Backup gagal jam 02:00, jadi aku jalankan sekali lagi dan berhasil. Sisanya buat kamu: dua email yang perlu dibalas, dan satu invoice yang perlu ditandatangani.',
      slow: 'Ada laporan yang membaca seluruh database sejak jam 14:00. Kalau aku hentikan, situsnya cepat lagi, tapi laporannya hilang. Hentikan?',
      note: '“Senin tutup. Buka lagi Selasa jam 9.” Aku gak yakin jam bukanya, jadi aku cek dulu di situsmu.',
    },
    researcher: {
      missed: 'Singkatnya: formulir pajak yang baru berlaku mulai Maret, bukan Januari. Detailnya: kantor pajak memindahkan tanggalnya tadi pagi, dan halamannya mencantumkan siapa yang masih boleh memakai formulir lama sampai Juni.',
      slow: 'Yang sudah aku cek: penyedia hosting-mu melaporkan jaringannya lambat sejak 13:40. Yang baru dugaan: itu satu-satunya penyebab. Kemungkinan besar iya, tapi belum pasti.',
      note: '“Senin tutup, hari libur nasional.” Kalender pemerintah dan kalender kota sama-sama mencantumkannya di hari itu, dan kedua link-nya aku simpan buat kamu.',
    },
    assistant: {
      missed: 'Hari yang tenang! Mira tanya apa kamu bisa ketemu hari Sabtu. Kamu pernah bilang Sabtu itu buat anak-anak, jadi belum aku iyakan.',
      slow: 'Waduh! Penyedia hosting-mu sedang menanganinya, dan janji beres jam 16:00. Mau aku ingatkan untuk cek lagi jam segitu?',
      note: '“Senin tutup. Sampai jumpa hari Selasa!”',
    },
    developer: {
      missed: 'Build sempat rusak siang tadi, karena satu package mengganti nama. Versinya aku kunci ke yang kemarin. Build hijau lagi, dan semua 214 test lolos.',
      slow: 'Kode halamannya aku baca dulu. Ia bertanya ke database sekali untuk tiap baris, 240 kali untuk satu halaman, padahal satu query cukup. Belum ada yang aku ubah.',
      note: '“Senin tutup. Buka lagi Selasa.” Di situsmu masih tertulis buka, jadi aku ubah satu baris di `hours.json` lalu membuka halamannya: sekarang tertulis tutup.',
    },
  },
  chat: 'Chat-nya',
  behind: 'Baris `SOUL.md` di balik jawaban ini: “{rule}”',
  peers: 'Yang dibaca agent lain tentangnya',
  folder: 'Sebuah agent adalah folder. Yang ini `.nouride/agents/{id}/`. **New Agent** di dashboard menanyakan hal yang sama ditambah modelnya, lalu menulis file-file ini.',
};
