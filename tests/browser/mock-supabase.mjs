import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const port = Number(process.env.SUPABASE_MOCK_PORT ?? 4174);
const memberId = "00000000-0000-4000-8000-000000000101";
const moderatorId = "00000000-0000-4000-8000-000000000102";
const adminId = "00000000-0000-4000-8000-000000000103";
const superAdminId = "00000000-0000-4000-8000-000000000104";
const testPassword = "Test-only-password-123!";
const usersById = new Map();
const usersByEmail = new Map();
const usersByToken = new Map();
const profileRows = new Map();
const donorRows = new Map();
const donations = [];
const requests = [];
const notifications = [];
const requestStats = {
  routes: [],
  signupCount: 0,
  donationUploads: 0,
  donationInserts: 0,
  bloodRequestCalls: 0,
  profileUpdates: 0,
  donorUpdates: 0,
  notificationUpdates: 0,
};

function makeProfile(id, email, role = "member", membershipStatus = "approved", metadata = {}) {
  const now = new Date().toISOString();
  return {
    id,
    full_name: metadata.full_name ?? `Synthetic ${role.replace("_", " ")}`,
    student_id: metadata.student_id ?? `SYN-${id.slice(-3)}`,
    email,
    phone: "01900000001",
    department: metadata.department ?? "Computer Science",
    program: metadata.program ?? "BSc CSE",
    batch: "2025",
    semester: "3",
    member_type: "student",
    avatar_url: null,
    bio: "Synthetic browser-test profile.",
    role,
    membership_status: membershipStatus,
    created_at: now,
    updated_at: now,
  };
}

function makeUser(id, email, role = "member", membershipStatus = "approved", metadata = {}) {
  const user = {
    id,
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: metadata,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const profile = makeProfile(id, email, role, membershipStatus, metadata);
  usersById.set(id, user);
  usersByEmail.set(email, user);
  profileRows.set(id, profile);
  const donorId = `00000000-0000-4000-8000-${id.slice(-12).replace(/^000/, "201")}`;
  donorRows.set(id, {
    id: donorId,
    user_id: id,
    blood_group: "O+",
    last_donation_date: null,
    availability_status: "available",
    availability_note: null,
    preferred_location: "Bandarban",
    eligibility_status: "unknown",
    preferred_contact_method: "platform",
    created_at: user.created_at,
    updated_at: user.updated_at,
  });
  return user;
}

function jwtFor(user) {
  const base64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({
    sub: user.id,
    email: user.email,
    exp: Math.floor(Date.now() / 1000) + 3600,
    role: "authenticated",
  })}.synthetic`;
}

function currentUser(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
  const id = token ? usersByToken.get(token) : null;
  return id ? usersById.get(id) ?? null : null;
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...corsHeaders(response),
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function corsHeaders(response) {
  const origin = response.req?.headers?.origin;
  return {
    "access-control-allow-origin": origin === "http://127.0.0.1:4173" ? origin : "http://127.0.0.1:4173",
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, HEAD, POST, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "apikey, authorization, content-type, x-client-info, accept, range, prefer",
    "access-control-expose-headers": "content-range, content-type, date",
    vary: "Origin",
  };
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function resetTestState() {
  usersById.clear();
  usersByEmail.clear();
  usersByToken.clear();
  profileRows.clear();
  donorRows.clear();
  makeUser(memberId, "member@example.invalid");
  makeUser(moderatorId, "moderator@example.invalid", "moderator");
  makeUser(adminId, "admin@example.invalid", "admin");
  makeUser(superAdminId, "super-admin@example.invalid", "super_admin");
  donations.length = 0;
  requests.length = 0;
  notifications.length = 0;
  requestStats.routes.length = 0;
  requestStats.signupCount = 0;
  requestStats.donationUploads = 0;
  requestStats.donationInserts = 0;
  requestStats.bloodRequestCalls = 0;
  requestStats.profileUpdates = 0;
  requestStats.donorUpdates = 0;
  requestStats.notificationUpdates = 0;
  notifications.push({
    id: "00000000-0000-4000-8000-000000000901",
    user_id: memberId,
    title: "Synthetic donation notice",
    title_bn: "কৃত্রিম রক্তদানের বিজ্ঞপ্তি",
    message: "A synthetic donation record is ready for review.",
    message_bn: "একটি কৃত্রিম রক্তদানের রেকর্ড পর্যালোচনার জন্য প্রস্তুত।",
    notification_type: "donation",
    is_read: false,
    read_at: null,
    is_dismissed: false,
    related_record_id: null,
    related_entity_type: null,
    related_entity_id: null,
    dedupe_key: "playwright:synthetic-donation",
    metadata: {},
    created_at: new Date().toISOString(),
  });
}

function matchesFilter(row, key, value) {
  if (!value?.startsWith("eq.")) return true;
  const expected = decodeURIComponent(value.slice(3));
  return String(row[key]) === expected;
}

function tableRows(table, url, user) {
  const rows = {
    profiles: [...profileRows.values()],
    donor_profiles: [...donorRows.values()],
    donation_records: donations,
    donation_gallery: [],
    donor_public_profiles: [...profileRows.values()].map((profile) => {
      const donor = donorRows.get(profile.id);
      return {
        id: profile.id,
        full_name: profile.full_name,
        department: profile.department,
        program: profile.program,
        semester: profile.semester,
        member_type: profile.member_type,
        avatar_url: null,
        bio: profile.bio,
        blood_group: donor?.blood_group ?? "O+",
        last_donation_date: donor?.last_donation_date ?? null,
        availability_status: donor?.availability_status ?? "unavailable",
        first_verified_donation_date: null,
        verified_donation_count: 0,
      };
    }),
    donor_gallery_public: [],
    notifications,
    notification_preferences: [{
      user_id: user?.id ?? memberId,
      locale: "en",
      in_app_enabled: true,
      email_enabled: false,
      blood_request_enabled: true,
      donation_enabled: true,
      community_enabled: true,
      updated_at: new Date().toISOString(),
    }],
    posts: [],
    blood_requests: requests,
    blood_request_private_details: [],
    blood_request_public_stats: requests.map((request) => ({
      request_id: request.id,
      matched_donor_count: 0,
      interested_donor_count: 0,
    })),
    blood_request_moderators: [],
    blood_request_coordination: [],
  }[table] ?? [];

  return rows.filter((row) =>
    [...url.searchParams.entries()]
      .filter(([key]) => key !== "select" && key !== "order" && key !== "limit")
      .every(([key, value]) => matchesFilter(row, key, value)),
  );
}

function addRequest(user, body) {
  const request = {
    id: randomUUID(),
    requester_id: user.id,
    blood_group: body.requested_group,
    units: body.requested_units,
    hospital: body.requested_hospital,
    location: body.requested_location,
    needed_by: body.requested_by,
    urgency: body.requested_urgency,
    status: "pending_review",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  requests.push(request);
  requestStats.bloodRequestCalls += 1;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
  if (request.method === "OPTIONS") {
    response.writeHead(204, corsHeaders(response));
    response.end();
    return;
  }
  if (request.method === "GET" && url.pathname === "/__test/healthz") {
    sendJson(response, 200, { status: "ok" });
    return;
  }
  if (request.method === "POST" && url.pathname === "/__test/reset") {
    resetTestState();
    sendJson(response, 200, { status: "reset" });
    return;
  }
  if (request.method === "GET" && url.pathname === "/__test/state") {
    sendJson(response, 200, {
      ...requestStats,
      notifications: notifications.map(({ is_read, is_dismissed }) => ({ is_read, is_dismissed })),
      donationCount: donations.length,
      requestCount: requests.length,
      routeNames: [...new Set(requestStats.routes)],
    });
    return;
  }

  requestStats.routes.push(`${request.method} ${url.pathname}`);
  if (url.pathname === "/auth/v1/signup" && request.method === "POST") {
    const body = await readJson(request);
    const email = String(body.email ?? "").trim().toLowerCase();
    if (usersByEmail.has(email)) {
      sendJson(response, 422, { message: "User already registered", code: "user_already_exists" });
      return;
    }
    const metadata = body.data ?? {};
    const id = randomUUID();
    const user = makeUser(id, email, "member", "pending", metadata);
    user.email_confirmed_at = null;
    usersById.set(id, user);
    usersByEmail.set(email, user);
    profileRows.set(id, makeProfile(id, email, "member", "pending", metadata));
    requestStats.signupCount += 1;
    sendJson(response, 200, { user, session: null });
    return;
  }
  if (url.pathname === "/auth/v1/token" && request.method === "POST") {
    const body = await readJson(request);
    const user = usersByEmail.get(String(body.email ?? "").trim().toLowerCase());
    if (!user || body.password !== testPassword) {
      sendJson(response, 400, { message: "Invalid login credentials", error_code: "invalid_credentials" });
      return;
    }
    const accessToken = jwtFor(user);
    usersByToken.set(accessToken, user.id);
    sendJson(response, 200, {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: `synthetic-refresh-${user.id}`,
      user,
    });
    return;
  }
  if (url.pathname === "/auth/v1/user" && request.method === "GET") {
    const user = currentUser(request);
    if (!user) {
      sendJson(response, 401, { message: "Invalid token", code: 401 });
      return;
    }
    sendJson(response, 200, user);
    return;
  }
  if (url.pathname === "/auth/v1/logout" && request.method === "POST") {
    response.writeHead(204, corsHeaders(response));
    response.end();
    return;
  }

  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    const rpc = url.pathname.split("/").at(-1);
    const body = await readJson(request);
    if (rpc === "create_blood_request") {
      const user = currentUser(request);
      if (!user) {
        sendJson(response, 401, { message: "Unauthorized" });
        return;
      }
      addRequest(user, body);
    }
    response.writeHead(204, corsHeaders(response));
    response.end();
    return;
  }

  if (url.pathname.startsWith("/rest/v1/")) {
    const table = url.pathname.slice("/rest/v1/".length);
    const user = currentUser(request);
    if (table === "profiles" && request.method === "PATCH") {
      const values = await readJson(request);
      if (user) {
        Object.assign(profileRows.get(user.id), values, { updated_at: new Date().toISOString() });
        requestStats.profileUpdates += 1;
      }
      response.writeHead(204, corsHeaders(response));
      response.end();
      return;
    }
    if (table === "donor_profiles" && request.method === "PATCH") {
      const values = await readJson(request);
      for (const donor of tableRows(table, url, user)) {
        Object.assign(donor, values, { updated_at: new Date().toISOString() });
      }
      requestStats.donorUpdates += 1;
      response.writeHead(204, corsHeaders(response));
      response.end();
      return;
    }
    if (table === "notifications" && request.method === "PATCH") {
      const values = await readJson(request);
      for (const notification of tableRows(table, url, user)) {
        Object.assign(notification, values);
      }
      requestStats.notificationUpdates += 1;
      response.writeHead(204, corsHeaders(response));
      response.end();
      return;
    }
    if (table === "notification_preferences" && ["POST", "PATCH"].includes(request.method)) {
      await readJson(request);
      response.writeHead(204, corsHeaders(response));
      response.end();
      return;
    }
    if (table === "donation_records" && request.method === "POST") {
      const body = await readJson(request);
      donations.push({
        ...body,
        id: randomUUID(),
        verification_status: "pending",
        verified_by: null,
        verification_date: null,
        admin_note: null,
        created_at: new Date().toISOString(),
      });
      requestStats.donationInserts += 1;
      response.writeHead(201, { ...corsHeaders(response), "content-range": "*/1" });
      response.end();
      return;
    }
    if (request.method === "POST") {
      await readJson(request);
      response.writeHead(201, corsHeaders(response));
      response.end();
      return;
    }
    const rows = tableRows(table, url, user);
    const filters = [...url.searchParams.entries()].filter(([key]) =>
      ["id", "user_id", "donor_id", "request_id", "status", "role", "membership_status", "is_read", "is_dismissed"]
        .includes(key),
    );
    const filteredRows = rows.filter((row) =>
      filters.every(([key, value]) => matchesFilter(row, key, value)),
    );
    if (request.method === "HEAD") {
      response.writeHead(200, {
        ...corsHeaders(response),
        "content-range": `*/${filteredRows.length}`,
      });
      response.end();
      return;
    }
    sendJson(response, 200, filteredRows, {
      "content-range": `0-${Math.max(filteredRows.length - 1, 0)}/${filteredRows.length}`,
    });
    return;
  }

  if (url.pathname.startsWith("/storage/v1/object/")) {
    if (url.pathname.includes("/sign/")) {
      const signedURL = url.pathname.replace("/storage/v1", "");
      sendJson(response, 200, { signedURL: `${signedURL}?token=synthetic` });
      return;
    }
    if (request.method === "POST") {
      requestStats.donationUploads += 1;
      sendJson(response, 200, { Key: url.pathname.replace("/storage/v1/object/", "") });
      return;
    }
    if (request.method === "DELETE") {
      sendJson(response, 200, []);
      return;
    }
  }

  sendJson(response, 404, { message: "Not found" });
});

server.on("upgrade", (request, socket) => {
  const websocketKey = request.headers["sec-websocket-key"];
  if (!websocketKey || !request.url?.startsWith("/realtime/v1/websocket")) {
    socket.destroy();
    return;
  }
  const accept = createHash("sha1")
    .update(`${websocketKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write([
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${accept}`,
    "",
    "",
  ].join("\r\n"));

  let buffer = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const masked = (second & 0x80) !== 0;
      const maskOffset = masked ? 4 : 0;
      if (buffer.length < offset + maskOffset + length) return;
      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskOffset;
      const payload = Buffer.from(buffer.subarray(offset, offset + length));
      if (mask) payload.forEach((value, index) => { payload[index] = value ^ mask[index % 4]; });
      buffer = buffer.subarray(offset + length);
      if ((first & 0x0f) === 0x8) {
        socket.end();
        return;
      }
      let message;
      try {
        message = JSON.parse(payload.toString("utf8"));
      } catch {
        continue;
      }
      const [joinRef, ref, topic, event] = message;
      if (event === "phx_join" || event === "heartbeat") {
        const replyTopic = event === "heartbeat" ? "phoenix" : topic;
        const frame = Buffer.from(JSON.stringify([
          joinRef,
          ref,
          replyTopic,
          "phx_reply",
          { status: "ok", response: {} },
        ]));
        const header = frame.length < 126
          ? Buffer.from([0x81, frame.length])
          : Buffer.from([0x81, 126, (frame.length >> 8) & 0xff, frame.length & 0xff]);
        socket.write(Buffer.concat([header, frame]));
      }
    }
  });
});

resetTestState();
server.listen(port, "127.0.0.1");
