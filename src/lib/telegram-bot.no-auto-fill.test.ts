import { expect, it, vi } from "vitest";
import { handleTelegramUpdate } from "./telegram-bot";
import { sendMessage, type TelegramUpdate } from "./telegram";
import type { ConnectedBot } from "./telegram-server";

vi.mock("./features", () => ({ RECEIPT_AUTO_FILL: false }));
vi.mock("./telegram", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./telegram")>()),
  sendMessage: vi.fn(),
}));
vi.mock("./s3", () => ({ uploadObject: vi.fn(), deleteObject: vi.fn() }));
vi.mock("@/models/TelegramDraft", () => {
  const none = { select: () => none, sort: () => none, limit: () => none, lean: async () => [] };
  return { default: { find: () => none } };
});
vi.mock("@/models/User", () => {
  const user = { _id: "66c1884c0853f8a76a4da201", name: "Asha", email: "asha@example.com", role: "user" };
  const query = { select: () => query, lean: async () => user };
  return { default: { findOne: () => query, updateOne: vi.fn() } };
});

it("offers only what works without auto-fill in /help", async () => {
  const from = { id: 42, is_bot: false, first_name: "Asha" };
  await handleTelegramUpdate(
    { update_id: 1, message: { message_id: 1, date: 0, from, chat: { id: 42, type: "private" }, text: "/help" } } as TelegramUpdate,
    { token: "1:t", botId: 1, botUsername: "bot", webhookSecret: "s", previousWebhookSecret: "", appUrl: "https://app.example.com" } as ConnectedBot
  );
  const text = vi.mocked(sendMessage).mock.calls[0][2];
  expect(text).toContain("photo</b> of a receipt");
  expect(text).toContain("I'll ask you for the details");
  expect(text).not.toMatch(/forwarded|read the details/);
});
