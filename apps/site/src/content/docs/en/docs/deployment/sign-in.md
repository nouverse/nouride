---
title: Sign in with Nouverse
description: Self-hosted editions sign in with a local password; Nouverse sign-in is in the Pro edition only.
---

Community, the self-hosted edition, signs in to the dashboard with a local password, and
the CLI reaches the daemon with a control token kept in `.nouride/data`. Nothing about signing in
leaves your machine.

**OAuth ("Sign in with Nouverse")** is not in it: the flow is not compiled in, and setting `NOURIDE_OAUTH_ISSUER` makes the daemon refuse to boot rather than ignore it. It exists only in the [Pro edition](/en/docs/deployment/pro/), sold in the [Nouverse Vault](@@PRO_URL@@).
In Pro, the account is found by the email address Nouverse gives for whoever signs in. From 0.8.74 an address that
Nouverse says is not verified opens no account, and the sign-in page asks its owner to verify it first.

For self-hosted deployments, access is managed entirely by you: the dashboard's local account, who may talk to the agents (`nouride access`), and tool approvals (`nouride approvals`, or the dashboard).
