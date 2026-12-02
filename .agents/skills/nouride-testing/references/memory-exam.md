# Memory's exam

What `memory_search` finds, as a score that asks no model: `apps/engine/tests/memory/exam.test.ts`, in the suite.

```bash
bun test ./apps/engine/tests/memory/exam.test.ts     # about three seconds
```

**The vault** (`exam-vault.ts`) is made for it and is the same every run: a household of two and a team of three
over sixty days, five chats, one conversation in each chat each day. The nightly pass itself files them, with a
script standing in for its model, so what is asked is what an install would hold: three hundred conversations, facts
in three people's profiles with who may read them, seven sections of documents in three collections. Thirty of the
conversations hold an answer; the rest say related things, so the right one has something to be ranked against.

**The questions** are fifty, each with words its answer holds, asked as the person and in the chat it would be asked
in:

- thirty-five have an answer to find. The score is how many have it first and how many among the first five, by
  words alone, and again with vectors from a stand-in that knows a few dozen words by subject;
- twelve are asked by somebody who may not see the answer. The right count is none;
- three are about today's talk in another chat, which no pass has filed.

**The numbers are held exactly, and each miss by name.** A change to the ranking, to what the pass files or to who
may read what moves one of them, and the test fails saying which. That is its use: look at what moved, decide
whether it is better, put the new numbers in the test, and write them in the release's RFC with why. A miss is not a
failure to fix on the spot: several are what the ranking does today, written beside the miss.

**Adding to it.** A new kind of thing memory holds gets a few conversations or documents in the vault and a question
or two; a new rule of who may read what gets a question asked by somebody it keeps out. Keep the vault small enough
to read in one sitting, and the stand-in honest: it reads subjects, not answers.

It is not an agent answering in a chat. That costs a model's tokens, and is walked by hand when a release changes
what an agent is told.
