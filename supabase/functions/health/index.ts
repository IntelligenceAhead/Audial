import { Hono } from "npm:hono";

const app = new Hono();

app.get("/", (c) => {
  return c.json({ status: "ok" });
});

export default app;
