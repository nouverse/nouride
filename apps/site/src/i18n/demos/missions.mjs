// @ts-check
/** The words of the Missions demo that are not the product's own. `backticks` are code. */

export const en = {
  title: 'One night of a mission',
  time: 'Drag through the night',
  back: 'Earlier',
  on: 'Later',
  chat: 'In your chat',
  page: 'On the dashboard',
  none: 'No mission yet.',
  checks: 'What it has to pass',
  reviewer: 'a reviewer',
  states: { yes: 'Done', no: 'Failed', now: 'Now' },
  ask: 'Move my blog to the new site, all 48 posts with their pictures. I am off to bed.',
  gist: 'All 48 posts go to the new site with their pictures, and every old address still leads to its post.',
  question: 'Two posts were both at `/about`. Which one keeps the address?',
  options: ['The newer one', 'The older one'],
  own: [
    'Good morning! Your blog has moved, all 48 posts. The newer post kept `/about`, as you said. Two old addresses led nowhere at first, and I put them right.',
    'Good morning! Your blog has moved, all 48 posts. The older post kept `/about`, as you said. Two old addresses led nowhere at first, and I put them right.',
  ],
  moments: {
    asked: 'You ask for something long and go to bed. The agent sees that this is hours of work, so it makes a mission of it.',
    draft: 'First it is a draft. Nothing runs yet: what will be done is there to read, and it starts when you say so.',
    started: 'You pressed **Start it**. From here on it works without you, one turn after another.',
    working: 'Now and then a line says how far it is. Nobody has to read it.',
    asks: 'It needs to know something. It asks, and works on with what does not depend on the answer.',
    restart: 'The machine restarts for an update. The mission goes on from its checklist and notes, and your chat hears nothing of it.',
    answered: 'You wake up and tap an answer. It reaches the work while it goes on.',
    failed: 'It says it is done, and that is not taken on its word: its checks run. One fails, so it goes back to work with what that check said.',
    reviewed: 'Now they pass. A reviewer that had no part in the work holds the result against the goal.',
    done: 'Signed off. You get the result here, and the whole report is on its page. Something missing? **Reopen** it there.',
  },
};

/** @type {typeof en} */
export const id = {
  title: 'Semalam bersama sebuah misi',
  time: 'Geser sepanjang malam',
  back: 'Lebih awal',
  on: 'Lebih lanjut',
  chat: 'Di chat kamu',
  page: 'Di dashboard',
  none: 'Belum ada misi.',
  checks: 'Yang harus dilewati',
  reviewer: 'pemeriksa',
  states: { yes: 'Selesai', no: 'Gagal', now: 'Sekarang' },
  ask: 'Pindahkan blog-ku ke situs baru, semua 48 tulisannya sekalian gambarnya. Aku tidur dulu ya.',
  gist: 'Semua 48 tulisan pindah ke situs baru beserta gambarnya, dan tiap alamat lama tetap mengarah ke tulisannya.',
  question: 'Dua tulisan sama-sama beralamat di `/about`. Mana yang tetap memakai alamat itu?',
  options: ['Yang lebih baru', 'Yang lebih lama'],
  own: [
    'Pagi! Blog-mu sudah pindah, semua 48 tulisannya. Yang lebih baru tetap di `/about`, sesuai jawabanmu. Tadinya ada dua alamat lama yang gak ke mana-mana, sudah aku betulkan.',
    'Pagi! Blog-mu sudah pindah, semua 48 tulisannya. Yang lebih lama tetap di `/about`, sesuai jawabanmu. Tadinya ada dua alamat lama yang gak ke mana-mana, sudah aku betulkan.',
  ],
  moments: {
    asked: 'Kamu minta sesuatu yang panjang, lalu pergi tidur. Agent melihat ini kerja berjam-jam, jadi ia membuat misi.',
    draft: 'Awalnya masih draft. Belum ada yang jalan: apa yang akan dikerjakan bisa dibaca dulu, dan mulainya kalau kamu bilang mulai.',
    started: 'Kamu menekan **Start it**. Dari sini ia bekerja tanpa kamu, giliran demi giliran.',
    working: 'Sesekali ada satu baris soal sudah sampai mana. Gak wajib dibaca.',
    asks: 'Ada yang perlu ia tahu. Ia bertanya, sambil terus mengerjakan yang gak bergantung pada jawabannya.',
    restart: 'Mesinnya restart karena update. Misi melanjutkan kerjanya dari checklist dan catatannya, dan chat kamu tetap sepi.',
    answered: 'Kamu bangun dan menekan satu jawaban. Jawabannya sampai ke kerjaan yang sedang jalan.',
    failed: 'Ia bilang selesai, tapi gak langsung dipercaya: cek-nya jalan. Satu gagal, jadi ia balik bekerja membawa hasil cek itu.',
    reviewed: 'Sekarang semua lolos. Pemeriksa yang gak ikut mengerjakan membandingkan hasilnya dengan tujuannya.',
    done: 'Sudah disahkan. Hasilnya sampai di sini, dan laporan lengkapnya ada di halamannya. Ada yang kurang? **Reopen** dari sana.',
  },
};
