/**
 * The one page the server writes itself where a person lands outside the dashboard: a guest link's password, a guest
 * link that is not there, a link opened by somebody not signed in, and any address that is no page. Each is the cat for its state over a card, and a line
 * saying it is Nouride's, in the dashboard's colours, so a guest and a member see the same product (a bare page in
 * the browser's own serif read as broken). The dashboard's own 404 (`RouteError.tsx`) draws the same cat and words.
 *
 * Its look is a stylesheet and its pictures are files (`/dashboard/brand/`, `scripts/sync-brand.ts`), so it runs no
 * script and carries no inline style: the dashboard's policy and a guest page's both take it as it is. Every word
 * passed in is the caller's markup, already written as text where it came from a person.
 */

/** Where the page's stylesheet, the cat and the faces are: copied into the dashboard's build. */
const BRAND_PATH = "/dashboard/brand";
const SITE = "https://nouride.com";

/** The cat for each state, as the dashboard's `Mascot.tsx` names them: lost over a map, the shield. */
type PagePose = "lost" | "security";

export function nouridePage(input: { title: string; pose: PagePose; body: string }): string {
  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta name="robots" content="noindex, nofollow"><title>${input.title} · Nouride</title><link rel="stylesheet" href="${BRAND_PATH}/page.css"><link rel="icon" href="/dashboard/favicon.png"></head>`,
    `<body><img class="cat" src="${BRAND_PATH}/${input.pose}.webp" alt=""><main class="card">${input.body}</main>`,
    `<footer><img src="/dashboard/favicon.png" alt="">Powered by <a href="${SITE}" rel="noopener">Nouride</a></footer></body></html>`,
  ].join("");
}

/** An address of the control API opened in a browser that is not signed in here, as the link of a file an agent sent may be. */
export const SIGN_IN_FIRST = nouridePage({
  title: "Sign in to open this",
  pose: "security",
  body: '<h1>Sign in to open this</h1><p>It opens for somebody who is signed in to this Nouride. Sign in, then open the link again.</p><a class="go" href="/dashboard/login">Sign in</a>',
});

/** Any address that is no page: the dashboard's 404, in the same words. */
export const NO_PAGE = nouridePage({
  title: "No page here",
  pose: "lost",
  body: '<h1>No page here</h1><p>This address is not a page of Nouride: a mistyped link, or one from an older version.</p><a class="go" href="/dashboard/">Go to the dashboard</a>',
});
