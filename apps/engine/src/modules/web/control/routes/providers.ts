/**
 * Provider profiles: the endpoints agents run against, and what they offer.
 */

import type { ProviderProfileView } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { ProviderField } from "@/modules/config/settings/providers.ts";
import { bundledOrigin, bundledState } from "@/modules/config/nougate-profiles.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody, providerHeaders } from "../payloads.ts";
import { NOT_CHANGED, NO_SETTINGS, notSaved, probed } from "../plain.ts";

/** Each field a provider's save can be refused for, as the Models page's form names it. */
const PROVIDER_FIELDS: Record<ProviderField, string> = {
  name: "the provider's name",
  kind: "the kind",
  baseUrl: "the base URL",
  apiKey: "the API key",
  headers: "the extra headers",
};

/** A name another provider has, in the words of the form that adds one. */
const TAKEN = "There is a provider with this name already. Give this one another name, or change that one with its Edit button.";

export function registerProviderRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/providers", (c) => {
    if (!deps.settings) return c.json({ providers: [], editable: false } satisfies { providers: ProviderProfileView[]; editable: boolean });
    // A profile on the gateway this build carries says where it stands: off, no account, or ready (`nougate-profiles.ts`).
    const gateway = { origin: deps.llmGateway?.carried && deps.ctx.config ? bundledOrigin(deps.ctx.config) : null, running: deps.llmGateway?.current() ?? null };
    const providers = deps.settings.providerProfiles().map((profile) => {
      const bundled = bundledState(profile.baseUrl, gateway);
      return bundled ? { ...profile, bundled } : profile;
    });
    return c.json({ providers, editable: true } satisfies { providers: ProviderProfileView[]; editable: boolean });
  });

  control.post("/providers", async (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const result = await deps.settings.saveProvider({
      name: String(body.name ?? ""),
      kind: String(body.kind ?? ""),
      baseUrl: String(body.baseUrl ?? ""),
      actor: principal.actor,
      ...(body.adding === true ? { adding: true } : {}),
      ...(typeof body.apiKey === "string" ? { apiKey: body.apiKey } : {}),
      ...(providerHeaders(body.headers) ? { headers: providerHeaders(body.headers)! } : {}),
    });
    return result.ok ? c.json(result satisfies { ok: true; restartRequired: boolean }) : c.json({ error: result.error, plain: result.taken ? TAKEN : notSaved(result.field && PROVIDER_FIELDS[result.field]) }, 400);
  });

  control.delete("/providers/:name", async (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const name = c.req.param("name");
    const result = await deps.settings.removeProvider(name, principal.actor, () =>
      deps.registry
        .all()
        .filter((agent) => agent.config.llm.provider === name)
        .map((agent) => agent.config.id),
    );
    return result.ok ? c.json(result satisfies { ok: true; credentialRemoved?: boolean; keyStays?: "used" | "failed"; secret?: string }) : c.json({ error: result.error, plain: NOT_CHANGED }, 400);
  });

  /**
   * The provider form's Test Connection: an endpoint tried without saving, with what the form holds.
   *
   * Asked the way a request through the profile is, the form's extra headers included: a gateway that wants one
   * beside the key refused the test of a profile whose every turn worked. `name` is the saved profile the form edits:
   * its key and its headers' values, never sent to the page, are used where the form left them as saved.
   */
  control.post("/providers/probe", async (c) => {
    if (!deps.setup) return c.json({ error: "probing is not available" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const headers = providerHeaders(body.headers);
    const result = await deps.setup.test({
      kind: String(body.kind ?? "openai"),
      baseUrl: String(body.baseUrl ?? ""),
      apiKey: String(body.apiKey ?? ""),
      ...(typeof body.name === "string" ? { name: body.name } : {}),
      ...(headers ? { headers } : {}),
    });
    return c.json(probed(result) satisfies { ok: boolean; models: string[]; error?: string; plain?: string });
  });

  /**
   * List models for a saved provider profile, resolving its credential server-side.
   *
   * Asked the way every request through the profile is, its own `headers` included: a gateway that wants one beside
   * the key refused the listing without it, while every turn through the same profile worked.
   */
  control.get("/providers/:name/models", async (c) => {
    if (!deps.setup) return c.json({ error: "probing is not available" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const name = c.req.param("name");
    let endpoint: ReturnType<ControlDeps["providers"]["endpointFor"]>;
    try {
      endpoint = deps.providers.endpointFor(name);
    } catch {
      return c.json({ ok: false, error: `Unknown or uncredentialed provider profile "${name}"` }, 404);
    }

    return c.json(probed(await deps.setup.probe(endpoint)) satisfies { ok: boolean; models: string[]; error?: string; plain?: string });
  });
}
