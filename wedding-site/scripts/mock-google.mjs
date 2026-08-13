/**
 * Stand-in for Google (OAuth token + Drive v3) used by scripts/e2e.mjs.
 * It behaves like the real API for the endpoints this app touches, and writes
 * every "uploaded" file to disk so the test can assert the bytes arrived intact.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export function startMockGoogle({ port = 4545, dir }) {
  fs.mkdirSync(dir, { recursive: true });
  const folders = new Map();
  const sessions = new Map();
  const files = [];

  const readBody = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });

  const json = (res, status, payload, headers = {}) => {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      ...headers,
    });
    res.end(body);
  };

  const save = (name, mimeType, data, parents) => {
    const id = randomUUID();
    fs.writeFileSync(path.join(dir, name), data);
    const record = { id, name, mimeType, size: String(data.length), parents };
    files.push(record);
    return record;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    const body = await readBody(req);

    // --- OAuth ------------------------------------------------------------
    if (url.pathname === "/token" && req.method === "POST") {
      return json(res, 200, { access_token: `mock-access-${Date.now()}`, expires_in: 3600 });
    }

    // --- about.get --------------------------------------------------------
    if (url.pathname === "/drive/v3/about") {
      return json(res, 200, {
        user: { emailAddress: "novios@example.com", displayName: "Paula & Alejandro" },
        storageQuota: { usage: "1048576", limit: "16106127360" },
      });
    }

    // --- files.create (folder) / files.list --------------------------------
    if (url.pathname === "/drive/v3/files" && req.method === "POST") {
      const metadata = JSON.parse(body.toString() || "{}");
      const id = randomUUID();
      folders.set(id, { id, name: metadata.name, mimeType: metadata.mimeType });
      return json(res, 200, {
        id,
        name: metadata.name,
        webViewLink: `https://drive.google.com/drive/folders/${id}`,
      });
    }

    if (url.pathname === "/drive/v3/files" && req.method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      if (q.includes("folder")) {
        return json(res, 200, { files: [...folders.values()] });
      }
      const parent = q.match(/'([^']+)' in parents/)?.[1];
      return json(res, 200, { files: files.filter((f) => f.parents?.includes(parent)) });
    }

    const fileMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (fileMatch) {
      const id = decodeURIComponent(fileMatch[1]);
      if (req.method === "DELETE") {
        const index = files.findIndex((f) => f.id === id);
        if (index >= 0) {
          fs.rmSync(path.join(dir, files[index].name), { force: true });
          files.splice(index, 1);
        }
        res.writeHead(204).end();
        return;
      }
      const folder = folders.get(id);
      if (!folder) return json(res, 404, { error: { message: "File not found" } });
      return json(res, 200, {
        ...folder,
        mimeType: "application/vnd.google-apps.folder",
        webViewLink: `https://drive.google.com/drive/folders/${id}`,
      });
    }

    // --- uploads ----------------------------------------------------------
    if (url.pathname === "/upload/drive/v3/files" && req.method === "POST") {
      const type = url.searchParams.get("uploadType");

      if (type === "resumable") {
        const metadata = JSON.parse(body.toString() || "{}");
        const id = randomUUID();
        sessions.set(id, metadata);
        res.writeHead(200, {
          Location: `http://localhost:${port}/resumable/${id}`,
          "Access-Control-Expose-Headers": "Location",
        });
        res.end();
        return;
      }

      if (type === "multipart") {
        const boundary = /boundary=(.+)$/.exec(req.headers["content-type"] ?? "")?.[1];
        if (!boundary) return json(res, 400, { error: { message: "no boundary" } });
        const parts = splitMultipart(body, boundary);
        if (parts.length !== 2) return json(res, 400, { error: { message: "bad multipart" } });
        const metadata = JSON.parse(parts[0].body.toString());
        const record = save(metadata.name, metadata.mimeType, parts[1].body, metadata.parents);
        return json(res, 200, { ...record, webViewLink: `https://drive.google.com/file/d/${record.id}/view` });
      }
    }

    const resumable = url.pathname.match(/^\/resumable\/([^/]+)$/);
    if (resumable && req.method === "PUT") {
      const metadata = sessions.get(resumable[1]);
      if (!metadata) return json(res, 404, { error: { message: "session gone" } });
      sessions.delete(resumable[1]);
      const record = save(metadata.name, metadata.mimeType, body, metadata.parents);
      return json(res, 200, record, { "Access-Control-Allow-Origin": "*" });
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "PUT,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      });
      res.end();
      return;
    }

    json(res, 404, { error: { message: `unhandled ${req.method} ${url.pathname}` } });
  });

  return new Promise((resolve) => {
    server.listen(port, () => resolve({ server, files, dir }));
  });
}

/** Minimal multipart/related splitter — enough to validate our request shape. */
function splitMultipart(buffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts = [];
  let index = buffer.indexOf(delimiter);
  while (index !== -1) {
    const start = index + delimiter.length;
    if (buffer.slice(start, start + 2).toString() === "--") break;
    const next = buffer.indexOf(delimiter, start);
    const chunk = buffer.slice(start + 2, next === -1 ? buffer.length : next - 2);
    const headerEnd = chunk.indexOf("\r\n\r\n");
    parts.push({
      headers: chunk.slice(0, headerEnd).toString(),
      body: chunk.slice(headerEnd + 4),
    });
    index = next;
  }
  return parts;
}
