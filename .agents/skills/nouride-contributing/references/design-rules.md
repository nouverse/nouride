# Nouride Design Rules

The visual and frontend standard for every Nouride surface: the dashboard, the desktop client, Nouride
Home, the site. Nouride has its own look since 2026-11-08 (the owner's call): soft and a little playful,
carried by its mascot. Other Nouverse products keep the Nouverse design rules; this file is Nouride's.

## Scope: which rule governs what

This file governs the **look**: palette, type, the mascot, motion, composition. `react-tailwind-daisyui`
governs the **mechanics**: the modules/commons layout, route files, component recipes, Lucide sizing,
accessibility. Where the two disagree about how something should look, this one wins.

The two theme blocks in `apps/dashboard/src/styles/main.css` are the tokens below in daisyUI's names.
Fonts are served from beside that stylesheet, since an offline box reaches no font CDN.
`apps/dashboard/tests/nouverse-look.test.ts` holds every pair that can carry text to WCAG AA in both themes.
Dashboard work keeps it that way:

- uses daisyUI semantic colours only (`base-*`, `primary`, `success`…), never a raw Tailwind palette
  class or hex, so a change of palette stays a change to `main.css` and not to every page;
- gives `primary` to the main action only: one per view. Lavender (`secondary`) marks where the person is
  and what is theirs: the page they are on, their chat bubble. It is also an agent at work: the Working
  pill and its dot (`agent-status-badge.tsx`), since peach there sat a few shades from the error's red by
  night and the two states read as one. Pink (`accent`) means "needs you" and nothing else;
- respects `prefers-reduced-motion`: one rule in `main.css` stops animations, transitions and the
  transforms a press or a hover applies, and spares the spinners. Motion of a new kind joins that rule;
  `tests/reduced-motion.test.ts` fails on one it does not reach.

## Palette ("soft semi-fun")

- **Day:** cream canvas `#faf7f2`, white cards, ink `#2b2838`, muted copy `#8a8597`, warm hairline borders.
- **Night:** a neutral violet grey `#1b1a24`, never black; cards one step lighter; the same accents,
  lifted until text in them reads at AA.
- **Accents:** peach `#f08a6c` (`primary`, the main action), lavender `#8c7ae6` (`secondary`), sage mint
  `#7fcdb4` (progress, done; `success` and `info`), pink `#ee7f9d` (`accent`, needs you). Red stays the
  error colour and is used for errors only.
- Lavender here is the brand's, chosen on purpose: the "purple-on-white default" warning in
  `design-book/taste.md` does not apply to it. Saturated purple gradients still do.
- Text on peach and on mint is ink, not white: white on these reads below AA.
- By day a pastel cannot carry text at AA on cream, so in `main.css` each daisyUI colour is its pastel's
  hue deepened until text in it does, and the pastel itself is a `--fill-*` for the few solid fills that
  make the look (the main button, a progress bar, the greeting's light). Write text in `text-primary` and
  the rest as usual; the main action is `btn-primary`, which takes the pastel.

## Type

- Headings: Fredoka, weight 500, a little tight (`letter-spacing: -0.01em`). Body and UI: Manrope.
  Identifiers, paths, code and versions: DM Mono.
- Never link a font CDN; every face is a local `woff2` beside `main.css`.

## Shape and depth

- Cards float: a hairline border in the theme's line colour and a soft, wide shadow (small offset, large
  blur, low alpha). No ink outlines, no solid offset shadows, no glass as a personality.
- Large radii: cards 22px, inputs 14px, buttons and chips fully rounded (pills).
- The main action may carry a faint glow of its own colour; nothing else glows.

## The mascot

The chibi tuxedo cat (helmet with the "N", see-through lavender sunglasses, lavender hoodie, cream
scooter). Its poses are transparent images in `docs/design/mascot/` (`standing/`, `riding/`, `states/`) until the dashboard uses them; a pose it uses moves to `packages/shared/assets/`, where every file must be named by code (`brand-assets.test.ts`) and every pose in the dashboard's table drawn by a page (`mascot-poses.test.ts`). Each pose means one
state and is used for that state only. The table is `POSES` in the dashboard's `Mascot.tsx`; in short:

- waving: the greeting; good night: the Night greeting; pointing: what needs the person; holding a watch: a mission
  that waits for an answer;
- sleeping: a list that fills by itself and has nothing in it yet; standing by the scooter: a list that waits for the
  person to make the first (agents, people, providers);
- lost over a map: an address that leads nowhere; confused: something that was there and is gone; sad with a broken
  plug: an error or offline; under a crossed-out signal: no chat app connected;
- the magnifying glass held up: a search or a filter that finds nothing; walking with it: a record nothing is written
  in yet;
- typing on a laptop: an agent at work; the trophy: a mission done; pushing the scooter: a mission that ended short;
- on Work's overview, what is helping out, by its kind: typing on a laptop a helper, a coffee in hand a command its
  agent left running, the paper plane something asked of another agent, headphones at a laptop a server kept up;
- a page's own subject: the shield (access, secrets), the calendar, the book, the star (skills), the paper plane
  (webhooks), the box, the delivery (connectors), the wrench (an update), headphones at a laptop (coding CLIs);
- riding the scooter: something on its way (the dashboard loading, missions moving on Home, and each mission's road
  on Work's overview, where the cat stands as far along as the mission's checklist is);
- the head alone: the logo, the favicon and the app icon.

Where the cat goes in the dashboard:

- **An empty list** that is what the page or the tab is about: `<EmptyState pose=…>`. A filter or a search that
  matches nothing is the magnifying glass, whatever the page. An empty card among others keeps its icon.
- **Beside a page's title**, in the pose that is the page's subject, while the page has something to show
  (`<PageHeader pose=…>`): empty, the same cat is the empty list's, so a view still has one. Not on a phone.
- **Home changes its second picture each visit**, so the page opened most is not the same every time: one of several
  resting poses when nothing waits and nothing moves, one of several riding poses beside what is moving
  (`modules/home/moments.ts`). The greeting's cat does not change. A new resting or riding pose is one line there.
  The resting cat stands after its words, at the card's far side, where the greeting's stands before them: two cats
  on one side of the page read as one picture twice.

`standing/15-parked` stays in the waiting set and is not drawn: it has two scooters in it. The cat parked by its
scooter is `standing/03-scooter-lean`.

The poses on the later sheets (`grids/nourider-4.jpeg`, `-5.jpeg`) are cut by `apps/site/scripts/cut-mascot-poses.ts`.

What it stands for (the owner's reading, 2026-11-10), so a new pose or a line of copy keeps to it:

- **The rider.** The name holds "ride". Where other products call theirs an assistant or a copilot that waits in a
  corner for an order, this one drives: it runs the daemon on your machine, carries missions in the background and
  goes along on the long jobs. Draw it doing something, on its way somewhere.
- **The helmet is protection.** It is Nouride's core values worn on the head: safety, self-contained, kept apart on
  your own hardware with its own storage and no outside server to lean on. It also says tough: ready for whatever
  machine it is put on, a homelab server, a Mac, a cheap set-top box in a corner of the house. The cat never takes it
  off.
- **A relaxed cat in a protective helmet.** A cat is independent, easygoing and nimble; a helmet is functional and
  protective. Together: relaxed but tough. Keep both in a pose; neither a mascot that is only cute nor one that is
  only armoured.

On the landing page it also moves: it rides into the hero, comes along with the reader and wags its tail at the
footer. Those are the page's own (`apps/site/src/components/landing/`), cut from the sheets in
`docs/design/mascot/grids` by `apps/site/scripts/cut-mascot-motion.ts`. In the hero it waves only once it has stopped:
while it rides in, and when a click sends it off and back, it is the riding cat (`landing/HeroRiding.astro`).

**The companion** (`Mate.astro`, its rules in `apps/site/src/companion/`) is the cat that comes along with the reader,
on the landing page and in the docs. It has a home, and it leaves it only when it is clicked.

- **At home it is where it always is.** On the landing page it rides along the window's foot with the scroll, with a
  mouse and with a finger, and is never away: when the page stops it steps aside from the words if a step does it. In
  the docs it stands in the bottom right corner, and never on a word there: where the list reaches in, only its head
  looks out.
- **It says that it can be clicked**: a sign, "Click me!", when the page stops. A few times in a visit, once to a
  reader who has clicked it before (`signs.mjs`), and never where there is no mouse.
- **Clicked, it follows the pointer**, and a click on bare ground makes it throw something there: what the chapter is
  about (`roles.mjs`). A click on the cat is a hop. Links, buttons and a selected text keep their clicks.
- **One way back** (`CatBack.astro`), a small button that is there only while the cat is out; Escape does the same. No
  other click sends it home, and nothing else floats over the page. The choice is not kept: a new page has it at home.
- **Out, it is in nobody's way.** It stops where nothing is written or pressed, a hand's width from the pointer, before
  a picture where there is no bare ground, and leaves the window where there is neither.
- **What it carries is the chapter's** (`roles.mjs`): the parcel by the chat apps, the stamp by the approvals, the
  headlight in the night chapter, the flag by the missions. A rest is a coffee, a book, a wave; a long one is sleep,
  and being woken a start.
- The chapters' large pictures of the cat stay where they are: they are the page's, as the small ones on the cards.
- Its pictures are cut to one size by `cut-mascot-companion.ts`. A picture turned to face left has the helmet's and the
  shield's letter turned back (`mascot-letters.ts`), which a mirror in CSS cannot do.

**The games** (`apps/site/src/games/`, on a page through `components/games/Stage.astro`) are about the same cat: on its
scooter in two of them, and behind a desk in Approve or Deny. `/play/` lists them, and each has a page of its own under
it. Approve or Deny is a section of the landing page too, and under it a chapter has all of them, the same cards as the
list (`GameCards.astro`). Special Delivery is on the page of an address that leads nowhere (`Lost.astro`), which helps
the reader on first.

- A game has a folder of its own, and is an entry in `games/catalog.mjs`: its rules and level, its scene, sounds, first
  picture and words. What more than one game uses is in `games/shared/`, which knows none of them by name. What the page
  shows around a run, its buttons, cards and focus, is `components/games/`, the same for every game: a game says what
  happened and never touches the page. `site-games-layout.test.ts` holds these borders, and the docs outside of them.
- Its rules know no screen (`rules.mjs`, `level.mjs`): a run is the same on a phone and on a desk, and there is a way
  past whatever comes. On a wide stage Air Cat can only go farther back, to the edge there is. A new piece of road or another wave is a line in the level, and the game's test plays it.
- What a run gives the player, how much of it there is room for and how long it lasts, is the same in any level, in a file
  of its own (`goods.mjs`). What lasts for a while only is a mark in a ring that gets shorter, beside what is counted
  (`lasts` in the game's `front.mjs`). Nothing comes by chance: a score is a dare to a friend.
- **A game that asks does it on a card of the page's own** (`components/games/Card.astro`), over the canvas: its words are
  as sharp and as large as the reader has them, and are read out. The game says what is on it and where it is (`asked` in
  `shared/game.mjs`). It is pulled to a side for an answer; a finger the browser took for itself (`pointercancel`) is
  none, and beside the card the page still moves under a finger.
- What the agents ask in Approve or Deny is written in each language by itself (`cards.en.mjs`, `cards.id.mjs`), with its
  own offices, money and jokes. The small line holds the answer, for somebody who knows nothing of the trade; as many
  are to approve as to deny at every level, and what a thing sounds like does not give it away. Which of them come is
  chance, and a shift is as hard whichever they are. What comes of a mistake is one line, the one a player tells a
  friend. No person, company or brand is real. How long each line may be is in the cards' test, measured on the
  smallest stage.
- The cat and whatever it meets are pictures, cut by `cut-mascot-game.ts`. Only the town behind them is drawn in code
  (`shared/town.mjs`): flat hills, houses and wires in the site's colours, by day and by night, nothing with a face.
- Who is in the cat's way is what breaks an agent's day, a bug, a pop-up, a server in a bad mood, and nobody is hurt: what
  the cat throws puts them right, with a tick, and a cat that has had enough sits down or comes down on a parachute.
- **What is there before anybody plays is the game's own first frame**, drawn at build time (`poster.mjs`). The game is
  fetched when Play is pressed: a reader who plays nothing pays for nothing.
- A mouse that steers is held on the stage during a run (`shared/mouse.mjs`): Escape lets it go, and the game rests.
- It takes its keys only while it is played, stops when nobody looks, is silent until its sound is turned on, and keeps
  the best score in the browser and nowhere else. The site's counter is told that a run began, how it ended and that it
  was shared (`counted.mjs`): which game and a few numbers, and nothing of who plays.
- While it is played the companion is away (`nouride:play`), and at home when the game is over.
- **The card after a run has one way to share it** (`ShareSheet.astro`): a picture drawn on the reader's own device, in a
  story's shape first, and the link that dares a friend. On the picture the score is the largest thing, on a clear sky
  over the cat in the scene the run ended in (`ended` in the game's `picture.mjs`), and nothing to read stands where an
  app lays its own buttons (`SIZES` in `shared/share.mjs`). It is not sent anywhere from here, and the page does not say
  that a picture carries a link.
- The pictures on the list's cards and behind a shared address are drawn by the game too (`draw-games.ts`): drawn again
  after a change to what a game looks like.

**The manual's demos** (`apps/site/src/demos/`, each in the one frame, `components/demos/Frame.astro`) let a reader try
what a page explains: which machine and what to run there, an approval to answer, a mission's night, a schedule said in
plain words, an agent to make.

- One to a page, right under the heading it explains (`places.mjs`), and the page's own text knows nothing of it: a
  reader without a script, the search and a model reading the page's Markdown get the text whole. The sidebar marks the
  page with the word on the demo's own tag.
- **What it shows is the product's.** A demo has the product's words, rules and commands once more, because a page has
  no daemon to ask, so its test holds each to the code that decides it (`site-demo-*.test.ts`). An answer of a model is
  written beforehand and never made to look asked for.
- It says in one line at its foot that it is a simulation and that nothing is sent, or that the command it writes is
  not run.
- It opens whole, drawn at build time, on the page's own example where the page has one. What a reader changes is drawn
  again in place, without a jump under the finger, and said to a screen reader where the change is not where they are.
- No mascot in it, and none beside it but the corner cat, which hops when a reader gets to the end. The pixel cat in the
  Agents demo is that agent's own in the Office, drawn by the dashboard's code.
- Its styles are one sheet (`demos.css`) in the site's own tokens, fetched by a page that has a demo and by no other.

A picture no pose holds (asleep on the scooter, the stamp in its paw, the tumble, the scooter in flight) is generated with a
pose beside it as the reference, never drawn by hand in code, and so is whoever the cat meets in a game, in the same line and
colours; the ones in use are in `docs/design/mascot/drawn`.

Three poses are also cut into parts, for motion that moves the tail, an ear or the head where a pose can only be
moved whole: the cat standing as it does at the landing page's footer, the cat riding at speed, and the waving cat.
The parts are the pose's own pixels and never a redrawing: a cat drawn again by hand is another cat (tried and
refused, 2026-11-12). `apps/site/scripts/cut-mascot-pieces.ts` cuts them along the lines in `mascot-piece-cuts.ts`,
each on the pose's canvas, so laid over each other they are the pose, into `packages/shared/assets/mascot/pieces`;
`apps/site/src/components/mascot/rigs.mjs` says what hangs from what and where each part turns. The standing cat is
the docs' corner cat and the riding cat the hero's; the waving cat is cut and put together and waits for a page. What
the art does not hold cannot be cut: no pose shows the scooter without the cat, and the wheels are painted at an
angle, so they do not spin. `mascot-pieces.test.ts` holds the pieces to the cut and the pages to the pieces.

A pixel cat waits as well, for motion no painted pose holds: 32 pixels a side, placed by hand, in
`docs/design/mascot/pixel`. It keeps the helmet's letter, the sunglasses, the hoodie and the tail's white tip, and
not the painting, so it is a second look and is used only where the owner asks for it. `make-sprite.mjs` there holds
its pixels as rows of letters and its moves (standing, walking, waving, hopping) as frames, and writes the sheet: a
new move is a few rows and a list of frames, never a part turned or scaled, which breaks a pixel drawing's grid. Below
32 the letter and the sunglasses cannot both be read; much above it a frame is no longer cheap to draw again.
`mascot-pixel-sprite.test.ts` holds the sheet to the script.

At most one mascot per view, beside the content it explains and never on top of it; Home is the one
exception its mockup draws, a small one beside the card it explains. Work's overview is another, as its mockup
draws it: the greeting's cat, the rider on each road, and a small cat on each card of what is helping out. The
landing page is the other: a chapter has its own cat, and the companion is that cat, out of its picture and never
beside it. No mascot in a table, a form or a dialog's body. A view that reads as plain information gets none. The docs
are the exception to that (the owner's call, 2026-11-12): one small cat at the foot of the window's right edge, under the table of contents, for company on
a long read (`apps/site/src/components/DocsCat.astro`). It is the footer's cat, standing and facing the reader,
drawn mirrored so that it looks at the page and not at the window's edge; the letter on its helmet is a piece of its
own, turned back so that it still reads. It explains nothing and covers nothing: it is drawn only where the window is wide enough for that corner, and where a
line of the table of contents still reaches in, it is under the edge and comes up only to be glad with a reader who
finished a demo (`companion/corner.mjs`). It wags its tail faster when pointed at and hops when clicked. It is the landing page's companion at rest, and the same
switch sends it off. In the dashboard a pose is `<Mascot
pose=…>` or `<EmptyState pose=…>`; which state takes which pose is the table in v0.8.24's RFC
("The new look, as built").

## Layout

- Laptop and wider (1024px): the sidebar, whole or folded to its icons. Unfolded phone and tablet (600px to
  1023px, the `rail` breakpoint): the same sidebar as its icons only. Phone (below 600px): a tab bar at the
  bottom (Home, Chats, Work, Agents, More),
  with Work holding missions, approvals and jobs under one badge. No sidebar drawer on a phone.
- The floating chat (`commons/components/floating-chat`): a round button with an agent's face on every page
  but Chats, 3.5rem across, and the panel it opens. On a phone the button stands above the tab
  bar, never over it; where the menu is beside the page it is in the window's corner. A page that scrolls leaves it room at
  its end (`PAGE_BOTTOM`). A page held to the window runs under it, to the page's own margin (`HELD_BOTTOM`),
  and what scrolls in its card ends with room to bring the last row clear (`HELD_END`): no band is kept
  blank for the button. The panel is
  a card over the button from a tablet's width up, with the page under it in reach, and a sheet on a phone.
  It is the one floating button: a page adds no second.
- What can be pressed shows the hand: every enabled `<button>`, whatever it looks like (a card, a chip, a
  round face), by one rule in `main.css`. A class that says another cursor (a drag handle's) still wins.
- Home, in order: what needs the person, what is moving, Quick Chat, the agents. On a phone the floating
  chat's button stands in for Quick Chat: a floating button never covers a field.
- The menu by how often a page is opened: Home, Chats, Work, Agents; then Skills, Memory; everything set up
  once behind Settings, a page of grouped cards with a search. A section's other pages are tabs over it.
- One tab bar, `SegmentedTabs`, with one look: a section's tabs, a page's own, a list's filter, a form's switch. Bars
  differ in width alone (`fill`), and links take its two classes (`SEGMENTED_BAR`, `segmentClass`). Beside it the search
  (`SearchInput` with `ROW_SEARCH`) and the pickers (`SearchSelect` and what is made of it) are 40px tall with 14px
  corners, 46px to a finger, and follow it from the left: a page passes no height, radius or colour of its own.
  `one-tab-bar.test.ts` holds pages to it.
- An approval is answered where it is asked: in the chat as well as on its page.
- A choice is never hidden or refused for a capability it lacks (a coding CLI with no mode Nouride can set to ask
  before a command, for any agent, the orchestrator too): it is offered, with a hint beside it saying what it lacks,
  and the person picks. Hiding it without a word reads as a bug.
- Every multi-column layout collapses explicitly below 768px.
- A height taken from the screen is `dvh` (`h-dvh`, `max-h-[90dvh]`), never `vh` or `h-screen`: a phone
  browser's `vh` is the screen with its toolbar put away, taller than what is seen. Two height classes on
  one element are not a fallback: the one written later in the stylesheet wins, whatever their order in
  the class.
- Nothing lies over the phone's tab bar: a toast stands above it.
- A page scrolls as a page. Its own tabs, filter and search go in one `StickyBar`, which stays at the top
  of the window while the page scrolls under it; its own list is a `ListCard`, shown in full, or cut short
  with one press to open it where another card follows. A list scrolls inside its card on Files, the
  Workspace and Logs alone, where the path or the filters over it have to stay. A new page is not held to
  the window without that reason.
- A search stays in reach: in the page's `StickyBar`. One that belongs to a part of the page under the row
  (a tab's panel, a card) is drawn into the row by that part with `StickyTools`, and one asked on a button
  is a `SearchForm`. No list is given a box of its own that scrolls inside a page that scrolls
  (`overflow-y-auto`, `overscroll-contain`): the box keeps the wheel and moves nothing, so the page stands
  still under the pointer. Check a page with the wheel over the middle of its list, not by scrolling it
  from a script.
- A row of a list is one thing to press. Where it opens something under it, the whole line is the button
  and what leaves the page is a named button inside what opened. What a press opens is shown where the
  press was (a cat picked in the Office has its card under the Office, not in a row far below), so nothing
  ever has to move the page under the pointer, and what opened can be closed from where it is.
- A page held to the window (`fillsViewport`, `FILL_PAGE`) has its padding inside the height it is held to,
  so what runs past the window has none under it: `FILL_PAGE` carries a foot for that. Its list is a
  `ScrollArea`, which ends with `HELD_END`.

## Implementation constraints

- Only the host project's dependencies: Tailwind CSS and daisyUI; nothing else without the owner's word.
- daisyUI for accessible primitives, the tokens above for the brand: default daisyUI theming does not
  define it.
- Motion in native CSS/Tailwind only, and only where something changed (the dashboard's motion
  conventions: keyframes in `main.css`, dialogs through `Leaving`, lists through `useMotionList`).
- What is loading is drawn as its shape, never a spinner in the middle of a blank page: `ListLoading` for a list,
  `DetailLoading`, `CardLoading` and `TextLoading` (`Skeleton.tsx`) for a page about one thing, a card and a file
  being read. A list never shows its empty state before the answer says it is empty. A spinner is for one thing
  being done in a button (`list-loading.test.ts`).

## Anti-slop pre-flight

- No repetitive split layouts, empty bento cells, excessive eyebrows, fake dashboards or fake precision
  metrics, and no decorative copy without product meaning.
- Playful means the mascot and the words, not more colours: one accent per job, as listed above.
- Re-read every visible string for clear grammar, honest claims and a plain voice.

## For a public page

A landing page or another public surface also takes the anti-slop design book in
`design-book/taste.md` beside this file, with these rules deciding where the two disagree.
