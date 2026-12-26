/**
 * What each page's "Ask Nouva" button writes in the chat box: the page's own job, put as a request to the orchestrator,
 * with a gap ("…") where the person says what they want. A person who does not know the form on the page asks the agent
 * that does, and reads the message before sending it; nothing is sent from the page. One list, so every page's words sit
 * together and read alike.
 */

export interface PageAsk {
  /** Finishes the button's label after the agent's name: "to create an agent" reads "Ask Nouva to create an agent". */
  task: string;
  /** The message written in the chat box, for the person to finish and send. */
  message: string;
}

export const PAGE_ASKS = {
  agents: { task: "to create an agent", message: "I'd like a new agent. What it should do: … Which chat app it should answer on: … Please set it up for me." },
  // To create, not to find: the page has its own search (Explore), and "find a skill" was not read as the way to have one written.
  skills: { task: "to create a skill", message: "Write a skill so my agents can … Use what you learned from our work on it, or bring one in if a good one exists. Show me before you add it." },
  connectors: { task: "to connect a service", message: "Connect my agents to … so they can … Tell me what you need from me." },
  automations: { task: "to make an automation", message: "Make an automation for me: when …, do … and send me the result here. Or change one I have: …" },
  missions: { task: "to draft a mission", message: "Draft a mission: … I will start it once it looks right." },
  work: { task: "to take on a task", message: "I have a task that will take a while: … Take it on and tell me how it goes." },
  // About both, not "to remember something": the page is Knowledge & Memory, and remembering is one of the things asked of it.
  memory: { task: "about knowledge and memory", message: "About what my agents know and remember: …" },
  people: { task: "to add someone", message: "Add someone to People, or update them: their name is …, and they reach us on …" },
  groups: { task: "about a group", message: "In the group …, I'd like my agents to …" },
  models: { task: "to add a model", message: "Add a model for my agents from … Ask me for the key when you need it." },
  integrations: { task: "to connect a chat app", message: "Connect my agents to … (Telegram, Discord or WhatsApp). Walk me through what you need." },
  webSearch: { task: "to set up web search", message: "Set up web search for my agents. Tell me which one you suggest and what you need from me." },
  secrets: { task: "to save a key", message: "I want to save a key for … Ask me for it when you are ready." },
  access: { task: "about who may talk to my agents", message: "Let … talk to my agents on … Or tell me who is waiting to." },
  logs: { task: "to read the logs", message: "Read the recent logs and tell me, in plain words, whether anything is wrong." },
  system: { task: "how this machine is doing", message: "How is this machine doing? Check its memory and its disk, and tell me in plain words." },
  files: { task: "what can be cleared", message: "Look at what takes the most room in my agents' workspaces, and tell me in plain words what is safe to delete. Do not delete anything yet." },
  transfer: { task: "about export and import", message: "I want to take this Nouride to another machine, or bring one in here: … Tell me what goes with it and what does not, and walk me through it." },
  box: { task: "how the box is doing", message: "How is my box doing? Check its disk, its memory and its updates, and tell me in plain words." },
} as const satisfies Record<string, PageAsk>;

/**
 * On the Semantic search card of Memory's settings: the form asks for a provider that embeds and a model's name, which
 * a person who has neither cannot fill in. The agent can set one up, whichever of the three places it runs in.
 */
export const SEMANTIC_SEARCH_ASK: PageAsk = {
  task: "to set up semantic search",
  message:
    "Set up search by meaning for my agents' memory. I'd like the embedding model to run … (on this machine, on another server of mine, or with a cloud service). Tell me what you suggest and what you need from me before you install anything.",
};

/**
 * On the Models page's Coding CLIs, in the explanation above the list: a general question, for a person who does not
 * know what one is or why an agent would work inside one. The header's ask on that page is about adding a model, which
 * is the other tab's.
 */
export const CODING_CLIS_ASK: PageAsk = {
  task: "about coding CLIs",
  message: "Tell me about coding CLIs here: what one is, what an agent that works inside one is good for, and what I would need to start using one on this server.",
};

/** On a mission's page, to its own agent, who is told how the mission stands with the message: which one it is stands in the words too. */
export const missionAsk = (name: string): string => `About the mission "${name}": …`;

/** The same on one automation's page: the request names the automation, so the agent knows which one is meant. */
export const automationAsk = (name: string): PageAsk => ({ task: "to change it", message: `Change my automation "${name}": …` });
