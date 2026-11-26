import { expect, test } from "./installation.js";
import { browserHeaders, identifier, login, password } from "./management.js";
import { updateHarness } from "./provider-updates.js";
import { slackHarness } from "./slack-session.js";

const settings = {
  providerName: "Notes",
  endpoint: "https://notes.example/mcp",
  network: "public",
  allowPlaintextCredentials: false,
  protocolVersion: "2026-07-28",
  credential: { type: "none" },
};

function expectConflict(result: { status: number; body: unknown }) {
  expect(result.status).toBe(409);
  expect(result.body).toMatchObject({
    error: { code: "CONNECTION_SHORTCUT_NAME_CONFLICT" },
  });
}

test("Owner Connection labels reserve portable shortcut names and renames preserve grants", async ({
  installation,
}) => {
  const setup = await installation.setupOwner(identifier, password);
  expect(setup.code, setup.stderr).toBe(0);
  const server = installation.serve();
  await server.ready();
  const headers = browserHeaders(
    installation.url,
    await login(installation.url),
  );
  const management = `${installation.url}/api/management/v1`;
  const create = (name: string) =>
    fetch(`${management}/connections`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...settings, name }),
    });
  const inspect = (path: string) => fetch(`${management}/${path}`, { headers });

  const workResponse = await create("Notion.Work");
  expect(workResponse.status).toBe(200);
  const work = await workResponse.json();
  const duplicate = await create(" NOTION--Work ");
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({
    error: {
      code: "CONNECTION_SHORTCUT_NAME_CONFLICT",
      message: expect.stringMatching(/connection name/i),
    },
  });

  const privateResponse = await create("Notion.Private");
  expect(privateResponse.status).toBe(200);
  const personal = await privateResponse.json();
  const groupResponse = await fetch(`${management}/access-groups`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Notion policy" }),
  });
  expect(groupResponse.status).toBe(200);
  const group = await groupResponse.json();
  const groupPath = `access-groups/${group.id}`;
  const grant = await fetch(
    `${management}/${groupPath}/grants/${personal.id}`,
    {
      method: "PUT",
      headers,
      body: JSON.stringify({ revision: group.revision, mode: "selected" }),
    },
  );
  expect(grant.status).toBe(200);
  const grantState = await grant.json();
  const connectionPath = `connections/${personal.id}`;
  const rename = (name: string, revision: number) =>
    fetch(`${management}/${connectionPath}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ ...settings, name, revision }),
    });

  const conflict = await rename("Notion Work", personal.revision);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({
    error: { code: "CONNECTION_SHORTCUT_NAME_CONFLICT" },
  });
  const unchanged = await inspect(connectionPath);
  expect(unchanged.status).toBe(200);
  expect(await unchanged.json()).toMatchObject(personal);
  const unchangedGroup = await inspect(groupPath);
  expect(unchangedGroup.status).toBe(200);
  expect(await unchangedGroup.json()).toMatchObject(grantState);

  const sameReservation = await rename("NOTION--Private", personal.revision);
  expect(sameReservation.status).toBe(200);
  const sameName = await sameReservation.json();
  expect(sameName).toMatchObject({ id: personal.id, name: "NOTION--Private" });
  const moved = await rename("Notes Home", sameName.revision);
  expect(moved.status).toBe(200);
  expect(await moved.json()).toMatchObject({
    id: personal.id,
    name: "Notes Home",
  });
  const movedGroup = await inspect(groupPath);
  expect(movedGroup.status).toBe(200);
  expect(await movedGroup.json()).toMatchObject(grantState);
  expect((await create("notes.home")).status).toBe(409);
  const reused = await create("Notion Private");
  expect(reused.status).toBe(200);
  expect((await reused.json()).id).not.toBe(personal.id);
  const occupied = await inspect(`connections/${work.id}`);
  expect(await occupied.json()).toMatchObject(work);

  expect((await create("K東京")).status).toBe(200);
  expect((await create("...")).status).toBe(409);
  const prefix = "a".repeat(59);
  expect((await create(`${prefix}-tail`)).status).toBe(200);
  expect((await create(prefix)).status).toBe(409);
  expect((await create(`${prefix}B`)).status).toBe(200);
  expect((await create(`${prefix}bc`)).status).toBe(409);
});

test("catalog create and apply honor the same Connection shortcut reservations", async ({
  installation,
}) => {
  const h = await updateHarness(installation);
  try {
    const {
      id: _id,
      connectionRevision: _revision,
      ...createInput
    } = h.selection({ ...h.work, name: " WORK!!! " });
    const preview = await h.request("catalog/create/preview", createInput);
    expect(preview.status).toBe(200);
    expectConflict(
      await h.request("catalog/create", {
        ...createInput,
        confirmation: preview.body.confirmation,
      }),
    );

    const group = await h.group("Catalog policy");
    const grants = await h.grant(group, h.work.id, "selected");
    const connectionPath = `connections/${h.work.id}`;
    const candidate = await h.importRevision({
      ...h.definitionValue,
      summary: "Reviewed update",
    });
    const input = h.selection({ ...h.work, name: "Updated.Work" }, candidate);
    const review = await h.request("catalog/update/preview", input);
    expect(review.status).toBe(200);
    const prepared = await h.request("catalog/update/prepare", {
      ...input,
      confirmation: review.body.confirmation,
    });
    expect(prepared.status).toBe(200);
    const competing = await h.request("connections", {
      ...settings,
      name: "Updated Work",
    });
    expect(competing.status).toBe(200);
    const apply = {
      id: h.work.id,
      connectionRevision: h.work.revision,
      attemptId: prepared.body.attemptId,
      confirmation: review.body.confirmation,
      acknowledgeStale: false,
      confirmUnverifiedAccount: true,
    };
    const before = await h.request(connectionPath);
    expectConflict(await h.request("catalog/update/apply", apply));
    expect(await h.request(connectionPath)).toEqual(before);
    expect((await h.request(`access-groups/${group.id}`)).body).toEqual(grants);

    const released = await h.request(
      `connections/${competing.body.id}`,
      { revision: competing.body.revision },
      "DELETE",
    );
    expect(released.status).toBe(200);
    const applied = await h.request("catalog/update/apply", apply);
    expect(applied.status).toBe(200);
    expect(applied.body).toMatchObject({ id: h.work.id, name: "Updated.Work" });
    expect((await h.request(`access-groups/${group.id}`)).body).toEqual(grants);
    expectConflict(
      await h.request("connections", { ...settings, name: "UPDATED WORK" }),
    );
  } finally {
    await h.close();
  }
});

test("Slack session import and reconnect honor the same Connection shortcut reservations", async ({
  installation,
}) => {
  const h = await slackHarness(installation);
  try {
    const importPath = "connections/slack-session";
    const occupied = await h.request("connections", {
      ...settings,
      name: "Slack.Work",
    });
    expect(occupied.status).toBe(200);
    expectConflict(
      await h.request(importPath, {
        ...h.upstream.session,
        name: "SLACK--Work",
      }),
    );
    expect(h.upstream.calls).toHaveLength(0);

    const saved = await h.connect("Slack Home");
    const connectionPath = `connections/${saved.id}`;
    const before = await h.request(connectionPath);
    const reconnect = (name: string) =>
      h.request(importPath, {
        ...h.upstream.session,
        name,
        id: saved.id,
        revision: saved.revision,
      });
    expectConflict(await reconnect("Slack Work"));
    expect(await h.request(connectionPath)).toEqual(before);
    expect(h.upstream.calls).toHaveLength(1);

    const reconnected = await reconnect("Slack Personal");
    expect(reconnected.status).toBe(200);
    expect(reconnected.body).toMatchObject({
      id: saved.id,
      name: "Slack Personal",
    });
    expectConflict(
      await h.request("connections", { ...settings, name: "Slack.Personal" }),
    );
  } finally {
    await h.close();
  }
});
