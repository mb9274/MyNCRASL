import { createServer } from "node:http";

const port = Number(process.env.WHATSAPP_MOCK_PORT || 3211);
const expectedToken = process.env.WHATSAPP_ACCESS_TOKEN || "local-test-token";
let attempts = 0;

const server = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString("utf8");

  if (request.method !== "POST" || !request.url?.endsWith("/messages")) {
    response.writeHead(404).end();
    return;
  }
  if (request.headers.authorization !== `Bearer ${expectedToken}`) {
    response.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: "Invalid test token." } }));
    return;
  }

  try {
    const payload = JSON.parse(body);
    if (payload.messaging_product !== "whatsapp" || payload.type !== "template" || !payload.template?.name) {
      response.writeHead(422, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: "Expected a WhatsApp template request." } }));
      return;
    }
  } catch {
    response.writeHead(400).end();
    return;
  }

  attempts += 1;
  response.writeHead(attempts === 1 ? 503 : 200, { "Content-Type": "application/json" });
  response.end(JSON.stringify(attempts === 1
    ? { error: { message: "Simulated temporary test-provider failure." } }
    : { messaging_product: "whatsapp", messages: [{ id: "wamid.local-test-retry" }] }));
});

server.listen(port, "127.0.0.1", () => console.log(`Local WhatsApp Cloud API test stub listening on ${port}.`));
process.on("SIGINT", () => server.close(() => process.exit(0)));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
