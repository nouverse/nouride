// @ts-check
/** The words of the Approvals demo that are not the product's own. `backticks` are code. */

export const en = {
  title: 'Say yes, say no, or say nothing',
  task: 'What you ask for',
  tasks: {
    tests: { label: 'Run the tests', ask: 'Can you run the tests?', ran: 'All 214 tests pass.', not: 'The tests have not run, then. The rest is ready, tell me when you want them.' },
    nginx: { label: 'Install nginx', ask: 'Put nginx on this machine, please.', ran: 'nginx is installed.', not: 'nginx is not installed, then. Nothing on the machine has changed.' },
    push: { label: 'Overwrite a branch', ask: 'Push my version over `main`.', ran: '`main` is your version now.', not: '`main` is as it was, then. Your version is still only here.' },
    disk: { label: 'Look at the disk', ask: 'How full is the disk?', ran: '41% is in use, 118 GB are free.', not: 'I did not look.' },
  },
  level: 'How much this agent asks',
  levels: {
    careful: 'A command it has not run before asks once. What is hard to undo asks every time.',
    balanced: 'Work runs, and a few things still ask: system packages, the settings of Nouride itself, who gets in, a secret. A new agent starts here.',
    trusted: 'Almost nothing asks. You set this one on the dashboard or on the machine itself: `/approvals trusted` in a chat does not do it.',
  },
  chat: 'The chat',
  late: 'Let five minutes pass',
  again: 'Ask for it again',
  revoke: 'Take the Always back',
  why: {
    asks: 'The agent has stopped in the middle of its work. Nothing runs until you answer.',
    once: '`{command}` ran, this one time. The same command asks again.',
    always: '`{command}` ran, and will not ask again. `/grants` shows what you said Always to.',
    deny: '`{command}` did not run. The agent hears the no and goes on without it.',
    late: 'Nobody answered for five minutes, and that is a no: `{command}` did not run.',
    granted: '`{command}` ran at once, because you said Always to it.',
    level: '`{command}` ran at once: at `{level}`, this does not ask.',
    looks: '`{command}` only looks, so it does not ask at any level.',
  },
};

/** @type {typeof en} */
export const id = {
  title: 'Bilang ya, bilang gak, atau diam saja',
  task: 'Yang kamu minta',
  tasks: {
    tests: { label: 'Jalankan test', ask: 'Bisa jalankan test-nya?', ran: 'Semua 214 test lolos.', not: 'Oke, test-nya belum jalan. Sisanya sudah siap, bilang saja kalau mau dijalankan.' },
    nginx: { label: 'Pasang nginx', ask: 'Tolong pasang nginx di mesin ini.', ran: 'nginx sudah terpasang.', not: 'Oke, nginx gak jadi dipasang. Gak ada yang berubah di mesinnya.' },
    push: { label: 'Timpa sebuah branch', ask: 'Push versiku menimpa `main`.', ran: '`main` sekarang isinya versimu.', not: 'Oke, `main` tetap seperti semula. Versimu masih cuma ada di sini.' },
    disk: { label: 'Lihat isi disk', ask: 'Disk-nya sudah terpakai berapa?', ran: 'Terpakai 41%, sisanya 118 GB.', not: 'Belum aku lihat.' },
  },
  level: 'Seberapa sering agent ini bertanya',
  levels: {
    careful: 'Perintah yang belum pernah ia jalankan ditanyakan sekali. Yang susah dibatalkan ditanyakan setiap kali.',
    balanced: 'Kerjanya jalan terus, dan beberapa hal tetap ditanyakan: system package, setting Nouride sendiri, siapa yang boleh masuk, dan secret. Agent baru mulai dari sini.',
    trusted: 'Hampir gak ada yang ditanyakan. Yang ini kamu atur di dashboard atau di mesinnya sendiri: `/approvals trusted` di chat gak akan mengubahnya.',
  },
  chat: 'Chat-nya',
  late: 'Biarkan lewat lima menit',
  again: 'Minta sekali lagi',
  revoke: 'Cabut Always-nya',
  why: {
    asks: 'Agent berhenti di tengah kerjanya. Gak ada yang jalan sampai kamu menjawab.',
    once: '`{command}` jalan, sekali ini saja. Lain kali perintah yang sama ditanyakan lagi.',
    always: '`{command}` jalan, dan gak akan ditanyakan lagi. `/grants` menunjukkan apa saja yang kamu jawab Always.',
    deny: '`{command}` gak jalan. Agent tahu jawabannya gak, dan lanjut tanpa itu.',
    late: 'Lima menit gak ada yang menjawab, dan itu berarti gak: `{command}` gak jalan.',
    granted: '`{command}` langsung jalan, karena kamu sudah bilang Always.',
    level: '`{command}` langsung jalan: di `{level}`, yang ini gak ditanyakan.',
    looks: '`{command}` cuma melihat, jadi gak ditanyakan di level mana pun.',
  },
};
